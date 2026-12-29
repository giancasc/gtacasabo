/* ===== src/ui.js — HUD responsive cacheado (0 innerHTML/frame), Menús, Tienda, Celular, Mapas HiDPI e Input ===== */
import {
  GameState, ITEMS, GUN, MEV, MAXS, SX0, SZ0, P_, O, PERSON_SCALE, DN,
  $, rnd, pick, cl,
  usedSlots, isInvFull, ownsPortableRadio, ownsFlashlight,
  isMatchDay, getMatchScore, currentWeekday, after,
  saveOptions, loadSlot, saveSlot, newGame, applySave, registerResetHandler
} from './state.js';
import { R, plight, GraphicsController, onResize, onGraphicsApply } from './graphics.js';
import { onSlab, exitNow, inn, out, dNear, xNear, gateNear, mansionKeyNear, syncMansionVisuals, worldRefs } from './world.js';
import { enterVehicle, exitVehicle, jump, } from './physics.js';
import { getVehicleDisplayName, npcVehNear, tryStartCarjack } from './entities/carjack.js';
import {
  punch, cycWeapon, spawnCop, shirt, patrolNear, stealPoliceCar, mansionDoorKeyNear, pickupMansionDoorKey, anuelGarageKeyNear, pickupAnuelGarageKey,
  getUniqueNpcCallList, callUniqueNpc, cancelUniqueNpcCall, isNpcCallAllowed, COP_VISION, looseOfficers
} from './entities.js';
import {
  startJ, endJ, setWP, routeUpd, activityHudState,
  getBuberState, toggleBuberActive, acceptBuberOffer, rejectBuberOffer, cancelBuberRide,
  buberHasOffer, isValidBuberVeh,
  getStreetRacesList, markStreetRaceOnMap, spawnWonRaceCar, getStreetRaceState, cancelStreetRace
} from './activities.js';
import { ST, getRadioClockState, snd, tn, isAudioUnlocked, getMasterGain, setMasterVolume, suspendAudio, resumeAudio } from './audio.js';
import {
  MP, buildInviteUrl, cancelLocalPassengerBoarding, disconnectMultiplayer,
  exitLocalPassenger, findNearbyRemoteDriverVehicle, getRemotePlayersForMap,
  hostGameServer, isLocalRidingPassenger, isMultiplayerActive, joinGameServer,
  kickRemotePlayer, loadMPPrefs, notifyLocalHorn, notifyUGarage, onMPChange, requestParallelRace, sendChat,
  setServerPvp, startPassengerBoarding, getSyncedCopsForMap
} from './multiplayer.js';
import {
  OFFROAD_PENINSULA_POLY, OFFROAD_GRAVEL_ROAD, OFFROAD_TRACK_LOOP,
  OFFROAD_TRACK_WIDTH, OFFROAD_START_LINE, OFFROAD_NPC_ANCHOR, OFFROAD_NPC_SPOTS
} from './offroadCircuitData.js';

/* Inicialización defensiva del contrato compartido */
GameState.hooks = GameState.hooks || {};
GameState.hooks.onUGarageToggle = (open) => notifyUGarage(open);
GameState.fx = GameState.fx || {};

/* ---------- Cache DOM y dirty flags (cero innerHTML / writes redundantes por frame) ---------- */
const D = {};
const _txtCache = new WeakMap();
const _dispCache = new WeakMap();
const _widthCache = new WeakMap();
const _opCache = new WeakMap();
const _tfCache = new WeakMap();
const _clsCache = new WeakMap();

function setText(el, val) {
  if (!el) return;
  const s = String(val);
  if (_txtCache.get(el) !== s) {
    _txtCache.set(el, s);
    el.textContent = s;
  }
}

function setDisplay(el, val) {
  if (!el) return;
  if (_dispCache.get(el) !== val) {
    _dispCache.set(el, val);
    el.style.display = val;
  }
}

function setWidth(el, val) {
  if (!el) return;
  if (_widthCache.get(el) !== val) {
    _widthCache.set(el, val);
    el.style.width = val;
  }
}

function setOpacity(el, val) {
  if (!el) return;
  const s = String(val);
  if (_opCache.get(el) !== s) {
    _opCache.set(el, s);
    el.style.opacity = s;
  }
}

function setTransform(el, val) {
  if (!el) return;
  if (_tfCache.get(el) !== val) {
    _tfCache.set(el, val);
    el.style.transform = val;
  }
}

function setClass(el, cls, active) {
  if (!el) return;
  let map = _clsCache.get(el);
  if (!map) { map = {}; _clsCache.set(el, map); }
  const b = !!active;
  if (map[cls] !== b) {
    map[cls] = b;
    el.classList.toggle(cls, b);
  }
}

/* ---------- UI Multijugador (Badge, Chat en vivo y Panel de Servidor/Jugadores) ---------- */
let _mpChatOpen = false;
let _mpPanelOpen = false;
let _mpChatFadeT = null;
let _lastRaceCdKey = '';

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function syncMPHud() {
  const pill = $('mp-pill');
  const pillTxt = $('mp-pill-txt');
  const bChat = $('bChat');
  const chatEl = $('mp-chat');
  const active = isMultiplayerActive();

  if (pill) {
    pill.style.display = active ? 'inline-flex' : 'none';
    pill.classList.toggle('is-host', MP.mode === 'host');
  }
  if (pillTxt && active) {
    const cnt = MP.players.length || 1;
    const role = MP.mode === 'host' ? 'HOST' : (MP.ping > 0 ? MP.ping + 'ms' : 'ONLINE');
    pillTxt.textContent = MP.serverName + ' · ' + cnt + '/' + MP.maxPlayers + ' · ' + role;
  }
  if (bChat) bChat.style.display = active ? 'inline-flex' : 'none';
  if (chatEl) {
    if (!active) {
      chatEl.style.display = 'none';
      chatEl.classList.remove('open');
      _mpChatOpen = false;
    } else if (_mpChatOpen || MP.chatLog.length > 0) {
      chatEl.style.display = 'flex';
    }
  }
  if (_mpPanelOpen) {
    if (!active) closeMPPanel();
    else renderMPPanel();
  }
}

function renderMPChat(autoReveal = false) {
  const chatEl = $('mp-chat');
  const logEl = $('mp-chat-log');
  if (!chatEl || !logEl) return;
  if (!isMultiplayerActive()) {
    chatEl.style.display = 'none';
    return;
  }
  const items = MP.chatLog.slice(-18);
  logEl.innerHTML = items.map(m => {
    if (m.sys) {
      return '<div class="mp-chat-line sys">' + escapeHtmlText(m.text) + '</div>';
    }
    return '<div class="mp-chat-line"><b style="color:' + escapeHtmlAttr(m.color || '#45a6e5') + '">' + escapeHtmlText(m.nick) + ':</b>' + escapeHtmlText(m.text) + '</div>';
  }).join('');
  logEl.scrollTop = logEl.scrollHeight;
  chatEl.style.display = 'flex';
  logEl.style.opacity = '1';
  if (autoReveal && !_mpChatOpen) {
    if (_mpChatFadeT) clearTimeout(_mpChatFadeT);
    _mpChatFadeT = setTimeout(() => {
      if (!_mpChatOpen && logEl) logEl.style.opacity = '0.45';
    }, 9000);
  }
}

function openMPChat() {
  if (!isMultiplayerActive()) return;
  const chatEl = $('mp-chat');
  const inp = $('mp-chat-in');
  const logEl = $('mp-chat-log');
  if (!chatEl || !inp) return;
  _mpChatOpen = true;
  clearInputs();
  unlockPointer();
  chatEl.style.display = 'flex';
  chatEl.classList.add('open');
  if (logEl) logEl.style.opacity = '1';
  renderMPChat(false);
  setTimeout(() => { inp.focus(); }, 10);
}

function closeMPChat() {
  const chatEl = $('mp-chat');
  const inp = $('mp-chat-in');
  if (!chatEl) return;
  _mpChatOpen = false;
  chatEl.classList.remove('open');
  if (inp) { inp.value = ''; inp.blur(); }
  if (!GameState.G.paused && !_mpPanelOpen) lockPointer();
}

function renderMPPanel() {
  const panel = $('mp-panel');
  if (!panel || !isMultiplayerActive()) return;
  const isHost = MP.mode === 'host';
  const rows = MP.players.map(p => {
    const isMe = p.id === MP.myId;
    const tag = p.isHost ? ' 👑' : (isMe ? ' (vos)' : '');
    const pingTxt = p.isHost ? 'HOST' : ((p.ping | 0) > 0 ? (p.ping | 0) + ' ms' : 'online');
    const kickBtn = (isHost && !p.isHost)
      ? '<button type="button" class="mp-p-kick" data-kick="' + escapeHtmlAttr(p.id) + '">Expulsar</button>'
      : '';
    return '<div class="mp-p-row">' +
      '<div class="mp-p-l"><span class="mp-p-dot" style="background:' + escapeHtmlAttr(p.color || '#45a6e5') + '"></span><strong>' + escapeHtmlText(p.nick) + tag + '</strong></div>' +
      '<div class="mp-p-r"><span>' + pingTxt + '</span>' + kickBtn + '</div>' +
    '</div>';
  }).join('');

  panel.innerHTML =
    '<div class="mp-p-hdr">' +
      '<div>' +
        '<div class="mp-p-title">🌐 ' + escapeHtmlText(MP.serverName) + '</div>' +
        '<div class="mp-p-sub">' + (isHost ? 'Anfitrión (esta PC)' : 'Conectado como cliente') + ' · ' + MP.players.length + '/' + MP.maxPlayers + ' jugadores · PvP: ' + (MP.pvp ? 'ON' : 'OFF') + '</div>' +
      '</div>' +
      '<button type="button" class="mp-p-close" id="mp-p-x">✕</button>' +
    '</div>' +
    '<div class="mp-p-list">' + (rows || '<div class="mp-hint">Sin jugadores</div>') + '</div>' +
    '<div class="mp-p-acts">' +
      '<button type="button" class="mp-p-btn green" id="mp-p-copy">📋 Copiar link de invitación</button>' +
      (isHost ? '<button type="button" class="mp-p-btn" id="mp-p-pvp">' + (MP.pvp ? '⚔️ PvP: Activado' : '🛡️ PvP: Desactivado') + '</button>' : '') +
      '<button type="button" class="mp-p-btn danger" id="mp-p-leave">' + (isHost ? '⛔ Cerrar Servidor' : '🔌 Desconectar') + '</button>' +
    '</div>';

  panel.querySelector('#mp-p-x')?.addEventListener('click', closeMPPanel);
  panel.querySelector('#mp-p-copy')?.addEventListener('click', () => {
    const url = buildInviteUrl(MP.serverName);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => say('📋 Link copiado (tus amigos solo ponen la contraseña)')).catch(() => say('Link: ' + url));
    } else {
      say('Servidor: ' + MP.serverName);
    }
  });
  panel.querySelector('#mp-p-pvp')?.addEventListener('click', () => {
    setServerPvp(!MP.pvp);
    renderMPPanel();
  });
  panel.querySelector('#mp-p-leave')?.addEventListener('click', () => {
    closeMPPanel();
    disconnectMultiplayer(false);
    GameState.G.pm = 0;
    GameState.G.paused = 1;
    showMenuEl(false);
    view('main');
  });
  panel.querySelectorAll('[data-kick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-kick');
      if (id) kickRemotePlayer(id);
    });
  });
}

function openMPPanel() {
  if (!isMultiplayerActive()) return;
  const panel = $('mp-panel');
  if (!panel) return;
  _mpPanelOpen = true;
  clearInputs();
  unlockPointer();
  renderMPPanel();
  panel.classList.add('on');
}

function closeMPPanel() {
  const panel = $('mp-panel');
  _mpPanelOpen = false;
  if (panel) panel.classList.remove('on');
  if (!GameState.G.paused && !_mpChatOpen) lockPointer();
}

function toggleMPPanel() {
  if (_mpPanelOpen) closeMPPanel();
  else openMPPanel();
}

/* ---------- Helpers de audio compartido ---------- */
function playClick() {
  if (GameState.hooks && typeof GameState.hooks.onClick === 'function') {
    GameState.hooks.onClick();
  } else {
    snd('click');
  }
}

function getMuteState() {
  if (GameState.hooks && typeof GameState.hooks.isMuted === 'function') {
    return !!GameState.hooks.isMuted();
  }
  return !!GameState.O.muted;
}

function syncMuteButton() {
  const muted = getMuteState();
  setText(D.bMute, muted ? '🔇' : '🔊');
  setClass(D.bMute, 'muted', muted);
}

function toggleMuteAction() {
  let muted;
  if (GameState.hooks && typeof GameState.hooks.toggleMute === 'function') {
    muted = !!GameState.hooks.toggleMute();
  } else {
    GameState.O.muted = GameState.O.muted ? 0 : 1;
    setMasterVolume(GameState.O.vol);
    saveOptions();
    muted = !!GameState.O.muted;
  }
  syncMuteButton();
  say(muted ? '🔇 Sonido silenciado' : '🔊 Sonido activado');
  return muted;
}

/* ---------- Detección Desktop vs Táctil ---------- */
const _fineMQ = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(hover: hover) and (pointer: fine)')
  : { matches: true };

function getTouchSetting() {
  const Opt = GameState.O;
  const v = Opt.touch || Opt.touchMode || 'auto';
  return (v === 'show' || v === 'hide' || v === 'auto') ? v : 'auto';
}

function isTouchUIActive() {
  const mode = getTouchSetting();
  if (mode === 'show') return true;
  if (mode === 'hide') return false;
  return !_fineMQ.matches;
}

function applyTouchMode() {
  const mode = getTouchSetting();
  GameState.O.touch = mode;
  GameState.O.touchMode = mode;
  const b = document.body;
  b.classList.remove('touch-auto', 'touch-show', 'touch-hide', 'is-touch', 'is-desktop');
  b.classList.add('touch-' + mode);
  b.classList.add(isTouchUIActive() ? 'is-touch' : 'is-desktop');
  if (typeof syncMinimapDPR === 'function' && D.mm) requestAnimationFrame(syncMinimapDPR);
}

/* ---------- Pantalla completa para Android (menú principal y pausa) ---------- */
function isAndroidDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || '';
  return /Android/i.test(ua) || /Android/i.test(platform);
}

function getFullscreenElement() {
  if (typeof document === 'undefined') return null;
  return document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement || null;
}

function canUseFullscreen() {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  if (!root) return false;
  const hasMethod =
    typeof root.requestFullscreen === 'function' ||
    typeof root.webkitRequestFullscreen === 'function' ||
    typeof root.msRequestFullscreen === 'function';
  if (!hasMethod) return false;
  if (document.fullscreenEnabled === true || document.webkitFullscreenEnabled === true) return true;
  return document.fullscreenEnabled === undefined && document.webkitFullscreenEnabled === undefined;
}

function syncFullscreenButton() {
  const btn = D.menuFsBtn;
  if (!btn) return;
  const active = !!getFullscreenElement();
  btn.classList.toggle('fs-on', active);
  btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  const label = active ? 'Salir pantalla completa' : 'Pantalla completa';
  btn.setAttribute('aria-label', label);
  btn.title = label;
  setText(D.menuFsLbl, active ? 'Salir' : 'Pantalla completa');
}

function toggleAndroidFullscreen() {
  const root = document.documentElement;
  if (!root) return;
  if (getFullscreenElement()) {
    try {
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
      if (exitFn) {
        const res = exitFn.call(document);
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
      if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.unlock === 'function') {
        screen.orientation.unlock();
      }
    } catch (_) {}
    return;
  }
  const lockLandscape = () => {
    try {
      if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.lock === 'function') {
        const lockRes = screen.orientation.lock('landscape');
        if (lockRes && typeof lockRes.catch === 'function') lockRes.catch(() => {});
      }
    } catch (_) {}
  };
  try {
    if (typeof root.requestFullscreen === 'function') {
      let res;
      try {
        res = root.requestFullscreen({ navigationUI: 'hide' });
      } catch (_) {
        res = root.requestFullscreen();
      }
      if (res && typeof res.then === 'function') {
        res.then(lockLandscape).catch(() => {});
      } else {
        lockLandscape();
      }
    } else if (typeof root.webkitRequestFullscreen === 'function') {
      root.webkitRequestFullscreen();
      lockLandscape();
    } else if (typeof root.msRequestFullscreen === 'function') {
      root.msRequestFullscreen();
      lockLandscape();
    }
  } catch (_) {}
}

/* ---------- Estado local UI ---------- */
let mmCtx = null, fmCtx = null, mapc = null;
const MS = 1.2;
let _mb = { minX: -260, maxX: 260, minZ: -260, maxZ: 260 };
const mx = x => (x - _mb.minX) * MS;
const mz = z => (z - _mb.minZ) * MS;
let HM = null, mapW = 0, mapH = 0, mmFrame = 0, _mmAcc = 0;
const MAP_MIN_ZOOM = 1, MAP_MAX_ZOOM = 6;
let mapZoom = 1, mapPanX = 0, mapPanY = 0;
let _mapZoomBadgeRect = null;
const _mapPtrs = new Map();
const _mapGesture = {
  downX: 0, downY: 0, lastX: 0, lastY: 0,
  moved: false, wasPinch: false,
  pinchDist: 0, pinchMidX: 0, pinchMidY: 0,
  primaryId: null
};
let _mmW = 216, _mmH = 128, _mmPr = 1;
let _lastMmX = 1e9, _lastMmZ = 1e9, _lastMmA = 1e9;
let _mmZoom = 1, _lastMmZoom = 1, _lastMmRot = 1e9;
let _uiFrame = 0;
let _lastHpLow = null;
let _lastZoneName = 'Casabó';
let _lastClkKey = '';
let _lastInvSig = '';

let _fT1 = null, _fT2 = null, _fT3 = null, _fT4 = null, _fRaf = 0;
let _fainting = false;
const _msgQueue = [];
let _curMsg = '';
let dmgFlash = 0;

let phv = 'home', mmTab = 'dep', phAnr = false, _phCallRefT = 0;
const cdl = {};
let pM = 200, pH = 100;
let fpsFrames = 0, fpsTimer = performance.now();

const invButtons = new Map();
const visibleInvKeys = [];
const shopCardRefs = [];
let wantStars = [];
let lastVehMode = null;

const TT = '<span class="gt1">Grand Theft Auto</span><span class="gt2">CERRO</span>';

const WEATHER_MODES = ['auto', 'sol', 'nublado', 'lluvia', 'tormenta', 'neblina'];
const WEATHER_LABELS = ['Auto', 'Sol', 'Nublado', 'Lluvia', 'Tormenta', 'Neblina'];
const WEATHER_NAMES = { auto: 'Auto', sol: 'Sol', nublado: 'Nublado', lluvia: 'Lluvia', tormenta: 'Tormenta', neblina: 'Neblina' };

function fmtRaceTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return m + ':' + s;
}

function spawnMoneyDelta(delta) {
  const host = D.moneyDeltas;
  const amt = Math.round(Number(delta) || 0);
  if (!host || !amt) return;
  while (host.children.length >= 4) host.removeChild(host.firstChild);
  const el = document.createElement('span');
  el.className = 'money-delta ' + (amt > 0 ? 'pos' : 'neg');
  el.textContent = (amt > 0 ? '+$' : '-$') + Math.abs(amt).toLocaleString('es-UY');
  const cleanup = () => { if (el.parentNode) el.parentNode.removeChild(el); };
  el.addEventListener('animationend', cleanup, { once: true });
  setTimeout(cleanup, 1400);
  host.appendChild(el);
}

/* ---------- Tema visual estilo GTA V (Pricedown solo en títulos/dinero/banners; --ui-font en controles y menús) ---------- */
const GTA5_CSS = `
:root{
  --g5-white:#f2f2f2; --g5-ink:#000; --g5-glass:rgba(0,0,0,.58); --g5-glass-2:rgba(0,0,0,.38);
  --g5-line:rgba(255,255,255,.28); --g5-money:#78c878; --g5-yellow:#f0c33c; --g5-purple:#b565f0;
  --g5-health:#66b27a; --g5-armor:#4f8fd0; --g5-red:#d92b2b;
  --g5-ui:var(--ui-font,'Segoe UI',system-ui,-apple-system,Roboto,Arial,sans-serif);
  --g5-pd:'Pricedown',Impact,'Arial Black',sans-serif;
}
@keyframes g5-star{0%,100%{opacity:1}50%{opacity:.4}}
@keyframes g5-low{0%,100%{filter:brightness(1)}50%{filter:brightness(1.7)}}

/* Pricedown reservada SOLO a títulos icónicos GTA, dinero, marcadores y banners */
body #tt, body #tt .gt1, body #tt .gt2,
body #money, body .money-delta,
body #sc,
body #faint-banner span,
body #race-countdown.is-num, body #race-countdown.is-go, body #race-result,
body #stunt-label{
  font-family:var(--g5-pd)!important;
  font-synthesis:none;
}

/* Texto flotante del HUD: sin cajas, con contorno negro como en GTA V */
body #clk, body #slots, body #fpsd, body #wpt, body #race-wpt{
  font-family:var(--g5-ui)!important; color:var(--g5-white)!important; font-weight:700!important;
  letter-spacing:.03em; background:transparent!important; border:0!important; box-shadow:none!important;
  text-shadow:-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000,0 2px 6px rgba(0,0,0,.85)!important;
}
body #msg{
  font-family:var(--g5-ui)!important; font-weight:600!important;
  letter-spacing:.015em; color:var(--g5-white)!important; background:transparent!important; border:0!important; box-shadow:none!important;
  text-shadow:-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000,0 3px 10px rgba(0,0,0,.92)!important;
}
body #wpt{color:var(--g5-purple)!important}
body #race-wpt{color:#38d6ff!important}
body #race-wpt.is-warn{
  color:#fff3c4!important;
  background:rgba(120,28,12,.92)!important;
  border:1.5px solid #fbbf24!important;
  border-radius:4px!important;
  padding:4px 12px!important;
  box-shadow:0 4px 14px rgba(0,0,0,.78),0 0 12px rgba(251,191,36,.42)!important;
}
body #race-prompt, body #race-prompt span, body #race-prompt kbd, body #race-countdown.is-braking{
  font-family:var(--g5-ui)!important;
}
body #fpsd{font-family:ui-monospace,SFMono-Regular,Consolas,monospace!important;opacity:.88}

/* Dinero: tipografía Pricedown, verde GTA con contorno grueso */
body #money{
  color:var(--g5-money)!important; background:transparent!important;
  border:0!important; box-shadow:none!important; letter-spacing:.03em;
  text-shadow:-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000,0 3px 0 #000,0 4px 8px rgba(0,0,0,.7)!important;
}

/* Estrellas de búsqueda: blancas activas, pulso blanco/azul-rojo al evadir policía */
body #want span{filter:grayscale(1) brightness(.55);transition:filter .2s}
body #want span.on{
  filter:grayscale(1) brightness(2.4) drop-shadow(0 0 3px rgba(255,255,255,.65)) drop-shadow(0 2px 1px #000);
  animation:g5-star 1s steps(2,end) infinite;
}
body #want.evading span.on{
  filter:drop-shadow(0 2px 2px #000);
  animation:wantEvade .9s ease-in-out infinite;
}

/* Barras de vida y armadura: finas, planas, sobre fondo oscuro */
body :has(> #hpb), body :has(> #armb){
  background:rgba(0,0,0,.62)!important; border:1px solid #000!important; border-radius:1px!important;
  box-shadow:0 0 0 1px rgba(255,255,255,.14), inset 0 1px 3px rgba(0,0,0,.8)!important; overflow:hidden;
}
body #hpb, body #armb{border-radius:0!important;box-shadow:inset 0 -2px 0 rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.28)!important}
body #armb{background:linear-gradient(90deg,#3c72ad,#78b0e8)!important}
body #hpv, body #armv{
  font-family:var(--g5-ui)!important; font-weight:800!important; color:var(--g5-white)!important;
  text-shadow:-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000!important;
}
body #arm-row.empty{opacity:.55}
body #hpb.g5-low{animation:g5-low .8s steps(2,end) infinite}

/* Minimapa: marco oscuro de radar */
body #mm{
  border:2px solid #000!important; border-radius:4px!important;
  box-shadow:0 0 0 1px rgba(255,255,255,.3),0 6px 18px rgba(0,0,0,.65), inset 0 0 22px rgba(0,0,0,.55)!important;
}

/* Inventario: casillas de cristal oscuro; la activa se resalta en blanco con texto negro */
body #inv b{
  font-family:var(--g5-ui)!important; background:var(--g5-glass)!important; color:var(--g5-white)!important;
  border:1px solid var(--g5-line)!important; border-radius:2px!important; font-weight:700!important;
  box-shadow:0 2px 8px rgba(0,0,0,.5)!important; text-shadow:0 1px 2px #000!important;
}
body #inv b.inv-on{background:rgba(242,242,242,.94)!important;color:#0a0a0a!important;border-color:#fff!important;text-shadow:none!important}
body #inv b.inv-off{opacity:.8}
body #inv .inv-key{color:var(--g5-yellow)!important;font-weight:800!important}
body #inv b.inv-on .inv-key{color:#7a5a00!important}
body #inv .inv-drop{color:#ff7b7b!important}

/* Mensaje de trabajo: barra con degradé y filo amarillo */
body #job{
  font-family:var(--g5-ui)!important; color:var(--g5-white)!important;
  background:linear-gradient(90deg,rgba(0,0,0,.72),rgba(0,0,0,.38) 70%,rgba(0,0,0,0))!important;
  border:0!important; border-left:3px solid var(--g5-yellow)!important; border-radius:0!important; box-shadow:none!important;
  text-shadow:0 1px 3px #000!important;
}
body #job-l1{color:var(--g5-yellow)!important;font-weight:800!important;text-transform:uppercase;letter-spacing:.05em}
body #job-l2{color:var(--g5-white)!important;font-weight:600!important}

/* Marcador */
body #sc{color:#fff!important;background:var(--g5-glass)!important;border:1px solid var(--g5-line)!important;border-radius:2px!important;text-shadow:0 1px 3px #000!important}

/* Retícula */
body #reticle{scale:.6!important;transform-origin:center center;filter:drop-shadow(0 0 1.5px #000) drop-shadow(0 0 1px #000)}
body #reticle.lock{filter:drop-shadow(0 0 2px #000)}

/* Botones táctiles y joystick: vidrio oscuro con aro blanco fino */
body #bA, body #bB, body #bC, body #bD, body #bW, body #bP, body #bWl, body #bRd, body #bFp, body #bChat, body #bMap, body #pz, body #bMute,
body #bL, body #bR, body #bGas, body #bRev, body #bHb, body #bHn, body #bEx{
  font-family:var(--g5-ui)!important; font-weight:800!important; color:var(--g5-white)!important;
  background:rgba(0,0,0,.46)!important; border:2px solid rgba(255,255,255,.72)!important;
  box-shadow:0 3px 10px rgba(0,0,0,.55), inset 0 0 10px rgba(0,0,0,.35)!important; text-shadow:0 1px 2px #000!important;
}
body #bA:active, body #bB:active, body #bC:active, body #bD:active, body #bW:active, body #bP:active, body #bWl:active, body #bRd:active, body #bFp:active, body #bChat:active, body #bMap:active, body #pz:active,
body #bL:active, body #bL.pressed, body #bR:active, body #bR.pressed,
body #bHb:active, body #bHb.pressed, body #bHn:active, body #bHn.pressed, body #bEx:active{
  background:rgba(242,242,242,.9)!important; color:#000!important; text-shadow:none!important;
}
body #bGas{border-color:rgba(103,179,87,.88)!important}
body #bGas:active, body #bGas.pressed{background:rgba(103,179,87,.88)!important;border-color:#fff!important;color:#081206!important;text-shadow:none!important}
body #bRev{border-color:rgba(224,72,72,.82)!important}
body #bRev:active, body #bRev.pressed, body #bHb.pressed{background:rgba(224,72,72,.88)!important;border-color:#fff!important;color:#fff!important;text-shadow:none!important}
body #bHn.siren-on{border-color:#ff5252!important;background:rgba(224,72,72,.38)!important;box-shadow:0 0 12px rgba(255,82,82,.55)!important}
body #bMute.muted{border-color:var(--g5-red)!important}
body #bWl.wl-off{opacity:.45}
body #js{background:rgba(0,0,0,.28)!important;border:2px solid rgba(255,255,255,.4)!important;box-shadow:inset 0 0 22px rgba(0,0,0,.4)!important}
body #kn{background:rgba(242,242,242,.82)!important;border:2px solid #000!important;box-shadow:0 2px 8px rgba(0,0,0,.6)!important}

/* Diálogos, notificaciones y celular */
body #dlg, body #nt, body #pdlg > div{
  font-family:var(--g5-ui)!important; color:var(--g5-white)!important; background:rgba(0,0,0,.82)!important;
  border:1px solid var(--g5-line)!important; border-left:4px solid var(--g5-yellow)!important; border-radius:2px!important;
  box-shadow:0 10px 30px rgba(0,0,0,.65)!important;
}
body #dlg button, body #nt button, body #pdlg button{
  font-family:var(--g5-ui)!important; font-weight:700!important; text-transform:uppercase; letter-spacing:.06em;
  color:var(--g5-white)!important; background:rgba(255,255,255,.08)!important; border:1px solid var(--g5-line)!important; border-radius:0!important;
}
body #dlg button:hover, body #nt button:hover, body #pdlg button:hover,
body #dlg button:active, body #nt button:active, body #pdlg button:active{background:var(--g5-white)!important;color:#000!important;border-color:#fff!important}
body #ph{
  font-family:var(--g5-ui)!important;
  color:var(--g5-white)!important;
  border:3px solid #0b0e14!important;
  box-shadow:0 0 0 2px rgba(255,255,255,.2),0 16px 44px rgba(0,0,0,.84)!important;
}

/* Tienda */
body #sb{font-family:var(--g5-ui)!important;color:#fff!important;font-weight:600!important;background:rgba(0,0,0,.78)!important;border:1px solid var(--g5-line)!important;border-left:4px solid var(--g5-yellow)!important;border-radius:2px!important;text-shadow:0 1px 2px #000!important}
body #sg > div{
  font-family:var(--g5-ui)!important; color:var(--g5-white)!important; background:var(--g5-glass)!important;
  border:1px solid var(--g5-line)!important; border-radius:2px!important; box-shadow:0 4px 14px rgba(0,0,0,.55)!important;
}
body #sg > div:hover{background:rgba(242,242,242,.94)!important;color:#000!important;text-shadow:none!important}
body #sg > div:hover small{color:#333!important}
body #sg > div.dim{filter:grayscale(.85) brightness(.7)}
body #sg > div .tag{background:var(--g5-red)!important;color:#fff!important;border-radius:0!important;font-weight:800!important;text-transform:uppercase}
body #sg > div small{color:rgba(255,255,255,.72)!important;font-weight:500!important}
body #sg-prev, body #sg-next, body #sx{color:#fff!important;background:rgba(0,0,0,.65)!important;border:1px solid var(--g5-line)!important;border-radius:0!important}
body #sg-prev:hover, body #sg-next:hover, body #sx:hover{background:var(--g5-white)!important;color:#000!important}

/* Menú principal / pausa: oscuro, cinematográfico, selección blanca con texto negro */
body #menu{box-shadow:inset 0 0 180px rgba(0,0,0,.7)!important;font-family:var(--g5-ui)!important}
body #menu.pm{background:rgba(0,0,0,.8)!important}
body #menu-fs-btn{
  font-family:var(--g5-ui)!important;
  font-weight:800!important;
  color:var(--g5-white)!important;
  background:rgba(0,0,0,.58)!important;
  border:2px solid rgba(255,255,255,.72)!important;
  border-radius:3px!important;
  text-shadow:0 1px 2px #000!important;
}
body #menu-fs-btn.fs-on{
  border-color:var(--g5-yellow)!important;
  color:var(--g5-yellow)!important;
  background:rgba(240,200,80,.18)!important;
}
body #menu-fs-btn:active{
  background:rgba(242,242,242,.92)!important;
  color:#0a0a0a!important;
  border-color:#fff!important;
  text-shadow:none!important;
}
body #tt .gt1{color:#fff!important;letter-spacing:.06em;text-transform:uppercase;text-shadow:-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000,0 4px 10px rgba(0,0,0,.7)!important}
body #tt .gt2{
  background:linear-gradient(180deg,#ffffff 0%,#d4d8db 44%,#7b8288 52%,#e8ebed 100%)!important;
  -webkit-background-clip:text!important; background-clip:text!important; color:transparent!important; -webkit-text-fill-color:transparent!important;
  text-shadow:none!important; filter:drop-shadow(2px 0 0 #000) drop-shadow(-2px 0 0 #000) drop-shadow(0 2px 0 #000) drop-shadow(0 -2px 0 #000) drop-shadow(0 6px 10px rgba(0,0,0,.7));
}
body #mb button{
  font-family:var(--g5-ui)!important; font-weight:700!important; letter-spacing:.06em; text-transform:uppercase;
  color:var(--g5-white)!important; background:rgba(0,0,0,.58)!important; border:0!important; border-left:4px solid transparent!important;
  border-radius:0!important; box-shadow:none!important; text-shadow:0 1px 2px #000!important;
}
body #mb button:hover, body #mb button:active, body #mb button:focus-visible{
  background:rgba(242,242,242,.95)!important; color:#0a0a0a!important; border-left-color:var(--g5-yellow)!important; text-shadow:none!important; outline:none;
}
body #mb .rw{font-family:var(--g5-ui)!important;color:var(--g5-white)!important;background:rgba(0,0,0,.5)!important;border:0!important;border-left:4px solid rgba(255,255,255,.2)!important;border-radius:0!important}
body #mb .rw > b{color:var(--g5-white)!important;font-weight:700!important;letter-spacing:.05em;text-transform:uppercase}
body #mb .sg i{font-family:var(--g5-ui)!important;color:var(--g5-white)!important;background:rgba(255,255,255,.08)!important;border:1px solid var(--g5-line)!important;border-radius:0!important;font-style:normal;font-weight:700!important}
body #mb .sg i.on{background:var(--g5-white)!important;color:#000!important;border-color:#fff!important}
body #mb input[type=range]{accent-color:#f2f2f2}
body #snd{font-family:var(--g5-ui)!important;color:rgba(255,255,255,.85)!important;text-shadow:0 1px 3px #000!important}

/* Mapa completo */
body #map-legend{font-family:var(--g5-ui)!important;color:var(--g5-white)!important;background:rgba(0,0,0,.7)!important;border:1px solid var(--g5-line)!important;border-radius:2px!important}
body #mapx{font-family:var(--g5-ui)!important;color:#fff!important;background:rgba(0,0,0,.7)!important;border:1px solid var(--g5-line)!important;border-radius:0!important}
body #fm{border:2px solid #000!important;box-shadow:0 0 0 1px rgba(255,255,255,.3),0 12px 40px rgba(0,0,0,.7)!important}

/* Eliminado: texto estilo "WASTED" */
body #faint-banner span{color:#c0392b!important;text-transform:uppercase;letter-spacing:.08em;text-shadow:-3px -3px 0 #000,3px -3px 0 #000,-3px 3px 0 #000,3px 3px 0 #000,0 6px 16px rgba(0,0,0,.8)!important}

/* Prompt contextual en escritorio ([E] ENTRAR · Casa Familiar / SALIR) */
#ctx-hint{
  display:none; position:fixed; left:50%; bottom:26px; transform:translateX(-50%); z-index:14;
  pointer-events:none; padding:6px 14px; border-radius:3px;
  background:rgba(10,12,16,.84); border:1px solid rgba(255,255,255,.28); border-left:3px solid var(--g5-yellow);
  color:var(--g5-white); font:700 13.5px/1.2 var(--g5-ui); letter-spacing:.05em; text-transform:uppercase;
  text-shadow:0 1px 3px #000; box-shadow:0 4px 14px rgba(0,0,0,.65); white-space:nowrap;
}
body.shopping #ctx-hint, body.is-touch:not(.touch-hide) #ctx-hint{display:none!important}

@media (prefers-reduced-motion:reduce){ body #want span.on, body #want.evading span.on, body #hpb.g5-low{animation:none} body #msg{transition:none} }
`;

