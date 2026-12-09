/* 5AHub Lavagna — «Disegna»: lavagna per scrivere e disegnare.
   Pensata per la fluidità sulle lavagne interattive:
   - tela a bassa latenza (desynchronized) e tratti disegnati subito, a pezzi, mentre il dito si muove;
   - eventi "coalesced" (tutti i punti rilevati dallo schermo, non solo uno per fotogramma);
   - più dita/penne insieme, ognuna con il suo tratto;
   - palmo o pugno appoggiato = gomma automatica; penna con pressione e tasto gomma;
   - le pagine si salvano da sole nel dispositivo (IndexedDB).
   Uso: Disegna.mount(elemento) → funzione per smontare. */
(() => {
'use strict';
const PAGE_W = 1920, PAGE_H = 1080;            // coordinate logiche della pagina (16:9)
const COLORS = ['#111827', '#ffffff', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
const SIZES = [3, 6, 12, 22];
const BGS = {
  white: {label: 'Bianca', fill: '#ffffff', ink: '#111827'},
  grid: {label: 'Quadretti', fill: '#ffffff', ink: '#111827'},
  lines: {label: 'Righe', fill: '#ffffff', ink: '#111827'},
  green: {label: 'Verde', fill: '#1d3a2a', ink: '#ffffff'},
  black: {label: 'Nera', fill: '#0e1116', ink: '#ffffff'}
};
const SHAPES = {line: 'Linea', arrow: 'Freccia', rect: 'Rettangolo', ellipse: 'Cerchio'};
const PALM = 60;                                 // tocco più largo di così (px) = palmo → gomma

const I = {
  pen: '<path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/><path d="M14 6l3 3"/>',
  hl: '<path d="m9 11-5 5v4h4l5-5"/><path d="m13 15 7-7a2.1 2.1 0 0 0-3-3l-7 7"/><path d="M3 22h8"/>',
  eraser: '<path d="M7 21h13"/><path d="m5 15 9-9a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L13 19H8.5L5 15.5a.7.7 0 0 1 0-.5Z"/><path d="m9 11 6 6"/>',
  line: '<path d="M5 19 19 5"/>', arrow: '<path d="M5 19 19 5M10 5h9v9"/>', rect: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>', ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>', redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  bg: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  prev: '<path d="m15 18-6-6 6-6"/>', next: '<path d="m9 18 6-6-6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  save: '<path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M5 21h14"/>'
};
const ic = n => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;

/* ---------- Salvataggio nel dispositivo (IndexedDB) ---------- */
const DB_NAME = 'lavagna5a-disegna', STORE = 'doc';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function loadDoc() {
  try {
    const db = await idb();
    return await new Promise(res => { const q = db.transaction(STORE).objectStore(STORE).get('doc'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
  } catch { return null; }
}
async function saveDoc(doc) {
  try { const db = await idb(); db.transaction(STORE, 'readwrite').objectStore(STORE).put(doc, 'doc'); } catch {}
}

/* ---------- Stato ---------- */
const st = {
  doc: {pages: [{bg: 'white', strokes: []}], page: 0},
  tool: 'pen', shape: 'line', color: COLORS[0], size: 1, pop: '',
  undo: [], redo: [],                     // operazioni della pagina corrente (non salvate)
  active: new Map(),                      // pointerId → tratto in corso
  scale: 1, dpr: 1, root: null, saveT: 0, focus: false
};
const page = () => st.doc.pages[st.doc.page];
function scheduleSave() { clearTimeout(st.saveT); st.saveT = setTimeout(() => saveDoc(st.doc), 600); }

/* ---------- Disegno ---------- */
let base, live, bctx, lctx, stage, bgEl;
function setupCanvas(c, opts) {
  let ctx = null;
  try { ctx = c.getContext('2d', opts); } catch {}
  return ctx || c.getContext('2d');
}
function fit() {
  if (!st.root) return;
  const box = st.root.querySelector('.wb-area').getBoundingClientRect();
  const w = Math.max(100, Math.min(box.width, box.height * PAGE_W / PAGE_H));
  const h = w * PAGE_H / PAGE_W;
  stage.style.width = w + 'px'; stage.style.height = h + 'px';
  st.scale = w / PAGE_W;
  st.dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const [c, ctx] of [[base, bctx], [live, lctx]]) {
    c.width = Math.round(w * st.dpr); c.height = Math.round(h * st.dpr);
    ctx.setTransform(st.scale * st.dpr, 0, 0, st.scale * st.dpr, 0, 0);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  }
  rebuild();
}
function strokeWidth(s, pr) { return s.w * (s.pen ? .35 + pr * 1.3 : 1); }
// Tratto liscio: curve quadratiche tra i punti medi. "from" = indice da cui disegnare (incrementale).
function drawSmooth(ctx, s, from) {
  const p = s.p, n = p.length / 3;
  if (n === 1 && from === 0) {
    ctx.beginPath(); ctx.arc(p[0], p[1], strokeWidth(s, p[2]) / 2, 0, Math.PI * 2); ctx.fillStyle = s.c; ctx.fill(); return;
  }
  ctx.strokeStyle = s.c;
  for (let i = Math.max(1, from); i < n; i++) {
    const x0 = p[(i - 1) * 3], y0 = p[(i - 1) * 3 + 1], x1 = p[i * 3], y1 = p[i * 3 + 1];
    const sx = i === 1 ? x0 : (p[(i - 2) * 3] + x0) / 2, sy = i === 1 ? y0 : (p[(i - 2) * 3 + 1] + y0) / 2;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    ctx.lineWidth = strokeWidth(s, (p[(i - 1) * 3 + 2] + p[i * 3 + 2]) / 2);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(x0, y0, mx, my); ctx.stroke();
  }
}
function finishSmooth(ctx, s) {          // ultimo pezzo: dal punto medio all'ultimo punto
  const p = s.p, n = p.length / 3; if (n < 2) return;
  const x0 = p[(n - 2) * 3], y0 = p[(n - 2) * 3 + 1], x1 = p[(n - 1) * 3], y1 = p[(n - 1) * 3 + 1];
  ctx.strokeStyle = s.c; ctx.lineWidth = strokeWidth(s, p[(n - 1) * 3 + 2]);
  ctx.beginPath(); ctx.moveTo((x0 + x1) / 2, (y0 + y1) / 2); ctx.lineTo(x1, y1); ctx.stroke();
}
function pathOf(ctx, s) {               // percorso intero (evidenziatore: una sola passata, niente sovrapposizioni scure)
  const p = s.p, n = p.length / 3;
  ctx.beginPath(); ctx.moveTo(p[0], p[1]);
  if (n === 1) { ctx.lineTo(p[0] + .1, p[1]); return; }
  for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(p[i * 3], p[i * 3 + 1], (p[i * 3] + p[i * 3 + 3]) / 2, (p[i * 3 + 1] + p[i * 3 + 4]) / 2);
  ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]);
}
function drawShape(ctx, s) {
  const [x0, y0, x1, y1] = s.p;
  ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.beginPath();
  if (s.t === 'line' || s.t === 'arrow') {
    ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    if (s.t === 'arrow') {
      const a = Math.atan2(y1 - y0, x1 - x0), L = Math.max(18, s.w * 4);
      ctx.moveTo(x1, y1); ctx.lineTo(x1 - L * Math.cos(a - .45), y1 - L * Math.sin(a - .45));
      ctx.moveTo(x1, y1); ctx.lineTo(x1 - L * Math.cos(a + .45), y1 - L * Math.sin(a + .45));
    }
  } else if (s.t === 'rect') ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  else ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
  ctx.stroke();
}
function paintStroke(ctx, s) {
  ctx.save();
  if (s.t === 'erase') { ctx.globalCompositeOperation = 'destination-out'; drawSmooth(ctx, {...s, c: '#000'}, 0); finishSmooth(ctx, {...s, c: '#000'}); }
  else if (s.t === 'hl') { ctx.globalAlpha = .38; ctx.strokeStyle = s.c; ctx.lineWidth = s.w; pathOf(ctx, s); ctx.stroke(); }
  else if (s.t === 'pen') { drawSmooth(ctx, s, 0); finishSmooth(ctx, s); }
  else drawShape(ctx, s);
  ctx.restore();
}
function clearCtx(ctx) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height); ctx.restore(); }
function rebuild() {
  if (!bctx) return;
  clearCtx(bctx);
  for (const s of page().strokes) paintStroke(bctx, s);
  paintBg();
}
// Anteprima su "live": evidenziatori e forme in corso, cerchio della gomma.
let liveQueued = false;
function queueLive() { if (!liveQueued) { liveQueued = true; requestAnimationFrame(paintLive); } }
function paintLive() {
  liveQueued = false;
  clearCtx(lctx);
  for (const s of st.active.values()) {
    if (s.t === 'hl' || SHAPES[s.t]) paintStroke(lctx, s);
    if (s.t === 'erase' && s.p.length) {
      const n = s.p.length / 3;
      lctx.save(); lctx.lineWidth = 2 / st.scale; lctx.strokeStyle = 'rgba(120,120,120,.9)'; lctx.setLineDash([6 / st.scale, 5 / st.scale]);
      lctx.beginPath(); lctx.arc(s.p[(n - 1) * 3], s.p[(n - 1) * 3 + 1], s.w / 2, 0, Math.PI * 2); lctx.stroke(); lctx.restore();
    }
  }
}

/* ---------- Input (pointer events) ---------- */
function toPage(e) {
  const r = base.getBoundingClientRect();
  return [(e.clientX - r.left) / st.scale, (e.clientY - r.top) / st.scale];
}
function onDown(e) {
  if (e.button > 0 && e.pointerType === 'mouse') return;
  e.preventDefault();
  closePop();
  try { base.setPointerCapture(e.pointerId); } catch {}   // alcuni driver touch non lo permettono: si disegna lo stesso
  const palm = e.pointerType === 'touch' && Math.max(e.width || 0, e.height || 0) >= PALM;
  const penEraser = e.pointerType === 'pen' && (e.buttons & 32);
  let t = palm || penEraser ? 'erase' : st.tool === 'shape' ? st.shape : st.tool;
  const s = {t, c: st.color, w: SIZES[st.size], p: []};
  if (t === 'hl') s.w = SIZES[st.size] * 4 + 8;
  if (t === 'erase') s.w = palm ? Math.max(60, Math.max(e.width, e.height) * 1.3) / st.scale : SIZES[st.size] * 6 + 24;
  if (t === 'pen' && e.pointerType === 'pen') s.pen = true;
  const [x, y] = toPage(e);
  if (SHAPES[t]) s.p = [x, y, x, y];
  else { s.p.push(x, y, e.pressure || .5); }
  s.drawn = 0;
  st.active.set(e.pointerId, s);
  if (t === 'pen' || t === 'erase') incremental(s);
  queueLive();
}
function incremental(s) {                 // penna e gomma vanno subito sulla tela principale
  bctx.save();
  if (s.t === 'erase') { bctx.globalCompositeOperation = 'destination-out'; }
  const n = s.p.length / 3;
  if (n >= 2) drawSmooth(bctx, s.t === 'erase' ? {...s, c: '#000'} : s, Math.max(1, s.drawn));
  s.drawn = n;
  bctx.restore();
}
function onMove(e) {
  const s = st.active.get(e.pointerId); if (!s) return;
  e.preventDefault();
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
  const list = evs && evs.length ? evs : [e];
  if (SHAPES[s.t]) { const [x, y] = toPage(list[list.length - 1]); s.p[2] = x; s.p[3] = y; queueLive(); return; }
  for (const ev of list) {
    const [x, y] = toPage(ev), n = s.p.length;
    const dx = x - s.p[n - 3], dy = y - s.p[n - 2];
    if (dx * dx + dy * dy < .25) continue;    // punti quasi uguali: ignorati
    s.p.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round((ev.pressure || .5) * 100) / 100);
  }
  if (s.t === 'pen' || s.t === 'erase') incremental(s);
  queueLive();
}
function onUp(e) {
  const s = st.active.get(e.pointerId); if (!s) return;
  st.active.delete(e.pointerId);
  if (s.t === 'pen' || s.t === 'erase') {
    bctx.save(); if (s.t === 'erase') bctx.globalCompositeOperation = 'destination-out';
    const n = s.p.length / 3;
    if (n === 1 && s.t === 'pen') drawSmooth(bctx, s, 0); else finishSmooth(bctx, s.t === 'erase' ? {...s, c: '#000'} : s);
    bctx.restore();
  } else if (SHAPES[s.t]) {
    if (Math.hypot(s.p[2] - s.p[0], s.p[3] - s.p[1]) < 4) { queueLive(); return; }
    paintStroke(bctx, s);
  } else paintStroke(bctx, s);
  const keep = {t: s.t, c: s.c, w: s.w, p: s.p}; if (s.pen) keep.pen = 1;
  page().strokes.push(keep);
  st.undo.push({add: keep}); st.redo = [];
  queueLive(); paintTools(); scheduleSave();
}

