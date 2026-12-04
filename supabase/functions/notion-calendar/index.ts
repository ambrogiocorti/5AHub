/** 5AHub: sync the Notion "Calendario Scuola" database to Google Calendar.
 * Called once a minute by pg_cron (database/notion_calendar_setup.sql) with the X-5AHub-Secret header.
 *
 * - Each subject (Materie) has its own public Google calendar, owned by the service account and
 *   created automatically the first time the subject appears. Its colour is stored in
 *   public.hub_calendar_sources, which 5ahub.it reads to colour the embedded calendar for everyone.
 * - Every run compares Notion items dated from today onwards with the events this
 *   function created (tagged source=5ahub-notion) and creates, updates, moves or deletes only what changed.
 * - New items also become push notifications (hub_push_events, category "calendar").
 * Deploy with JWT verification OFF.
 *
 * GET ?upcoming=1 is public (no secret): it returns the next 14 days of the calendar for the
 * classroom board (5ahub.it/lavagna.html). It only exposes what the public Google calendars
 * already show: day, time, type, subject and title.
 */
import {
  addDays, buildEvent, colorFor, dayLabel, findDuplicates, fingerprintSource, planSync, readNotionPage, romeToday,
  SOURCE_TAG, TIME_ZONE, type Existing, type NotionTask, type Wanted,
} from './mapping.ts';

const env = (k: string) => Deno.env.get(k)?.trim() || '';
const PROJECT = env('SUPABASE_URL').replace(/\/$/, '');
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || (() => {
  try { return JSON.parse(env('SUPABASE_SECRET_KEYS')).default || ''; } catch { return ''; }
})();
const WEBHOOK_SECRET = env('HUB_WEBHOOK_SECRET');
const NOTION_VERSION = '2025-09-03';
const DEFAULT_DATA_SOURCE = '2971ab0a-3939-8162-a04e-000bd3013283'; // Dashboard Scuola / Calendario Scuola
// Only items from today onwards are synced: past events stay in the calendar as they are.
const MAIN_CALENDAR = '7ffe964f51ee0cb269ad5121fe371a78c6321da0dbf8866a5834789cbdb1538a@group.calendar.google.com'; // 5AINF
const GCAL = 'https://www.googleapis.com/calendar/v3';

async function sha256(value: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function validSecret(given: string): Promise<boolean> {
  if (WEBHOOK_SECRET.length < 32 || !given) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(WEBHOOK_SECRET)]);
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}