function injectGtaTheme() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('gta5-theme');
  if (!st) {
    st = document.createElement('style');
    st.id = 'gta5-theme';
    document.head.appendChild(st);
  }
  if (st.textContent !== GTA5_CSS) st.textContent = GTA5_CSS;
}

export function isMenuVisible() {
  return D.menu && !D.menu.classList.contains('menu-hidden');
}

function showMenuEl(isPause) {
  D.menu.classList.remove('menu-hidden');
  D.menu.classList.toggle('pm', !!isPause);
  D.menu.style.display = 'flex';
}

function hideMenuEl() {
  D.menu.classList.add('menu-hidden');
  D.menu.style.display = 'none';
}

/* ---------- Mensajes con cola FIFO breve ---------- */
function syncNotifPopupState() {
  if (typeof document === 'undefined' || !document.body) return;
  const isOpen = el => !!el && el.style.display !== '' && el.style.display !== 'none';
  setClass(document.body, 'has-notif-popup', isOpen(D.dlg));
}

function showToast(text, dur) {
  _curMsg = text;
  if (text) {
    setText(D.msg, text);
    setClass(D.msg, 'on', true);
  } else {
    setClass(D.msg, 'on', false);
  }
  GameState.runtime.mt = text ? dur : 0;
}

export function say(t) {
  const s = String(t || '').trim();
  if (!s) return;
  if (_curMsg === s && GameState.runtime.mt > 0) {
    GameState.runtime.mt = Math.max(GameState.runtime.mt, 1.8);
    return;
  }
  if (_msgQueue.length && _msgQueue[_msgQueue.length - 1] === s) return;
  if (GameState.runtime.mt <= 0 || !_curMsg) {
    showToast(s, 2.2);
  } else {
    if (_msgQueue.length >= 3) _msgQueue.shift();
    _msgQueue.push(s);
    if (GameState.runtime.mt > 1.5) GameState.runtime.mt = 1.5;
  }
}

/* ---------- Fade, Eliminado y Diálogos ---------- */
export function cancelFade() {
  if (_fRaf) { cancelAnimationFrame(_fRaf); _fRaf = 0; }
  clearTimeout(_fT1);
  clearTimeout(_fT2);
  clearTimeout(_fT3);
  clearTimeout(_fT4);
  _fT1 = _fT2 = _fT3 = _fT4 = null;
  _fainting = false;
  if (GameState.time) {
    GameState.time.targetScale = 1;
    GameState.time.scale = 1;
  }
  if (D.fade) {
    D.fade.classList.remove('faint-black', 'faint-out');
    D.fade.style.opacity = 0;
  }
  if (D.faintBanner) {
    D.faintBanner.classList.remove('on', 'is-active', 'phase-gray', 'phase-black', 'phase-out');
  }
  GameState.G.busy = 0;
}

export function fade(fn) {
  cancelFade();
  D.fade.style.opacity = 1;
  GameState.G.busy = 1;
  _fT1 = setTimeout(() => {
    _fT1 = null;
    if (fn) fn();
    D.fade.style.opacity = 0;
    GraphicsController.markDirty();
    _fT2 = setTimeout(() => {
      _fT2 = null;
      GameState.G.busy = 0;
    }, 520);
  }, 560);
}

function triggerFaintTransition(respawnCb) {
  if (_fainting) return;
  cancelFade();
  _fainting = true;
  clearInputs();
  GameState.G.busy = 1;

  /* Fase 1 (~0.9 s entrada + ~1.4 s espera): gris transparente + desaturación + "ELIMINADO" + cámara lenta */
  if (GameState.time) GameState.time.targetScale = 0.24;
  snd('wasted');
  if (D.faintBanner) {
    D.faintBanner.classList.add('is-active');
    void D.faintBanner.offsetWidth;
    _fRaf = requestAnimationFrame(() => {
      _fRaf = 0;
      if (_fainting && D.faintBanner) D.faintBanner.classList.add('phase-gray');
    });
  }

  /* Fase 2 (a los 2.3 s): transición suave de 1.0 s al fondo negro sólido manteniendo "ELIMINADO" */
  _fT1 = setTimeout(() => {
    _fT1 = null;
    if (GameState.time) GameState.time.targetScale = 1;
    if (D.fade) {
      D.fade.classList.remove('faint-out');
      D.fade.classList.add('faint-black');
      void D.fade.offsetWidth;
      D.fade.style.opacity = 1;
    }
    if (D.faintBanner) {
      D.faintBanner.classList.remove('phase-gray');
      D.faintBanner.classList.add('phase-black');
    }

    /* Respawn oculto detrás del fondo negro sólido (300 ms después de completarse el negro) */
    _fT2 = setTimeout(() => {
      _fT2 = null;
      if (typeof respawnCb === 'function') respawnCb();
      GraphicsController.markDirty();

      /* Salida suave (~0.7 s) tras completar ~1.0 s en negro */
      _fT3 = setTimeout(() => {
        _fT3 = null;
        if (D.fade) {
          D.fade.classList.remove('faint-black');
          D.fade.classList.add('faint-out');
          void D.fade.offsetWidth;
          D.fade.style.opacity = 0;
        }
        if (D.faintBanner) {
          D.faintBanner.classList.remove('phase-black');
          D.faintBanner.classList.add('phase-out');
        }

        _fT4 = setTimeout(() => {
          _fT4 = null;
          if (D.fade) D.fade.classList.remove('faint-black', 'faint-out');
          if (D.faintBanner) {
            D.faintBanner.classList.remove('is-active', 'phase-gray', 'phase-black', 'phase-out');
          }
          if (GameState.time) {
            GameState.time.targetScale = 1;
            GameState.time.scale = 1;
          }
          _fainting = false;
          GameState.G.busy = 0;
        }, 720);
      }, 700);
    }, 1300);
  }, 2300);
}

function triggerDamageOverlay(amount) {
  const boost = 0.45 + Math.min(0.55, (Number(amount) || 12) / 38);
  dmgFlash = Math.min(1, Math.max(dmgFlash, boost));
  setOpacity(D.dmgFx, dmgFlash.toFixed(2));
}

export function dlg(html, buttons) {
  const d = D.dlg;
  d.innerHTML = '<p>' + html + '</p>';
  GameState.G.busy = 1;
  buttons.forEach(([label, fn]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      playClick();
      d.style.display = 'none';
      syncNotifPopupState();
      GameState.G.busy = 0;
      if (fn) fn();
    };
    d.appendChild(b);
  });
  d.style.display = 'block';
  syncNotifPopupState();
}

/* ---------- Pointer Lock (Desktop) ---------- */
function canLockPointer() {
  const { G, SH, runtime } = GameState;
  return !isTouchUIActive() && G.started && !G.paused && !G.busy && !SH.open && !runtime.mOpen && !runtime.phO && !_mpChatOpen && !_mpPanelOpen && !GameState.hooks?.isOffroadMenuOpen?.();
}

function lockPointer() {
  if (!canLockPointer() || !D.c || document.pointerLockElement === D.c) return;
  try {
    const p = D.c.requestPointerLock?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) {}
}

function unlockPointer() {
  if (document.pointerLockElement) {
    try { document.exitPointerLock?.(); } catch (_) {}
  }
}

const _drvHoldResets = [];
function resetDrvHoldBtns() {
  for (let i = 0; i < _drvHoldResets.length; i++) _drvHoldResets[i]();
}

/* ---------- Inputs ---------- */
export function clearInputs() {
  unlockPointer();
  const inp = GameState.input;
  for (const k in inp.keys) inp.keys[k] = 0;
  inp.run = 0;
  inp.jx = 0;
  inp.jy = 0;
  inp.did = null;
  inp.jid = null;
  inp.aiming = 0;
  inp.firing = 0;
  inp.handbrake = 0;
  inp.drift = 0;
  inp.wheelie = 0;
  inp.horn = 0;
  inp.vehLeft = 0;
  inp.vehRight = 0;
  inp.vehGas = 0;
  inp.vehRev = 0;
  setClass(D.bDr, 'on', false);
  resetDrvHoldBtns();
  if (D.kn) D.kn.style.transform = '';
}

/* ---------- Ciclo de armas (sin 'cel' en #bW / KeyQ) ---------- */
function cycleWeaponSafe() {
  const { P, runtime } = GameState;
  const list = ['fist'];
  if (P.bat) list.push('bate');
  if (P.inv && P.inv.palanca > 0) list.push('palanca');
  for (const k in P.guns) if (P.guns[k]) list.push(k);
  if (list.length <= 1) {
    if (P.hold !== 'fist' || P.cur) {
      P.hold = 'fist';
      P.cur = null;
    }
    say('🎒 Sin armas');
    return;
  }
  const idx = list.indexOf(P.hold);
  const next = list[(idx + 1) % list.length];
  P.hold = next;
  P.cur = GUN[next] ? next : null;
  runtime.eqT = 0.4;
  playClick();
  say('🎒 ' + ({ fist: 'Puños', bate: 'Bate', palanca: '🚬 Palanca' }[next] || GUN[next].n));
}
void cycWeapon; /* preserva import compatible */

/* ---------- Radio toggle compartido (#bRd y KeyR) ---------- */
function cycleRadioAction() {
  const { G, P, PR, SH, runtime } = GameState;
  if (G.paused || G.busy || runtime.mOpen || SH.open) return;
  if (P.veh && !P.veh.bike) {
    runtime.radio = runtime.radio > 0 ? 0 : 1;
    const live = getRadioClockState();
    say('📻 ' + (runtime.radio > 0 ? 'En vivo: ' + live.track.n : 'Apagada'));
    playClick();
  } else if (ownsPortableRadio()) {
    PR.st = PR.st > 0 ? 0 : 1;
    const live = getRadioClockState();
    say('📻 ' + (PR.st > 0 ? 'En vivo: ' + live.track.n : 'Apagada'));
    playClick();
  } else {
    say('📻 Necesitás un auto o radio portátil');
  }
}

/* ---------- Primera persona toggle compartido (#bFp y KeyV) ---------- */
function toggleFirstPersonAction() {
  const { G, input, SH, runtime } = GameState;
  if (G.paused || G.busy || runtime.mOpen || SH.open) return;
  input.fp = input.fp ? 0 : 1;
  playClick();
  say(input.fp ? '👁️ Primera persona' : '🎥 Tercera persona');
}

/* ---------- Tiendas (atenuación de ítems + flechas scroll #sg) ---------- */
function getShopItemStatus(k) {
  const P = GameState.P;
  const t = ITEMS[k];
  if (!t) return { disabled: true, tag: '' };
  if (t.dealershipCar) {
    if (GameState.dealership?.owned?.[t.dealershipCar]) return { disabled: true, tag: 'Comprado' };
    if (P.money < t.p) return { disabled: true, tag: 'Sin $' };
    return { disabled: false, tag: '' };
  }
  if (t.gun && P.guns[t.gun]) return { disabled: true, tag: 'Ya tenés' };
  if (t.eq) {
    if (k === 'bate' && P.bat) return { disabled: true, tag: 'Ya tenés' };
    if (k === 'chal' && P.arm >= 50) return { disabled: true, tag: 'Máx' };
    if (P.money < t.p) return { disabled: true, tag: 'Sin $' };
    return { disabled: false, tag: '' };
  }
  if ((k === 'radio' || k === 'radioU') && ownsPortableRadio()) return { disabled: true, tag: 'Ya tenés' };
  if ((k === 'lint' || k === 'lintU') && ownsFlashlight()) return { disabled: true, tag: 'Ya tenés' };
  if (t.keep && P.inv[k] > 0) return { disabled: true, tag: 'Ya tenés' };
  if (P.inv[k] >= 9 || (t.max && P.inv[k] >= t.max)) return { disabled: true, tag: 'Máx' };
  if (!(P.inv[k] > 0) && isInvFull()) return { disabled: true, tag: 'Lleno' };
  if (P.money < t.p) return { disabled: true, tag: 'Sin $' };
  return { disabled: false, tag: '' };
}

function updateShopScrollNav() {
  if (!D.sg || !D.sgPrev || !D.sgNext) return;
  const maxScroll = D.sg.scrollWidth - D.sg.clientWidth;
  if (maxScroll <= 8) {
    setDisplay(D.sgPrev, 'none');
    setDisplay(D.sgNext, 'none');
    return;
  }
  setDisplay(D.sgPrev, D.sg.scrollLeft > 4 ? 'flex' : 'none');
  setDisplay(D.sgNext, D.sg.scrollLeft < maxScroll - 4 ? 'flex' : 'none');
}

function refreshShopCards() {
  for (let i = 0; i < shopCardRefs.length; i++) {
    const { k, el, tagEl } = shopCardRefs[i];
    const st = getShopItemStatus(k);
    el.classList.toggle('dim', st.disabled);
    if (st.tag) {
      tagEl.textContent = st.tag;
      tagEl.style.display = 'inline-block';
    } else {
      tagEl.style.display = 'none';
    }
  }
  updateShopScrollNav();
}

export function openShop(s) {
  const { SH, runtime } = GameState;
  clearInputs();
  SH.s = s; SH.open = 1; SH.pop = 0; SH.ti = 0; SH.cd = 0; SH.cards = 0; SH.txt = pick(s.hi);
  document.body.classList.add('shopping');
  D.shop.style.display = 'block';
  D.sb.style.opacity = 0;
  setText(D.sb, '');
  D.sg.innerHTML = '';
  shopCardRefs.length = 0;
  updateShopScrollNav();
  if (runtime.pm) runtime.pm.visible = false;
  if (s.npc && !s.always) { s.npc.visible = true; s.npc.scale.setScalar(0.01); }
}

export function closeShop() {
  const { P, SH, runtime } = GameState;
  SH.open = 0;
  D.sb.style.opacity = 0;
  D.sg.innerHTML = '';
  shopCardRefs.length = 0;
  updateShopScrollNav();
  document.body.classList.remove('shopping');
  if (runtime.pm) runtime.pm.visible = !P.veh && !GameState.input.fp;
}

function mkCards() {
  const s = GameState.SH.s;
  if (!s) return;
  shopCardRefs.length = 0;
  D.sg.innerHTML = '';
  s.items.forEach((k, i) => {
    const t = ITEMS[k];
    if (!t) return;
    const d = document.createElement('div');
    const tagEl = document.createElement('span');
    tagEl.className = 'tag';
    tagEl.style.display = 'none';
    const em = document.createElement('em');
    em.textContent = t.e;
    const nm = document.createTextNode(t.n);
    const sm = document.createElement('small');
    sm.textContent = t.d;
    const pr = document.createTextNode('$' + t.p);
    d.append(tagEl, em, nm, sm, pr);
    d.onclick = () => {
      playClick();
      buy(k);
    };
    D.sg.appendChild(d);
    shopCardRefs.push({ k, el: d, tagEl });
    setTimeout(() => d.classList.add('on'), 30 + i * 80);
  });
  refreshShopCards();
  requestAnimationFrame(updateShopScrollNav);
}

export function buy(k) {
  const { P, SH } = GameState;
  const t = ITEMS[k];
  if (!t) return;
  const f = m => { SH.txt = m; SH.ti = 0; refreshShopCards(); };

  /* Autos de la Concesionaria Mercedes */
  if (t.dealershipCar) {
    const ck = t.dealershipCar;
    if (GameState.dealership?.owned?.[ck]) return f('Ya compraste este vehículo.');
    if (P.money < t.p) return f('No te alcanza la plata ($' + t.p.toLocaleString() + ').');
    P.money -= t.p;
    GameState.dealership.owned[ck] = 1;
    GameState.hooks?.lowerDealershipPad?.(ck);
    snd('cash');
    snd('hydraulic');
    say('🔑 ¡Compraste ' + t.n + '! Bajando cilindro...');
    return f('¡Felicitaciones! Ya estamos bajando tu ' + t.n + ' al piso.');
  }

  /* Armas y munición */
  if (t.gun || t.ammo) {
    if (t.gun && P.guns[t.gun]) return f('Ya tenés esta arma. Comprá munición.');
    if (P.money < t.p) return f('Uy, no te alcanza la plata, che.');
    P.money -= t.p;
    if (t.gun) { P.guns[t.gun] = 1; P.cur = t.gun; P.hold = t.gun; P.ammo += 30; }
    else P.ammo += t.ammo;
    snd('cash');
    return f('¡Buena elección! Usala con cuidado.');
  }

  /* Equipamiento (bate, chaleco) */
  if (t.eq) {
    if (k === 'bate' && P.bat) return f('Ya tenés el bate.');
    if (k === 'chal' && P.arm >= 50) return f('Ya tenés puesto el chaleco.');
    if (P.money < t.p) return f('Uy, no te alcanza la plata, che.');
    P.money -= t.p;
    if (k === 'bate') P.bat = 1; else P.arm = 50;
    snd('cash');
    return f(pick(['¡Gracias, vecino! 👍', 'Todo bien, cuidate.', 'Dale, que lo disfrutes.']));
  }

  /* Ítems de inventario */
  if ((k === 'radio' || k === 'radioU') && ownsPortableRadio()) return f('Ya tenés una radio portátil.');
  if ((k === 'lint' || k === 'lintU') && ownsFlashlight()) return f('Ya tenés una linterna.');
  if (t.keep && P.inv[k] > 0) return f('Ya tenés uno, no necesitás otro.');
  if (!(P.inv[k] > 0) && isInvFull()) return f('🎒 Inventario lleno (máx. 5 espacios). Usá o soltá algo primero.');
  if (P.inv[k] >= 9) return f('No te caben más de 9 de esos.');
  if (t.max && P.inv[k] >= t.max) return f('Es para consumo propio, no te llevo más de ' + t.max + '.');
  if (P.money < t.p) return f('Uy, no te alcanza la plata, che.');

  P.money -= t.p;
  P.inv[k]++;
  snd('cash');
  f(pick(['¡Gracias, vecino! 👍', 'Todo bien, cuidate.', 'Dale, que lo disfrutes.']));
}

function promptDropKeepItem(k) {
  const { G, P, LIGHT, PR, runtime } = GameState;
  if (G.paused || G.busy || runtime.mOpen) return;
  const t = ITEMS[k];
  if (!t || !t.keep || !(P.inv[k] > 0)) return;
  playClick();
  dlg('¿Soltar <b>' + t.e + ' ' + t.n + '</b>?<br>Vas a liberar un espacio de tu mochila.', [
    ['Soltar', () => {
      P.inv[k] = 0;
      if (t.special === 'lint' && !ownsFlashlight()) LIGHT.on = 0;
      if (t.special === 'radio' && !ownsPortableRadio()) PR.st = 0;
      say('🗑 Soltaste ' + t.n);
    }],
    ['Cancelar']
  ]);
}

function useItem(k) {
  const { G, P, LIGHT, PR, runtime } = GameState;
  if (G.paused || G.busy || runtime.mOpen) return;
  const t = ITEMS[k];
  if (!t || !(P.inv[k] > 0)) return;
  if (t.equipHold === 'palanca') {
    if (P.hold === 'palanca') {
      P.hold = 'fist';
      P.cur = null;
      say('🎒 Guardaste la Palanca');
    } else {
      P.hold = 'palanca';
      P.cur = null;
      runtime.eqT = 0.4;
      say('🚬 Palanca equipada · clic para fumar');
    }
    playClick();
    return;
  }
  if (!t.keep) P.inv[k]--;
  if (t.hp) P.hp = cl(P.hp + t.hp, 1, 100);
  if (t.fx) P.fx = t.fx;
  if (t.sp) P.sp = t.sp;
  if (t.special === 'radio') {
    if (ownsPortableRadio()) {
      PR.st = PR.st > 0 ? 0 : 1;
      const live = getRadioClockState();
      say('📻 ' + (PR.st > 0 ? 'En vivo: ' + live.track.n : 'Apagada'));
    }
  } else if (t.special === 'lint') {
    LIGHT.on = LIGHT.on ? 0 : 1;
    say(LIGHT.on ? '🔦 Linterna prendida' : '🔦 Linterna apagada');
  } else if (t.special === 'campera') {
    P.arm = Math.min(50, (P.arm || 0) + 30);
  } else if (t.special === 'remN') {
    shirt(0xffffff);
  } else if (t.special === 'remP') {
    shirt(0xffd600);
  } else if (t.special === 'cuotaPaper') {
    openCuotaModal();
    playClick();
    return;
  }
  if (t.m) say(t.m);
  else if (!t.special) say('+Vida');
  playClick();
}

/* ---------- Plan de Cuotas iPhone 19 + Modal Boleta de Pago ---------- */
let _cuotaModalEl = null;

function payNextCuota(source) {
  const { P, G, debt } = GameState;
  if (!debt || !debt.active) {
    say('No tenés cuotas pendientes.');
    return false;
  }
  if (debt.paidCuotas >= debt.totalCuotas) {
    say('¡Ya pagaste las 12 cuotas del iPhone 19!');
    return false;
  }
  const amt = debt.cuotaAmount || 7000;
  if (source === 'bank') {
    if ((P.bank | 0) < amt) {
      say('Saldo insuficiente en MyMoney (necesitás ' + fmtMoney(amt) + ')');
      return false;
    }
    P.bank = (P.bank | 0) - amt;
    pushBankTx('out', 'Cuota ' + (debt.paidCuotas + 1) + '/' + debt.totalCuotas + ' iPhone 19', amt);
  } else {
    if ((P.money | 0) < amt) {
      say('No tenés suficiente efectivo (necesitás ' + fmtMoney(amt) + ')');
      return false;
    }
    P.money = (P.money | 0) - amt;
  }
  debt.paidCuotas++;
  try { snd('cash'); } catch (_) {}
  if (G.slot != null) saveSlot(G.slot);
  if (debt.paidCuotas >= debt.totalCuotas) {
    say('🎉 ¡Pagaste las 12 cuotas del iPhone 19! Ya sos libre de deuda.');
    sms('Financiera Casabó', '✅ Plan iPhone 19 cancelado (12/12 cuotas). El cobrador ya no te va a buscar. ¡Disfrutalo!');
  } else {
    say('✅ Cuota ' + debt.paidCuotas + '/' + debt.totalCuotas + ' pagada (' + fmtMoney(amt) + ')');
  }
  if (_cuotaModalEl && _cuotaModalEl.classList.contains('on')) renderCuotaModal();
  if (GameState.runtime.phO) phDraw();
  return true;
}

function renderCuotaModal() {
  if (!_cuotaModalEl) return;
  const { P, debt } = GameState;
  const paid = Math.max(0, debt.paidCuotas | 0);
  const total = debt.totalCuotas || 12;
  const amt = debt.cuotaAmount || 7000;
  const rem = Math.max(0, total - paid);
  const done = rem === 0;
  const nextNum = Math.min(total, paid + 1);
  const pct = Math.round((paid / total) * 100);
  const canCash = !done && (P.money | 0) >= amt;
  const canBank = !done && (P.bank | 0) >= amt;

  _cuotaModalEl.innerHTML =
    '<div class="cuota-paper">' +
      '<div class="cuota-paper-hdr">' +
        '<div><h3>BOLETA DE PAGO</h3><small>FINANCIERA CASABÓ S.A. · PLAN CUOTAS</small></div>' +
        '<span class="cuota-stamp' + (done ? ' paid' : '') + '">' + (done ? 'PAGADO' : 'PENDIENTE') + '</span>' +
      '</div>' +
      '<div class="cuota-row"><span>Producto</span><b>📱 ' + (debt.item || 'iPhone 19') + '</b></div>' +
      '<div class="cuota-row"><span>Plan</span><b>' + total + ' cuotas de ' + fmtMoney(amt) + '</b></div>' +
      '<div class="cuota-row"><span>Cuota actual</span><b>' + (done ? 'Todas pagas (12/12)' : 'Cuota ' + nextNum + ' de ' + total) + '</b></div>' +
      '<div class="cuota-row"><span>Restante total</span><b>' + fmtMoney(rem * amt) + '</b></div>' +
      '<div class="cuota-amt' + (done ? ' paid' : '') + '">' +
        '<div style="font-size:11.5px;text-transform:uppercase;color:#555">' + (done ? 'Deuda saldada' : 'Monto de cuota ' + nextNum) + '</div>' +
        '<div class="big">' + (done ? '¡LIBRE!' : fmtMoney(amt)) + '</div>' +
        '<div class="cuota-prog"><i style="width:' + pct + '%"></i></div>' +
        '<small style="color:#444">' + paid + ' / ' + total + ' cuotas pagadas (' + pct + '%)</small>' +
      '</div>' +
      '<div class="cuota-actions">' +
        (done ? '' :
          '<button type="button" class="pay-cash" data-cuota="cash"' + (canCash ? '' : ' disabled') + '>💵 Pagar Efectivo</button>' +
          '<button type="button" class="pay-bank" data-cuota="bank"' + (canBank ? '' : ' disabled') + '>🏦 Pagar MyMoney</button>'
        ) +
        '<button type="button" class="close-btn" data-cuota="close">Guardar papel</button>' +
      '</div>' +
    '</div>';
}

function closeCuotaModal() {
  if (!_cuotaModalEl) return;
  _cuotaModalEl.classList.remove('on');
}

function openCuotaModal() {
  if (!_cuotaModalEl) {
    const el = document.createElement('div');
    el.id = 'cuota-modal';
    el.addEventListener('click', e => {
      if (e.target === el) { closeCuotaModal(); return; }
      const btn = e.target && e.target.closest ? e.target.closest('[data-cuota]') : null;
      if (!btn) return;
      const act = btn.dataset.cuota;
      playClick();
      if (act === 'close') closeCuotaModal();
      else if (act === 'cash') payNextCuota('cash');
      else if (act === 'bank') payNextCuota('bank');
    });
    document.body.appendChild(el);
    _cuotaModalEl = el;
  }
  unlockPointer();
  renderCuotaModal();
  _cuotaModalEl.classList.add('on');
}

/* ---------- Celular ---------- */
function formatGameClock() {
  const totalMins = (GameState.time.T * 60) | 0;
  const hh = String((totalMins / 60) | 0).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  return hh + ':' + mm;
}

function fmtMoney(n) {
  return '$' + Math.max(0, Math.floor(Number(n) || 0)).toLocaleString('es-UY');
}

function pushBankTx(type, label, amt) {
  const P = GameState.P;
  if (!Array.isArray(P.bankTx)) P.bankTx = [];
  P.bankTx.push({ type, label, amt: amt | 0, t: formatGameClock() });
  if (P.bankTx.length > 20) P.bankTx.shift();
}

function bankDeposit(rawAmt) {
  const P = GameState.P;
  const amt = Math.floor(Number(rawAmt));
  if (!Number.isFinite(amt) || amt <= 0) { say('Ingresá un monto válido'); return false; }
  if (P.money < amt) { say('No tenés suficiente efectivo'); return false; }
  P.money -= amt;
  P.bank = (P.bank | 0) + amt;
  pM = P.money;
  spawnMoneyDelta(-amt);
  pushBankTx('in', 'Depósito en efectivo', amt);
  snd('cash');
  say('🏦 Depositaste ' + fmtMoney(amt) + ' en MyMoney');
  return true;
}

function bankWithdraw(rawAmt) {
  const P = GameState.P;
  const amt = Math.floor(Number(rawAmt));
  if (!Number.isFinite(amt) || amt <= 0) { say('Ingresá un monto válido'); return false; }
  if ((P.bank | 0) < amt) { say('Saldo insuficiente en MyMoney'); return false; }
  P.bank = (P.bank | 0) - amt;
  P.money += amt;
  pM = P.money;
  spawnMoneyDelta(amt);
  pushBankTx('out', 'Retiro a efectivo', amt);
  snd('cash');
  say('💵 Retiraste ' + fmtMoney(amt) + ' de MyMoney');
  return true;
}

export function sms(f, t) {
  const txt = t != null ? String(t).trim() : '';
  if (!txt) return;
  const sender = f != null ? String(f).trim() : '';
  say(sender ? (sender + ': ' + txt) : txt);
}

function nextMatchStr() {
  const T = GameState.time.T;
  if (isMatchDay() && T < 17) return 'Hoy 17:00 · Nacional vs Peñarol';
  if (isMatchDay() && T < 18.5) return '¡Se juega ahora!';
  return 'En ' + (MEV - GameState.time.dayN % MEV) + ' día(s) a las 17:00';
}

function getQuickGpsPlaces() {
  const base = dedupeLandmarks(GameState.world.LM || []);
  const home = GameState.home;
  const gian = GameState.runtime.gianNpc;
  const alexandro = GameState.runtime.alexandroNpc;
  const portugal = GameState.runtime.portugalNpc;
  const prefix = [];
  if (home && home.assigned) prefix.push({ x: home.x, z: home.z, n: '🏠 Mi Casa' });
  if (gian) prefix.push({ x: gian.x, z: gian.z, n: '🧑 Gian' });
  if (alexandro) prefix.push({ x: alexandro.x, z: alexandro.z, n: '🧑 Alexandro' });
  if (portugal) prefix.push({ x: portugal.x, z: portugal.z, n: '⚽ Renziñho' });
  return prefix.length ? prefix.concat(base) : base;
}

