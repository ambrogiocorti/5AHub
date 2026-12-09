/** 5AHub Lavagna: appunti in PDF e server per la proiezione senza cavi.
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

async function cleanup() {
  const r = await fetch(`${URL_BASE}/storage/v1/object/list/${BUCKET}`, {
    method: 'POST', headers: {...auth, 'Content-Type': 'application/json'},
    body: JSON.stringify({prefix: '', limit: 200, sortBy: {column: 'created_at', order: 'asc'}}),
  });
  if (!r.ok) return;
  const limit = Date.now() - 120 * 864e5;
  const old = ((await r.json()) as {name: string; created_at?: string}[])
    .filter(f => f.created_at && Date.parse(f.created_at) < limit).map(f => f.name);
  if (old.length) {
    await fetch(`${URL_BASE}/storage/v1/object/${BUCKET}`, {
      method: 'DELETE', headers: {...auth, 'Content-Type': 'application/json'}, body: JSON.stringify({prefixes: old}),
    });
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: cors});
  if (req.method === 'GET' && new URL(req.url).searchParams.has('ice')) return json(await iceServers());
  if (req.method !== 'POST') return json({ok: false, error: 'Metodo non permesso'}, 405);
  let body: {pin?: string; pdf?: string};
  try { body = await req.json(); } catch { return json({ok: false, error: 'Richiesta non valida'}, 400); }
  const pin = String(body.pin || '');
  if (!pin || pin.length > 200 || typeof body.pdf !== 'string') return json({ok: false, error: 'Dati mancanti'}, 400);

  const chk = await fetch(`${URL_BASE}/rest/v1/rpc/hub_board_pin_ok`, {
    method: 'POST', headers: {...auth, 'Content-Type': 'application/json'}, body: JSON.stringify({p_pin: pin}),
  });
  if (!chk.ok) return json({ok: false, error: 'Database non pronto: esegui database/lavagna_extra.sql'}, 500);
  const v = await chk.json();
  if (!v?.ok) return json({ok: false, error: v?.error || 'Codice lavagna errato'}, 403);

  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(body.pdf), c => c.charCodeAt(0)); } catch { return json({ok: false, error: 'PDF non valido'}, 400); }
  if (bytes.length > MAX) return json({ok: false, error: 'PDF troppo grande'}, 413);
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return json({ok: false, error: 'Non è un PDF'}, 400);

  const rand = Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(16).padStart(2, '0')).join('');
  const name = `appunti_${romeStamp()}_${rand}.pdf`;
  const up = await fetch(`${URL_BASE}/storage/v1/object/${BUCKET}/${name}`, {
    method: 'POST', headers: {...auth, 'Content-Type': 'application/pdf', 'x-upsert': 'false', 'cache-control': '31536000'}, body: bytes,
  });
  if (!up.ok) return json({ok: false, error: `Caricamento non riuscito (${up.status})`}, 502);
  cleanup().catch(() => {});
  return json({ok: true, url: `${URL_BASE}/storage/v1/object/public/${BUCKET}/${name}`, name});
});