// ---------- Supabase (service role, server side only) ----------
async function db(path: string, method = 'GET', data?: unknown): Promise<any> {
  const res = await fetch(PROJECT + '/rest/v1/' + path, {
    method,
    headers: {
      apikey: SERVICE_KEY, ...(SERVICE_KEY.startsWith('eyJ') ? {Authorization: 'Bearer ' + SERVICE_KEY} : {}),
      'Content-Type': 'application/json', ...(method === 'GET' ? {} : {Prefer: 'return=minimal,resolution=merge-duplicates'}),
    },
    ...(data === undefined ? {} : {body: JSON.stringify(data)}),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error(`Database ${res.status} ${path.split('?')[0]}: ${(await res.text()).slice(0, 200)}`);
  return method === 'GET' ? res.json() : null;
}

// ---------- Notion ----------
async function notionTasks(since: string): Promise<NotionTask[]> {
  const token = env('NOTION_TOKEN');
  const source = env('NOTION_DATA_SOURCE_ID') || DEFAULT_DATA_SOURCE;
  const pages: any[] = [];
  let cursor: string | undefined;
  do {
    const res = await fetch(`https://api.notion.com/v1/data_sources/${source}/query`, {
      method: 'POST',
      headers: {Authorization: 'Bearer ' + token, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        filter: {property: 'Date', date: {on_or_after: since}},
        page_size: 100,
        ...(cursor ? {start_cursor: cursor} : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error(`Notion ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = await res.json();
    pages.push(...body.results);
    cursor = body.has_more ? body.next_cursor : undefined;
  } while (cursor);
  return pages.map(readNotionPage).filter((t): t is NotionTask => t !== null);
}

// ---------- Google (service account, no user login needed) ----------
let cachedToken: {value: string; until: number} | null = null;
const b64url = (data: Uint8Array | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function googleToken(): Promise<string> {
  if (cachedToken && cachedToken.until > Date.now() + 60_000) return cachedToken.value;
  const sa = JSON.parse(env('GOOGLE_SERVICE_ACCOUNT_JSON'));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url(JSON.stringify({alg: 'RS256', typ: 'JWT'})) + '.' + b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/calendar',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + b64url(sig)}),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error(`Google token ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  cachedToken = {value: body.access_token, until: Date.now() + body.expires_in * 1000};
  return cachedToken.value;
}

async function google(path: string, method = 'GET', data?: unknown): Promise<any> {
  const res = await fetch(GCAL + path, {
    method,
    headers: {Authorization: 'Bearer ' + await googleToken(), 'Content-Type': 'application/json'},
    ...(data === undefined ? {} : {body: JSON.stringify(data)}),
    signal: AbortSignal.timeout(15000),
  });
  if (method === 'DELETE' && (res.status === 404 || res.status === 410)) return null;
  if (!res.ok) {
    const err: any = Error(`Google ${method} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}
const events = (calendarId: string) => '/calendars/' + encodeURIComponent(calendarId) + '/events';

type Source = {subject: string; calendar_id: string; color: string};

/** One public calendar per subject; created on first use and remembered in hub_calendar_sources. */
async function calendarFor(subject: string, notionColor: string, known: Map<string, Source>): Promise<string> {
  const color = colorFor(subject, notionColor);
  const had = known.get(subject);
  if (had) {
    if (had.color !== color) {
      await db('hub_calendar_sources?subject=eq.' + encodeURIComponent(subject), 'PATCH', {color});
      had.color = color;
    }
    return had.calendar_id;
  }
  const cal = await google('/calendars', 'POST', {summary: `5A · ${subject}`, description: 'Compiti e scadenze da Notion (5ahub.it)', timeZone: TIME_ZONE});
  const acl = (rule: unknown) => google('/calendars/' + encodeURIComponent(cal.id) + '/acl?sendNotifications=false', 'POST', rule);
  await acl({role: 'reader', scope: {type: 'default'}}); // public: visible in the 5ahub.it embed
  const owner = env('GOOGLE_OWNER_EMAIL');
  if (owner) await acl({role: 'owner', scope: {type: 'user', value: owner}}).catch((e) => console.warn('Condivisione proprietario:', e.message));
  const row = {subject, calendar_id: cal.id, color};
  await db('hub_calendar_sources?on_conflict=subject', 'POST', row);
  known.set(subject, row);
  console.info('Creato calendario per', subject, cal.id);
  return cal.id;
}

async function existingEvents(calendarIds: string[], timeMin: string): Promise<Map<string, Existing>> {
  const found = new Map<string, Existing>();
  for (const calendarId of calendarIds) {
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({
        privateExtendedProperty: 'source=' + SOURCE_TAG, timeMin, maxResults: '2500', singleEvents: 'true',
        ...(pageToken ? {pageToken} : {}),
      });
      const body = await google(events(calendarId) + '?' + q);
      for (const e of body.items || []) {
        found.set(e.id, {
          calendarId,
          fp: e.extendedProperties?.private?.fp || '',
          startDay: (e.start?.date || e.start?.dateTime || '').slice(0, 10),
        });
      }
      pageToken = body.nextPageToken;
    } while (pageToken);
  }
  return found;
}

async function notifyNew(created: Wanted[], tasks: Map<string, NotionTask>) {
  const seeded = (await db('hub_push_state?name=eq.notion_calendar_initialized&select=name')).length > 0;
  if (!seeded) {
    // First run: the existing homework is not announced all at once.
    await db('hub_push_state', 'POST', {name: 'notion_calendar_initialized', value: {at: new Date().toISOString()}});
    return 0;
  }
  for (const w of created) {
    const t = tasks.get(w.event.id)!;
    await db('hub_push_events', 'POST', {
      category: 'calendar', title: w.event.summary.slice(0, 145),
      body: 'Data: ' + dayLabel(t), route: '#/calendario',
    });
  }
  return created.length;
}

/** One-off: the first version also copied the last 60 days. Remove those past events (only ours) once. */
async function removePastOnce(known: Map<string, Source>, today: string): Promise<number> {
  const flag = 'notion_past_cleanup_v1';
  if ((await db(`hub_push_state?name=eq.${flag}&select=name`)).length) return 0;
  const ids = [...known.values()].map((s) => s.calendar_id);
  const old = await existingEvents(ids, addDays(today, -365) + 'T00:00:00Z');
  let removed = 0;
  for (const [id, info] of old) {
    if (info.startDay >= today) continue;
    await google(events(info.calendarId) + '/' + id, 'DELETE');
    removed++;
  }
  await db('hub_push_state', 'POST', {name: flag, value: {at: new Date().toISOString(), removed}});
  return removed;
}

/** Hand-made duplicates in 5AINF, from today onwards: past events are not synced any more, so the
 * 5AINF copy is the only one left and must stay. confirm=false only lists them; confirm=true deletes them
 * (Google keeps them 30 days in the bin).
 */
async function cleanDuplicates(confirm: boolean) {
  const calendarId = env('MAIN_CALENDAR_ID') || MAIN_CALENDAR;
  const from = romeToday();
  const tasks = await notionTasks(from);
  const all: any[] = [];
  let pageToken: string | undefined;
  do {
    const q = new URLSearchParams({timeMin: from + 'T00:00:00Z', maxResults: '2500', singleEvents: 'true', ...(pageToken ? {pageToken} : {})});
    const body = await google(events(calendarId) + '?' + q);
    all.push(...(body.items || []));
    pageToken = body.nextPageToken;
  } while (pageToken);
  const dupes = findDuplicates(all, tasks);
  if (confirm) for (const d of dupes) await google(events(calendarId) + '/' + d.id, 'DELETE');
  return {deleted: confirm ? dupes.length : 0, found: dupes.length, list: dupes.map(({day, summary, matches}) => ({day, summary, matches}))};
}

async function sync() {
  const missing = ['SUPABASE_URL', 'HUB_WEBHOOK_SECRET', 'NOTION_TOKEN', 'GOOGLE_SERVICE_ACCOUNT_JSON'].filter((k) => !env(k));
  if (!SERVICE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length) throw Error('Impostazioni mancanti: ' + missing.join(', '));

  const since = romeToday();
  const tasks = await notionTasks(since); // throws on error, so nothing is deleted after a failed read
  const known = new Map<string, Source>((await db('hub_calendar_sources?select=subject,calendar_id,color')).map((s: Source) => [s.subject, s]));

  const wanted: Wanted[] = [];
  for (const t of tasks) {
    const event = buildEvent(t);
    wanted.push({event, fp: await sha256(fingerprintSource(event)), calendarId: await calendarFor(t.subject, t.subjectColor, known)});
  }
  const existing = await existingEvents([...known.values()].map((s) => s.calendar_id), since + 'T00:00:00Z');
  const plan = planSync(wanted, existing, since);

  const fresh: Wanted[] = [];
  for (const w of plan.create) {
    try {
      await google(events(w.calendarId), 'POST', w.event);
      fresh.push(w);
    } catch (err: any) {
      // 409: the id exists already (e.g. deleted by hand in Google). Restore it instead.
      if (err.status !== 409) throw err;
      await google(events(w.calendarId) + '/' + w.event.id, 'PATCH', w.event);
    }
  }
  for (const m of plan.move) await google(events(m.from) + '/' + m.id + '/move?destination=' + encodeURIComponent(m.to), 'POST');
  for (const w of plan.update) await google(events(w.calendarId) + '/' + w.event.id, 'PATCH', w.event);
  for (const r of plan.remove) await google(events(r.calendarId) + '/' + r.id, 'DELETE');
  const notified = await notifyNew(fresh, new Map(tasks.map((t) => [t.pageId, t])));

  const pastRemoved = await removePastOnce(known, since);

  return {
    pastRemoved,
    notion: tasks.length, created: plan.create.length, updated: plan.update.length,
    moved: plan.move.length, deleted: plan.remove.length, notified,
  };
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
};

/** Public, read-only list for the board: next 14 days, sorted by day and time. */
async function upcoming(): Promise<Response> {
  if (!env('NOTION_TOKEN')) return Response.json({ok: false, error: 'Notion non configurato'}, {status: 503, headers: CORS});
  const today = romeToday();
  const until = addDays(today, 14);
  const tasks = await notionTasks(today);
  const items = tasks
    .filter((t) => t.start.slice(0, 10) <= until)
    .map((t) => ({
      day: t.start.slice(0, 10),
      time: t.start.length > 10 ? t.start.slice(11, 16) : '',
      kind: t.kind,
      subject: t.subject,
      title: t.title.slice(0, 140),
    }))
    .sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
  return Response.json({ok: true, today, items}, {headers: {...CORS, 'Cache-Control': 'public, max-age=120'}});
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
  if (req.method === 'GET') {
    if (!new URL(req.url).searchParams.has('upcoming')) return new Response('Not found', {status: 404, headers: CORS});
    try { return await upcoming(); } catch (err) {
      console.error('Elenco prossimi impegni non riuscito:', err);
      return Response.json({ok: false, error: 'Calendario non disponibile'}, {status: 502, headers: CORS});
    }
  }
  if (req.method !== 'POST') return new Response('Method not allowed', {status: 405});
  if (!await validSecret(req.headers.get('x-5ahub-secret') || '')) return new Response('Unauthorized', {status: 401});
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action === 'duplicates') {
      return Response.json({ok: true, ...await cleanDuplicates(body.confirm === true)}, {headers: {'Cache-Control': 'no-store'}});
    }
    const result = await sync();
    if (result.created || result.updated || result.moved || result.deleted || result.pastRemoved) console.info('Notion -> Google Calendar', result);
    return Response.json({ok: true, ...result}, {headers: {'Cache-Control': 'no-store'}});
  } catch (err) {
    console.error('Sincronizzazione Notion non riuscita:', err);
    return Response.json({ok: false, error: String((err as Error).message || err)}, {status: 500});
  }
});