function phDraw() {
  const { G, P, PR, runtime } = GameState;
  const JB = runtime.JB;
  const clk = formatGameClock();
  const dayStr = DN[currentWeekday()] || 'Dom';
  const bankBal = P.bank | 0;
  const cashBal = P.money | 0;

  const body = [];
  if (phv === 'home') {
      const bb = getBuberState();
      const debtRem = (GameState.debt && GameState.debt.active)
        ? Math.max(0, (GameState.debt.totalCuotas || 12) - (GameState.debt.paidCuotas | 0))
        : 0;
      body.push(
      '<div class="ph-hero">' +
        '<div class="ph-hero-meta">' +
          '<div class="ph-hero-time">' + clk + '</div>' +
          '<div class="ph-hero-sub">' + dayStr + ' · ' + _lastZoneName + '</div>' +
        '</div>' +
        '<div class="ph-hero-bal">' +
          '<span class="cash">💵 ' + fmtMoney(cashBal) + '</span>' +
          '<span class="bank">🏦 ' + fmtMoney(bankBal) + '</span>' +
        '</div>' +
      '</div>',
      '<div class="ph-grid">' +
        '<button type="button" class="ph-tile" data-a="buber"><span class="ph-ico c-buber">🚗' + (bb.active ? '<i class="ph-badge green">●</i>' : '') + '</span><span class="ph-tile-lbl">Buber</span></button>' +
        '<button type="button" class="ph-tile" data-a="m"><span class="ph-ico c-msg">📨</span><span class="ph-tile-lbl">Mensajes</span></button>' +
        '<button type="button" class="ph-tile" data-a="b"><span class="ph-ico c-bank">🏦</span><span class="ph-tile-lbl">MyMoney</span></button>' +
        '<button type="button" class="ph-tile" data-a="iphone"><span class="ph-ico c-iphone">📱' + (debtRem > 0 ? '<i class="ph-badge">' + debtRem + '</i>' : '') + '</span><span class="ph-tile-lbl">iPhone 19</span></button>' +
        '<button type="button" class="ph-tile" data-a="contacts"><span class="ph-ico c-call">📞</span><span class="ph-tile-lbl">Contactos</span></button>' +
        '<button type="button" class="ph-tile" data-a="j"><span class="ph-ico c-job">💼' + (JB ? '<i class="ph-badge">!</i>' : '') + '</span><span class="ph-tile-lbl">Trabajos</span></button>' +
        '<button type="button" class="ph-tile" data-a="gps"><span class="ph-ico c-gps">🗺️</span><span class="ph-tile-lbl">GPS</span></button>' +
        '<button type="button" class="ph-tile" data-a="f"><span class="ph-ico c-foot">⚽</span><span class="ph-tile-lbl">Partido</span></button>' +
        '<button type="button" class="ph-tile" data-a="rad"><span class="ph-ico c-rad">📻</span><span class="ph-tile-lbl">Radio</span></button>' +
        '<button type="button" class="ph-tile" data-a="info"><span class="ph-ico c-info">📊</span><span class="ph-tile-lbl">Estado</span></button>' +
      '</div>'
    );
  } else if (phv === 'buber') {
    const bb = getBuberState();
    const ratingStr = bb.ratingCount > 0 ? (bb.ratingSum / bb.ratingCount).toFixed(1) : '5.0';
    const validCar = isValidBuberVeh(P.veh);
    body.push(
      '<div class="ph-appbar"><b>🚗 Buber Driver</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>',
      '<div class="buber-hero">' +
        '<div class="buber-hero-top"><span>MODO CONDUCTOR</span><span class="buber-pill' + (bb.active ? ' on' : '') + '">' + (bb.active ? '● ACTIVO' : '○ INACTIVO') + '</span></div>' +
        '<div class="buber-stats">' +
          '<div class="buber-stat"><b>★ ' + ratingStr + '</b><small>Rating</small></div>' +
          '<div class="buber-stat"><b>' + bb.trips + '</b><small>Viajes</small></div>' +
          '<div class="buber-stat"><b>' + fmtMoney(bb.earnings) + '</b><small>Ganado</small></div>' +
        '</div>' +
      '</div>',
      '<button type="button" class="buber-toggle ' + (bb.active ? 'stop' : 'go') + '" data-a="buber:toggle">' +
        (bb.active ? '⏹ Desconectarse de Buber' : '▶ Ponerse Activo en Buber') +
      '</button>'
    );
    if (bb.ride) {
      const stTxt = bb.phase === 'pickup' ? 'Yendo a buscar al pasajero'
        : bb.phase === 'boarding' ? 'Pasajero subiendo al auto'
        : bb.phase === 'dropoff' ? 'En viaje hacia el destino'
        : 'Pasajero bajando';
      body.push(
        '<div class="ph-card"><b>Viaje en curso</b><br>👤 ' + bb.ride.name + '<br>📍 ' + bb.ride.fromName + ' → ' + bb.ride.toName + '<br><small style="color:#34d399">' + stTxt + '</small></div>',
        '<button type="button" class="ph-list-btn danger" data-a="buber:cancel"><span>✖ Cancelar viaje actual</span></button>'
      );
    } else if (bb.offer) {
      body.push(
        '<div class="ph-card"><b>Nuevo pedido de ' + bb.offer.name + '</b><br>📍 ' + bb.offer.fromName + ' → ' + bb.offer.toName + '<br>💵 Est. ~' + fmtMoney(bb.offer.estPay) + ' (' + bb.offer.distM + 'm)</div>',
        '<button type="button" class="ph-list-btn" data-a="buber:accept"><span>✔ Aceptar viaje</span><small>[Y]</small></button>',
        '<button type="button" class="ph-list-btn danger" data-a="buber:reject"><span>✖ Rechazar</span><small>[N]</small></button>'
      );
    } else if (!bb.active) {
      body.push('<div class="ph-card">Ponete <b>Activo</b> y manejá cualquier auto para recibir pedidos de pasajeros en la esquina inferior derecha.</div>');
    } else if (!validCar) {
      body.push('<div class="ph-card">⚠️ <b>Subite a un auto</b> (sin motos, bicis, patrulla ni ómnibus) para empezar a recibir pedidos.</div>');
    } else {
      body.push('<div class="ph-card">🟢 <b>Buscando pasajeros...</b><br>Cuando entre un pedido te aparece abajo a la derecha (aceptás con <b>Y</b> o clic).</div>');
    }
  } else if (phv === 'b') {
    const isDep = mmTab === 'dep';
    const isWd = mmTab === 'wd';
    const isTx = mmTab === 'tx';
    body.push(
      '<div class="ph-appbar"><b>🏦 MyMoney</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>',
      '<div class="mm-card">' +
        '<div class="mm-card-top"><span>BANCO ONLINE</span><span>● ACTIVA</span></div>' +
        '<div class="mm-bal">' + fmtMoney(bankBal) + '</div>' +
        '<div class="mm-sub"><span>Efectivo: ' + fmtMoney(cashBal) + '</span><span>+2% / día</span></div>' +
        '<div class="mm-shield">🛡️ Protegido si te eliminan</div>' +
      '</div>',
      '<div class="mm-tabs">' +
        '<button type="button" class="mm-tab' + (isDep ? ' on' : '') + '" data-a="btab:dep">Depositar</button>' +
        '<button type="button" class="mm-tab' + (isWd ? ' on' : '') + '" data-a="btab:wd">Retirar</button>' +
        '<button type="button" class="mm-tab' + (isTx ? ' on' : '') + '" data-a="btab:tx">Historial</button>' +
      '</div>'
    );
    if (isDep) {
      body.push(
        '<div class="mm-quick">' +
          '<button type="button" class="mm-qbtn" data-a="bdep:50">+$50</button>' +
          '<button type="button" class="mm-qbtn" data-a="bdep:100">+$100</button>' +
          '<button type="button" class="mm-qbtn" data-a="bdep:500">+$500</button>' +
          '<button type="button" class="mm-qbtn" data-a="bdep:1000">+$1000</button>' +
          '<button type="button" class="mm-qbtn" data-a="bdep:half">50%</button>' +
          '<button type="button" class="mm-qbtn" data-a="bdep:all">Todo</button>' +
        '</div>',
        '<div class="mm-custom">' +
          '<input id="mm-amt" type="number" min="1" step="1" inputmode="numeric" placeholder="Otro monto...">' +
          '<button type="button" data-a="bdep:custom">Enviar</button>' +
        '</div>'
      );
    } else if (isWd) {
      body.push(
        '<div class="mm-quick">' +
          '<button type="button" class="mm-qbtn wd" data-a="bwd:50">-$50</button>' +
          '<button type="button" class="mm-qbtn wd" data-a="bwd:100">-$100</button>' +
          '<button type="button" class="mm-qbtn wd" data-a="bwd:500">-$500</button>' +
          '<button type="button" class="mm-qbtn wd" data-a="bwd:1000">-$1000</button>' +
          '<button type="button" class="mm-qbtn wd" data-a="bwd:half">50%</button>' +
          '<button type="button" class="mm-qbtn wd" data-a="bwd:all">Todo</button>' +
        '</div>',
        '<div class="mm-custom">' +
          '<input id="mm-amt" type="number" min="1" step="1" inputmode="numeric" placeholder="Otro monto...">' +
          '<button type="button" class="wd" data-a="bwd:custom">Sacar</button>' +
        '</div>'
      );
    } else {
      const txs = Array.isArray(P.bankTx) ? P.bankTx.slice(-10).reverse() : [];
      if (!txs.length) {
        body.push('<div class="ph-card">Sin movimientos todavía. Depositá efectivo para resguardar tu plata.</div>');
      } else {
        txs.forEach(tx => {
          const isIn = tx.type === 'in';
          body.push(
            '<div class="mm-tx">' +
              '<div class="mm-tx-l"><b>' + tx.label + '</b><small>' + (tx.t || '--:--') + '</small></div>' +
              '<span class="mm-tx-amt ' + (isIn ? 'in' : 'out') + '">' + (isIn ? '+' : '-') + fmtMoney(tx.amt) + '</span>' +
            '</div>'
          );
        });
      }
    }
  } else if (phv === 'm') {
    body.push('<div class="ph-appbar"><b>📨 Mensajes</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>');
    const allowed = isNpcCallAllowed();
    if (!allowed) {
      body.push('<div class="ph-card">⚠️ En multijugador, solo el <b>host</b> puede llamar a los NPCs únicos.</div>');
    }
    const list = getUniqueNpcCallList();
    list.forEach(item => {
      const cls = item.active ? 'ph-list-btn danger' : 'ph-list-btn';
      const act = item.active ? ('callcancel:' + item.id) : ('call:' + item.id);
      const disAttr = (!item.active && item.disabled) ? ' disabled style="opacity:.55;cursor:not-allowed"' : '';
      const rightTxt = item.active ? 'Cancelar' : item.near ? 'Cerca' : allowed ? 'Llamar' : 'Host';
      body.push(
        '<button type="button" class="' + cls + '" data-a="' + act + '"' + disAttr + '>' +
          '<span><b>' + item.name + '</b><br><small style="opacity:.85">' + item.statusText + '</small></span>' +
          '<small>' + rightTxt + '</small>' +
        '</button>'
      );
    });
    if (!list.length) body.push('<div class="ph-card">No hay NPCs únicos disponibles.</div>');
  } else if (phv === 'contacts') {
    const cdTag = k => cdl[k] > 0 ? '<small>' + Math.ceil(cdl[k]) + 's</small>' : '<small>Llamar</small>';
    body.push(
      '<div class="ph-appbar"><b>📞 Contactos</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>',
      '<button type="button" class="ph-list-btn" data-a="c:d"><span>🌿 Vendedor de Kush ($150)</span>' + cdTag('d') + '</button>',
      '<button type="button" class="ph-list-btn" data-a="c:p"><span>🚔 Policía</span>' + cdTag('p') + '</button>',
      '<button type="button" class="ph-list-btn" data-a="c:a"><span>🚑 Ambulancia</span>' + cdTag('a') + '</button>',
      '<button type="button" class="ph-list-btn" data-a="c:m"><span>👩 Mamá</span>' + cdTag('m') + '</button>'
    );
  } else if (phv === 'j') {
    const srState = (typeof getStreetRaceState === 'function' ? getStreetRaceState() : null) || GameState.hooks?.getStreetRaceState?.();
    const srList = (typeof getStreetRacesList === 'function' ? getStreetRacesList() : null) || GameState.hooks?.getStreetRacesList?.() || [];
    body.push(
      '<div class="ph-appbar"><b>💼 Trabajos</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>',
      '<div class="ph-sec-hdr race"><span>🏁 Carreras Callejeras (1v1 · Premio: Auto)</span></div>'
    );
    if (srState && srState.active) {
      const activeLabel = srState.carLabel || srState.rivalName || 'En curso';
      body.push(
        '<div class="ph-card" style="border-color:rgba(56,214,255,.55)"><b>🏁 Carrera 1v1 activa:</b> ' + escapeHtmlText(activeLabel) + '</div>',
        '<button type="button" class="ph-list-btn danger" data-a="sr:cancel"><span>✖ Cancelar carrera actual</span></button>'
      );
    }
    for (let i = 0; i < srList.length; i++) {
      const r = srList[i];
      if (!r) continue;
      if (r.won) {
        body.push(
          '<button type="button" class="ph-list-btn" style="border-color:rgba(240,200,80,.55);background:rgba(240,200,80,.12)" data-a="sr:spawn:' + escapeHtmlAttr(r.id) + '">' +
            '<span>🏆 ' + escapeHtmlText(r.carLabel) + '</span>' +
            '<small>🏆 Pedir auto</small>' +
          '</button>'
        );
      } else {
        body.push(
          '<button type="button" class="ph-list-btn" data-a="sr:gps:' + escapeHtmlAttr(r.id) + '">' +
            '<span>🏁 ' + escapeHtmlText(r.carLabel) + '</span>' +
            '<small>📍 GPS · Nivel ' + (r.tier || (i + 1)) + '</small>' +
          '</button>'
        );
      }
    }
    body.push(
      '<div class="ph-sec-hdr"><span>💼 Trabajos del Barrio</span></div>',
      '<button type="button" class="ph-list-btn" data-a="k:trash"><span>🗑 Recolector</span><small>Camión</small></button>',
      '<button type="button" class="ph-list-btn" data-a="k:guard"><span>💂 Guardia de plaza</span><small>A pie</small></button>',
      '<button type="button" class="ph-list-btn" data-a="k:pizza"><span>🍕 Repartidor pizzas</span><small>Rápido</small></button>',
      '<button type="button" class="ph-list-btn" data-a="k:diario"><span>📰 Repartidor diarios</span><small>Barrio</small></button>',
      '<button type="button" class="ph-list-btn" data-a="k:mens"><span>🏍 Mensajero express</span><small>Moto</small></button>',
      '<button type="button" class="ph-list-btn" data-a="k:cartn"><span>📦 Cartonero</span><small>A pie</small></button>',
      JB ? '<button type="button" class="ph-list-btn danger" data-a="k:no"><span>✖ Cancelar trabajo actual</span></button>' : ''
    );
  } else if (phv === 'gps') {
    body.push('<div class="ph-appbar"><b>🗺️ GPS Rápido</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>');
    if (runtime.WP) {
      body.push('<button type="button" class="ph-list-btn danger" data-a="gps:clear"><span>✖ Quitar destino marcado</span></button>');
    }
    const places = getQuickGpsPlaces();
    places.forEach((l, idx) => {
      const dist = Math.round(Math.hypot(l.x - P.x, l.z - P.z));
      body.push('<button type="button" class="ph-list-btn" data-a="gps:' + idx + '"><span>📍 ' + l.n + '</span><small>' + dist + 'm</small></button>');
    });
    if (!places.length) body.push('<div class="ph-card">No hay puntos cargados en el GPS.</div>');
  } else if (phv === 'rad') {
    const canRadio = (P.veh && !P.veh.bike) || ownsPortableRadio();
    const isOn = ((P.veh && !P.veh.bike) ? runtime.radio : PR.st) > 0;
    const live = getRadioClockState();
    body.push('<div class="ph-appbar"><b>📻 Radio</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>');
    if (!canRadio) {
      body.push('<div class="ph-card">Necesitás estar en un auto o tener una <b>radio portátil</b> para escuchar la transmisión.</div>');
    } else {
      body.push('<div class="ph-card"><b>' + (isOn ? '▶ En vivo:' : '⏸ Apagada · Emitiendo:') + '</b> ' + live.track.n + '</div>');
      body.push('<button type="button" class="ph-list-btn" data-a="rad:toggle" style="' + (isOn ? 'border-color:#ef4444;background:rgba(239,68,68,.18)' : 'border-color:#10b981;background:rgba(16,185,129,.22)') + '"><span>' + (isOn ? '⏹ Apagar radio' : '▶ Encender radio') + '</span><small>' + (isOn ? 'ON' : 'OFF') + '</small></button>');
      body.push('<div class="ph-card" style="opacity:.82;font-size:.8em"><b>Programación en cola:</b></div>');
      for (let idx = 1; idx < ST.length; idx++) {
        const st = ST[idx];
        const active = idx === live.idx;
        body.push('<div class="ph-list-btn" style="pointer-events:none;opacity:' + (active ? '1' : '.68') + ';' + (active ? 'border-color:#10b981;background:rgba(16,185,129,.18)' : '') + '"><span>' + (active ? '▶ ' : '🎵 ') + st.n + '</span><small>' + (active ? 'AHORA' : '') + '</small></div>');
      }
    }
  } else if (phv === 'iphone') {
    const d = GameState.debt;
    const paid = d ? (d.paidCuotas | 0) : 0;
    const total = (d && d.totalCuotas) || 12;
    const amt = (d && d.cuotaAmount) || 7000;
    const rem = Math.max(0, total - paid);
    const done = !d || !d.active || rem === 0;
    body.push(
      '<div class="ph-appbar"><b>📱 Cuotas iPhone 19</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>',
      '<div class="ph-card">' +
        '<b>Financiera Casabó · Plan ' + total + ' cuotas</b><br>' +
        'Cuotas pagas: <b>' + paid + ' / ' + total + '</b><br>' +
        'Valor de cuota: <b>' + fmtMoney(amt) + '</b><br>' +
        'Saldo restante: <b style="color:' + (done ? '#34d399' : '#f87171') + '">' + fmtMoney(rem * amt) + '</b>' +
      '</div>'
    );
    if (!done) {
      body.push(
        '<button type="button" class="ph-list-btn" data-a="iphone:cash"><span>💵 Pagar cuota ' + (paid + 1) + '/' + total + ' (Efectivo)</span><small>' + fmtMoney(amt) + '</small></button>',
        '<button type="button" class="ph-list-btn" data-a="iphone:bank"><span>🏦 Pagar cuota ' + (paid + 1) + '/' + total + ' (MyMoney)</span><small>' + fmtMoney(amt) + '</small></button>'
      );
    } else {
      body.push('<div class="ph-card" style="color:#34d399">✅ ¡Deuda saldada! Tu iPhone 19 ya está 100% pago.</div>');
    }
    if (P.inv.cuotaPaper > 0) {
      body.push('<button type="button" class="ph-list-btn" data-a="iphone:paper"><span>📄 Ver boleta de pago</span><small>Papel</small></button>');
    }
  } else if (phv === 'info') {
    body.push(
      '<div class="ph-appbar"><b>📊 Estado</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>',
      '<div class="ph-card"><b>Patrimonio total:</b> ' + fmtMoney(cashBal + bankBal) + '<br>💵 Efectivo: ' + fmtMoney(cashBal) + '<br>🏦 MyMoney: ' + fmtMoney(bankBal) + '</div>',
      '<div class="ph-card"><b>Salud y seguridad</b><br>❤️ Vida: ' + Math.ceil(P.hp) + '/100<br>🦺 Armadura: ' + (P.arm | 0) + '/50<br>★ Búsqueda: ' + (P.want | 0) + '/3</div>',
      '<div class="ph-card"><b>Ubicación</b><br>📍 Zona: ' + _lastZoneName + '</div>'
    );
  } else {
    body.push(
      '<div class="ph-appbar"><b>⚽ Partido</b><button type="button" class="ph-back" data-a="h">← Inicio</button></div>',
      '<div class="ph-card"><b>⚽ Nacional vs Peñarol</b><br>' + nextMatchStr() + '<br>🎟 Entrada: $1.000<br>📍 Estadio (plaza oeste)</div>'
    );
  }

  const anrHtml = phAnr
    ? '<div class="ph-anr-backdrop" data-a="anr:bg">' +
        '<div class="ph-anr-box" role="alertdialog" aria-label="Ui sistema no responde">' +
          '<div class="ph-anr-title">⚠️ Ui sistema no responde</div>' +
          '<div class="ph-anr-actions">' +
            '<button type="button" class="ph-anr-btn close-app" data-a="anr:close"><span>Cerrar app</span><span>X</span></button>' +
            '<button type="button" class="ph-anr-btn wait-app" data-a="anr:wait"><span>Esperar</span><span>&amp;</span></button>' +
          '</div>' +
        '</div>' +
      '</div>'
    : '';

  D.ph.innerHTML =
    '<div class="ph-notch"></div>' +
    '<div class="ph-status"><span>' + clk + '</span><span class="ph-status-r"><span>📶 4G</span><span>🔋 88%</span></span></div>' +
    '<div class="ph-screen">' + body.join('') + '</div>' +
    '<div class="ph-nav">' +
      '<button type="button" data-a="nav:back" title="Atrás">◀</button>' +
      '<button type="button" data-a="h" title="Inicio">●</button>' +
      '<button type="button" data-a="x" title="Cerrar celular">✕</button>' +
    '</div>' +
    anrHtml;
}

export function phToggle(o) {
  const wasOpen = !!GameState.runtime.phO;
  GameState.runtime.phO = o ? 1 : 0;
  D.ph.style.display = o ? 'flex' : 'none';
  if (o) {
    unlockPointer();
    GameState.input.aiming = 0;
    GameState.input.firing = 0;
    phv = 'home';
    _phCallRefT = 0;
    if (!wasOpen) phAnr = Math.random() < 0.15;
    phDraw();
  } else {
    phAnr = false;
  }
}

export function callService(k) {
  const P = GameState.P;
  if (cdl[k] > 0) return sms('Teléfono', 'Está ocupado, probá en unos segundos.');
  cdl[k] = 25;
  if (k === 'd') {
    if (P.inv.kush >= 3) { cdl[k] = 0; return sms('Vendedor', 'Ya tenés el máximo de Kush (3).'); }
    if (!P.inv.kush && isInvFull()) { cdl[k] = 0; return sms('Vendedor', 'Tenés la mochila llena (máx. 5 espacios).'); }
    if (P.money < 150) { cdl[k] = 0; return sms('Vendedor', 'Sin plata no hay. Volvé con $150.'); }
    P.money -= 150;
    sms('Vendedor', 'Dale, en 10 segundos te llevo el Kush. 🌿');
    after(10, () => {
      if (P.inv.kush < 3 && (P.inv.kush > 0 || !isInvFull())) {
        P.inv.kush++;
        sms('Vendedor', 'Ya te dejé el paquete. Cuidate.');
      } else {
        P.money += 150;
        sms('Vendedor', 'No tenías lugar en la mochila, te devolví los $150.');
      }
    });
  } else if (k === 'p') {
    spawnCop(P.x + rnd(-60, 60), P.z + rnd(-60, 60));
    sms('Policía', 'Unidad en camino. Mantenga la calma.');
  } else if (k === 'a') {
    sms('Ambulancia', P.hp > 85 ? 'No parece grave, pero vamos para allá.' : 'Vamos en camino, aguantá.');
    after(8, () => { P.hp = 100; sms('Ambulancia', 'Te atendimos: vida al máximo.'); });
  } else {
    sms('Mamá', pick(['¿Comiste, mi hijo? Cuidate mucho.', 'Vení a casa que hay guiso.', 'No andes en la calle de noche, por favor.']));
    P.hp = Math.min(100, P.hp + 10);
    if (Math.random() < 0.3) after(3, () => {
      P.bank = (P.bank | 0) + 300;
      pushBankTx('in', 'Transferencia de Mamá', 300);
      snd('cash');
      sms('Mamá', 'Te deposité $300 en MyMoney, no lo gastes en pavadas.');
    });
  }
}

/* ---------- Estadio entrada ---------- */
function tix() {
  const { P, time, world } = GameState;
  const md = isMatchDay();
  const ok = md && time.T >= 16 && time.T < 18.5;
  if (!ok) {
    return dlg('⚽ Estadio<br>' + (md && time.T < 16 ? 'Hoy hay clásico a las 17:00. Abren a las 16:00.' : md ? 'El partido de hoy ya terminó.' : 'El próximo partido es en ' + (MEV - time.dayN % MEV) + ' día(s).'), [['OK']]);
  }
  if (P.money < 1000) return dlg('La entrada cuesta $1000. Te falta plata.', [['OK']]);
  dlg('🎟 Clásico Nacional vs Peñarol<br>Entrada $1000', [
    ['Comprar y entrar', () => { P.money -= 1000; snd('cash'); inn({ x: world.GT[0].x, z: world.GT[0].z, i: 4, n: 'Estadio · Clásico' }); }],
    ['Cancelar']
  ]);
}

/* ---------- Acción contextual única priorizada ---------- */
function shopNear() {
  const { P, world } = GameState;
  const rec = worldRefs.dealership && worldRefs.dealership.receptionist;
  return world.shops.find(s => {
    if (s.t === 'gun') return false;
    if (s.t === 'dealership' && rec && (rec.handsUp || rec.shot)) return false;
    if (s.t === 'palancaDealer' && !s.active) return false;
    return Math.hypot(s.x - P.x, s.z - P.z) < (s.r || 6);
  }) || null;
}

function vehNear() {
  const { P, world } = GameState;
  const trailerOpen = !!GameState.hooks?.isOffroadTrailerDoorOpen?.();
  const inTrailer = !!GameState.hooks?.isPointInsideOffroadTrailer?.(P.x, P.z, true);
  let b = null, bd = 4.5;
  for (let i = 0; i < world.vehs.length; i++) {
    const v = world.vehs[i];
    if (v.type === 'bus' || (v.npcDriven && !v._raceLocked) || v._mpHiddenBy) continue;
    if (v._inTrailer) {
      if (!trailerOpen || !inTrailer) continue;
    }
    const d = Math.hypot(v.x - P.x, v.z - P.z);
    if (v._inTrailer && d > 2.4) continue;
    if (d < bd) { bd = d; b = v; }
  }
  return b;
}

function radioNear() {
  const { G, P, world } = GameState;
  if (G.inside >= 0 || P.veh) return null;
  return world.RADS.find(r => Math.hypot(r.x - P.x, r.z - P.z) < 2.8) || null;
}

export function getContextAction() {
  const { G, P, SH, SEAT, runtime } = GameState;
  if (P.ragdollT > 0) return null;
  if (SH.open) return { type: 'closeShop', label: 'SALIR', run: closeShop };
  if (G.inside === 4 && SEAT.on) {
    return { type: 'standUp', label: 'LEVANTARSE', run: () => { SEAT.on = 0; P.z = SZ0 + 14.8; } };
  }
  if (G.inside === 4 && !xNear() && P.z > SZ0 + 10) {
    return { type: 'sitDown', label: 'SENTARSE', run: () => { SEAT.on = 1; SEAT.x = cl(P.x, SX0 - 24, SX0 + 24); } };
  }
  if (P.passenger) {
    const ph = P.passenger.phase;
    if (ph === 'walkDoor' || ph === 'openDoor') {
      return { type: 'cancelPassenger', label: 'CANCELAR', run: cancelLocalPassengerBoarding };
    }
    if (ph === 'seated') {
      return { type: 'exitPassenger', label: 'BAJAR', run: exitLocalPassenger };
    }
    return { type: 'busyPassenger', label: '...', run: null };
  }
  if (P.busRide) {
    const ride = P.busRide;
    if (ride.seatedIdx >= 0) {
      return {
        type: 'busStand',
        label: 'PARARSE · [F] TIMBRE',
        run: () => GameState.hooks?.standUpBusSeat?.()
      };
    }
    if (ride.nearOpenDoor) {
      return {
        type: 'busExit',
        label: '🚪 BAJAR DEL ÓMNIBUS',
        run: () => GameState.hooks?.exitBusRide?.()
      };
    }
    if (ride.nearSeatIdx >= 0) {
      if (ride.nearSeatOccupied) {
        return {
          type: 'busSeatBusy',
          label: '🚫 ASIENTO OCUPADO',
          run: () => say('🚫 Este asiento está ocupado por otro pasajero')
        };
      }
      return {
        type: 'busSit',
        label: '💺 SENTARSE (Asiento ' + (ride.nearSeatIdx + 1) + ')',
        run: () => GameState.hooks?.sitInBusSeat?.(ride.nearSeatIdx)
      };
    }
    return { type: 'busAisle', label: 'CAMINÁ A UN ASIENTO · [F] TIMBRE', run: null };
  }
  if (P.carjack) {
    return { type: 'carjackBusy', label: '...', run: null };
  }
  if (GameState.hooks?.isOffroadStagingActive?.()) {
    return { type: 'offroadStaging', label: '🏁 PREPARANDO LARGADA', run: null };
  }
  if (GameState.hooks?.isOffroadConfrontationActive?.()) {
    return { type: 'offroadConfrontation', label: '...', run: null };
  }
  if (P.enteringVeh) {
    return { type: 'cancelEnter', label: 'CANCELAR', run: () => { P.enteringVeh = null; } };
  }
  const ugAct = GameState.hooks?.uGarageActionNear?.();
  const anuelGarAct = GameState.hooks?.anuelGarageActionNear?.();
  const offroadBoothAct = GameState.hooks?.offroadBoothActionNear?.();
  if (P.veh) {
    if (ugAct) {
      return { type: 'uGarage', label: ugAct.label + ' · [F] SALIR', run: ugAct.run };
    }
    if (anuelGarAct) {
      return { type: anuelGarAct.type, label: anuelGarAct.label + ' · [F] SALIR', run: anuelGarAct.run };
    }
    if (offroadBoothAct) {
      return { type: 'offroadBooth', label: offroadBoothAct.label + ' · [F] SALIR', run: offroadBoothAct.run };
    }
    return { type: 'exitVehicle', label: 'SALIR', run: exitVehicle };
  }
  if (ugAct && ugAct.dist < 5.6) return ugAct;
  if (anuelGarAct && anuelGarAct.dist < 5.0) return anuelGarAct;
  if (xNear()) return { type: 'exitInterior', label: 'SALIR', run: out };
  const doorKey = mansionDoorKeyNear();
  if (doorKey) {
    return {
      type: 'mansionDoorKey',
      label: '🗝️ AGARRAR LLAVE',
      run: () => {
        pickupMansionDoorKey();
      }
    };
  }
  const anuelKey = anuelGarageKeyNear();
  if (anuelKey) {
    return {
      type: 'anuelGarageKey',
      label: '🗝️ AGARRAR LLAVE DEL GARAGE',
      run: () => {
        pickupAnuelGarageKey();
      }
    };
  }
  const mKey = mansionKeyNear();
  if (mKey) {
    return {
      type: 'mansionKey',
      label: '🔑 AGARRAR LLAVE',
      run: () => {
        GameState.mansion.hasKey = 1;
        syncMansionVisuals();
        snd('keyPickup');
        GameState.hooks?.spawnSparks?.(mKey.x, 2.15, mKey.z, 18, 0x00e5ff);
        say('🔑 ¡Conseguiste la llave del Superauto Eléctrico! Salí y subite afuera.');
      }
    };
  }
  const d = dNear();
  if (d) {
    if (d.mansionLock) {
      if (!GameState.mansion.hasDoorKey) {
        return {
          type: 'mansionLocked',
          label: '🔒 SIN LLAVE',
          run: () => {
            snd('locked');
            say('🔒 La mansión está cerrada. Conseguí la llave eliminando a El Reja en la plaza del Estadio.');
          }
        };
      }
      return { type: 'enterDoor', label: 'ENTRAR · Mansión', run: () => inn(d) };
    }
    const doorLbl = d.shortLabel ? ('ENTRAR · ' + d.shortLabel) : (d.n ? ('ENTRAR · ' + d.n) : 'ENTRAR');
    return { type: 'enterDoor', label: doorLbl, run: () => inn(d) };
  }
  const g = gateNear();
  if (g) {
    return {
      type: 'enterGate',
      label: g.k === 'est' ? 'ESTADIO' : 'SUPER',
      run: () => g.k === 'est' ? tix() : inn({ x: g.x, z: g.z, i: 5, n: 'Supermercado' })
    };
  }
  const armAct = GameState.hooks?.armoryActionNear?.();
  if (armAct) return armAct;
  const s = shopNear();
  if (s) {
    return {
      type: 'shop',
      label: s.t === 'lele' ? 'PIZZA $120' : s.t === 'dealership' ? '🚗 COMPRAR AUTO' : s.t === 'palancaDealer' ? '🚬 COMPRAR PALANCA' : 'ACCEDER',
      run: () => {
        if (s.t !== 'lele') { openShop(s); return; }
        if (!P.inv.pizza && isInvFull()) { say('🎒 Inventario lleno (máx. 5)'); return; }
        if (P.money >= 120) { P.money -= 120; P.inv.pizza++; say('Compraste pizza -$120'); }
        else say('No te alcanza la plata');
      }
    };
  }
  const dapAct = GameState.hooks?.dapActionNear?.();
  if (dapAct) return dapAct;
  if (offroadBoothAct) return offroadBoothAct;
  const v = vehNear();
  const vDist = v ? Math.hypot(v.x - P.x, v.z - P.z) : 999;
  const nearBag = GameState.hooks?.getNearbyLeatherBag?.();
  if (nearBag && (!v || nearBag.dist <= vDist)) {
    return {
      type: 'leatherBag',
      label: 'Agarrar bolso',
      run: () => GameState.hooks?.tryInteractLeatherBag?.()
    };
  }
  if (v && v._inTrailer && GameState.hooks?.isOffroadTrailerStolen?.() && vDist <= 2.4) {
    return {
      type: 'stealTrailerBike',
      label: '🏍️ SACAR ' + (v._raceCarLabel || getVehicleDisplayName(v)).toUpperCase(),
      run: () => GameState.hooks?.claimStolenTrailerBike?.(v)
    };
  }
  const trailerRampAct = GameState.hooks?.offroadTrailerActionNear?.();
  if (trailerRampAct) return trailerRampAct;
  const busBoard = GameState.hooks?.getNearbyBoardableBus?.();
  if (busBoard) {
    return {
      type: 'boardBus',
      label: '🚌 SUBIR LÍNEA ' + (busBoard.busLine || '') + ' ($50)',
      run: () => GameState.hooks?.tryBoardBus?.(busBoard)
    };
  }
  const npcV = npcVehNear();
  const remoteVeh = findNearbyRemoteDriverVehicle();
  const copTarget = patrolNear();
  const npcVDist = npcV ? Math.hypot(npcV.x - P.x, npcV.z - P.z) : 999;
  if (remoteVeh && (!v || remoteVeh.dist <= vDist + 2.0) && (!copTarget || remoteVeh.dist <= copTarget.dist + 1.5)) {
    const nickShort = String(remoteVeh.driverNick || 'Jugador').slice(0, 14);
    if (remoteVeh.full) {
      return {
        type: 'vehFull',
        label: '🚫 LLENO · ' + nickShort,
        run: () => say('🚫 No hay asientos libres en el vehículo de ' + remoteVeh.driverNick)
      };
    }
    const rv = remoteVeh.veh;
    const pLbl = rv.bike
      ? ('🚲 ATRÁS · ' + nickShort)
      : rv.type === 'moto'
        ? ('🏍️ ATRÁS · ' + nickShort)
        : rv.type === 'bus'
          ? ('🚌 PASAJERO · ' + nickShort)
          : ('🚗 PASAJERO · ' + nickShort);
    return {
      type: 'enterPassenger',
      label: pLbl,
      run: () => startPassengerBoarding(remoteVeh.driverId, remoteVeh.seatIdx)
    };
  }
  if (copTarget && copTarget.dist < vDist && copTarget.dist < npcVDist) {
    return {
      type: 'stealPatrol',
      label: '🚔 ROBAR PATRULLA',
      run: () => stealPoliceCar(copTarget)
    };
  }
  if (npcV && npcVDist <= vDist + 0.6) {
    return {
      type: 'carjack',
      label: '🚗 ROBAR ' + getVehicleDisplayName(npcV).toUpperCase(),
      run: () => tryStartCarjack(npcV)
    };
  }
  if (v) {
    if (v._onLift) {
      return {
        type: 'elevatedVehicle',
        label: '⬆ ELEVADO',
        run: () => {
          snd('locked');
          say('⬆ El auto está elevado. Compralo en recepción o bajá los cilindros.');
        }
      };
    }
    if (v._raceLocked) {
      return {
        type: 'lockedVehicle',
        label: '🏁 AUTO DE CARRERA',
        run: () => {
          snd('locked');
          say('🏁 Ganale la carrera al dueño para quedarte con su ' + (v._raceCarLabel || 'auto'));
        }
      };
    }
    if (v.locked && !GameState.mansion.hasKey) {
      return {
        type: 'lockedVehicle',
        label: '🔒 SIN LLAVE',
        run: () => {
          snd('locked');
          say('🔒 El Superauto Eléctrico está cerrado. La llave está adentro de la mansión.');
        }
      };
    }
    return {
      type: 'enterVehicle',
      label: (v.isDucati ? '🏍️ DUCATI PANIGALE V4 S' : v.isSupermoto ? '🏍️ SUPERMOTO 450' : v.isGsxr ? '🏍️ GSX-R ROSA' : v.type === 'bus' ? '🚌 ENTRAR' : v.type === 'lambo' ? '🏎️ ENTRAR' : v.type === 'huracan' ? '🏎️ HURACÁN' : v.type === 'pagani' ? '🏎️ PAGANI ZONDA' : v.type === 'bmw_m1' ? '🏎️ BMW M1' : v.type === 'corvette' ? '🏎️ CORVETTE C5' : v.type === 'bentley' ? '🚘 BENTLEY' : v.type === 'rolls' ? '🚘 ROLLS-ROYCE' : v.type === 'saveiro' ? '🛻 SAVEIRO G5' : v.type === 'cle53' ? '🚘 CLE 53 COUPE' : v.type === 'sl_r129' ? '🚘 SL R129 ROSA' : v.type === 'electric' ? '⚡ ENTRAR' : v.type === 'patrol' ? '🚔 ENTRAR' : 'ENTRAR'),
      run: () => enterVehicle(v)
    };
  }
  const rad = radioNear();
  if (rad) {
    return {
      type: 'radio', label: '📻 RADIO', run: () => {
        rad.st = rad.st > 0 ? 0 : 1;
        const live = getRadioClockState();
        say('📻 ' + (rad.st > 0 ? 'En vivo: ' + live.track.n : 'Apagada'));
        playClick();
      }
    };
  }
  return { type: 'none', label: 'ACCIÓN', run: null };
}

export function executeContextAction() {
  const { G, SH, runtime } = GameState;
  if (G.paused || runtime.mOpen) return;
  if (SH.open) { closeShop(); return; }
  if (G.busy) return;
  const act = getContextAction();
  if (act && act.run) act.run();
}

/* ---------- Menús, Opciones y Confirmaciones ---------- */
function askPerfConfirm(cb) {
  const d = document.createElement('div');
  d.id = 'pdlg';
  d.innerHTML = '<div>⚡ <b>Modo Rendimiento</b><br>Desactiva sombras, usa vehículos livianos, reduce resolución, distancia de visión, partículas y efectos de interfaz para lograr el máximo FPS.<br><button class=y>Vpi</button><button class=n>No ni compro</button></div>';
  document.body.appendChild(d);
  d.querySelector('.y').onpointerdown = e => { e.stopPropagation(); d.remove(); cb(1); };
  d.querySelector('.n').onpointerdown = e => { e.stopPropagation(); d.remove(); cb(0); };
}

function seg(labelTxt, key, vs, ls, onPick) {
  const { G } = GameState;
  const r = document.createElement('div');
  r.className = 'rw';
  const hdr = document.createElement('b');
  hdr.textContent = labelTxt;
  let badge = null;
  if (onPick && typeof onPick.badge === 'function') {
    badge = document.createElement('span');
    badge.textContent = onPick.badge();
    hdr.appendChild(badge);
  }
  r.appendChild(hdr);
  const s = document.createElement('div');
  s.className = 'sg' + (onPick && onPick.grid3 ? ' sg-grid3' : '');
  const curVal = onPick ? onPick.get() : G[key];
  vs.forEach((v, i) => {
    const e = document.createElement('i');
    e.textContent = ls[i];
    if (curVal === v) e.className = 'on';
    e.onclick = () => {
      playClick();
      s.querySelectorAll('i').forEach((el, j) => el.classList.toggle('on', j === i));
      if (onPick) {
        onPick.set(v);
        if (badge && typeof onPick.badge === 'function') badge.textContent = onPick.badge();
      } else {
        G[key] = v;
        GraphicsController.apply();
      }
      saveOptions();
    };
    s.appendChild(e);
  });
  r.appendChild(s);
  D.mb.appendChild(r);
}

function makeRangeRow(labelTxt, min, max, step, initialVal, formatVal, onInput, onChange) {
  const r = document.createElement('div');
  r.className = 'rw';
  const b = document.createElement('b');
  const title = document.createTextNode(labelTxt);
  const readout = document.createElement('span');
  readout.textContent = formatVal(initialVal);
  b.append(title, readout);
  const inp = document.createElement('input');
  inp.type = 'range';
  inp.min = String(min);
  inp.max = String(max);
  inp.step = String(step);
  inp.value = String(initialVal);
  inp.oninput = e => {
    const val = +e.target.value;
    readout.textContent = formatVal(val);
    if (onInput) onInput(val);
  };
  inp.onchange = e => {
    if (onChange) onChange(+e.target.value);
  };
  r.append(b, inp);
  D.mb.appendChild(r);
}

