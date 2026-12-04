/* 5AHub Lavagna | strumenti per la lavagna interattiva della classe.
   Elenco studenti, orario e storico restano solo nel browser della lavagna (localStorage):
   nessun nome viene pubblicato online. */
(() => {
'use strict';
const config = window.HUB_CONFIG || {};
const root = document.querySelector('#board');
const STORE = '5ahub.board.v1';
const LIVE = /^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(config.supabaseUrl || '') && Boolean(config.supabasePublishableKey);
const db = (LIVE && window.supabase?.createClient) ? window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {auth: {persistSession: false, autoRefreshToken: false}}) : null;
const IN_APP = /5AHubLavagna\//.test(navigator.userAgent); // aperta dall'app Android (già a schermo intero)
const DAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const GROUP_COLORS = ['#4f86f0', '#3dd4c2', '#f5c542', '#ef5b5b', '#b48cf2', '#f59b42', '#5ccf7a', '#f27ab8', '#7fc8f8', '#d0d66a'];

/* ---------- Impostazioni salvate sulla lavagna ---------- */
const DEFAULTS = {
  students: [],
  // Orario 5A INF (aggiornato al 5/10/2026). Indici: 0-3 = 1ª-4ª ora, 4 = intervallo, 5-7 = 5ª-7ª ora.
  bells: [
    {name: '1ª ora', start: '07:50', end: '08:50'},
    {name: '2ª ora', start: '08:50', end: '09:50'},
    {name: '3ª ora', start: '09:50', end: '10:45'},
    {name: '4ª ora', start: '10:45', end: '11:40'},
    {name: 'Intervallo', start: '11:40', end: '12:00'},
    {name: '5ª ora', start: '12:00', end: '12:55'},
    {name: '6ª ora', start: '12:55', end: '13:50'},
    {name: '7ª ora', start: '13:50', end: '14:50'}
  ],
  timetable: {           // giorno (1=lun ... 6=sab) -> indice campanella -> materia
    1: {0: 'Inglese', 1: 'T.P.S.I.', 2: 'Sistemi e reti', 3: 'Italiano', 5: 'Gestione progetto', 6: 'Gestione progetto', 7: 'Informatica'},
    2: {0: 'Italiano', 1: 'Italiano', 2: 'Sistemi e reti', 3: 'Sistemi e reti', 5: 'Inglese', 6: 'Matematica'},
    3: {0: 'Sistemi e reti', 1: 'T.P.S.I.', 2: 'Inglese', 3: 'Religione / I.A.R.', 5: 'Matematica', 6: 'Informatica'},
    4: {0: 'Storia', 1: 'Italiano', 2: 'Informatica', 3: 'Informatica', 5: 'Scienze motorie', 6: 'Scienze motorie'},
    5: {0: 'T.P.S.I.', 1: 'T.P.S.I.', 2: 'Storia', 3: 'Gestione progetto', 5: 'Matematica', 6: 'Informatica', 7: 'Informatica'}
  },
  drawn: [],              // nomi già interrogati nel giro corrente
  history: [],            // [{name, at}]
  absent: {date: '', names: []},
  noiseLimit: 62,
  groupMode: 'groups',
  groupN: 4,
  lastGroups: [],
  timerLast: 600,
  bg: 'auto',            // 'auto' (per data), 'none' oppure il nome del file in assets/sfondi
  game: {p1: 'Squadra Blu', p2: 'Squadra Verde', level: 'facile', target: 10}
};
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}');
    const merged = {...structuredClone(DEFAULTS), ...raw, game: {...DEFAULTS.game, ...(raw.game || {})}};
    if (!raw.timetable || !Object.keys(raw.timetable).length) { merged.timetable = structuredClone(DEFAULTS.timetable); merged.bells = structuredClone(DEFAULTS.bells); }
    return merged;
  } catch { return structuredClone(DEFAULTS); }
}
const S = load();
function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {} }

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
  draw: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  noise: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6M19 5l1.5 1.5"/>',
  groups: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14 15.5c.9-.6 1.9-.9 3-.9 2.8 0 5 2.2 5 5"/>',
  game: '<path d="M6 8h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5.4 1.8L15 15H9l-1.6 1.8A3 3 0 0 1 2 15v-3a4 4 0 0 1 4-4Z"/><path d="M7 11v3M5.5 12.5h3M15.5 11.5h.01M18 13.5h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.9 1.9-.1-.1a1.7 1.7 0 0 0-1.9-.3l-1.1.5V21h-2.7v-2.1l-1.1-.5a1.7 1.7 0 0 0-1.9.3l-.1.1-1.9-1.9.1-.1A1.7 1.7 0 0 0 7.5 15L7 14H5v-4h2l.5-1a1.7 1.7 0 0 0-.3-1.9l-.1-.1L9 5.1l.1.1A1.7 1.7 0 0 0 11 5.5l1-.5V3h3v2l1 .5a1.7 1.7 0 0 0 1.9-.3l.1-.1L20 7l-.1.1A1.7 1.7 0 0 0 19.5 9l.5 1h2v4h-2l-.6 1Z"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  back: '<path d="M19 12H5m7-7-7 7 7 7"/>',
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
  ['estrai', 'draw', 'Estrai', 'Estrattore equo per le interrogazioni'],
  ['rumore', 'noise', 'Rumore', 'Fonometro di classe'],
  ['timer', 'timer', 'Timer', 'Conto alla rovescia'],
  ['gruppi', 'groups', 'Gruppi', 'Gruppi casuali bilanciati'],
  ['gioco', 'game', 'Sfida', 'Sfida di calcolo a due, multi-touch'],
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
function currentBackground() {
  if (S.bg === 'none') return null;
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
    backgrounds = (Array.isArray(data.sfondi) ? data.sfondi : []).filter(b => b && validFile(b.file))
      .map(b => ({file: b.file, poster: validImg(b.poster) ? b.poster : '', titolo: String(b.titolo || b.file).slice(0, 60), dal: b.dal || '', al: b.al || ''}));
  } catch { backgrounds = []; }
  const now = currentBackground()?.file || null;
  if (now !== shownBg && (route === 'dash' || route === 'impostazioni')) render();
}
function bgVideo(bg) {
  return `<video class="bg-video" src="${BG_DIR}${esc(bg.file)}" ${bg.poster ? `poster="${BG_DIR}${esc(bg.poster)}"` : ''} autoplay muted loop playsinline preload="auto" aria-hidden="true" tabindex="-1"></video><div class="bg-shade"></div>`;
}
function openPlayer(bg) {
  closePlayer();
  const box = document.createElement('div');
  box.className = 'player'; box.id = 'player';
  box.innerHTML = `<video src="${BG_DIR}${esc(bg.file)}" autoplay playsinline controls></video><button class="btn" data-close-player>✕ Chiudi</button>`;
  document.body.appendChild(box);
  const v = box.querySelector('video');
  v.addEventListener('ended', closePlayer);
  box.querySelector('[data-close-player]').addEventListener('click', closePlayer);
  document.querySelectorAll('.bg-video').forEach(x => x.pause());
}
function closePlayer() {
  const box = document.querySelector('#player'); if (!box) return;
  box.querySelector('video')?.pause(); box.remove();
  document.querySelectorAll('.bg-video').forEach(x => x.play().catch(() => {}));
}

