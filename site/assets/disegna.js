/* 5AHub Lavagna — «Disegna» (versione 2): lavagna per scrivere con penna e dita.
   Pensata per non bloccarsi mai:
   - tela 2D normale (niente modalità "desynchronized", instabile su alcune GPU Android);
   - il disegno è salvato come vettori: se la GPU perde la tela, o l'app va in secondo piano,
     tutto si ridisegna da solo;
   - touch-action:none + eventi su window: i gesti di sistema non "rubano" il tratto,
     e un sorvegliante chiude i tratti rimasti a metà (dito alzato senza evento);
   - ogni gestore è protetto: un errore non ferma la lavagna, la ripristina;
   - salvataggio nel dispositivo (IndexedDB) ritardato e mai durante il tratto.
   Funzioni: penna con pressione, evidenziatore, gomma, gomma per tratti, linee, frecce,
   rettangoli, cerchi, 8 colori, 4 spessori, 5 sfondi, pagine, annulla/ripeti,
   palmo = gomma, dita ignorate mentre si scrive con la penna, più persone insieme,
   foto e PDF come sfondo da annotare (una pagina per ogni pagina del PDF),
   appunti in PDF con QR code da scaricare col telefono.
   Uso: Disegna.mount(elemento) → funzione per smontare. */
(() => {
'use strict';
const LW = 1920;                                    // larghezza logica: le coordinate non dipendono dallo schermo
const COLORS = ['#111827', '#ffffff', '#2563eb', '#dc2626', '#16a34a', '#f59e0b', '#9333ea', '#ec4899'];
const SIZES = [3, 6, 11, 20];
const BGS = {
  white: {label: 'Bianca', fill: '#ffffff', dark: false},
  grid: {label: 'Quadretti', fill: '#ffffff', dark: false},
  lines: {label: 'Righe', fill: '#ffffff', dark: false},
  green: {label: 'Verde', fill: '#1f3d2c', dark: true},
  black: {label: 'Nera', fill: '#0f141b', dark: true}
};
const TOOLS = [['pen', 'Penna'], ['hl', 'Evidenz.'], ['er', 'Gomma'], ['ers', 'Tratto'], ['line', 'Linea'], ['arrow', 'Freccia'], ['rect', 'Rettang.'], ['ell', 'Cerchio']];
const SHAPE = new Set(['line', 'arrow', 'rect', 'ell']);
const PALM_PX = 46;                                  // contatto più largo (px CSS) = palmo → gomma
const PREFS_KEY = '5ahub.disegna.prefs';
const DB_NAME = 'lavagna5a-disegna2', STORE = 'doc', IMGS = 'img', DOC_KEY = 'main';
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';

const I = {
  pen: '<path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/><path d="M14 6l3 3"/>',
  hl: '<path d="m9 11-5 5v4h4l5-5"/><path d="m13 15 7-7a2.1 2.1 0 0 0-3-3l-7 7"/><path d="M3 22h8"/>',
  er: '<path d="M7 21h13"/><path d="m5 15 9-9a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L13 19H8.5L5 15.5a.7.7 0 0 1 0-.5Z"/>',
  ers: '<path d="M4 17c3-6 6-9 9-6s4 4 7-2"/><path d="m15 15 5 5m0-5-5 5"/>',
  line: '<path d="M5 19 19 5"/>', arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>', ell: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>', redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  bg: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  palm: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 7-6 7-2.5 0-4-1-5.5-3L3 14.5a1.5 1.5 0 0 1 2.3-1.9L8 15"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  prev: '<path d="m15 18-6-6 6-6"/>', next: '<path d="m9 18 6-6-6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  delpage: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9.5 10 5 5m0-5-5 5"/>',
  save: '<path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M5 21h14"/>',
  imp: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'
};
const ic = (n, s = 26) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;

/* ---------- Stato condiviso (resta in memoria tra un'apertura e l'altra della scheda) ---------- */
const newPage = bg => ({bg: bg || 'white', items: []});
let doc = null;                                      // {page, pages:[{bg, items}]}
let loading = null;
const undoStack = [], redoStack = [];
const prefs = Object.assign({tool: 'pen', color: 0, size: 1, palm: true, penOnly: true}, (() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } })());
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} };