export function view(v, a) {
  const { G, O: Opt } = GameState;
  const b = D.mb;
  b.innerHTML = '';
  D.tt.innerHTML = TT;
  const add = (t, f, cls) => {
    const e = document.createElement('button');
    e.textContent = t;
    if (cls) e.className = cls;
    e.style.animationDelay = b.children.length * 0.06 + 's';
    e.onclick = () => { playClick(); if (f) f(); };
    b.appendChild(e);
  };
  const back = () => view(G.pm ? 'pause' : 'main');

  if (v === 'main') {
    add('▶ Nueva Partida', () => view('slots', 'new'));
    add('💾 Continuar Partida', () => view('slots', 'load'));
    add('🌐 Multijugador', () => view('mp'));
    add('⚙ Opciones', () => view('opts'));
    add('✖ Salir del Juego', () => {
      try { close(); } catch (_) {}
      D.tt.innerHTML = '¡HASTA<br>LUEGO!<small>Ya podés cerrar la pestaña</small>';
      b.innerHTML = '';
      add('← Volver al menú', () => view('main'));
    });
  } else if (v === 'pause') {
    add('▶ Continuar', resume);
    if (isMultiplayerActive()) {
      add('👥 Jugadores / Servidor (Tab)', () => { resume(); openMPPanel(); });
    } else {
      add('🌐 Multijugador', () => view('mp'));
    }
    add('🗺 Mapa completo', openMap);
    add('💾 Guardar partida', () => view('slots', 'save'));
    add('⚙ Ajustes', () => view('opts'));
    if (isMultiplayerActive()) {
      add(MP.mode === 'host' ? '⛔ Cerrar Servidor' : '🔌 Desconectar', () => {
        disconnectMultiplayer(false);
        G.pm = 0;
        showMenuEl(false);
        view('main');
      }, 'danger');
    } else {
      add('🏠 Menú principal', () => { G.pm = 0; showMenuEl(false); view('main'); });
    }
    const guide = document.createElement('div');
    guide.className = 'pause-guide';
    guide.innerHTML =
      '<div class="pause-guide-title">🎮 Controles y Novedades</div>' +
      '<div><kbd>Shift</kbd> <b>Derrape</b> (auto) / <b>Willy</b> (moto) · <kbd>Espacio</kbd> Freno de mano · <kbd>E</kbd> Acción · <kbd>F</kbd> Bajar · <kbd>P</kbd> Celular · <kbd>M</kbd> Mapa</div>' +
      '<div>🔧 <b>Los Diablos Custom:</b> Pintura, Motor, Turbo, Suspensión, Neón, Alerón y Reparación</div>' +
      '<div>🏁 <b>Carreras Callejeras 1v1:</b> Buscá los 5 rivales en el mapa o en <i>Celular → Trabajos</i> y ganales su auto · 🌤️ <b>Clima</b> y <b>Radar Rotativo</b> en Ajustes</div>';
    b.appendChild(guide);
  } else if (v === 'mp') {
    const info = document.createElement('div');
    info.className = 'rw';
    info.innerHTML = '<b>🌐 Multijugador Online</b><div style="font-size:12.5px;font-weight:500;color:#cbd5e1;font-family:var(--ui-font)">Abrí un servidor desde tu PC o entrá al de un amigo poniendo el <b>nombre del servidor</b> y la <b>contraseña</b> (funciona desde PC local y desde GitHub Pages).</div>';
    b.appendChild(info);
    add('🖥️ Crear Servidor (Abrir desde esta PC)', () => view('mpHost'));
    add('🔌 Unirse a un Servidor', () => view('mpJoin'));
    add('← Volver', back);
  } else if (v === 'mpHost') {
    const prefs = loadMPPrefs();
    const form = document.createElement('div');
    form.className = 'mp-form';
    form.innerHTML =
      '<div class="mp-field"><label for="mp-h-nick">Tu Apodo</label><input id="mp-h-nick" type="text" maxlength="20" placeholder="Ej: Gabi" value="' + escapeHtmlAttr(prefs.nick) + '"></div>' +
      '<div class="mp-field"><label for="mp-h-srv">Nombre del Servidor</label><input id="mp-h-srv" type="text" maxlength="32" placeholder="Ej: Casabo VIP" value="' + escapeHtmlAttr(prefs.hostName) + '"></div>' +
      '<div class="mp-field"><label for="mp-h-pass">Contraseña</label><input id="mp-h-pass" type="password" maxlength="40" placeholder="Ej: 1234 (opcional)"></div>' +
      '<div class="mp-row2">' +
        '<div class="mp-field"><label for="mp-h-max">Máx. Jugadores</label><select id="mp-h-max"><option value="4">4</option><option value="8">8</option><option value="16" selected>16</option><option value="24">24</option></select></div>' +
        '<div class="mp-field"><label for="mp-h-pvp">Combate PvP</label><select id="mp-h-pvp"><option value="1">Activado</option><option value="0">Desactivado</option></select></div>' +
      '</div>' +
      '<div class="mp-hint">Cualquier persona que abra el juego (incluso desde GitHub Pages) podrá entrar escribiendo este mismo nombre de servidor y contraseña.</div>' +
      '<div id="mp-h-st" class="mp-status-box"></div>';
    b.appendChild(form);
    const maxSel = form.querySelector('#mp-h-max');
    const pvpSel = form.querySelector('#mp-h-pvp');
    if (maxSel) maxSel.value = String(prefs.maxPlayers || 16);
    if (pvpSel) pvpSel.value = prefs.pvp === false ? '0' : '1';
    const stBox = form.querySelector('#mp-h-st');
    const setSt = (cls, txt) => { if (stBox) { stBox.className = 'mp-status-box ' + cls; stBox.textContent = txt; } };
    let busy = false;
    const doHost = async () => {
      if (busy) return;
      const nick = (form.querySelector('#mp-h-nick')?.value || '').trim();
      const srv = (form.querySelector('#mp-h-srv')?.value || '').trim();
      const pass = form.querySelector('#mp-h-pass')?.value || '';
      const maxP = Number(maxSel?.value) || 16;
      const pvp = pvpSel?.value !== '0';
      if (!srv || srv.length < 2) { setSt('err', 'Ingresá un nombre de servidor (mínimo 2 caracteres).'); return; }
      busy = true;
      setSt('info', '⏳ Abriendo servidor "' + srv + '"...');
      try {
        await hostGameServer({ serverName: srv, password: pass, nick: nick || 'Anfitrión', maxPlayers: maxP, pvp });
        setSt('ok', '✅ ¡Servidor "' + srv + '" abierto! Entrando a Casabó...');
        if (!G.started) {
          const s0 = loadSlot(0);
          if (s0) { applySave(s0, onSlab); G.slot = 0; }
          else { newGame(); G.slot = 0; }
        }
        start({ isNewGame: false });
        setTimeout(() => say('🖥️ Servidor "' + srv + '" abierto · Presioná T para chatear o Tab para ver jugadores'), 1200);
      } catch (err) {
        setSt('err', '❌ ' + (err && err.message ? err.message : 'No se pudo abrir el servidor.'));
        busy = false;
      }
    };
    form.querySelectorAll('input').forEach(inp => {
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); doHost(); } });
    });
    add('▶ Abrir Servidor y Jugar', doHost);
    add('← Volver', () => view('mp'));
  } else if (v === 'mpJoin') {
    const prefs = loadMPPrefs();
    const preSrv = (a && a.serverName) ? a.serverName : prefs.serverName;
    const form = document.createElement('div');
    form.className = 'mp-form';
    form.innerHTML =
      '<div class="mp-field"><label for="mp-j-nick">Tu Apodo</label><input id="mp-j-nick" type="text" maxlength="20" placeholder="Ej: Lucas" value="' + escapeHtmlAttr(prefs.nick) + '"></div>' +
      '<div class="mp-field"><label for="mp-j-srv">Nombre del Servidor</label><input id="mp-j-srv" type="text" maxlength="32" placeholder="Nombre exacto del servidor" value="' + escapeHtmlAttr(preSrv) + '"></div>' +
      '<div class="mp-field"><label for="mp-j-pass">Contraseña</label><input id="mp-j-pass" type="password" maxlength="40" placeholder="Contraseña del servidor"></div>' +
      '<div class="mp-hint">Escribí el nombre y contraseña que te pasó el anfitrión.</div>' +
      '<div id="mp-j-st" class="mp-status-box"></div>';
    b.appendChild(form);
    const stBox = form.querySelector('#mp-j-st');
    const setSt = (cls, txt) => { if (stBox) { stBox.className = 'mp-status-box ' + cls; stBox.textContent = txt; } };
    let busy = false;
    const doJoin = async () => {
      if (busy) return;
      const nick = (form.querySelector('#mp-j-nick')?.value || '').trim();
      const srv = (form.querySelector('#mp-j-srv')?.value || '').trim();
      const pass = form.querySelector('#mp-j-pass')?.value || '';
      if (!srv || srv.length < 2) { setSt('err', 'Ingresá el nombre del servidor.'); return; }
      busy = true;
      setSt('info', '⏳ Buscando y conectando a "' + srv + '"...');
      try {
        await joinGameServer({ serverName: srv, password: pass, nick: nick || 'Jugador' });
        setSt('ok', '✅ ¡Conectado a "' + srv + '"! Entrando a Casabó...');
        if (!G.started) {
          const s0 = loadSlot(0);
          if (s0) { applySave(s0, onSlab); G.slot = 0; }
          else { newGame(); G.slot = 0; }
        }
        start({ isNewGame: false });
        setTimeout(() => say('🟢 Conectado a "' + MP.serverName + '" · T: chat · Tab: jugadores'), 1200);
      } catch (err) {
        setSt('err', '❌ ' + (err && err.message ? err.message : 'No se pudo conectar.'));
        busy = false;
      }
    };
    form.querySelectorAll('input').forEach(inp => {
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); doJoin(); } });
    });
    add('▶ Entrar al Servidor', doJoin);
    add('← Volver', () => view('mp'));
  } else if (v === 'confirmSlot') {
    const { mode, idx, slot } = a;
    const h = document.createElement('div');
    h.className = 'rw';
    const actionTxt = mode === 'new' ? 'empezar una partida nueva' : 'sobrescribir tu guardado';
    h.innerHTML = '<b>⚠️ Espacio ' + (idx + 1) + ' ocupado</b><div style="font-size:13px;font-weight:600">Tiene una partida con $' + (slot.money | 0) + ' (' + new Date(slot.t).toLocaleDateString() + ').<br>¿Seguro que querés ' + actionTxt + ' acá?</div>';
    b.appendChild(h);
    add('✓ Sí, sobrescribir', () => {
      if (mode === 'new') {
        newGame();
        G.slot = idx;
        saveSlot(idx, say);
        start({ isNewGame: true });
      } else {
        saveSlot(idx, say);
        view('slots', 'save');
      }
    }, 'danger');
    add('← Cancelar', () => view('slots', mode));
  } else if (v === 'slots') {
    const h = document.createElement('div');
    h.className = 'rw';
    h.innerHTML = '<b>' + { new: 'Nueva partida: elegí espacio', load: 'Continuar: elegí tu partida', save: 'Guardar en:' }[a] + '</b>';
    b.appendChild(h);
    for (let i = 0; i < 3; i++) {
      const s = loadSlot(i);
      add('Espacio ' + (i + 1) + (s ? ' · $' + s.money + ' · ' + new Date(s.t).toLocaleDateString() : ' · vacío'), () => {
        if (a === 'new') {
          if (s) { view('confirmSlot', { mode: 'new', idx: i, slot: s }); return; }
          newGame();
          G.slot = i;
          saveSlot(i, say);
          start({ isNewGame: true });
        } else if (a === 'save') {
          if (s) { view('confirmSlot', { mode: 'save', idx: i, slot: s }); return; }
          saveSlot(i, say);
          view('slots', 'save');
        } else if (s) {
          applySave(s, onSlab);
          G.slot = i;
          start();
        } else {
          say('Ese espacio está vacío');
        }
      });
    }
    add('← Volver', back);
  } else {
    seg('Skin del personaje', 'skin', ['classic', 'hoodie_cargo', 'capucha_lentes'], ['Clásico', 'Hoodie Cargo', 'Capucha Lentes'], {
      get: () => (Opt.skin === 'hoodie_cargo' || Opt.skin === 'capucha_lentes') ? Opt.skin : 'classic',
      set: val => {
        Opt.skin = val;
        GameState.hooks?.setPlayerSkin?.(val);
      }
    });
    seg('Clima', 'weather', WEATHER_MODES, WEATHER_LABELS, {
      grid3: true,
      get: () => {
        const m = GameState.hooks?.getWeatherMode?.();
        return WEATHER_MODES.includes(m) ? m : 'auto';
      },
      set: val => {
        GameState.hooks?.setWeather?.(val);
        say('🌤️ Clima: ' + (WEATHER_NAMES[val] || val));
      },
      badge: () => {
        const m = GameState.hooks?.getWeatherMode?.() || 'auto';
        const active = WEATHER_NAMES[GameState.W?.ty] || 'Sol';
        return m === 'auto' ? ('Auto · ' + active) : (WEATHER_NAMES[m] || m);
      }
    });
    seg('Calidad de gráficos', 'q', [0, 1, 2, 3], ['Baja', 'Media', 'Alta', 'Ultra']);
    seg('Motor gráfico (se aplica al reabrir el juego)', 'gpu', ['0', '1'], ['WebGL', 'WebGPU (beta)'], {
      get: () => { try { return localStorage.getItem('gtac_webgpu') === '1' ? '1' : '0'; } catch (e) { return '0'; } },
      set: val => { try { localStorage.setItem('gtac_webgpu', val); } catch (e) {} }
    });
    seg('Resolución', 'res', [0.5, 0.75, 1], ['50%', '75%', '100%']);
    seg('Cuadros por segundo', 'fps', [30, 45, 60, 0], ['30', '45', '60', 'Máx']);
    seg('Controles táctiles', 'touch', ['auto', 'show', 'hide'], ['Auto', 'Mostrar', 'Ocultar'], {
      get: getTouchSetting,
      set: val => {
        Opt.touch = val;
        Opt.touchMode = val;
        applyTouchMode();
      }
    });

    makeRangeRow('Brillo', 0.6, 1.6, 0.05, G.br, v => Math.round(v * 100) + '%', val => {
      G.br = val;
      GraphicsController.applyBrightnessOnly();
    }, saveOptions);

    const busVols = (GameState.hooks && typeof GameState.hooks.getBusVolumes === 'function')
      ? GameState.hooks.getBusVolumes()
      : { vol: getMasterGain() ? getMasterGain().gain.value : Opt.vol, volMus: Opt.volMus ?? 1, volSfx: Opt.volSfx ?? 1 };
    const volState = {
      vol: busVols.vol ?? Opt.vol ?? 0.6,
      volMus: busVols.volMus ?? Opt.volMus ?? 1,
      volSfx: busVols.volSfx ?? Opt.volSfx ?? 1
    };
    const pushVolumes = () => {
      Opt.vol = volState.vol;
      Opt.volMus = volState.volMus;
      Opt.volSfx = volState.volSfx;
      if (GameState.hooks && typeof GameState.hooks.setBusVolumes === 'function') {
        GameState.hooks.setBusVolumes({ ...volState });
      } else {
        setMasterVolume(volState.vol);
      }
    };

    makeRangeRow('Volumen general', 0, 1, 0.05, volState.vol, v => Math.round(v * 100) + '%', val => {
      volState.vol = val;
      pushVolumes();
    }, saveOptions);

    makeRangeRow('Volumen Música / Radio', 0, 1, 0.05, volState.volMus, v => Math.round(v * 100) + '%', val => {
      volState.volMus = val;
      pushVolumes();
    }, saveOptions);

    makeRangeRow('Volumen Efectos (SFX)', 0, 1, 0.05, volState.volSfx, v => Math.round(v * 100) + '%', val => {
      volState.volSfx = val;
      pushVolumes();
    }, saveOptions);

    const mkToggle = (lab, key, fn) => {
      const r = document.createElement('div');
      r.className = 'rw';
      r.innerHTML = '<b>' + lab + '</b>';
      const btn = document.createElement('button');
      const up = () => { btn.textContent = Opt[key] ? 'Activado' : 'Desactivado'; };
      up();
      btn.onpointerdown = e => { e.preventDefault(); playClick(); fn(up); };
      r.appendChild(btn);
      b.appendChild(r);
    };
    mkToggle('Modo Rendimiento', 'perf', up => {
      if (Opt.perf) {
        Opt.perf = 0; saveOptions(); GraphicsController.apply(); up();
      } else {
        askPerfConfirm(ok => {
          if (ok) { Opt.perf = 1; saveOptions(); GraphicsController.apply(); }
          up();
        });
      }
    });
    mkToggle('Radar Rotativo', 'rotRadar', up => {
      Opt.rotRadar = !Opt.rotRadar;
      try { localStorage.setItem('gtac_rot_radar', Opt.rotRadar ? '1' : '0'); } catch (_) {}
      saveOptions();
      drawMM();
      up();
    });
    mkToggle('Mostrar FPS (Fotogramas Por Segundo)', 'fps', up => {
      Opt.fps = Opt.fps ? 0 : 1;
      saveOptions();
      setDisplay(D.fpsd, Opt.fps ? 'block' : 'none');
      up();
    });
    add('← Volver', back);
  }
}

function enterWorldNow(opts) {
  const { G, P, time } = GameState;
  hideMenuEl();
  G.paused = 0;
  G.started = 1;
  G.pm = 0;
  pM = P.money;
  pH = P.hp;
  time.last = performance.now();
  GraphicsController.markDirty();
  if (opts && opts.isNewGame && GameState.hooks?.startNewGameIntro) {
    GameState.hooks.startNewGameIntro();
  } else {
    lockPointer();
    say('¡Bienvenido a Casabó!');
  }
}

export function start(opts) {
  if (GameState.hooks?.isLoadingActive?.()) return;
  clearInputs();
  hideMenuEl();
  _msgQueue.length = 0;
  _curMsg = '';
  setText(D.msg, '');
  setClass(D.msg, 'on', false);
  GameState.runtime.mt = 0;
  if (GameState.hooks?.startLoadingScreen) {
    GameState.hooks.startLoadingScreen(() => enterWorldNow(opts));
  } else {
    enterWorldNow(opts);
  }
}

export function pause() {
  const { G, SH, runtime } = GameState;
  if (!G.started || G.busy) return;
  if (runtime.mOpen) closeMap();
  if (SH.open) closeShop();
  if (runtime.phO) phToggle(0);
  clearInputs();
  G.paused = 1;
  G.pm = 1;
  showMenuEl(true);
  view('pause');
}

export function resume() {
  const { G, time } = GameState;
  hideMenuEl();
  G.paused = 0;
  G.pm = 0;
  time.last = performance.now();
  GraphicsController.markDirty();
  lockPointer();
}

/* ---------- Minimapa HiDPI y Mapa HD ---------- */
function dedupeLandmarks(list) {
  const out = [];
  const seenUnique = new Set();
  for (let i = 0; i < list.length; i++) {
    const l = list[i];
    if (!l || !l.n) continue;
    const norm = l.n.trim().toLowerCase();
    const isUnique = norm === 'estadio' || norm === 'supermercado';
    if (isUnique && seenUnique.has(norm)) continue;
    let nearDup = false;
    for (let j = 0; j < out.length; j++) {
      if (out[j].n.trim().toLowerCase() === norm && Math.hypot(out[j].x - l.x, out[j].z - l.z) < 35) {
        nearDup = true;
        break;
      }
    }
    if (nearDup) continue;
    if (isUnique) seenUnique.add(norm);
    out.push(l);
  }
  return out;
}

function getUniqueNpcsForMap() {
  const { runtime, mansion } = GameState;
  const out = [];
  const named = [
    { ref: runtime.gianNpc, name: 'Gian' },
    { ref: runtime.alexandroNpc, name: 'Alexandro' },
    { ref: runtime.deiongressNpc, name: 'Dylan' },
    { ref: runtime.portugalNpc, name: 'Renziñho' }
  ];
  for (let i = 0; i < named.length; i++) {
    const n = named[i].ref;
    if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.z)) continue;
    if (n._inInterior != null && n._inInterior >= 0) continue;
    const isComp = runtime.companion === n;
    out.push({
      x: n.x,
      z: n.z,
      name: named[i].name,
      fill: '#22d3ee',
      stroke: isComp ? '#4ade80' : '#ffffff',
      textColor: isComp ? '#86efac' : '#a5f3fc'
    });
  }
  if (!mansion || !mansion.hasDoorKey) {
    const kd = runtime.mansionKeyDrop;
    const boss = runtime.mansionBoss;
    if (kd && kd.active && Number.isFinite(kd.x) && Number.isFinite(kd.z)) {
      out.push({
        x: kd.x,
        z: kd.z,
        name: 'Llave Mansión',
        fill: '#ffd54a',
        stroke: '#111111',
        textColor: '#ffe082',
        isKey: true
      });
    } else if (boss && !boss.dead && Number.isFinite(boss.x) && Number.isFinite(boss.z)) {
      out.push({
        x: boss.x,
        z: boss.z,
        name: 'El Reja',
        fill: '#ffd54a',
        stroke: '#111111',
        textColor: '#ffd54a',
        isBoss: true
      });
    }
  }
  return out;
}

function getActiveObjectiveSafe() {
  if (GameState.hooks && typeof GameState.hooks.getActiveObjective === 'function') {
    const res = GameState.hooks.getActiveObjective();
    if (res && Number.isFinite(res.x) && Number.isFinite(res.z)) return res;
  }
  const { runtime } = GameState;
  if (runtime.JB && runtime.JB.pts && runtime.JB.pts[runtime.JB.i]) {
    const pt = runtime.JB.pts[runtime.JB.i];
    return { x: pt.x, z: pt.z, color: '#00e5ff', type: 'job' };
  }
  return null;
}

function getMMSize() {
  const w = (D.mm && D.mm.clientWidth) || 216;
  const h = (D.mm && D.mm.clientHeight) || 128;
  return { w, h };
}

function syncMinimapDPR() {
  if (!D.mm) return;
  const pr = GameState.O.perf ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const { w, h } = getMMSize();
  _mmW = w;
  _mmH = h;
  _mmPr = pr;
  const pw = Math.round(w * pr);
  const ph = Math.round(h * pr);
  if (D.mm.width !== pw || D.mm.height !== ph) {
    D.mm.width = pw;
    D.mm.height = ph;
  }
}

function syncMapBounds() {
  const b = GameState.world && GameState.world.mapBounds;
  let minX = (b && Number.isFinite(b.minX)) ? b.minX : -260;
  let maxX = (b && Number.isFinite(b.maxX)) ? b.maxX : 260;
  let minZ = (b && Number.isFinite(b.minZ)) ? b.minZ : -260;
  let maxZ = (b && Number.isFinite(b.maxZ)) ? b.maxZ : 260;
  if (Array.isArray(OFFROAD_PENINSULA_POLY) && OFFROAD_PENINSULA_POLY.length) {
    for (let i = 0; i < OFFROAD_PENINSULA_POLY.length; i++) {
      const pt = OFFROAD_PENINSULA_POLY[i];
      if (!pt) continue;
      if (pt[0] - 24 < minX) minX = pt[0] - 24;
      if (pt[0] + 24 > maxX) maxX = pt[0] + 24;
      if (pt[1] - 24 < minZ) minZ = pt[1] - 24;
      if (pt[1] + 24 > maxZ) maxZ = pt[1] + 24;
    }
  }
  _mb = { minX, maxX, minZ, maxZ };
  return _mb;
}

/* Sombreado topográfico suave + costa rocosa orgánica y agua alrededor de todo el mapa */
function drawTopography(ctx, W, H, toX, toZ, bounds, stepWorld) {
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const cols = Math.ceil(spanX / stepWorld);
  const rows = Math.ceil(spanZ / stepWorld);
  const cellW = (stepWorld / spanX) * W + 1.2;
  const cellH = (stepWorld / spanZ) * H + 1.2;
  for (let iz = 0; iz < rows; iz++) {
    const wz = bounds.minZ + (iz + 0.5) * stepWorld;
    const py = toZ(wz) - cellH * 0.5;
    for (let ix = 0; ix < cols; ix++) {
      const wx = bounds.minX + (ix + 0.5) * stepWorld;
      const h = onSlab(wx, wz);
      const px = toX(wx) - cellW * 0.5;
      if (h <= 0.28) {
        if (h > -0.45) {
          ctx.fillStyle = '#3b7c96';
          ctx.fillRect(px, py, cellW, cellH);
        }
        continue;
      }
      if (h < 1.15) ctx.fillStyle = '#686358';
      else if (h < 2.15) ctx.fillStyle = '#7e786a';
      else if (h > 24.5) ctx.fillStyle = '#7f9262';
      else if (h > 17) ctx.fillStyle = '#7c815c';
      else if (h > 10) ctx.fillStyle = '#6c8252';
      else ctx.fillStyle = '#587046';
      ctx.fillRect(px, py, cellW, cellH);
    }
  }
}

