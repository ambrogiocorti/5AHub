/* 5AHub — Proietta: invia alla lavagna lo schermo (PC) o la fotocamera (telefono) con WebRTC.
   Segnalazione su Supabase Realtime, canale «proietta-CODICE»; il video va diretto alla lavagna. */
(() => {
'use strict';
const config = window.HUB_CONFIG || {};
const $ = s => document.querySelector(s);
const ICE = [{urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']}];
let iceList = null, relay = false;
// STUN + relay TURN dalla funzione della lavagna: funziona anche da un'altra rete o con i dati mobili.
async function getIce() {
  if (iceList) return iceList;
  try {
    const r = await fetch(config.supabaseUrl.replace(/\/$/, '') + '/functions/v1/lavagna-appunti?ice=1', {headers: {apikey: config.supabasePublishableKey}, cache: 'no-store'});
    const j = await r.json();
    if (Array.isArray(j.iceServers) && j.iceServers.length) { iceList = j.iceServers; relay = !!j.relay; }
  } catch {}
  return iceList || ICE;
}
const me = 'd' + Math.random().toString(36).slice(2, 10);
const st = {db: null, ch: null, pc: null, stream: null, kind: '', helloTimer: 0, facing: 'environment', accepted: false};

const codeIn = $('#code'), nameIn = $('#name');
const q = new URLSearchParams(location.search).get('c');
if (q) codeIn.value = q.replace(/\D/g, '').replace(/(\d{3})(\d{3})/, '$1 $2');
try { nameIn.value = localStorage.getItem('5ahub.proietta.name') || ''; } catch {}
codeIn.addEventListener('input', () => { const d = codeIn.value.replace(/\D/g, '').slice(0, 6); codeIn.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d; });
const inLavagnaApp = /5AHubLavagna\//.test(navigator.userAgent);
const screenSupported = !inLavagnaApp && window.isSecureContext && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
if (!screenSupported) {
  $('#screen').disabled = true;
  if (inLavagnaApp) $('#screen').hidden = true;
  $('#screen').title = inLavagnaApp
    ? 'La condivisione dello schermo è disponibile solo nell’app 5AHub Proietta.'
    : !window.isSecureContext
      ? 'La condivisione richiede una connessione HTTPS.'
      : 'La condivisione dello schermo non è supportata da questo browser.';
  status(inLavagnaApp
    ? 'Per condividere lo schermo usa l’app separata 5AHub Proietta.'
    : !window.isSecureContext
      ? 'La condivisione dello schermo richiede HTTPS.'
      : 'Questo browser non permette di condividere lo schermo. Su computer prova Chrome, Edge o Firefox aggiornato; su iPhone serve Safari su iOS 27 o successivo.', true);
}
if (!navigator.mediaDevices?.getUserMedia) $('#camera').disabled = true;

function status(t, err) { const s = $('#status'); s.textContent = t; s.classList.toggle('err', !!err); }
function send(m) { try { st.ch?.send({type: 'broadcast', event: 'sig', payload: {...m, from: me, to: m.to || 'board'}}); } catch {} }

async function getStream(kind) {
  if (kind === 'screen') {
    if (inLavagnaApp) throw new DOMException('La condivisione dello schermo è disponibile solo nell’app 5AHub Proietta.', 'NotSupportedError');
    if (!window.isSecureContext) throw new DOMException('La condivisione dello schermo richiede HTTPS.', 'NotAllowedError');
    if (typeof navigator.mediaDevices?.getDisplayMedia !== 'function') throw new DOMException('Il browser non supporta la condivisione dello schermo.', 'NotSupportedError');
    // Deve essere chiamata direttamente dal gesto dell'utente: non spostare questa chiamata
    // dietro timer, richieste di rete o altre attese.
    const s = await navigator.mediaDevices.getDisplayMedia({
      video: {frameRate: {ideal: 30, max: 30}, width: {max: 1920}, height: {max: 1080}},
      audio: true
    });
    if (!s.getVideoTracks().length) { s.getTracks().forEach(t => t.stop()); throw new Error('Il browser non ha restituito un flusso video.'); }
    s.getVideoTracks().forEach(t => { try { t.contentHint = 'detail'; } catch {} });
    return s;
  }
  const s = await navigator.mediaDevices.getUserMedia({video: {facingMode: st.facing, width: {ideal: 1920}, height: {ideal: 1080}}, audio: false});
  s.getVideoTracks().forEach(t => { try { t.contentHint = 'motion'; } catch {} });
  return s;
}

async function start(kind) {
  const code = codeIn.value.replace(/\D/g, '');
  if (code.length !== 6) { status('Scrivi il codice di 6 cifre che vedi sulla lavagna.', true); codeIn.focus(); return; }
  if (!config.supabaseUrl || !window.supabase) { status('Connessione al servizio non disponibile.', true); return; }
  try { localStorage.setItem('5ahub.proietta.name', nameIn.value.trim()); } catch {}
  await stop(false);
  try { st.stream = await getStream(kind); }
  catch (e) {
    const messages = {
      NotAllowedError: 'Condivisione annullata o permesso negato. Premi di nuovo e autorizza la cattura dello schermo.',
      NotSupportedError: 'Questo browser non supporta la condivisione dello schermo. Su iPhone usa Safari aggiornato (iOS 27 o successivo); su computer un browser desktop aggiornato.',
      InvalidStateError: 'Torna alla scheda di 5AHub e riprova: la condivisione deve partire mentre la pagina è attiva.',
      NotReadableError: 'Il sistema non riesce ad acquisire lo schermo. Chiudi eventuali altre registrazioni e riprova.',
      SecurityError: 'La condivisione è bloccata dalle impostazioni di sicurezza del browser.'
    };
    status(messages[e.name] || ('Impossibile avviare la condivisione: ' + (e.message || e.name)), true);
    return;
  }
  st.kind = kind;
  getIce();
  $('#preview').srcObject = st.stream; document.body.classList.add('live');
  $('#live-ctrl').hidden = false; $('#flip').hidden = kind !== 'camera';
  st.stream.getVideoTracks()[0].addEventListener('ended', () => stop(true));     // «Interrompi condivisione» del browser
  st.db = st.db || window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {auth: {persistSession: false, autoRefreshToken: false}});
  st.ch = st.db.channel('proietta-' + code, {config: {broadcast: {self: false, ack: false}}});
  st.ch.on('broadcast', {event: 'sig'}, ({payload}) => onSignal(payload || {}).catch(e => status('Errore: ' + e.message, true)));
  status('Collegamento alla lavagna…');
  st.ch.subscribe(s => {
    if (s === 'SUBSCRIBED') {
      let n = 0;
      const hello = () => { if (st.accepted) return; if (++n > 40) { status('La lavagna non risponde: controlla il codice e che sia aperta la scheda «Proietta».', true); return; } send({t: 'hello', name: nameIn.value.trim() || 'Un dispositivo', kind}); st.helloTimer = setTimeout(hello, 3000); };
      hello();
      status('In attesa che la lavagna accetti…');
    } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') status('Connessione al servizio non riuscita.', true);
  });
}

async function onSignal(m) {
  if (m.from !== 'board' || m.to !== me) return;
  if (m.t === 'busy') { clearTimeout(st.helloTimer); status('La lavagna sta già mostrando un altro dispositivo.', true); return; }
  if (m.t === 'reject') { clearTimeout(st.helloTimer); status('La lavagna ha rifiutato la richiesta.', true); await stop(false); return; }
  if (m.t === 'accept' && !st.pc && !st.accepted) {
    st.accepted = true; clearTimeout(st.helloTimer);
    const pc = st.pc = new RTCPeerConnection({iceServers: await getIce()});
    st.stream.getTracks().forEach(t => pc.addTrack(t, st.stream));
    pc.getSenders().forEach(s => {
      if (s.track?.kind !== 'video') return;
      const p = s.getParameters(); p.encodings = p.encodings?.length ? p.encodings : [{}];
      p.encodings[0].maxBitrate = st.kind === 'screen' ? 6e6 : 4e6;
      p.degradationPreference = st.kind === 'screen' ? 'maintain-resolution' : 'balanced';
      s.setParameters(p).catch(() => {});
    });
    pc.onicecandidate = e => { if (e.candidate) send({t: 'ice', c: e.candidate.toJSON()}); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') status('Sei sulla lavagna ✓');
      else if (s === 'failed') { status(relay ? 'Connessione non riuscita: riprova tra poco.' : 'Connessione non riuscita: prova a collegarti alla stessa rete Wi-Fi della lavagna.', true); stop(true); }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    send({t: 'offer', sdp: offer.sdp});
    status('Collegamento video…');
  } else if (m.t === 'answer' && st.pc) await st.pc.setRemoteDescription({type: 'answer', sdp: m.sdp});
  else if (m.t === 'ice' && st.pc && m.c) { try { await st.pc.addIceCandidate(m.c); } catch {} }
  else if (m.t === 'bye') { status('La lavagna ha interrotto la proiezione.'); await stop(false); }
}

async function stop(notify) {
  clearTimeout(st.helloTimer);
  if (notify && st.ch) send({t: 'bye'});
  try { st.pc?.close(); } catch {}
  st.pc = null; st.accepted = false;
  st.stream?.getTracks().forEach(t => t.stop()); st.stream = null;
  if (st.ch) { const ch = st.ch; st.ch = null; setTimeout(() => { try { st.db.removeChannel(ch); } catch {} }, 300); }
  $('#preview').srcObject = null; document.body.classList.remove('live'); $('#live-ctrl').hidden = true;
  if (notify) status('Proiezione interrotta.');
}

async function flip() {
  if (st.kind !== 'camera' || !st.pc) return;
  st.facing = st.facing === 'environment' ? 'user' : 'environment';
  try {
    const s = await getStream('camera'), t = s.getVideoTracks()[0];
    const sender = st.pc.getSenders().find(x => x.track?.kind === 'video');
    await sender.replaceTrack(t);
    st.stream.getTracks().forEach(x => x.stop()); st.stream = s; $('#preview').srcObject = s;
  } catch (e) { status('Non riesco a cambiare fotocamera: ' + e.message, true); }
}

$('#screen').addEventListener('click', () => start('screen'));
$('#camera').addEventListener('click', () => start('camera'));
$('#stop').addEventListener('click', () => stop(true));
$('#flip').addEventListener('click', flip);
window.addEventListener('pagehide', () => { if (st.ch) send({t: 'bye'}); });
})();
