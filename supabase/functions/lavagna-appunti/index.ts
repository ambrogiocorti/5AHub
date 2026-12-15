/** 5AHub Lavagna (tutte le classi): appunti in PDF, video di sfondo, calendario Google e proiezione.
 * Ogni richiesta con codice lavagna indica anche la classe (`class`, es. "4b"; se manca = "5a").
 * POST {pin, class, video: {type, size}} → {ok, uploadUrl, url}: indirizzo firmato per caricare
 *   il video di sfondo della classe nella cartella pubblica «sfondi» (max 50 MB).
 * GET ?ics=<id calendario Google pubblico> → {ok, items}: impegni dei prossimi 21 giorni
 *   (verifiche e interrogazioni riconosciute dal titolo).
 * POST {pin, pdf (base64)} → {ok, url}: mette il PDF nella cartella pubblica «appunti».
 * GET ?ice=1 → {iceServers}: STUN + relay TURN di Cloudflare (credenziali di 6 ore), così
 *   la proiezione funziona anche se PC/telefono e lavagna sono su reti diverse (anche dati mobili).
 *   Serve: secret CF_TURN_KEY_ID e CF_TURN_API_TOKEN. Senza, restituisce solo STUN. Il codice lavagna è controllato nel database
 * (stesso codice della sincronizzazione, con blocco dopo troppi tentativi).
 * Gli appunti più vecchi di 120 giorni vengono eliminati. Deploy con verifica JWT spenta.
 */
const URL_BASE = Deno.env.get('SUPABASE_URL')!.replace(/\/$/, '');
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BUCKET = 'appunti';
const MAX = 25 * 1024 * 1024;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {status, headers: {...cors, 'Content-Type': 'application/json'}});
const auth = {apikey: KEY, Authorization: `Bearer ${KEY}`};