/* Traza las rutas reales (curvas + Villa del Cerro) o el cuadrante clásico si se usa world.js */
function drawRoadsLayer(ctx, toX, toZ, scale, drawLines) {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (routes && routes.length) {
    /* Zona de Parque Débora Céspedes (verde) + Pista de Skate + Explanada del Cerro (hormigón al Sur) */
    const expPoly = GameState.world && GameState.world.mapExplanada;
    if (expPoly && expPoly.length >= 3) {
      ctx.fillStyle = '#4e8a3f';
      ctx.beginPath();
      for (let i = 0; i < expPoly.length; i++) {
        const px = toX(expPoly[i][0]), pz = toZ(expPoly[i][1]);
        if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
      }
      ctx.closePath();
      ctx.fill();
      /* Explanada pavimentada + Hueco/Bowl de skate (norte-oeste) + Pista de Skate (abajo a la izquierda) */
      ctx.fillStyle = '#c8c2b6';
      ctx.fillRect(toX(463), toZ(97), 58 * scale, 17 * scale);
      ctx.fillStyle = '#d0cbc0';
      ctx.fillRect(toX(465), toZ(85), 20 * scale, 12 * scale);
      /* Bowl / hueco hundido de skate + rampa curva elevada en su borde Norte */
      ctx.fillStyle = '#9e998e';
      ctx.beginPath();
      ctx.ellipse(toX(475), toZ(90.5), 6.8 * scale, 4.4 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#dce3e8';
      ctx.lineWidth = Math.max(0.8, 0.7 * scale);
      ctx.stroke();
      /* Arco del relieve / rampa elevada desde el SE/derecha hacia el NO */
      ctx.strokeStyle = '#e0dbd0';
      ctx.lineWidth = Math.max(1.4, 2.4 * scale);
      ctx.beginPath();
      ctx.ellipse(toX(475), toZ(90.5), 8.2 * scale, 5.4 * scale, 0, -0.84 * Math.PI, 0.32 * Math.PI);
      ctx.stroke();
      /* Pista de Skate street abajo a la izquierda dentro de la Explanada */
      ctx.fillStyle = '#dad5ca';
      ctx.fillRect(toX(464), toZ(100), 20 * scale, 12 * scale);
      /* Techito / pérgola al borde Norte del piso de cemento */
      ctx.fillStyle = '#8b867d';
      ctx.fillRect(toX(486), toZ(97.1), 28 * scale, 4.6 * scale);
      /* Cancha de fútbol 5 verde */
      ctx.fillStyle = '#2b6b3a';
      ctx.fillRect(toX(465.5), toZ(4), 14 * scale, 20 * scale);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.7, 0.5 * scale);
      ctx.strokeRect(toX(465.5), toZ(4), 14 * scale, 20 * scale);
      /* Cancha polideportiva de hormigón */
      ctx.fillStyle = '#c5c0b5';
      ctx.fillRect(toX(466), toZ(31), 20 * scale, 14 * scale);
      ctx.strokeRect(toX(466), toZ(31), 20 * scale, 14 * scale);
      /* Plaza circular */
      ctx.fillStyle = '#a8b4c0';
      ctx.beginPath();
      ctx.arc(toX(471), toZ(78.5), 4.6 * scale, 0, Math.PI * 2);
      ctx.fill();
      /* Senderos curvos continuos del parque */
      const pPaths = GameState.world && GameState.world.mapParkPaths;
      if (pPaths && pPaths.length) {
        ctx.strokeStyle = '#d6d1c6';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let k = 0; k < pPaths.length; k++) {
          const pp = pPaths[k];
          if (!pp.pts || pp.pts.length < 2) continue;
          ctx.lineWidth = Math.max(1.0, pp.width * scale);
          ctx.beginPath();
          for (let i = 0; i < pp.pts.length; i++) {
            const px = toX(pp.pts[i][0]), pz = toZ(pp.pts[i][1]);
            if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
          }
          ctx.stroke();
        }
      }
    }
    /* Senderos curvos y plazoleta de Parque Carlos Vaz Ferreira */
    const vazPaths = GameState.world && GameState.world.mapVazFerreiraPaths;
    if (vazPaths && vazPaths.length) {
      ctx.strokeStyle = '#cfc8b8';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let k = 0; k < vazPaths.length; k++) {
        const vp = vazPaths[k];
        if (!vp.pts || vp.pts.length < 2) continue;
        ctx.lineWidth = Math.max(1.0, vp.width * scale);
        ctx.beginPath();
        for (let i = 0; i < vp.pts.length; i++) {
          const px = toX(vp.pts[i][0]), pz = toZ(vp.pts[i][1]);
          if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
        }
        ctx.stroke();
      }
      const vazPl = GameState.world && GameState.world.mapVazPlaza;
      ctx.fillStyle = '#c8c1b2';
      ctx.beginPath();
      ctx.arc(toX(vazPl ? vazPl.x : -68), toZ(vazPl ? vazPl.z : 268), (vazPl ? vazPl.r : 7.4) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    /* Terminal del Cerro vieja desactivada en minimapa/mapa HD (reemplazada por maqueta 2D en el piso) */
    const termC = null;
    const fillPoly2D = (poly, fill, stroke, lw) => {
      if (!poly || poly.length < 3) return;
      ctx.beginPath();
      for (let pi = 0; pi < poly.length; pi++) {
        const px = toX(poly[pi][0]), pz = toZ(poly[pi][1]);
        if (pi === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
    };
    if (termC) {
      /* Explanada asfaltada completa de la playa de ómnibus (conecta limpio con los lazos viales) */
      fillPoly2D(termC.yardMain, '#383c42');
      fillPoly2D(termC.yardShort, '#383c42');
      /* Patio abierto verde NO detrás del Ala Corta */
      fillPoly2D(termC.wedgeLawn, '#4f8c42');
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    /* Borde/banquina sutil */
    ctx.strokeStyle = '#6c7075';
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i];
      if (!r.pts || r.pts.length < 2) continue;
      ctx.lineWidth = Math.max(2, (r.width + 1.6) * scale);
      ctx.beginPath();
      for (let j = 0; j < r.pts.length; j++) {
        const px = toX(r.pts[j][0]), pz = toZ(r.pts[j][1]);
        if (j === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
      }
      ctx.stroke();
    }
    /* Asfalto */
    ctx.strokeStyle = '#383c42';
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i];
      if (!r.pts || r.pts.length < 2) continue;
      ctx.lineWidth = Math.max(1.5, r.width * scale);
      ctx.beginPath();
      for (let j = 0; j < r.pts.length; j++) {
        const px = toX(r.pts[j][0]), pz = toZ(r.pts[j][1]);
        if (j === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
      }
      ctx.stroke();
    }
    /* Líneas amarillas centrales en mapa HD */
    if (drawLines) {
      ctx.strokeStyle = 'rgba(232,200,74,0.75)';
      ctx.lineWidth = Math.max(1, 0.9 * scale);
      ctx.setLineDash([5, 5]);
      for (let i = 0; i < routes.length; i++) {
        const r = routes[i];
        if (!r.pts || r.pts.length < 2) continue;
        ctx.beginPath();
        for (let j = 0; j < r.pts.length; j++) {
          const px = toX(r.pts[j][0]), pz = toZ(r.pts[j][1]);
          if (j === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    /* Isla verde de la rotonda */
    const rot = GameState.world.mapRotonda;
    if (rot) {
      ctx.fillStyle = '#4f9a45';
      ctx.beginPath();
      ctx.arc(toX(rot.x), toZ(rot.z), rot.r * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b8b2a6';
      ctx.lineWidth = Math.max(1, 0.8 * scale);
      ctx.stroke();
    }
    /* Terminal del Cerro calibrada (sobre rutas: playa de hormigón + 8 dársenas diagonales, isletas verdes, módulos azules y cubierta azul cobalto) */
    if (termC) {
      /* Playa de hormigón de estacionamiento diagonal */
      fillPoly2D(termC.apronPoly, '#aba79c', '#7c7970', Math.max(0.8, 0.7 * scale));
      /* Isletas verdes de la curva Este (Ramón Tabárez) y curva NO (Turquía) */
      fillPoly2D(termC.eastIsland, '#4f9a45', '#c7c2b6', Math.max(0.9, 0.8 * scale));
      fillPoly2D(termC.nwIsland,   '#4f9a45', '#c7c2b6', Math.max(0.9, 0.8 * scale));
      /* 8 dársenas diagonales en espina de pescado */
      if (termC.diagBays) {
        for (let bi = 0; bi < termC.diagBays.length; bi++) {
          const bay = termC.diagBays[bi];
          ctx.save();
          ctx.translate(toX(bay.x), toZ(bay.z));
          ctx.rotate(-bay.a);
          ctx.strokeStyle = 'rgba(245,248,252,0.85)';
          ctx.lineWidth = Math.max(0.7, 0.6 * scale);
          ctx.strokeRect(-1.55 * scale, -5.3 * scale, 3.1 * scale, 10.6 * scale);
          if (bi < 6) {
            ctx.fillStyle = '#edf1f5';
            ctx.fillRect(-1.15 * scale, -4.8 * scale, 2.3 * scale, 9.6 * scale);
          }
          ctx.restore();
        }
      }
      /* 4 módulos traseros de techo azul/celeste */
      if (termC.modRoofs) {
        const modCols = ['#4d7b99', '#1273db', '#1588b8', '#1273db'];
        for (let mi = 0; mi < termC.modRoofs.length; mi++) {
          fillPoly2D(termC.modRoofs[mi], modCols[mi % modCols.length], '#08478f', Math.max(0.8, 0.65 * scale));
        }
      }
      /* Glorieta gris hexagonal en la proa Sur */
      if (termC.glorieta) {
        ctx.fillStyle = '#bfc5cc';
        ctx.strokeStyle = '#5c6670';
        ctx.lineWidth = Math.max(0.9, 0.7 * scale);
        ctx.beginPath();
        ctx.arc(toX(termC.glorieta.x), toZ(termC.glorieta.z), termC.glorieta.r * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      /* Gran cubierta azul cobalto facetada en V/L */
      fillPoly2D(termC.roofPoly, '#0c6fd8', '#06458f', Math.max(1.2, 1.15 * scale));
      /* Ícono azul de bus STM sobre la proa Este de la terminal */
      const ix = toX(termC.x + 22), iz = toZ(termC.z + 12);
      const ir = Math.max(5.5, 6.4 * scale);
      ctx.fillStyle = '#0c6fd8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.2, 1.1 * scale);
      ctx.beginPath();
      ctx.arc(ix, iz, ir, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ix - ir * 0.44, iz - ir * 0.44, ir * 0.88, ir * 0.84);
      ctx.fillStyle = '#0c6fd8';
      ctx.fillRect(ix - ir * 0.34, iz - ir * 0.34, ir * 0.68, ir * 0.36);
      ctx.fillStyle = '#f2c037';
      ctx.fillRect(ix - ir * 0.34, iz + ir * 0.14, ir * 0.18, ir * 0.14);
      ctx.fillRect(ix + ir * 0.16, iz + ir * 0.14, ir * 0.18, ir * 0.14);
    }
    /* Playa del Cerro, extensión curva oeste, Rambla de ladrillos, parque verde, cancha azul y canchas de vóley */
    const bch = GameState.world.mapBeach;
    if (bch) {
      const swc = bch.swCurve;
      if (swc && swc.length >= 2) {
        /* Franja verde costera curva */
        ctx.fillStyle = '#4b8c3b';
        ctx.beginPath();
        for (let i = 0; i < swc.length; i++) {
          const px = toX(swc[i].x), pz = toZ(swc[i].parkStart);
          if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
        }
        for (let i = swc.length - 1; i >= 0; i--) {
          ctx.lineTo(toX(swc[i].x), toZ(swc[i].sandStart));
        }
        ctx.closePath();
        ctx.fill();

        /* Franja curva de arena de Playa del Cerro extendida */
        ctx.fillStyle = '#e6cf9e';
        ctx.beginPath();
        for (let i = 0; i < swc.length; i++) {
          const px = toX(swc[i].x), pz = toZ(swc[i].sandStart);
          if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
        }
        for (let i = swc.length - 1; i >= 0; i--) {
          ctx.lineTo(toX(swc[i].x), toZ(swc[i].waterStart));
        }
        ctx.closePath();
        ctx.fill();

        /* Orilla de espuma clara */
        ctx.strokeStyle = 'rgba(234,246,250,0.75)';
        ctx.lineWidth = Math.max(1.2, 2.2 * scale);
        ctx.beginPath();
        for (let i = 0; i < swc.length; i++) {
          const px = toX(swc[i].x), pz = toZ(swc[i].waterStart);
          if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
        }
        ctx.stroke();
      } else {
        const bx0 = toX(bch.x0), bw = (bch.x1 - bch.x0) * scale;
        ctx.fillStyle = '#4b8c3b';
        ctx.fillRect(bx0, toZ(bch.parkZ0), bw, (bch.parkZ1 - bch.parkZ0) * scale);
        ctx.fillStyle = '#e6cf9e';
        ctx.fillRect(bx0, toZ(bch.sandZ0), bw, (bch.sandZ1 - bch.sandZ0) * scale);
        ctx.fillStyle = '#3b7c96';
        ctx.fillRect(bx0, toZ(bch.waterZ0), bw, (bch.waterZ1 - bch.waterZ0) * scale);
      }

      /* Vereda de piedritas y muro de ladrillos clásicos de Playa del Cerro */
      const bx0 = toX(bch.x0), bw = (bch.x1 - bch.x0) * scale;
      ctx.fillStyle = '#c4bfb4';
      ctx.fillRect(bx0, toZ(bch.promZ0), bw, (bch.promZ1 - bch.promZ0) * scale);
      ctx.fillStyle = '#9c422c';
      ctx.fillRect(bx0, toZ(bch.promZ1) - Math.max(1, 0.9 * scale), bw, Math.max(1.5, 1.2 * scale));

      if (bch.court) {
        const ct = bch.court;
        ctx.fillStyle = '#1c5ea8';
        ctx.fillRect(toX(ct.x - ct.w / 2), toZ(ct.z - ct.d / 2), ct.w * scale, ct.d * scale);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, 0.6 * scale);
        ctx.strokeRect(toX(ct.x - ct.w / 2), toZ(ct.z - ct.d / 2), ct.w * scale, ct.d * scale);
      }
      if (bch.volleyballCourts) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, 0.6 * scale);
        for (let vi = 0; vi < bch.volleyballCourts.length; vi++) {
          const vc = bch.volleyballCourts[vi];
          ctx.save();
          ctx.translate(toX(vc.x), toZ(vc.z));
          ctx.rotate(-vc.rot);
          ctx.strokeRect(-vc.w * 0.5 * scale, -vc.d * 0.5 * scale, vc.w * scale, vc.d * scale);
          ctx.beginPath();
          ctx.moveTo(0, -vc.d * 0.5 * scale);
          ctx.lineTo(0, vc.d * 0.5 * scale);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  } else {
    ctx.fillStyle = '#3d4147';
    ctx.fillRect(toX(-196), toZ(-196), 392 * scale, 392 * scale);
    if (drawLines) {
      ctx.strokeStyle = '#e8c84a';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 6]);
      for (let q = 0; q <= 8; q++) {
        const v = toX(-192 + q * 48);
        const vz = toZ(-192 + q * 48);
        ctx.beginPath();
        ctx.moveTo(v, toZ(-196)); ctx.lineTo(v, toZ(196));
        ctx.moveTo(toX(-196), vz); ctx.lineTo(toX(196), vz);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }
}

function drawDealershipOnMap(ctx, toX, toZ, scale, hd) {
  const dm = GameState.world && GameState.world.dealershipMapData;
  if (!dm) return;
  ctx.save();

  /* 1. Camino curvo de pedregullo (textura/franja sobre el terreno original) */
  if (dm.pts && dm.pts.length >= 2) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < dm.pts.length; i++) {
      const px = toX(dm.pts[i].x), pz = toZ(dm.pts[i].z);
      if (i) ctx.lineTo(px, pz); else ctx.moveTo(px, pz);
    }
    ctx.strokeStyle = '#6c675d';
    ctx.lineWidth = Math.max(2.2, (dm.pathHalfW * 2 + 0.5) * scale);
    ctx.stroke();
    ctx.strokeStyle = '#a69f90';
    ctx.lineWidth = Math.max(1.6, dm.pathHalfW * 2 * scale);
    ctx.stroke();
    if (hd) {
      ctx.setLineDash([2.2, 3.0]);
      ctx.strokeStyle = 'rgba(72,68,60,0.45)';
      ctx.lineWidth = Math.max(1, 0.9 * scale);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /* 2. Terraza rotada, rampita de acceso, nave del taller y estacionamiento */
  ctx.translate(toX(dm.cx), toZ(dm.cz));
  ctx.rotate(-(dm.rotY || 0));

  /* Rampita de hormigón conectando el camino con el frente del taller */
  const rW = (dm.rampLen || 2.2) * scale;
  const rH = (dm.pathHalfW * 2 + 0.1) * scale;
  ctx.fillStyle = '#7b7e84';
  ctx.fillRect((-4.85 - (dm.rampLen || 2.2)) * scale, (dm.gateLocalZ - dm.pathHalfW - 0.05) * scale, rW + 0.4 * scale, rH);

  /* Piso de asfalto oscuro (solo bajo el taller y la zona derecha de estacionamientos) */
  ctx.fillStyle = '#22262f';
  ctx.fillRect(-4.85 * scale, -11.65 * scale, 18.7 * scale, 30.15 * scale);
  if (hd) {
    ctx.strokeStyle = '#4b4f58';
    ctx.lineWidth = Math.max(1, 0.4 * scale);
    ctx.strokeRect(-4.85 * scale, -11.65 * scale, 18.7 * scale, 30.15 * scale);
  }

  /* Edificio del taller (hx = -4.5, hz = -5.8, 18.7 × 11.7 m) */
  ctx.fillStyle = '#3b404b';
  ctx.fillRect(-4.85 * scale, -11.65 * scale, 18.7 * scale, 11.7 * scale);
  if (hd) {
    ctx.strokeStyle = '#d6960a';
    ctx.lineWidth = Math.max(1, 0.45 * scale);
    ctx.strokeRect(-4.85 * scale, -11.65 * scale, 18.7 * scale, 11.7 * scale);
    /* Zona de estacionamiento exterior (lado derecho/Sur, al fondo del piso) */
    ctx.fillStyle = '#1b1e24';
    ctx.fillRect(4.4 * scale, 2.8 * scale, 9.0 * scale, 14.8 * scale);
  }
  ctx.restore();
}

function drawOffroadCircuitOnMap(ctx, toX, toZ, scale, hd) {
  ctx.save();
  /* 1. Península de pasto del Circuito Off-Road */
  if (Array.isArray(OFFROAD_PENINSULA_POLY) && OFFROAD_PENINSULA_POLY.length >= 3) {
    ctx.beginPath();
    for (let i = 0; i < OFFROAD_PENINSULA_POLY.length; i++) {
      const pt = OFFROAD_PENINSULA_POLY[i];
      const px = toX(pt[0]), pz = toZ(pt[1]);
      if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
    }
    ctx.closePath();
    ctx.fillStyle = '#4e6f3d';
    ctx.fill();
    ctx.strokeStyle = '#756f60';
    ctx.lineWidth = Math.max(1.2, 2.2 * scale);
    ctx.stroke();
  }

  /* 2. Camino de acceso de pedregullo */
  if (OFFROAD_GRAVEL_ROAD && Array.isArray(OFFROAD_GRAVEL_ROAD.pts) && OFFROAD_GRAVEL_ROAD.pts.length >= 2) {
    const gw = (OFFROAD_GRAVEL_ROAD.width || 10.5) * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < OFFROAD_GRAVEL_ROAD.pts.length; i++) {
      const pt = OFFROAD_GRAVEL_ROAD.pts[i];
      const px = toX(pt[0]), pz = toZ(pt[1]);
      if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
    }
    ctx.strokeStyle = '#5e584d';
    ctx.lineWidth = Math.max(2.6, gw + 1.4 * scale);
    ctx.stroke();
    ctx.strokeStyle = '#a39884';
    ctx.lineWidth = Math.max(1.8, gw);
    ctx.stroke();
  }

  /* 3. Pista de tierra del circuito (loop cerrado) */
  if (Array.isArray(OFFROAD_TRACK_LOOP) && OFFROAD_TRACK_LOOP.length >= 3) {
    const tw = (OFFROAD_TRACK_WIDTH || 10.5) * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < OFFROAD_TRACK_LOOP.length; i++) {
      const pt = OFFROAD_TRACK_LOOP[i];
      const px = toX(pt.x), pz = toZ(pt.z);
      if (i === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
    }
    ctx.closePath();
    ctx.strokeStyle = '#6b4222';
    ctx.lineWidth = Math.max(3.2, tw + 2.2 * scale);
    ctx.stroke();
    ctx.strokeStyle = '#b97c46';
    ctx.lineWidth = Math.max(2.2, tw);
    ctx.stroke();
    if (hd) {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255,224,178,0.45)';
      ctx.lineWidth = Math.max(1, 0.9 * scale);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /* 4. Línea de largada / meta cuadriculada */
  if (OFFROAD_START_LINE && Number.isFinite(OFFROAD_START_LINE.x)) {
    const sx = toX(OFFROAD_START_LINE.x);
    const sz = toZ(OFFROAD_START_LINE.z);
    const ang = Math.atan2(OFFROAD_START_LINE.dirX || 0, OFFROAD_START_LINE.dirZ || 1);
    const halfW = Math.max(3.5, (OFFROAD_TRACK_WIDTH || 10.5) * 0.55 * scale);
    ctx.save();
    ctx.translate(sx, sz);
    ctx.rotate(-ang);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-halfW, -1.8, halfW * 2, 3.6);
    ctx.fillStyle = '#111111';
    const segs = 4;
    const sw = (halfW * 2) / segs;
    for (let i = 0; i < segs; i += 2) {
      ctx.fillRect(-halfW + i * sw, -1.8, sw, 1.8);
      ctx.fillRect(-halfW + (i + 1) * sw, 0, sw, 1.8);
    }
    ctx.restore();
  }
  ctx.restore();
}

function buildMinimapBase() {
  const b = syncMapBounds();
  const { sl, sp, hb, LM } = GameState.world;
  const pois = dedupeLandmarks(LM);
  mapc = document.createElement('canvas');
  mapc.width = Math.round((b.maxX - b.minX) * MS);
  mapc.height = Math.round((b.maxZ - b.minZ) * MS);
  const mg = mapc.getContext('2d');
  mg.fillStyle = '#2d647c';
  mg.fillRect(0, 0, mapc.width, mapc.height);
  drawTopography(mg, mapc.width, mapc.height, mx, mz, b, 8);
  drawOffroadCircuitOnMap(mg, mx, mz, MS, false);
  drawRoadsLayer(mg, mx, mz, MS, false);
  for (const o of sl) {
    const sw = o.sx || 36, sz = o.sz || 36;
    if (sw < 16 && sz < 16) continue; /* Omitir cimientos chicos en minimapa */
    mg.fillStyle = '#9b9b94';
    mg.fillRect(mx(o.x - sw / 2), mz(o.z - sz / 2), sw * MS, sz * MS);
  }
  for (const s of sp) {
    mg.fillStyle = '#' + ((s[2] ?? 0x888888) | 0).toString(16).padStart(6, '0');
    const w = s[3] ? 90 : 34;
    mg.fillRect(mx(s[0] - w / 2), mz(s[1] - w / 2), w * MS, w * MS);
  }
  drawDealershipOnMap(mg, mx, mz, MS, false);
  for (const h of hb) {
    mg.fillStyle = '#' + ((h.c ?? 0x9a9a9a) | 0).toString(16).padStart(6, '0');
    mg.fillRect(mx(h.x - h.sx / 2), mz(h.z - h.sz / 2), h.sx * MS, h.sz * MS);
  }
  mg.font = '700 10.5px "Segoe UI",system-ui,sans-serif';
  mg.textAlign = 'center';
  for (const l of pois) {
    mg.fillStyle = '#e53935'; mg.fillRect(mx(l.x) - 3, mz(l.z) - 3, 6, 6);
    mg.lineWidth = 2.6; mg.strokeStyle = 'rgba(0,0,0,0.9)'; mg.strokeText(l.n, mx(l.x), mz(l.z) - 6);
    mg.fillStyle = '#f8fafc'; mg.fillText(l.n, mx(l.x), mz(l.z) - 6);
  }
}

export function drawMM() {
  if (!mmCtx || !mapc || !D.mm) return;
  const { G, P, runtime, world } = GameState;
  const c = mmCtx;
  const w = _mmW, h = _mmH, pr = _mmPr;
  const cx = w * 0.5, cy = h * 0.5;
  const k = (110 / 120) * _mmZoom;
  const a = P.veh ? P.veh.a : P.a;
  const po = G.inside >= 0 && G.out ? G.out : P;
  const rotOn = !!GameState.O.rotRadar;
  const heading = P.veh ? P.veh.a : (Number.isFinite(GameState.input.camYaw) ? GameState.input.camYaw : P.a);
  const mapRot = rotOn ? (heading - Math.PI) : 0;
  const cosR = rotOn ? Math.cos(mapRot) : 1;
  const sinR = rotOn ? Math.sin(mapRot) : 0;

  _lastMmX = po.x;
  _lastMmZ = po.z;
  _lastMmA = a;
  _lastMmZoom = _mmZoom;
  _lastMmRot = mapRot;

  const mapPt = (wx, wz, out) => {
    const dx0 = (wx - po.x) * k;
    const dz0 = (wz - po.z) * k;
    if (rotOn) {
      out.dx = dx0 * cosR - dz0 * sinR;
      out.dz = dx0 * sinR + dz0 * cosR;
    } else {
      out.dx = dx0;
      out.dz = dz0;
    }
    out.x = cx + out.dx;
    out.y = cy + out.dz;
    return out;
  };
  const _pt = { x: 0, y: 0, dx: 0, dz: 0 };

  c.setTransform(pr, 0, 0, pr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.save();
  c.beginPath(); c.rect(0, 0, w, h); c.clip();
  c.fillStyle = '#566b45';
  c.fillRect(0, 0, w, h);
  c.imageSmoothingEnabled = !GameState.O.perf;

  if (rotOn) {
    const halfDiag = Math.hypot(cx, cy) + 2;
    const srcSpan = (halfDiag * 2 / k) * MS;
    c.save();
    c.translate(cx, cy);
    c.rotate(mapRot);
    c.drawImage(mapc, mx(po.x) - srcSpan * 0.5, mz(po.z) - srcSpan * 0.5, srcSpan, srcSpan, -halfDiag, -halfDiag, halfDiag * 2, halfDiag * 2);
    c.restore();
  } else {
    const sw = (w / k) * MS;
    const sh = (h / k) * MS;
    c.drawImage(mapc, mx(po.x) - sw / 2, mz(po.z) - sh / 2, sw, sh, 0, 0, w, h);
  }

  const wLim = w + 8, hLim = h + 8;
  for (let i = 0; i < world.vehs.length; i++) {
    const v = world.vehs[i];
    if (!v.hid && !v._mpHiddenBy) {
      mapPt(v.x, v.z, _pt);
      if (_pt.x < -8 || _pt.x > wLim || _pt.y < -8 || _pt.y > hLim) continue;
      const isBus = v.type === 'bus';
      const busRaging = isBus && GameState.hooks?.isBusRaging?.(v);
      c.fillStyle = busRaging
        ? ((Math.floor(performance.now() / 160) & 1) ? '#ff1744' : '#ffea00')
        : isBus
          ? (v.busColor || '#4caf50')
          : v.npcDriven ? '#e040fb' : v.isDucati ? '#e53935' : v.isGsxr ? '#f48fb1' : v.type === 'lambo' ? '#ff6d00' : v.type === 'huracan' ? '#ffd54f' : v.type === 'pagani' ? '#9e9e9e' : v.type === 'bmw_m1' ? '#ec407a' : v.type === 'sl_r129' ? '#f06292' : v.type === 'corvette' ? '#d8dee9' : v.type === 'saveiro' ? '#ffffff' : v.type === 'rolls' ? '#e2e8f0' : v.type === 'cle53' ? '#cbd5e1' : v.type === 'electric' ? '#00e5ff' : v.type === 'patrol' ? '#2979ff' : '#fdd835';
      const sz = (isBus || v.npcDriven) ? (isBus ? 6 : 5) : 4;
      c.fillRect(_pt.x - sz / 2, _pt.y - sz / 2, sz, sz);
      if (isBus && v.busLine) {
        c.font = 'bold 8px sans-serif';
        c.textAlign = 'center';
        c.fillStyle = '#000';
        c.fillText(v.busLine, _pt.x + 1, _pt.y - 5);
        c.fillStyle = busRaging ? '#ff5252' : '#fff';
        c.fillText(v.busLine, _pt.x, _pt.y - 6);
      }
    }
  }
  /* Zona de búsqueda y conos de visión policial en minimapa (solo cuando estás buscado) */
  const wantSearch = P.want > 0 && GameState.fx && GameState.fx.wantedSearch && GameState.fx.wantedSearch.active ? GameState.fx.wantedSearch : null;
  if (wantSearch) {
    if (!wantSearch.spotted && Number.isFinite(wantSearch.x) && Number.isFinite(wantSearch.z)) {
      mapPt(wantSearch.x, wantSearch.z, _pt);
      const rPx = (wantSearch.radius || 65) * k;
      if (_pt.x + rPx >= -12 && _pt.x - rPx <= w + 12 && _pt.y + rPx >= -12 && _pt.y - rPx <= h + 12) {
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.005);
        c.save();
        c.beginPath();
        c.arc(_pt.x, _pt.y, rPx, 0, Math.PI * 2);
        c.fillStyle = 'rgba(41,121,255,' + (0.08 + pulse * 0.05).toFixed(3) + ')';
        c.fill();
        c.setLineDash([4, 3]);
        c.strokeStyle = 'rgba(120,190,255,' + (0.45 + pulse * 0.25).toFixed(3) + ')';
        c.lineWidth = 1.4;
        c.stroke();
        c.setLineDash([]);
        if (_pt.x >= -6 && _pt.x <= w + 6 && _pt.y >= -6 && _pt.y <= h + 6) {
          c.beginPath();
          c.arc(_pt.x, _pt.y, 2.5, 0, Math.PI * 2);
          c.fillStyle = 'rgba(180,225,255,0.85)';
          c.fill();
        }
        c.restore();
      }
    }
    const drawMmCone = (wx, wz, ang, rangeW, halfFov, spottedNow) => {
      mapPt(wx, wz, _pt);
      const rPx = rangeW * k;
      if (_pt.x + rPx < -8 || _pt.x - rPx > wLim || _pt.y + rPx < -8 || _pt.y - rPx > hLim) return;
      const fx = Math.sin(ang), fz = Math.cos(ang);
      const sfx = rotOn ? (fx * cosR - fz * sinR) : fx;
      const sfz = rotOn ? (fx * sinR + fz * cosR) : fz;
      const sAng = Math.atan2(sfz, sfx);
      c.beginPath();
      c.moveTo(_pt.x, _pt.y);
      c.arc(_pt.x, _pt.y, rPx, sAng - halfFov, sAng + halfFov);
      c.closePath();
      c.fillStyle = spottedNow ? 'rgba(255,70,70,0.28)' : 'rgba(66,165,245,0.22)';
      c.fill();
      c.strokeStyle = spottedNow ? 'rgba(255,120,120,0.52)' : 'rgba(130,205,255,0.42)';
      c.lineWidth = 0.9;
      c.stroke();
    };
    const carConeR = P.veh ? COP_VISION.carRangeVeh : COP_VISION.carRange;
    const offConeR = P.veh ? COP_VISION.offRangeVeh : COP_VISION.offRange;
    c.save();
    for (let i = 0; i < world.cops.length; i++) {
      const o = world.cops[i];
      drawMmCone(o.x, o.z, o.a, carConeR, COP_VISION.carHalfFov, !!o.seesPlayer);
      if (o.of && !(o.of.dn > 0)) {
        const oa = o.of.m ? o.of.m.rotation.y : 0;
        drawMmCone(o.of.x, o.of.z, oa, offConeR, COP_VISION.offHalfFov, !!o.of._seesPlayer);
      }
    }
    for (let i = 0; i < looseOfficers.length; i++) {
      const o = looseOfficers[i];
      if (!o || o.dn > 0) continue;
      const oa = o.m ? o.m.rotation.y : 0;
      drawMmCone(o.x, o.z, oa, offConeR, COP_VISION.offHalfFov, !!o._seesPlayer);
    }
    c.restore();
  }

  c.fillStyle = '#2979ff';
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i];
    mapPt(o.x, o.z, _pt);
    if (_pt.x < -8 || _pt.x > wLim || _pt.y < -8 || _pt.y > hLim) continue;
    c.fillStyle = o.seesPlayer ? '#ff3d3d' : '#2979ff';
    c.fillRect(_pt.x - 3, _pt.y - 3, 6, 6);
    if (o.of && !(o.of.dn > 0)) {
      mapPt(o.of.x, o.of.z, _pt);
      if (_pt.x >= -8 && _pt.x <= wLim && _pt.y >= -8 && _pt.y <= hLim) {
        c.fillStyle = o.of._seesPlayer ? '#ff5252' : '#40c4ff';
        c.fillRect(_pt.x - 2, _pt.y - 2, 4, 4);
      }
    }
  }
  if (P.want > 0) {
    for (let i = 0; i < looseOfficers.length; i++) {
      const o = looseOfficers[i];
      if (!o || o.dn > 0) continue;
      mapPt(o.x, o.z, _pt);
      if (_pt.x < -8 || _pt.x > wLim || _pt.y < -8 || _pt.y > hLim) continue;
      c.fillStyle = o._seesPlayer ? '#ff5252' : '#40c4ff';
      c.fillRect(_pt.x - 2, _pt.y - 2, 4, 4);
    }
  }
  c.fillStyle = '#2979ff';
  const syncCopsMm = getSyncedCopsForMap();
  for (let i = 0; i < syncCopsMm.length; i++) {
    const o = syncCopsMm[i];
    mapPt(o.x, o.z, _pt);
    if (_pt.x < -8 || _pt.x > wLim || _pt.y < -8 || _pt.y > hLim) continue;
    c.fillRect(_pt.x - 3, _pt.y - 3, 6, 6);
  }
  c.fillStyle = '#ff9800';
  for (let i = 0; i < world.shops.length; i++) {
    const o = world.shops[i];
    mapPt(o.x, o.z, _pt);
    if (_pt.x < -8 || _pt.x > wLim || _pt.y < -8 || _pt.y > hLim) continue;
    c.fillRect(_pt.x - 2, _pt.y - 2, 4, 4);
  }
  /* NPCs únicos (Gian, Alexandro, Dylan, El Reja / llave) con nombre en minimapa */
  const uniqueNpcs = getUniqueNpcsForMap();
  if (uniqueNpcs.length) {
    c.save();
    c.font = 'bold 6.5px "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'top';
    c.lineWidth = 1.6;
    for (let i = 0; i < uniqueNpcs.length; i++) {
      const npc = uniqueNpcs[i];
      mapPt(npc.x, npc.z, _pt);
      if (_pt.x < -10 || _pt.x > w + 10 || _pt.y < -10 || _pt.y > h + 10) continue;
      c.beginPath();
      c.arc(_pt.x, _pt.y, 2.4, 0, 7);
      c.fillStyle = npc.fill;
      c.fill();
      c.strokeStyle = npc.stroke;
      c.lineWidth = 0.8;
      c.stroke();
      c.lineWidth = 1.6;
      c.strokeStyle = '#000';
      c.strokeText(npc.name, _pt.x, _pt.y + 3);
      c.fillStyle = npc.textColor;
      c.fillText(npc.name, _pt.x, _pt.y + 3);
    }
    c.restore();
  }

  /* Ruta y Waypoint rosa */
  const WP = runtime.WP, rt = runtime.rt;
  const padX = cx - 8, padY = cy - 8;
  if (WP && rt.length > 1) {
    c.lineJoin = 'round';
    c.beginPath();
    for (let i = 0; i < rt.length; i++) {
      mapPt(rt[i].x, rt[i].z, _pt);
      if (i) c.lineTo(_pt.x, _pt.y); else c.moveTo(_pt.x, _pt.y);
    }
    c.strokeStyle = '#b565f0';
    c.lineWidth = 3;
    c.stroke();
  }
  if (WP) {
    mapPt(WP.x, WP.z, _pt);
    const sEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
    const dx = _pt.dx / sEdge, dz = _pt.dz / sEdge;
    c.beginPath(); c.arc(cx + dx, cy + dz, 5, 0, 7);
    c.fillStyle = '#b565f0'; c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
  }

  /* Ruta y Waypoint celeste (carrera paralela / contrarreloj) */
  const raceMm = GameState.race;
  const showRaceMm = !!(
    raceMm &&
    (raceMm.phase === 'braking' || raceMm.phase === 'countdown' || raceMm.phase === 'racing') &&
    raceMm.finish &&
    Number.isFinite(raceMm.finish.x) &&
    Number.isFinite(raceMm.finish.z)
  );
  if (showRaceMm) {
    const rrt = Array.isArray(raceMm.route) ? raceMm.route : [];
    if (rrt.length > 1) {
      c.lineJoin = 'round';
      c.beginPath();
      for (let i = 0; i < rrt.length; i++) {
        mapPt(rrt[i].x, rrt[i].z, _pt);
        if (i) c.lineTo(_pt.x, _pt.y); else c.moveTo(_pt.x, _pt.y);
      }
      c.strokeStyle = 'rgba(56,214,255,0.45)';
      c.lineWidth = 5;
      c.stroke();
      c.strokeStyle = '#38d6ff';
      c.lineWidth = 3;
      c.stroke();
    }
    const cpsMm = Array.isArray(raceMm.checkpoints) ? raceMm.checkpoints : [];
    const nextCpMm = Math.max(0, Math.min(cpsMm.length, raceMm.nextCheckpointIdx | 0));
    const finishUnlockedMm = nextCpMm >= cpsMm.length;

    /* Meta: más tenue/contorno mientras falten puntos de control obligatorios */
    mapPt(raceMm.finish.x, raceMm.finish.z, _pt);
    const rsEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
    const rdx = _pt.dx / rsEdge, rdz = _pt.dz / rsEdge;
    if (finishUnlockedMm) {
      c.beginPath(); c.arc(cx + rdx, cy + rdz, 5, 0, 7);
      c.fillStyle = '#38d6ff'; c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
    } else {
      c.beginPath(); c.arc(cx + rdx, cy + rdz, 4.5, 0, 7);
      c.fillStyle = 'rgba(56,214,255,0.2)'; c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 1.6; c.stroke();
    }

    /* Puntos de control obligatorios pendientes (futuros primero, activo encima) */
    for (let i = nextCpMm + 1; i < cpsMm.length; i++) {
      const cp = cpsMm[i];
      if (!cp || !Number.isFinite(cp.x) || !Number.isFinite(cp.z)) continue;
      mapPt(cp.x, cp.z, _pt);
      if (_pt.x < 6 || _pt.x > w - 6 || _pt.y < 6 || _pt.y > h - 6) continue;
      c.beginPath(); c.arc(_pt.x, _pt.y, 3.5, 0, 7);
      c.fillStyle = 'rgba(56,214,255,0.55)'; c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 1; c.stroke();
    }
    if (nextCpMm < cpsMm.length) {
      const cpA = cpsMm[nextCpMm];
      if (cpA && Number.isFinite(cpA.x) && Number.isFinite(cpA.z)) {
        mapPt(cpA.x, cpA.z, _pt);
        const cEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
        const cdx = _pt.dx / cEdge, cdz = _pt.dz / cEdge;
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
        c.beginPath(); c.arc(cx + cdx, cy + cdz, 7.2 + pulse * 2.6, 0, 7);
        c.strokeStyle = 'rgba(56,214,255,' + (0.45 + pulse * 0.35).toFixed(2) + ')';
        c.lineWidth = 1.6;
        c.stroke();
        c.beginPath(); c.arc(cx + cdx, cy + cdz, 5.5, 0, 7);
        c.fillStyle = '#38d6ff'; c.fill();
        c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
      }
    }
  }

  /* Marcadores de Carreras Callejeras 1v1 (rivales disponibles + rival activo en minimapa) */
  const srListMm = (typeof getStreetRacesList === 'function' ? getStreetRacesList() : null) || GameState.hooks?.getStreetRacesList?.() || [];
  for (let i = 0; i < srListMm.length; i++) {
    const r = srListMm[i];
    if (!r || r.won || r.active || !Number.isFinite(r.x) || !Number.isFinite(r.z)) continue;
    mapPt(r.x, r.z, _pt);
    if (_pt.x < -10 || _pt.x > w + 10 || _pt.y < -10 || _pt.y > h + 10) continue;
    c.save();
    c.translate(_pt.x, _pt.y);
    c.beginPath();
    c.arc(0, 0, 5.5, 0, Math.PI * 2);
    c.fillStyle = '#0b1018';
    c.fill();
    c.strokeStyle = '#f0c850';
    c.lineWidth = 1.6;
    c.stroke();
    c.fillStyle = '#ffffff';
    c.fillRect(-3, -3, 3, 3);
    c.fillRect(0, 0, 3, 3);
    c.fillStyle = '#38d6ff';
    c.fillRect(0, -3, 3, 3);
    c.fillRect(-3, 0, 3, 3);
    c.restore();
  }
  const srMm = (typeof getStreetRaceState === 'function' ? getStreetRaceState() : null) || GameState.hooks?.getStreetRaceState?.();
  if (srMm && srMm.active) {
    if (!showRaceMm) {
      const srCps = Array.isArray(srMm.checkpoints) ? srMm.checkpoints : [];
      const srNext = Math.max(0, Math.min(srCps.length, srMm.cpIdx | 0));
      if (Number.isFinite(srMm.finishX) && Number.isFinite(srMm.finishZ)) {
        mapPt(srMm.finishX, srMm.finishZ, _pt);
        const fsEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
        const fdx = _pt.dx / fsEdge, fdz = _pt.dz / fsEdge;
        c.beginPath(); c.arc(cx + fdx, cy + fdz, 5, 0, 7);
        c.fillStyle = srNext >= srCps.length ? '#f0c850' : 'rgba(56,214,255,0.28)';
        c.fill();
        c.strokeStyle = '#fff'; c.lineWidth = 1.8; c.stroke();
      }
      for (let i = srNext + 1; i < srCps.length; i++) {
        const cp = srCps[i];
        if (!cp || !Number.isFinite(cp.x) || !Number.isFinite(cp.z)) continue;
        mapPt(cp.x, cp.z, _pt);
        if (_pt.x < 6 || _pt.x > w - 6 || _pt.y < 6 || _pt.y > h - 6) continue;
        c.beginPath(); c.arc(_pt.x, _pt.y, 3.5, 0, 7);
        c.fillStyle = 'rgba(56,214,255,0.55)'; c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 1; c.stroke();
      }
      if (srNext < srCps.length) {
        const cpA = srCps[srNext];
        if (cpA && Number.isFinite(cpA.x) && Number.isFinite(cpA.z)) {
          mapPt(cpA.x, cpA.z, _pt);
          const cEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
          const cdx = _pt.dx / cEdge, cdz = _pt.dz / cEdge;
          c.beginPath(); c.arc(cx + cdx, cy + cdz, 5.5, 0, 7);
          c.fillStyle = '#38d6ff'; c.fill();
          c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
        }
      }
    }
    if (Number.isFinite(srMm.rivalX) && Number.isFinite(srMm.rivalZ)) {
      mapPt(srMm.rivalX, srMm.rivalZ, _pt);
      const rvEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
      const rvX = cx + _pt.dx / rvEdge, rvY = cy + _pt.dz / rvEdge;
      c.beginPath(); c.arc(rvX, rvY, 5, 0, Math.PI * 2);
      c.fillStyle = '#ff5252'; c.fill();
      c.strokeStyle = '#f0c850'; c.lineWidth = 2; c.stroke();
    }
  }

  /* Circuito Off-Road: ícono del paddock + checkpoints y rival en carrera activa (minimapa) */
  const orMm = GameState.hooks?.getOffroadRaceState?.();
  if (OFFROAD_NPC_ANCHOR && Number.isFinite(OFFROAD_NPC_ANCHOR.x) && !(orMm && orMm.active)) {
    mapPt(OFFROAD_NPC_ANCHOR.x, OFFROAD_NPC_ANCHOR.z, _pt);
    if (_pt.x >= -12 && _pt.x <= w + 12 && _pt.y >= -12 && _pt.y <= h + 12) {
      c.save();
      c.translate(_pt.x, _pt.y);
      c.beginPath();
      c.arc(0, 0, 6.2, 0, Math.PI * 2);
      c.fillStyle = '#18100a';
      c.fill();
      c.strokeStyle = '#f97316';
      c.lineWidth = 1.8;
      c.stroke();
      c.fillStyle = '#ffffff';
      c.fillRect(-3.2, -3.2, 3.2, 3.2);
      c.fillRect(0, 0, 3.2, 3.2);
      c.fillStyle = '#f97316';
      c.fillRect(0, -3.2, 3.2, 3.2);
      c.fillRect(-3.2, 0, 3.2, 3.2);
      c.restore();
    }
    if (Array.isArray(OFFROAD_NPC_SPOTS)) {
      for (let i = 0; i < OFFROAD_NPC_SPOTS.length; i++) {
        const sp = OFFROAD_NPC_SPOTS[i];
        if (!sp || !Number.isFinite(sp.npcX)) continue;
        mapPt(sp.npcX, sp.npcZ, _pt);
        if (_pt.x < -6 || _pt.x > w + 6 || _pt.y < -6 || _pt.y > h + 6) continue;
        c.beginPath();
        c.arc(_pt.x, _pt.y, 2.8, 0, Math.PI * 2);
        c.fillStyle = '#fb923c';
        c.fill();
        c.strokeStyle = '#111';
        c.lineWidth = 1;
        c.stroke();
      }
    }
  }
  if (orMm && orMm.active) {
    const orCps = Array.isArray(orMm.checkpoints) ? orMm.checkpoints : [];
    const orNext = cl(orMm.cpIdx | 0, 0, Math.max(0, orCps.length - 1));
    for (let i = 0; i < orCps.length; i++) {
      if (i === orNext) continue;
      const cp = orCps[i];
      if (!cp || !Number.isFinite(cp.x) || !Number.isFinite(cp.z)) continue;
      mapPt(cp.x, cp.z, _pt);
      if (_pt.x < 5 || _pt.x > w - 5 || _pt.y < 5 || _pt.y > h - 5) continue;
      c.beginPath(); c.arc(_pt.x, _pt.y, 3.0, 0, Math.PI * 2);
      c.fillStyle = i === orCps.length - 1 ? 'rgba(250,204,21,0.65)' : 'rgba(255,149,0,0.45)';
      c.fill();
    }
    const activeOrCp = orCps[orNext];
    if (activeOrCp && Number.isFinite(activeOrCp.x) && Number.isFinite(activeOrCp.z)) {
      mapPt(activeOrCp.x, activeOrCp.z, _pt);
      const oEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
      const odx = _pt.dx / oEdge, odz = _pt.dz / oEdge;
      c.beginPath(); c.arc(cx + odx, cy + odz, 5.8, 0, Math.PI * 2);
      c.fillStyle = (orNext === orCps.length - 1 && orMm.lap >= orMm.totalLaps) ? '#22c55e' : '#ff9500';
      c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
    }
    if (Number.isFinite(orMm.rivalX) && Number.isFinite(orMm.rivalZ)) {
      mapPt(orMm.rivalX, orMm.rivalZ, _pt);
      const rvEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
      c.beginPath(); c.arc(cx + _pt.dx / rvEdge, cy + _pt.dz / rvEdge, 5, 0, Math.PI * 2);
      c.fillStyle = '#ef4444'; c.fill();
      c.strokeStyle = '#facc15'; c.lineWidth = 2; c.stroke();
    }
  }

  /* Marcador de Mi Casa en el minimapa (clamped al borde si está lejos) */
  const home = GameState.home;
  if (home && home.assigned) {
    mapPt(home.x, home.z, _pt);
    const hEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
    const hx = cx + _pt.dx / hEdge, hz = cy + _pt.dz / hEdge;
    c.save();
    c.translate(hx, hz);
    c.fillStyle = '#22c55e';
    c.strokeStyle = '#09120b';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(0, -6);
    c.lineTo(6, -1);
    c.lineTo(4.2, -1);
    c.lineTo(4.2, 5);
    c.lineTo(-4.2, 5);
    c.lineTo(-4.2, -1);
    c.lineTo(-6, -1);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }

  /* Objetivo activo (misión o trabajo) */
  const obj = getActiveObjectiveSafe();
  if (obj) {
    mapPt(obj.x, obj.z, _pt);
    const sEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
    const ox = cx + _pt.dx / sEdge, oz = cy + _pt.dz / sEdge;
    c.save();
    c.translate(ox, oz);
    c.rotate(Math.PI / 4);
    c.fillStyle = obj.color || '#ffd54a';
    c.strokeStyle = '#111';
    c.lineWidth = 2;
    c.fillRect(-4.5, -4.5, 9, 9);
    c.strokeRect(-4.5, -4.5, 9, 9);
    c.restore();
  }

  /* Jugadores remotos en Multijugador (minimapa) */
  const mpRemotes = getRemotePlayersForMap();
  for (let i = 0; i < mpRemotes.length; i++) {
    const rp = mpRemotes[i];
    mapPt(rp.x, rp.z, _pt);
    const rEdge = Math.max(Math.abs(_pt.dx) / padX, Math.abs(_pt.dz) / padY, 1);
    const rdx = _pt.dx / rEdge, rdz = _pt.dz / rEdge;
    c.beginPath();
    c.arc(cx + rdx, cy + rdz, rp.inVeh ? 5 : 4.2, 0, 7);
    c.fillStyle = rp.color || '#45a6e5';
    c.fill();
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.6;
    c.stroke();
  }

  /* Indicador de Norte (N) en modo Radar Rotativo */
  if (rotOn) {
    const ndx = sinR * 1000, ndz = -cosR * 1000;
    const nEdge = Math.max(Math.abs(ndx) / (cx - 9), Math.abs(ndz) / (cy - 9), 1);
    const nx = cx + ndx / nEdge, ny = cy + ndz / nEdge;
    c.save();
    c.beginPath();
    c.arc(nx, ny, 7, 0, Math.PI * 2);
    c.fillStyle = 'rgba(8,10,14,0.88)';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = 1.2;
    c.stroke();
    c.font = '800 8.5px "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#f0c850';
    c.fillText('N', nx, ny + 0.5);
    c.restore();
  }

  /* Flecha del jugador */
  c.translate(cx, cy);
  c.rotate((Math.PI - a) + mapRot);
  c.fillStyle = '#ffffff'; c.strokeStyle = '#111'; c.lineWidth = 1.6;
  c.beginPath(); c.moveTo(0, -8); c.lineTo(6, 6); c.lineTo(0, 3); c.lineTo(-6, 6); c.closePath();
  c.fill(); c.stroke();
  c.restore();
}

function buildHDMapBase() {
  const b = syncMapBounds();
  const { sl, sp, hb, cr, LM } = GameState.world;
  const pois = dedupeLandmarks(LM);
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  const W_ = 2048;
  const baseScale = W_ / 1480;
  const k = W_ / spanX;
  const H_ = Math.round(spanZ * k);
  const c = document.createElement('canvas');
  c.width = W_;
  c.height = H_;
  const g = c.getContext('2d');
  const X = x => (x - b.minX) * k;
  const Z = z => (z - b.minZ) * k;
  const rn = Math.random;

  g.fillStyle = '#2d647c';
  g.fillRect(0, 0, W_, H_);
  drawTopography(g, W_, H_, X, Z, b, 6);
  drawOffroadCircuitOnMap(g, X, Z, k, true);
  for (let i = 0; i < 6500; i++) {
    g.fillStyle = rn() < 0.5 ? 'rgba(0,0,0,.06)' : 'rgba(255,255,255,.04)';
    g.fillRect(rn() * W_, rn() * H_, 2, 2);
  }
  drawRoadsLayer(g, X, Z, k, true);

  for (const o of sl) {
    const sw = o.sx || 36, sz = o.sz || 36;
    if (sw < 16 && sz < 16) continue;
    g.fillStyle = '#b1b0a9';
    g.fillRect(X(o.x - sw / 2), Z(o.z - sz / 2), sw * k, sz * k);
    g.strokeStyle = '#d8d6cf';
    g.lineWidth = 1;
    g.strokeRect(X(o.x - sw / 2), Z(o.z - sz / 2), sw * k, sz * k);
  }
  for (const s of sp) {
    const w = s[3] ? 90 : 34;
    g.fillStyle = '#' + s[2].toString(16).padStart(6, '0');
    g.fillRect(X(s[0] - w / 2), Z(s[1] - w / 2), w * k, w * k);
  }
  drawDealershipOnMap(g, X, Z, k, true);
  for (const h of hb) {
    g.fillStyle = '#' + ((h.c ?? 0x9a9a9a) | 0).toString(16).padStart(6, '0');
    g.fillRect(X(h.x - h.sx / 2), Z(h.z - h.sz / 2), h.sx * k, h.sz * k);
    g.strokeStyle = 'rgba(0,0,0,.45)';
    g.strokeRect(X(h.x - h.sx / 2), Z(h.z - h.sz / 2), h.sx * k, h.sz * k);
  }
  g.fillStyle = 'rgba(30,110,40,.8)';
  for (const t of cr) {
    g.beginPath();
    g.arc(X(t.x), Z(t.z), 1.5 * k, 0, 7);
    g.fill();
  }
  g.textAlign = 'center';
  g.font = Math.round(16 * baseScale) + 'px Pricedown,Impact,sans-serif';
  g.lineWidth = 4 * baseScale;
  g.strokeStyle = '#000';
  for (const l of pois) {
    const labelName = l.n === 'ESTADIO' ? 'Estadio' : l.n === 'SUPERMERCADO' ? 'Supermercado' : l.n;
    g.fillStyle = '#e53935';
    g.beginPath();
    g.arc(X(l.x), Z(l.z), 4 * baseScale, 0, 7);
    g.fill();
    g.strokeText(labelName, X(l.x), Z(l.z) - 9 * baseScale);
    g.fillStyle = '#fff';
    g.fillText(labelName, X(l.x), Z(l.z) - 9 * baseScale);
  }
  return c;
}

function clampMapView() {
  mapZoom = cl(mapZoom, MAP_MIN_ZOOM, MAP_MAX_ZOOM);
  const minPanX = Math.min(0, mapW * (1 - mapZoom));
  const minPanY = Math.min(0, mapH * (1 - mapZoom));
  mapPanX = cl(mapPanX, minPanX, 0);
  mapPanY = cl(mapPanY, minPanY, 0);
}

function updateMapCursor(panning) {
  if (!D.fm) return;
  const zoomed = mapZoom > 1.01;
  D.fm.classList.toggle('is-zoomed', zoomed);
  D.fm.classList.toggle('is-panning', !!(panning && zoomed));
}

function resetMapView() {
  mapZoom = 1;
  mapPanX = 0;
  mapPanY = 0;
  _mapZoomBadgeRect = null;
  updateMapCursor(false);
}

function clearMapPointers() {
  _mapPtrs.clear();
  _mapGesture.moved = false;
  _mapGesture.wasPinch = false;
  _mapGesture.pinchDist = 0;
  _mapGesture.primaryId = null;
  updateMapCursor(false);
}

function canvasClientToMapPx(clientX, clientY) {
  const r = D.fm.getBoundingClientRect();
  const cw = Math.max(1, r.width - 4);
  const ch = Math.max(1, r.height - 4);
  return {
    x: (clientX - r.left - 2) * (mapW / cw),
    y: (clientY - r.top - 2) * (mapH / ch)
  };
}

function zoomMapAt(newZoom, fx, fy) {
  const prevZoom = mapZoom || 1;
  const targetZoom = cl(newZoom, MAP_MIN_ZOOM, MAP_MAX_ZOOM);
  if (Math.abs(targetZoom - prevZoom) < 1e-4) return;
  const bx = (fx - mapPanX) / prevZoom;
  const by = (fy - mapPanY) / prevZoom;
  mapZoom = targetZoom;
  mapPanX = fx - bx * mapZoom;
  mapPanY = fy - by * mapZoom;
  clampMapView();
  drawMap();
}

function sizeHDMapCanvas() {
  const b = syncMapBounds();
  const prevW = mapW, prevH = mapH;
  const curDpr = Math.min(window.devicePixelRatio || 1, 2);
  const availW = Math.max(240, (innerWidth - 28) * 0.94);
  const availH = Math.max(220, (innerHeight - 84) * 0.92);
  const aspect = (b.maxX - b.minX) / (b.maxZ - b.minZ);
  if (availW / availH > aspect) {
    mapH = Math.floor(availH);
    mapW = Math.floor(mapH * aspect);
  } else {
    mapW = Math.floor(availW);
    mapH = Math.floor(mapW / aspect);
  }
  if (prevW > 0 && prevH > 0 && mapZoom > 1) {
    mapPanX *= mapW / prevW;
    mapPanY *= mapH / prevH;
  }
  clampMapView();
  D.fm.width = Math.round(mapW * curDpr);
  D.fm.height = Math.round(mapH * curDpr);
  D.fm.style.width = mapW + 'px';
  D.fm.style.height = mapH + 'px';
  return curDpr;
}

export function drawMap() {
  if (!fmCtx || !HM) return;
  const b = syncMapBounds();
  const { G, P, runtime, world } = GameState;
  clampMapView();
  updateMapCursor(_mapPtrs.size > 0 && _mapGesture.moved);
  const curDpr = D.fm.width / (mapW || 1);
  const kx = (mapW / (b.maxX - b.minX)) * mapZoom;
  const kz = (mapH / (b.maxZ - b.minZ)) * mapZoom;
  const X = x => (x - b.minX) * kx + mapPanX;
  const Z = z => (z - b.minZ) * kz + mapPanY;
  const raceTxtK = Math.min(1.65, 1 + (mapZoom - 1) * 0.16);
  const g = fmCtx;

  g.setTransform(curDpr, 0, 0, curDpr, 0, 0);
  g.clearRect(0, 0, mapW, mapH);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(HM, mapPanX, mapPanY, mapW * mapZoom, mapH * mapZoom);
  for (const v of world.vehs) {
    if (!v.hid && !v._mpHiddenBy) {
      const isBus = v.type === 'bus';
      const busRaging = isBus && GameState.hooks?.isBusRaging?.(v);
      const px = X(v.x), pz = Z(v.z);
      g.fillStyle = busRaging
        ? ((Math.floor(performance.now() / 160) & 1) ? '#ff1744' : '#ffea00')
        : isBus
          ? (v.busColor || '#4caf50')
          : v.npcDriven ? '#e040fb' : v.isDucati ? '#e53935' : v.isGsxr ? '#f48fb1' : v.type === 'lambo' ? '#ff6d00' : v.type === 'huracan' ? '#ffd54f' : v.type === 'pagani' ? '#9e9e9e' : v.type === 'bmw_m1' ? '#ec407a' : v.type === 'sl_r129' ? '#f06292' : v.type === 'corvette' ? '#d8dee9' : v.type === 'saveiro' ? '#ffffff' : v.type === 'rolls' ? '#e2e8f0' : v.type === 'cle53' ? '#cbd5e1' : v.type === 'electric' ? '#00e5ff' : v.type === 'patrol' ? '#2979ff' : '#fdd835';
      const sz = (isBus || v.npcDriven) ? (isBus ? 8 : 6) : 4;
      g.fillRect(px - sz / 2, pz - sz / 2, sz, sz);
      if (isBus && v.busLine) {
        g.font = 'bold 10px sans-serif';
        g.textAlign = 'center';
        g.fillStyle = 'rgba(0,0,0,0.85)';
        g.fillRect(px - 14, pz - 19, 28, 13);
        g.fillStyle = busRaging ? '#ff5252' : '#ffdf6b';
        g.fillText(v.busLine, px, pz - 9);
      }
    }
  }
  /* Zona de búsqueda y conos de visión policial en mapa completo */
  const wantSearchMap = P.want > 0 && GameState.fx && GameState.fx.wantedSearch && GameState.fx.wantedSearch.active ? GameState.fx.wantedSearch : null;
  if (wantSearchMap) {
    const kAvg = (kx + kz) * 0.5;
    if (!wantSearchMap.spotted && Number.isFinite(wantSearchMap.x) && Number.isFinite(wantSearchMap.z)) {
      g.save();
      g.beginPath();
      g.arc(X(wantSearchMap.x), Z(wantSearchMap.z), (wantSearchMap.radius || 65) * kAvg, 0, Math.PI * 2);
      g.fillStyle = 'rgba(41,121,255,0.12)';
      g.fill();
      g.setLineDash([7, 5]);
      g.strokeStyle = 'rgba(120,190,255,0.75)';
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
      g.restore();
    }
    const carConeMapR = (P.veh ? COP_VISION.carRangeVeh : COP_VISION.carRange) * kAvg;
    g.save();
    for (const v of world.cops) {
      const sAng = Math.atan2(Math.cos(v.a) * kz, Math.sin(v.a) * kx);
      g.beginPath();
      g.moveTo(X(v.x), Z(v.z));
      g.arc(X(v.x), Z(v.z), carConeMapR, sAng - COP_VISION.carHalfFov, sAng + COP_VISION.carHalfFov);
      g.closePath();
      g.fillStyle = v.seesPlayer ? 'rgba(255,70,70,0.28)' : 'rgba(66,165,245,0.22)';
      g.fill();
    }
    g.restore();
  }
  for (const v of world.cops) {
    g.fillStyle = v.seesPlayer ? '#ff3d3d' : '#2979ff';
    g.fillRect(X(v.x) - 3, Z(v.z) - 3, 6, 6);
  }
  g.fillStyle = '#2979ff';
  const syncCopsMap = getSyncedCopsForMap();
  for (let i = 0; i < syncCopsMap.length; i++) {
    const v = syncCopsMap[i];
    g.fillRect(X(v.x) - 3, Z(v.z) - 3, 6, 6);
  }
  if (runtime.fOn) {
    const fp = world.feriaPos || { x: 12, z: -70 };
    g.font = '22px sans-serif'; g.textAlign = 'center'; g.fillText('🛍', X(fp.x), Z(fp.z) + 8);
  }
  const WP = runtime.WP, rt = runtime.rt;
  if (WP && rt.length > 1) {
    g.lineJoin = 'round';
    g.beginPath();
    rt.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)));
    g.strokeStyle = '#fff'; g.lineWidth = 7; g.stroke();
    g.strokeStyle = '#b565f0'; g.lineWidth = 4; g.stroke();
  }
  if (WP) {
    g.beginPath(); g.arc(X(WP.x), Z(WP.z), 9, 0, 7); g.fillStyle = '#b565f0'; g.fill();
    g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
    g.beginPath(); g.arc(X(WP.x), Z(WP.z), 3, 0, 7); g.fillStyle = '#fff'; g.fill();
  }

  /* Ruta y Waypoint celeste (carrera paralela multijugador) */
  const raceMap = GameState.race;
  const showRaceMap = !!(
    raceMap &&
    (raceMap.phase === 'braking' || raceMap.phase === 'countdown' || raceMap.phase === 'racing') &&
    raceMap.finish &&
    Number.isFinite(raceMap.finish.x) &&
    Number.isFinite(raceMap.finish.z)
  );
  if (showRaceMap) {
    const rrt = Array.isArray(raceMap.route) ? raceMap.route : [];
    if (rrt.length > 1) {
      g.lineJoin = 'round';
      g.beginPath();
      rrt.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)));
      g.strokeStyle = '#fff'; g.lineWidth = 7; g.stroke();
      g.strokeStyle = '#38d6ff'; g.lineWidth = 4; g.stroke();
    }
    const cpsMap = Array.isArray(raceMap.checkpoints) ? raceMap.checkpoints : [];
    const nextCpMap = Math.max(0, Math.min(cpsMap.length, raceMap.nextCheckpointIdx | 0));
    const finishUnlockedMap = nextCpMap >= cpsMap.length;
    const fx = X(raceMap.finish.x), fz = Z(raceMap.finish.z);

    /* Meta en mapa completo (tenue hasta completar puntos obligatorios) */
    g.save();
    if (finishUnlockedMap) {
      g.beginPath(); g.arc(fx, fz, 9, 0, 7); g.fillStyle = '#38d6ff'; g.fill();
      g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
      g.beginPath(); g.arc(fx, fz, 3, 0, 7); g.fillStyle = '#fff'; g.fill();
    } else {
      g.beginPath(); g.arc(fx, fz, 8, 0, 7); g.fillStyle = 'rgba(56,214,255,0.22)'; g.fill();
      g.lineWidth = 2.2; g.strokeStyle = 'rgba(255,255,255,0.62)'; g.stroke();
      g.beginPath(); g.arc(fx, fz, 2.5, 0, 7); g.fillStyle = 'rgba(255,255,255,0.68)'; g.fill();
    }
    g.font = 'bold ' + (5.5 * raceTxtK).toFixed(2) + 'px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.lineWidth = 1.5 * raceTxtK;
    g.strokeStyle = '#000';
    g.strokeText('META', fx, fz - 10.5);
    g.fillStyle = finishUnlockedMap ? '#38d6ff' : 'rgba(180,235,255,0.75)';
    g.fillText('META', fx, fz - 10.5);

    /* Puntos de control obligatorios pendientes con número de orden */
    g.textBaseline = 'middle';
    for (let i = nextCpMap + 1; i < cpsMap.length; i++) {
      const cp = cpsMap[i];
      if (!cp || !Number.isFinite(cp.x) || !Number.isFinite(cp.z)) continue;
      const cx_ = X(cp.x), cz_ = Z(cp.z);
      g.beginPath(); g.arc(cx_, cz_, 6, 0, 7);
      g.fillStyle = 'rgba(56,214,255,0.72)'; g.fill();
      g.lineWidth = 1.6; g.strokeStyle = '#fff'; g.stroke();
      g.font = 'bold 8px "Segoe UI", sans-serif';
      g.fillStyle = '#04151e';
      g.fillText(String(i + 1), cx_, cz_ + 0.5);
    }
    if (nextCpMap < cpsMap.length) {
      const cpA = cpsMap[nextCpMap];
      if (cpA && Number.isFinite(cpA.x) && Number.isFinite(cpA.z)) {
        const cx_ = X(cpA.x), cz_ = Z(cpA.z);
        g.beginPath(); g.arc(cx_, cz_, 9, 0, 7);
        g.fillStyle = '#38d6ff'; g.fill();
        g.lineWidth = 2.6; g.strokeStyle = '#fff'; g.stroke();
        g.font = 'bold 10px "Segoe UI", sans-serif';
        g.fillStyle = '#04151e';
        g.fillText(String(nextCpMap + 1), cx_, cz_ + 0.5);
      }
    }
    g.restore();
  }
  /* Marcadores de Carreras Callejeras 1v1 en el mapa completo HD */
  const srListMap = (typeof getStreetRacesList === 'function' ? getStreetRacesList() : null) || GameState.hooks?.getStreetRacesList?.() || [];
  if (srListMap.length) {
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (let i = 0; i < srListMap.length; i++) {
      const r = srListMap[i];
      if (!r || r.won || r.active || !Number.isFinite(r.x) || !Number.isFinite(r.z)) continue;
      const rx = X(r.x), rz = Z(r.z);
      g.save();
      g.translate(rx, rz);
      g.beginPath();
      g.arc(0, 0, 8, 0, Math.PI * 2);
      g.fillStyle = '#0b1018';
      g.fill();
      g.strokeStyle = '#f0c850';
      g.lineWidth = 2.2;
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillRect(-4.2, -4.2, 4.2, 4.2);
      g.fillRect(0, 0, 4.2, 4.2);
      g.fillStyle = '#38d6ff';
      g.fillRect(0, -4.2, 4.2, 4.2);
      g.fillRect(-4.2, 0, 4.2, 4.2);
      g.restore();
      g.font = 'bold ' + (5 * raceTxtK).toFixed(2) + 'px "Segoe UI", sans-serif';
      g.lineWidth = 1.5 * raceTxtK;
      g.strokeStyle = '#000';
      const lbl = '🏁 ' + (r.carLabel || 'Carrera');
      g.strokeText(lbl, rx, rz + 9.5);
      g.fillStyle = '#f0c850';
      g.fillText(lbl, rx, rz + 9.5);
    }
    g.restore();
  }
  const srMap = (typeof getStreetRaceState === 'function' ? getStreetRaceState() : null) || GameState.hooks?.getStreetRaceState?.();
  if (srMap && srMap.active) {
    g.save();
    if (!showRaceMap) {
      const srCps = Array.isArray(srMap.checkpoints) ? srMap.checkpoints : [];
      const srNext = Math.max(0, Math.min(srCps.length, srMap.cpIdx | 0));
      if (Number.isFinite(srMap.finishX) && Number.isFinite(srMap.finishZ)) {
        const fx = X(srMap.finishX), fz = Z(srMap.finishZ);
        g.beginPath(); g.arc(fx, fz, 9, 0, Math.PI * 2);
        g.fillStyle = srNext >= srCps.length ? '#f0c850' : 'rgba(56,214,255,0.28)';
        g.fill();
        g.lineWidth = 2.6; g.strokeStyle = '#fff'; g.stroke();
        g.font = 'bold ' + (5.5 * raceTxtK).toFixed(2) + 'px "Segoe UI", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'bottom';
        g.lineWidth = 1.5 * raceTxtK; g.strokeStyle = '#000';
        g.strokeText('META', fx, fz - 10.5);
        g.fillStyle = '#f0c850';
        g.fillText('META', fx, fz - 10.5);
      }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = srNext; i < srCps.length; i++) {
        const cp = srCps[i];
        if (!cp || !Number.isFinite(cp.x) || !Number.isFinite(cp.z)) continue;
        const cx_ = X(cp.x), cz_ = Z(cp.z);
        const isNext = i === srNext;
        g.beginPath(); g.arc(cx_, cz_, isNext ? 9 : 6, 0, Math.PI * 2);
        g.fillStyle = isNext ? '#38d6ff' : 'rgba(56,214,255,0.68)'; g.fill();
        g.lineWidth = isNext ? 2.5 : 1.6; g.strokeStyle = '#fff'; g.stroke();
        g.font = isNext ? 'bold 10px "Segoe UI", sans-serif' : 'bold 8px "Segoe UI", sans-serif';
        g.fillStyle = '#04151e';
        g.fillText(String(i + 1), cx_, cz_ + 0.5);
      }
    }
    if (Number.isFinite(srMap.rivalX) && Number.isFinite(srMap.rivalZ)) {
      const rvx = X(srMap.rivalX), rvz = Z(srMap.rivalZ);
      g.beginPath(); g.arc(rvx, rvz, 7, 0, Math.PI * 2);
      g.fillStyle = '#ff5252'; g.fill();
      g.lineWidth = 2.4; g.strokeStyle = '#f0c850'; g.stroke();
      g.font = 'bold ' + (5 * raceTxtK).toFixed(2) + 'px "Segoe UI", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.lineWidth = 1.5 * raceTxtK; g.strokeStyle = '#000';
      g.strokeText('RIVAL', rvx, rvz - 9);
      g.fillStyle = '#ff8a80';
      g.fillText('RIVAL', rvx, rvz - 9);
    }
    g.restore();
  }

  /* Circuito Off-Road: badge + NPCs + checkpoints en carrera activa (Mapa HD) */
  const orMap = GameState.hooks?.getOffroadRaceState?.();
  if (OFFROAD_NPC_ANCHOR && Number.isFinite(OFFROAD_NPC_ANCHOR.x)) {
    const ox = X(OFFROAD_NPC_ANCHOR.x), oz = Z(OFFROAD_NPC_ANCHOR.z);
    g.save();
    g.translate(ox, oz);
    g.beginPath();
    g.arc(0, 0, 9.5, 0, Math.PI * 2);
    g.fillStyle = '#18100a';
    g.fill();
    g.strokeStyle = '#f97316';
    g.lineWidth = 2.4;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fillRect(-5, -5, 5, 5);
    g.fillRect(0, 0, 5, 5);
    g.fillStyle = '#f97316';
    g.fillRect(0, -5, 5, 5);
    g.fillRect(-5, 0, 5, 5);
    g.font = 'bold ' + (5.5 * raceTxtK).toFixed(2) + 'px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.lineWidth = 1.6 * raceTxtK;
    g.strokeStyle = '#000';
    g.strokeText('🏁 CIRCUITO OFF-ROAD', 0, -11.5);
    g.fillStyle = '#fb923c';
    g.fillText('🏁 CIRCUITO OFF-ROAD', 0, -11.5);
    g.restore();

    if (!(orMap && orMap.active) && Array.isArray(OFFROAD_NPC_SPOTS)) {
      g.save();
      for (let i = 0; i < OFFROAD_NPC_SPOTS.length; i++) {
        const sp = OFFROAD_NPC_SPOTS[i];
        if (!sp || !Number.isFinite(sp.npcX)) continue;
        g.beginPath();
        g.arc(X(sp.npcX), Z(sp.npcZ), 4.2, 0, Math.PI * 2);
        g.fillStyle = '#fb923c';
        g.fill();
        g.lineWidth = 1.4;
        g.strokeStyle = '#000';
        g.stroke();
      }
      g.restore();
    }
  }
  if (orMap && orMap.active) {
    g.save();
    const orCps = Array.isArray(orMap.checkpoints) ? orMap.checkpoints : [];
    const orNext = cl(orMap.cpIdx | 0, 0, Math.max(0, orCps.length - 1));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < orCps.length; i++) {
      const cp = orCps[i];
      if (!cp || !Number.isFinite(cp.x) || !Number.isFinite(cp.z)) continue;
      const cx_ = X(cp.x), cz_ = Z(cp.z);
      const isNext = i === orNext;
      const isFin = i === orCps.length - 1;
      g.beginPath(); g.arc(cx_, cz_, isNext ? 9 : 5.5, 0, Math.PI * 2);
      g.fillStyle = isNext ? (isFin && orMap.lap >= orMap.totalLaps ? '#22c55e' : '#ff9500') : (isFin ? 'rgba(250,204,21,0.75)' : 'rgba(255,149,0,0.55)');
      g.fill();
      g.lineWidth = isNext ? 2.5 : 1.5; g.strokeStyle = '#fff'; g.stroke();
      g.font = isNext ? 'bold 10px "Segoe UI", sans-serif' : 'bold 8px "Segoe UI", sans-serif';
      g.fillStyle = '#111';
      g.fillText(isFin ? 'M' : String(i + 1), cx_, cz_ + 0.5);
    }
    if (Number.isFinite(orMap.rivalX) && Number.isFinite(orMap.rivalZ)) {
      const rvx = X(orMap.rivalX), rvz = Z(orMap.rivalZ);
      g.beginPath(); g.arc(rvx, rvz, 7, 0, Math.PI * 2);
      g.fillStyle = '#ef4444'; g.fill();
      g.lineWidth = 2.4; g.strokeStyle = '#facc15'; g.stroke();
      g.font = 'bold ' + (5 * raceTxtK).toFixed(2) + 'px "Segoe UI", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.lineWidth = 1.5 * raceTxtK; g.strokeStyle = '#000';
      g.strokeText('RIVAL', rvx, rvz - 9);
      g.fillStyle = '#fca5a5';
      g.fillText('RIVAL', rvx, rvz - 9);
    }
    g.restore();
  }

  /* Marcador de Mi Casa en el mapa completo HD */
  const home = GameState.home;
  if (home && home.assigned) {
    const hx = X(home.x), hz = Z(home.z);
    g.save();
    g.translate(hx, hz);
    g.fillStyle = '#22c55e';
    g.strokeStyle = '#09120b';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(0, -10);
    g.lineTo(10, -2);
    g.lineTo(7, -2);
    g.lineTo(7, 8);
    g.lineTo(-7, 8);
    g.lineTo(-7, -2);
    g.lineTo(-10, -2);
    g.closePath();
    g.fill();
    g.stroke();
    g.font = 'bold 13px sans-serif';
    g.textAlign = 'center';
    g.lineWidth = 3.5;
    g.strokeStyle = '#000';
    g.strokeText('MI CASA', 0, -14);
    g.fillStyle = '#4ade80';
    g.fillText('MI CASA', 0, -14);
    g.restore();
  }

  const obj = getActiveObjectiveSafe();
  if (obj) {
    g.save();
    g.translate(X(obj.x), Z(obj.z));
    g.rotate(Math.PI / 4);
    g.fillStyle = obj.color || '#ffd54a';
    g.strokeStyle = '#111';
    g.lineWidth = 2.5;
    g.fillRect(-7, -7, 14, 14);
    g.strokeRect(-7, -7, 14, 14);
    g.restore();
  }
  /* NPCs únicos (Gian, Alexandro, Dylan, El Reja / llave) con nombre en mapa completo HD */
  const uniqueMapNpcs = getUniqueNpcsForMap();
  if (uniqueMapNpcs.length) {
    g.save();
    g.font = 'bold 6px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (let i = 0; i < uniqueMapNpcs.length; i++) {
      const npc = uniqueMapNpcs[i];
      const nx = X(npc.x), nz = Z(npc.z);
      const r = npc.isBoss || npc.isKey ? 4 : 3.25;
      g.beginPath();
      g.arc(nx, nz, r, 0, 7);
      g.fillStyle = npc.fill;
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = npc.stroke;
      g.stroke();
      g.lineWidth = 1.8;
      g.strokeStyle = '#000';
      g.strokeText(npc.name, nx, nz + r + 1.5);
      g.fillStyle = npc.textColor;
      g.fillText(npc.name, nx, nz + r + 1.5);
    }
    g.restore();
  }

  /* Jugadores remotos en Multijugador (Mapa completo HD) */
  const mpMapRemotes = getRemotePlayersForMap();
  for (let i = 0; i < mpMapRemotes.length; i++) {
    const rp = mpMapRemotes[i];
    const rx = X(rp.x), rz = Z(rp.z);
    g.save();
    g.beginPath();
    g.arc(rx, rz, 7, 0, 7);
    g.fillStyle = rp.color || '#45a6e5';
    g.fill();
    g.lineWidth = 2.4;
    g.strokeStyle = '#fff';
    g.stroke();
    g.font = 'bold 12px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.lineWidth = 3.5;
    g.strokeStyle = '#000';
    const lbl = (rp.isHost ? '👑 ' : '') + rp.nick;
    g.strokeText(lbl, rx, rz - 11);
    g.fillStyle = '#fff';
    g.fillText(lbl, rx, rz - 11);
    g.restore();
  }

  const o = G.inside >= 0 ? G.out : P;
  g.save(); g.translate(X(o.x), Z(o.z)); g.rotate(Math.PI - P.a);
  g.fillStyle = '#ffffff'; g.strokeStyle = '#111'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 8); g.lineTo(-8, 8); g.closePath();
  g.fill(); g.stroke(); g.restore();

  if (mapZoom > 1.02) {
    g.save();
    const zTxt = mapZoom.toFixed(1) + 'x ↺';
    g.font = '700 11px "Segoe UI", system-ui, sans-serif';
    const bw = Math.ceil(g.measureText(zTxt).width) + 16;
    const bh = 22;
    _mapZoomBadgeRect = { x: 8, y: 8, w: bw, h: bh };
    g.fillStyle = 'rgba(10,12,16,0.84)';
    g.strokeStyle = 'rgba(255,255,255,0.32)';
    g.lineWidth = 1;
    g.fillRect(8, 8, bw, bh);
    g.strokeRect(8.5, 8.5, bw - 1, bh - 1);
    g.fillStyle = '#f0c850';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(zTxt, 8 + bw * 0.5, 8 + bh * 0.5 + 0.5);
    g.restore();
  } else {
    _mapZoomBadgeRect = null;
  }
}