/* ---------- Salvataggio nel dispositivo (IndexedDB, con timeout: non resta mai appeso) ---------- */
let dbp = null;
function idb() {
  if (!dbp) dbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open(DB_NAME, 2);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE); if (!d.objectStoreNames.contains(IMGS)) d.createObjectStore(IMGS); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('blocked'));
    } catch (e) { rej(e); }
  });
  return dbp;
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
async function loadDoc() {
  try {
    const db = await withTimeout(idb(), 2000);
    const v = await withTimeout(new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).get(DOC_KEY); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }), 2000);
    if (v && Array.isArray(v.pages) && v.pages.length) {
      const d = {page: Math.min(v.page | 0, v.pages.length - 1), pages: v.pages.map(p => ({bg: BGS[p.bg] ? p.bg : 'white', items: Array.isArray(p.items) ? p.items : [], ...(p.img && p.img.key ? {img: p.img} : {})}))};
      pruneImages(db, d);
      return d;
    }
  } catch (e) { console.warn('Disegna: salvataggio non disponibile, si lavora in memoria', e); }
  return {page: 0, pages: [newPage('white')]};
}
// Immagini (foto e pagine di PDF) salvate a parte come Blob; si eliminano quelle non più usate.
function pruneImages(db, d) {
  try {
    const used = new Set(d.pages.map(p => p.img?.key).filter(Boolean));
    const st = db.transaction(IMGS, 'readwrite').objectStore(IMGS), q = st.getAllKeys();
    q.onsuccess = () => q.result.forEach(k => { if (!used.has(k)) st.delete(k); });
  } catch {}
}
const imgUrls = new Map();
async function putImage(blob) {
  const key = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  imgUrls.set(key, URL.createObjectURL(blob));
  try { const db = await withTimeout(idb(), 2000); db.transaction(IMGS, 'readwrite').objectStore(IMGS).put(blob, key); } catch {}
  return key;
}
async function imageUrl(key) {
  if (imgUrls.has(key)) return imgUrls.get(key);
  try {
    const db = await withTimeout(idb(), 2000);
    const b = await withTimeout(new Promise((res, rej) => { const q = db.transaction(IMGS).objectStore(IMGS).get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }), 3000);
    if (b) { const u = URL.createObjectURL(b); imgUrls.set(key, u); return u; }
  } catch {}
  return '';
}
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(Error('Immagine non leggibile')); i.src = src; });
const canvasBlob = (c, q = .86) => new Promise(res => c.toBlob(res, 'image/jpeg', q));
let saveTimer = 0;
function scheduleSave(now) {
  clearTimeout(saveTimer);
  const run = () => {
    if (!doc) return;
    if (active.size) { saveTimer = setTimeout(run, 800); return; }   // mai durante un tratto
    idb().then(db => { try { db.transaction(STORE, 'readwrite').objectStore(STORE).put(doc, DOC_KEY); } catch {} }).catch(() => {});
  };
  if (now) run(); else saveTimer = setTimeout(run, 1500);
}

/* ---------- Disegno ---------- */
const active = new Map();                            // pointerId → tratto in corso
const pageNow = () => doc.pages[doc.page];
const isDark = () => BGS[pageNow().bg].dark;
const inkColor = () => { const c = COLORS[prefs.color] || COLORS[0]; if (isDark() && c === '#111827') return '#ffffff'; if (!isDark() && c === '#ffffff') return '#111827'; return c; };
const pf = p => .3 + 1.4 * p;                         // pressione → fattore spessore (0.5 = normale)

// Penna/gomma: curve morbide tra i punti medi. Lo stesso codice serve sia mentre si scrive
// (un pezzo alla volta) sia per ridisegnare: il risultato è identico.
function penSeg(ctx, it, i) {                        // pezzo che finisce al punto i (i ≥ 1)
  const p = it.p, a = (i - 1) * 3, b = i * 3;
  const mx2 = (p[a] + p[b]) / 2, my2 = (p[a + 1] + p[b + 1]) / 2;
  let sx, sy;
  if (i === 1) { sx = p[0]; sy = p[1]; } else { const z = (i - 2) * 3; sx = (p[z] + p[a]) / 2; sy = (p[z + 1] + p[a + 1]) / 2; }
  ctx.lineWidth = it.w * pf((p[a + 2] + p[b + 2]) / 2);
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(p[a], p[a + 1], mx2, my2); ctx.stroke();
}
function penTail(ctx, it) {                          // ultimo tratto fino al punto finale
  const p = it.p, n = p.length / 3;
  if (n < 2) return;
  const a = (n - 2) * 3, b = (n - 1) * 3;
  ctx.lineWidth = it.w * pf(p[b + 2]);
  ctx.beginPath(); ctx.moveTo((p[a] + p[b]) / 2, (p[a + 1] + p[b + 1]) / 2); ctx.lineTo(p[b], p[b + 1]); ctx.stroke();
}
function penStyle(ctx, it) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = it.t === 'er' ? 'destination-out' : 'source-over';
  ctx.strokeStyle = ctx.fillStyle = it.t === 'er' ? '#000' : it.c;
}
function penDot(ctx, it) { ctx.beginPath(); ctx.arc(it.p[0], it.p[1], it.w * pf(it.p[2]) / 2, 0, 6.2832); ctx.fill(); }
function smoothPath(ctx, p) {
  const n = p.length / 3;
  ctx.beginPath(); ctx.moveTo(p[0], p[1]);
  if (n === 1) { ctx.lineTo(p[0] + .01, p[1]); return; }
  for (let i = 1; i < n - 1; i++) { const a = i * 3, b = a + 3; ctx.quadraticCurveTo(p[a], p[a + 1], (p[a] + p[b]) / 2, (p[a + 1] + p[b + 1]) / 2); }
  ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]);
}
function drawShape(ctx, it) {
  const [x0, y0, x1, y1] = it.p;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = it.w; ctx.strokeStyle = it.c;
  ctx.beginPath();
  if (it.t === 'line' || it.t === 'arrow') {
    ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    if (it.t === 'arrow') {
      const ang = Math.atan2(y1 - y0, x1 - x0), L = Math.max(18, it.w * 4);
      ctx.moveTo(x1, y1); ctx.lineTo(x1 - L * Math.cos(ang - .45), y1 - L * Math.sin(ang - .45));
      ctx.moveTo(x1, y1); ctx.lineTo(x1 - L * Math.cos(ang + .45), y1 - L * Math.sin(ang + .45));
    }
  } else if (it.t === 'rect') ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  else ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, 6.2832);
  ctx.stroke();
}
function drawItem(ctx, it) {
  ctx.save();
  if (it.t === 'pen' || it.t === 'er') {
    penStyle(ctx, it); penDot(ctx, it);
    const n = it.p.length / 3;
    for (let i = 1; i < n; i++) penSeg(ctx, it, i);
    if (it.done) penTail(ctx, it);
  } else if (it.t === 'hl') {
    ctx.globalAlpha = .38; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = it.w; ctx.strokeStyle = it.c;
    smoothPath(ctx, it.p); ctx.stroke();
  } else drawShape(ctx, it);
  ctx.restore();
}