function romeStamp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}`;
}

const STUN = [{urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']}];
async function iceServers() {
  const id = Deno.env.get('CF_TURN_KEY_ID'), token = Deno.env.get('CF_TURN_API_TOKEN');
  if (!id || !token) return {iceServers: STUN, relay: false};
  const ok = await fetch(`${URL_BASE}/rest/v1/rpc/hub_ice_issue`, {method: 'POST', headers: {...auth, 'Content-Type': 'application/json'}, body: '{}'})
    .then(r => r.ok ? r.json() : false).catch(() => false);
  if (ok !== true) return {iceServers: STUN, relay: false, error: 'limite'};
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
    method: 'POST', headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({ttl: 6 * 3600, customIdentifier: 'lavagna5a'}),
  });
  if (!r.ok) return {iceServers: STUN, relay: false, error: `cloudflare ${r.status}`};
  const j = await r.json();
  // La porta 53 è bloccata dai browser: si tolgono quegli indirizzi.
  const list = (j.iceServers ? (Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers]) : []).map((s: {urls: string | string[]}) => ({
    ...s, urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(u => !/:53(\?|$)/.test(u)),
  })).filter((s: {urls: string[]}) => s.urls.length);
  return {iceServers: [...STUN, ...list], relay: true};
}

const CLASS_RE = /^[a-z0-9-]{1,20}$/;
const rand = (n = 5) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

async function pinOk(pin: string, cls: string) {
  const call = (b: unknown) => fetch(`${URL_BASE}/rest/v1/rpc/hub_board_pin_ok`, {
    method: 'POST', headers: {...auth, 'Content-Type': 'application/json'}, body: JSON.stringify(b),
  });
  let chk = await call({p_pin: pin, p_class: cls});
  // Database senza le classi (lavagna_classi.sql non ancora eseguito): la 5A funziona come prima.
  if (chk.status === 404 && cls === '5a') chk = await call({p_pin: pin});
  if (!chk.ok) return {ok: false, error: 'Database non pronto: esegui database/lavagna_classi.sql', status: 500};
  const v = await chk.json();
  return v?.ok ? {ok: true} : {ok: false, error: v?.error || 'Codice lavagna errato', status: 403};
}

async function listFolder(bucket: string, prefix: string) {
  const r = await fetch(`${URL_BASE}/storage/v1/object/list/${bucket}`, {
    method: 'POST', headers: {...auth, 'Content-Type': 'application/json'},
    body: JSON.stringify({prefix, limit: 200, sortBy: {column: 'created_at', order: 'asc'}}),
  });
  return r.ok ? (await r.json()) as {name: string; created_at?: string; id?: string | null}[] : [];
}
async function removeFiles(bucket: string, paths: string[]) {
  if (!paths.length) return;
  await fetch(`${URL_BASE}/storage/v1/object/${bucket}`, {
    method: 'DELETE', headers: {...auth, 'Content-Type': 'application/json'}, body: JSON.stringify({prefixes: paths}),
  });
}

// Appunti più vecchi di 120 giorni: via (nella cartella della classe e, per i vecchi file, nella radice).
async function cleanup(cls: string) {
  const limit = Date.now() - 120 * 864e5;
  for (const prefix of [`${cls}/`, '']) {
    const old = (await listFolder(BUCKET, prefix)).filter(f => f.id && f.created_at && Date.parse(f.created_at) < limit).map(f => prefix + f.name);
    await removeFiles(BUCKET, old);
  }
}

/* ---------- Google Calendar pubblico (iCal) ---------- */
function calendarId(raw: string) {
  let v = raw.trim();
  try {
    if (/^https?:\/\//.test(v)) {
      const u = new URL(v);
      v = u.searchParams.get('src') || u.searchParams.get('cid') || decodeURIComponent((u.pathname.match(/\/ical\/([^/]+)\//) || [])[1] || '');
    }
  } catch { return ''; }
  v = decodeURIComponent(v);
  return /^[A-Za-z0-9._%+-]{1,120}@[A-Za-z0-9.-]{3,80}$/.test(v) ? v : '';
}
const romeParts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
}).formatToParts(d).map(x => [x.type, x.value]));
function icsDate(v: string, params: string): {day: string; time: string; ts: number} | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  if (!m[4]) return {day: `${m[1]}-${m[2]}-${m[3]}`, time: '', ts: Date.UTC(+m[1], +m[2] - 1, +m[3])};
  if (m[7] === 'Z') {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    const p = romeParts(d);
    return {day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, ts: d.getTime()};
  }
  // Ora locale (TZID=Europe/Rome o senza fuso): la si prende così com'è.
  void params;
  return {day: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, ts: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])};
}
const unescapeIcs = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
async function calendarItems(raw: string) {
  const id = calendarId(raw);
  if (!id) return {ok: false, error: 'Link del calendario non valido'};
  const r = await fetch(`https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`);
  if (!r.ok) return {ok: false, error: r.status === 404 || r.status === 403 ? 'Calendario non pubblico: in Google Calendar attiva «Rendi disponibile pubblicamente»' : `Google ha risposto ${r.status}`};
  const text = (await r.text()).replace(/\r?\n[ \t]/g, '');
  const from = Date.now() - 864e5, to = Date.now() + 21 * 864e5;
  const items: {day: string; time: string; kind: string; subject: string; title: string}[] = [];
  for (const block of text.split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const get = (name: string) => { const m = body.match(new RegExp(`^${name}((?:;[^:\\r\\n]*)?):(.*)$`, 'm')); return m ? {params: m[1], value: m[2].trim()} : null; };
    const st = get('DTSTART'); const sum = get('SUMMARY');
    if (!st || !sum) continue;
    const when = icsDate(st.value, st.params);
    if (!when || when.ts < from || when.ts > to) continue;
    const title = unescapeIcs(sum.value).slice(0, 120);
    const k = title.match(/\b(verifica|compito in classe|test|interrogazion[ei]|interrogazione)\b/i);
    const kind = k ? (/interrog/i.test(k[1]) ? 'Interrogazione' : 'Verifica') : 'Evento';
    const subject = k ? title.replace(k[0], '').replace(/^[\s:–-]*(di|del|della|dello|dei|delle)?\s*/i, '').replace(/[\s:–-]+$/, '').slice(0, 60) : '';
    items.push({day: when.day, time: when.time, kind, subject: subject || (k ? '' : title), title: k ? '' : ''});
  }
  items.sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
  return {ok: true, items: items.slice(0, 60)};
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: cors});
  const params = new URL(req.url).searchParams;
  if (req.method === 'GET' && params.has('ice')) return json(await iceServers());
  if (req.method === 'GET' && params.has('ics')) {
    try { return json(await calendarItems(params.get('ics') || '')); } catch (e) { return json({ok: false, error: String(e)}, 502); }
  }
  if (req.method !== 'POST') return json({ok: false, error: 'Metodo non permesso'}, 405);
  let body: {pin?: string; pdf?: string; class?: string; video?: {type?: string; size?: number}};
  try { body = await req.json(); } catch { return json({ok: false, error: 'Richiesta non valida'}, 400); }
  const pin = String(body.pin || '');
  const cls = String(body.class || '5a').toLowerCase();
  if (!pin || pin.length > 200 || !CLASS_RE.test(cls)) return json({ok: false, error: 'Dati mancanti'}, 400);
  const auth1 = await pinOk(pin, cls);
  if (!auth1.ok) return json({ok: false, error: auth1.error}, auth1.status);

  // Video di sfondo della classe: indirizzo firmato per caricarlo direttamente (niente passaggio qui).
  if (body.video) {
    const type = String(body.video.type || '');
    const size = Number(body.video.size || 0);
    if (!/^video\/(mp4|webm)$/.test(type)) return json({ok: false, error: 'Serve un video MP4 o WebM'}, 400);
    if (!(size > 0) || size > 50 * 1024 * 1024) return json({ok: false, error: 'Il video deve essere al massimo di 50 MB'}, 413);
    // Un solo video per classe: quelli vecchi si eliminano.
    const old = (await listFolder('sfondi', `${cls}/`)).filter(f => f.id).map(f => `${cls}/${f.name}`);
    await removeFiles('sfondi', old);
    const path = `${cls}/sfondo_${rand(6)}.${type.endsWith('webm') ? 'webm' : 'mp4'}`;
    const r = await fetch(`${URL_BASE}/storage/v1/object/upload/sign/sfondi/${path}`, {
      method: 'POST', headers: {...auth, 'Content-Type': 'application/json'}, body: '{}',
    });
    if (!r.ok) return json({ok: false, error: `Cartella «sfondi» non pronta (${r.status}): esegui database/lavagna_classi.sql`}, 502);
    const j = await r.json();
    return json({ok: true, uploadUrl: `${URL_BASE}/storage/v1${j.url}`, url: `${URL_BASE}/storage/v1/object/public/sfondi/${path}`});
  }

  if (typeof body.pdf !== 'string') return json({ok: false, error: 'Dati mancanti'}, 400);
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(body.pdf), c => c.charCodeAt(0)); } catch { return json({ok: false, error: 'PDF non valido'}, 400); }
  if (bytes.length > MAX) return json({ok: false, error: 'PDF troppo grande'}, 413);
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return json({ok: false, error: 'Non è un PDF'}, 400);

  const name = `${cls}/appunti_${romeStamp()}_${rand()}.pdf`;
  const up = await fetch(`${URL_BASE}/storage/v1/object/${BUCKET}/${name}`, {
    method: 'POST', headers: {...auth, 'Content-Type': 'application/pdf', 'x-upsert': 'false', 'cache-control': '31536000'}, body: bytes,
  });
  if (!up.ok) return json({ok: false, error: `Caricamento non riuscito (${up.status})`}, 502);
  cleanup(cls).catch(() => {});
  return json({ok: true, url: `${URL_BASE}/storage/v1/object/public/${BUCKET}/${name}`, name});
});