export function openMap() {
  const { G, runtime } = GameState;
  if (runtime.mOpen || !G.started || G.busy) return;
  clearInputs();
  clearMapPointers();
  resetMapView();
  runtime.mOpen = 1;
  sizeHDMapCanvas();
  D.fm.style.display = 'block';
  try { HM = HM || buildHDMapBase(); } catch (e) { console.error(e); }
  G.paused = 1;
  D.mapx.style.display = 'block';
  if (D.mapLegend) D.mapLegend.style.display = 'block';
  try { drawMap(); } catch (e) { console.error(e); }
}

export function closeMap() {
  const { G, runtime, time } = GameState;
  if (!runtime.mOpen) return;
  clearMapPointers();
  runtime.mOpen = 0;
  D.fm.style.display = 'none';
  D.mapx.style.display = 'none';
  if (D.mapLegend) D.mapLegend.style.display = 'none';
  if (!G.pm) {
    G.paused = 0;
    time.last = performance.now();
    GraphicsController.markDirty();
  }
}

/* ---------- Dibujo del cielo del menú ---------- */
function drawMenuSkyline() {
  const c = $('sk');
  if (!c) return;
  const g = c.getContext('2d');
  c.width = 500; c.height = 300;
  g.strokeStyle = '#111'; g.lineWidth = 5;
  g.fillStyle = '#ffe14a'; g.beginPath(); g.arc(250, 140, 100, 0, 7); g.fill(); g.stroke();
  let x = -10;
  while (x < 510) {
    const w = 45 + Math.random() * 55, h = 70 + Math.random() * 190;
    g.fillStyle = pick(['#1b1033', '#2a1650', '#3b1d6e']);
    g.fillRect(x, 300 - h, w, h); g.strokeRect(x, 300 - h, w, h);
    g.fillStyle = '#ffe14a';
    for (let y = 300 - h + 12; y < 288; y += 22) {
      for (let q = x + 8; q < x + w - 12; q += 17) {
        if (Math.random() < 0.55) g.fillRect(q, y, 8, 11);
      }
    }
    x += w;
  }
}