/* ---------- Azioni ---------- */
function undo() {
  const op = st.undo.pop(); if (!op) return;
  if (op.add) { const i = page().strokes.lastIndexOf(op.add); if (i >= 0) page().strokes.splice(i, 1); }
  if (op.clear) page().strokes = op.clear;
  st.redo.push(op); rebuild(); paintTools(); scheduleSave();
}
function redo() {
  const op = st.redo.pop(); if (!op) return;
  if (op.add) page().strokes.push(op.add);
  if (op.clear) page().strokes = [];
  st.undo.push(op); rebuild(); paintTools(); scheduleSave();
}
function clearPage() {
  if (!page().strokes.length) return;
  st.undo.push({clear: page().strokes}); st.redo = []; page().strokes = [];
  rebuild(); paintTools(); scheduleSave();
}
function goPage(i) {
  st.doc.page = Math.max(0, Math.min(st.doc.pages.length - 1, i));
  st.undo = []; st.redo = []; rebuild(); paintTools(); scheduleSave();
}
function addPage() { st.doc.pages.splice(st.doc.page + 1, 0, {bg: page().bg, strokes: []}); goPage(st.doc.page + 1); }
function deletePage() {
  if (st.doc.pages.length === 1) { clearPage(); return; }
  st.doc.pages.splice(st.doc.page, 1); goPage(Math.min(st.doc.page, st.doc.pages.length - 1));
}
function paintBg() {
  const b = page().bg; bgEl.className = 'wb-bg bg-' + b;
  const ink = BGS[b]?.ink || '#111827';
  // Se il colore scelto sparisce sullo sfondo (nero su nero, bianco su bianco) passa all'altro.
  if ((ink === '#ffffff' && st.color === '#111827') || (ink === '#111827' && st.color === '#ffffff')) { st.color = ink; }
}
function exportPng() {
  const c = document.createElement('canvas'); c.width = PAGE_W; c.height = PAGE_H;
  const x = c.getContext('2d'); x.fillStyle = BGS[page().bg].fill; x.fillRect(0, 0, PAGE_W, PAGE_H);
  const b = page().bg, line = b === 'grid' || b === 'lines';
  if (line) { x.strokeStyle = '#dbe3ee'; x.lineWidth = 1.5; for (let y = 48; y < PAGE_H; y += 48) { x.beginPath(); x.moveTo(0, y); x.lineTo(PAGE_W, y); x.stroke(); } if (b === 'grid') for (let X = 48; X < PAGE_W; X += 48) { x.beginPath(); x.moveTo(X, 0); x.lineTo(X, PAGE_H); x.stroke(); } }
  x.lineCap = 'round'; x.lineJoin = 'round';
  const tmp = document.createElement('canvas'); tmp.width = PAGE_W; tmp.height = PAGE_H;
  const t = tmp.getContext('2d'); t.lineCap = 'round'; t.lineJoin = 'round';
  for (const s of page().strokes) paintStroke(t, s);
  x.drawImage(tmp, 0, 0);
  c.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = `lavagna-pagina-${st.doc.page + 1}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); });
}
function setFocus(on) {
  st.focus = on; document.body.classList.toggle('draw-focus', on);
  paintTools(); requestAnimationFrame(fit);
}

/* ---------- Barra degli strumenti ---------- */
function closePop() { if (st.pop) { st.pop = ''; paintTools(); } }
function toolsHTML() {
  const pg = page(), tool = st.tool;
  const T = (id, label, on, extra = '') => `<button class="wbt ${on ? 'on' : ''}" data-wb="${id}" ${extra} title="${label}" aria-label="${label}">`;
  return `
    <div class="wb-group">
      ${T('pen', 'Penna', tool === 'pen')}${ic('pen')}</button>
      ${T('hl', 'Evidenziatore', tool === 'hl')}${ic('hl')}</button>
      ${T('eraser', 'Gomma (anche il palmo della mano)', tool === 'erase')}${ic('eraser')}</button>
      ${T('shape', 'Forme', tool === 'shape')}${ic(st.shape)}</button>
    </div>
    <div class="wb-group colors">${COLORS.map(c => `<button class="wbc ${st.color === c ? 'on' : ''}" data-wb="color" data-v="${c}" style="--c:${c}" aria-label="Colore ${c}"></button>`).join('')}</div>
    <div class="wb-group sizes">${SIZES.map((s, i) => `<button class="wbs ${st.size === i ? 'on' : ''}" data-wb="size" data-v="${i}" aria-label="Spessore ${i + 1}"><i style="width:${4 + i * 4}px;height:${4 + i * 4}px"></i></button>`).join('')}</div>
    <div class="wb-group">
      ${T('undo', 'Annulla', false, st.undo.length ? '' : 'disabled')}${ic('undo')}</button>
      ${T('redo', 'Ripeti', false, st.redo.length ? '' : 'disabled')}${ic('redo')}</button>
      ${T('bg', 'Sfondo', st.pop === 'bg')}${ic('bg')}</button>
      ${T('clear', 'Cancella pagina', st.pop === 'clear')}${ic('trash')}</button>
    </div>
    <div class="wb-group pages">
      ${T('prev', 'Pagina precedente', false, st.doc.page ? '' : 'disabled')}${ic('prev')}</button>
      <span class="wb-pg">${st.doc.page + 1}/${st.doc.pages.length}</span>
      ${T('next', 'Pagina successiva', false, st.doc.page < st.doc.pages.length - 1 ? '' : 'disabled')}${ic('next')}</button>
      ${T('add', 'Nuova pagina', false)}${ic('plus')}</button>
    </div>
    <div class="wb-group">
      ${window.Lavagna5A ? '' : `${T('save', 'Salva immagine', false)}${ic('save')}</button>`}
      ${T('focus', st.focus ? 'Esci da schermo intero' : 'Schermo intero', st.focus)}${ic(st.focus ? 'shrink' : 'full')}</button>
    </div>
    ${st.pop === 'shape' ? `<div class="wb-pop">${Object.entries(SHAPES).map(([k, v]) => `<button class="wbt wide ${st.shape === k ? 'on' : ''}" data-wb="shape-set" data-v="${k}">${ic(k)}<span>${v}</span></button>`).join('')}</div>` : ''}
    ${st.pop === 'bg' ? `<div class="wb-pop">${Object.entries(BGS).map(([k, v]) => `<button class="wbt wide ${pg.bg === k ? 'on' : ''}" data-wb="bg-set" data-v="${k}"><i class="wb-sw bg-${k}"></i><span>${v.label}</span></button>`).join('')}</div>` : ''}
    ${st.pop === 'clear' ? `<div class="wb-pop"><button class="wbt wide danger" data-wb="clear-ok">${ic('trash')}<span>Cancella questa pagina</span></button>${st.doc.pages.length > 1 ? `<button class="wbt wide" data-wb="del-page">${ic('trash')}<span>Elimina la pagina</span></button>` : ''}</div>` : ''}`;
}
function paintTools() { const el = st.root?.querySelector('.wb-tools'); if (el) el.innerHTML = toolsHTML(); }
function onTool(e) {
  const b = e.target.closest('[data-wb]'); if (!b || b.disabled) return;
  const a = b.dataset.wb, v = b.dataset.v;
  const pop = p => { st.pop = st.pop === p ? '' : p; };
  switch (a) {
    case 'pen': case 'hl': st.tool = a; st.pop = ''; break;
    case 'eraser': st.tool = 'erase'; st.pop = ''; break;
    case 'shape': if (st.tool === 'shape') pop('shape'); else { st.tool = 'shape'; st.pop = ''; } break;
    case 'shape-set': st.shape = v; st.tool = 'shape'; st.pop = ''; break;
    case 'color': st.color = v; if (st.tool === 'erase') st.tool = 'pen'; break;
    case 'size': st.size = +v; break;
    case 'undo': undo(); return;
    case 'redo': redo(); return;
    case 'bg': pop('bg'); break;
    case 'bg-set': page().bg = v; st.color = BGS[v].ink; st.pop = ''; paintBg(); scheduleSave(); break;
    case 'clear': pop('clear'); break;
    case 'clear-ok': st.pop = ''; clearPage(); return;
    case 'del-page': st.pop = ''; deletePage(); return;
    case 'prev': goPage(st.doc.page - 1); return;
    case 'next': goPage(st.doc.page + 1); return;
    case 'add': addPage(); return;
    case 'save': exportPng(); break;
    case 'focus': setFocus(!st.focus); return;
  }
  st.doc.prefs = {tool: st.tool, shape: st.shape, color: st.color, size: st.size}; scheduleSave();
  paintTools();
}
function onKey(e) {
  if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (e.key === 'Escape' && st.focus) setFocus(false);
}

/* ---------- Montaggio ---------- */
async function mount(root) {
  st.root = root;
  root.innerHTML = `<div class="wb">
    <div class="wb-area"><div class="wb-stage"><div class="wb-bg"></div><canvas class="wb-base"></canvas><canvas class="wb-live"></canvas></div></div>
    <div class="wb-tools" role="toolbar" aria-label="Strumenti della lavagna"></div></div>`;
  stage = root.querySelector('.wb-stage'); bgEl = root.querySelector('.wb-bg');
  base = root.querySelector('.wb-base'); live = root.querySelector('.wb-live');
  bctx = setupCanvas(base, {desynchronized: true});      // bassa latenza dove supportato (Chrome/WebView)
  lctx = setupCanvas(live, {desynchronized: true});
  const saved = await loadDoc();
  if (st.root !== root) return () => {};
  if (saved && Array.isArray(saved.pages) && saved.pages.length) {
    st.doc = saved; st.doc.page = Math.min(saved.page || 0, saved.pages.length - 1);
    const p = saved.prefs || {};
    if (p.tool) st.tool = p.tool; if (SHAPES[p.shape]) st.shape = p.shape; if (p.color) st.color = p.color; if (p.size >= 0 && p.size < SIZES.length) st.size = p.size;
  }
  st.undo = []; st.redo = [];
  paintTools(); fit();
  const tools = root.querySelector('.wb-tools');
  base.addEventListener('pointerdown', onDown);
  base.addEventListener('pointermove', onMove);
  base.addEventListener('pointerup', onUp);
  base.addEventListener('pointercancel', onUp);
  base.addEventListener('lostpointercapture', onUp);
  base.addEventListener('contextmenu', e => e.preventDefault());
  tools.addEventListener('click', onTool);
  const ro = new ResizeObserver(() => fit()); ro.observe(root.querySelector('.wb-area'));
  window.addEventListener('keydown', onKey);
  return () => {
    ro.disconnect(); window.removeEventListener('keydown', onKey);
    clearTimeout(st.saveT); saveDoc(st.doc);
    document.body.classList.remove('draw-focus'); st.focus = false;
    st.active.clear(); st.root = null;
  };
}
window.Disegna = {mount};
})();
