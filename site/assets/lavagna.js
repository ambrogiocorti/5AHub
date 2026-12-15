/* 5AHub Lavagna | schermo, estrattore, timer e gruppi per la lavagna interattiva della classe.
   Elenco studenti, orario e storico restano solo nel browser della lavagna (localStorage):
   nessun nome viene pubblicato online. */
(() => {
'use strict';
const config = window.HUB_CONFIG || {};
const root = document.querySelector('#board');
/* ---------- Classe di questa lavagna ----------
   Ogni classe ha i suoi dati (orario, studenti, video, tema, calendario…) nello stesso database.
   La classe si sceglie da Impostazioni → Classe oppure aprendo lavagna.html?classe=4b; resta salvata
   sul dispositivo. Senza scelta è la 5A (come prima: stesse chiavi di salvataggio). */
const CLASS_KEY = '5ahub.board.class';
const CLS = (() => {
  const ok = c => /^[a-z0-9-]{1,20}$/.test(c || '');
  let c = '';
  try {
    const q = (new URLSearchParams(location.search).get('classe') || '').toLowerCase();
    if (ok(q)) { c = q; localStorage.setItem(CLASS_KEY, q); }
    else c = (localStorage.getItem(CLASS_KEY) || '').toLowerCase();
  } catch {}
  return ok(c) ? c : '5a';
})();
const IS5A = CLS === '5a';
const STORE = IS5A ? '5ahub.board.v1' : `5ahub.board.v1:${CLS}`;
const LIVE = /^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(config.supabaseUrl || '') && Boolean(config.supabasePublishableKey);
const db = (LIVE && window.supabase?.createClient) ? window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {auth: {persistSession: false, autoRefreshToken: false}}) : null;
const IN_APP = /5AHubLavagna\//.test(navigator.userAgent); // aperta dall'app Android (già a schermo intero)
const BRIDGE = window.Lavagna5A || null;                     // funzioni dell'app Android (browser, avvio automatico)
const DAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const GROUP_COLORS = ['#4f86f0', '#3dd4c2', '#f5c542', '#ef5b5b', '#b48cf2', '#f59b42', '#5ccf7a', '#f27ab8', '#7fc8f8', '#d0d66a'];

/* ---------- Impostazioni salvate sulla lavagna ---------- */
const DEFAULTS = {
  students: [],
  // Orario 5A INF a.s. 2026/27 con gli intervalli ufficiali.
  // Indici: 0-1 = 1ª-2ª ora, 2 = 1° intervallo breve, 3-4 = 3ª-4ª ora, 5 = intervallo lungo,
  // 6-7 = 5ª-6ª ora, 8 = 2° intervallo breve, 9 = 7ª ora.
  bells: [
    {name: '1ª ora', start: '07:50', end: '08:50'},
    {name: '2ª ora', start: '08:50', end: '09:40'},
    {name: 'Intervallo breve', start: '09:40', end: '09:50'},
    {name: '3ª ora', start: '09:50', end: '10:45'},
    {name: '4ª ora', start: '10:45', end: '11:40'},
    {name: 'Intervallo lungo', start: '11:40', end: '12:00'},
    {name: '5ª ora', start: '12:00', end: '12:55'},
    {name: '6ª ora', start: '12:55', end: '13:50'},
    {name: 'Intervallo breve', start: '13:50', end: '14:00'},
    {name: '7ª ora', start: '14:00', end: '14:50'}
  ],
  scheduleVersion: 2,
  timetable: {           // giorno (1=lun ... 6=sab) -> indice campanella -> materia
    1: {0: 'Inglese', 1: 'T.P.S.I.', 3: 'Sistemi e reti', 4: 'Italiano', 6: 'Gestione progetto', 7: 'Gestione progetto', 9: 'Informatica'},
    2: {0: 'Italiano', 1: 'Italiano', 3: 'Sistemi e reti', 4: 'Sistemi e reti', 6: 'Inglese', 7: 'Matematica'},
    3: {0: 'Sistemi e reti', 1: 'T.P.S.I.', 3: 'Inglese', 4: 'Religione / I.A.R.', 6: 'Matematica', 7: 'Informatica'},
    4: {0: 'Storia', 1: 'Italiano', 3: 'Informatica', 4: 'Informatica', 6: 'Scienze motorie', 7: 'Scienze motorie'},
    5: {0: 'T.P.S.I.', 1: 'T.P.S.I.', 3: 'Storia', 4: 'Gestione progetto', 6: 'Matematica', 7: 'Informatica', 9: 'Informatica'}
  },
  drawn: [],              // nomi già interrogati nel giro corrente
  history: [],            // [{name, at}]
  absent: {date: '', names: []},
  groupMode: 'groups',
  groupN: 4,
  lastGroups: [],
  timerLast: 600,
  bg: 'auto',            // 'auto' (per data), 'none' oppure il nome del file in assets/sfondi
  decor: 'auto',         // addobbi: 'auto' (in base alla festività vicina), 'natale', 'carnevale', 'pasqua', 'estate', 'none'
  // Conti alla rovescia sullo Schermo, dal calendario della classe 2026/27. pin = sempre visibile.
  countdowns: [
    {name: 'Vacanze di Natale', date: '2026-12-23'},
    {name: '100 giorni', date: '2027-03-08'},
    {name: 'Gita', date: '2027-03-16'},
    {name: 'Fine della scuola', date: '2027-06-08'},
    {name: 'Maturità · 1ª prova', date: '2027-06-16', pin: true}
  ],
  exam: null,             // modalità verifica in corso: {subject, start, end} (ISO)
  rest: {on: true, after: 30, before: 20},   // riposo: minuti dopo l'ultima ora / prima della prima
  profile: {},           // classe: nome, anno, calendario Google, colore, video, giorni senza lezione in più
};
// Le altre classi partono con orario vuoto e solo i conti alla rovescia della scuola.
if (!IS5A) {
  DEFAULTS.timetable = {};
  DEFAULTS.countdowns = [{name: 'Vacanze di Natale', date: '2026-12-23'}, {name: 'Fine della scuola', date: '2027-06-08'}];
}
// Giorni senza lezione 2026/27 (calendario della classe). Estremi inclusi.
const NO_SCHOOL = [
  {name: 'Ponte dell\'Immacolata', from: '2026-12-07', to: '2026-12-08'},
  {name: 'Vacanze di Natale', from: '2026-12-23', to: '2027-01-06'},
  {name: 'Carnevale', from: '2027-02-12', to: '2027-02-12'},
  {name: 'Vacanze di Pasqua', from: '2027-03-25', to: '2027-03-31'},
  {name: 'Festa della Repubblica', from: '2027-06-02', to: '2027-06-02'},
  {name: 'Vacanze estive', from: '2027-06-09', to: '2027-09-13'}
];
function noSchool(d) {
  const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return NO_SCHOOL.find(h => k >= h.from && k <= h.to) || profile().extraOff.find(h => k >= h.from && k <= h.to) || null;
}
// Campanelle ufficiali 2026/27: le materie già inserite restano, spostate sulla stessa ora di lezione
// (1ª ora → 1ª ora, ecc.), perché con i nuovi intervalli cambiano le posizioni delle righe.
function migrateSchedule(target, raw) {
  const brk = b => /interv|ricrea|pausa/i.test(b?.name || '');
  const toMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : 9999; };
  const oldLessons = (Array.isArray(raw.bells) ? raw.bells : []).map((b, i) => ({...b, i})).filter(b => !brk(b)).sort((a, b) => toMin(a.start) - toMin(b.start)).map(b => b.i);
  const newLessons = DEFAULTS.bells.map((b, i) => ({...b, i})).filter(b => !brk(b)).map(b => b.i);
  const tt = {};
  for (const [day, row] of Object.entries(raw.timetable || {})) {
    tt[day] = {};
    oldLessons.forEach((oldIdx, k) => { const v = row?.[oldIdx]; if (v && newLessons[k] !== undefined) tt[day][newLessons[k]] = v; });
  }
  target.bells = structuredClone(DEFAULTS.bells);
  target.timetable = Object.values(tt).some(r => Object.keys(r).length) ? tt : structuredClone(DEFAULTS.timetable);
}
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}');
    const merged = {...structuredClone(DEFAULTS), ...raw};
    if (!raw.timetable || !Object.keys(raw.timetable).length) { merged.timetable = structuredClone(DEFAULTS.timetable); merged.bells = structuredClone(DEFAULTS.bells); }
    else if ((raw.scheduleVersion || 1) < DEFAULTS.scheduleVersion) migrateSchedule(merged, raw);
    merged.scheduleVersion = DEFAULTS.scheduleVersion;
    return merged;
  } catch { return structuredClone(DEFAULTS); }
}
const S = load();
try { if ((JSON.parse(localStorage.getItem(STORE) || '{}').scheduleVersion || 0) !== S.scheduleVersion && localStorage.getItem(STORE)) localStorage.setItem(STORE, JSON.stringify(S)); } catch {}
function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {} markDirty(); }

/* ---------- Profilo della classe (sincronizzato: campo «profile») ---------- */
const ACCENTS = [['#3dd4c2', 'Acqua'], ['#4f86f0', 'Blu'], ['#b48cf2', 'Viola'], ['#5ccf7a', 'Verde'], ['#f59b42', 'Arancio'], ['#f27ab8', 'Rosa'], ['#f5c542', 'Giallo'], ['#ef5b5b', 'Rosso']];
function profile() {
  const p = (S && S.profile) || {};
  return {
    name: String(p.name || (IS5A ? (config.className || '5A') : (sync.className || CLS.toUpperCase()))).slice(0, 24),
    year: String(p.year || config.academicYear || ''),
    calendar: (typeof p.calendar === 'string' && p.calendar.trim()) ? p.calendar.trim() : (IS5A ? (config.googleCalendarEmbed || '') : ''),
    accent: ACCENTS.some(a => a[0] === p.accent) ? p.accent : '',
    video: p.video && /^https:\/\//.test(p.video.url || '') ? p.video : null,
    extraOff: Array.isArray(p.extraOff) ? p.extraOff.filter(h => h && /^\d{4}-\d{2}-\d{2}$/.test(h.from) && /^\d{4}-\d{2}-\d{2}$/.test(h.to))
      : (IS5A ? [{name: 'Gita', from: '2027-03-16', to: '2027-03-19'}] : [])
  };
}
function setProfile(patch) { S.profile = {...(S.profile || {}), ...patch}; save(); }
// ID di un Google Calendar da: indirizzo di incorporamento, link pubblico, link iCal o ID.
function calendarIdOf(raw) {
  let v = String(raw || '').trim();
  try {
    if (/^https?:\/\//.test(v)) { const u = new URL(v); v = u.searchParams.get('src') || u.searchParams.get('cid') || decodeURIComponent((u.pathname.match(/\/ical\/([^/]+)\//) || [])[1] || ''); }
    v = decodeURIComponent(v);
  } catch { return ''; }
  return /^[A-Za-z0-9._%+-]{1,120}@[A-Za-z0-9.-]{3,80}$/.test(v) ? v : '';
}
function applyAccent() {
  const a = profile().accent;
  if (a) document.documentElement.style.setProperty('--aqua', a); else document.documentElement.style.removeProperty('--aqua');
}

/* ---------- Sincronizzazione tra dispositivi (database/lavagna_sync.sql) ----------
   Con il codice lavagna, le impostazioni condivise vengono lette e scritte nel database
   (funzioni hub_board_load / hub_board_save). Il codice resta solo su questo dispositivo. */
const PIN_KEY = IS5A ? '5ahub.board.pin' : `5ahub.board.pin:${CLS}`;
const SYNC_FIELDS = {students: 'students', bells: 'bells', timetable: 'timetable', scheduleVersion: 'schedule_version',
  countdowns: 'countdowns', bg: 'bg', drawn: 'drawn', history: 'history', absent: 'absent', exam: 'exam',
  lastGroups: 'last_groups', groupMode: 'group_mode', groupN: 'group_n', profile: 'profile'};
const sync = {pin: (() => { try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; } })(),
  error: '', at: null, snap: {}, dirty: new Set(), timer: 0, busy: false, ready: false, className: '', admin: false};