// Distanza punto-segmento, per la gomma che toglie interi tratti.
function nearItem(it, x, y, r) {
  const p = it.p;
  if (it.t === 'rect' || it.t === 'ell' || it.t === 'line' || it.t === 'arrow') {
    const [x0, y0, x1, y1] = p;
    if (it.t === 'line' || it.t === 'arrow') return segDist(x, y, x0, y0, x1, y1) <= r + it.w;
    if (it.t === 'rect') return Math.min(segDist(x, y, x0, y0, x1, y0), segDist(x, y, x1, y0, x1, y1), segDist(x, y, x1, y1, x0, y1), segDist(x, y, x0, y1, x0, y0)) <= r + it.w;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2 || 1, ry = Math.abs(y1 - y0) / 2 || 1;
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return Math.abs(d - 1) * Math.min(rx, ry) <= r + it.w;
  }
  const n = p.length / 3, rr = r + it.w / 2;
  if (n === 1) return Math.hypot(x - p[0], y - p[1]) <= rr;
  for (let i = 1; i < n; i++) if (segDist(x, y, p[(i - 1) * 3], p[(i - 1) * 3 + 1], p[i * 3], p[i * 3 + 1]) <= rr) return true;
  return false;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/* ---------- Annulla / ripeti ---------- */
function pushOp(op) { undoStack.push(op); if (undoStack.length > 300) undoStack.shift(); redoStack.length = 0; }
function applyOp(op, undo) {
  if (op.k === 'multi') { (undo ? [...op.ops].reverse() : op.ops).forEach(o => applyOp(o, undo)); return; }
  const pg = doc.pages[op.pg];
  if (!pg && op.k !== 'addpage' && op.k !== 'delpage') return;
  if (op.k === 'add') { if (undo) { const i = pg.items.lastIndexOf(op.item); if (i >= 0) pg.items.splice(i, 1); } else pg.items.push(op.item); }
  else if (op.k === 'rem') { if (undo) [...op.list].sort((a, b) => a[0] - b[0]).forEach(([i, it]) => pg.items.splice(Math.min(i, pg.items.length), 0, it)); else op.list.forEach(([, it]) => { const i = pg.items.indexOf(it); if (i >= 0) pg.items.splice(i, 1); }); }
  else if (op.k === 'clr') pg.items = undo ? op.items.slice() : [];
  else if (op.k === 'bg') pg.bg = undo ? op.from : op.to;
  else if (op.k === 'img') { const v = undo ? op.from : op.to; if (v) pg.img = v; else delete pg.img; }
  else if (op.k === 'addpage') { if (undo) doc.pages.splice(op.pg, 1); else doc.pages.splice(op.pg, 0, op.page); }
  else if (op.k === 'delpage') { if (undo) doc.pages.splice(op.pg, 0, op.page); else doc.pages.splice(op.pg, 1); if (!doc.pages.length) doc.pages.push(newPage()); }
  doc.page = Math.max(0, Math.min(op.k === 'delpage' && !undo ? op.pg - 1 : op.pg, doc.pages.length - 1));
}

/* ---------- Interfaccia ---------- */
function barHTML(full) {
  const tool = prefs.tool;
  return `<div class="wb-bar" role="toolbar" aria-label="Strumenti di disegno">
    <div class="wb-group">${TOOLS.map(([k, t]) => `<button class="wb-btn ${tool === k ? 'on' : ''}" data-wb="tool" data-v="${k}" aria-pressed="${tool === k}" title="${t}">${ic(k)}<span>${t}</span></button>`).join('')}</div>
    <div class="wb-group wb-colors">${COLORS.map((c, i) => `<button class="wb-color ${prefs.color === i ? 'on' : ''}" data-wb="color" data-v="${i}" style="--c:${c}" aria-label="Colore ${i + 1}" aria-pressed="${prefs.color === i}"></button>`).join('')}</div>
    <div class="wb-group">${SIZES.map((s, i) => `<button class="wb-size ${prefs.size === i ? 'on' : ''}" data-wb="size" data-v="${i}" aria-label="Spessore ${i + 1}" aria-pressed="${prefs.size === i}"><i style="width:${6 + i * 5}px;height:${6 + i * 5}px"></i></button>`).join('')}</div>
    <div class="wb-group">
      <button class="wb-btn" data-wb="undo" title="Annulla" ${undoStack.length ? '' : 'disabled'}>${ic('undo')}<span>Annulla</span></button>
      <button class="wb-btn" data-wb="redo" title="Ripeti" ${redoStack.length ? '' : 'disabled'}>${ic('redo')}<span>Ripeti</span></button>
      <button class="wb-btn" data-wb="bg" title="Cambia sfondo">${ic('bg')}<span>${BGS[pageNow().bg].label}</span></button>
      <button class="wb-btn" data-wb="clear" title="Cancella la pagina">${ic('trash')}<span>Pulisci</span></button>
      <button class="wb-btn ${prefs.palm ? 'on' : ''}" data-wb="palm" title="Il palmo appoggiato cancella; le dita non scrivono mentre usi la penna" aria-pressed="${prefs.palm}">${ic('palm')}<span>Palmo</span></button>
    </div>
    <div class="wb-group wb-pages">
      <button class="wb-btn" data-wb="prev" ${doc.page > 0 ? '' : 'disabled'} aria-label="Pagina precedente">${ic('prev')}</button>
      <b class="wb-pn">${doc.page + 1}/${doc.pages.length}</b>
      <button class="wb-btn" data-wb="next" ${doc.page < doc.pages.length - 1 ? '' : 'disabled'} aria-label="Pagina successiva">${ic('next')}</button>
      <button class="wb-btn" data-wb="add" title="Nuova pagina">${ic('plus')}<span>Pagina</span></button>
      ${doc.pages.length > 1 ? `<button class="wb-btn" data-wb="delpage" title="Elimina questa pagina">${ic('delpage')}<span>Elimina</span></button>` : ''}
      <button class="wb-btn" data-wb="import" title="Apri una foto o un PDF per scriverci sopra">${ic('imp')}<span>Importa</span></button>
      <button class="wb-btn" data-wb="notes" title="Appunti in PDF con QR code">${ic('qr')}<span>Appunti</span></button>
      ${window.Lavagna5A ? '' : `<button class="wb-btn" data-wb="png" title="Scarica la pagina come immagine">${ic('save')}<span>Salva</span></button>`}
      <button class="wb-btn" data-wb="full" title="${full ? 'Esci dallo schermo intero' : 'Schermo intero'}">${ic(full ? 'shrink' : 'full')}<span>${full ? 'Riduci' : 'Intero'}</span></button>
    </div></div>`;
}

function mount(root) {
  let stopped = false;
  const offs = [];
  const on = (t, type, fn, o) => { t.addEventListener(type, fn, o); offs.push(() => t.removeEventListener(type, fn, o)); };
  root.innerHTML = `<div class="wb"><div class="wb-stage" data-bg="white"><img class="wb-pic" alt="" hidden draggable="false"><canvas class="wb-ink"></canvas><canvas class="wb-live"></canvas><div class="wb-wait">Caricamento…</div></div><div class="wb-barbox"></div><input type="file" class="wb-file" accept="image/*,application/pdf,.pdf" hidden><div class="wb-modal" hidden></div></div>`;
  const wb = root.querySelector('.wb'), stage = root.querySelector('.wb-stage'), barbox = root.querySelector('.wb-barbox');
  let ink = stage.querySelector('.wb-ink'), live = stage.querySelector('.wb-live');
  const pic = stage.querySelector('.wb-pic'), fileIn = root.querySelector('.wb-file'), modal = root.querySelector('.wb-modal');
  let busy = false;
  let ictx = null, lctx = null, W = 1, H = 1, k = 1, dpr = 1, rect = null, liveRaf = 0, redrawRaf = 0;
  const full = () => document.body.classList.contains('wb-full');

  function ctxs() {
    ictx = ink.getContext('2d');
    lctx = live.getContext('2d');
  }
  function size() {
    const r = stage.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    W = r.width; H = r.height; rect = r;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (W * H * dpr * dpr > 8.3e6) dpr = Math.sqrt(8.3e6 / (W * H));   // lavagne 4K: tela non enorme
    for (const c of [ink, live]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    k = W / LW;                                       // px CSS per unità logica
    stage.style.setProperty('--u', k.toFixed(4) + 'px');
    redrawAll();
  }
  const setT = ctx => ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
  // Foto/PDF della pagina: un <img> sotto l'inchiostro, nelle stesse coordinate logiche dei tratti.
  let picKey = '';
  function placePic() {
    const im = doc && pageNow().img;
    if (!im) { pic.hidden = true; picKey = ''; pic.removeAttribute('src'); return; }
    Object.assign(pic.style, {left: im.x * k + 'px', top: im.y * k + 'px', width: im.w * k + 'px', height: im.h * k + 'px'});
    if (picKey !== im.key) {
      picKey = im.key;
      imageUrl(im.key).then(u => { if (picKey === im.key && u) { pic.src = u; pic.hidden = false; } });
    } else pic.hidden = !pic.src;
  }
  function redrawAll() {
    if (!doc || !ictx) return;
    placePic();
    ictx.setTransform(1, 0, 0, 1, 0, 0); ictx.clearRect(0, 0, ink.width, ink.height); setT(ictx);
    for (const it of pageNow().items) drawItem(ictx, it);
    redrawLive();
  }
  function redrawLive() {
    liveRaf = 0;
    if (!lctx) return;
    lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, live.width, live.height); setT(lctx);
    for (const a of active.values()) if (a.preview) drawItem(lctx, a.item);
  }
  const queueLive = () => { if (!liveRaf) liveRaf = requestAnimationFrame(redrawLive); };
  const queueRedraw = () => { if (!redrawRaf) redrawRaf = requestAnimationFrame(() => { redrawRaf = 0; redrawAll(); }); };
  function paintBar() { if (doc) barbox.innerHTML = barHTML(full()); stage.dataset.bg = doc ? pageNow().bg : 'white'; }

  // Se la GPU perde la tela (succede su alcune lavagne): nuove tele e si ridisegna dai vettori.
  function rebuild() {
    const ni = document.createElement('canvas'), nl = document.createElement('canvas');
    ni.className = 'wb-ink'; nl.className = 'wb-live';
    ink.replaceWith(ni); live.replaceWith(nl); ink = ni; live = nl;
    bindCanvas(); ctxs(); size();
  }
  function bindCanvas() {
    ink.addEventListener('contextlost', () => {}, {once: true});
    ink.addEventListener('contextrestored', () => queueRedraw());
  }

  const toU = e => [Math.round((e.clientX - rect.left) / k * 10) / 10, Math.round((e.clientY - rect.top) / k * 10) / 10];
  let lastPen = -1e9;

  function finish(a) {
    active.delete(a.id);
    const it = a.item, pg = doc.pages[a.pg];
    if (!it) { if (a.removed && a.removed.length) pushOp({k: 'rem', pg: a.pg, list: a.removed}); paintBar(); return; }
    if (it.t === 'pen' || it.t === 'er') {
      it.done = true;
      if (a.pg === doc.page) { ictx.save(); setT(ictx); penStyle(ictx, it); penTail(ictx, it); ictx.restore(); }
      pushOp({k: 'add', pg: a.pg, item: it});
    } else {
      const small = SHAPE.has(it.t) && Math.hypot(it.p[2] - it.p[0], it.p[3] - it.p[1]) < 4;
      if (!small && pg) {
        pg.items.push(it);
        if (a.pg === doc.page) { ictx.save(); setT(ictx); drawItem(ictx, it); ictx.restore(); }
        pushOp({k: 'add', pg: a.pg, item: it});
      }
      queueLive();
    }
    scheduleSave(); paintBar();
  }

  function down(e) {
    if (!doc || !rect) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const now = performance.now();
    if (e.pointerType === 'pen') lastPen = now;
    const palm = prefs.palm && e.pointerType === 'touch' && Math.max(e.width || 0, e.height || 0) > PALM_PX;
    // Mano appoggiata mentre si scrive con la penna: il dito non disegna.
    if (prefs.palm && e.pointerType === 'touch' && !palm && ([...active.values()].some(a => a.type === 'pen') || now - lastPen < 900)) return;
    try { (e.target.setPointerCapture ? e.target : stage).setPointerCapture(e.pointerId); } catch {}
    rect = stage.getBoundingClientRect();
    // Tasto gomma della penna (button 5) o retro della penna = gomma.
    let tool = palm || e.button === 5 || (e.buttons & 32) ? 'er' : prefs.tool;
    const [x, y] = toU(e);
    const pr = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : .5;
    const a = {id: e.pointerId, type: e.pointerType, tool, pg: doc.page, last: now, item: null, preview: false};
    if (tool === 'pen' || tool === 'er') {
      const w = tool === 'er' ? (palm ? Math.max(e.width, e.height) / k : SIZES[prefs.size] * 4 + 14) : SIZES[prefs.size];
      a.item = {t: tool, c: inkColor(), w: Math.round(w * 10) / 10, p: [x, y, tool === 'er' ? .5 : pr]};
      pageNow().items.push(a.item);
      ictx.save(); setT(ictx); penStyle(ictx, a.item); penDot(ictx, a.item); ictx.restore();
    } else if (tool === 'hl') {
      a.item = {t: 'hl', c: inkColor(), w: SIZES[prefs.size] * 3 + 14, p: [x, y, .5]}; a.preview = true; queueLive();
    } else if (SHAPE.has(tool)) {
      a.item = {t: tool, c: inkColor(), w: SIZES[prefs.size], p: [x, y, x, y]}; a.preview = true;
    } else if (tool === 'ers') {
      a.removed = []; eraseAt(a, x, y);
    }
    active.set(e.pointerId, a);
  }
  function eraseAt(a, x, y) {
    const items = pageNow().items, r = 10 + SIZES[prefs.size] * 2;
    let hit = false;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.t === 'er' || [...active.values()].some(b => b.item === it)) continue;
      if (nearItem(it, x, y, r)) { a.removed.push([i, it]); items.splice(i, 1); hit = true; }
    }
    if (hit) queueRedraw();
  }
  function move(e) {
    const a = active.get(e.pointerId);
    if (!a) return;
    e.preventDefault();
    a.last = performance.now();
    if (a.pg !== doc.page) return;
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    const list = evs.length ? evs : [e];
    const it = a.item;
    if (it && (it.t === 'pen' || it.t === 'er')) {
      ictx.save(); setT(ictx); penStyle(ictx, it);
      for (const ev of list) {
        const [x, y] = toU(ev), p = it.p, n = p.length;
        if (Math.hypot(x - p[n - 3], y - p[n - 2]) < .9) continue;            // punti troppo vicini: rumore
        p.push(x, y, it.t === 'pen' && ev.pointerType === 'pen' && ev.pressure > 0 ? Math.round(ev.pressure * 100) / 100 : .5);
        penSeg(ictx, it, p.length / 3 - 1);
      }
      ictx.restore();
    } else if (it && it.t === 'hl') {
      for (const ev of list) { const [x, y] = toU(ev), p = it.p, n = p.length; if (Math.hypot(x - p[n - 3], y - p[n - 2]) >= 1.5) p.push(x, y, .5); }
      queueLive();
    } else if (it) {
      const [x, y] = toU(e); it.p[2] = x; it.p[3] = y;
      // Tenendo premuto due dita… no: le forme si raddrizzano da sole vicino a 0°/45°/90°.
      if (it.t === 'line' || it.t === 'arrow') snap(it);
      queueLive();
    } else if (a.removed) {
      for (const ev of list) { const [x, y] = toU(ev); eraseAt(a, x, y); }
    }
  }
  function snap(it) {
    const [x0, y0, x1, y1] = it.p, ang = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0);
    const s = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.abs(ang - s) < .06) { it.p[2] = x0 + L * Math.cos(s); it.p[3] = y0 + L * Math.sin(s); }
  }
  function up(e) { const a = active.get(e.pointerId); if (a) finish(a); }

  // Ogni gestore è protetto: se qualcosa va storto la lavagna si ripristina invece di bloccarsi.
  const safe = fn => e => {
    if (stopped) return;
    try { const r = fn(e); if (r && r.catch) r.catch(err => { console.error('Disegna', err); window.lavagnaReport?.('disegna', err.message, err.stack); }); }
    catch (err) { console.error('Disegna', err); window.lavagnaReport?.('disegna', err.message, err.stack); recover(); }
  };
  function recover() {
    for (const a of [...active.values()]) { try { finish(a); } catch { active.delete(a.id); } }
    active.clear();
    try { ctxs(); size(); } catch { try { rebuild(); } catch {} }
  }

  function action(btn) {
    const w = btn.dataset.wb, v = btn.dataset.v;
    if (w === 'tool') { prefs.tool = v; savePrefs(); }
    else if (w === 'color') { prefs.color = +v; if (prefs.tool === 'er' || prefs.tool === 'ers') prefs.tool = 'pen'; savePrefs(); }
    else if (w === 'size') { prefs.size = +v; savePrefs(); }
    else if (w === 'palm') { prefs.palm = !prefs.palm; savePrefs(); }
    else if (w === 'undo' || w === 'redo') {
      if (active.size) return;
      const op = (w === 'undo' ? undoStack : redoStack).pop();
      if (!op) return;
      applyOp(op, w === 'undo'); (w === 'undo' ? redoStack : undoStack).push(op);
      redrawAll(); scheduleSave();
    } else if (w === 'bg') {
      const keys = Object.keys(BGS), from = pageNow().bg, to = keys[(keys.indexOf(from) + 1) % keys.length];
      const op = {k: 'bg', pg: doc.page, from, to}; applyOp(op, false); pushOp(op); scheduleSave();
    } else if (w === 'clear') {
      if (!pageNow().items.length || active.size) return;
      const op = {k: 'clr', pg: doc.page, items: pageNow().items.slice()}; applyOp(op, false); pushOp(op); redrawAll(); scheduleSave();
    } else if (w === 'prev' || w === 'next') {
      if (active.size) return;
      doc.page = Math.max(0, Math.min(doc.pages.length - 1, doc.page + (w === 'next' ? 1 : -1))); redrawAll(); scheduleSave();
    } else if (w === 'add') {
      if (active.size) return;
      const op = {k: 'addpage', pg: doc.page + 1, page: newPage(pageNow().bg)}; applyOp(op, false); pushOp(op); redrawAll(); scheduleSave();
    } else if (w === 'delpage') {
      if (active.size || doc.pages.length < 2) return;
      const op = {k: 'delpage', pg: doc.page, page: pageNow()}; applyOp(op, false); pushOp(op); redrawAll(); scheduleSave();
    } else if (w === 'png') exportPng();
    else if (w === 'import') { if (!active.size && !busy) fileIn.click(); return; }
    else if (w === 'notes') { if (!busy) makeNotes(); return; }
    else if (w === 'full') { document.body.classList.toggle('wb-full'); requestAnimationFrame(size); }
    paintBar();
  }
  function showModal(html) { modal.innerHTML = `<div class="wb-mcard">${html}</div>`; modal.hidden = false; }
  function hideModal() { modal.hidden = true; modal.innerHTML = ''; }
  on(modal, 'click', e => { if (e.target === modal || e.target.closest('[data-wb-close]')) hideModal(); });

  // Visibile ora (in unità logiche): la foto/il PDF ci entra tutto, con un piccolo margine.
  function fitBox(w, h) {
    const VW = LW, VH = H / k, m = 24;
    const sc = Math.min((VW - 2 * m) / w, (VH - 2 * m) / h);
    const bw = w * sc, bh = h * sc;
    return {x: Math.round((VW - bw) / 2), y: Math.round((VH - bh) / 2), w: Math.round(bw), h: Math.round(bh)};
  }
  async function shrinkToBlob(src, max = 2200) {
    const im = await loadImg(src);
    const sc = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * sc); c.height = Math.round(im.naturalHeight * sc);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    const b = await canvasBlob(c); c.width = c.height = 1;
    return {blob: b, w: im.naturalWidth, h: im.naturalHeight};
  }
  // Ogni foto/pagina va sulla pagina corrente se è vuota, altrimenti in una pagina nuova subito dopo.
  function placeImage(key, w, h, ops) {
    const img = {key, ...fitBox(w, h)};
    const cur = pageNow();
    if (!cur.items.length && !cur.img) { const op = {k: 'img', pg: doc.page, from: null, to: img}; applyOp(op, false); ops.push(op); }
    else { const op = {k: 'addpage', pg: doc.page + 1, page: {bg: 'white', items: [], img}}; applyOp(op, false); ops.push(op); }
  }
  on(fileIn, 'change', safe(async () => {
    const f = fileIn.files && fileIn.files[0]; fileIn.value = '';
    if (!f) return;
    busy = true;
    const ops = [];
    try {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        showModal('<h2>Apro il PDF…</h2><p class="muted" id="wb-prog">Preparazione</p>');
        await window.lavagnaLoadScript(PDFJS + 'pdf.min.js');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
        const pdf = await window.pdfjsLib.getDocument({data: new Uint8Array(await f.arrayBuffer())}).promise;
        const n = Math.min(pdf.numPages, 40);
        for (let i = 1; i <= n; i++) {
          const prog = modal.querySelector('#wb-prog'); if (prog) prog.textContent = `Pagina ${i} di ${n}${pdf.numPages > 40 ? ' (massimo 40)' : ''}`;
          const pgp = await pdf.getPage(i), vp0 = pgp.getViewport({scale: 1});
          const sc = Math.min(3, 2000 / Math.max(vp0.width, vp0.height)), vp = pgp.getViewport({scale: sc});
          const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
          const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
          await pgp.render({canvasContext: x, viewport: vp}).promise;
          const b = await canvasBlob(c); c.width = c.height = 1; pgp.cleanup();
          placeImage(await putImage(b), vp0.width, vp0.height, ops);
          redrawAll(); paintBar();
        }
        pdf.destroy();
      } else if (/^image\//.test(f.type)) {
        showModal('<h2>Apro la foto…</h2>');
        const url = URL.createObjectURL(f);
        try { const r = await shrinkToBlob(url); placeImage(await putImage(r.blob), r.w, r.h, ops); } finally { URL.revokeObjectURL(url); }
      } else throw Error('Scegli una foto o un PDF.');
      hideModal();
    } catch (e) {
      showModal(`<h2>Non riesco ad aprire il file</h2><p class="muted">${String(e.message || e).replace(/[<&]/g, '')}</p><button class="btn" data-wb-close>Chiudi</button>`);
    } finally {
      if (ops.length) { pushOp({k: 'multi', ops}); scheduleSave(); }
      busy = false; redrawAll(); paintBar();
    }
  }));

  // Una pagina come immagine: sfondo + foto/PDF + inchiostro (la gomma non buca lo sfondo).
  async function renderPage(page, outW, logicalH) {
    const s = outW / LW, outH = Math.round(logicalH * s);
    const c = document.createElement('canvas'); c.width = outW; c.height = outH;
    const x = c.getContext('2d'), bg = BGS[page.bg] || BGS.white;
    x.fillStyle = bg.fill; x.fillRect(0, 0, outW, outH);
    if (page.bg === 'grid' || page.bg === 'lines') {
      const step = 48 * s; x.strokeStyle = 'rgba(37,99,235,.18)'; x.lineWidth = 1; x.beginPath();
      for (let y = step; y < outH; y += step) { x.moveTo(0, y); x.lineTo(outW, y); }
      if (page.bg === 'grid') for (let xx = step; xx < outW; xx += step) { x.moveTo(xx, 0); x.lineTo(xx, outH); }
      x.stroke();
    }
    if (page.img) { try { const im = await loadImg(await imageUrl(page.img.key)); x.drawImage(im, page.img.x * s, page.img.y * s, page.img.w * s, page.img.h * s); } catch {} }
    const ic2 = document.createElement('canvas'); ic2.width = outW; ic2.height = outH;
    const y = ic2.getContext('2d'); y.setTransform(s, 0, 0, s, 0, 0);
    for (const it of page.items) drawItem(y, it);
    x.drawImage(ic2, 0, 0); ic2.width = ic2.height = 1;
    return c;
  }
  async function makeNotes() {
    const pages = doc.pages.filter(p => p.items.length || p.img);
    if (!pages.length) { showModal('<h2>Non c\'è niente da salvare</h2><p class="muted">Scrivi qualcosa o importa un PDF, poi riprova.</p><button class="btn" data-wb-close>Chiudi</button>'); return; }
    busy = true;
    showModal(`<h2>Preparo gli appunti…</h2><p class="muted" id="wb-prog">${pages.length} ${pages.length === 1 ? 'pagina' : 'pagine'}</p>`);
    try {
      await window.lavagnaLoadScript(JSPDF);
      const outW = 1600, lh = H / k, outH = Math.round(lh * outW / LW);
      const pdf = new window.jspdf.jsPDF({orientation: outW >= outH ? 'landscape' : 'portrait', unit: 'px', format: [outW, outH], compress: true, hotfixes: ['px_scaling']});
      for (let i = 0; i < pages.length; i++) {
        const prog = modal.querySelector('#wb-prog'); if (prog) prog.textContent = `Pagina ${i + 1} di ${pages.length}`;
        const c = await renderPage(pages[i], outW, lh);
        if (i) pdf.addPage([outW, outH], outW >= outH ? 'landscape' : 'portrait');
        pdf.addImage(c.toDataURL('image/jpeg', .82), 'JPEG', 0, 0, outW, outH, undefined, 'FAST');
        c.width = c.height = 1;
      }
      const today = new Date().toLocaleDateString('it-IT', {day: 'numeric', month: 'long', year: 'numeric'});
      pdf.setProperties({title: `Appunti 5A · ${today}`});
      if (!window.lavagnaUploadNotes) { pdf.save(`appunti-${Date.now()}.pdf`); hideModal(); return; }
      const prog = modal.querySelector('#wb-prog'); if (prog) prog.textContent = 'Carico il PDF…';
      const b64 = pdf.output('datauristring').split(',')[1];
      const url = await window.lavagnaUploadNotes(b64);
      let qr = '';
      try { qr = await window.lavagnaQR(url); } catch {}
      showModal(`<div class="wb-qrbox">${qr ? `<div class="wb-qr">${qr}</div>` : ''}<div><div class="eyebrow">Appunti del ${today}</div><h2>Inquadra il QR col telefono</h2>
        <p class="muted">${pages.length} ${pages.length === 1 ? 'pagina' : 'pagine'} in PDF. Il link resta valido per 4 mesi.</p><button class="btn" data-wb-close>Chiudi</button></div></div>`);
    } catch (e) {
      window.lavagnaReport?.('appunti', e.message, e.stack);
      showModal(`<h2>Appunti non creati</h2><p class="muted">${String(e.message || e).replace(/[<&]/g, '')}</p><button class="btn" data-wb-close>Chiudi</button>`);
    } finally { busy = false; }
  }
  async function exportPng() {
    const c = await renderPage(pageNow(), Math.min(2400, Math.round(W * dpr)), H / k);
    c.toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `lavagna-pagina-${doc.page + 1}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
  }


  // Sorvegliante: chiude i tratti "orfani" (evento di fine perso) e controlla che la tela sia viva.
  const watch = setInterval(safe(() => {
    const now = performance.now();
    for (const a of [...active.values()]) if (now - a.last > 2500) finish(a);
    if (!active.size && ictx && typeof ictx.isContextLost === 'function' && ictx.isContextLost()) { window.lavagnaReport?.('disegna', 'Tela persa dalla GPU: ricostruita', ''); rebuild(); }
  }), 700);

  on(stage, 'pointerdown', safe(down));
  on(window, 'pointermove', safe(move), {passive: false});
  on(window, 'pointerup', safe(up));
  on(window, 'pointercancel', safe(up));
  on(stage, 'lostpointercapture', safe(e => { const a = active.get(e.pointerId); if (a && performance.now() - a.last > 120) finish(a); }));
  on(stage, 'contextmenu', e => e.preventDefault());
  on(stage, 'touchstart', e => e.preventDefault(), {passive: false});    // vecchie WebView: niente scroll/zoom col dito
  on(barbox, 'click', safe(e => { const b = e.target.closest('[data-wb]'); if (b && !b.disabled) action(b); }));
  on(window, 'blur', safe(() => { for (const a of [...active.values()]) finish(a); }));
  on(document, 'visibilitychange', safe(() => {
    if (document.visibilityState === 'hidden') { for (const a of [...active.values()]) finish(a); scheduleSave(true); }
    else { ctxs(); size(); }                         // al ritorno: ridisegna (la tela potrebbe essere stata scartata)
  }));
  on(document, 'keydown', safe(e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'z' || key === 'y') { e.preventDefault(); const b = barbox.querySelector(`[data-wb="${key === 'y' || e.shiftKey ? 'redo' : 'undo'}"]`); if (b && !b.disabled) action(b); }
  }));
  let ro = null;
  if (window.ResizeObserver) { ro = new ResizeObserver(() => requestAnimationFrame(safe(size))); ro.observe(stage); }
  else on(window, 'resize', safe(size));
  bindCanvas();

  const ready = doc ? Promise.resolve() : (loading = loading || loadDoc().then(d => { doc = d; }));
  ready.then(() => {
    if (stopped) return;
    stage.querySelector('.wb-wait')?.remove();
    ctxs(); paintBar(); size();
  });

  return () => {
    stopped = true;
    for (const a of [...active.values()]) { try { finish(a); } catch {} }
    active.clear();
    clearInterval(watch); if (ro) ro.disconnect();
    cancelAnimationFrame(liveRaf); cancelAnimationFrame(redrawRaf);
    offs.forEach(f => f());
    document.body.classList.remove('wb-full');
    if (doc) scheduleSave(true);
    // Libera subito la memoria delle tele (importante sulle lavagne con poca RAM).
    for (const c of [ink, live]) { c.width = c.height = 1; }
  };
}

window.Disegna = {mount};
})();