function shell() {
  const v = VIEWS.find(x => x[0] === route);
  const bg = route === 'dash' ? currentBackground() : null;
  shownBg = currentBackground()?.file || null;
  return `<div class="board">
  <nav class="rail" aria-label="Strumenti">
    <div class="rail-brand"><span>5A</span></div>
    ${VIEWS.slice(0, 6).map(([r, ic, t]) => `<button class="rail-btn ${route === r ? 'on' : ''}" data-go="${r}" ${route === r ? 'aria-current="page"' : ''}>${icon(ic)}${t}</button>`).join('')}
    <div class="rail-space"></div>
    <button class="rail-btn ${route === 'impostazioni' ? 'on' : ''}" data-go="impostazioni">${icon('settings')}Impostazioni</button>
    <a class="rail-btn" href="./" title="Torna a 5AHub">${icon('back')}Sito</a>
  </nav>
  <section class="stage ${bg ? 'with-bg' : ''}">${bg ? bgVideo(bg) : ''}
    <header class="topline">
      <div><h1>${esc(v[2] === 'Schermo' ? 'Lavagna 5A' : v[2])}</h1><div class="sub">${esc(v[3])}</div></div>
      <div class="top-tools"><span id="timer-pill"></span>${route !== 'dash' ? '<span class="mini-clock" id="mini-clock"></span>' : ''}${IN_APP ? '' : `<button class="btn icon ghost" data-act="fullscreen" title="Schermo intero" aria-label="Schermo intero">${icon('full')}</button>`}</div>
    </header>
    <main class="view" id="view">${VIEW_HTML[route]()}</main>
  </section></div>`;
}
function render() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  route = routeFromHash();
  root.innerHTML = shell();
  document.title = (VIEWS.find(v => v[0] === route)[2]) + ' · Lavagna 5AHub';
  cleanup = MOUNT[route]?.() || null;
  tick(); timerPaint();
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
  if (day === 0 || !bells.length || (anyTimetable && !lessonsFor(day))) {
    return `<div class="period"><div><div class="eyebrow">Oggi</div><div class="period-name">Niente lezioni</div><div class="period-meta">Goditi la giornata.</div></div></div>`;
  }
  const lessons = bells.filter(b => !b.brk);
  const cur = bells.find(b => secs >= b.s && secs < b.e);
  const next = bells.find(b => b.s > secs);
  const nextLine = n => n ? `<div class="next-line">Poi: <b>${esc(labelOf(day, n))}</b> alle ${esc(n.start)}${!n.brk && subjectOf(day, n) ? ` · ${esc(n.name)}` : ''}</div>` : `<div class="next-line">È l'ultima ora della giornata.</div>`;
  if (cur) {
    const pct = Math.min(100, (secs - cur.s) / (cur.e - cur.s) * 100);
    const after = bells.find(b => b.s >= cur.e);
    return `<div class="period"><div><div class="eyebrow">${cur.brk ? 'Pausa' : 'Adesso'}</div><div class="period-name">${esc(labelOf(day, cur))}</div><div class="period-meta">${esc(cur.brk ? '' : cur.name + ' · ')}${esc(cur.start)}–${esc(cur.end)}</div></div>
      <div class="period-left"><small>CAMPANELLA TRA</small>${fmtDur(cur.e - secs)}</div>
      <div class="bar"><i style="width:${pct.toFixed(2)}%"></i></div>${nextLine(after)}</div>`;
  }
  if (next && secs < bells[0].s) {
    return `<div class="period"><div><div class="eyebrow">Prima ora</div><div class="period-name">${esc(labelOf(day, next))}</div><div class="period-meta">Inizio alle ${esc(next.start)}</div></div><div class="period-left"><small>INIZIA TRA</small>${fmtDur(next.s - secs)}</div></div>`;
  }
  if (next) {
    return `<div class="period"><div><div class="eyebrow">Cambio ora</div><div class="period-name">${esc(labelOf(day, next))}</div><div class="period-meta">${esc(next.name)} · ${esc(next.start)}</div></div><div class="period-left"><small>INIZIA TRA</small>${fmtDur(next.s - secs)}</div></div>`;
  }
  return `<div class="period"><div><div class="eyebrow">Fine giornata</div><div class="period-name">Lezioni finite</div><div class="period-meta">${lessons.length} ore oggi. Buon pomeriggio!</div></div></div>`;
}
let calendarSources = [];
let news = [];
function agendaUrl() {
  const base = config.googleCalendarEmbed;
  if (!base) return '';
  try {
    const u = new URL(base);
    if (u.protocol !== 'https:') return '';
    const colors = u.searchParams.getAll('color');
    for (let i = colors.length; i < u.searchParams.getAll('src').length; i++) u.searchParams.append('color', '#3F51B5');
    for (const s of calendarSources) { u.searchParams.append('src', s.calendar_id); u.searchParams.append('color', s.color); }
    for (const [k, v] of Object.entries({mode: 'AGENDA', showTitle: '0', showNav: '0', showPrint: '0', showTabs: '0', showCalendars: '0', showTz: '0', showDate: '0', hl: 'it'})) u.searchParams.set(k, v);
    return u.toString();
  } catch { return ''; }
}
function newsHTML() {
  if (!db) return '<p class="muted">Collegamento al portale non configurato.</p>';
  if (!news.length) return '<p class="muted">Nessuna comunicazione recente.</p>';
  return news.map(n => `<div class="news-item"><h3>${esc(n.title)}</h3>${n.body ? `<p>${esc(n.body)}</p>` : ''}</div>`).join('');
}
function dashHTML() {
  const url = agendaUrl();
  return `<div class="dash">
    <div class="dash-left">
      <div class="clock-card"><div class="eyebrow">Classe ${esc(config.className || '5A')} · ${esc(config.academicYear || '')}</div><div class="big-time" id="d-time"></div><div class="big-date" id="d-date"></div>${currentBackground() ? `<div class="row" style="margin-top:1.4em"><button class="btn small" data-act="bg-play">${icon('play', 18)} Guarda il video con l'audio</button></div>` : ''}</div>
      <div class="panel" id="d-period"></div>
    </div>
    <div class="dash-right">
      <div class="panel agenda"><h2>Prossimi impegni</h2><div class="frame" id="d-agenda">${url ? `<iframe title="Prossimi impegni della classe" src="${esc(url)}" referrerpolicy="strict-origin-when-cross-origin"></iframe>` : '<div class="empty">Calendario non configurato.</div>'}</div></div>
      <div class="panel news"><h2>Comunicazioni</h2><div id="d-news">${newsHTML()}</div></div>
    </div></div>`;
}
async function loadRemote() {
  if (!db) return;
  try {
    const [src, posts] = await Promise.all([
      db.from('hub_calendar_sources').select('subject,calendar_id,color').order('subject'),
      db.from('hub_posts').select('title,body,created_at').eq('kind', 'announcement').order('created_at', {ascending: false}).limit(4)
    ]);
    if (!src.error) {
      const next = (src.data || []).filter(x => x.calendar_id && /^#[0-9a-f]{6}$/i.test(x.color));
      if (JSON.stringify(next) !== JSON.stringify(calendarSources)) {
        calendarSources = next;
        const frame = document.querySelector('#d-agenda iframe');
        if (frame) frame.src = agendaUrl();
      }
    }
    if (!posts.error) { news = posts.data || []; const box = document.querySelector('#d-news'); if (box) box.innerHTML = newsHTML(); }
  } catch (e) { console.warn('Dati del portale non disponibili', e); }
}
function tick() {
  const now = new Date();
  const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const mini = document.querySelector('#mini-clock'); if (mini) mini.textContent = hm;
  if (route !== 'dash') return;
  const t = document.querySelector('#d-time'); if (t) t.innerHTML = `${hm}<small>${pad(now.getSeconds())}</small>`;
  const d = document.querySelector('#d-date'); if (d) { const t2 = now.toLocaleDateString('it-IT', {weekday: 'long', day: 'numeric', month: 'long'}); d.textContent = t2.charAt(0).toUpperCase() + t2.slice(1); }
  const p = document.querySelector('#d-period'); if (p) p.innerHTML = periodHTML(now);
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

/* ---------- 3. Fonometro ---------- */
function noiseHTML() {
  return `<div class="noise">
    <div class="light" id="n-light">
      <div class="lamp-stack"><div class="lamp r" id="l-r"></div><div class="lamp y" id="l-y"></div><div class="lamp g" id="l-g"></div></div>
      <div class="light-text" id="n-text">Fonometro spento</div>
      <button class="btn huge primary" data-act="noise-toggle" id="n-btn">${icon('noise', 34)} Accendi</button>
    </div>
    <div class="panel meter">
      <div class="meter-bar"><div class="meter-fill" id="n-fill"></div><div class="meter-mark warn" id="n-warn"><span>Attenzione</span></div><div class="meter-mark" id="n-mark"><span>Limite</span></div></div>
      <div><div class="row" style="justify-content:space-between"><b>Limite di rumore</b><span class="muted">più a destra = più tolleranza</span></div>
        <input class="slider" type="range" min="20" max="95" step="1" value="${S.noiseLimit}" id="n-limit" aria-label="Limite di rumore"></div>
      <div class="stats"><div class="stat"><b id="n-red">0 s</b><span>tempo oltre il limite</span></div><div class="stat"><b id="n-count">0</b><span>volte oltre il limite</span></div><div class="stat"><b id="n-peak">0</b><span>picco (su 100)</span></div></div>
      <p class="hint">Il suono viene solo misurato in tempo reale: niente viene registrato o inviato.</p>
    </div></div>`;
}
const noise = {on: false, stream: null, ctx: null, raf: 0, level: 0, red: 0, count: 0, peak: 0, lastT: 0, hotUntil: 0, wasRed: false};
function noiseMarks() {
  const lim = S.noiseLimit, warn = lim * .78;
  const m = document.querySelector('#n-mark'), w = document.querySelector('#n-warn');
  if (m) m.style.bottom = lim + '%'; if (w) w.style.bottom = warn + '%';
}
async function noiseStart() {
  try {
    noise.stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}});
  } catch (e) {
    toast(e?.name === 'NotAllowedError' ? 'Permesso del microfono negato' : 'Microfono non disponibile su questo dispositivo'); return;
  }
  noise.ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = noise.ctx.createMediaStreamSource(noise.stream);
  const an = noise.ctx.createAnalyser(); an.fftSize = 2048; src.connect(an);
  const buf = new Float32Array(an.fftSize);
  Object.assign(noise, {on: true, level: 0, red: 0, count: 0, peak: 0, lastT: performance.now(), hotUntil: 0, wasRed: false});
  const btn = document.querySelector('#n-btn'); if (btn) btn.innerHTML = `${icon('pause', 34)} Spegni`;
  const loop = t => {
    an.getFloatTimeDomainData(buf);
    let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-9);
    const v = Math.max(0, Math.min(100, (db + 70) / 60 * 100)); // -70 dBFS -> 0, -10 dBFS -> 100
    noise.level += (v - noise.level) * (v > noise.level ? .35 : .06);
    const dt = (t - noise.lastT) / 1000; noise.lastT = t;
    const lim = S.noiseLimit, warn = lim * .78;
    if (noise.level >= lim) noise.hotUntil = t + 1500;
    const red = t < noise.hotUntil;
    if (red) noise.red += dt;
    if (red && !noise.wasRed) noise.count++;
    noise.wasRed = red;
    noise.peak = Math.max(noise.peak, noise.level);
    const state = red ? 'red' : noise.level >= warn ? 'yellow' : 'green';
    const q = s => document.querySelector(s);
    q('#n-fill').style.clipPath = `inset(${(100 - noise.level).toFixed(1)}% 0 0 0)`;
    q('#l-r').classList.toggle('on', state === 'red'); q('#l-y').classList.toggle('on', state === 'yellow'); q('#l-g').classList.toggle('on', state === 'green');
    const light = q('#n-light'); light.classList.toggle('red', state === 'red'); light.classList.toggle('yellow', state === 'yellow');
    q('#n-text').textContent = state === 'red' ? 'Troppo rumore!' : state === 'yellow' ? 'Abbassiamo un po\'' : 'Perfetto così';
    q('#n-red').textContent = Math.round(noise.red) + ' s'; q('#n-count').textContent = noise.count; q('#n-peak').textContent = Math.round(noise.peak);
    noise.raf = requestAnimationFrame(loop);
  };
  noise.raf = requestAnimationFrame(loop);
}
function noiseStop() {
  cancelAnimationFrame(noise.raf); noise.raf = 0;
  noise.stream?.getTracks().forEach(t => t.stop()); noise.stream = null;
  noise.ctx?.close().catch(() => {}); noise.ctx = null; noise.on = false;
}

/* ---------- 4. Timer (continua anche cambiando strumento) ---------- */
const T = {total: S.timerLast || 600, left: S.timerLast || 600, running: false, endAt: 0, finished: false, iv: 0};
function timerHTML() {
  const presets = [1, 3, 5, 10, 15, 20, 30, 45, 60];
  return `<div class="timer" id="t-root">
    <div class="ring"><svg viewBox="0 0 200 200"><circle class="track" cx="100" cy="100" r="88"/><circle class="prog" id="t-prog" cx="100" cy="100" r="88" stroke-dasharray="552.92" stroke-dashoffset="0"/></svg>
      <div class="ring-text"><div class="ring-time" id="t-time"></div><div class="ring-label" id="t-label"></div></div></div>
    <div class="row" style="justify-content:center">
      <button class="btn" data-act="t-add" data-sec="-60">−1 min</button>
      <button class="btn huge primary" data-act="t-toggle" id="t-btn"></button>
      <button class="btn" data-act="t-add" data-sec="60">+1 min</button>
      <button class="btn icon" data-act="t-reset" title="Azzera" aria-label="Azzera">${icon('reset')}</button>
    </div>
    <div class="presets">${presets.map(m => `<button class="btn small ${T.total === m * 60 ? 'sel' : ''}" data-act="t-set" data-min="${m}">${m} min</button>`).join('')}</div>
  </div>`;
}
function timerLeft() { return T.running ? Math.max(0, (T.endAt - Date.now()) / 1000) : T.left; }
function timerPaint() {
  const left = timerLeft();
  const pill = document.querySelector('#timer-pill');
  if (pill) pill.innerHTML = (route !== 'timer' && (T.running || T.finished)) ? `<button class="btn small ${T.finished ? 'danger' : ''}" data-go="timer">${icon('timer', 18)} ${T.finished ? 'Tempo scaduto' : fmtDur(left)}</button>` : '';
  if (route !== 'timer') return;
  const q = s => document.querySelector(s);
  const prog = q('#t-prog'); if (!prog) return;
  const frac = T.total ? left / T.total : 0;
  prog.style.strokeDashoffset = (552.92 * (1 - frac)).toFixed(2);
  prog.classList.toggle('warn', !T.finished && left <= Math.max(10, Math.min(60, T.total * .1)) && left > 0);
  prog.classList.toggle('end', T.finished);
  q('#t-time').textContent = fmtDur(left);
  q('#t-label').textContent = T.finished ? 'Tempo scaduto!' : T.running ? 'In corso' : left < T.total ? 'In pausa' : 'Pronto';
  q('#t-root').classList.toggle('finished', T.finished);
  q('#t-btn').innerHTML = T.running ? `${icon('pause', 34)} Pausa` : `${icon('play', 34)} ${left < T.total && left > 0 ? 'Riprendi' : 'Avvia'}`;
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
function timerSet(sec) { clearInterval(T.iv); Object.assign(T, {total: sec, left: sec, running: false, finished: false}); S.timerLast = sec; save(); }

/* ---------- 5. Gruppi ---------- */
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

/* ---------- 6. Sfida a due (multi-touch) ---------- */
const G = {phase: 'setup', q: null, score: [0, 0], locked: [false, false], busy: false, opts: [[], []]};
function question(level) {
  const r = (a, b) => a + randInt(b - a + 1);
  let text, ans;
  const kind = randInt(level === 'facile' ? 2 : 3);
  if (level === 'facile') {
    if (kind === 0) { const a = r(2, 12), b = r(2, 12); text = `${a} + ${b}`; ans = a + b; }
    else { const a = r(8, 25), b = r(2, a - 1); text = `${a} − ${b}`; ans = a - b; }
  } else if (level === 'medio') {
    if (kind === 0) { const a = r(2, 10), b = r(2, 10); text = `${a} × ${b}`; ans = a * b; }
    else if (kind === 1) { const a = r(15, 70), b = r(12, 49); text = `${a} + ${b}`; ans = a + b; }
    else { const b = r(2, 10), q = r(2, 10); text = `${b * q} ÷ ${b}`; ans = q; }
  } else {
    if (kind === 0) { const a = r(12, 29), b = r(3, 9); text = `${a} × ${b}`; ans = a * b; }
    else if (kind === 1) { const a = r(11, 20); text = `${a}²`; ans = a * a; }
    else { const b = r(6, 15), q = r(6, 15); text = `${b * q} ÷ ${b}`; ans = q; }
  }
  const wrong = new Set();
  const deltas = shuffle([1, -1, 2, -2, 10, -10, 3, -3, 5, -5, 11, -9]);
  for (const d of deltas) { const w = ans + d; if (w >= 0 && w !== ans) wrong.add(w); if (wrong.size === 3) break; }
  return {text, ans, opts: [ans, ...wrong]};
}
function gameNext() {
  G.q = question(S.game.level);
  G.opts = [shuffle(G.q.opts), shuffle(G.q.opts)];
  G.locked = [false, false]; G.busy = false;
}
function sideHTML(i) {
  const name = i ? S.game.p2 : S.game.p1;
  return `<div class="side p${i + 1} ${G.locked[i] ? 'locked' : ''}" id="side-${i}">
    <div class="side-name">${esc(name)}</div><div class="side-score">${G.score[i]}</div>
    <div class="question">${esc(G.q.text)} = ?</div>
    <div class="answers">${G.opts[i].map(v => `<button class="ans" data-side="${i}" data-val="${v}">${v}</button>`).join('')}</div></div>`;
}
function gameHTML() {
  if (G.phase === 'setup') {
    const lv = [['facile', 'Facile', '+ e − entro 25'], ['medio', 'Medio', 'tabelline, + entro 120, ÷'], ['difficile', 'Difficile', '× a due cifre, quadrati, ÷']];
    return `<div class="game-setup">
      <div class="panel"><div class="eyebrow">Come si gioca</div><h2 style="margin-top:.3em">Due squadre, uno schermo</h2><p class="muted">Ogni squadra usa la propria metà della lavagna. Compare la stessa operazione: chi tocca per primo la risposta giusta fa punto. Chi sbaglia resta bloccato per un secondo.</p></div>
      <div class="panel"><h2>Squadre</h2><div class="row" style="flex-wrap:nowrap"><input type="text" id="g-p1" maxlength="24" value="${esc(S.game.p1)}" aria-label="Nome squadra sinistra"><input type="text" id="g-p2" maxlength="24" value="${esc(S.game.p2)}" aria-label="Nome squadra destra"></div></div>
      <div class="panel"><h2>Difficoltà</h2><div class="row">${lv.map(([k, t, d]) => `<button class="btn ${S.game.level === k ? 'sel' : ''}" data-act="g-level" data-level="${k}" style="flex-direction:column;gap:0;padding:.6em 1.3em">${t}<small style="font-weight:600;opacity:.75;font-family:'DM Sans'">${d}</small></button>`).join('')}</div>
        <h2 style="margin-top:1em">Punti per vincere</h2><div class="row">${[5, 10, 15, 20].map(n => `<button class="btn ${S.game.target === n ? 'sel' : ''}" data-act="g-target" data-n="${n}">${n}</button>`).join('')}</div></div>
      <div class="row" style="justify-content:center"><button class="btn huge primary" data-act="g-start">${icon('play', 34)} Inizia la sfida</button></div></div>`;
  }
  const win = G.score.findIndex(s => s >= S.game.target);
  return `<div class="duel" id="duel">${sideHTML(0)}${sideHTML(1)}<div class="duel-mid"></div>
    ${win >= 0 ? `<div class="winner"><div class="eyebrow">Vince</div><h2>${esc(win ? S.game.p2 : S.game.p1)}</h2><p class="muted" style="font-size:1.4em">${G.score[0]} – ${G.score[1]}</p><div class="row"><button class="btn huge primary" data-act="g-start">${icon('reset', 32)} Rivincita</button><button class="btn" data-act="g-menu">Impostazioni sfida</button></div></div>`
      : `<button class="btn small ghost" data-act="g-menu" style="position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:3;background:#0b1729">Esci</button>`}</div>`;
}
function gameAnswer(i, val) {
  if (G.busy || G.locked[i] || !G.q) return;
  const side = document.querySelector('#side-' + i);
  if (val === G.q.ans) {
    G.busy = true; G.score[i]++;
    side?.classList.add('flash-ok'); tone(880, 0, .12); tone(1175, .1, .2);
    setTimeout(() => { if (route !== 'gioco') return; if (G.score[i] < S.game.target) gameNext(); else tone(523, 0, .2), tone(659, .2, .2), tone(784, .4, .4); rerenderView(); }, 650);
  } else {
    G.locked[i] = true; side?.classList.add('flash-ko', 'locked'); tone(180, 0, .25, .2);
    setTimeout(() => { G.locked[i] = false; const el = document.querySelector('#side-' + i); el?.classList.remove('flash-ko', 'locked'); }, 1100);
  }
}

/* ---------- 7. Impostazioni ---------- */
function settingsHTML() {
  const lessons = bellList().filter(b => !b.brk);
  return `<div class="settings">
    <div class="panel"><h2>Studenti della classe</h2><textarea id="s-students" placeholder="Un nome per riga&#10;Mario Rossi&#10;Giulia Bianchi" spellcheck="false">${esc(S.students.join('\n'))}</textarea>
      <p class="hint">${S.students.length} nomi. Restano salvati solo nel browser di questa lavagna, non sul sito pubblico.</p>
      <div class="row" style="margin-top:1em"><button class="btn primary" data-act="s-save-students">Salva elenco</button></div></div>
    <div class="panel"><h2>Campanelle</h2><div class="bells">${S.bells.map((b, i) => `<div class="bell-row"><input type="text" data-bell="${i}" data-k="name" value="${esc(b.name)}" aria-label="Nome"><input type="time" data-bell="${i}" data-k="start" value="${esc(b.start)}" aria-label="Inizio"><input type="time" data-bell="${i}" data-k="end" value="${esc(b.end)}" aria-label="Fine"><button class="btn icon small danger" data-act="s-del-bell" data-i="${i}" aria-label="Elimina">×</button></div>`).join('')}</div>
      <p class="hint">Le righe chiamate «Intervallo» o «Ricreazione» vengono trattate come pause.</p>
      <div class="row" style="margin-top:1em"><button class="btn small" data-act="s-add-bell">+ Aggiungi riga</button><button class="btn small ghost" data-act="s-reset-bells">Ripristina orario 5A INF</button></div></div>
    <div class="panel" style="grid-column:1/-1"><h2>Orario settimanale</h2><div class="tt-wrap"><table class="tt"><thead><tr><th></th>${DAYS.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>${lessons.map(b => `<tr><th>${esc(b.name)}<br><span class="muted" style="font-weight:600">${esc(b.start)}</span></th>${DAYS.map((_, di) => `<td><input type="text" data-tt-day="${di + 1}" data-tt-bell="${b.i}" value="${esc(S.timetable[di + 1]?.[b.i] || '')}" aria-label="${DAYS[di]} ${esc(b.name)}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="hint">Se un giorno resta vuoto (es. sabato) lo schermo mostra «Niente lezioni». Si salva da solo.</p></div>
    <div class="panel"><h2>Interrogazioni</h2><p class="muted">${S.drawn.length} già estratti nel giro corrente · ${S.history.length} estrazioni nello storico.</p>
      ${S.history.length ? `<div style="max-height:220px;overflow:auto;margin-top:.8em">${S.history.slice(0, 40).map(h => `<div class="news-item" style="padding:.35em 0"><b>${esc(h.name)}</b> <span class="muted">· ${esc(new Date(h.at).toLocaleString('it-IT', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))}</span></div>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:1em"><button class="btn small danger" data-act="new-round">Ricomincia il giro</button><button class="btn small danger" data-act="s-clear-history">Cancella storico</button></div></div>
    <div class="panel"><h2>Video di sfondo</h2><p class="muted">Compare dietro lo schermo principale.</p>
      <div class="row" style="margin-top:1em">${[['auto', 'Automatico (per data)'], ...backgrounds.map(b => [b.file, b.titolo]), ['none', 'Nessuno']].map(([k, t]) => `<button class="btn small ${(S.bg || 'auto') === k ? 'sel' : ''}" data-act="bg-set" data-bg="${esc(k)}">${esc(t)}</button>`).join('')}</div>
      <p class="hint">${backgrounds.length ? `Oggi: ${esc(currentBackground()?.titolo || 'nessun video')}.` : 'Nessun video in assets/sfondi.'} Per cambiarlo: copia il nuovo .mp4 nella cartella <b>site/assets/sfondi</b> e aggiungilo in <b>sfondi.json</b>, con le date in cui deve comparire.</p></div>
    <div class="panel"><h2>Backup</h2><p class="muted">Salva le impostazioni in un file per spostarle su un'altra lavagna o recuperarle se il browser viene ripulito.</p>
      <div class="row" style="margin-top:1em"><button class="btn small" data-act="s-export">Esporta file</button><label class="btn small">Importa file<input type="file" accept="application/json,.json" id="s-import" hidden></label></div></div>
  </div>`;
}
function saveStudents() {
  const box = document.querySelector('#s-students'); if (!box) return;
  const list = [...new Set(box.value.split('\n').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, 60);
  S.students = list;
  S.drawn = S.drawn.filter(n => list.includes(n));
  S.absent.names = S.absent.names.filter(n => list.includes(n));
  save(); toast(`Elenco salvato: ${list.length} studenti`);
}

/* ---------- Tabelle viste ---------- */
const VIEW_HTML = {dash: dashHTML, estrai: drawHTML, rumore: noiseHTML, timer: timerHTML, gruppi: groupsHTML, gioco: gameHTML, impostazioni: settingsHTML};
const MOUNT = {
  rumore() { noiseMarks(); return () => noiseStop(); },
  gioco() {
    const duel = document.querySelector('#duel');
    if (!duel) return null;
    const onDown = e => { const b = e.target.closest('.ans'); if (!b) return; e.preventDefault(); gameAnswer(+b.dataset.side, +b.dataset.val); };
    duel.addEventListener('pointerdown', onDown);
    return () => duel.removeEventListener('pointerdown', onDown);
  },
  impostazioni() {
    return () => { const box = document.querySelector('#s-students'); if (box && box.value.trim() !== S.students.join('\n')) saveStudents(); };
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
    case 'bg-play': { const bg = currentBackground(); if (bg) openPlayer(bg); break; }
    case 'bg-set': S.bg = el.dataset.bg; save(); rerenderView(); toast('Sfondo aggiornato: apri «Schermo» per vederlo'); break;
    case 'undo-draw': { const n = S.drawn.pop(); if (n) { const h = S.history.findIndex(x => x.name === n); if (h >= 0) S.history.splice(h, 1); lastPick = ''; save(); toast(`${n} rimesso nel mazzo`); rerenderView(); } break; }
    case 'new-round': if (confirmSoft(el, 'Tocca di nuovo per confermare')) { S.drawn = []; lastPick = ''; save(); toast('Nuovo giro: tutti di nuovo in gioco'); rerenderView(); } break;
    case 'toggle-absent': { const n = el.dataset.name; const ab = absentToday(); const i = ab.indexOf(n); if (i >= 0) ab.splice(i, 1); else ab.push(n); save(); rerenderView(); break; }
    case 'noise-toggle': if (noise.on) { noiseStop(); rerenderView(); } else noiseStart(); break;
    case 't-toggle': T.running ? timerPause() : timerStart(); break;
    case 't-reset': timerSet(T.total); timerPaint(); break;
    case 't-set': timerSet(+el.dataset.min * 60); rerenderView(); break;
    case 't-add': {
      const d = +el.dataset.sec;
      if (T.running) { T.endAt = Math.max(Date.now() + 1000, T.endAt + d * 1000); T.total = Math.max(T.total + d, Math.ceil(timerLeft())); }
      else { const v = Math.max(60, Math.min(5 * 3600, Math.round(T.left) + d)); T.left = v; T.total = Math.max(v, d > 0 ? T.total + d : v); T.finished = false; if (T.left === T.total) { S.timerLast = v; save(); } }
      timerPaint(); break;
    }
    case 'g-mode': S.groupMode = el.dataset.mode; S.groupN = S.groupMode === 'groups' ? 4 : 3; save(); rerenderView(); break;
    case 'g-step': S.groupN = Math.max(S.groupMode === 'groups' ? 2 : 2, Math.min(15, S.groupN + +el.dataset.d)); save(); rerenderView(); break;
    case 'g-make': S.lastGroups = makeGroups(); save(); tone(700, 0, .12); rerenderView(); break;
    case 'g-level': S.game.level = el.dataset.level; save(); rerenderView(); break;
    case 'g-target': S.game.target = +el.dataset.n; save(); rerenderView(); break;
    case 'g-start': {
      const p1 = document.querySelector('#g-p1'), p2 = document.querySelector('#g-p2');
      if (p1) S.game.p1 = p1.value.trim() || DEFAULTS.game.p1;
      if (p2) S.game.p2 = p2.value.trim() || DEFAULTS.game.p2;
      save(); audio(); G.phase = 'play'; G.score = [0, 0]; gameNext(); rerenderView(); break;
    }
    case 'g-menu': G.phase = 'setup'; rerenderView(); break;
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
root.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'n-limit') { S.noiseLimit = +t.value; save(); noiseMarks(); return; }
  if (t.id === 's-import') {
    const file = t.files?.[0]; if (!file) return;
    file.text().then(txt => {
      const data = JSON.parse(txt);
      if (!data || !Array.isArray(data.students) || !Array.isArray(data.bells)) throw Error('formato');
      Object.assign(S, {...structuredClone(DEFAULTS), ...data, game: {...DEFAULTS.game, ...(data.game || {})}});
      save(); toast('Impostazioni importate'); rerenderView();
    }).catch(() => toast('File non valido'));
    return;
  }
  if (t.dataset.bell !== undefined) { const b = S.bells[+t.dataset.bell]; if (b) { b[t.dataset.k] = t.value; save(); if (t.dataset.k !== 'end') rerenderView(); } return; }
  if (t.dataset.ttDay) { const d = t.dataset.ttDay; S.timetable[d] ||= {}; S.timetable[d][t.dataset.ttBell] = t.value.trim().slice(0, 40); save(); return; }
});
root.addEventListener('input', e => { if (e.target.id === 'n-limit') { S.noiseLimit = +e.target.value; noiseMarks(); } });
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') closePlayer();
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.code === 'Space' || e.key === 'Enter') {
    if (route === 'estrai') { e.preventDefault(); drawPool().length ? doDraw() : null; }
    else if (route === 'timer') { e.preventDefault(); T.running ? timerPause() : timerStart(); }
  }
});
window.addEventListener('hashchange', render);

/* ---------- Schermo sempre acceso ---------- */
let wakeLock = null;
async function keepAwake() { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); loadRemote(); } });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', {scope: './'}).catch(() => {}));
}

render();
loadBackgrounds();
setInterval(tick, 1000);
keepAwake();
loadRemote();
setInterval(() => { loadRemote(); loadBackgrounds(); }, 5 * 60 * 1000);
})();