const snapOf = f => JSON.stringify(S[f] ?? null);
let legacyDb = false;   // database senza le classi (lavagna_classi.sql non ancora eseguito)
async function rpc(name, body) {
  // 5A con il database vecchio: stesse funzioni senza il parametro della classe.
  if (legacyDb && body && body.p_class === '5a') { body = {...body}; delete body.p_class; }
  const key = config.supabasePublishableKey;
  const r = await fetch(config.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
    method: 'POST', cache: 'no-store', body: JSON.stringify(body),
    headers: {apikey: key, 'Content-Type': 'application/json', ...(String(key).startsWith('eyJ') ? {Authorization: 'Bearer ' + key} : {})}
  });
  if (r.status === 404 && body && body.p_class === '5a') { legacyDb = true; return rpc(name, body); }
  if (r.status === 404) throw Error(IS5A ? 'Funzioni di sincronizzazione non ancora installate nel database' : 'Classi non ancora installate nel database: esegui database/lavagna_classi.sql');
  if (!r.ok) throw Error('Errore del database (' + r.status + ')');
  return r.json();
}
function markDirty() {
  if (!sync.pin || !sync.ready) return;
  for (const f in SYNC_FIELDS) if (snapOf(f) !== sync.snap[f]) sync.dirty.add(f);
  if (sync.dirty.size) { clearTimeout(sync.timer); sync.timer = setTimeout(pushSync, 1200); }
}
async function pushSync() {
  if (!sync.pin || !sync.dirty.size || !LIVE) return;
  if (sync.busy) { clearTimeout(sync.timer); sync.timer = setTimeout(pushSync, 800); return; }
  sync.busy = true;
  const fields = [...sync.dirty]; const payload = {};
  fields.forEach(f => { payload[SYNC_FIELDS[f]] = S[f] ?? null; });
  try {
    const r = await rpc('hub_board_save', {p_pin: sync.pin, p_state: payload, p_class: CLS});
    if (!r.ok) throw Error(r.error || 'Salvataggio non riuscito');
    fields.forEach(f => { sync.snap[f] = JSON.stringify(payload[SYNC_FIELDS[f]]); if (snapOf(f) === sync.snap[f]) sync.dirty.delete(f); });
    sync.error = ''; sync.at = new Date();
  } catch (e) { sync.error = e.message; }
  finally { sync.busy = false; paintSync(); }
  if (sync.dirty.size) { clearTimeout(sync.timer); sync.timer = setTimeout(pushSync, 5000); }
}
async function pullSync() {
  if (!sync.pin || !LIVE) return {ok: false};
  if (sync.busy) return {ok: true};
  sync.busy = true; let changed = false, profileChanged = false, result = {ok: true};
  try {
    const r = await rpc('hub_board_load', {p_pin: sync.pin, p_class: CLS});
    if (!r.ok) throw Error(r.error || 'Lettura non riuscita');
    if (r.name) sync.className = r.name;
    sync.admin = !!r.admin;
    const st = r.state || {};
    for (const [f, k] of Object.entries(SYNC_FIELDS)) {
      if (!(k in st) || sync.dirty.has(f)) continue;          // chiave nuova: la riempie questo dispositivo
      // Un elenco studenti vuoto nel database non cancella quello presente qui: lo invia al database.
      if (f === 'students' && Array.isArray(st[k].value) && !st[k].value.length && S.students.length) continue;
      const val = JSON.stringify(st[k].value ?? null);
      sync.snap[f] = val;
      if (val !== snapOf(f)) { S[f] = st[k].value; changed = true; if (f === 'profile') profileChanged = true; }
    }
    if ((S.scheduleVersion || 1) < DEFAULTS.scheduleVersion) {
      migrateSchedule(S, {bells: S.bells, timetable: S.timetable}); S.scheduleVersion = DEFAULTS.scheduleVersion; changed = true;
    }
    try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {}
    sync.ready = true;
    for (const f in SYNC_FIELDS) if (snapOf(f) !== sync.snap[f]) sync.dirty.add(f);
    sync.error = ''; sync.at = new Date();
  } catch (e) { sync.error = e.message; result = {ok: false, error: e.message}; }
  finally { sync.busy = false; }
  if (sync.dirty.size) { clearTimeout(sync.timer); sync.timer = setTimeout(pushSync, 300); }
  if (changed) refreshAfterSync();
  // Calendario della classe arrivato (o cambiato) dal database: si ricaricano le verifiche.
  if (profileChanged) { applyAccent(); upcoming = null; loadUpcoming(); }
  paintSync();
  return result;
}
let refreshPending = false;
function refreshAfterSync() {
  const a = document.activeElement;
  if (rolling || studentsEdited || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#board'))) { refreshPending = true; return; }
  refreshPending = false;
  if (route === 'dash') {
    // Aggiorna i soli dati della dashboard: il calendario Google resta montato e non ricarica l'iframe.
    tick();
    const now = new Date();
    const today = document.querySelector('#d-today'); if (today) today.innerHTML = todayHTML(now);
    const count = document.querySelector('#d-count'); if (count) count.innerHTML = countdownsHTML();
    const tests = document.querySelector('#d-tests'); if (tests) tests.innerHTML = testsHTML();
    fitAgenda();
    refreshDashboardBackground();
  } else rerenderView();
}
function autostartInfo() { try { return JSON.parse(BRIDGE.autostartInfo()); } catch { return {enabled: false, allowed: false}; } }
function syncStatusText() {
  if (!sync.pin) return 'Questo dispositivo non è collegato.';
  if (sync.error) return 'Errore: ' + sync.error;
  if (!sync.at) return 'Collegamento in corso…';
  return `Collegato · ultima sincronizzazione alle ${pad(sync.at.getHours())}:${pad(sync.at.getMinutes())}`;
}
function paintSync() { const el = document.querySelector('#sync-status'); if (el) { el.textContent = syncStatusText(); el.classList.toggle('err', !!sync.error); } }


/* ---------- Utilità ---------- */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const toSec = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? (+m[1] * 3600 + +m[2] * 60) : null; };
const fmtDur = s => { s = Math.max(0, Math.ceil(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${pad(m)}:${pad(x)}`; };
function randInt(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
function shuffle(list) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const isBreak = b => /interv|ricrea|pausa/i.test(b.name || '');
function absentToday() { if (S.absent.date !== todayKey()) { S.absent = {date: todayKey(), names: []}; save(); } return S.absent.names; }
const presentStudents = () => { const ab = absentToday(); return S.students.filter(n => !ab.includes(n)); };
function toast(msg) { const n = document.querySelector('#board-toast'); n.innerHTML = `<div>${esc(msg)}</div>`; clearTimeout(toast.t); toast.t = setTimeout(() => n.innerHTML = '', 3200); }
let audioCtx = null;
function audio() { try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch {} return audioCtx; }
function tone(freq, at, dur, vol = .25) {
  const ctx = audio(); if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + at);
  g.gain.linearRampToValueAtTime(vol, ctx.currentTime + at + .02);
  g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + at + dur);
  o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + dur + .05);
}

/* ---------- Icone ---------- */
const P = {
  dash: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 8v4l3 2"/>',
  pen: '<path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/><path d="M14 6l3 3"/>',
  draw: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6M19 5l1.5 1.5"/>',
  groups: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14 15.5c.9-.6 1.9-.9 3-.9 2.8 0 5 2.2 5 5"/>',
  settings: '<path d="M18.98 9.87 L21.35 9.84 L21.35 14.16 L18.98 14.13 L18.45 15.43 L20.14 17.09 L17.09 20.14 L15.43 18.45 L14.13 18.98 L14.16 21.35 L9.84 21.35 L9.87 18.98 L8.57 18.45 L6.91 20.14 L3.86 17.09 L5.55 15.43 L5.02 14.13 L2.65 14.16 L2.65 9.84 L5.02 9.87 L5.55 8.57 L3.86 6.91 L6.91 3.86 L8.57 5.55 L9.87 5.02 L9.84 2.65 L14.16 2.65 L14.13 5.02 L15.43 5.55 L17.09 3.86 L20.14 6.91 L18.45 8.57Z"/><circle cx="12" cy="12" r="3"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  back: '<path d="M19 12H5m7-7-7 7 7 7"/>',
  sound: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  muted: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 6 6M22 9l-6 6"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  exam: '<path d="M9 3h6l1 2h3v16H5V5h3l1-2Z"/><path d="m9 13 2 2 4-4"/>',
  book: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5v-15Z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3M8 7h8"/>',
  ext: '<path d="M13 5h6v6M19 5l-9 9"/><path d="M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6"/>',
  cast: '<path d="M3 8V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M3 12a9 9 0 0 1 9 9M3 16a5 5 0 0 1 5 5M3 20h.01"/>',
  apps: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"/>',
  play: '<path d="M7 4v16l13-8L7 4Z" fill="currentColor"/>',
  pause: '<path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2.3 5.7M4 20v-5h5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>'
};
const icon = (n, s = 24) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;

/* ---------- Navigazione ---------- */
const VIEWS = [
  ['dash', 'dash', 'Schermo', 'Orologio, campanella e impegni della classe'],
  ['disegna', 'pen', 'Disegna', 'Scrivi e disegna con penna o dita'],
  ['proietta', 'cast', 'Proietta', 'Lo schermo di un PC o la fotocamera di un telefono, senza cavi'],
  ['estrai', 'draw', 'Estrai', 'Estrattore equo per le interrogazioni'],
  ['timer', 'timer', 'Timer', 'Conto alla rovescia'],
  ['verifica', 'exam', 'Verifica', 'Modalità verifica'],
  ['gruppi', 'groups', 'Gruppi', 'Gruppi casuali bilanciati'],
  ['ebook', 'book', 'Ebook', 'Libri di testo della classe, divisi per materia'],
  ['impostazioni', 'settings', 'Impostazioni', 'Studenti, orario e backup']
];
let route = 'dash';
let cleanup = null;
const routeFromHash = () => { const r = location.hash.replace(/^#\/?/, ''); return VIEWS.some(v => v[0] === r) ? r : 'dash'; };

/* ---------- Video di sfondo (assets/sfondi/sfondi.json) ---------- */
const BG_DIR = 'assets/sfondi/';
let backgrounds = [];
const validFile = f => /^[\w.-]+\.(mp4|webm)$/i.test(f || '');
const validImg = f => /^[\w.-]+\.(jpe?g|png|webp)$/i.test(f || '');
const validDay = d => /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d || '');
function inRange(t, from, to) { return from <= to ? (t >= from && t <= to) : (t >= from || t <= to); }
const BG_REMOTE = /^https:\/\/[a-z0-9.-]+\.supabase\.co\/storage\/v1\/object\/public\/sfondi\/[\w./-]+\.(mp4|webm)$/i;
function currentBackground() {
  if (S.bg === 'none') return null;
  // Video caricato dalla classe (Impostazioni → Classe): ha la precedenza.
  const pv = profile().video;
  if (pv && BG_REMOTE.test(pv.url) && (S.bg === 'auto' || S.bg === 'class' || !S.bg)) return {file: pv.url, poster: '', titolo: String(pv.title || 'Video della classe').slice(0, 60), remote: true};
  if (S.bg && S.bg !== 'auto') { const chosen = backgrounds.find(b => b.file === S.bg); if (chosen) return chosen; }
  const now = new Date(), t = `${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return backgrounds.find(b => validDay(b.dal) && validDay(b.al) && inRange(t, b.dal, b.al))
    || backgrounds.find(b => !b.dal && !b.al) || null;
}
let shownBg = null;
async function loadBackgrounds() {
  try {
    const r = await fetch(BG_DIR + 'sfondi.json', {cache: 'no-cache'});
    if (!r.ok) return;
    const data = await r.json();
    // «classi»: ["5a"] limita un video a quelle classi (senza «classi» vale per tutte).
    backgrounds = (Array.isArray(data.sfondi) ? data.sfondi : []).filter(b => b && validFile(b.file) && (!Array.isArray(b.classi) || b.classi.map(c => String(c).toLowerCase()).includes(CLS)))
      .map(b => ({file: b.file, poster: validImg(b.poster) ? b.poster : '', titolo: String(b.titolo || b.file).slice(0, 60), dal: b.dal || '', al: b.al || ''}));
  } catch { backgrounds = []; }
  const now = currentBackground()?.file || null;
  if (now !== shownBg && route === 'dash') refreshDashboardBackground();
  else if (now !== shownBg && route === 'impostazioni') render();
}
function bgVideo(bg) {
  // Fluidità «minima»: al posto del video la sua immagine fissa.
  if (perfLevel() === 'min' && bg.poster) return `<img class="bg-video bg-still" src="${BG_DIR}${esc(bg.poster)}" alt=""><div class="bg-shade"></div>`;
  // Non precaricare l'intero video: lascia banda e memoria al calendario e all'interfaccia.
  return `<video class="bg-video" src="${bg.remote ? esc(bg.file) : BG_DIR + esc(bg.file)}" ${bg.poster ? `poster="${BG_DIR}${esc(bg.poster)}"` : ''} autoplay ${bgMuted ? 'muted' : ''} loop playsinline preload="metadata" tabindex="-1"></video><div class="bg-shade"></div>`;
}
// Controlli del video: muto all'avvio; l'audio si attiva senza uscire dalla schermata.
let bgMuted = true;
let bgFull = false;
function videoControls() {
  return `<div class="vid-ctrl">
    <button class="vbtn" data-act="bg-mute" aria-label="${bgMuted ? 'Attiva audio' : 'Disattiva audio'}" title="${bgMuted ? 'Attiva audio' : 'Disattiva audio'}">${icon(bgMuted ? 'muted' : 'sound')}</button>
    <button class="vbtn" data-act="bg-full" aria-label="${bgFull ? 'Esci da schermo intero' : 'Video a schermo intero'}" title="${bgFull ? 'Esci da schermo intero' : 'Video a schermo intero'}">${icon(bgFull ? 'shrink' : 'full')}</button></div>`;
}
function paintVideoControls() { const c = document.querySelector('.vid-ctrl'); if (c) c.outerHTML = videoControls(); }
function refreshDashboardBackground() {
  const stage = document.querySelector('.stage');
  if (!stage || route !== 'dash') return;
  const bg = currentBackground();
  const next = bg?.file || null;
  if (next === shownBg) return;
  shownBg = next;
  stage.classList.toggle('with-bg', !!bg);
  stage.querySelectorAll('.bg-video, .bg-shade').forEach(el => el.remove());
  if (bg) stage.insertAdjacentHTML('afterbegin', bgVideo(bg));
  const clock = stage.querySelector('.clock-card');
  const controls = clock?.querySelector('.vid-ctrl');
  if (bg && clock && !controls) clock.insertAdjacentHTML('beforeend', videoControls());
  else if (!bg && controls) controls.remove();
  resumeDecor();
}
function setVideoFull(on) {
  bgFull = on;
  document.body.classList.toggle('video-full', on);
  if (!IN_APP && document.fullscreenEnabled) {
    if (on && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  paintVideoControls();
}

function shell() {
  const v = VIEWS.find(x => x[0] === route);
  const bg = route === 'dash' ? currentBackground() : null;
  shownBg = currentBackground()?.file || null;
  return `<div class="board">
  <nav class="rail" aria-label="Strumenti">
    <div class="rail-brand"><span>${esc(profile().name.replace(/\s.*$/, '').slice(0, 4))}</span></div>
    ${VIEWS.filter(([r]) => r !== 'impostazioni').map(([r, ic, t]) => `<button class="rail-btn ${route === r ? 'on' : ''}" data-go="${r}" ${route === r ? 'aria-current="page"' : ''}>${icon(ic)}${t}</button>`).join('')}
    ${BRIDGE ? `<button class="rail-btn" data-act="open-browser">${icon('globe')}Browser</button>` : ''}
    ${BRIDGE?.listApps ? `<button class="rail-btn" data-act="apps-open">${icon('apps')}App</button>` : ''}
    <div class="rail-space"></div>
    <button class="rail-btn ${route === 'impostazioni' ? 'on' : ''}" data-go="impostazioni">${icon('settings')}Impostazioni</button>
    <a class="rail-btn" href="./" title="Torna a 5AHub">${icon('back')}Sito</a>
  </nav>
  <section class="stage ${bg ? 'with-bg' : ''}">${bg ? bgVideo(bg) : ''}
    <header class="topline">
      <div><h1>${esc(v[2] === 'Schermo' ? 'Lavagna ' + profile().name : v[2])}</h1><div class="sub">${esc(v[3])}</div></div>
      <div class="top-tools">${appUpdate ? `<button class="btn small upd-pill" data-act="app-update">Aggiorna app ${esc(appUpdate.versionName)}</button>` : ''}<span id="timer-pill"></span>${route !== 'dash' ? '<span class="mini-clock" id="mini-clock"></span>' : ''}${IN_APP ? '' : `<button class="btn icon ghost" data-act="fullscreen" title="Schermo intero" aria-label="Schermo intero">${icon('full')}</button>`}</div>
    </header>
    <main class="view" id="view">${VIEW_HTML[route]()}</main>
  </section></div>`;
}
function render() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  if (bgFull) { bgFull = false; document.body.classList.remove('video-full'); }
  timerEditing = false;
  route = routeFromHash();
  document.body.dataset.view = route;
  root.innerHTML = shell();
  document.title = (VIEWS.find(v => v[0] === route)[2]) + ` · Lavagna ${profile().name}`;
  applyAccent();
  cleanup = MOUNT[route]?.() || null;
  tick(); timerPaint(); fitAgenda();
  if (route === 'dash' && agendaReady) mountAgenda();
  resumeDecor();
}
function rerenderView() { if (cleanup) { try { cleanup(); } catch {} } document.querySelector('#view').innerHTML = VIEW_HTML[route](); cleanup = MOUNT[route]?.() || null; tick(); timerPaint(); }

/* ---------- 1. Schermo / dashboard ---------- */
function lessonsFor(day) { const t = S.timetable[day] || {}; return Object.values(t).some(x => String(x || '').trim()); }
function bellList() {
  return S.bells.map((b, i) => ({...b, i, s: toSec(b.start), e: toSec(b.end), brk: isBreak(b)}))
    .filter(b => b.s !== null && b.e !== null && b.e > b.s).sort((a, b) => a.s - b.s);
}
const subjectOf = (day, b) => String(S.timetable[day]?.[b.i] || '').trim();
const labelOf = (day, b) => b.brk ? b.name : (subjectOf(day, b) || b.name);
function periodHTML(now) {
  const day = now.getDay();
  const secs = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;
  let bells = bellList();
  if (lessonsFor(day)) { let last = -1; bells.forEach((b, k) => { if (!b.brk && subjectOf(day, b)) last = k; }); bells = bells.slice(0, last + 1); }
  const anyTimetable = Object.keys(S.timetable).some(d => lessonsFor(d));
  const off = noSchool(now);
  if (day === 0 || off || !bells.length || (anyTimetable && !lessonsFor(day))) {
    return `<div class="period"><div><div class="eyebrow">Oggi</div><div class="period-name">Niente lezioni</div><div class="period-meta">${esc(off ? off.name : 'Goditi la giornata.')}</div></div></div>`;
  }
  const lessons = bells.filter(b => !b.brk);
  const cur = bells.find(b => secs >= b.s && secs < b.e);
  const next = bells.find(b => b.s > secs);
  const nextLine = n => n ? `<div class="next-line">Poi: <b>${esc(labelOf(day, n))}</b> alle ${esc(n.start)}${!n.brk && subjectOf(day, n) ? ` · ${esc(n.name)}` : ''}</div>` : `<div class="next-line">È l'ultima ora della giornata.</div>`;
  if (cur) {
    const pct = Math.min(100, (secs - cur.s) / (cur.e - cur.s) * 100);
    const after = bells.find(b => b.s >= cur.e);
    return `<div class="period"><div><div class="eyebrow">${cur.brk ? 'Pausa' : 'Adesso'}</div><div class="period-name">${esc(labelOf(day, cur))}</div><div class="period-meta">${esc(cur.brk ? '' : cur.name + ' · ')}${esc(cur.start)}–${esc(cur.end)}</div></div>
      <div class="period-left"><small>CAMPANELLA TRA</small><b class="pl">${fmtDur(cur.e - secs)}</b></div>
      <div class="bar"><i style="transform:scaleX(${(pct / 100).toFixed(4)})"></i></div>${nextLine(after)}</div>`;
  }
  if (next && secs < bells[0].s) {
    return `<div class="period"><div><div class="eyebrow">Prima ora</div><div class="period-name">${esc(labelOf(day, next))}</div><div class="period-meta">Inizio alle ${esc(next.start)}</div></div><div class="period-left"><small>INIZIA TRA</small><b class="pl">${fmtDur(next.s - secs)}</b></div></div>`;
  }
  if (next) {
    return `<div class="period"><div><div class="eyebrow">Cambio ora</div><div class="period-name">${esc(labelOf(day, next))}</div><div class="period-meta">${esc(next.name)} · ${esc(next.start)}</div></div><div class="period-left"><small>INIZIA TRA</small><b class="pl">${fmtDur(next.s - secs)}</b></div></div>`;
  }
  return `<div class="period"><div><div class="eyebrow">Fine giornata</div><div class="period-name">Lezioni finite</div><div class="period-meta">${lessons.length} ore oggi. Buon pomeriggio!</div></div></div>`;
}
let calendarSources = [];
let agendaReady = false;
function agendaUrl() {
  const raw = profile().calendar;
  if (!raw) return '';
  const id = calendarIdOf(raw);
  // 5A: l'indirizzo di config.js con i calendari aggiuntivi; altre classi: il calendario pubblico indicato.
  const base = /^https:\/\/calendar\.google\.com\/calendar\/embed/.test(raw) ? raw : (id ? `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(id)}&ctz=Europe%2FRome` : '');
  if (!base) return '';
  try {
    const u = new URL(base);
    if (u.protocol !== 'https:') return '';
    const colors = u.searchParams.getAll('color');
    for (let i = colors.length; i < u.searchParams.getAll('src').length; i++) u.searchParams.append('color', '#3F51B5');
    if (IS5A) for (const s of calendarSources) { u.searchParams.append('src', s.calendar_id); u.searchParams.append('color', s.color); }
    for (const [k, v] of Object.entries({mode: 'AGENDA', showTitle: '0', showNav: '0', showPrint: '0', showTabs: '0', showCalendars: '0', showTz: '0', showDate: '0', hl: 'it'})) u.searchParams.set(k, v);
    return u.toString();
  } catch { return ''; }
}
function todayHTML(now) {
  const day = now.getDay();
  const secs = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const off = noSchool(now);
  if (off) return `<p class="muted">Oggi niente lezioni: ${esc(off.name.toLowerCase())}.</p>`;
  if (!lessonsFor(day)) return '<p class="muted">Oggi niente lezioni.</p>';
  // Ore consecutive con la stessa materia diventano un solo blocco (es. Informatica 3ª-4ª).
  // Gli intervalli compaiono solo tra due ore di lezione della giornata.
  const rows = [];
  for (const b of bellList()) {
    if (b.brk) { rows.push({brk: true, sub: b.name || 'Intervallo', s: b.s, e: b.e, start: b.start, end: b.end}); continue; }
    const sub = subjectOf(day, b); if (!sub) continue;
    const prev = rows[rows.length - 1];
    if (prev && !prev.brk && prev.sub === sub && prev.e === b.s) { prev.e = b.e; prev.end = b.end; prev.n++; }
    else rows.push({sub, s: b.s, e: b.e, start: b.start, end: b.end, n: 1});
  }
  while (rows.length && rows[0].brk) rows.shift();
  while (rows.length && rows[rows.length - 1].brk) rows.pop();
  return `<ol class="today">${rows.map(r => {
    const st = secs >= r.e ? 'past' : secs >= r.s ? 'now' : '';
    if (r.brk) return `<li class="brk ${st}"><span class="t">${esc(r.start)}</span><span class="s">${esc(r.sub)}</span><span class="n">fino alle ${esc(r.end)}</span></li>`;
    return `<li class="${st}"><span class="t">${esc(r.start)}</span><span class="s">${esc(r.sub)}</span>${r.n > 1 ? `<span class="n">${r.n} ore</span>` : ''}</li>`;
  }).join('')}</ol>`;
}
const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function daysUntil(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return null;
  return Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - dayStart(new Date())) / 86400000);
}
function countdownsHTML() {
  const all = (S.countdowns || []).map(c => ({...c, n: daysUntil(c.date)})).filter(c => c.name && c.n !== null && c.n >= 0).sort((a, b) => a.n - b.n);
  const pinned = all.filter(c => c.pin).slice(0, 3);
  const list = [...all.filter(c => !c.pin).slice(0, 3 - pinned.length), ...pinned].sort((a, b) => a.n - b.n);
  const giorni = n => n === 0 ? 'oggi' : n === 1 ? '1 giorno' : `${n} giorni`;
  if (S.cdMode === 'bar') {
    // Barra: quanto è passato dall'inizio della scuola alla data dell'evento.
    return list.map(c => {
      const total = Math.max(1, daysBetween(SCHOOL_START, c.date));
      const pct = Math.max(0, Math.min(100, (total - c.n) / total * 100));
      return `<div class="cd cdbar ${c.pin ? 'pin' : ''}"><small>${esc(c.name)}</small><div class="cdtrack"><i style="transform:scaleX(${(pct / 100).toFixed(3)})"></i></div><span><b>${Math.floor(pct)}%</b> · ${giorni(c.n)}</span></div>`;
    }).join('');
  }
  return list.map(c => `<div class="cd ${c.pin ? 'pin' : ''}"><b>${c.n === 0 ? 'Oggi' : c.n}</b><span>${c.n === 0 ? '' : c.n === 1 ? 'giorno' : 'giorni'}</span><small>${esc(c.name)}</small></div>`).join('');
}
const SCHOOL_START = '2026-09-14';   // primo giorno di scuola 2026/27 (START del calendario di classe)
function daysBetween(a, b) {
  const p = x => { const [y, m, d] = x.split('-').map(Number); return new Date(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / 86400000);
}

/* Verifiche e interrogazioni dei prossimi 3 giorni di scuola, da Notion (funzione notion-calendar). */
const TEST_KINDS = /^(verifica|interrogazione)$/i;
let upcoming = null;        // null = non ancora caricato; [] = nessun impegno
let upcomingError = false;
function schoolDays(n) {
  const out = []; const d = dayStart(new Date());
  for (let i = 0; i < 21 && out.length < n; i++, d.setDate(d.getDate() + 1)) {
    const wd = d.getDay();
    if (wd !== 0 && !noSchool(d) && (lessonsFor(wd) || !Object.keys(S.timetable).some(k => lessonsFor(k)))) out.push(isoDay(d));
  }
  return out;
}
function dayLabelShort(iso) {
  const n = daysUntil(iso);
  if (n === 0) return 'Oggi';
  if (n === 1) return 'Domani';
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1, d).toLocaleDateString('it-IT', {weekday: 'short', day: 'numeric'});
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function nextTests() {
  const days = schoolDays(3);
  return (upcoming || []).filter(x => TEST_KINDS.test(x.kind || '') && days.includes(x.day));
}
function testsHTML() {
  if (!IS5A && !calendarIdOf(profile().calendar)) return '<p class="muted">Collega il Google Calendar della classe in Impostazioni → Classe: verifiche e interrogazioni compariranno qui.</p>';
  if (upcoming === null) return `<p class="muted">${upcomingError ? 'Calendario delle verifiche non raggiungibile.' : 'Caricamento…'}</p>`;
  const list = nextTests();
  if (!list.length) return '<p class="muted">Nessuna verifica nei prossimi 3 giorni di scuola.</p>';
  const shown = list.slice(0, 4);
  return `<ul class="tests">${shown.map(x => `<li><span class="when">${esc(dayLabelShort(x.day))}${x.time ? ` · ${esc(x.time)}` : ''}</span><span class="what"><b>${esc(x.kind)} di ${esc(x.subject)}</b>${x.title ? ` — ${esc(x.title)}` : ''}</span></li>`).join('')}</ul>${list.length > shown.length ? `<p class="muted" style="margin-top:.4em">e altre ${list.length - shown.length}</p>` : ''}`;
}
async function loadUpcoming() {
  if (!LIVE) return;
  try {
    // 5A: Notion. Altre classi: il loro Google Calendar pubblico (letto dalla funzione lavagna-appunti).
    const cal = calendarIdOf(profile().calendar);
    if (!IS5A && !cal) { upcoming = []; upcomingError = false; return; }
    const fn = IS5A ? 'notion-calendar?upcoming=1' : 'lavagna-appunti?ics=' + encodeURIComponent(cal);
    const r = await fetch(config.supabaseUrl.replace(/\/$/, '') + '/functions/v1/' + fn, {cache: 'no-cache', headers: IS5A ? {} : {apikey: config.supabasePublishableKey}});
    const data = await r.json();
    if (!r.ok || !data.ok || !Array.isArray(data.items)) throw Error(data.error || r.status);
    upcoming = data.items.filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.day)).map(x => ({day: x.day, time: /^\d{2}:\d{2}$/.test(x.time || '') ? x.time : '', kind: String(x.kind || ''), subject: String(x.subject || ''), title: String(x.title || '')}));
    upcomingError = false;
  } catch (e) { console.warn('Verifiche non disponibili', e); upcomingError = true; }
  const box = document.querySelector('#d-tests'); if (box) box.innerHTML = testsHTML();
}

function dashHTML() {
  const url = agendaUrl();
  return `<div class="dash">
    <div class="dash-left">
      <div class="clock-card"><div class="eyebrow">Classe ${esc(profile().name)}${profile().year ? ' · ' + esc(profile().year) : ''}</div><div class="big-time" id="d-time"></div><div class="big-date" id="d-date"></div><div class="countdowns ${S.cdMode === 'bar' ? 'bars' : ''}" id="d-count" data-act="cd-mode" role="button" tabindex="0" title="Tocca per cambiare visualizzazione" aria-label="Conti alla rovescia: tocca per passare da giorni a barra">${countdownsHTML()}</div>${currentBackground() ? videoControls() : ''}</div>
      <div class="panel" id="d-period"></div>
    </div>
    <div class="dash-right">
      <div class="panel"><h2>Oggi</h2><div id="d-today">${todayHTML(new Date())}</div></div>
      <div class="panel"><h2>Verifiche in arrivo</h2><div id="d-tests">${testsHTML()}</div></div>
      <div class="panel agenda"><h2>Prossimi impegni</h2><div class="frame" id="d-agenda">${url ? '<div class="calendar-loading">Caricamento calendario…</div>' : '<div class="empty">Calendario non configurato.</div>'}</div></div>
    </div></div>`;
}
function mountAgenda() {
  const box = document.querySelector('#d-agenda');
  if (!box) return;
  const url = agendaUrl();
  if (!url) { box.innerHTML = '<div class="empty">Calendario non configurato.</div>'; return; }
  let frame = box.querySelector('iframe');
  if (!frame) {
    frame = document.createElement('iframe');
    frame.title = 'Prossimi impegni della classe';
    frame.loading = 'lazy';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.dataset.src = '';
    box.replaceChildren(frame);
  }
  // Imposta src solo quando l'URL cambia: gli aggiornamenti della dashboard non riavviano Google Calendar.
  if (frame.dataset.src === url) return;
  frame.dataset.src = url;
  const start = () => { if (frame.isConnected && frame.dataset.src === url) frame.src = url; };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(start, {timeout: 1800});
  else setTimeout(start, 250);
}
async function loadRemote() {
  if (!db) { agendaReady = true; if (route === 'dash') mountAgenda(); return; }
  try {
    const src = await db.from('hub_calendar_sources').select('subject,calendar_id,color').order('subject');
    if (!src.error) calendarSources = (src.data || []).filter(x => x.calendar_id && /^#[0-9a-f]{6}$/i.test(x.color));
  } catch (e) { console.warn('Dati del portale non disponibili', e); }
  finally { agendaReady = true; if (route === 'dash') mountAgenda(); }
}
// Il calendario usa lo spazio che resta nella colonna; se è troppo poco viene nascosto.
function fitAgenda() {
  const col = document.querySelector('.dash-right'), ag = col?.querySelector('.agenda');
  if (!ag) return;
  const gap = parseFloat(getComputedStyle(col).rowGap) || 0;
  const others = [...col.children].filter(x => x !== ag).reduce((h, x) => h + x.offsetHeight + gap, 0);
  ag.style.display = col.clientHeight - others < 240 ? 'none' : '';
}
window.addEventListener('resize', fitAgenda);
function tick() {
  const now = new Date();
  const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const mini = document.querySelector('#mini-clock'); if (mini) mini.textContent = hm;
  examTick();
  if (route !== 'dash') return;
  if (now.getSeconds() % 5 === 0) fitAgenda();
  const t = document.querySelector('#d-time');
  if (t) {
    // Solo i testi che cambiano: niente ricostruzione del DOM ogni secondo.
    if (t.childNodes.length !== 2) t.innerHTML = `<span>${hm}</span><small>${pad(now.getSeconds())}</small>`;
    else { if (t.firstChild.textContent !== hm) t.firstChild.textContent = hm; t.lastChild.textContent = pad(now.getSeconds()); }
  }
  const d = document.querySelector('#d-date');
  if (d && (!d.textContent || now.getSeconds() === 0)) { const t2 = now.toLocaleDateString('it-IT', {weekday: 'long', day: 'numeric', month: 'long'}); const v = t2.charAt(0).toUpperCase() + t2.slice(1); if (d.textContent !== v) d.textContent = v; }
  const p = document.querySelector('#d-period'); if (p) patchPeriod(p, now);
  const td = document.querySelector('#d-today'); if (td && now.getSeconds() === 0) td.innerHTML = todayHTML(now);
  restTick(now);
  if (now.getSeconds() === 0) { const c = document.querySelector('#d-count'); if (c) c.innerHTML = countdownsHTML(); const t2 = document.querySelector('#d-tests'); if (t2) t2.innerHTML = testsHTML(); }
}

// La campanella si ridisegna solo quando cambia ora/pausa; ogni secondo si aggiornano
// soltanto il numero del conto alla rovescia e la scala della barra (gestita dalla GPU).
function patchPeriod(p, now) {
  const html = periodHTML(now);
  const key = html.replace(/<b class="pl">[^<]*<\/b>/, '').replace(/scaleX\([^)]*\)/, '');
  if (p.dataset.key !== key || !p.firstChild) { p.dataset.key = key; p.innerHTML = html; return; }
  const left = html.match(/<b class="pl">([^<]*)<\/b>/), sc = html.match(/scaleX\([^)]*\)/);
  const pl = p.querySelector('.pl'); if (pl && left && pl.textContent !== left[1]) pl.textContent = left[1];
  const bar = p.querySelector('.bar i'); if (bar && sc) bar.style.transform = sc[0];
}

