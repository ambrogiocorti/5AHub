/* 5AHub — Gestione lavagne (pagina riservata, gestione.html).
   Con il codice amministratore: classi (crea, rinomina, codice lavagna, elimina), riepilogo di ogni
   classe e registro errori di tutte le lavagne. Il codice resta solo in questa scheda del browser
   (sessionStorage) e si cancella dopo 30 minuti senza attività. Nessuna lavagna lo vede mai. */
(() => {
'use strict';
const config = window.HUB_CONFIG || {};
const app = document.querySelector('#app');
const KEY = '5ahub.gestione';
const IDLE_MS = 30 * 60e3;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const st = {pin: '', classes: [], devices: [], details: {}, log: null, logFilter: '', busy: false};
try { const s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (s && Date.now() - s.at < IDLE_MS) st.pin = s.pin; } catch {}

function remember() { try { sessionStorage.setItem(KEY, JSON.stringify({pin: st.pin, at: Date.now()})); } catch {} }
function logout(msg) { st.pin = ''; st.classes = []; st.devices = []; st.details = {}; st.log = null; try { sessionStorage.removeItem(KEY); } catch {} render(); if (msg) toast(msg); }
let idle = 0;
function touch() { clearTimeout(idle); if (st.pin) { remember(); idle = setTimeout(() => logout('Uscita automatica dopo 30 minuti'), IDLE_MS); } }
['pointerdown', 'keydown'].forEach(e => window.addEventListener(e, touch, {passive: true}));

let toastT = 0;
function toast(t) { const e = document.querySelector('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 3200); }

async function rpc(name, body) {
  if (!config.supabaseUrl) throw Error('config.js non configurato');
  const r = await fetch(config.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
    method: 'POST', cache: 'no-store', body: JSON.stringify(body),
    headers: {apikey: config.supabasePublishableKey, 'Content-Type': 'application/json'}
  });
  if (r.status === 404) throw Error('Funzioni non installate: esegui database/lavagna_classi.sql in Supabase');
  if (!r.ok) throw Error('Errore del database (' + r.status + ')');
  return r.json();
}
const boardLink = id => new URL('lavagna.html?classe=' + encodeURIComponent(id), location.href).href;
const fmtDate = d => d ? new Date(d).toLocaleString('it-IT', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';

/* ---------- Schermate ---------- */
function render() {
  if (!st.pin) {
    app.innerHTML = `<div class="login card"><h1>Gestione lavagne</h1><p class="muted">Area riservata di 5AHub. Inserisci il codice amministratore.</p>
      <form class="row" id="login" style="margin-top:16px"><input type="password" id="pin" placeholder="Codice amministratore" autocomplete="current-password" required><button class="primary">Entra</button></form>
      <p class="hint">Il codice resta solo in questa scheda e si cancella dopo 30 minuti senza attività.</p></div>`;
    document.querySelector('#pin').focus();
    return;
  }
  app.innerHTML = `<header><div><h1>Gestione lavagne</h1><div class="sub">${st.classes.length} ${st.classes.length === 1 ? 'classe' : 'classi'} · stesso database di 5AHub</div></div><span class="sp"></span><button class="ghost" data-a="refresh">Aggiorna</button><button class="ghost" data-a="logout">Esci</button></header>
    <section class="card"><h2>Classi</h2>
      <div id="classes">${st.classes.map(classHTML).join('') || '<p class="muted">Nessuna classe.</p>'}</div></section>
    <section class="card"><h2>Nuova classe</h2>
      <form class="row" id="new"><input id="n-id" placeholder="Codice (es. 4b-inf)" maxlength="20" autocomplete="off" spellcheck="false" required pattern="[a-z0-9-]{1,20}" title="Solo lettere minuscole, numeri e trattino"><input id="n-name" placeholder="Nome (es. 4B INF)" maxlength="40" required><button class="primary">Crea classe</button></form>
      <p class="hint">Per collegare una lavagna: aprila (5ahub.it/lavagna.html, o l'app sulla lavagna), inserisci il codice amministratore nella schermata «Configura questa lavagna» e scegli la classe. La lavagna riceve una chiave sua, vede solo i dati della sua classe e non può cambiare classe.</p></section>
    <section class="card"><h2>Registro errori</h2>
      <div class="row"><select id="log-class"><option value="">Tutte le classi</option>${st.classes.map(c => `<option value="${esc(c.id)}" ${st.logFilter === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button data-a="log">Aggiorna</button><button class="danger" data-a="log-clear">Svuota tutto</button></div>
      <div id="log">${logHTML()}</div></section>`;
}
function classHTML(c) {
  const d = st.details[c.id];
  const facts = d ? (d.error ? `<span class="err">${esc(d.error)}</span>` : [
    ['Studenti', d.students], ['Ore in orario', d.lessons], ['Calendario', d.calendar ? 'collegato' : (c.id === '5a' ? 'Notion + config.js' : 'no')],
    ['Video', d.video ? 'sì' : 'no'], ['Colore', d.accent ? `<span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${esc(d.accent)};vertical-align:-1px"></span>` : 'predefinito'],
    ['Verifica in corso', d.exam ? 'sì' : 'no']
  ].map(([k, v]) => `<span class="fact">${k}: <b>${typeof v === 'number' ? v : v}</b></span>`).join('')) : '<span class="muted">Caricamento…</span>';
  return `<details class="cls" data-id="${esc(c.id)}"><summary><span class="name">${esc(c.name)}</span><span class="code">${esc(c.id)}</span><span class="when">${c.last_update ? 'aggiornata ' + esc(fmtDate(c.last_update)) : 'mai usata'}</span></summary>
    <div class="body">
      <div class="facts">${facts}</div>
      <div><div class="muted" style="font-size:13px">Link della lavagna</div><div class="row"><span class="link">${esc(boardLink(c.id))}</span><button class="ghost" data-a="copy" data-id="${esc(c.id)}">Copia</button><a href="${esc(boardLink(c.id))}" target="_blank" rel="noopener"><button class="ghost" type="button">Apri</button></a></div></div>
      <div class="row"><input id="name-${esc(c.id)}" value="${esc(c.name)}" maxlength="40" aria-label="Nome"><button data-a="rename" data-id="${esc(c.id)}">Rinomina</button></div>
      <div><div class="muted" style="font-size:13px">Lavagne collegate</div>${devicesHTML(c.id)}</div>
      ${c.id === '5a' ? `<div class="row"><input id="pin-${esc(c.id)}" type="password" placeholder="Nuovo codice lavagna della 5A" autocomplete="new-password" aria-label="Nuovo codice lavagna"><button data-a="setpin" data-id="${esc(c.id)}">Cambia codice lavagna</button></div><p class="hint">Il codice lavagna della 5A serve alle lavagne collegate prima delle chiavi: cambiandolo, quelle andranno configurate di nuovo.</p>` : ''}
      ${c.id === '5a' ? '<p class="hint">La 5A non si può eliminare.</p>' : `<div class="row"><button class="danger" data-a="delete" data-id="${esc(c.id)}">Elimina classe e tutti i suoi dati</button></div>`}
    </div></details>`;
}
function devicesHTML(id) {
  const list = st.devices.filter(d => d.class === id);
  if (!list.length) return '<p class="hint" style="margin-top:4px">Nessuna lavagna configurata con chiave.</p>';
  return list.map(d => `<div class="row" style="margin-top:6px"><span class="fact"><b>${esc(d.label)}</b> · configurata ${esc(fmtDate(d.created_at))} · ${d.last_seen ? 'ultima connessione ' + esc(fmtDate(d.last_seen)) : 'mai connessa'}</span><button class="danger" data-a="revoke" data-dev="${esc(d.id)}">Scollega</button></div>`).join('');
}
function logHTML() {
  if (!st.log) return '<p class="hint">Caricamento…</p>';
  if (st.log.error) return `<p class="err">${esc(st.log.error)}</p>`;
  if (!st.log.items.length) return '<p class="ok" style="margin-top:12px">Nessun errore registrato.</p>';
  const items = st.logFilter ? st.log.items.filter(e => (e.class || '5a') === st.logFilter) : st.log.items;
  return `<p class="hint">${st.log.total} ${st.log.total === 1 ? "voce" : "voci"} in tutto (si cancellano da sole dopo 60 giorni)${st.logFilter ? ` · ${items.length} della classe scelta` : ''}.</p><div class="log">${items.map(e => `<details><summary><span class="t">${esc(fmtDate(e.at))}</span><span class="c">${esc((e.class || '5a').toUpperCase())}</span><span class="k">${esc(e.kind || '?')}</span><span class="m">${esc(e.message || '')}</span></summary>
      <div class="d">${esc(e.device || '')} · ${esc(e.app || '')}${e.view ? ` · scheda «${esc(e.view)}»` : ''}${e.detail ? `<pre>${esc(e.detail)}</pre>` : ''}</div></details>`).join('')}</div>`;
}

/* ---------- Dati ---------- */
async function loadClasses() {
  const r = await rpc('hub_admin_classes', {p_admin: st.pin});
  if (!r.ok) { if (/errato/i.test(r.error || '')) { logout(r.error); return false; } throw Error(r.error); }
  st.classes = r.items || [];
  try { const d = await rpc('hub_admin_devices', {p_admin: st.pin}); st.devices = d.ok ? (d.items || []) : []; } catch { st.devices = []; }
  return true;
}
async function loadDetail(id) {
  try {
    const r = await rpc('hub_board_load', {p_pin: st.pin, p_class: id});
    if (!r.ok) throw Error(r.error);
    const v = k => r.state?.[k]?.value;
    const tt = v('timetable') || {};
    const p = v('profile') || {};
    st.details[id] = {students: (v('students') || []).length, lessons: Object.values(tt).reduce((n, d) => n + Object.values(d || {}).filter(Boolean).length, 0),
      calendar: !!(p.calendar && String(p.calendar).trim()), video: !!p.video, accent: p.accent || '', exam: !!v('exam')};
  } catch (e) { st.details[id] = {error: e.message}; }
  const el = document.querySelector(`.cls[data-id="${CSS.escape(id)}"]`);
  if (el) { const open = el.open; el.outerHTML = classHTML(st.classes.find(c => c.id === id)); const n = document.querySelector(`.cls[data-id="${CSS.escape(id)}"]`); if (n) n.open = open; }
}
async function loadLog() {
  try {
    const r = await rpc('hub_board_errors_list', {p_pin: st.pin, p_limit: 200});
    st.log = r.ok ? {items: r.items || [], total: r.total || 0} : {error: r.error};
  } catch (e) { st.log = {error: e.message}; }
  const box = document.querySelector('#log'); if (box) box.innerHTML = logHTML();
}
async function refresh() {
  try { if (!(await loadClasses())) return; } catch (e) { toast(e.message); return; }
  st.details = {};
  render();
  loadLog();
}

/* ---------- Eventi ---------- */
app.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'login') {
    st.pin = document.querySelector('#pin').value.trim();
    if (!st.pin) return;
    try { if (await loadClasses()) { touch(); render(); loadLog(); } }
    catch (err) { st.pin = ''; toast(err.message); }
  } else if (e.target.id === 'new') {
    const id = document.querySelector('#n-id').value.trim().toLowerCase(), name = document.querySelector('#n-name').value.trim();
    if (st.classes.some(c => c.id === id)) { toast('Esiste già una classe con questo codice'); return; }
    // Codice lavagna casuale: le lavagne usano la loro chiave, nessuno deve ricordarlo.
    const pin = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('');
    try {
      const r = await rpc('hub_admin_class_save', {p_admin: st.pin, p_id: id, p_name: name, p_pin: pin});
      if (!r.ok) throw Error(r.error);
      toast(`Classe ${name} creata`); await refresh();
      const el = document.querySelector(`.cls[data-id="${CSS.escape(id)}"]`); if (el) el.open = true;
    } catch (err) { toast(err.message); }
  }
});
app.addEventListener('toggle', e => {
  const d = e.target.closest?.('.cls');
  if (d && d.open && !st.details[d.dataset.id]) loadDetail(d.dataset.id);
}, true);
app.addEventListener('change', e => { if (e.target.id === 'log-class') { st.logFilter = e.target.value; document.querySelector('#log').innerHTML = logHTML(); } });
const armed = new WeakMap();
function confirmTwice(btn, label) {
  if (armed.get(btn)) return true;
  const old = btn.textContent; btn.textContent = label; armed.set(btn, true);
  setTimeout(() => { armed.delete(btn); btn.textContent = old; }, 3500);
  return false;
}
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, id = b.dataset.id, c = st.classes.find(x => x.id === id);
  try {
    if (a === 'logout') logout();
    else if (a === 'refresh') { await refresh(); toast('Aggiornato'); }
    else if (a === 'copy') { await navigator.clipboard.writeText(boardLink(id)); toast('Link copiato'); }
    else if (a === 'rename') {
      const name = document.querySelector(`#name-${CSS.escape(id)}`).value.trim();
      const r = await rpc('hub_admin_class_save', {p_admin: st.pin, p_id: id, p_name: name, p_pin: null});
      if (!r.ok) throw Error(r.error); toast('Nome aggiornato'); await refresh();
    } else if (a === 'setpin') {
      const pin = document.querySelector(`#pin-${CSS.escape(id)}`).value;
      if (pin.length < 4) { toast('Il codice lavagna deve avere almeno 4 caratteri'); return; }
      if (!confirmTwice(b, 'Tocca di nuovo: le lavagne della classe dovranno reinserirlo')) return;
      const r = await rpc('hub_admin_class_save', {p_admin: st.pin, p_id: id, p_name: c?.name || id, p_pin: pin});
      if (!r.ok) throw Error(r.error); toast('Codice lavagna cambiato'); document.querySelector(`#pin-${CSS.escape(id)}`).value = '';
    } else if (a === 'delete') {
      if (!confirmTwice(b, `Tocca di nuovo per eliminare ${c?.name || id} e tutti i suoi dati`)) return;
      const r = await rpc('hub_admin_class_delete', {p_admin: st.pin, p_id: id});
      if (!r.ok) throw Error(r.error); toast('Classe eliminata'); await refresh();
    } else if (a === 'revoke') {
      if (!confirmTwice(b, 'Tocca di nuovo: la lavagna andrà configurata di nuovo')) return;
      const r = await rpc('hub_admin_device_revoke', {p_admin: st.pin, p_id: b.dataset.dev});
      if (!r.ok) throw Error(r.error); toast('Lavagna scollegata'); await refresh();
    } else if (a === 'log') { st.log = null; document.querySelector('#log').innerHTML = logHTML(); await loadLog(); }
    else if (a === 'log-clear') {
      if (!confirmTwice(b, 'Tocca di nuovo per svuotare il registro di tutte le classi')) return;
      const r = await rpc('hub_board_errors_clear', {p_pin: st.pin}); if (!r.ok) throw Error(r.error);
      toast(`Registro svuotato (${r.deleted})`); st.log = null; await loadLog();
    }
  } catch (err) { toast(err.message); }
});

if (st.pin) { touch(); refresh(); } else render();
})();