/* ---------- Inicialización UI e Inputs ---------- */
export function initUI() {
  GameState.hooks = GameState.hooks || {};
  GameState.fx = GameState.fx || {};
  const { G, O: Opt, P, SH, PR, runtime, input } = GameState;

  /* Tema visual estilo GTA V (solo apariencia) */
  injectGtaTheme();

  /* Registrar hooks UI en contrato compartido */
  GameState.hooks.onDamage = triggerDamageOverlay;
  GameState.hooks.onFaint = triggerFaintTransition;
  GameState.hooks.fade = fade;
  GameState.hooks.say = say;
  GameState.hooks.onLockedDoor = () => snd('locked');

  /* Cachear nodos principales */
  Object.assign(D, {
    c: $('c'), hud: $('hud'), money: $('money'), moneyDeltas: $('money-deltas'), want: $('want'),
    hpb: $('hpb'), hpv: $('hpv'), armRow: $('arm-row'), armb: $('armb'), armv: $('armv'),
    clk: $('clk'), inv: $('inv'), slots: $('slots'),
    mm: $('mm'), msg: $('msg'), fx: $('fx'), dmgFx: $('dmg-fx'),
    shop: $('shop'), sb: $('sb'), sx: $('sx'), sg: $('sg'), sgPrev: $('sg-prev'), sgNext: $('sg-next'),
    js: $('js'), kn: $('kn'),
    bA: $('bA'), bB: $('bB'), bC: $('bC'), bD: $('bD'), bW: $('bW'), pz: $('pz'), bMute: $('bMute'),
    bL: $('bL'), bR: $('bR'), bGas: $('bGas'), bRev: $('bRev'), bHb: $('bHb'), bHn: $('bHn'), bEx: $('bEx'),
    fade: $('fade'), faintBanner: $('faint-banner'), dlg: $('dlg'),
    fm: $('fm'), menu: $('menu'), menuFsBtn: $('menu-fs-btn'), menuFsLbl: $('menu-fs-lbl'), tt: $('tt'), mb: $('mb'),
    ph: $('ph'), bP: $('bP'), bWl: $('bWl'), bDr: $('bDr'), bRd: $('bRd'), bFp: $('bFp'), bMap: $('bMap'),
    mapx: $('mapx'), mapLegend: $('map-legend'),
    job: $('job'), jobL1: $('job-l1'), jobL2: $('job-l2'), jobArw: $('job-arw'),
    sc: $('sc'), wpt: $('wpt'), fpsd: $('fpsd'),
    raceWpt: $('race-wpt'), racePrompt: $('race-prompt'), racePromptTxt: $('race-prompt-txt'),
    raceCountdown: $('race-countdown'), raceResult: $('race-result'),
    stuntBadge: $('stunt-badge'), stuntLabel: $('stunt-label'), stuntCombo: $('stunt-combo'), stuntSub: $('stunt-sub'),
    reticle: $('reticle'),
    buberToast: $('buber-toast'), btPay: $('bt-pay'), btPass: $('bt-pass'),
    btRoute: $('bt-route'), btBarFill: $('bt-bar-fill'), btAcc: $('bt-acc'), btRej: $('bt-rej')
  });

  /* Cargar opción de Radar Rotativo (default: false, norte arriba) */
  if (Opt.rotRadar == null) {
    let savedRot = false;
    try { savedRot = localStorage.getItem('gtac_rot_radar') === '1'; } catch (_) {}
    Opt.rotRadar = savedRot;
  }

  if (D.racePrompt) {
    const triggerRaceFromUi = e => {
      if (e) { e.stopPropagation(); e.preventDefault(); }
      const race = GameState.race;
      if (race && race.canChallenge && race.phase === 'idle' && P.veh && !G.paused && !SH.open && !runtime.mOpen) {
        requestParallelRace();
      }
    };
    D.racePrompt.addEventListener('pointerdown', triggerRaceFromUi);
    D.racePrompt.addEventListener('keydown', e => {
      if (e.code === 'Enter' || e.code === 'Space') triggerRaceFromUi(e);
    });
  }

  if (D.btAcc) D.btAcc.onclick = e => { e.stopPropagation(); acceptBuberOffer(); if (runtime.phO) phDraw(); };
  if (D.btRej) D.btRej.onclick = e => { e.stopPropagation(); rejectBuberOffer(false); if (runtime.phO) phDraw(); };

  /* Prompt contextual desktop ([E] ENTRAR / SALIR) */
  let ctxHintEl = $('ctx-hint');
  if (!ctxHintEl && document.body) {
    ctxHintEl = document.createElement('div');
    ctxHintEl.id = 'ctx-hint';
    document.body.appendChild(ctxHintEl);
  }
  D.ctxHint = ctxHintEl;

  wantStars = D.want ? Array.from(D.want.querySelectorAll('span')) : [];
  mmCtx = D.mm ? D.mm.getContext('2d') : null;
  fmCtx = D.fm ? D.fm.getContext('2d') : null;

  /* Sincronizar modo táctil (Auto / Mostrar / Ocultar) */
  if (!Opt.touch) Opt.touch = Opt.touchMode || 'auto';
  applyTouchMode();
  if (_fineMQ && _fineMQ.addEventListener) {
    _fineMQ.addEventListener('change', applyTouchMode);
  }
  syncMuteButton();

  /* Botón pantalla completa solo en Android (menú principal y pausa) */
  const androidFsSupported = isAndroidDevice() && canUseFullscreen();
  if (document.body) {
    document.body.classList.toggle('android-fs', androidFsSupported);
  }
  if (D.menuFsBtn && androidFsSupported) {
    D.menuFsBtn.addEventListener('pointerdown', e => { e.stopPropagation(); });
    D.menuFsBtn.addEventListener('click', e => {
      e.stopPropagation();
      playClick();
      toggleAndroidFullscreen();
    });
    document.addEventListener('fullscreenchange', syncFullscreenButton);
    document.addEventListener('webkitfullscreenchange', syncFullscreenButton);
    document.addEventListener('msfullscreenchange', syncFullscreenButton);
    syncFullscreenButton();
  }

  /* Botones de inventario cacheados (cero innerHTML por frame + botón soltar en keep:1) */
  for (const k in ITEMS) {
    if (ITEMS[k].eq) continue;
    const t = ITEMS[k];
    const b = document.createElement('b');
    b.dataset.i = k;
    b.style.display = 'none';
    const keyEl = document.createElement('span');
    keyEl.className = 'inv-key';
    const lblEl = document.createElement('span');
    lblEl.className = 'inv-lbl';
    b.append(keyEl, lblEl);
    if (t.keep) {
      const dropEl = document.createElement('span');
      dropEl.className = 'inv-drop';
      dropEl.dataset.drop = k;
      dropEl.title = 'Soltar ' + t.n;
      dropEl.textContent = '✕';
      b.appendChild(dropEl);
      b.oncontextmenu = e => { e.preventDefault(); promptDropKeepItem(k); };
    }
    D.inv.appendChild(b);
    invButtons.set(k, { el: b, keyEl, lblEl });
  }

  D.inv.addEventListener('pointerdown', e => {
    const dropEl = e.target.closest && e.target.closest('.inv-drop');
    if (dropEl) {
      e.stopPropagation();
      e.preventDefault();
      promptDropKeepItem(dropEl.dataset.drop);
      return;
    }
    const b = e.target.closest && e.target.closest('b');
    if (!b) return;
    e.stopPropagation();
    e.preventDefault();
    useItem(b.dataset.i);
  });

  /* Hint de sonido en menú */
  if (!isAudioUnlocked() && !$('snd')) {
    const hint = document.createElement('div');
    hint.id = 'snd';
    hint.textContent = '🔊 Tocá la pantalla para activar el sonido';
    D.menu.appendChild(hint);
  }

  /* Banner aviso file: */
  if (location.protocol === 'file:' && $('file-warn')) {
    $('file-warn').style.display = 'flex';
  }

  drawMenuSkyline();
  syncMinimapDPR();
  buildMinimapBase();
  /* Los mapas dibujan texto en Pricedown: se rehacen cuando la fuente termina de cargar */
  if (document.fonts && document.fonts.load) {
    document.fonts.load('16px Pricedown').then(() => {
      buildMinimapBase();
      HM = null;
    }).catch(() => {});
  }
  setDisplay(D.fpsd, Opt.fps ? 'block' : 'none');

  /* Blur / Focus / Visibility */
  addEventListener('blur', () => {
    clearInputs();
    if (G.started && !G.paused && !G.busy) pause();
    suspendAudio();
  });
  addEventListener('focus', () => {
    if (!document.hidden) resumeAudio();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearInputs();
      if (G.started && !G.paused && !G.busy) pause();
      suspendAudio();
    } else {
      resumeAudio();
      GameState.time.last = performance.now();
    }
  });

  /* Teclado completo (Desktop + Fix Escape -> pause()) */
  addEventListener('keydown', e => {
    if (GameState.hooks?.isLoadingActive?.()) {
      if (e.code === 'KeyN' && !e.repeat) {
        toggleMuteAction();
        return;
      }
      e.preventDefault();
      return;
    }
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (ae.id === 'mp-chat-in') closeMPChat();
        else ae.blur();
      } else if (e.code === 'Enter' && ae.id === 'mm-amt') {
        e.preventDefault();
        const ok = mmTab === 'wd' ? bankWithdraw(ae.value) : bankDeposit(ae.value);
        if (ok) phDraw();
      }
      return;
    }
    if (GameState.intro && GameState.intro.active) {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) GameState.hooks?.skipIntro?.();
      }
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (e.repeat) return;
      if (GameState.hooks?.isOffroadMenuOpen?.()) { GameState.hooks.closeOffroadMenu?.(); return; }
      if (_mpChatOpen) { closeMPChat(); return; }
      if (_mpPanelOpen) { closeMPPanel(); return; }
      if (_cuotaModalEl && _cuotaModalEl.classList.contains('on')) { closeCuotaModal(); return; }
      if (runtime.mOpen) { closeMap(); return; }
      if (SH.open) { closeShop(); return; }
      if (runtime.phO) { phToggle(0); return; }
      if (G.pm) { resume(); return; }
      pause();
      return;
    }
    if (e.code === 'Tab' && isMultiplayerActive()) {
      e.preventDefault();
      if (!e.repeat && !G.paused && !SH.open && !runtime.mOpen) toggleMPPanel();
      return;
    }
    if (e.code === 'KeyT' && isMultiplayerActive()) {
      if (!e.repeat && !G.paused && !SH.open && !G.busy && !runtime.mOpen && !_mpPanelOpen) {
        e.preventDefault();
        openMPChat();
      }
      return;
    }
    if (e.code === 'KeyM') {
      if (e.repeat) return;
      if (runtime.mOpen) closeMap();
      else if (!G.paused && !SH.open && !G.busy) openMap();
      return;
    }
    if (runtime.mOpen) {
      if (e.code === 'Equal' || e.code === 'NumpadAdd') {
        e.preventDefault();
        zoomMapAt(mapZoom * 1.25, mapW * 0.5, mapH * 0.5);
        return;
      }
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        zoomMapAt(mapZoom / 1.25, mapW * 0.5, mapH * 0.5);
        return;
      }
      if (e.code === 'Digit0' || e.code === 'Numpad0') {
        e.preventDefault();
        resetMapView();
        drawMap();
        return;
      }
    }
    if (e.code === 'KeyY') {
      if (e.repeat) return;
      if (!G.paused && !SH.open && !G.busy && buberHasOffer()) {
        acceptBuberOffer();
        if (runtime.phO) phDraw();
        return;
      }
    }
    if (e.code === 'KeyN') {
      if (e.repeat) return;
      if (!G.paused && !SH.open && !G.busy && buberHasOffer()) {
        rejectBuberOffer(false);
        if (runtime.phO) phDraw();
        return;
      }
      toggleMuteAction();
      return;
    }
    if (e.code === 'F5') {
      if (G.started && !G.paused && !runtime.mOpen && G.slot != null) {
        e.preventDefault();
        saveSlot(G.slot, say);
      }
      return;
    }

    input.keys[e.code] = 1;

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      input.run = 1;
      return;
    }
    if (G.paused || G.busy || runtime.mOpen || SH.open) return;
    if (GameState.hooks?.isOffroadConfrontationActive?.() && (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'KeyG' || e.code === 'Space' || e.code === 'KeyQ')) return;

    if (e.code === 'KeyE') {
      if (!e.repeat) executeContextAction();
    } else if (e.code === 'KeyF') {
      if (!e.repeat) {
        if (P.veh) {
          exitVehicle();
        } else if (P.busRide) {
          GameState.hooks?.ringBusBell?.();
        } else if (!P.passenger && !P.enteringVeh && !P.carjack && G.inside < 0 && !runtime.phO && P.ragdollT <= 0) {
          P.hailingBus = !P.hailingBus;
          if (P.hailingBus) {
            if (P.cur) { P.cur = null; P.hold = 'fist'; }
            say('✋ Haciendo seña al ómnibus ([F] bajar brazo)');
          }
        }
      }
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (P.veh) {
        input.handbrake = 1;
      } else if (!e.repeat) {
        jump();
      }
    } else if (e.code === 'KeyQ') {
      if (!e.repeat) {
        const race = GameState.race;
        if (race && race.canChallenge && race.phase === 'idle' && P.veh && !G.paused && !SH.open && !runtime.mOpen) {
          requestParallelRace();
          return;
        }
        cycleWeaponSafe();
      }
    } else if (e.code === 'KeyP') {
      if (!e.repeat) { playClick(); phToggle(!runtime.phO); }
    } else if (e.code === 'KeyR') {
      if (!e.repeat) cycleRadioAction();
    } else if (e.code === 'KeyV') {
      if (!e.repeat) toggleFirstPersonAction();
    } else if (e.code === 'KeyH') {
      if (P.veh) {
        input.horn = 1;
        if (!e.repeat && P.veh.type !== 'patrol') {
          GameState.hooks?.onHorn?.();
          notifyLocalHorn();
        }
      }
    } else if (!e.repeat && e.code >= 'Digit1' && e.code <= 'Digit5') {
      const idx = Number(e.code.charAt(5)) - 1;
      const k = visibleInvKeys[idx];
      if (k) useItem(k);
    }
  });

  addEventListener('keyup', e => {
    input.keys[e.code] = 0;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.run = 0;
    else if (e.code === 'Space') input.handbrake = 0;
    else if (e.code === 'KeyH') input.horn = 0;
  });

  /* Joystick táctil con setPointerCapture */
  const mvJoy = e => {
    const r = D.js.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    input.jx = x;
    input.jy = y;
    D.kn.style.transform = `translate(${x * 40}px,${y * 40}px)`;
  };
  D.js.onpointerdown = e => { input.jid = e.pointerId; try { D.js.setPointerCapture(input.jid); } catch (_) {} mvJoy(e); };
  D.js.onpointermove = e => { if (e.pointerId === input.jid) mvJoy(e); };
  D.js.onpointerup = D.js.onpointercancel = () => { input.jid = null; input.jx = 0; input.jy = 0; D.kn.style.transform = ''; };

  /* Cámara: Pointer Lock en desktop + disparar/pegar (clic izq) y apuntar (clic der) + drag táctil */
  let _mouseCanvasDown = false;
  let _lastTouchAt = 0;
  const syncMouseButtons = buttons => {
    if (!G.started || G.paused || G.busy || runtime.mOpen || SH.open || runtime.phO || P.veh) {
      input.aiming = 0;
      input.firing = 0;
      return;
    }
    input.aiming = (buttons & 2) ? 1 : 0;
    const wantFire = (buttons & 1) ? 1 : 0;
    if (wantFire && !input.firing) {
      input.firing = 1;
      punch();
    } else if (!wantFire) {
      input.firing = 0;
    }
  };

  D.c.oncontextmenu = e => e.preventDefault();
  addEventListener('contextmenu', e => {
    if (document.pointerLockElement === D.c || input.aiming) e.preventDefault();
  });

  D.c.onpointerdown = e => {
    if (e.pointerType === 'mouse') {
      if (canLockPointer()) lockPointer();
      _mouseCanvasDown = true;
      syncMouseButtons(e.buttons);
      return;
    }
    _lastTouchAt = performance.now();
    input.did = e.pointerId;
    input.lx = e.clientX;
    try { D.c.setPointerCapture(input.did); } catch (_) {}
  };
  D.c.onpointermove = e => {
    if (e.pointerType === 'mouse') {
      if (_mouseCanvasDown || document.pointerLockElement === D.c) syncMouseButtons(e.buttons);
      return;
    }
    if (e.pointerId === input.did) {
      input.camYaw -= (e.clientX - input.lx) * 0.006;
      input.lx = e.clientX;
      input.dragCooldown = 1.5;
    }
  };
  D.c.onpointerup = D.c.onpointercancel = e => {
    if (e.pointerType === 'mouse') {
      if ((e.buttons & 3) === 0) _mouseCanvasDown = false;
      syncMouseButtons(e.buttons);
      return;
    }
    input.did = null;
  };
  addEventListener('pointerup', e => {
    if (e.pointerType !== 'mouse') return;
    if ((e.buttons & 3) === 0) _mouseCanvasDown = false;
    if (document.pointerLockElement === D.c || input.aiming || input.firing) {
      syncMouseButtons(e.buttons);
    }
  });
  addEventListener('pointercancel', e => {
    if (e.pointerType !== 'mouse') return;
    _mouseCanvasDown = false;
    input.aiming = 0;
    input.firing = 0;
  });
  D.c.addEventListener('mousedown', e => {
    if (isTouchUIActive() || performance.now() - _lastTouchAt < 800) return;
    if (e.button === 2) e.preventDefault();
    if (canLockPointer()) lockPointer();
    _mouseCanvasDown = true;
    syncMouseButtons(e.buttons);
  });
  addEventListener('mouseup', e => {
    if (isTouchUIActive() || performance.now() - _lastTouchAt < 800) return;
    if ((e.buttons & 3) === 0) _mouseCanvasDown = false;
    if (_mouseCanvasDown || document.pointerLockElement === D.c || input.aiming || input.firing) {
      syncMouseButtons(e.buttons);
    }
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== D.c && !_mouseCanvasDown) {
      input.aiming = 0;
      input.firing = 0;
    }
  });

  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement !== D.c) return;
    if (G.paused || G.busy || runtime.mOpen || SH.open) return;
    const dx = cl(e.movementX || 0, -120, 120);
    const dy = cl(e.movementY || 0, -120, 120);
    if (dx === 0 && dy === 0) return;
    const sensMul = (input.aiming && !P.veh) ? 0.65 : 1.0;
    input.camYaw -= dx * 0.0028 * sensMul;
    input.camPitch = cl((input.camPitch || 0) - dy * 0.0022 * sensMul, -0.55, 0.75);
    input.dragCooldown = 1.5;
  });

  /* Botones táctiles con modo vehículo (Freno de mano / Bocina) y fuego continuo */
  const bind = (el, f) => { if (el) el.onpointerdown = e => { e.preventDefault(); f(); }; };

  D.bA.onpointerdown = e => {
    e.preventDefault();
    if (G.paused || G.busy || runtime.mOpen || SH.open) return;
    try { D.bA.setPointerCapture(e.pointerId); } catch (_) {}
    if (P.veh) {
      input.horn = 1;
      if (P.veh.type !== 'patrol') {
        GameState.hooks?.onHorn?.();
        notifyLocalHorn();
      }
    } else {
      input.firing = 1;
      punch();
    }
  };
  D.bA.onpointerup = D.bA.onpointercancel = () => { input.firing = 0; input.horn = 0; };

  bind(D.bB, executeContextAction);

  D.bC.onpointerdown = e => {
    e.preventDefault();
    if (G.paused || G.busy || runtime.mOpen || SH.open) return;
    try { D.bC.setPointerCapture(e.pointerId); } catch (_) {}
    if (P.veh) {
      input.handbrake = 1;
    } else {
      jump();
    }
  };
  D.bC.onpointerup = D.bC.onpointercancel = () => { input.handbrake = 0; };

  D.bD.onpointerdown = e => {
    e.preventDefault();
    if (G.paused || G.busy || runtime.mOpen || SH.open) return;
    input.run = 1;
    try { D.bD.setPointerCapture(e.pointerId); } catch (_) {}
  };
  D.bD.onpointerup = D.bD.onpointercancel = D.bD.onpointerleave = () => { input.run = 0; };

  /* Controles táctiles de conducción (multi-touch seguro con Set de pointerIds) */
  _drvHoldResets.length = 0;
  const bindHoldBtn = (el, onDown, onUp) => {
    if (!el) return;
    const activeIds = new Set();
    _drvHoldResets.push(() => {
      activeIds.clear();
      el.classList.remove('pressed');
    });
    const release = e => {
      if (e && e.pointerId != null) activeIds.delete(e.pointerId);
      else activeIds.clear();
      if (activeIds.size === 0) {
        el.classList.remove('pressed');
        onUp();
      }
    };
    el.onpointerdown = e => {
      e.preventDefault();
      if (G.paused || G.busy || runtime.mOpen || SH.open) return;
      activeIds.add(e.pointerId);
      el.classList.add('pressed');
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      onDown();
    };
    el.onpointerup = release;
    el.onpointercancel = release;
    el.onlostpointercapture = release;
  };

  bindHoldBtn(D.bL, () => { input.vehLeft = 1; }, () => { input.vehLeft = 0; });
  bindHoldBtn(D.bR, () => { input.vehRight = 1; }, () => { input.vehRight = 0; });
  bindHoldBtn(D.bGas, () => { input.vehGas = 1; }, () => { input.vehGas = 0; });
  bindHoldBtn(D.bRev, () => { input.vehRev = 1; }, () => { input.vehRev = 0; });
  bindHoldBtn(D.bHb, () => { input.handbrake = 1; }, () => { input.handbrake = 0; });
  bindHoldBtn(D.bHn, () => {
    input.horn = 1;
    if (P.veh && P.veh.type !== 'patrol') {
      GameState.hooks?.onHorn?.();
      notifyLocalHorn();
    }
  }, () => { input.horn = 0; });
  bind(D.bEx, executeContextAction);

  /* Botones HUD */
  bind(D.pz, () => { playClick(); pause(); });
  bind(D.bMute, () => { toggleMuteAction(); });
  bind(D.bW, () => { if (G.paused || G.busy || runtime.mOpen) return; cycleWeaponSafe(); });
  bind(D.bP, () => { if (G.paused || G.busy || runtime.mOpen) return; playClick(); phToggle(!runtime.phO); });
  D.bWl.onpointerdown = e => {
    e.preventDefault();
    if (G.paused || G.busy || runtime.mOpen || SH.open) return;
    const v = P.veh;
    if (v && (v.type === 'moto' || v.bike)) {
      input.wheelie = 1;
      try { D.bWl.setPointerCapture(e.pointerId); } catch (_) {}
      playClick();
    }
  };
  D.bWl.onpointerup = D.bWl.onpointercancel = D.bWl.onpointerleave = () => { input.wheelie = 0; };
  if (D.bDr) D.bDr.onpointerdown = e => {
    e.preventDefault();
    if (G.paused || G.busy || runtime.mOpen || SH.open) return;
    input.drift = input.drift ? 0 : 1;
    setClass(D.bDr, 'on', !!input.drift);
    playClick();
  };
  bind(D.bRd, cycleRadioAction);
  bind(D.bFp, toggleFirstPersonAction);
  bind(D.bMap, () => { if (G.busy) return; playClick(); runtime.mOpen ? closeMap() : openMap(); });
  bind(D.mm, () => { if (G.busy || G.paused) return; playClick(); openMap(); });
  bind(D.mapx, () => { playClick(); closeMap(); });

  /* Tienda controles + scroll flechas */
  D.sx.onclick = () => { playClick(); closeShop(); };
  if (D.sg) D.sg.addEventListener('scroll', updateShopScrollNav, { passive: true });
  if (D.sgPrev) D.sgPrev.onclick = () => { playClick(); D.sg.scrollBy({ left: -260, behavior: 'smooth' }); };
  if (D.sgNext) D.sgNext.onclick = () => { playClick(); D.sg.scrollBy({ left: 260, behavior: 'smooth' }); };

  /* Celular */
  D.ph.onpointerdown = e => {
    e.stopPropagation();
  };
  D.ph.onclick = e => {
    if (G.paused || G.busy || runtime.mOpen) return;
    if (e.target && e.target.tagName === 'INPUT') {
      e.stopPropagation();
      return;
    }
    const target = e.target && e.target.closest ? e.target.closest('[data-a]') : null;
    const a = target && target.dataset ? target.dataset.a : '';
    if (!a) return;
    e.stopPropagation();
    if (a === 'anr:close') { playClick(); phToggle(0); return; }
    if (a === 'anr:wait') { playClick(); phAnr = false; phDraw(); return; }
    if (phAnr) return;
    playClick();
    if (a === 'x') { phToggle(0); return; }
    if (a === 'nav:back') {
      if (phv === 'home') { phToggle(0); return; }
      phv = 'home';
    } else if (a === 'm') { phv = 'm'; _phCallRefT = 0.45; }
    else if (a.startsWith('call:')) {
      callUniqueNpc(a.slice(5));
    } else if (a.startsWith('callcancel:')) {
      cancelUniqueNpcCall(a.slice(11));
    }
    else if (a === 'h') phv = 'home';
    else if (a === 'b') { phv = 'b'; }
    else if (a === 'contacts') phv = 'contacts';
    else if (a === 'j') phv = 'j';
    else if (a === 'f') phv = 'f';
    else if (a === 'gps') phv = 'gps';
    else if (a === 'rad') phv = 'rad';
    else if (a === 'info') phv = 'info';
    else if (a === 'iphone') phv = 'iphone';
    else if (a === 'iphone:cash') { payNextCuota('cash'); }
    else if (a === 'iphone:bank') { payNextCuota('bank'); }
    else if (a === 'iphone:paper') { openCuotaModal(); }
    else if (a === 'buber') phv = 'buber';
    else if (a === 'buber:toggle') { toggleBuberActive(); }
    else if (a === 'buber:cancel') { cancelBuberRide(false); }
    else if (a === 'buber:accept') { if (acceptBuberOffer()) { phToggle(0); return; } }
    else if (a === 'buber:reject') { rejectBuberOffer(false); }
    else if (a.startsWith('btab:')) {
      mmTab = a.slice(5);
    } else if (a.startsWith('bdep:')) {
      const val = a.slice(5);
      let amt = 0;
      if (val === 'all') amt = P.money;
      else if (val === 'half') amt = Math.floor(P.money / 2);
      else if (val === 'custom') {
        const inp = $('mm-amt');
        amt = inp ? Number(inp.value) : 0;
      } else amt = Number(val);
      bankDeposit(amt);
    } else if (a.startsWith('bwd:')) {
      const val = a.slice(4);
      let amt = 0;
      if (val === 'all') amt = P.bank | 0;
      else if (val === 'half') amt = Math.floor((P.bank | 0) / 2);
      else if (val === 'custom') {
        const inp = $('mm-amt');
        amt = inp ? Number(inp.value) : 0;
      } else amt = Number(val);
      bankWithdraw(amt);
    } else if (a.startsWith('gps:')) {
      const arg = a.slice(4);
      if (arg === 'clear') {
        setWP(null);
        say('📍 Destino borrado');
      } else {
        const places = getQuickGpsPlaces();
        const l = places[Number(arg)];
        if (l) {
          setWP({ x: l.x, z: l.z });
          routeUpd(true);
          say('📍 GPS: ' + l.n);
          phToggle(0);
          return;
        }
      }
    } else if (a.startsWith('rad:')) {
      const live = getRadioClockState();
      if (P.veh && !P.veh.bike) {
        runtime.radio = runtime.radio > 0 ? 0 : 1;
        say('📻 ' + (runtime.radio > 0 ? 'En vivo: ' + live.track.n : 'Apagada'));
      } else if (ownsPortableRadio()) {
        PR.st = PR.st > 0 ? 0 : 1;
        say('📻 ' + (PR.st > 0 ? 'En vivo: ' + live.track.n : 'Apagada'));
      }
    } else if (a === 'sr:cancel' || a === 'race:cancel') {
      cancelStreetRace();
      phToggle(0);
      return;
    } else if (a.startsWith('sr:gps:')) {
      const raceId = a.slice(7);
      markStreetRaceOnMap(raceId);
      phToggle(0);
      return;
    } else if (a.startsWith('sr:spawn:')) {
      const raceId = a.slice(9);
      spawnWonRaceCar(raceId);
      phToggle(0);
      return;
    } else if (a[0] === 'c') callService(a[2]);
    else if (a[0] === 'k') { a.slice(2) === 'no' ? endJ() : startJ(a.slice(2)); phToggle(0); return; }
    phDraw();
  };

  /* Mapa HD interacción: clic/toque destino + zoom rueda del mouse + zoom pellizco 2 dedos (Android) + paneo */
  const handleMapTap = pt => {
    if (_mapZoomBadgeRect &&
        pt.x >= _mapZoomBadgeRect.x - 4 && pt.x <= _mapZoomBadgeRect.x + _mapZoomBadgeRect.w + 4 &&
        pt.y >= _mapZoomBadgeRect.y - 4 && pt.y <= _mapZoomBadgeRect.y + _mapZoomBadgeRect.h + 4) {
      resetMapView();
      playClick();
      drawMap();
      return;
    }
    const b = syncMapBounds();
    const kxBase = mapW / (b.maxX - b.minX);
    const kzBase = mapH / (b.maxZ - b.minZ);
    const baseX = (pt.x - mapPanX) / mapZoom;
    const baseY = (pt.y - mapPanY) / mapZoom;
    const wx = baseX / kxBase + b.minX;
    const wz = baseY / kzBase + b.minZ;
    const WP = runtime.WP;
    const wpScreenX = WP ? ((WP.x - b.minX) * kxBase * mapZoom + mapPanX) : 0;
    const wpScreenY = WP ? ((WP.z - b.minZ) * kzBase * mapZoom + mapPanY) : 0;
    if (WP && Math.hypot(wpScreenX - pt.x, wpScreenY - pt.y) < 18) {
      setWP(null);
      playClick();
      say('📍 Destino borrado');
    } else if (wx > b.minX + 15 && wx < b.maxX - 15 && wz > b.minZ + 15 && wz < b.maxZ - 15) {
      setWP({ x: wx, z: wz });
      playClick();
      say('📍 Destino marcado en el mapa');
      routeUpd(true);
    }
    drawMap();
  };

  D.fm.addEventListener('wheel', e => {
    if (!runtime.mOpen) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = canvasClientToMapPx(e.clientX, e.clientY);
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 120;
    dy = cl(dy, -180, 180);
    const factor = Math.exp(-dy * 0.0022);
    zoomMapAt(mapZoom * factor, pt.x, pt.y);
  }, { passive: false });

  /* Evitar que el navegador móvil intercepte el gesto de dos dedos en Android */
  D.fm.addEventListener('touchstart', e => {
    if (runtime.mOpen && e.touches.length >= 2) e.preventDefault();
  }, { passive: false });
  D.fm.addEventListener('touchmove', e => {
    if (runtime.mOpen) e.preventDefault();
  }, { passive: false });

  D.fm.onpointerdown = e => {
    if (!runtime.mOpen) return;
    e.preventDefault();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { D.fm.setPointerCapture(e.pointerId); } catch (_) {}
    const pt = canvasClientToMapPx(e.clientX, e.clientY);
    _mapPtrs.set(e.pointerId, { x: pt.x, y: pt.y, clientX: e.clientX, clientY: e.clientY });

    if (_mapPtrs.size === 1) {
      _mapGesture.primaryId = e.pointerId;
      _mapGesture.downX = e.clientX;
      _mapGesture.downY = e.clientY;
      _mapGesture.lastX = pt.x;
      _mapGesture.lastY = pt.y;
      _mapGesture.moved = false;
      _mapGesture.wasPinch = false;
      _mapGesture.pinchDist = 0;
    } else if (_mapPtrs.size >= 2) {
      const pts = Array.from(_mapPtrs.values());
      const p1 = pts[0], p2 = pts[1];
      _mapGesture.wasPinch = true;
      _mapGesture.moved = true;
      _mapGesture.pinchDist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      _mapGesture.pinchMidX = (p1.x + p2.x) * 0.5;
      _mapGesture.pinchMidY = (p1.y + p2.y) * 0.5;
      updateMapCursor(true);
    }
  };

  D.fm.onpointermove = e => {
    if (!runtime.mOpen || !_mapPtrs.has(e.pointerId)) return;
    e.preventDefault();
    const pt = canvasClientToMapPx(e.clientX, e.clientY);
    _mapPtrs.set(e.pointerId, { x: pt.x, y: pt.y, clientX: e.clientX, clientY: e.clientY });

    if (_mapPtrs.size >= 2) {
      const pts = Array.from(_mapPtrs.values());
      const p1 = pts[0], p2 = pts[1];
      const newDist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5;
      if (_mapGesture.pinchDist > 0) {
        const bx = (_mapGesture.pinchMidX - mapPanX) / mapZoom;
        const by = (_mapGesture.pinchMidY - mapPanY) / mapZoom;
        mapZoom = cl(mapZoom * (newDist / _mapGesture.pinchDist), MAP_MIN_ZOOM, MAP_MAX_ZOOM);
        mapPanX = midX - bx * mapZoom;
        mapPanY = midY - by * mapZoom;
        clampMapView();
        drawMap();
      }
      _mapGesture.pinchDist = newDist;
      _mapGesture.pinchMidX = midX;
      _mapGesture.pinchMidY = midY;
      _mapGesture.wasPinch = true;
      _mapGesture.moved = true;
      return;
    }

    if (e.pointerId === _mapGesture.primaryId) {
      const distDown = Math.hypot(e.clientX - _mapGesture.downX, e.clientY - _mapGesture.downY);
      if (distDown > 6) _mapGesture.moved = true;
      if (mapZoom > 1.001 && _mapGesture.moved) {
        mapPanX += pt.x - _mapGesture.lastX;
        mapPanY += pt.y - _mapGesture.lastY;
        clampMapView();
        updateMapCursor(true);
        drawMap();
      }
      _mapGesture.lastX = pt.x;
      _mapGesture.lastY = pt.y;
    }
  };

  const endMapPointer = (e, cancelled) => {
    if (!_mapPtrs.has(e.pointerId)) return;
    e.preventDefault();
    const pt = canvasClientToMapPx(e.clientX, e.clientY);
    _mapPtrs.delete(e.pointerId);
    try {
      if (D.fm.hasPointerCapture && D.fm.hasPointerCapture(e.pointerId)) {
        D.fm.releasePointerCapture(e.pointerId);
      }
    } catch (_) {}

    if (_mapPtrs.size >= 2) {
      const pts = Array.from(_mapPtrs.values());
      const p1 = pts[0], p2 = pts[1];
      _mapGesture.pinchDist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      _mapGesture.pinchMidX = (p1.x + p2.x) * 0.5;
      _mapGesture.pinchMidY = (p1.y + p2.y) * 0.5;
      return;
    }

    if (_mapPtrs.size === 1) {
      const [[remId, remPt]] = _mapPtrs.entries();
      _mapGesture.primaryId = remId;
      _mapGesture.lastX = remPt.x;
      _mapGesture.lastY = remPt.y;
      _mapGesture.pinchDist = 0;
      return;
    }

    const shouldTap = !cancelled && !_mapGesture.moved && !_mapGesture.wasPinch;
    _mapGesture.moved = false;
    _mapGesture.wasPinch = false;
    _mapGesture.pinchDist = 0;
    _mapGesture.primaryId = null;
    updateMapCursor(false);

    if (shouldTap && runtime.mOpen) {
      handleMapTap(pt);
    }
  };

  D.fm.onpointerup = e => endMapPointer(e, false);
  D.fm.onpointercancel = e => endMapPointer(e, true);
  D.fm.onlostpointercapture = e => endMapPointer(e, true);
  D.fm.oncontextmenu = e => { e.preventDefault(); setWP(null); playClick(); drawMap(); };

  /* Resize de mapa HD, minimapa HiDPI y flechas de tienda */
  onResize(() => {
    syncMinimapDPR();
    drawMM();
    if (runtime.mOpen) {
      sizeHDMapCanvas();
      drawMap();
    }
    if (SH.open) updateShopScrollNav();
  });
  addEventListener('orientationchange', () => {
    setTimeout(() => {
      syncMinimapDPR();
      drawMM();
      if (runtime.mOpen) {
        sizeHDMapCanvas();
        drawMap();
      }
      if (SH.open) updateShopScrollNav();
    }, 120);
  });
  onGraphicsApply(() => {
    syncMinimapDPR();
    drawMM();
  });

  /* Reset UI handler */
  registerResetHandler(() => {
    cancelFade();
    D.dlg.style.display = 'none';
    if (SH.open || SH.s) {
      closeShop();
      SH.t = 0;
      D.shop.style.display = 'none';
      if (SH.s && SH.s.npc && !SH.s.always) SH.s.npc.visible = false;
      SH.s = null;
    }
    if (G.inside >= 0) exitNow();
    clearInputs();
    _msgQueue.length = 0;
    _curMsg = '';
    setText(D.msg, '');
    setClass(D.msg, 'on', false);
    dmgFlash = 0;
    setOpacity(D.dmgFx, '0');
    phToggle(0);
    phAnr = false;
    mmTab = 'dep';
    _phCallRefT = 0;
    for (const k in cdl) delete cdl[k];
    setDisplay(D.sc, 'none');
    setDisplay(D.spd, 'none');
    setDisplay(D.stuntBadge, 'none');
    setClass(D.stuntBadge, 'is-active', false);
    setClass(D.stuntBadge, 'is-finish', false);
    setDisplay(D.reticle, 'none');
    setDisplay(D.ctxHint, 'none');
    setDisplay(D.raceWpt, 'none');
    setClass(D.raceWpt, 'is-warn', false);
    setDisplay(D.racePrompt, 'none');
    setDisplay(D.raceCountdown, 'none');
    setDisplay(D.raceResult, 'none');
    if (D.moneyDeltas) D.moneyDeltas.textContent = '';
    _mmZoom = 1;
    _lastMmZoom = 1;
    _lastMmRot = 1e9;
    _lastRaceCdKey = '';
    pM = GameState.P.money;
    if (runtime.mOpen) closeMap();
  });

  /* Eventos y controles UI de Multijugador */
  const mpPillEl = $('mp-pill');
  if (mpPillEl) mpPillEl.onclick = () => { playClick(); toggleMPPanel(); };
  const bChatEl = $('bChat');
  if (bChatEl) bChatEl.onclick = () => { playClick(); if (_mpChatOpen) closeMPChat(); else openMPChat(); };
  const mpChatForm = $('mp-chat-form');
  if (mpChatForm) {
    mpChatForm.addEventListener('submit', ev => {
      ev.preventDefault();
      const inp = $('mp-chat-in');
      if (inp && inp.value.trim()) {
        sendChat(inp.value.trim());
      }
      closeMPChat();
    });
  }
  onMPChange((kind) => {
    syncMPHud();
    if (kind === 'chat' || kind === 'connected') renderMPChat(true);
    if (kind === 'disconnected') {
      closeMPPanel();
      closeMPChat();
    }
  });
  syncMPHud();

  showMenuEl(false);
  const urlParams = new URLSearchParams(location.search);
  const urlSrv = urlParams.get('server');
  const urlMp = urlParams.get('mp');
  if (urlSrv) {
    view('mpJoin', { serverName: urlSrv });
  } else if (urlMp === 'host') {
    view('mpHost');
  } else if (urlMp === 'join') {
    view('mpJoin');
  } else {
    view('main');
  }
}