/* ---------- 2. Estrattore equo ---------- */
let rolling = false;
let lastPick = '';
function drawPool() { const present = presentStudents(); return present.filter(n => !S.drawn.includes(n)); }
function drawHTML() {
  if (!S.students.length) return `<div class="panel empty"><strong>Nessuno studente</strong>Aggiungi i nomi della classe nelle impostazioni: restano salvati solo su questa lavagna.<div style="margin-top:1.2em"><button class="btn primary" data-go="impostazioni">${icon('settings')} Apri impostazioni</button></div></div>`;
  const present = presentStudents();
  const pool = drawPool();
  const done = present.length > 0 && !pool.length;
  const ab = absentToday();
  return `<div class="draw">
    <div class="draw-stage"><div class="confetti" id="confetti"></div>
      <div class="eyebrow">${done ? 'Giro completato' : 'Interrogazione'}</div>
      <div class="draw-name ${lastPick ? 'done' : ''}" id="draw-name">${esc(done ? 'Tutti interrogati!' : (lastPick || 'Chi sarà?'))}</div>
      <div class="draw-info">${pool.length} ${pool.length === 1 ? 'rimasto' : 'rimasti'} su ${present.length} presenti · estrae solo chi non è ancora uscito in questo giro</div>
      <div class="row" style="justify-content:center">
        ${done ? `<button class="btn huge primary" data-act="new-round">${icon('reset', 34)} Nuovo giro</button>` : `<button class="btn huge primary" data-act="draw" ${rolling ? 'disabled' : ''}>${icon('draw', 34)} Estrai</button>`}
        <button class="btn" data-act="undo-draw" ${S.drawn.length ? '' : 'disabled'} title="Rimetti nel mazzo l'ultimo estratto">${icon('undo')} Annulla ultima</button>
      </div>
    </div>
    <div class="panel roster"><h2>La classe</h2>
      <p class="legend">Tocca un nome per segnarlo assente oggi (si azzera domani). Barrato = già uscito in questo giro.</p>
      <div class="roster-list">${S.students.map(n => `<button class="chip ${ab.includes(n) ? 'absent' : S.drawn.includes(n) ? 'drawn' : ''}" data-act="toggle-absent" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <div class="row" style="margin-top:1em"><button class="btn small danger" data-act="new-round">${icon('reset', 18)} Ricomincia il giro</button></div>
    </div></div>`;
}
function confetti() {
  const box = document.querySelector('#confetti'); if (!box) return;
  box.innerHTML = Array.from({length: 60}, () => `<i style="left:${randInt(100)}%;background:${GROUP_COLORS[randInt(GROUP_COLORS.length)]};animation-delay:${randInt(400)}ms;animation-duration:${1400 + randInt(1200)}ms"></i>`).join('');
  setTimeout(() => { if (box.isConnected) box.innerHTML = ''; }, 3000);
}
function doDraw() {
  const pool = drawPool();
  if (rolling || !pool.length) return;
  rolling = true;
  const winner = pool[randInt(pool.length)];
  const names = presentStudents();
  const el = document.querySelector('#draw-name');
  const btn = document.querySelector('[data-act="draw"]'); if (btn) btn.disabled = true;
  el.classList.remove('done'); el.classList.add('rolling');
  let delay = 45, i = randInt(names.length), elapsed = 0;
  const step = () => {
    if (route !== 'estrai' || !el.isConnected) { rolling = false; return; }
    if (elapsed > 2300) {
      S.drawn.push(winner); S.history.unshift({name: winner, at: new Date().toISOString()}); S.history = S.history.slice(0, 300); save();
      lastPick = winner; rolling = false;
      tone(660, 0, .15); tone(880, .12, .3);
      rerenderView(); confetti(); return;
    }
    el.textContent = names[i++ % names.length];
    tone(300 + randInt(200), 0, .04, .06);
    elapsed += delay; delay = Math.min(320, delay * 1.13);
    setTimeout(step, delay);
  };
  step();
}

/* ---------- 3. Timer (continua anche cambiando strumento) ---------- */
const T = {total: S.timerLast || 600, left: S.timerLast || 600, running: false, endAt: 0, finished: false, iv: 0};
function timerHTML() {
  const presets = [30, 60, 120, 180, 300, 600, 900, 1200, 1800, 2700, 3600];
  const label = sec => sec < 60 ? `${sec} s` : `${sec / 60} min`;
  return `<div class="timer" id="t-root">
    <div class="ring"><svg viewBox="0 0 200 200"><circle class="track" cx="100" cy="100" r="88"/><circle class="prog" id="t-prog" cx="100" cy="100" r="88" stroke-dasharray="552.92" stroke-dashoffset="0"/></svg>
      <div class="ring-text">
        <button class="ring-time" id="t-time" data-act="t-edit" title="Tocca per scrivere il tempo" aria-label="Tempo del timer: tocca per scriverlo"></button>
        <input id="t-input" class="t-input" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" aria-label="Scrivi il tempo: ore, minuti, secondi">
        <div class="ring-label" id="t-label"></div></div></div>
    <div class="row" style="justify-content:center">
      <button class="btn" data-act="t-add" data-sec="-60">−1 min</button>
      <button class="btn" data-act="t-add" data-sec="-10">−10 s</button>
      <button class="btn huge primary" data-act="t-toggle" id="t-btn"></button>
      <button class="btn" data-act="t-add" data-sec="10">+10 s</button>
      <button class="btn" data-act="t-add" data-sec="60">+1 min</button>
      <button class="btn icon" data-act="t-reset" title="Azzera" aria-label="Azzera">${icon('reset')}</button>
    </div>
    <div class="presets">${presets.map(sec => `<button class="btn small ${T.total === sec ? 'sel' : ''}" data-act="t-set" data-sec="${sec}">${label(sec)}</button>`).join('')}</div>
  </div>`;
}
function timerLeft() { return T.running ? Math.max(0, (T.endAt - Date.now()) / 1000) : T.left; }
function timerPaint() {
  const left = timerLeft();
  const pill = document.querySelector('#timer-pill');
  const setHTML = (el, h) => { if (el && el.__h !== h) { el.__h = h; el.innerHTML = h; } };   // tocca il DOM solo se cambia
  if (pill) setHTML(pill, (route !== 'timer' && (T.running || T.finished)) ? `<button class="btn small ${T.finished ? 'danger' : ''}" data-go="timer">${icon('timer', 18)} ${T.finished ? 'Tempo scaduto' : fmtDur(left)}</button>` : '');
  if (route !== 'timer') return;
  const q = s => document.querySelector(s);
  const prog = q('#t-prog'); if (!prog) return;
  const frac = T.total ? left / T.total : 0;
  prog.style.strokeDashoffset = (552.92 * (1 - frac)).toFixed(2);
  prog.classList.toggle('warn', !T.finished && left <= Math.max(10, Math.min(60, T.total * .1)) && left > 0);
  prog.classList.toggle('end', T.finished);
  if (!timerEditing) { const tt = q('#t-time'), v = fmtDur(left); if (tt.textContent !== v) tt.textContent = v; }
  if (timerEditing) return;
  q('#t-label').textContent = T.finished ? 'Tempo scaduto!' : T.running ? 'In corso' : left < T.total ? 'In pausa' : 'Tocca il numero per scriverlo';
  q('#t-root').classList.toggle('finished', T.finished);
  setHTML(q('#t-btn'), T.running ? `${icon('pause', 34)} Pausa` : `${icon('play', 34)} ${left < T.total && left > 0 ? 'Riprendi' : 'Avvia'}`);
}
function timerStart() {
  audio();
  if (T.left <= 0 || T.finished) T.left = T.total;
  T.finished = false; T.running = true; T.endAt = Date.now() + T.left * 1000;
  clearInterval(T.iv); T.iv = setInterval(timerTick, 200); timerPaint();
}
function timerPause() { T.left = timerLeft(); T.running = false; clearInterval(T.iv); timerPaint(); }
function timerTick() {
  if (T.running && T.endAt <= Date.now()) {
    T.running = false; T.left = 0; T.finished = true; clearInterval(T.iv);
    [0, .5, 1].forEach((d, i) => tone(i === 2 ? 1046 : 784, d, .4, .35));
    if (route !== 'timer') toast('⏰ Tempo scaduto!');
  }
  timerPaint();
}
// Scrittura con la tastiera: le cifre si riempiono da destra (es. 230 = 2:30, 13000 = 1:30:00).
let timerEditing = false, timerDigits = '';
function digitsToSec(d) { const p = d.padStart(6, '0'); return +p.slice(0, 2) * 3600 + +p.slice(2, 4) * 60 + +p.slice(4, 6); }
function paintTimerDigits() {
  const p = timerDigits.padStart(6, '0'), lead = 6 - timerDigits.length;
  const parts = [p.slice(0, 2), p.slice(2, 4), p.slice(4, 6)];
  let k = 0;
  const html = parts.map(x => [...x].map(ch => `<span class="${k++ < lead ? 'dim' : ''}">${ch}</span>`).join('')).join('<span class="dim">:</span>');
  const t = document.querySelector('#t-time'); if (t) t.innerHTML = html;
  const l = document.querySelector('#t-label'); if (l) l.textContent = timerDigits ? `= ${fmtDur(digitsToSec(timerDigits))} · Invio per confermare` : 'Scrivi le cifre: ore, minuti, secondi';
}
function startTimerEdit() {
  if (T.running) timerPause();
  const inp = document.querySelector('#t-input'); if (!inp) return;
  timerEditing = true; timerDigits = '';
  document.querySelector('#t-root').classList.add('editing');
  inp.value = ''; inp.focus(); paintTimerDigits();
}
function endTimerEdit(apply) {
  if (!timerEditing) return;
  timerEditing = false;
  document.querySelector('#t-root')?.classList.remove('editing');
  const sec = digitsToSec(timerDigits);
  // Niente rerender: così un tocco su «Avvia» subito dopo parte già con il tempo scritto.
  if (apply && sec > 0) { timerSet(Math.min(sec, 24 * 3600 - 1)); document.querySelectorAll('[data-act=t-set]').forEach(b => b.classList.toggle('sel', +b.dataset.sec === T.total)); }
  timerPaint();
  document.querySelector('#t-input')?.blur();
}
function timerSet(sec) { clearInterval(T.iv); Object.assign(T, {total: sec, left: sec, running: false, finished: false}); S.timerLast = sec; save(); }

/* ---------- 4b. Modalità verifica ---------- */
let examDraft = null;   // {subject, end: 'HH:MM'} mentre si prepara
let examRang = false;
const hhmm = sec => `${pad(Math.floor(sec / 3600) % 24)}:${pad(Math.floor(sec % 3600 / 60))}`;
function lessonEnds() {
  // Fine dell'ora in corso (o della prossima, se siamo in pausa) e dell'ora successiva.
  const now = new Date(), day = now.getDay();
  const secs = now.getHours() * 3600 + now.getMinutes() * 60;
  const lessons = bellList().filter(b => !b.brk && (!lessonsFor(day) || subjectOf(day, b)));
  const i = lessons.findIndex(b => b.e > secs);
  return i < 0 ? [] : lessons.slice(i, i + 2).map(b => ({end: b.end, sub: subjectOf(day, b)}));
}
function examSubjects() {
  const day = new Date().getDay();
  const today = (upcoming || []).filter(x => TEST_KINDS.test(x.kind) && daysUntil(x.day) === 0).map(x => x.subject);
  const ends = lessonEnds();
  const lesson = ends[0]?.sub ? [ends[0].sub] : [];
  const all = Object.values(S.timetable[day] || {}).map(x => String(x || '').trim()).filter(Boolean);
  return [...new Set([...today, ...lesson, ...all])].slice(0, 8);
}
function newDraft() {
  const ends = lessonEnds();
  const subs = examSubjects();
  const now = new Date();
  const fallback = hhmm(now.getHours() * 3600 + now.getMinutes() * 60 + 3600);
  return {subject: subs[0] || '', end: ends[0]?.end || fallback};
}
function examEndDate(hm) {
  const [h, m] = hm.split(':').map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  if (d <= new Date()) d.setDate(d.getDate() + 1);
  return d;
}
function examHTML() {
  if (S.exam) {
    const end = new Date(S.exam.end);
    return `<div class="exam" id="exam">
      <div class="eyebrow">Verifica in corso</div>
      <div class="exam-subject">${esc(S.exam.subject || 'Verifica')}</div>
      <div class="exam-due">Consegna alle <b>${pad(end.getHours())}:${pad(end.getMinutes())}</b></div>
      <div class="exam-left" id="x-left"></div>
      <div class="exam-bar"><i id="x-bar"></i></div>
      <div class="exam-foot"><span class="exam-now" id="x-now"></span>
        <div class="row"><button class="btn small ghost" data-act="x-more">+5 min</button><button class="btn small danger" data-act="x-stop">Termina</button></div></div>
    </div>`;
  }
  examDraft ||= newDraft();
  const ends = lessonEnds();
  const quick = [
    ...ends.map((e, i) => [e.end, i === 0 ? `Fine di quest'ora · ${e.end}` : `Fine dell'ora dopo · ${e.end}`]),
    ...[30, 60].map(m => { const d = new Date(Date.now() + m * 60000); const v = `${pad(d.getHours())}:${pad(d.getMinutes())}`; return [v, `Tra ${m} minuti · ${v}`]; })
  ];
  const subs = examSubjects();
  return `<div class="exam-setup">
    <div class="panel"><h2>Materia</h2>
      <div class="row">${subs.map(x => `<button class="btn small ${examDraft.subject === x ? 'sel' : ''}" data-act="x-sub" data-sub="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <input type="text" id="x-subject" maxlength="40" value="${esc(examDraft.subject)}" placeholder="Oppure scrivi la materia" style="margin-top:12px" aria-label="Materia"></div>
    <div class="panel"><h2>Consegna</h2>
      <div class="row">${quick.map(([v, t]) => `<button class="btn small ${examDraft.end === v ? 'sel' : ''}" data-act="x-end" data-end="${v}">${esc(t)}</button>`).join('')}</div>
      <div class="row" style="margin-top:16px;justify-content:center"><button class="btn" data-act="x-adj" data-min="-5">−5 min</button><div class="x-time">${esc(examDraft.end)}</div><button class="btn" data-act="x-adj" data-min="5">+5 min</button></div></div>
    <div class="row" style="justify-content:center"><button class="btn huge primary" data-act="x-start">${icon('exam', 34)} Inizia la verifica</button></div>
    <p class="hint" style="text-align:center">Durante la verifica la lavagna mostra solo materia, ora di consegna e tempo rimasto.</p>
  </div>`;
}
function examTick() {
  if (route !== 'verifica' || !S.exam) return;
  const now = Date.now(), start = new Date(S.exam.start).getTime(), end = new Date(S.exam.end).getTime();
  const left = (end - now) / 1000;
  const el = document.querySelector('#x-left'); if (!el) return;
  const over = left <= 0;
  el.textContent = over ? 'Tempo scaduto' : fmtDur(left);
  document.querySelector('#exam').classList.toggle('over', over);
  document.querySelector('#exam').classList.toggle('last', !over && left <= 300);
  document.querySelector('#x-bar').style.transform = `scaleX(${Math.min(1, Math.max(0, (now - start) / (end - start))).toFixed(4)})`;
  const d = new Date(); document.querySelector('#x-now').textContent = `Ora: ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (over && !examRang) { examRang = true; [0, .45, .9].forEach(t => tone(660, t, .35, .3)); }
}

/* ---------- 4c. Ebook (dati in assets/libri.js, condivisi col sito) ---------- */
function ebookHTML() {
  const L = window.HUB_LIBRI;
  if (!L) return '<div class="panel empty"><strong>Elenco libri non disponibile</strong>Ricarica la pagina.</div>';
  const P = L.piattaforme;
  const safeUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
  return `<div class="ebooks">${L.materie.map(m => `<section class="panel ebook-sub"><h2>${esc(m.materia)}</h2>${m.libri.map(b => {
    const p = P[b.piattaforma] || {}; const url = safeUrl(p.url);
    return `<a class="ebook-item" ${url ? `href="${esc(url)}" target="_blank" rel="noopener noreferrer"` : ''}>
      <span class="ebook-t">${esc(b.titolo)}</span><span class="ebook-m">${esc(b.editore)}${b.nota ? ` · ${esc(b.nota)}` : ''}</span>
      <span class="ebook-p">${icon('ext', 16)} ${esc(p.nome || '')}</span></a>`;
  }).join('')}</section>`).join('')}</div>
  <p class="hint" style="text-align:center;margin-top:12px">Si apre il sito dell'editore: accedi con il tuo account. La lavagna non salva password.</p>`;
}

/* ---------- 4. Gruppi ---------- */
function makeGroups() {
  const people = shuffle(presentStudents());
  if (!people.length) return [];
  const k = S.groupMode === 'groups' ? Math.min(S.groupN, people.length) : Math.ceil(people.length / S.groupN);
  const groups = Array.from({length: k}, () => []);
  people.forEach((p, i) => groups[i % k].push(p));
  return groups;
}
function groupsHTML() {
  if (!S.students.length) return `<div class="panel empty"><strong>Nessuno studente</strong>Aggiungi i nomi nelle impostazioni per creare i gruppi.<div style="margin-top:1.2em"><button class="btn primary" data-go="impostazioni">${icon('settings')} Apri impostazioni</button></div></div>`;
  const n = presentStudents().length;
  return `<div class="groups-top">
      <div class="row">
        <button class="btn ${S.groupMode === 'groups' ? 'sel' : ''}" data-act="g-mode" data-mode="groups">Numero di gruppi</button>
        <button class="btn ${S.groupMode === 'size' ? 'sel' : ''}" data-act="g-mode" data-mode="size">Persone per gruppo</button>
        <div class="stepper"><button class="btn icon" data-act="g-step" data-d="-1" aria-label="Meno">−</button><b>${S.groupN}</b><button class="btn icon" data-act="g-step" data-d="1" aria-label="Più">+</button></div>
      </div>
      <div class="row"><span class="muted">${n} presenti</span><button class="btn huge primary" data-act="g-make">${icon('shuffle', 32)} Crea gruppi</button></div>
    </div>
    ${S.lastGroups.length ? `<div class="groups">${S.lastGroups.map((g, i) => `<div class="group" style="--c:${GROUP_COLORS[i % GROUP_COLORS.length]};animation-delay:${i * 70}ms"><h3>Gruppo ${i + 1}</h3><ul>${g.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>`).join('')}</div>` : '<div class="panel empty"><strong>Pronti?</strong>Scegli come dividere la classe e tocca «Crea gruppi». Gli assenti segnati in «Estrai» vengono esclusi.</div>'}`;
}

/* ---------- 5. Impostazioni ---------- */
function classPanelHTML() {
  const pr = profile(), link = new URL('lavagna.html?classe=' + CLS, location.href).href;
  const off = pr.extraOff.map(h => `${h.from}${h.to !== h.from ? ' ' + h.to : ''} ${h.name || ''}`.trim()).join('\n');
  return `<div class="panel" style="grid-column:1/-1"><h2>Classe ${esc(pr.name)}</h2>
      <p class="muted">Questa lavagna è della classe <b>${esc(CLS.toUpperCase())}</b>. Ogni classe ha orario, studenti, video, colore e calendario suoi. Le modifiche valgono per tutti i dispositivi della classe.</p>
      <div class="class-grid">
        <label>Nome mostrato<input type="text" id="c-name" maxlength="24" value="${esc((S.profile || {}).name || '')}" placeholder="${esc(pr.name)}"></label>
        <label>Anno scolastico<input type="text" id="c-year" maxlength="12" value="${esc((S.profile || {}).year || '')}" placeholder="${esc(config.academicYear || '2026/27')}"></label>
        <label class="wide">Google Calendar della classe (link pubblico o ID)<input type="text" id="c-cal" value="${esc(typeof (S.profile || {}).calendar === 'string' ? S.profile.calendar : (IS5A ? '' : ''))}" placeholder="${IS5A ? 'Vuoto = calendario della 5A' : 'https://calendar.google.com/calendar/embed?src=…'}" spellcheck="false"></label>
      </div>
      <p class="hint" id="c-cal-status">${IS5A ? 'Per la 5A le verifiche arrivano da Notion; qui puoi cambiare solo il calendario degli impegni.' : 'In Google Calendar: Impostazioni del calendario → «Rendi disponibile pubblicamente», poi copia «URL pubblico» o «ID calendario». Gli eventi con «Verifica» o «Interrogazione» nel titolo compaiono in «Verifiche in arrivo».'}</p>
      <div class="row" style="margin-top:1em"><span class="muted">Colore</span>${ACCENTS.map(([c, n]) => `<button class="swatch ${pr.accent === c || (!pr.accent && c === ACCENTS[0][0]) ? 'sel' : ''}" style="--c:${c}" data-act="c-accent" data-v="${c}" title="${n}" aria-label="${n}"></button>`).join('')}</div>
      <div class="row" style="margin-top:1em;align-items:center"><span class="muted">Video di sfondo</span>${pr.video ? `<b>${esc(pr.video.title || 'Video della classe')}</b><button class="btn small ghost" data-act="c-video-del">Rimuovi</button>` : '<span class="muted">nessuno</span>'}<label class="btn small">${pr.video ? 'Sostituisci' : 'Carica video'}<input type="file" id="c-video" accept="video/mp4,video/webm" hidden></label><span class="muted" id="c-video-status"></span></div>
      <p class="hint">MP4 o WebM fino a 50 MB, ad esempio 720p di 1–2 minuti in loop. Si vede sullo Schermo di tutte le lavagne della classe.</p>
      <label class="wide" style="display:block;margin-top:1em"><span class="muted">Altri giorni senza lezione (gite, uscite…): uno per riga, «AAAA-MM-GG [AAAA-MM-GG] nome»</span><textarea id="c-off" rows="3" spellcheck="false" placeholder="2027-03-16 2027-03-19 Gita">${esc(off)}</textarea></label>
      <details class="class-more"><summary>Link di questa classe e cambio classe</summary>
        <p class="muted">Per aprire la lavagna di questa classe su un altro dispositivo: <b>${esc(link.replace(/^https?:\/\//, ''))}</b> (poi il codice lavagna in «Sincronizzazione»).</p>
        <div class="row" style="margin-top:.8em;flex-wrap:nowrap"><input type="text" id="c-sw-code" placeholder="Codice classe (es. 4b)" maxlength="20" autocomplete="off" spellcheck="false"><input type="password" id="c-sw-pin" placeholder="Codice lavagna" autocomplete="off"><button class="btn small" data-act="c-switch">Passa a questa classe</button></div>
      </details></div>
    <div class="panel" style="grid-column:1/-1"><h2>Amministratore</h2><p class="muted">Con il codice amministratore gestisci tutte le classi. Resta solo in questa scheda del browser.</p>
      <div class="row" style="margin-top:1em;flex-wrap:nowrap"><input type="password" id="adm-pin" placeholder="Codice amministratore" autocomplete="off" value="${esc(admin.pin)}"><button class="btn small" data-act="adm-login">${admin.pin ? 'Aggiorna elenco' : 'Entra'}</button>${admin.pin ? '<button class="btn small ghost" data-act="adm-logout">Esci</button>' : ''}</div>
      <div id="adm-box">${admin.pin ? '<p class="hint">Caricamento…</p>' : ''}</div></div>`;
}
const admin = {pin: (() => { try { return sessionStorage.getItem('5ahub.admin') || ''; } catch { return ''; } })(), items: []};
async function loadAdmin() {
  const box = document.querySelector('#adm-box'); if (!box || !admin.pin) return;
  try {
    const r = await rpc('hub_admin_classes', {p_admin: admin.pin});
    if (!r.ok) throw Error(r.error);
    admin.items = r.items || [];
    const b = document.querySelector('#adm-box'); if (!b) return;
    b.innerHTML = `<div class="adm-list">${admin.items.map(c => `<div class="adm-row"><b>${esc(c.name)}</b><span class="muted">${esc(c.id)}${c.last_update ? ' · aggiornata ' + esc(new Date(c.last_update).toLocaleDateString('it-IT', {day: 'numeric', month: 'short'})) : ' · mai usata'}</span>
        <span class="adm-acts"><input type="password" id="adm-p-${esc(c.id)}" placeholder="Nuovo codice lavagna" autocomplete="off"><button class="btn small ghost" data-act="adm-setpin" data-id="${esc(c.id)}">Cambia codice</button>${c.id === CLS ? '<span class="muted">questa lavagna</span>' : `<button class="btn small" data-act="adm-open" data-id="${esc(c.id)}">Apri qui</button>`}${c.id !== '5a' ? `<button class="btn small danger" data-act="adm-del" data-id="${esc(c.id)}">Elimina</button>` : ''}</span></div>`).join('')}</div>
      <h3 style="margin:1.2em 0 .5em">Nuova classe</h3>
      <div class="row" style="flex-wrap:nowrap"><input type="text" id="adm-id" placeholder="Codice (es. 4b-inf)" maxlength="20" autocomplete="off" spellcheck="false"><input type="text" id="adm-name" placeholder="Nome (es. 4B INF)" maxlength="40"><input type="password" id="adm-newpin" placeholder="Codice lavagna" autocomplete="off"><button class="btn small primary" data-act="adm-save">Crea</button></div>
      <p class="hint">Alla classe servono solo il suo codice (per il link) e il suo codice lavagna. Tu puoi aprire qualsiasi classe anche con il codice amministratore.</p>`;
  } catch (e) {
    const b = document.querySelector('#adm-box');
    if (b) b.innerHTML = `<p class="sync-status err">${esc(/installate|404/.test(e.message) ? 'Gestione classi non ancora installata: esegui database/lavagna_classi.sql in Supabase.' : e.message)}</p>`;
    if (/errato/i.test(e.message)) { admin.pin = ''; try { sessionStorage.removeItem('5ahub.admin'); } catch {} }
  }
}
// Passa questo dispositivo a un'altra classe (controlla prima il codice) e ricarica.
async function switchClass(id, pin) {
  id = String(id || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{1,20}$/.test(id)) { toast('Codice classe non valido'); return; }
  if (!pin) { toast('Serve il codice lavagna della classe'); return; }
  try {
    const r = await rpc('hub_board_load', {p_pin: pin, p_class: id});
    if (!r.ok) throw Error(r.error);
    localStorage.setItem(CLASS_KEY, id);
    localStorage.setItem(id === '5a' ? '5ahub.board.pin' : `5ahub.board.pin:${id}`, pin);
    toast(`Lavagna collegata alla classe ${r.name || id.toUpperCase()}`);
    setTimeout(() => { location.href = location.pathname; }, 600);
  } catch (e) { toast(e.message || 'Classe non raggiungibile'); }
}
function parseOff(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{4}-\d{2}-\d{2}))?\s*(.*)$/);
    return m ? {from: m[1], to: m[2] || m[1], name: (m[3] || 'Giorno senza lezione').slice(0, 40)} : null;
  }).filter(Boolean).slice(0, 30);
}
async function uploadClassVideo(file) {
  const st = document.querySelector('#c-video-status');
  const say = t => { const e = document.querySelector('#c-video-status'); if (e) e.textContent = t; };
  if (!sync.pin) { toast('Prima collega la lavagna con il codice in «Sincronizzazione»'); return; }
  if (!/^video\/(mp4|webm)$/.test(file.type)) { toast('Serve un video MP4 o WebM'); return; }
  if (file.size > 50 * 1024 * 1024) { toast('Il video supera i 50 MB'); return; }
  try {
    say('Preparo il caricamento…');
    const base = config.supabaseUrl.replace(/\/$/, '');
    const r = await fetch(base + '/functions/v1/lavagna-appunti', {method: 'POST', headers: {'Content-Type': 'application/json', apikey: config.supabasePublishableKey},
      body: JSON.stringify({pin: sync.pin, class: CLS, video: {type: file.type, size: file.size}})});
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw Error(j.error || 'Errore ' + r.status);
    // Caricamento diretto nella cartella «sfondi» con avanzamento.
    await new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open('PUT', j.uploadUrl);
      x.setRequestHeader('Content-Type', file.type);
      x.setRequestHeader('x-upsert', 'true');
      x.upload.onprogress = e => { if (e.lengthComputable) say(`Caricamento ${Math.round(e.loaded / e.total * 100)}%`); };
      x.onload = () => x.status < 300 ? res() : rej(Error('Caricamento non riuscito (' + x.status + ')'));
      x.onerror = () => rej(Error('Rete non disponibile'));
      x.send(file);
    });
    setProfile({video: {url: j.url, title: file.name.replace(/\.[^.]+$/, '').slice(0, 60)}});
    if (S.bg === 'none') { S.bg = 'auto'; save(); }
    toast('Video della classe caricato'); rerenderView();
  } catch (e) { say(''); toast(e.message); reportError('video', e.message, ''); }
  void st;
}
function settingsHTML() {
  const lessons = bellList().filter(b => !b.brk);
  return `<div class="settings">
    ${classPanelHTML()}
    <div class="panel"><h2>Studenti della classe</h2><textarea id="s-students" placeholder="Un nome per riga&#10;Mario Rossi&#10;Giulia Bianchi" spellcheck="false">${esc(S.students.join('\n'))}</textarea>
      <p class="hint">${S.students.length} nomi. Restano salvati solo nel browser di questa lavagna, non sul sito pubblico.</p>
      <div class="row" style="margin-top:1em"><button class="btn primary" data-act="s-save-students">Salva elenco</button></div></div>
    <div class="panel"><h2>Campanelle</h2><div class="bells">${S.bells.map((b, i) => `<div class="bell-row"><input type="text" data-bell="${i}" data-k="name" value="${esc(b.name)}" aria-label="Nome"><input type="time" data-bell="${i}" data-k="start" value="${esc(b.start)}" aria-label="Inizio"><input type="time" data-bell="${i}" data-k="end" value="${esc(b.end)}" aria-label="Fine"><button class="btn icon small danger" data-act="s-del-bell" data-i="${i}" aria-label="Elimina">×</button></div>`).join('')}</div>
      <p class="hint">Le righe chiamate «Intervallo» o «Ricreazione» vengono trattate come pause.</p>
      <div class="row" style="margin-top:1em"><button class="btn small" data-act="s-add-bell">+ Aggiungi riga</button><button class="btn small ghost" data-act="s-reset-bells">${IS5A ? 'Ripristina orario 5A INF' : 'Ripristina campanelle della scuola'}</button></div></div>
    <div class="panel" style="grid-column:1/-1"><h2>Orario settimanale</h2><div class="tt-wrap"><table class="tt"><thead><tr><th></th>${DAYS.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>${lessons.map(b => `<tr><th>${esc(b.name)}<br><span class="muted" style="font-weight:600">${esc(b.start)}</span></th>${DAYS.map((_, di) => `<td><input type="text" data-tt-day="${di + 1}" data-tt-bell="${b.i}" value="${esc(S.timetable[di + 1]?.[b.i] || '')}" aria-label="${DAYS[di]} ${esc(b.name)}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="hint">Se un giorno resta vuoto (es. sabato) lo schermo mostra «Niente lezioni». Si salva da solo.</p></div>
    <div class="panel"><h2>Interrogazioni</h2><p class="muted">${S.drawn.length} già estratti nel giro corrente · ${S.history.length} estrazioni nello storico.</p>
      ${S.history.length ? `<div style="max-height:220px;overflow:auto;margin-top:.8em">${S.history.slice(0, 40).map(h => `<div class="hist-item"><b>${esc(h.name)}</b> <span class="muted">· ${esc(new Date(h.at).toLocaleString('it-IT', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))}</span></div>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:1em"><button class="btn small danger" data-act="new-round">Ricomincia il giro</button><button class="btn small danger" data-act="s-clear-history">Cancella storico</button></div></div>
    <div class="panel"><h2>Conti alla rovescia</h2><p class="muted">Sullo Schermo compaiono i 3 più vicini; quelli con la stella restano sempre.</p>
      <div class="bells" style="margin-top:.8em">${(S.countdowns || []).map((c, i) => `<div class="cd-row"><input type="text" data-cd="${i}" data-k="name" value="${esc(c.name)}" maxlength="30" aria-label="Nome"><input type="date" data-cd="${i}" data-k="date" value="${esc(c.date)}" aria-label="Data"><button class="btn icon small ${c.pin ? 'sel' : ''}" data-act="cd-pin" data-i="${i}" aria-label="Sempre visibile" title="Sempre visibile">★</button><button class="btn icon small danger" data-act="cd-del" data-i="${i}" aria-label="Elimina">×</button></div>`).join('')}</div>
      <div class="row" style="margin-top:1em"><button class="btn small" data-act="cd-add">+ Aggiungi</button><button class="btn small ghost" data-act="cd-reset">${IS5A ? 'Ripristina calendario 5A' : 'Ripristina date della scuola'}</button></div></div>
    <div class="panel"><h2>Addobbi</h2><p class="muted">Decorazioni a tema sulla lavagna. In automatico cambiano da sole con la festività vicina.</p>
      <div class="row" style="margin-top:1em">${[['auto', 'Automatico' + (seasonFor(new Date()) ? ' · ' + DECOR[seasonFor(new Date())].label : '')], ...Object.entries(DECOR).map(([k, v]) => [k, v.label]), ['none', 'Nessuno']].map(([k, t]) => `<button class="btn small ${(S.decor || 'auto') === k ? 'sel' : ''}" data-act="decor-set" data-decor="${k}">${esc(t)}</button>`).join('')}</div>
      <p class="hint">Natale dal 1° dicembre all'Epifania · Carnevale fino al sabato grasso ambrosiano · Pasqua dalle due settimane prima · Estate dal 20 maggio. Durante la modalità verifica sono nascosti.</p></div>
    <div class="panel"><h2>Riposo a fine giornata</h2><p class="muted">Dopo l'ultima ora, nei weekend e nei giorni di vacanza lo schermo si oscura da solo e la mattina si riaccende. Basta toccarlo per riaccenderlo subito.</p>
      <div class="row" style="margin-top:1em"><button class="btn small ${rest().on ? 'primary' : ''}" data-act="rest-toggle">${rest().on ? 'Attivo' : 'Spento'}</button>
        <span class="muted">Si oscura dopo</span>${[15, 30, 60, 120].map(m => `<button class="btn small ${rest().after === m ? 'sel' : ''}" data-act="rest-after" data-m="${m}">${m < 60 ? m + ' min' : m / 60 + ' h'}</button>`).join('')}
        <span class="muted">Si accende prima</span>${[10, 20, 40].map(m => `<button class="btn small ${rest().before === m ? 'sel' : ''}" data-act="rest-before" data-m="${m}">${m} min</button>`).join('')}
        <button class="btn small ghost" data-act="rest-now">Riposa adesso</button></div>
      <p class="hint">${(() => { const w = nextWake(new Date()); return w ? `Prossima accensione: ${esc(w.toLocaleString('it-IT', {weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}))}.` : ''; })()} Non si oscura mai durante il timer, una verifica o una proiezione.${BRIDGE && !BRIDGE.setRest ? ' Con l\'app 1.6 lo schermo si spegne davvero e si riaccende da solo.' : ''}</p></div>
    ${BRIDGE ? `<div class="panel"><h2>App Lavagna 5A</h2><p class="muted">Versione installata: ${esc(autostartInfo().version || '1.4')}${appUpdate ? ` · disponibile la ${esc(appUpdate.versionName)}` : ' · è la più recente'}.</p>
      ${appUpdate ? `<div class="row" style="margin-top:1em"><button class="btn small primary" data-act="app-update">Aggiorna ora</button></div><p class="hint">${BRIDGE.installUpdate ? 'Android chiede conferma: tocca «Aggiorna». La prima volta potrebbe chiedere di consentire «Installa app sconosciute» per Lavagna 5A.' : 'Si apre il download: al termine tocca il file e conferma «Aggiorna». Dalla 1.6 basterà un tocco.'}</p>` : ''}</div>` : ''}
    <div class="panel"><h2>Registro errori</h2><p class="muted">Errori, blocchi e crash inviati da questa e dalle altre lavagne (e da 5ahub.it/lavagna). Serve il codice lavagna della sincronizzazione.</p>
      <div class="row" style="margin-top:1em"><button class="btn small" data-act="errlog-load">Aggiorna</button><button class="btn small ghost" data-act="errlog-clear">Svuota registro</button></div>
      <div id="errlog" class="errlog"><p class="hint">Caricamento…</p></div></div>
    <div class="panel"><h2>Fluidità</h2><p class="muted">Se la lavagna rallenta, alleggerisci gli effetti. Vale solo per questo dispositivo.</p>
      <div class="row" style="margin-top:1em">${PERF_OPTS.map(([k, t]) => `<button class="btn small ${perfPref() === k ? 'sel' : ''}" data-act="perf-set" data-perf="${k}">${esc(t)}</button>`).join('')}</div>
      <p class="hint">Automatico: misura la fluidità e, se scende, spegne da solo neve e luci animate. Minima: niente addobbi e immagine fissa al posto del video.${perf.fps ? ` Ultima misura: ${perf.fps} fotogrammi al secondo${perfLevel() !== 'full' ? ' · effetti alleggeriti' : ''}.` : ''}</p></div>
    <div class="panel"><h2>Video di sfondo</h2><p class="muted">Compare dietro lo schermo principale.</p>
      <div class="row" style="margin-top:1em">${[['auto', 'Automatico (per data)'], ...backgrounds.map(b => [b.file, b.titolo]), ['none', 'Nessuno']].map(([k, t]) => `<button class="btn small ${(S.bg || 'auto') === k ? 'sel' : ''}" data-act="bg-set" data-bg="${esc(k)}">${esc(t)}</button>`).join('')}</div>
      <p class="hint">${backgrounds.length ? `Oggi: ${esc(currentBackground()?.titolo || 'nessun video')}.` : 'Nessun video in assets/sfondi.'} Per cambiarlo: copia il nuovo .mp4 nella cartella <b>site/assets/sfondi</b> e aggiungilo in <b>sfondi.json</b>, con le date in cui deve comparire.</p></div>
    ${BRIDGE ? (() => { const a = autostartInfo(); const ok = a.home || (a.enabled && a.allowed); return `<div class="panel"><h2>Avvio automatico</h2><p class="muted">Quando la lavagna si accende, l'app Lavagna 5A si apre da sola.</p>
      <p class="sync-status ${ok ? '' : 'err'}">${a.home ? 'Attivo: Lavagna 5A è la schermata Home della lavagna' : !a.enabled ? 'Disattivato' : a.allowed ? 'Attivo (avvio all\'accensione). Se non parte, usa «Schermata Home»: è il metodo più sicuro.' : 'Non attivo: imposta Lavagna 5A come schermata Home'}</p>
      <div class="row" style="margin-top:1em">${'home' in a ? (a.home ? '<button class="btn small" data-act="home-off">Torna alla Home originale</button>' : '<button class="btn small primary" data-act="home-on">Usa come schermata Home</button>') : ''}${a.enabled && !a.allowed && !a.home ? '<button class="btn small" data-act="autostart-perm">Permesso «sopra altre app»</button>' : ''}<button class="btn small ghost" data-act="autostart-toggle">${a.enabled ? 'Disattiva avvio' : 'Attiva avvio'}</button></div>
      <p class="hint">Come schermata Home, Android apre la lavagna da solo a ogni accensione e ogni volta che si preme il tasto Home. Le altre app restano nel pulsante «App» a sinistra. Nella finestra di Android scegli «Lavagna 5A» e poi «Sempre».${a.android ? ` · Dispositivo: ${esc(a.device || '')}, Android ${esc(a.android)}, app ${esc(a.version || '1.4')}.` : ' · Aggiorna l\'app alla versione 1.5 per l\'opzione Home.'}</p></div>`; })() : ''}
    <div class="panel"><h2>Sincronizzazione</h2><p class="muted">Con il codice lavagna, studenti, orario, conti alla rovescia, video e interrogazioni sono uguali su tutti i dispositivi che aprono la lavagna.</p>
      <p class="sync-status ${sync.error ? 'err' : ''}" id="sync-status">${esc(syncStatusText())}</p>
      ${sync.pin ? `<div class="row" style="margin-top:1em"><button class="btn small" data-act="sync-now">Sincronizza ora</button><button class="btn small danger" data-act="sync-off">Scollega</button></div>`
        : `<div class="row" style="margin-top:1em;flex-wrap:nowrap"><input type="password" id="sync-pin" placeholder="Codice lavagna" autocomplete="off" aria-label="Codice lavagna"><button class="btn small primary" data-act="sync-on">Collega</button></div>`}</div>
    <div class="panel"><h2>Backup</h2><p class="muted">Salva le impostazioni in un file per spostarle su un'altra lavagna o recuperarle se il browser viene ripulito.</p>
      <div class="row" style="margin-top:1em"><button class="btn small" data-act="s-export">Esporta file</button><label class="btn small">Importa file<input type="file" accept="application/json,.json" id="s-import" hidden></label></div></div>
  </div>`;
}
let studentsEdited = false;
function saveStudents() {
  const box = document.querySelector('#s-students'); if (!box) return;
  const list = [...new Set(box.value.split('\n').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, 60);
  S.students = list;
  S.drawn = S.drawn.filter(n => list.includes(n));
  S.absent.names = S.absent.names.filter(n => list.includes(n));
  save(); toast(`Elenco salvato: ${list.length} studenti`);
}

/* ---------- Tabelle viste ---------- */
const VIEW_HTML = {proietta: projHTML, disegna: () => '<div id="wb-root" style="height:100%"></div>', dash: dashHTML, estrai: drawHTML, timer: timerHTML, verifica: examHTML, gruppi: groupsHTML, ebook: ebookHTML, impostazioni: settingsHTML};
const MOUNT = {
  proietta: projMount,
  disegna() {
    const el = document.querySelector('#wb-root');
    if (!el || !window.Disegna) return null;
    return window.Disegna.mount(el);
  },
  verifica() {
    document.body.classList.toggle('exam-mode', !!S.exam);
    examTick();
    return () => document.body.classList.remove('exam-mode');
  },
  impostazioni() {
    loadErrLog();
    loadAdmin();
    // Salva l'elenco solo se è stato modificato a mano (non quando la pagina si aggiorna per la sincronizzazione).
    studentsEdited = false;
    const box = document.querySelector('#s-students');
    const onInput = () => { studentsEdited = true; };
    box?.addEventListener('input', onInput);
    return () => { box?.removeEventListener('input', onInput); if (box && studentsEdited && box.value.trim() !== S.students.join('\n')) saveStudents(); studentsEdited = false; };
  }
};

/* ---------- Eventi ---------- */
root.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) { location.hash = '#/' + go.dataset.go; return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act;
  switch (a) {
    case 'fullscreen':
      if (document.fullscreenElement) document.exitFullscreen?.();
      else document.documentElement.requestFullscreen?.().catch(() => toast('Schermo intero non disponibile'));
      break;
    case 'draw': doDraw(); break;
    case 'open-browser': try { BRIDGE?.openBrowser(''); } catch {} break;
    case 'home-on': try { BRIDGE.setHome(true); } catch {} break;
    case 'home-off': try { BRIDGE.setHome(false); } catch {} break;
    case 'apps-open': openApps(); break;
    case 'apps-close': document.querySelector('#apps')?.remove(); break;
    case 'app-launch': document.querySelector('#apps')?.remove(); try { BRIDGE.launchApp(el.dataset.pkg, el.dataset.cls); } catch {} break;
    case 'android-settings': document.querySelector('#apps')?.remove(); try { BRIDGE.openSystemSettings(); } catch {} break;
    case 'autostart-perm': try { BRIDGE?.openAutostartPermission(); } catch {} break;
    case 'autostart-toggle': try { BRIDGE?.setAutostart(!autostartInfo().enabled); } catch {} rerenderView(); break;
    case 'bg-mute': {
      bgMuted = !bgMuted;
      const v = document.querySelector('.bg-video');
      if (v) { v.muted = bgMuted; if (!bgMuted) { v.volume = 1; v.play().catch(() => {}); } }
      paintVideoControls(); break;
    }
    case 'bg-full': setVideoFull(!bgFull); break;
    case 'app-update': if (appUpdate && BRIDGE) { const u = new URL(appUpdate.apk, location.href).href; try { BRIDGE.installUpdate ? BRIDGE.installUpdate(u) : BRIDGE.openBrowser(u); } catch {} } break;
    case 'rest-toggle': S.rest = {...rest(), on: !rest().on}; save(); restTick(new Date()); rerenderView(); break;
    case 'rest-after': S.rest = {...rest(), after: +el.dataset.m}; save(); rerenderView(); break;
    case 'rest-before': S.rest = {...rest(), before: +el.dataset.m}; save(); rerenderView(); break;
    case 'rest-now': restForce = true; restWakeUntil = 0; restTick(new Date()); break;
    case 'pj-accept': projAccept(); break;
    case 'pj-reject': projReject(); break;
    case 'pj-stop': projStop(true); break;
    case 'pj-audio': { const v = document.querySelector('#pj-video'); if (v) { v.muted = !v.muted; el.innerHTML = icon(v.muted ? 'muted' : 'sound', 22); } } break;
    case 'pj-full': document.body.classList.toggle('pj-full'); break;
    case 'errlog-load': loadErrLog(); break;
    case 'c-accent': setProfile({accent: el.dataset.v === ACCENTS[0][0] ? '' : el.dataset.v}); applyAccent(); rerenderView(); break;
    case 'c-video-del': if (confirmSoft(el, 'Tocca di nuovo per rimuovere')) { setProfile({video: null}); rerenderView(); } break;
    case 'c-switch': switchClass(document.querySelector('#c-sw-code')?.value, document.querySelector('#c-sw-pin')?.value.trim()); break;
    case 'adm-login': { const v = document.querySelector('#adm-pin')?.value.trim(); if (!v) { toast('Scrivi il codice amministratore'); break; } admin.pin = v; try { sessionStorage.setItem('5ahub.admin', v); } catch {} rerenderView(); break; }
    case 'adm-logout': admin.pin = ''; admin.items = []; try { sessionStorage.removeItem('5ahub.admin'); } catch {} rerenderView(); break;
    case 'adm-save': {
      const id = document.querySelector('#adm-id')?.value.trim().toLowerCase(), name = document.querySelector('#adm-name')?.value.trim(), pin = document.querySelector('#adm-newpin')?.value.trim();
      rpc('hub_admin_class_save', {p_admin: admin.pin, p_id: id, p_name: name, p_pin: pin}).then(r => { toast(r.ok ? `Classe ${name} creata` : r.error); if (r.ok) loadAdmin(); }).catch(e => toast(e.message));
      break;
    }
    case 'adm-setpin': {
      const id = el.dataset.id, c = admin.items.find(x => x.id === id), pin = document.querySelector(`#adm-p-${CSS.escape(id)}`)?.value.trim();
      if (!pin) { toast('Scrivi il nuovo codice lavagna'); break; }
      rpc('hub_admin_class_save', {p_admin: admin.pin, p_id: id, p_name: c?.name || id, p_pin: pin}).then(r => { toast(r.ok ? 'Codice lavagna cambiato' : r.error); if (r.ok) loadAdmin(); }).catch(e => toast(e.message));
      break;
    }
    case 'adm-open': switchClass(el.dataset.id, admin.pin); break;
    case 'adm-del': if (confirmSoft(el, 'Tocca di nuovo: elimina classe e dati')) rpc('hub_admin_class_delete', {p_admin: admin.pin, p_id: el.dataset.id}).then(r => { toast(r.ok ? 'Classe eliminata' : r.error); loadAdmin(); }).catch(e => toast(e.message)); break;
    case 'pj-app-close': { const b = document.querySelector('#pj-app'); if (b) b.hidden = true; try { sessionStorage.setItem('5ahub.pjapp', 'no'); } catch {} const o = document.querySelector('#pj-app-open'); if (o) o.hidden = false; break; }
    case 'pj-app-open': { const b = document.querySelector('#pj-app'); if (b) b.hidden = false; el.hidden = true; try { sessionStorage.removeItem('5ahub.pjapp'); } catch {} break; }
    case 'errlog-clear': if (confirmSoft(el, 'Tocca di nuovo per svuotare')) clearErrLog(); break;
    case 'perf-set': try { localStorage.setItem(PERF_KEY, el.dataset.perf); } catch {} perf.auto = 'full'; applyPerf(); rerenderView(); break;
    case 'bg-set': S.bg = el.dataset.bg; save(); rerenderView(); toast('Sfondo aggiornato: apri «Schermo» per vederlo'); break;
    case 'undo-draw': { const n = S.drawn.pop(); if (n) { const h = S.history.findIndex(x => x.name === n); if (h >= 0) S.history.splice(h, 1); lastPick = ''; save(); toast(`${n} rimesso nel mazzo`); rerenderView(); } break; }
    case 'new-round': if (confirmSoft(el, 'Tocca di nuovo per confermare')) { S.drawn = []; lastPick = ''; save(); toast('Nuovo giro: tutti di nuovo in gioco'); rerenderView(); } break;
    case 'toggle-absent': { const n = el.dataset.name; const ab = absentToday(); const i = ab.indexOf(n); if (i >= 0) ab.splice(i, 1); else ab.push(n); save(); rerenderView(); break; }
    case 't-toggle': T.running ? timerPause() : timerStart(); break;
    case 't-reset': timerSet(T.total); timerPaint(); break;
    case 't-set': timerSet(+el.dataset.sec); rerenderView(); break;
    case 't-edit': if (timerEditing) document.querySelector('#t-input')?.focus(); else startTimerEdit(); break;
    case 't-add': {
      const d = +el.dataset.sec;
      if (T.running) { T.endAt = Math.max(Date.now() + 1000, T.endAt + d * 1000); T.total = Math.max(T.total + d, Math.ceil(timerLeft())); }
      else { const v = Math.max(5, Math.min(24 * 3600 - 1, Math.round(T.left) + d)); T.left = v; T.total = Math.max(v, d > 0 ? T.total + d : v); T.finished = false; if (T.left === T.total) { S.timerLast = v; save(); } }
      timerPaint(); break;
    }
    case 'g-mode': S.groupMode = el.dataset.mode; S.groupN = S.groupMode === 'groups' ? 4 : 3; save(); rerenderView(); break;
    case 'g-step': S.groupN = Math.max(S.groupMode === 'groups' ? 2 : 2, Math.min(15, S.groupN + +el.dataset.d)); save(); rerenderView(); break;
    case 'x-sub': examDraft.subject = el.dataset.sub; rerenderView(); break;
    case 'x-end': examDraft.end = el.dataset.end; rerenderView(); break;
    case 'x-adj': { const [h, m] = examDraft.end.split(':').map(Number); const v = ((h * 60 + m + +el.dataset.min) % 1440 + 1440) % 1440; examDraft.end = `${pad(Math.floor(v / 60))}:${pad(v % 60)}`; rerenderView(); break; }
    case 'x-start': {
      const typed = document.querySelector('#x-subject')?.value.trim();
      const end = examEndDate(examDraft.end);
      S.exam = {subject: (typed || examDraft.subject || 'Verifica').slice(0, 40), start: new Date().toISOString(), end: end.toISOString()};
      save(); examRang = false; examDraft = null; audio(); rerenderView(); break;
    }
    case 'x-more': if (S.exam) { S.exam.end = new Date(new Date(S.exam.end).getTime() + 5 * 60000).toISOString(); examRang = false; save(); rerenderView(); } break;
    case 'x-stop': if (confirmSoft(el, 'Tocca ancora')) { S.exam = null; save(); rerenderView(); } break;
    case 'cd-add': S.countdowns.push({name: 'Nuovo evento', date: isoDay(new Date(Date.now() + 7 * 86400000))}); save(); rerenderView(); break;
    case 'cd-del': S.countdowns.splice(+el.dataset.i, 1); save(); rerenderView(); break;
    case 'cd-pin': { const c = S.countdowns[+el.dataset.i]; if (c) { c.pin = !c.pin; save(); rerenderView(); } break; }
    case 'cd-reset': if (confirmSoft(el, 'Tocca di nuovo per confermare')) { S.countdowns = structuredClone(DEFAULTS.countdowns); save(); rerenderView(); } break;
    case 'sync-on': {
      const v = document.querySelector('#sync-pin')?.value.trim();
      if (!v) { toast('Scrivi il codice lavagna'); break; }
      if (!LIVE) { toast('Database non configurato'); break; }
      sync.pin = v; sync.error = ''; sync.ready = false; sync.snap = {}; sync.dirty.clear(); paintSync();
      pullSync().then(r => {
        if (r.ok) { try { localStorage.setItem(PIN_KEY, v); } catch {} toast('Dispositivo collegato'); rerenderView(); }
        else { sync.pin = ''; toast(r.error || 'Collegamento non riuscito'); rerenderView(); }
      });
      break;
    }
    case 'sync-now': pullSync().then(r => toast(r.ok ? 'Sincronizzato' : (r.error || 'Errore'))); break;
    case 'sync-off': if (confirmSoft(el, 'Tocca di nuovo per confermare')) { sync.pin = ''; sync.ready = false; sync.snap = {}; sync.dirty.clear(); try { localStorage.removeItem(PIN_KEY); } catch {} rerenderView(); } break;
    case 'cd-mode': S.cdMode = S.cdMode === 'bar' ? 'days' : 'bar'; save(); el.innerHTML = countdownsHTML(); el.classList.toggle('bars', S.cdMode === 'bar'); break;
    case 'decor-set': S.decor = el.dataset.decor; save(); applyDecor(); rerenderView(); break;
    case 'g-make': S.lastGroups = makeGroups(); save(); tone(700, 0, .12); rerenderView(); break;
    case 's-save-students': saveStudents(); rerenderView(); break;
    case 's-add-bell': { const last = S.bells[S.bells.length - 1]; S.bells.push({name: `${S.bells.filter(b => !isBreak(b)).length + 1}ª ora`, start: last?.end || '08:00', end: ''}); save(); rerenderView(); break; }
    case 's-del-bell': S.bells.splice(+el.dataset.i, 1); save(); rerenderView(); break;
    case 's-reset-bells': if (confirmSoft(el, 'Tocca di nuovo per confermare')) { S.bells = structuredClone(DEFAULTS.bells); S.timetable = structuredClone(DEFAULTS.timetable); save(); rerenderView(); } break;
    case 's-clear-history': if (confirmSoft(el, 'Tocca di nuovo per confermare')) { S.history = []; save(); rerenderView(); } break;
    case 's-export': {
      const blob = new Blob([JSON.stringify({...S, lastGroups: []}, null, 2)], {type: 'application/json'});
      const a2 = document.createElement('a'); a2.href = URL.createObjectURL(blob); a2.download = `lavagna-5ahub-${todayKey()}.json`; a2.click(); setTimeout(() => URL.revokeObjectURL(a2.href), 2000);
      break;
    }
  }
});
// Conferma senza finestre del browser: il primo tocco cambia il testo, il secondo conferma.
function confirmSoft(el, text) {
  if (el.dataset.armed) return true;
  const prev = el.innerHTML; el.dataset.armed = '1'; el.textContent = text;
  setTimeout(() => { if (el.isConnected) { el.innerHTML = prev; delete el.dataset.armed; } }, 3000);
  return false;
}
root.addEventListener('input', e => {
  if (e.target.id === 't-input') { timerDigits = e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(-6); e.target.value = timerDigits; paintTimerDigits(); return; } if (e.target.id === 'x-subject' && examDraft) examDraft.subject = e.target.value; });
root.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 's-import') {
    const file = t.files?.[0]; if (!file) return;
    file.text().then(txt => {
      const data = JSON.parse(txt);
      if (!data || !Array.isArray(data.students) || !Array.isArray(data.bells)) throw Error('formato');
      Object.assign(S, {...structuredClone(DEFAULTS), ...data});
      save(); toast('Impostazioni importate'); rerenderView();
    }).catch(() => toast('File non valido'));
    return;
  }
  if (t.id === 'c-video') { const f = t.files?.[0]; t.value = ''; if (f) uploadClassVideo(f); return; }
  if (t.id === 'c-name') { setProfile({name: t.value.trim().slice(0, 24)}); render(); return; }
  if (t.id === 'c-year') { setProfile({year: t.value.trim().slice(0, 12)}); return; }
  if (t.id === 'c-off') { setProfile({extraOff: parseOff(t.value)}); toast('Giorni senza lezione salvati'); return; }
  if (t.id === 'c-cal') {
    const v = t.value.trim(), ok = !v || calendarIdOf(v);
    const st = document.querySelector('#c-cal-status');
    if (!ok) { if (st) { st.textContent = 'Link non riconosciuto: incolla l\'URL pubblico o l\'ID del calendario (contiene «@»).'; st.classList.add('err'); } return; }
    setProfile({calendar: v}); upcoming = null; loadUpcoming(); toast(v ? 'Calendario della classe collegato' : 'Calendario rimosso');
    return;
  }
  if (t.dataset.cd !== undefined) { const c = S.countdowns[+t.dataset.cd]; if (c) { c[t.dataset.k] = t.dataset.k === 'name' ? t.value.trim().slice(0, 30) : t.value; save(); } return; }
  if (t.dataset.bell !== undefined) { const b = S.bells[+t.dataset.bell]; if (b) { b[t.dataset.k] = t.value; save(); if (t.dataset.k !== 'end') rerenderView(); } return; }
  if (t.dataset.ttDay) { const d = t.dataset.ttDay; S.timetable[d] ||= {}; S.timetable[d][t.dataset.ttBell] = t.value.trim().slice(0, 40); save(); return; }
});
window.addEventListener('keydown', e => {
  if (e.target.id === 't-input') {
    if (e.key === 'Enter') { e.preventDefault(); endTimerEdit(true); }
    else if (e.key === 'Escape') { e.preventDefault(); endTimerEdit(false); }
    return;
  }
  if (e.key === 'Escape' && bgFull) setVideoFull(false);
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.code === 'Space' || e.key === 'Enter') {
    if (route === 'estrai') { e.preventDefault(); drawPool().length ? doDraw() : null; }
    else if (route === 'timer') { e.preventDefault(); T.running ? timerPause() : timerStart(); }
  }
});
window.addEventListener('hashchange', render);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && bgFull) setVideoFull(false); });