/* ---------- Tick FPS dentro del único RAF ---------- */
export function tickFPS(now) {
  fpsFrames++;
  if (now - fpsTimer >= 500) {
    if (GameState.O.fps) {
      setText(D.fpsd, Math.round(fpsFrames * 1000 / (now - fpsTimer)) + ' FPS');
    }
    fpsFrames = 0;
    fpsTimer = now;
  }
}

/* ---------- Update UI por frame (cero innerHTML) ---------- */
export function updateUI(dt) {
  const { G, P, SH, LIGHT, PR, runtime, world, time, fx } = GameState;

  /* Feedback audio dinero/daño + popups animados de cambio de plata + overlay radial rojo */
  const moneyDelta = Math.round(P.money - pM);
  if (moneyDelta !== 0) {
    if (moneyDelta > 0) snd('cash');
    if (G.started) spawnMoneyDelta(moneyDelta);
  }
  if (P.hp < pH - 0.5) {
    snd('ouch');
    if (dmgFlash < 0.35) triggerDamageOverlay(pH - P.hp);
  }
  pM = P.money;
  pH = P.hp;

  if (dmgFlash > 0) {
    dmgFlash = Math.max(0, dmgFlash - dt * 2.2);
    setOpacity(D.dmgFx, dmgFlash > 0.005 ? dmgFlash.toFixed(2) : '0');
  }

  /* Cooldowns teléfono y actualización en vivo de app Mensajes (llamada a NPCs únicos) */
  for (const k in cdl) cdl[k] -= dt;
  if (runtime.phO && phv === 'm') {
    _phCallRefT -= dt;
    if (_phCallRefT <= 0) {
      _phCallRefT = 0.45;
      phDraw();
    }
  }

  /* Cola FIFO de mensajes toast */
  if (runtime.mt > 0) {
    runtime.mt -= dt;
    if (runtime.mt <= 0) {
      if (_msgQueue.length > 0) {
        const next = _msgQueue.shift();
        showToast(next, _msgQueue.length > 0 ? 1.55 : 2.1);
      } else {
        _curMsg = '';
        setClass(D.msg, 'on', false);
      }
    }
  }

  /* Tienda animación */
  const s = SH.s;
  if (s) {
    const n = s.npc;
    if (SH.open) {
      if (SH.t > 0.35 && n && !s.always) {
        SH.pop = Math.min(1, SH.pop + dt * 2.2);
        const p = SH.pop - 1;
        n.scale.setScalar(Math.max(0.01, (1 + 2.70158 * p * p * p + 1.70158 * p * p) * PERSON_SCALE));
      }
      if (SH.t > 0.8) {
        setOpacity(D.sb, 1);
        SH.ti += dt * 38;
        setText(D.sb, SH.txt.slice(0, SH.ti | 0));
        SH.cd += dt;
        if (SH.cd > 0.9 && !SH.cards) { SH.cards = 1; mkCards(); }
      }
      if (n && n.arm) n.arm.rotation.z = SH.ti < 30 ? 2.5 + Math.sin(time.last / 110) * 0.5 : 0.2;
    } else if (SH.t <= 0) {
      D.shop.style.display = 'none';
      if (n && !s.always) n.visible = false;
      SH.s = null;
    }
  }

  /* Radio portátil y linterna */
  PR.x = P.x; PR.z = P.z;
  if (!ownsPortableRadio()) PR.st = 0;
  if (LIGHT.on && ownsFlashlight()) {
    if (G.inside < 0) {
      plight.visible = true;
      plight.intensity = Math.max(plight.intensity, 1.7 * Math.PI);
    }
  } else LIGHT.on = 0;

  /* Zona más cercana (cada 6 frames) */
  const slowUiTick = (_uiFrame++ % 6) === 0;
  if (slowUiTick) {
    if (G.inside === 10) {
      _lastZoneName = 'Otro Plano';
    } else {
      let zName = 'Casabó', zd2 = 1600;
      for (let i = 0; i < world.LM.length; i++) {
        const l = world.LM[i];
        const dxL = l.x - P.x, dzL = l.z - P.z;
        const d2 = dxL * dxL + dzL * dzL;
        if (d2 < zd2) { zd2 = d2; zName = l.n; }
      }
      _lastZoneName = zName;
    }
  }

  /* HUD texto, barras de HP/Armadura y estrellas de búsqueda */
  setText(D.money, '$' + P.money);
  const hpVal = cl(P.hp, 0, 100);
  setWidth(D.hpb, hpVal.toFixed(1) + '%');
  const isHpLow = hpVal <= 25;
  setClass(D.hpb, 'g5-low', isHpLow);
  if (D.hpb && _lastHpLow !== isHpLow) {
    _lastHpLow = isHpLow;
    D.hpb.style.background = isHpLow ? 'linear-gradient(90deg,#a31515,#e04040)' : 'linear-gradient(90deg,#4f9a63,#8fd49e)';
  }
  setText(D.hpv, Math.ceil(hpVal));

  const armVal = cl(P.arm || 0, 0, 50);
  setWidth(D.armb, (armVal * 2).toFixed(1) + '%');
  setText(D.armv, armVal > 0 ? '🦺' + (armVal | 0) : '0');
  setClass(D.armRow, 'empty', armVal <= 0);

  const want = cl(P.want | 0, 0, 3);
  setDisplay(D.want, want > 0 ? 'flex' : 'none');
  setClass(D.want, 'evading', want > 0 && !!fx.wantedEvading);
  for (let i = 0; i < wantStars.length; i++) {
    setClass(wantStars[i], 'on', i < want);
  }

  const totalMins = (time.T * 60) | 0;
  const clkKey = totalMins + '|' + (GameState.mansion.hasDoorKey ? 1 : 0) + '|' + (GameState.mansion.hasKey ? 1 : 0) + '|' + (GameState.anuelGarage && GameState.anuelGarage.hasKey ? 1 : 0) + '|' + (P.bat ? 1 : 0) + '|' + (P.fx | 0) + '|' + (P.cur || '') + ':' + P.ammo + '|' + (P.sp | 0);
  if (_lastClkKey !== clkKey) {
    _lastClkKey = clkKey;
    const hh = String((totalMins / 60) | 0).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    setText(
      D.clk,
      '🕒 ' + hh + ':' + mm +
      (GameState.mansion.hasDoorKey ? ' 🗝️' : '') +
      (GameState.mansion.hasKey ? ' 🔑⚡' : '') +
      (GameState.anuelGarage && GameState.anuelGarage.hasKey ? ' 🗝️🏍️' : '') +
      (P.bat ? ' 🏏' : '') +
      (P.fx > 0 ? ' 🌿' + (P.fx | 0) + 's' : '') +
      (P.cur ? ' 🔫' + P.ammo : '') +
      (P.sp > 0 ? ' ⚡' + (P.sp | 0) + 's' : '')
    );
  }
  setOpacity(D.fx, P.fx > 0 ? Math.min(0.9, P.fx / 3).toFixed(2) : '0');
  syncMuteButton();

  /* Inventario con estado ON/OFF para linterna y radio + índices 1–5 (cada 6 frames o al cambiar) */
  if (slowUiTick) {
    setText(D.slots, '🎒 ' + usedSlots() + '/' + MAXS);
    visibleInvKeys.length = 0;
    let slotNum = 0;
    for (const [k, entry] of invButtons) {
      const cnt = P.inv[k] | 0;
      if (cnt > 0) {
        slotNum++;
        visibleInvKeys.push(k);
        setDisplay(entry.el, '');
        setText(entry.keyEl, String(slotNum));
        const t = ITEMS[k];
        if (t.special === 'lint') {
          const on = !!LIGHT.on;
          setText(entry.lblEl, on ? '🔦 ON' : '🔦 OFF');
          setClass(entry.el, 'inv-on', on);
          setClass(entry.el, 'inv-off', !on);
        } else if (t.special === 'radio') {
          const on = PR.st > 0;
          setText(entry.lblEl, on ? '📻 ON' : '📻 OFF');
          setClass(entry.el, 'inv-on', on);
          setClass(entry.el, 'inv-off', !on);
        } else if (t.equipHold === 'palanca') {
          const eq = P.hold === 'palanca';
          setText(entry.lblEl, t.e + cnt);
          setClass(entry.el, 'inv-on', eq);
          setClass(entry.el, 'inv-off', !eq);
        } else {
          setText(entry.lblEl, t.e + cnt);
          setClass(entry.el, 'inv-on', false);
          setClass(entry.el, 'inv-off', false);
        }
      } else {
        setDisplay(entry.el, 'none');
      }
    }
  }

  /* Retícula central: punto normal siempre visible (rojo al apuntar un objetivo + hitmarker al impactar) */
  const inIntro = !!(GameState.intro && GameState.intro.active);
  setClass(document.body, 'intro-active', inIntro);
  const playing = G.started && !G.paused && !G.busy && !SH.open && !runtime.mOpen && !inIntro;
  const isPass = isLocalRidingPassenger() || !!P.busRide;
  const armedReticle = (typeof fx.reticle === 'boolean' ? fx.reticle : !!P.cur) && !P.veh && !isPass;
  setDisplay(D.reticle, playing ? 'block' : 'none');
  setClass(D.reticle, 'dot-only', true);
  setClass(D.reticle, 'lock', armedReticle && !!fx.reticleLock);
  setClass(D.reticle, 'aim', armedReticle && !!GameState.input.aiming);
  setClass(D.reticle, 'fp-ads', armedReticle && !!GameState.input.fp && !!GameState.input.aiming && P.cur === 'ak' && !runtime.phO);
  const hitActive = armedReticle && (fx.hitmarkerT || 0) > 0;
  setClass(D.reticle, 'hit', hitActive && !fx.hitmarkerHead);
  setClass(D.reticle, 'hit-head', hitActive && !!fx.hitmarkerHead);

  /* Botones contextuales + modo vehículo (freno mano, bocina, willy, velocímetro) */
  if (slowUiTick) {
    const act = getContextAction();
    setText(D.bB, act.label);
    const showHint = playing && !runtime.phO && !isTouchUIActive() && (
      act.type === 'enterDoor' || act.type === 'exitInterior' ||
      act.type === 'mansionLocked' || act.type === 'mansionKey' ||
      act.type === 'anuelGarage' || act.type === 'anuelGarageLocked' || act.type === 'anuelGarageKey' ||
      act.type === 'enterGate' || act.type === 'shop' || act.type === 'dap' || act.type === 'leatherBag' || act.type === 'uGarage' || act.type === 'offroadBooth' ||
      act.type === 'offroadTrailerRamp' || act.type === 'stealTrailerBike' ||
      act.type === 'enterPassenger' || act.type === 'exitPassenger' || act.type === 'vehFull' ||
      act.type === 'carjack' || act.type === 'stealPatrol' ||
      act.type === 'boardBus' || act.type === 'busSit' || act.type === 'busStand' ||
      act.type === 'busExit' || act.type === 'busSeatBusy' || act.type === 'busAisle'
    );
    const busHud = playing && !runtime.phO ? GameState.hooks?.getBusHudInfo?.() : null;
    if (showHint) {
      setDisplay(D.ctxHint, 'block');
      const prefix = (act.type === 'busAisle' || act.type === 'busSeatBusy') ? '' : '[E] ';
      setText(D.ctxHint, prefix + act.label);
    } else if (busHud) {
      setDisplay(D.ctxHint, 'block');
      setText(D.ctxHint, busHud);
    } else {
      setDisplay(D.ctxHint, 'none');
    }
  } else if (!playing || runtime.phO) {
    setDisplay(D.ctxHint, 'none');
  }

  const inVeh = !!P.veh;
  setClass(document.body, 'in-veh', inVeh);
  if (lastVehMode !== inVeh) {
    lastVehMode = inVeh;
    if (inVeh) {
      GameState.input.aiming = 0;
      GameState.input.firing = 0;
      GameState.input.run = 0;
      GameState.input.jid = null;
      GameState.input.jx = 0;
      GameState.input.jy = 0;
      if (D.kn) D.kn.style.transform = '';
    } else {
      GameState.input.handbrake = 0;
      GameState.input.drift = 0;
      GameState.input.wheelie = 0;
      GameState.input.horn = 0;
      GameState.input.vehLeft = 0;
      GameState.input.vehRight = 0;
      GameState.input.vehGas = 0;
      GameState.input.vehRev = 0;
      setClass(D.bDr, 'on', false);
      resetDrvHoldBtns();
    }
  }
  setDisplay(D.bD, (inVeh || isPass) ? 'none' : '');
  setDisplay(D.bC, isPass ? 'none' : '');
  setDisplay(D.bA, isPass ? 'none' : '');
  setText(D.bC, inVeh ? '🛑 FRENO' : 'SALTAR');
  setText(D.bA, inVeh
    ? (P.veh.type === 'patrol' ? (P.veh.sirenOn ? '🚨 SIRENA ON' : '🚨 SIRENA') : '📯 BOCINA')
    : P.cur ? '🔫 DISPARAR' : P.hold === 'bate' ? '🏏 BATEAR' : P.hold === 'palanca' ? '🚬 FUMAR' : '👊 PEGAR');

  if (D.bHn) {
    const isPatrol = inVeh && P.veh.type === 'patrol';
    setText(D.bHn, isPatrol ? '🚨' : '📯');
    setClass(D.bHn, 'siren-on', isPatrol && !!P.veh.sirenOn);
  }

  const isTwoWheel = inVeh && (P.veh.type === 'moto' || !!P.veh.bike);
  const wpNow = isTwoWheel ? (P.veh.wp || 0) : 0;
  setDisplay(D.bWl, 'inline-flex');
  setClass(D.bWl, 'wl-off', !isTwoWheel || (Math.abs(P.veh.v || 0) <= 2.5 && wpNow <= 0.05));
  setClass(D.bWl, 'wl-danger', isTwoWheel && wpNow > 1.08);

  setDisplay(D.bRd, (inVeh && !P.veh.bike) || ownsPortableRadio() ? 'inline-flex' : 'none');
  setClass(D.bFp, 'fp-on', !!GameState.input.fp);
  setText(D.bW, { fist: '👊', bate: '🏏', palanca: '🚬' }[P.hold] || (P.cur ? ('🔫 ' + (G.inside === 10 ? '∞' : P.ammo)) : '👊'));

  /* Insignia en vivo de Stunt / Drift Combo (GameState.fx.stunt) */
  const stunt = fx.stunt;
  const showStuntActive = !!(playing && G.inside < 0 && stunt && stunt.active);
  const showStuntFinish = !!(playing && G.inside < 0 && stunt && !stunt.active && (stunt.lastTimer || 0) > 0 && stunt.lastText);
  if (showStuntActive) {
    setDisplay(D.stuntBadge, 'flex');
    setClass(D.stuntBadge, 'is-active', true);
    setClass(D.stuntBadge, 'is-finish', false);
    setText(D.stuntLabel, stunt.label || 'ACROBACIA');
    const comboN = stunt.combo | 0;
    setDisplay(D.stuntCombo, comboN > 1 ? 'inline-block' : 'none');
    if (comboN > 1) setText(D.stuntCombo, 'x' + comboN);
    const scVal = Math.round(stunt.score || 0);
    setDisplay(D.stuntSub, scVal > 0 ? 'block' : 'none');
    if (scVal > 0) setText(D.stuntSub, '+' + scVal.toLocaleString('es-UY') + ' pts');
  } else if (showStuntFinish) {
    setDisplay(D.stuntBadge, 'flex');
    setClass(D.stuntBadge, 'is-active', false);
    setClass(D.stuntBadge, 'is-finish', true);
    setText(D.stuntLabel, stunt.lastText);
    setDisplay(D.stuntCombo, 'none');
    setDisplay(D.stuntSub, 'none');
  } else {
    setDisplay(D.stuntBadge, 'none');
    setClass(D.stuntBadge, 'is-active', false);
    setClass(D.stuntBadge, 'is-finish', false);
  }

  /* Estadio marcador / Oleada de Zombis en Otro Plano */
  if (G.inside === 4) {
    const m = cl((time.T - 17) / 1.5 * 90, 0, 90);
    const sc = getMatchScore(time.T >= 18.5 ? 90 : m);
    setDisplay(D.sc, 'block');
    setText(D.sc, 'NAC ' + sc[0] + ' - ' + sc[1] + ' PEÑ · ' + (time.T < 17 ? 'Previa' : time.T >= 18.5 ? 'Final' : (m | 0) + "'"));
  } else if (G.inside === 10 && runtime.zombiePlane && runtime.zombiePlane.active) {
    const zp = runtime.zombiePlane;
    let alive = zp.toSpawn | 0;
    for (let i = 0; i < zp.zombies.length; i++) if (!zp.zombies[i].dead) alive++;
    setDisplay(D.sc, 'block');
    setText(D.sc, '🧟 OLEADA ' + zp.wave + ' · ZOMBIS: ' + alive + ' · BAJAS: ' + zp.kills);
  } else {
    setDisplay(D.sc, 'none');
  }

  /* HUD de Trabajo (siempre oculto si G.inside >= 0) */
  if (activityHudState.jobActive && G.inside < 0) {
    setDisplay(D.job, 'block');
    setText(D.jobL1, activityHudState.jobLine1);
    setText(D.jobL2, activityHudState.jobLine2);
    setTransform(D.jobArw, 'rotate(' + activityHudState.jobAngle.toFixed(3) + 'rad)');
  } else {
    setDisplay(D.job, 'none');
  }

  /* HUD Waypoint */
  if (activityHudState.wpVisible && G.inside < 0) {
    setDisplay(D.wpt, 'block');
    setText(D.wpt, activityHudState.wpText);
  } else {
    setDisplay(D.wpt, 'none');
  }

  /* HUD Circuito Off-Road, Carrera Callejera 1v1 (NPC rival) y Carrera Paralela Multijugador */
  const orHud = GameState.hooks?.getOffroadRaceState?.();
  const offroadRaceActive = !!(playing && G.inside < 0 && orHud && (orHud.active || (orHud.phase === 'finished' && orHud.resultText)));
  const srHud = (typeof getStreetRaceState === 'function' ? getStreetRaceState() : null) || GameState.hooks?.getStreetRaceState?.();
  const streetRaceActive = !!(playing && G.inside < 0 && !offroadRaceActive && srHud && srHud.active);
  const race = GameState.race;
  const raceHudAllowed = !!(race && playing && G.inside < 0 && !streetRaceActive && !offroadRaceActive);

  if (offroadRaceActive) {
    setDisplay(D.racePrompt, 'none');
    if (orHud.phase === 'staging') {
      setDisplay(D.raceCountdown, 'none');
      setClass(D.raceCountdown, 'is-braking', false);
      setClass(D.raceCountdown, 'is-go', false);
      setClass(D.raceCountdown, 'is-num', false);
      setDisplay(D.raceWpt, 'block');
      setClass(D.raceWpt, 'is-warn', false);
      setText(D.raceWpt, orHud.stagingText || ('🏁 ' + (orHud.label || 'Circuito Off-Road') + ' · Yendo a la línea de salida...'));
      setDisplay(D.raceResult, 'none');
      setClass(D.raceResult, 'is-win', false);
      setClass(D.raceResult, 'is-lose', false);
    } else if (orHud.phase === 'countdown') {
      const cdVal = Number.isFinite(orHud.countdown) && orHud.countdown > 0 ? Math.ceil(orHud.countdown) : 0;
      if (cdVal > 0) {
        const cdKey = 'or-' + cdVal;
        setDisplay(D.raceCountdown, 'block');
        setClass(D.raceCountdown, 'is-braking', false);
        setClass(D.raceCountdown, 'is-go', false);
        setClass(D.raceCountdown, 'is-num', true);
        setText(D.raceCountdown, String(cdVal));
        if (_lastRaceCdKey !== cdKey && D.raceCountdown) {
          _lastRaceCdKey = cdKey;
          D.raceCountdown.classList.remove('pop-anim');
          void D.raceCountdown.offsetWidth;
          D.raceCountdown.classList.add('pop-anim');
        }
      } else {
        setDisplay(D.raceCountdown, 'none');
      }
      setDisplay(D.raceWpt, 'block');
      setClass(D.raceWpt, 'is-warn', false);
      setText(D.raceWpt, '🏁 ' + (orHud.label || 'Circuito Off-Road') + ' · ¡Preparate!');
      setDisplay(D.raceResult, 'none');
      setClass(D.raceResult, 'is-win', false);
      setClass(D.raceResult, 'is-lose', false);
    } else if (orHud.phase === 'racing') {
      if ((orHud.goFlashT || 0) > 0) {
        setDisplay(D.raceCountdown, 'block');
        setClass(D.raceCountdown, 'is-braking', false);
        setClass(D.raceCountdown, 'is-num', false);
        setClass(D.raceCountdown, 'is-go', true);
        setText(D.raceCountdown, '¡YA!');
        if (_lastRaceCdKey !== 'or-go' && D.raceCountdown) {
          _lastRaceCdKey = 'or-go';
          D.raceCountdown.classList.remove('pop-anim');
          void D.raceCountdown.offsetWidth;
          D.raceCountdown.classList.add('pop-anim');
        }
      } else {
        setDisplay(D.raceCountdown, 'none');
        setClass(D.raceCountdown, 'is-braking', false);
        setClass(D.raceCountdown, 'is-num', false);
        setClass(D.raceCountdown, 'is-go', false);
        if (_lastRaceCdKey !== '' && D.raceCountdown) D.raceCountdown.classList.remove('pop-anim');
        _lastRaceCdKey = '';
      }
      const cpTot = Math.max(1, orHud.cpTotal | 0);
      const cpShow = Math.min(cpTot, (orHud.cpIdx | 0) + 1);
      const timeTxt = fmtRaceTime(orHud.elapsed || 0) || '0:00.0';
      const vsTxt = orHud.mode === 'solo' && orHud.bikeLabel ? (' · vs ' + orHud.bikeLabel) : '';
      setDisplay(D.raceWpt, 'block');
      setClass(D.raceWpt, 'is-warn', false);
      setText(
        D.raceWpt,
        '🏁 Vuelta ' + (orHud.lap || 1) + '/' + (orHud.totalLaps || 2) +
        ' · ' + (orHud.place || 1) + '°/' + (orHud.totalRacers || 2) +
        ' · PC ' + cpShow + '/' + cpTot +
        ' · ⏱ ' + timeTxt + vsTxt
      );
      setDisplay(D.raceResult, 'none');
      setClass(D.raceResult, 'is-win', false);
      setClass(D.raceResult, 'is-lose', false);
    } else {
      setDisplay(D.raceCountdown, 'none');
      setDisplay(D.raceWpt, 'none');
      setClass(D.raceWpt, 'is-warn', false);
      if (orHud.resultText) {
        setDisplay(D.raceResult, 'block');
        setClass(D.raceResult, 'is-win', orHud.won === true);
        setClass(D.raceResult, 'is-lose', orHud.won === false);
        setText(D.raceResult, orHud.resultText);
      } else {
        setDisplay(D.raceResult, 'none');
        setClass(D.raceResult, 'is-win', false);
        setClass(D.raceResult, 'is-lose', false);
      }
    }
  } else if (streetRaceActive) {
    setDisplay(D.racePrompt, 'none');
    const rivalCarTxt = srHud.carLabel || srHud.rivalName || 'Rival';
    if (srHud.phase === 'countdown') {
      const cdVal = Number.isFinite(srHud.countdown) && srHud.countdown > 0 ? Math.ceil(srHud.countdown) : 0;
      if (cdVal > 0) {
        const cdKey = 'sr-' + cdVal;
        setDisplay(D.raceCountdown, 'block');
        setClass(D.raceCountdown, 'is-braking', false);
        setClass(D.raceCountdown, 'is-go', false);
        setClass(D.raceCountdown, 'is-num', true);
        setText(D.raceCountdown, String(cdVal));
        if (_lastRaceCdKey !== cdKey && D.raceCountdown) {
          _lastRaceCdKey = cdKey;
          D.raceCountdown.classList.remove('pop-anim');
          void D.raceCountdown.offsetWidth;
          D.raceCountdown.classList.add('pop-anim');
        }
      } else {
        setDisplay(D.raceCountdown, 'none');
      }
      setDisplay(D.raceWpt, 'block');
      setClass(D.raceWpt, 'is-warn', false);
      setText(D.raceWpt, '🏁 1v1 vs ' + rivalCarTxt + ' · ¡Preparate!');
      setDisplay(D.raceResult, 'none');
      setClass(D.raceResult, 'is-win', false);
      setClass(D.raceResult, 'is-lose', false);
    } else if (srHud.phase === 'racing') {
      if ((srHud.elapsed || 0) < 1.05) {
        setDisplay(D.raceCountdown, 'block');
        setClass(D.raceCountdown, 'is-braking', false);
        setClass(D.raceCountdown, 'is-num', false);
        setClass(D.raceCountdown, 'is-go', true);
        setText(D.raceCountdown, '¡YA!');
        if (_lastRaceCdKey !== 'sr-go' && D.raceCountdown) {
          _lastRaceCdKey = 'sr-go';
          D.raceCountdown.classList.remove('pop-anim');
          void D.raceCountdown.offsetWidth;
          D.raceCountdown.classList.add('pop-anim');
        }
      } else {
        setDisplay(D.raceCountdown, 'none');
        setClass(D.raceCountdown, 'is-braking', false);
        setClass(D.raceCountdown, 'is-num', false);
        setClass(D.raceCountdown, 'is-go', false);
        if (_lastRaceCdKey !== '' && D.raceCountdown) D.raceCountdown.classList.remove('pop-anim');
        _lastRaceCdKey = '';
      }
      const totalRacers = srHud.totalRacers || 2;
      const placeTxt = (srHud.place === 2 ? '2°' : '1°') + ' / ' + totalRacers + '°';
      const cpTot = srHud.cpTotal | 0;
      const cpDone = Math.max(0, Math.min(cpTot, srHud.cpIdx | 0));
      const cpTxt = cpTot > 0 && cpDone < cpTot ? ('PC ' + (cpDone + 1) + '/' + cpTot) : 'META';
      const timeTxt = fmtRaceTime(srHud.elapsed || 0) || '0:00.0';
      setDisplay(D.raceWpt, 'block');
      setClass(D.raceWpt, 'is-warn', false);
      setText(D.raceWpt, '🏁 ' + placeTxt + ' · ' + cpTxt + ' · ⏱ ' + timeTxt + ' · vs ' + rivalCarTxt);
      setDisplay(D.raceResult, 'none');
      setClass(D.raceResult, 'is-win', false);
      setClass(D.raceResult, 'is-lose', false);
    } else {
      setDisplay(D.raceCountdown, 'none');
      setDisplay(D.raceWpt, 'none');
      setClass(D.raceWpt, 'is-warn', false);
      if (srHud.resultText) {
        setDisplay(D.raceResult, 'block');
        setClass(D.raceResult, 'is-win', srHud.place === 1 || srHud.won === true);
        setClass(D.raceResult, 'is-lose', srHud.place === 2 || srHud.won === false);
        setText(D.raceResult, srHud.resultText);
      } else {
        setDisplay(D.raceResult, 'none');
        setClass(D.raceResult, 'is-win', false);
        setClass(D.raceResult, 'is-lose', false);
      }
    }
  } else {
    if (raceHudAllowed && race.canChallenge && race.phase === 'idle' && inVeh) {
      setDisplay(D.racePrompt, 'flex');
      const cand = race.candidateName ? (' · vs ' + race.candidateName) : '';
      setText(D.racePromptTxt, 'Presiona Q para hacer una carrera' + cand);
    } else {
      setDisplay(D.racePrompt, 'none');
    }

    if (raceHudAllowed && race.phase === 'braking') {
      setDisplay(D.raceCountdown, 'block');
      setClass(D.raceCountdown, 'is-braking', true);
      setClass(D.raceCountdown, 'is-num', false);
      setClass(D.raceCountdown, 'is-go', false);
      if (_lastRaceCdKey !== 'braking' && D.raceCountdown) D.raceCountdown.classList.remove('pop-anim');
      setText(D.raceCountdown, 'Alineando autos...');
      _lastRaceCdKey = 'braking';
    } else if (raceHudAllowed && race.phase === 'countdown') {
      const cdVal = Number.isFinite(race.countdown) && race.countdown > 0 ? Math.ceil(race.countdown) : 0;
      if (cdVal > 0) {
        const cdKey = 'n-' + cdVal;
        setDisplay(D.raceCountdown, 'block');
        setClass(D.raceCountdown, 'is-braking', false);
        setClass(D.raceCountdown, 'is-go', false);
        setClass(D.raceCountdown, 'is-num', true);
        setText(D.raceCountdown, String(cdVal));
        if (_lastRaceCdKey !== cdKey && D.raceCountdown) {
          _lastRaceCdKey = cdKey;
          D.raceCountdown.classList.remove('pop-anim');
          void D.raceCountdown.offsetWidth;
          D.raceCountdown.classList.add('pop-anim');
        }
      } else {
        setDisplay(D.raceCountdown, 'none');
      }
    } else if (raceHudAllowed && race.phase === 'racing' && (race.goFlashT || 0) > 0) {
      setDisplay(D.raceCountdown, 'block');
      setClass(D.raceCountdown, 'is-braking', false);
      setClass(D.raceCountdown, 'is-num', false);
      setClass(D.raceCountdown, 'is-go', true);
      setText(D.raceCountdown, '¡YA!');
      if (_lastRaceCdKey !== 'go' && D.raceCountdown) {
        _lastRaceCdKey = 'go';
        D.raceCountdown.classList.remove('pop-anim');
        void D.raceCountdown.offsetWidth;
        D.raceCountdown.classList.add('pop-anim');
      }
    } else {
      setDisplay(D.raceCountdown, 'none');
      setClass(D.raceCountdown, 'is-braking', false);
      setClass(D.raceCountdown, 'is-num', false);
      setClass(D.raceCountdown, 'is-go', false);
      if (_lastRaceCdKey !== '' && D.raceCountdown) D.raceCountdown.classList.remove('pop-anim');
      _lastRaceCdKey = '';
    }

    if (raceHudAllowed && race.phase === 'racing' && race.finish) {
      const cpsHud = Array.isArray(race.checkpoints) ? race.checkpoints : [];
      const cpTotal = cpsHud.length;
      const myCp = Math.max(0, Math.min(cpTotal, race.nextCheckpointIdx | 0));
      const oppCp = Math.max(0, Math.min(cpTotal, race.oppCheckpointIdx | 0));
      const rawMyDist = (Number.isFinite(race.distLeft) && (race.distLeft > 0 || (race.raceStartMs || 0) > 0))
        ? race.distLeft
        : (race.totalDist || 0);
      const myM = Math.max(0, Math.round(rawMyDist));
      const hasOpp = !!race.opponentName && (race.totalDist || 0) > 0;
      const hasOppDist = hasOpp && Number.isFinite(race.oppDistLeft) && race.oppDistLeft >= 0;
      const missedWarn = (race.missedFinishHintT || 0) > 0 && cpTotal > 0 && myCp < cpTotal;

      setDisplay(D.raceWpt, 'block');
      setClass(D.raceWpt, 'is-warn', missedWarn);
      if (missedWarn) {
        setText(D.raceWpt, '⚠ ¡Pasá por todos los puntos! (' + myCp + '/' + cpTotal + ')');
      } else if (cpTotal > 0 && myCp < cpTotal) {
        const oppPart = hasOpp ? (' · Rival: ' + oppCp + '/' + cpTotal) : '';
        setText(D.raceWpt, 'PC ' + (myCp + 1) + '/' + cpTotal + ' · ' + myM + ' m' + oppPart);
      } else if (cpTotal > 0) {
        const oppPart = hasOppDist ? (' · Rival: ' + Math.round(race.oppDistLeft) + ' m') : '';
        setText(D.raceWpt, '¡A LA META! · ' + myM + ' m' + oppPart);
      } else {
        const oppPart = hasOppDist ? (' · Rival: ' + Math.round(race.oppDistLeft) + ' m') : '';
        setText(D.raceWpt, 'META: ' + myM + ' m' + oppPart);
      }
    } else {
      setDisplay(D.raceWpt, 'none');
      setClass(D.raceWpt, 'is-warn', false);
    }

    if (raceHudAllowed && race.phase === 'finished' && (race.resultT || 0) > 0 && race.resultText) {
      setDisplay(D.raceResult, 'block');
      setClass(D.raceResult, 'is-win', race.winnerId === 'local');
      setClass(D.raceResult, 'is-lose', !!(race.winnerId && race.winnerId !== 'local'));
      setText(D.raceResult, race.resultText);
    } else {
      setDisplay(D.raceResult, 'none');
      setClass(D.raceResult, 'is-win', false);
      setClass(D.raceResult, 'is-lose', false);
    }
  }

  /* Notificación Buber abajo a la derecha */
  const buber = getBuberState();
  if (buber.phase === 'offer' && buber.offer && G.inside < 0 && !SH.open && !G.paused) {
    const off = buber.offer;
    setDisplay(D.buberToast, 'flex');
    setText(D.btPay, '~' + fmtMoney(off.estPay));
    setText(D.btPass, off.name);
    setText(D.btRoute, off.fromName + ' → ' + off.toName + ' · ' + off.distM + ' m');
    const pct = cl((off.timeLeft / (off.maxTime || 15)) * 100, 0, 100);
    setWidth(D.btBarFill, pct.toFixed(1) + '%');
  } else {
    setDisplay(D.buberToast, 'none');
  }

  /* Zoom adaptativo suave del minimapa según velocidad al conducir */
  const curVehKmh = inVeh
    ? (Number.isFinite(P.veh.vx) && Number.isFinite(P.veh.vz)
      ? Math.hypot(P.veh.vx, P.veh.vz) * 3.6
      : Math.abs(P.veh.v || 0) * 3.6)
    : 0;
  const speedFracMm = inVeh ? cl((curVehKmh - 22) / 128, 0, 1) : 0;
  const targetMmZoom = 1 - speedFracMm * 0.36;
  _mmZoom += (targetMmZoom - _mmZoom) * Math.min(1, dt * 3.4);

  /* Minimapa limitado por tiempo (~20 Hz, ~12 Hz en Modo Rendimiento) para evitar redibujados excesivos a 120 FPS */
  const mmMinDt = GameState.O.perf ? 0.085 : 0.05;
  _mmAcc += dt;
  if (_mmAcc >= mmMinDt) {
    const poMm = G.inside >= 0 && G.out ? G.out : P;
    const aMm = P.veh ? P.veh.a : P.a;
    const headingMm = P.veh ? P.veh.a : (Number.isFinite(GameState.input.camYaw) ? GameState.input.camYaw : P.a);
    const rotMm = GameState.O.rotRadar ? (headingMm - Math.PI) : 0;
    if (
      P.want > 0 ||
      _mmAcc >= mmMinDt * 3 ||
      Math.abs(poMm.x - _lastMmX) > 1.2 ||
      Math.abs(poMm.z - _lastMmZ) > 1.2 ||
      Math.abs(aMm - _lastMmA) > 0.08 ||
      Math.abs(_mmZoom - _lastMmZoom) > 0.008 ||
      Math.abs(rotMm - _lastMmRot) > 0.04
    ) {
      _mmAcc = 0;
      drawMM();
    }
  }
}