/* ---------- Addobbi in base alla festività vicina ---------- */
// Pasqua (calcolo di Gauss/Meeus, calendario gregoriano).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}
const addDaysD = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
function seasonFor(now) {
  const d = dayStart(now), y = d.getFullYear(), md = (d.getMonth() + 1) * 100 + d.getDate();
  if (md >= 1201 || md <= 106) return 'natale';                       // 1 dicembre – Epifania
  const e = easter(y);
  if (d >= addDaysD(e, -60) && d <= addDaysD(e, -42)) return 'carnevale'; // fino al sabato grasso ambrosiano
  if (d >= addDaysD(e, -14) && d <= addDaysD(e, 2)) return 'pasqua';     // due settimane prima – martedì dopo Pasquetta
  if (md >= 520 && md <= 915) return 'estate';                         // ultime settimane di scuola e vacanze
  return null;
}
const DECOR = {
  natale: {label: 'Natale', kind: 'snow', colors: ['#ffffff', '#eaf4ff', '#dbe9ff'], garland: 'lights', lights: ['#ef5b5b', '#f5c542', '#34c77b', '#4f86f0', '#f27ab8']},
  carnevale: {label: 'Carnevale', kind: 'confetti', colors: ['#ef5b5b', '#f5c542', '#34c77b', '#4f86f0', '#b48cf2', '#f27ab8', '#3dd4c2'], garland: 'flags'},
  pasqua: {label: 'Pasqua', kind: 'petals', colors: ['#ffd1e8', '#fff2b3', '#c9f2d9', '#d6e4ff', '#e8d9ff'], garland: 'flags'},
  estate: {label: 'Estate', kind: 'bubbles', colors: ['#bdf3ff', '#ffe9a8', '#ffffff'], garland: 'sun'}
};
const decor = {theme: null};
function decorTheme() { return S.decor === 'none' ? null : S.decor && S.decor !== 'auto' ? (DECOR[S.decor] ? S.decor : null) : seasonFor(new Date()); }
function garlandHTML(t) {
  const conf = DECOR[t];
  if (conf.garland === 'lights') {
    const n = Math.max(14, Math.round(innerWidth / 70));
    return `<div class="garland lights">${Array.from({length: n}, (_, i) => `<i style="--c:${conf.lights[i % conf.lights.length]};animation-delay:${(i % 5) * .45}s"></i>`).join('')}</div>`;
  }
  if (conf.garland === 'flags') {
    const n = Math.max(16, Math.round(innerWidth / 60));
    return `<div class="garland flags">${Array.from({length: n}, (_, i) => `<i style="--c:${conf.colors[i % conf.colors.length]}"></i>`).join('')}</div>`;
  }
  return '<div class="sun-glow"></div>';
}
// Particelle animate solo con CSS (transform): le muove la scheda grafica, il processore resta libero
// e non c'è nessun ciclo JavaScript per fotogramma. Ogni particella = caduta verticale + oscillazione.
function particlesHTML(t) {
  const conf = DECOR[t], r = Math.random;
  const n = {snow: 26, confetti: 20, petals: 16, bubbles: 10}[conf.kind] || 16;
  return Array.from({length: n}, () => {
    const c = conf.colors[Math.floor(r() * conf.colors.length)];
    const size = conf.kind === 'snow' ? 3 + r() * 6 : conf.kind === 'bubbles' ? 12 + r() * 22 : 8 + r() * 9;
    const fall = conf.kind === 'confetti' ? 8 + r() * 6 : conf.kind === 'bubbles' ? 16 + r() * 10 : 13 + r() * 12;
    const sway = 2.5 + r() * 3;
    const o = conf.kind === 'snow' ? .5 + r() * .45 : conf.kind === 'bubbles' ? .3 + r() * .25 : .9;
    return `<i class="pt" style="left:${(r() * 100).toFixed(1)}%;animation-duration:${fall.toFixed(1)}s;animation-delay:-${(r() * fall).toFixed(1)}s"><b style="width:${size.toFixed(1)}px;height:${(conf.kind === 'confetti' ? size / 2 : size).toFixed(1)}px;--c:${c};opacity:${o.toFixed(2)};animation-duration:${sway.toFixed(1)}s;animation-delay:-${(r() * sway).toFixed(1)}s"></b></i>`;
  }).join('');
}
function applyDecor() {
  const t = decorTheme();
  if (t === decor.theme && document.querySelector('#decor')) return;
  document.querySelector('#decor')?.remove();
  document.body.dataset.season = t || '';
  decor.theme = t;
  if (!t) return;
  const box = document.createElement('div');
  box.id = 'decor'; box.className = 'decor k-' + DECOR[t].kind; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<div class="pts">${matchMedia('(prefers-reduced-motion: reduce)').matches ? '' : particlesHTML(t)}</div>${garlandHTML(t)}`;
  document.body.appendChild(box);
}
// Con il video sullo Schermo le particelle si nascondono (il video ha già la sua neve).
function resumeDecor() { document.body.classList.toggle('has-video', !!document.querySelector('video.bg-video')); }
window.addEventListener('resize', () => { if (decor.theme) { const g = document.querySelector('#decor .garland'); if (g) g.outerHTML = garlandHTML(decor.theme); } });

/* ---------- Cassetto «App»: le altre app della lavagna, senza uscire da qui ---------- */
let appsCache = null;
function openApps() {
  document.querySelector('#apps')?.remove();
  if (!appsCache) { try { appsCache = JSON.parse(BRIDGE.listApps()); } catch { appsCache = []; } }
  const box = document.createElement('div');
  box.id = 'apps'; box.className = 'apps-sheet';
  box.innerHTML = `<div class="apps-card" role="dialog" aria-label="App della lavagna"><div class="apps-head"><h2>App</h2>
    <button class="btn small ghost" data-act="android-settings">${icon('settings', 18)} Impostazioni Android</button>
    <button class="btn small" data-act="apps-close">Chiudi</button></div>
    <div class="apps-grid">${appsCache.map(a => `<button class="app-tile" data-act="app-launch" data-pkg="${esc(a.pkg)}" data-cls="${esc(a.cls)}">${a.icon ? `<img src="${esc(a.icon)}" alt="" width="64" height="64" loading="lazy">` : `<span class="app-ph">${esc(a.label.slice(0, 1))}</span>`}<span>${esc(a.label)}</span></button>`).join('') || '<div class="empty">Nessuna app trovata.</div>'}</div></div>`;
  box.addEventListener('click', e => { if (e.target === box) box.remove(); });
  root.appendChild(box);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') appsCache = null; });

/* ---------- Script esterni su richiesta (QR, PDF) ---------- */
const scriptLoads = {};
function loadScript(src) {
  return scriptLoads[src] ||= new Promise((res, rej) => {
    const el = document.createElement('script'); el.src = src; el.async = true;
    el.onload = res; el.onerror = () => { delete scriptLoads[src]; rej(Error('Senza connessione: impossibile caricare ' + src.split('/').pop())); };
    document.head.appendChild(el);
  });
}
async function qrSVG(text) {
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js');
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({cellSize: 8, margin: 2, scalable: true});
}
window.lavagnaLoadScript = loadScript;
window.lavagnaQR = qrSVG;
// Disegna → «Appunti»: il PDF va alla funzione lavagna-appunti con il codice lavagna.
window.lavagnaUploadNotes = async b64 => {
  if (!sync.pin) throw Error('Prima imposta il codice lavagna in Impostazioni → Sincronizzazione.');
  if (!config.supabaseUrl) throw Error('Database non configurato.');
  const r = await fetch(config.supabaseUrl.replace(/\/$/, '') + '/functions/v1/lavagna-appunti', {
    method: 'POST', body: JSON.stringify({pin: sync.pin, pdf: b64, class: CLS}),
    headers: {'Content-Type': 'application/json', apikey: config.supabasePublishableKey}
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw Error(j.error || (r.status === 404 ? 'Funzione appunti non ancora pubblicata.' : 'Errore ' + r.status));
  return j.url;
};

/* ---------- Registro errori a distanza (Supabase → private.hub_board_errors) ---------- */
const errq = {queue: [], sent: 0, seen: new Set(), timer: 0};
function deviceInfo() { const a = BRIDGE ? autostartInfo() : {}; const cv = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1]; return a.device ? `${a.device} · Android ${a.android}${cv ? ' · WebView ' + cv : ''}` : navigator.userAgent.slice(0, 120); }
function reportError(kind, message, detail) {
  const key = kind + '|' + String(message).slice(0, 160);
  if (errq.seen.has(key) || errq.sent + errq.queue.length >= 30) return;     // niente doppioni, max 30 per sessione
  errq.seen.add(key);
  const a = BRIDGE ? autostartInfo() : {};
  errq.queue.push({class: CLS, kind, message: String(message || '').slice(0, 500), detail: String(detail || '').slice(0, 2000), view: route, device: deviceInfo(), app: a.version ? 'app ' + a.version : (IN_APP ? 'app' : 'browser')});
  clearTimeout(errq.timer); errq.timer = setTimeout(flushErrors, 3000);
}
async function flushErrors() {
  if (!errq.queue.length || !config.supabaseUrl || !navigator.onLine) return;
  const batch = errq.queue.splice(0, 10);
  try { await rpc('hub_board_log', {p_entries: batch}); errq.sent += batch.length; } catch {}
  if (errq.queue.length) errq.timer = setTimeout(flushErrors, 5000);
}
window.lavagnaReport = reportError;
window.addEventListener('error', e => { if (e.message) reportError('errore', e.message, `${e.filename || ''}:${e.lineno || ''}:${e.colno || ''}\n${e.error?.stack || ''}`); });
window.addEventListener('unhandledrejection', e => reportError('promessa', e.reason?.message || String(e.reason), e.reason?.stack || ''));
// Blocchi: il controllo ogni secondo arriva in ritardo → la pagina è rimasta ferma.
let hbLast = performance.now();
setInterval(() => {
  const now = performance.now(), late = now - hbLast - 1000; hbLast = now;
  if (late > 2500 && late < 60000 && document.visibilityState === 'visible' && !resting) reportError('blocco', `Pagina ferma per ${(late / 1000).toFixed(1)} s`, `fps ${perf.fps}`);
}, 1000);
function takeAppCrashes() { if (!BRIDGE?.takeCrashes) return; try { JSON.parse(BRIDGE.takeCrashes()).forEach(c => reportError('app', c.message, new Date(c.at).toISOString())); } catch {} }
setTimeout(takeAppCrashes, 5000);

const KIND_LABEL = {errore: 'Errore', promessa: 'Errore', blocco: 'Blocco', app: 'App Android', disegna: 'Disegna', appunti: 'Appunti', proietta: 'Proietta'};
async function loadErrLog() {
  const box = document.querySelector('#errlog'); if (!box) return;
  if (!sync.pin) { box.innerHTML = '<p class="hint">Imposta il codice lavagna in «Sincronizzazione» per vedere il registro.</p>'; return; }
  box.innerHTML = '<p class="hint">Caricamento…</p>';
  try {
    const r = await rpc('hub_board_errors_list', {p_pin: sync.pin, p_limit: 60, p_class: CLS});
    if (!r.ok) throw Error(r.error || 'Errore');
    const b = document.querySelector('#errlog'); if (!b) return;
    if (!r.items.length) { b.innerHTML = '<p class="sync-status">Nessun errore registrato. Tutto bene!</p>'; return; }
    b.innerHTML = `<p class="hint">${r.total} ${r.total === 1 ? 'voce' : 'voci'}${r.total > r.items.length ? `, ecco le ultime ${r.items.length}` : ''} (si cancellano da sole dopo 60 giorni).</p>` + r.items.map(e => {
      const d = new Date(e.at);
      return `<details class="err-row"><summary><span class="err-when">${esc(d.toLocaleString('it-IT', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))}</span><span class="err-kind k-${esc(e.kind || '')}">${esc(KIND_LABEL[e.kind] || e.kind || '?')}</span><span class="err-msg">${esc(e.message || '')}</span></summary>
        <div class="err-detail"><div>${e.class ? `Classe ${esc(String(e.class).toUpperCase())} · ` : ''}${esc(e.device || '')} · ${esc(e.app || '')}${e.view ? ` · scheda «${esc(e.view)}»` : ''}</div>${e.detail ? `<pre>${esc(e.detail)}</pre>` : ''}</div></details>`;
    }).join('');
  } catch (e) {
    const b = document.querySelector('#errlog');
    if (b) b.innerHTML = `<p class="sync-status err">${esc(/installate|404/.test(e.message) ? 'Registro non ancora installato: esegui database/lavagna_extra.sql in Supabase.' : e.message)}</p>`;
  }
}
async function clearErrLog() {
  try { const r = await rpc('hub_board_errors_clear', {p_pin: sync.pin, p_class: CLS}); if (!r.ok) throw Error(r.error); toast(`Registro svuotato (${r.deleted})`); } catch (e) { toast(esc(e.message)); }
  loadErrLog();
}

/* ---------- Aggiornamento dell'app Android ---------- */
let appUpdate = null;
async function checkAppUpdate() {
  if (!BRIDGE || !LIVE) return;
  try {
    const v = await (await fetch('app/version.json', {cache: 'no-store'})).json();
    const have = BRIDGE.appVersion ? BRIDGE.appVersion() : ({'1.5': 6, '1.4': 5}[autostartInfo().version] || 5);
    const had = !!appUpdate;
    appUpdate = v.versionCode > have ? v : null;
    if (!!appUpdate !== had && route !== 'disegna') render();
  } catch {}
}
setTimeout(checkAppUpdate, 15000);
setInterval(checkAppUpdate, 6 * 3600e3);

/* ---------- Riposo a fine giornata ---------- */
let resting = false, restWakeUntil = 0, restForce = false;
const rest = () => ({...DEFAULTS.rest, ...(S.rest || {})});
// Primo e ultimo minuto di lezione del giorno (in secondi), oppure null se non c'è scuola.
function schoolWindow(d) {
  const day = d.getDay();
  let bells = bellList();
  if (lessonsFor(day)) { let last = -1; bells.forEach((b, k) => { if (!b.brk && subjectOf(day, b)) last = k; }); bells = bells.slice(0, last + 1); }
  const anyTimetable = Object.keys(S.timetable).some(x => lessonsFor(x));
  if (day === 0 || noSchool(d) || !bells.length || (anyTimetable && !lessonsFor(day))) return null;
  const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (iso < SCHOOL_START) return null;
  return {s: bells[0].s, e: bells[bells.length - 1].e};
}
function nextWake(now) {
  const r = rest();
  for (let i = 0; i < 60; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const w = schoolWindow(d);
    if (!w) continue;
    const t = new Date(d.getTime() + (w.s - r.before * 60) * 1000);
    if (t > now) return t;
  }
  return null;
}
function shouldRest(now) {
  const r = rest();
  if (T.running || S.exam || proj.peer) return false;            // mai durante timer, verifica o proiezione
  if (restForce) return true;
  if (!r.on || Date.now() < restWakeUntil) return false;
  const secs = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const w = schoolWindow(now);
  return !(w && secs >= w.s - r.before * 60 && secs < w.e + r.after * 60);
}
function restTick(now) {
  const on = shouldRest(now);
  if (on !== resting) setResting(on);
  if (resting) {
    const c = document.querySelector('#rest-clock'); if (c) c.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    if (now.getSeconds() === 0) {            // si sposta piano: nessun segno fisso sullo schermo
      const box = document.querySelector('#rest .rest-box');
      if (box) box.style.transform = `translate(${(Math.random() * 40 - 20).toFixed(1)}vw,${(Math.random() * 40 - 20).toFixed(1)}vh)`;
    }
  }
}
function setResting(on) {
  resting = on;
  document.body.classList.toggle('resting', on);
  document.querySelector('#rest')?.remove();
  const wake = on ? nextWake(new Date()) : null;
  if (on) {
    const ov = document.createElement('div');
    ov.id = 'rest';
    ov.innerHTML = `<div class="rest-box"><div id="rest-clock"></div><div class="rest-msg">Lavagna a riposo${wake ? ` · si riaccende ${esc(wake.toLocaleString('it-IT', {weekday: 'long', hour: '2-digit', minute: '2-digit'}))}` : ''}<br>Tocca per riaccendere</div></div>`;
    ov.addEventListener('pointerdown', e => { e.preventDefault(); restForce = false; restWakeUntil = Date.now() + 30 * 60e3; setResting(false); });
    document.body.appendChild(ov);
    document.querySelectorAll('video').forEach(v => { try { v.pause(); } catch {} });
  } else {
    document.querySelectorAll('video.bg-video').forEach(v => v.play().catch(() => {}));
  }
  try { BRIDGE?.setRest?.(on, wake ? wake.getTime() : 0); } catch {}
  restTick(new Date());
}
// L'app chiama questa funzione quando la sveglia del mattino riaccende lo schermo.
window.lavagnaWake = () => { restForce = false; if (!shouldRest(new Date())) setResting(false); };

/* ---------- Proietta: schermo del PC o fotocamera del telefono via WebRTC ---------- */
// Segnalazione con Supabase Realtime (canale «proietta-CODICE»); il video va diretto
// dal dispositivo alla lavagna. La lavagna mostra un codice e accetta ogni richiesta.
const proj = {code: '', ch: null, pc: null, peer: null, pending: null, el: null, ice: [], offerQ: null, wait: 0, log: [], t0: 0, kind: ''};
function pjLog(msg) { if (proj.log.length < 40) proj.log.push(`${((performance.now() - proj.t0) / 1000).toFixed(1)}s ${msg}`); }
function pjFlush(outcome) {
  if (!proj.log.length) return;
  const text = proj.log.join('\n'); proj.log = [];
  errq.seen.delete('proietta|Sessione: ' + outcome);   // ogni sessione va nel registro
  reportError('proietta', 'Sessione: ' + outcome, `${proj.kind || ''} · relay ${pjIce.relay}\n${text}`);
}
const PJ_ICE = [{urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']}];
// Server STUN + relay TURN (dalla funzione lavagna-appunti): con il relay la proiezione funziona
// anche se il dispositivo è su un'altra rete o con i dati mobili.
const pjIce = {list: null, at: 0, relay: false};
async function projIce() {
  if (pjIce.list && Date.now() - pjIce.at < 4 * 3600e3) return pjIce.list;
  try {
    const r = await fetch(config.supabaseUrl.replace(/\/$/, '') + '/functions/v1/lavagna-appunti?ice=1', {headers: {apikey: config.supabasePublishableKey}, cache: 'no-store'});
    const j = await r.json();
    if (Array.isArray(j.iceServers) && j.iceServers.length) Object.assign(pjIce, {list: j.iceServers, at: Date.now(), relay: !!j.relay});
  } catch {}
  return pjIce.list || PJ_ICE;
}
function projHTML() {
  return `<div class="pj" id="pj"><div class="pj-wait" id="pj-wait">
    <div class="pj-qr" id="pj-qr"></div>
    <div class="pj-info"><div class="eyebrow">Dal PC o dal telefono apri</div><div class="pj-url">5ahub.it/proietta</div>
      <div class="eyebrow" style="margin-top:1.2em">e inserisci il codice</div><div class="pj-code" id="pj-code">······</div>
      <p class="muted" id="pj-status">Collegamento…</p>
      <p class="hint">PC: condividi lo schermo, una finestra o una scheda (anche con l'audio). Telefono: mostra la fotocamera, ad esempio per proiettare un quaderno. Funziona con qualsiasi rete, anche con i dati del telefono. Con il cavo HDMI, invece, scegli l'ingresso HDMI dal menu della lavagna.</p></div></div>
    <div class="pj-app" id="pj-app" hidden><button class="pj-app-x" data-act="pj-app-close" aria-label="Chiudi">×</button>
      <div class="pj-app-qr" id="pj-app-qr"></div>
      <div class="pj-app-txt"><div class="eyebrow">Dal telefono Android</div><b id="pj-app-title">Scarica l'app 5AHub Proietta</b><span id="pj-app-sub">Inquadra il QR: con l'app condividi tutto lo schermo del telefono.</span></div></div>
    <button class="btn small pj-app-open" id="pj-app-open" data-act="pj-app-open" hidden>${icon('cast', 18)} App per telefono</button>
    <div class="pj-ask" id="pj-ask" hidden></div>
    <div class="pj-live" id="pj-live" hidden><video id="pj-video" autoplay playsinline muted></video>
      <div class="pj-ctrl"><button class="btn icon" data-act="pj-audio" title="Audio">${icon('muted', 22)}</button><button class="btn icon" data-act="pj-full" title="Schermo intero">${icon('full', 22)}</button><button class="btn small" data-act="pj-stop">Interrompi</button></div></div></div>`;
}
// Popup in basso a destra: QR per scaricare l'app Android 5AHub Proietta.
// app/proietta.json → {"apk": "app/5AHub-Proietta.apk", "playStore": ""}: appena c'è il link
// del Play Store basta scriverlo in «playStore» e il QR porta lì.
async function projAppPopup() {
  const box = document.querySelector('#pj-app'); if (!box) return;
  let info = {};
  try { info = await (await fetch('app/proietta.json', {cache: 'no-cache'})).json(); } catch {}
  const play = /^https:\/\/play\.google\.com\//.test(info.playStore || '') ? info.playStore : '';
  const apk = info.apk ? new URL(info.apk, location.href).href : '';
  const url = play || apk;
  if (!url || !document.querySelector('#pj-app')) return;
  try { document.querySelector('#pj-app-qr').innerHTML = await qrSVG(url); } catch { return; }
  document.querySelector('#pj-app-title').textContent = play ? 'Scarica 5AHub Proietta da Google Play' : 'Scarica l\'app 5AHub Proietta';
  document.querySelector('#pj-app-sub').textContent = play ? 'Inquadra il QR: con l\'app condividi tutto lo schermo del telefono.' : 'Inquadra il QR e installa l\'APK (consenti «origini sconosciute»). Con l\'app condividi tutto lo schermo del telefono.';
  let closed = false; try { closed = sessionStorage.getItem('5ahub.pjapp') === 'no'; } catch {}
  box.hidden = closed || !!proj.peer;
  const o = document.querySelector('#pj-app-open'); if (o) o.hidden = !closed || !!proj.peer;
}
function projStatus(t, err) { const el = document.querySelector('#pj-status'); if (el) { el.textContent = t; el.classList.toggle('err', !!err); } }
function projSend(m) { try { proj.ch?.send({type: 'broadcast', event: 'sig', payload: {...m, from: 'board'}}); } catch {} }
function projMount() {
  projAppPopup();
  if (!db) { projStatus('Serve la connessione al database (config.js).', true); return null; }
  proj.code = String(100000 + randInt(900000));
  projIce();
  document.querySelector('#pj-code').textContent = proj.code.replace(/(\d{3})(\d{3})/, '$1 $2');
  const link = new URL('proietta.html?c=' + proj.code, location.href).href;
  qrSVG(link).then(svg => { const q = document.querySelector('#pj-qr'); if (q) q.innerHTML = svg; }).catch(() => {});
  proj.ch = db.channel('proietta-' + proj.code, {config: {broadcast: {self: false, ack: false}}});
  proj.ch.on('broadcast', {event: 'sig'}, ({payload}) => { try { projSignal(payload || {}); } catch (e) { reportError('proietta', e.message, e.stack); } })
    .subscribe(st => { if (st === 'SUBSCRIBED') projStatus('In attesa di un dispositivo…'); else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') projStatus('Collegamento non riuscito: controlla la connessione.', true); });
  return () => { projStop(true); try { db.removeChannel(proj.ch); } catch {} proj.ch = null; document.body.classList.remove('pj-full'); };
}
async function projSignal(m) {
  if (!m.from || m.from === 'board' || (m.to && m.to !== 'board')) return;
  if (m.t === 'hello') {
    if (proj.peer && proj.peer !== m.from) return projSend({t: 'busy', to: m.from});
    if (proj.peer === m.from) return;
    proj.pending = m;
    const ask = document.querySelector('#pj-ask');
    if (ask) {
      ask.hidden = false;
      ask.innerHTML = `<div class="pj-card"><div class="eyebrow">Richiesta di proiezione</div><h2>${esc(String(m.name || 'Un dispositivo').slice(0, 40))}</h2><p class="muted">${m.kind === 'camera' ? 'vuole mostrare la fotocamera' : 'vuole condividere lo schermo'}</p>
        <div class="row" style="justify-content:center;margin-top:1.2em"><button class="btn primary" data-act="pj-accept">Accetta</button><button class="btn ghost" data-act="pj-reject">Rifiuta</button></div></div>`;
    }
    if (resting) { restWakeUntil = Date.now() + 30 * 60e3; setResting(false); }
  } else if (m.from !== proj.peer) return;
  else if (m.t === 'offer') {
    // L'offerta può arrivare mentre la lavagna prepara ancora la connessione: si tiene da parte.
    if (!proj.pc) { proj.offerQ = m; pjLog('offerta in anticipo: in coda'); return; }
    await projAnswer(m);
  } else if (m.t === 'ice' && m.c) {
    // Candidati arrivati prima dell'offerta: in coda, si applicano dopo.
    if (!proj.pc || !proj.pc.remoteDescription) proj.ice.push(m.c);
    else { try { await proj.pc.addIceCandidate(m.c); } catch {} }
  }
  else if (m.t === 'bye') { pjLog('il dispositivo ha chiuso'); projStop(false); }
}
async function projAnswer(m) {
  const pc = proj.pc;
  pjLog('offerta ricevuta (' + ((m.sdp || '').match(/a=rtpmap:\d+ [A-Za-z0-9]+/g) || []).slice(0, 4).map(x => x.split(' ')[1]).join(',') + ')');
  await pc.setRemoteDescription({type: 'offer', sdp: m.sdp});
  const ans = await pc.createAnswer();
  await pc.setLocalDescription(ans);
  projSend({t: 'answer', to: proj.peer, sdp: ans.sdp});
  pjLog(`risposta inviata, ${proj.ice.length} candidati in coda`);
  for (const c of proj.ice.splice(0)) { try { await pc.addIceCandidate(c); } catch {} }
}
async function projAccept() {
  const m = proj.pending; if (!m) return;
  proj.pending = null; proj.peer = m.from;
  proj.t0 = performance.now(); proj.log = []; proj.kind = m.kind || ''; pjLog('accettato');
  document.querySelector('#pj-ask').hidden = true;
  projStatus('Collegamento in corso…');
  const ice = await projIce();
  pjLog(`server ICE: ${ice.length}, relay ${pjIce.relay}`);
  if (proj.peer !== m.from) return;
  const pc = proj.pc = new RTCPeerConnection({iceServers: ice});
  pc.ontrack = e => {
    pjLog('traccia video ricevuta');
    const v = document.querySelector('#pj-video'); if (!v) return;
    v.onplaying = () => pjLog(`video in riproduzione ${v.videoWidth}x${v.videoHeight}`);
    v.srcObject = e.streams[0] || new MediaStream([e.track]);
    v.play().catch(() => {});
    document.querySelector('#pj-wait').hidden = true; document.querySelector('#pj-live').hidden = false;
    ['#pj-app', '#pj-app-open'].forEach(q => { const e = document.querySelector(q); if (e) e.hidden = true; });
  };
  let lost = 0;
  const isUp = () => pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed';
  pc.oniceconnectionstatechange = () => { pjLog('ice ' + pc.iceConnectionState); if (isUp()) { clearTimeout(lost); clearTimeout(proj.wait); } };
  pc.onicecandidate = e => {
    if (!e.candidate) return;
    const c = e.candidate.toJSON ? e.candidate.toJSON() : {candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex};
    projSend({t: 'ice', to: proj.peer, c});
  };
  pc.onconnectionstatechange = () => {
    const st = pc.connectionState;
    pjLog('connessione ' + st);
    if (st === 'connected') { clearTimeout(lost); clearTimeout(proj.wait); projStatus('Proiezione in corso'); }
    else if (st === 'failed') { reportError('proietta', 'Connessione WebRTC non riuscita', m.kind || ''); projStop(true); projStatus(pjIce.relay ? 'Connessione non riuscita: riprova; se capita spesso, la rete blocca anche il relay.' : 'Connessione non riuscita: il relay per reti diverse non è ancora configurato (vedi README).', true); }
    else if (st === 'disconnected') { lost = setTimeout(() => { if (pc.connectionState !== 'connected') projStop(true); }, 6000); }
  };
  projSend({t: 'accept', to: proj.peer});
  if (proj.offerQ && proj.offerQ.from === proj.peer) { const o = proj.offerQ; proj.offerQ = null; projAnswer(o).catch(e => reportError('proietta', e.message, e.stack)); }
  // Se dopo 35 s non arriva il video, lo si dice (con il motivo nel registro errori) invece di restare in attesa.
  clearTimeout(proj.wait);
  proj.wait = setTimeout(() => {
    if (!proj.pc || isUp() || document.querySelector('#pj-video')?.videoWidth) return;
    reportError('proietta', 'Nessun video dopo 35 s', `stato ${proj.pc.connectionState}, ice ${proj.pc.iceConnectionState}, offerta ${proj.pc.remoteDescription ? 'ricevuta' : 'mai arrivata'}, relay ${pjIce.relay}, ${m.kind || ''}`);
    projStop(true);
    projStatus(proj.pc === null ? 'Il dispositivo non ha inviato il video. Riprova; se succede ancora, controlla Impostazioni → Registro errori.' : '', true);
  }, 35000);
  projStatus('Collegamento in corso…');
}
function projReject() { if (proj.pending) projSend({t: 'reject', to: proj.pending.from}); proj.pending = null; const a = document.querySelector('#pj-ask'); if (a) a.hidden = true; }
function projStop(notify) {
  if (proj.peer) pjFlush(document.querySelector('#pj-video')?.videoWidth ? 'video mostrato' : 'senza video');
  clearTimeout(proj.wait); proj.ice = []; proj.offerQ = null;
  if (notify && proj.peer) projSend({t: 'bye', to: proj.peer});
  try { proj.pc?.close(); } catch {}
  proj.pc = null; proj.peer = null;
  const v = document.querySelector('#pj-video'); if (v) v.srcObject = null;
  const w = document.querySelector('#pj-wait'), l = document.querySelector('#pj-live');
  if (w) w.hidden = false; if (l) l.hidden = true;
  projAppPopup();
  document.body.classList.remove('pj-full');
  projStatus('In attesa di un dispositivo…');
}

/* ---------- Fluidità: livelli e misura automatica ---------- */
const PERF_KEY = '5ahub.board.perf';
const PERF_OPTS = [['auto', 'Automatico'], ['full', 'Massima qualità'], ['light', 'Leggera'], ['min', 'Minima']];
const perf = {auto: 'full', fps: 0, slow: 0};
function perfPref() { try { const v = localStorage.getItem(PERF_KEY); return PERF_OPTS.some(o => o[0] === v) ? v : 'auto'; } catch { return 'auto'; } }
function perfLevel() { const p = perfPref(); return p === 'auto' ? perf.auto : p; }
function applyPerf() {
  const l = perfLevel();
  document.body.classList.toggle('perf-light', l === 'light' || l === 'min');
  document.body.classList.toggle('perf-min', l === 'min');
}
// Misura 2 secondi di fotogrammi ogni minuto (solo se la pagina è visibile). Se per due
// misure di fila si scende sotto ~40 fps, gli effetti decorativi si spengono da soli.
function measureFps() {
  if (document.visibilityState !== 'visible' || resting) return;
  let frames = 0, start = 0;
  const step = t => {
    if (!start) start = t;
    frames++;
    if (t - start < 2000) return requestAnimationFrame(step);
    perf.fps = Math.round(frames * 1000 / (t - start));
    perf.slow = perf.fps < 40 ? perf.slow + 1 : 0;
    if (perf.slow >= 2 && perf.auto === 'full' && perfPref() === 'auto') { perf.auto = 'light'; applyPerf(); console.info('Lavagna lenta: effetti alleggeriti'); }
  };
  requestAnimationFrame(step);
}
applyPerf();
setTimeout(measureFps, 8000);
setInterval(measureFps, 60000);

/* ---------- Schermo sempre acceso ---------- */
let wakeLock = null;
async function keepAwake() { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (route === 'impostazioni' && BRIDGE) rerenderView(); keepAwake(); loadRemote(); loadUpcoming(); pullSync(); } else if (sync.dirty.size) pushSync(); });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', {scope: './'}).catch(() => {}));
}

if (S.exam && Date.now() - new Date(S.exam.end).getTime() > 3600000) { S.exam = null; save(); }
if (S.exam && !location.hash) location.hash = '#/verifica';
render();
if (!IS5A && !sync.pin && LIVE) setTimeout(() => { toast(`Classe ${CLS.toUpperCase()}: inserisci il codice lavagna in «Sincronizzazione»`); location.hash = '#/impostazioni'; }, 600);
loadBackgrounds();
setInterval(tick, 1000);
keepAwake();
loadRemote();
loadUpcoming();
pullSync();
applyDecor();
setInterval(applyDecor, 10 * 60 * 1000);   // cambia tema da solo quando arriva la festività
setInterval(() => { if (document.visibilityState === 'visible') pullSync(); }, 30000);
document.addEventListener('focusout', e => { if (e.target.id === 't-input' && timerEditing) endTimerEdit(true); });
document.addEventListener('focusout', () => setTimeout(() => { if (refreshPending) refreshAfterSync(); }, 50));
setInterval(() => { loadRemote(); loadBackgrounds(); loadUpcoming(); }, 5 * 60 * 1000);
})();
