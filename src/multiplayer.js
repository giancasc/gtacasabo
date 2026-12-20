/* ===== src/multiplayer.js — Motor Multijugador In-Game (Host + Cliente WebRTC, Jugadores 3D, Vehículos, PvP y Chat) ===== */
import { GameState, PERSON_SCALE, cl } from './state.js';
import { M, S, UNIT_BOX, WORLD_ROOT } from './graphics.js';
import { onSlab } from './world.js';
import {
  animateHumanoid, applyWeaponAim, attachToBone, disposeHumanoid,
  setHumanoidSkin, triggerWeaponRecoil
} from './humanoid.js';
import { getVehicleSeatWorldPose, updateVehicleWheels } from './physics.js';
import { person } from './entities/builders.js';
import {
  bentleyCar, bike, bus, car, cle53Car, corvetteCar, dragonMoto, electricCar,
  huracanCar, kamikazeMoto, lamboCar, moto, paganiCar, patrol, rollsCar,
  saveiroCar, truck
} from './entities/vehicleModels.js';
import { spawnDirectionalBlood, spawnSparks, spawnTracer } from './entities/fx.js';
import { dmg as damageLocalPlayer } from './entities/damage.js';
import {
  MultiplayerServerCore, PEER_OPTIONS, computeAuthProof, describePeerError,
  getPeerCtor, sanitizeDisplayText, serverNameToPeerId
} from './mp-protocol.js';

const PREFS_KEY = 'gtac_mp_prefs';
const SEND_INTERVAL_MS = 50; // 20 Hz

export const MP = {
  mode: 'off',          // 'off' | 'host' | 'client'
  status: 'idle',       // 'idle' | 'connecting' | 'connected' | 'error'
  serverName: '',
  password: '',
  myId: null,
  myNick: '',
  myColor: '#45a6e5',
  pvp: true,
  maxPlayers: 16,
  ping: 0,
  players: [],          // summaries [{ id, nick, skin, color, isHost, ping }]
  chatLog: [],          // [{ id, nick, color, text, ts, sys }]
  lastError: '',
  lastAttacker: null
};

const _remotes = new Map(); // id -> RemotePlayerVisual
const _listeners = new Set();
let _serverCore = null;
let _clientPeer = null;
let _clientConn = null;
let _bgTimer = null;
let _pingTimer = null;
let _sendAcc = 0;
let _lastHitNoticeT = 0;
let _deps = {
  say: () => {},
  snd: () => {},
  onDisconnect: null
};

/* ---------- Listeners reactivos para la UI ---------- */
export function onMPChange(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function emitChange(kind = 'update', payload = null) {
  for (const fn of _listeners) {
    try { fn(kind, payload, MP); } catch (e) { console.warn('[MP listener]', e); }
  }
}

export function initMultiplayer(deps = {}) {
  _deps = Object.assign(_deps, deps);
  window.addEventListener('beforeunload', () => {
    if (MP.mode !== 'off') {
      try { disconnectMultiplayer(true); } catch (_) {}
    }
  });
}

/* ---------- Preferencias persistidas ---------- */
export function loadMPPrefs() {
  const def = {
    nick: 'Jugador_' + ((Math.random() * 900 + 100) | 0),
    serverName: 'Casabo',
    hostName: 'Casabo',
    maxPlayers: 16,
    pvp: true
  };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY));
    if (raw && typeof raw === 'object') {
      if (raw.nick) def.nick = sanitizeDisplayText(raw.nick, 20) || def.nick;
      if (raw.serverName) def.serverName = sanitizeDisplayText(raw.serverName, 32) || def.serverName;
      if (raw.hostName) def.hostName = sanitizeDisplayText(raw.hostName, 32) || def.hostName;
      if (raw.maxPlayers) def.maxPlayers = Math.max(2, Math.min(32, Number(raw.maxPlayers) || 16));
      if (typeof raw.pvp === 'boolean') def.pvp = raw.pvp;
    }
  } catch (_) {}
  return def;
}

export function saveMPPrefs(patch) {
  const cur = loadMPPrefs();
  Object.assign(cur, patch || {});
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(cur)); } catch (_) {}
}

export function isMultiplayerActive() {
  return MP.mode !== 'off' && MP.status === 'connected';
}

/* ---------- Sprite flotante de nombre + vida sobre cada jugador remoto ---------- */
function createNameTag(nick, color, isHost) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.3, 0.65, 1);
  sprite.renderOrder = 25;
  sprite.userData._ctx = ctx;
  sprite.userData._tex = tex;
  sprite.userData._lastKey = '';
  updateNameTag(sprite, nick, color, isHost, 100);
  return sprite;
}

function updateNameTag(sprite, nick, color, isHost, hp) {
  if (!sprite || !sprite.userData._ctx) return;
  const hpClamped = Math.max(0, Math.min(100, Math.round(hp == null ? 100 : hp)));
  const key = nick + '|' + color + '|' + (isHost ? 1 : 0) + '|' + hpClamped;
  if (sprite.userData._lastKey === key) return;
  sprite.userData._lastKey = key;

  const ctx = sprite.userData._ctx;
  const W = 256, H = 72;
  ctx.clearRect(0, 0, W, H);

  const label = (isHost ? '👑 ' : '') + nick;
  ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const tw = Math.min(234, ctx.measureText(label).width + 26);
  const bx = (W - tw) / 2;
  ctx.fillStyle = 'rgba(8, 11, 16, 0.78)';
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(bx, 6, tw, 36, 8) : ctx.rect(bx, 6, tw, 36);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color || '#45a6e5';
  ctx.stroke();

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#000';
  ctx.strokeText(label, W / 2, 24, 226);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, W / 2, 24, 226);

  /* Barra de vida */
  const barW = 112, barH = 9, barX = (W - barW) / 2, barY = 48;
  ctx.fillStyle = 'rgba(0,0,0,0.82)';
  ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
  ctx.fillStyle = hpClamped > 50 ? '#67b357' : hpClamped > 25 ? '#f0c850' : '#e04848';
  ctx.fillRect(barX, barY, Math.round((barW * hpClamped) / 100), barH);

  sprite.userData._tex.needsUpdate = true;
}

/* ---------- Fábrica de vehículo visual remoto (fuera de world.vehs) ---------- */
function createRemoteVehicleMesh(vehKey) {
  let g = null;
  let effType = vehKey || 'car';
  let isBike = false;
  let isKamikaze = false;
  let isDragon = false;

  switch (vehKey) {
    case 'moto': g = moto(); effType = 'moto'; break;
    case 'kamikaze': g = kamikazeMoto(); effType = 'moto'; isKamikaze = true; break;
    case 'dragon': g = dragonMoto(); effType = 'moto'; isDragon = true; break;
    case 'bike': g = bike(); effType = 'bike'; isBike = true; break;
    case 'truck': g = truck(); effType = 'truck'; break;
    case 'bus': g = bus(); effType = 'bus'; break;
    case 'electric': g = electricCar(); effType = 'electric'; break;
    case 'lambo': g = lamboCar(); effType = 'lambo'; break;
    case 'bentley': g = bentleyCar(); effType = 'bentley'; break;
    case 'rolls': g = rollsCar(); effType = 'rolls'; break;
    case 'saveiro': g = saveiroCar(); effType = 'saveiro'; break;
    case 'cle53': g = cle53Car(); effType = 'cle53'; break;
    case 'pagani': g = paganiCar(); effType = 'pagani'; break;
    case 'corvette': g = corvetteCar(); effType = 'corvette'; break;
    case 'huracan': g = huracanCar(); effType = 'huracan'; break;
    case 'patrol': g = patrol(); effType = 'patrol'; break;
    default: g = car(); effType = 'car'; break;
  }

  if (!g.parent) WORLD_ROOT.add(g);
  g.rotation.order = 'YXZ';
  return {
    key: vehKey,
    m: g,
    type: effType,
    bike: isBike ? 1 : 0,
    isKamikaze,
    isDragon,
    x: 0, z: 0, y: 0, a: 0,
    v: 0, wl: 0, wp: 0, pitch: 0, roll: 0,
    steerAngle: 0,
    r: isBike ? 0.65 : effType === 'moto' ? 1.05 : effType === 'bus' ? 2.2 : 1.8
  };
}

function disposeRemoteVehicle(rp) {
  if (!rp || !rp.vehObj) return;
  const g = rp.vehObj.m;
  if (g && g.parent) g.parent.remove(g);
  rp.vehObj = null;
  rp.vehKey = null;
}

/* ---------- Crear / destruir entidad visual de jugador remoto ---------- */
function hexStrToInt(hex) {
  const s = String(hex || '#45a6e5').replace('#', '');
  const n = parseInt(s, 16);
  return Number.isFinite(n) ? n : 0x45a6e5;
}

function ensureRemoteVisual(summary) {
  if (!summary || !summary.id || summary.id === MP.myId) return null;
  let rp = _remotes.get(summary.id);
  if (rp) {
    rp.nick = summary.nick || rp.nick;
    rp.color = summary.color || rp.color;
    rp.isHost = !!summary.isHost;
    if (summary.skin && summary.skin !== rp.skin) {
      rp.skin = summary.skin;
      if (rp.m) setHumanoidSkin(rp.m, rp.skin);
    }
    return rp;
  }

  const shirtHex = hexStrToInt(summary.color);
  const m = person(shirtHex, 0x1f2937, 0xd29c74, S, {
    hair: 1,
    hairCol: 0x1d1815,
    skin: summary.skin || 'classic',
    useClassicGlb: true
  });

  /* Arma visual simple en mano derecha para jugadores remotos */
  const gunM = new THREE.Group();
  gunM.rotation.x = Math.PI / 2;
  attachToBone(m, gunM, 'handL', 0, -0.05, 0.01);
  const gunBox = new THREE.Mesh(UNIT_BOX, M(0x1e2229));
  gunBox.scale.set(0.055, 0.09, 0.34);
  gunBox.position.set(0, 0.06, 0.14);
  gunM.add(gunBox);
  gunM.visible = false;
  m.gun = gunM;

  /* Bate visual en mano derecha */
  const batM = new THREE.Mesh(UNIT_BOX, M(0xc88a4b));
  batM.scale.set(0.06, 0.78, 0.06);
  attachToBone(m, batM, 'handL', 0, -0.34, 0.04);
  batM.visible = false;

  const tag = createNameTag(summary.nick || 'Jugador', summary.color || '#45a6e5', !!summary.isHost);
  S.add(tag);

  const initSt = summary.state || null;
  const startX = initSt ? (+initSt.x || 0) : 0;
  const startZ = initSt ? (+initSt.z || 0) : 0;
  const startY = initSt ? (+initSt.y || onSlab(startX, startZ)) : onSlab(startX, startZ);

  m.position.set(startX, startY, startZ);
  m.scale.setScalar(PERSON_SCALE);

  rp = {
    id: summary.id,
    nick: summary.nick || 'Jugador',
    color: summary.color || '#45a6e5',
    skin: summary.skin || 'classic',
    isHost: !!summary.isHost,
    m,
    gunM,
    gunBox,
    batM,
    tag,
    vehObj: null,
    vehKey: null,
    x: startX, y: startY, z: startZ, a: initSt ? (+initSt.a || 0) : 0,
    tx: startX, ty: startY, tz: startZ, ta: initSt ? (+initSt.a || 0) : 0,
    vx: 0, vz: 0,
    hp: initSt && initSt.hp != null ? initSt.hp : 100,
    arm: initSt && initSt.arm != null ? initSt.arm : 0,
    hold: (initSt && initSt.hold) || 'fist',
    cur: (initSt && initSt.cur) || null,
    aiming: !!(initSt && initSt.aim),
    inside: initSt && initSt.ins != null ? initSt.ins : -1,
    ph: 0,
    punchT: 0,
    punchKind: 'fist',
    punchSide: 0,
    vehTarget: (initSt && initSt.veh) || null,
    lastRx: performance.now(),
    hasState: !!initSt
  };

  _remotes.set(summary.id, rp);
  return rp;
}

function removeRemoteVisual(id) {
  const rp = _remotes.get(id);
  if (!rp) return;
  disposeRemoteVehicle(rp);
  if (rp.tag) {
    if (rp.tag.parent) rp.tag.parent.remove(rp.tag);
    if (rp.tag.material) {
      if (rp.tag.material.map) rp.tag.material.map.dispose();
      rp.tag.material.dispose();
    }
  }
  if (rp.m) {
    if (rp.m.parent) rp.m.parent.remove(rp.m);
    try { disposeHumanoid(rp.m); } catch (_) {}
  }
  _remotes.delete(id);
}

function clearAllRemotes() {
  for (const id of Array.from(_remotes.keys())) {
    removeRemoteVisual(id);
  }
}

/* ---------- Capturar snapshot compacto del jugador local ---------- */
function buildLocalSnapshot() {
  const { G, P, input, O: Opt } = GameState;
  const pos = G.inside >= 0 ? { x: P.x, y: P.y, z: P.z } : { x: P.x, y: P.y, z: P.z };
  const v = P.veh;
  let veh = null;
  if (v) {
    const vehKey = v.isDragon ? 'dragon' : v.isKamikaze ? 'kamikaze' : (v.bike ? 'bike' : (v.type || 'car'));
    veh = {
      t: vehKey,
      x: Math.round(v.x * 100) / 100,
      z: Math.round(v.z * 100) / 100,
      y: Math.round(((v.y != null ? v.y : onSlab(v.x, v.z))) * 100) / 100,
      a: Math.round((v.a || 0) * 1000) / 1000,
      v: Math.round((v.v || 0) * 100) / 100,
      wl: Math.round((v.wl || 0) * 100) / 100,
      wp: Math.round((v.wp || 0) * 100) / 100,
      p: Math.round((v.pitch || 0) * 1000) / 1000,
      r: Math.round((v.roll || 0) * 1000) / 1000
    };
  }
  return {
    x: Math.round(pos.x * 100) / 100,
    y: Math.round(pos.y * 100) / 100,
    z: Math.round(pos.z * 100) / 100,
    a: Math.round((P.a || 0) * 1000) / 1000,
    vx: Math.round((P.vx || 0) * 100) / 100,
    vz: Math.round((P.vz || 0) * 100) / 100,
    hp: Math.round(P.hp || 0),
    arm: Math.round(P.arm || 0),
    hold: P.hold || 'fist',
    cur: P.cur || null,
    aim: input.aiming ? 1 : 0,
    ins: G.inside | 0,
    skin: Opt.skin === 'gigachad' ? 'gigachad' : 'classic',
    veh
  };
}

function sendLocalSnapshot() {
  if (!isMultiplayerActive()) return;
  const snap = buildLocalSnapshot();
  if (MP.mode === 'host' && _serverCore) {
    _serverCore.world.T = GameState.time.T;
    _serverCore.world.dayN = GameState.time.dayN;
    _serverCore.world.wx = GameState.W.ty;
    _serverCore.updateLocalHostState(snap);
  } else if (MP.mode === 'client' && _clientConn && _clientConn.open) {
    try { _clientConn.send({ t: 'state', s: snap }); } catch (_) {}
  }
}

/* ---------- Procesamiento de eventos entrantes (para Host y Cliente) ---------- */
function applyRemoteState(id, s) {
  if (!s || id === MP.myId) return;
  let rp = _remotes.get(id);
  if (!rp) {
    const info = MP.players.find(p => p.id === id);
    if (!info) return;
    rp = ensureRemoteVisual(info);
  }
  if (!rp) return;

  if (!rp.hasState) {
    rp.x = +s.x || 0;
    rp.y = +s.y || 0;
    rp.z = +s.z || 0;
    rp.a = +s.a || 0;
    rp.hasState = true;
  }
  rp.tx = +s.x || 0;
  rp.ty = +s.y || 0;
  rp.tz = +s.z || 0;
  rp.ta = +s.a || 0;
  rp.vx = +s.vx || 0;
  rp.vz = +s.vz || 0;
  rp.hp = s.hp != null ? s.hp : rp.hp;
  rp.arm = s.arm != null ? s.arm : rp.arm;
  rp.hold = s.hold || 'fist';
  rp.cur = s.cur || null;
  rp.aiming = !!s.aim;
  rp.inside = s.ins != null ? s.ins : -1;
  rp.vehTarget = s.veh || null;
  if (s.skin && s.skin !== rp.skin) {
    rp.skin = s.skin;
    if (rp.m) setHumanoidSkin(rp.m, rp.skin);
  }
  rp.lastRx = performance.now();
}

function handleIncomingEvent(pkt) {
  if (!pkt || typeof pkt !== 'object') return;
  const { P, G } = GameState;

  switch (pkt.t) {
    case 'join': {
      if (pkt.player && pkt.player.id !== MP.myId) {
        if (!MP.players.some(p => p.id === pkt.player.id)) {
          MP.players.push(pkt.player);
        }
        ensureRemoteVisual(pkt.player);
        emitChange('players', MP.players);
      }
      break;
    }
    case 'leave': {
      MP.players = MP.players.filter(p => p.id !== pkt.id);
      removeRemoteVisual(pkt.id);
      emitChange('players', MP.players);
      break;
    }
    case 'state': {
      applyRemoteState(pkt.id, pkt.s);
      break;
    }
    case 'chat': {
      MP.chatLog.push(pkt);
      if (MP.chatLog.length > 50) MP.chatLog.shift();
      emitChange('chat', pkt);
      break;
    }
    case 'shoot': {
      const rp = _remotes.get(pkt.id);
      if (!rp || rp.inside !== G.inside) break;
      const cur = pkt.cur || 'pist';
      if (rp.m) triggerWeaponRecoil(rp.m, cur, !!rp.aiming);
      const len = cur === 'esc' ? 18 : cur === 'ak' ? 42 : 28;
      const yaw = Number.isFinite(pkt.yaw) ? pkt.yaw : Math.atan2(pkt.dx || 0, pkt.dz || 1);
      const mx = pkt.ox + (pkt.dx || Math.sin(yaw)) * (len * 0.5);
      const my = pkt.oy + (pkt.dy || 0) * (len * 0.5);
      const mz = pkt.oz + (pkt.dz || Math.cos(yaw)) * (len * 0.5);
      try { spawnTracer(mx, my, mz, yaw, len, 0.08); } catch (_) {}
      spawnSparks(pkt.ox, pkt.oy, pkt.oz, cur === 'esc' ? 6 : 2, 0xffd166);
      const dist = Math.hypot(rp.x - P.x, rp.z - P.z);
      if (dist < 85) {
        if (GameState.hooks?.onShoot) GameState.hooks.onShoot(cur);
        else _deps.snd(cur === 'esc' ? 'boom' : cur === 'ak' ? 'ak' : cur === 'smg' ? 'smg' : 'shot');
      }
      break;
    }
    case 'melee': {
      const rp = _remotes.get(pkt.id);
      if (!rp) break;
      rp.punchT = 0.42;
      rp.punchKind = pkt.kind === 'bat' ? 'bat' : 'fist';
      rp.punchSide = pkt.side ? 1 : 0;
      break;
    }
    case 'horn': {
      const dist = Math.hypot((pkt.x || 0) - P.x, (pkt.z || 0) - P.z);
      if (dist < 65) GameState.hooks?.onHorn?.();
      break;
    }
    case 'hit': {
      if (!MP.pvp) break;
      if (pkt.targetId && pkt.targetId !== MP.myId) break;
      MP.lastAttacker = { id: pkt.fromId, nick: pkt.fromNick || 'Jugador', t: Date.now() };
      const dmgVal = Math.max(1, Math.min(120, Number(pkt.dmg) || 10));
      damageLocalPlayer(dmgVal);
      spawnDirectionalBlood(P.x, P.y + 1.15 * PERSON_SCALE, P.z, pkt.head ? 16 : 9, pkt.fx || 0, pkt.fy || 0.2, pkt.fz || 0);
      const now = performance.now();
      if (now - _lastHitNoticeT > 1600) {
        _lastHitNoticeT = now;
        _deps.say((pkt.head ? '💥 Headshot de ' : '💢 Te pegó ') + (pkt.fromNick || 'un jugador'));
      }
      break;
    }
    case 'world': {
      if (MP.mode === 'client') {
        if (Number.isFinite(pkt.T)) {
          const diff = Math.abs(GameState.time.T - pkt.T);
          if (diff > 0.15) {
            GameState.time.T = pkt.T;
            GameState.time.pT = pkt.T;
          }
        }
        if (Number.isFinite(pkt.dayN)) GameState.time.dayN = pkt.dayN | 0;
        if (pkt.wx && GameState.W && GameState.W.ty !== pkt.wx) {
          GameState.W.ty = pkt.wx;
          GameState.W.tt = 90;
        }
      }
      break;
    }
    case 'config': {
      if (typeof pkt.pvp === 'boolean') {
        MP.pvp = pkt.pvp;
        emitChange('config', { pvp: MP.pvp });
      }
      break;
    }
    case 'kicked': {
      const msg = pkt.msg || 'Fuiste expulsado del servidor.';
      disconnectMultiplayer(true);
      _deps.say('⛔ ' + msg);
      emitChange('disconnected', { reason: msg });
      if (_deps.onDisconnect) _deps.onDisconnect(msg);
      break;
    }
    case 'server_close': {
      const msg = pkt.msg || 'El servidor se cerró.';
      disconnectMultiplayer(true);
      _deps.say('🔌 ' + msg);
      emitChange('disconnected', { reason: msg });
      if (_deps.onDisconnect) _deps.onDisconnect(msg);
      break;
    }
  }
}

/* ---------- Iniciar como ANFITRIÓN (Host + Jugar en esta PC) ---------- */
export async function hostGameServer({ serverName, password = '', nick, maxPlayers = 16, pvp = true }) {
  disconnectMultiplayer(true);

  const cleanServer = sanitizeDisplayText(serverName, 32);
  const cleanNick = sanitizeDisplayText(nick, 20) || 'Anfitrión';
  if (!cleanServer || cleanServer.length < 2) {
    throw new Error('Poné un nombre de servidor (mínimo 2 caracteres).');
  }

  saveMPPrefs({ nick: cleanNick, hostName: cleanServer, maxPlayers, pvp });

  MP.mode = 'host';
  MP.status = 'connecting';
  MP.serverName = cleanServer;
  MP.password = String(password ?? '');
  MP.myNick = cleanNick;
  MP.pvp = !!pvp;
  MP.maxPlayers = Math.max(2, Math.min(32, Number(maxPlayers) || 16));
  MP.ping = 0;
  MP.chatLog = [];
  MP.lastError = '';
  emitChange('status');

  const core = new MultiplayerServerCore({
    serverName: cleanServer,
    password: String(password ?? ''),
    maxPlayers: MP.maxPlayers,
    pvp: MP.pvp,
    isDedicated: false,
    onPlayersChange: list => {
      MP.players = list;
      emitChange('players', list);
    },
    onChat: entry => {
      MP.chatLog.push(entry);
      if (MP.chatLog.length > 50) MP.chatLog.shift();
      emitChange('chat', entry);
    },
    onEvent: pkt => handleIncomingEvent(pkt)
  });

  core.world = {
    T: GameState.time.T,
    dayN: GameState.time.dayN,
    wx: GameState.W.ty || 'sol'
  };

  try {
    await core.start();
  } catch (err) {
    MP.mode = 'off';
    MP.status = 'error';
    MP.lastError = err.message || 'No se pudo abrir el servidor.';
    emitChange('status');
    throw err;
  }

  _serverCore = core;
  const hostPlayer = core.addLocalHostPlayer({
    nick: cleanNick,
    skin: GameState.O.skin || 'classic'
  });
  MP.myId = hostPlayer.id;
  MP.myColor = hostPlayer.color;
  MP.status = 'connected';
  MP.players = core.getPlayerSummaries();

  /* Timer de respaldo para que el servidor siga enviando estado aunque el juego esté pausado */
  _bgTimer = setInterval(() => {
    if (MP.mode === 'host' && MP.status === 'connected' && GameState.G.paused) {
      sendLocalSnapshot();
    }
  }, 200);

  core.sendServerChat('🖥️ Servidor "' + cleanServer + '" abierto por ' + cleanNick + '.');
  emitChange('connected');
  return { serverName: cleanServer, peerId: core.peerId };
}

/* ---------- Unirse como CLIENTE (desde localhost o GitHub Pages) ---------- */
export function joinGameServer({ serverName, password = '', nick }) {
  disconnectMultiplayer(true);

  const cleanServer = sanitizeDisplayText(serverName, 32);
  const cleanNick = sanitizeDisplayText(nick, 20) || 'Jugador';
  if (!cleanServer || cleanServer.length < 2) {
    return Promise.reject(new Error('Ingresá el nombre del servidor.'));
  }

  const PeerCtor = getPeerCtor();
  if (!PeerCtor) {
    return Promise.reject(new Error('No se cargó PeerJS. Recargá la página.'));
  }

  saveMPPrefs({ nick: cleanNick, serverName: cleanServer });

  MP.mode = 'client';
  MP.status = 'connecting';
  MP.serverName = cleanServer;
  MP.password = String(password ?? '');
  MP.myNick = cleanNick;
  MP.ping = 0;
  MP.chatLog = [];
  MP.lastError = '';
  emitChange('status');

  const targetPeerId = serverNameToPeerId(cleanServer);

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = msg => {
      if (settled) return;
      settled = true;
      clearTimeout(connTimeout);
      disconnectMultiplayer(true);
      MP.status = 'error';
      MP.lastError = msg;
      emitChange('status');
      reject(new Error(msg));
    };

    const connTimeout = setTimeout(() => {
      fail('No se pudo conectar con "' + cleanServer + '". Verificá el nombre del servidor y que esté abierto.');
    }, 15000);

    const peer = new PeerCtor(PEER_OPTIONS);
    _clientPeer = peer;

    peer.on('open', () => {
      if (settled) return;
      const conn = peer.connect(targetPeerId, { reliable: true, serialization: 'json' });
      _clientConn = conn;

      conn.on('data', data => {
        if (!data || typeof data !== 'object') return;

        if (!settled) {
          if (data.t === 'challenge') {
            const proof = computeAuthProof(data.nonce, password, cleanServer);
            try {
              conn.send({
                t: 'auth',
                proof,
                nick: cleanNick,
                skin: GameState.O.skin || 'classic'
              });
            } catch (_) {
              fail('Error enviando autenticación al servidor.');
            }
            return;
          }
          if (data.t === 'auth_fail') {
            fail(data.msg || 'Acceso denegado por el servidor.');
            return;
          }
          if (data.t === 'welcome') {
            settled = true;
            clearTimeout(connTimeout);
            MP.status = 'connected';
            MP.myId = data.id;
            MP.serverName = data.serverName || cleanServer;
            MP.maxPlayers = data.maxPlayers || 16;
            MP.pvp = data.pvp !== false;
            MP.players = Array.isArray(data.players) ? data.players : [];
            const me = MP.players.find(p => p.id === MP.myId);
            if (me) {
              MP.myNick = me.nick;
              MP.myColor = me.color;
            }
            if (Array.isArray(data.chat)) {
              MP.chatLog = data.chat.slice(-40);
            }
            if (data.world) {
              if (Number.isFinite(data.world.T)) {
                GameState.time.T = data.world.T;
                GameState.time.pT = data.world.T;
              }
              if (Number.isFinite(data.world.dayN)) GameState.time.dayN = data.world.dayN | 0;
              if (data.world.wx && GameState.W) GameState.W.ty = data.world.wx;
            }
            for (const p of MP.players) {
              if (p.id !== MP.myId) ensureRemoteVisual(p);
            }
            startClientTimers();
            emitChange('connected');
            resolve({ serverName: MP.serverName, id: MP.myId });
            return;
          }
        }

        if (data.t === 'pong') {
          if (typeof data.ts === 'number') {
            MP.ping = Math.max(1, Math.min(999, Math.round(performance.now() - data.ts)));
          }
          if (data.pings && typeof data.pings === 'object') {
            for (const p of MP.players) {
              if (data.pings[p.id] != null) p.ping = data.pings[p.id];
            }
            emitChange('players', MP.players);
          }
          return;
        }

        handleIncomingEvent(data);
      });

      conn.on('close', () => {
        if (!settled) {
          fail('El servidor cerró la conexión antes de entrar.');
          return;
        }
        if (MP.mode === 'client') {
          disconnectMultiplayer(true);
          const msg = 'Se perdió la conexión con el servidor.';
          _deps.say('🔌 ' + msg);
          emitChange('disconnected', { reason: msg });
          if (_deps.onDisconnect) _deps.onDisconnect(msg);
        }
      });

      conn.on('error', err => {
        if (!settled) fail(describePeerError(err, 'client', cleanServer));
      });
    });

    peer.on('error', err => {
      if (!settled) fail(describePeerError(err, 'client', cleanServer));
    });
  });
}

function startClientTimers() {
  if (_pingTimer) clearInterval(_pingTimer);
  _pingTimer = setInterval(() => {
    if (MP.mode === 'client' && MP.status === 'connected' && _clientConn && _clientConn.open) {
      try {
        _clientConn.send({ t: 'ping', ts: performance.now(), rtt: MP.ping });
      } catch (_) {}
    }
  }, 2500);

  if (_bgTimer) clearInterval(_bgTimer);
  _bgTimer = setInterval(() => {
    if (MP.mode === 'client' && MP.status === 'connected' && GameState.G.paused) {
      sendLocalSnapshot();
    }
  }, 250);
}

/* ---------- Desconectar / Cerrar servidor ---------- */
export function disconnectMultiplayer(silent = false) {
  if (_bgTimer) { clearInterval(_bgTimer); _bgTimer = null; }
  if (_pingTimer) { clearInterval(_pingTimer); _pingTimer = null; }

  if (_serverCore) {
    try { _serverCore.stop(); } catch (_) {}
    _serverCore = null;
  }
  if (_clientConn) {
    try {
      if (_clientConn.open) _clientConn.send({ t: 'leave' });
      _clientConn.close();
    } catch (_) {}
    _clientConn = null;
  }
  if (_clientPeer) {
    try { _clientPeer.destroy(); } catch (_) {}
    _clientPeer = null;
  }

  clearAllRemotes();
  const wasActive = MP.mode !== 'off';
  MP.mode = 'off';
  MP.status = 'idle';
  MP.serverName = '';
  MP.password = '';
  MP.myId = null;
  MP.players = [];
  MP.ping = 0;
  MP.lastAttacker = null;
  if (wasActive && !silent) {
    _deps.say('🔌 Desconectado del modo multijugador');
    emitChange('disconnected', { reason: 'Saliste del servidor.' });
  } else {
    emitChange('status');
  }
}

/* ---------- Acciones del jugador local hacia la red ---------- */
export function sendChat(text) {
  if (!isMultiplayerActive()) return false;
  const clean = sanitizeDisplayText(text, 160);
  if (!clean) return false;
  if (MP.mode === 'host' && _serverCore) {
    _serverCore.emitLocalHostEvent({ t: 'chat', text: clean });
    return true;
  }
  if (MP.mode === 'client' && _clientConn && _clientConn.open) {
    try { _clientConn.send({ t: 'chat', text: clean }); return true; } catch (_) {}
  }
  return false;
}

export function notifyLocalShoot(info) {
  if (!isMultiplayerActive() || !info) return;
  const pkt = {
    t: 'shoot',
    cur: info.cur || 'pist',
    ox: Math.round((info.ox || 0) * 100) / 100,
    oy: Math.round((info.oy || 0) * 100) / 100,
    oz: Math.round((info.oz || 0) * 100) / 100,
    dx: Math.round((info.dx || 0) * 1000) / 1000,
    dy: Math.round((info.dy || 0) * 1000) / 1000,
    dz: Math.round((info.dz || 1) * 1000) / 1000,
    yaw: Math.round((info.yaw || 0) * 1000) / 1000
  };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function notifyLocalMelee(kind, side) {
  if (!isMultiplayerActive()) return;
  const pkt = { t: 'melee', kind: kind === 'bat' ? 'bat' : 'fist', side: side ? 1 : 0 };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function notifyLocalHorn() {
  if (!isMultiplayerActive()) return;
  const P = GameState.P;
  const pkt = { t: 'horn', x: Math.round(P.x), z: Math.round(P.z) };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function reportHitRemotePlayer(targetId, info) {
  if (!isMultiplayerActive() || !MP.pvp || !targetId) return false;
  const pkt = {
    t: 'hit',
    targetId,
    dmg: Math.max(1, Math.min(120, Math.round(Number(info.dmg) || 12))),
    weapon: info.weapon || 'fist',
    head: !!info.head,
    fx: Math.round((info.fx || 0) * 100) / 100,
    fy: Math.round((info.fy || 0) * 100) / 100,
    fz: Math.round((info.fz || 0) * 100) / 100
  };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
  return true;
}

export function notifyLocalFaint() {
  if (!isMultiplayerActive()) return;
  const killerId = (MP.lastAttacker && (Date.now() - MP.lastAttacker.t) < 9000) ? MP.lastAttacker.id : null;
  MP.lastAttacker = null;
  const pkt = { t: 'killed', killerId };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function kickRemotePlayer(playerId) {
  if (MP.mode !== 'host' || !_serverCore) return false;
  return _serverCore.kickPlayer(playerId);
}

export function setServerPvp(enabled) {
  if (MP.mode !== 'host' || !_serverCore) return;
  _serverCore.setPvp(!!enabled);
  MP.pvp = !!enabled;
  emitChange('config', { pvp: MP.pvp });
}

export function buildInviteUrl(serverName) {
  const clean = sanitizeDisplayText(serverName || MP.serverName, 32);
  const base = (location.hostname && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1')
    ? (location.origin + location.pathname)
    : 'https://giancasc.github.io/gtacasabo/';
  return base + '?server=' + encodeURIComponent(clean);
}

/* ---------- Consultas para Balística, Melee y Mapa ---------- */
export function getRemotePlayersForCombat() {
  if (!isMultiplayerActive() || !MP.pvp) return [];
  const curInside = GameState.G.inside | 0;
  const out = [];
  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.m || !rp.m.visible) continue;
    if (rp.inside !== curInside || rp.hp <= 0) continue;
    out.push(rp);
  }
  return out;
}

export function getRemotePlayersForMap() {
  if (!isMultiplayerActive()) return [];
  const out = [];
  for (const rp of _remotes.values()) {
    if (!rp.hasState) continue;
    out.push({
      id: rp.id,
      nick: rp.nick,
      color: rp.color,
      x: rp.vehObj ? rp.vehObj.x : rp.x,
      z: rp.vehObj ? rp.vehObj.z : rp.z,
      a: rp.vehObj ? rp.vehObj.a : rp.a,
      inVeh: !!rp.vehObj,
      isHost: rp.isHost,
      inside: rp.inside
    });
  }
  return out;
}

/* ---------- Loop por frame (interpolación suave, vehículos, armas, animaciones, envío 20Hz) ---------- */
function lerpAngle(a, b, t) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

const _seatTmp = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _animWalk = { ph: 0, speed: 4.5, lockArmR: false };
const _animIdle = { noArm: false, lockArmR: false };
const _animPunch = { u: 0, side: 0, isMoving: false, pitch: 0 };

export function updateMultiplayer(dt) {
  if (!isMultiplayerActive()) return;

  /* 1. Enviar estado local a ~20Hz */
  _sendAcc += dt * 1000;
  if (_sendAcc >= SEND_INTERVAL_MS) {
    _sendAcc = 0;
    sendLocalSnapshot();
  }

  /* 2. Actualizar visuales interpolados de cada jugador remoto */
  const curInside = GameState.G.inside | 0;
  const kPos = 1 - Math.exp(-14 * Math.min(dt, 0.05));
  const kAng = 1 - Math.exp(-16 * Math.min(dt, 0.05));

  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.m) continue;

    const sameSpace = rp.inside === curInside;
    const vt = rp.vehTarget;

    if (!sameSpace) {
      rp.m.visible = false;
      if (rp.tag) rp.tag.visible = false;
      if (rp.vehObj && rp.vehObj.m) rp.vehObj.m.visible = false;
      continue;
    }

    if (vt && vt.t && curInside < 0) {
      /* Jugador remoto conduciendo un vehículo */
      if (!rp.vehObj || rp.vehKey !== vt.t) {
        disposeRemoteVehicle(rp);
        rp.vehObj = createRemoteVehicleMesh(vt.t);
        rp.vehKey = vt.t;
        rp.vehObj.x = vt.x;
        rp.vehObj.z = vt.z;
        rp.vehObj.y = vt.y;
        rp.vehObj.a = vt.a;
      }
      const v = rp.vehObj;
      v.m.visible = true;
      const distSq = (vt.x - v.x) ** 2 + (vt.z - v.z) ** 2;
      if (distSq > 900) {
        v.x = vt.x; v.z = vt.z; v.y = vt.y; v.a = vt.a;
      } else {
        v.x += (vt.x - v.x) * kPos;
        v.z += (vt.z - v.z) * kPos;
        v.y += (vt.y - v.y) * kPos;
        v.a = lerpAngle(v.a, vt.a, kAng);
      }
      v.v = vt.v || 0;
      v.wl = vt.wl || 0;
      v.wp += ((vt.wp || 0) - v.wp) * kPos;
      v.pitch += ((vt.p || 0) - v.pitch) * kPos;
      v.roll += ((vt.r || 0) - v.roll) * kPos;

      const groundY = onSlab(v.x, v.z);
      const drawY = Math.max(groundY, v.y);
      v.m.position.set(v.x, drawY, v.z);
      v.m.rotation.set(v.wp > 0.01 ? -v.wp : v.pitch, v.a, v.roll);
      try { updateVehicleWheels(v, dt); } catch (_) {}

      /* Sentar al jugador remoto dentro del vehículo */
      getVehicleSeatWorldPose(v, null, null, _seatTmp);
      rp.x = _seatTmp.x;
      rp.y = _seatTmp.y;
      rp.z = _seatTmp.z;
      rp.a = _seatTmp.yaw;
      rp.m.visible = true;
      rp.m.position.set(rp.x, rp.y, rp.z);
      rp.m.rotation.set(_seatTmp.pitch, _seatTmp.yaw, _seatTmp.roll);
      rp.m.scale.setScalar((_seatTmp.spec ? _seatTmp.spec.baseScale : 1) * PERSON_SCALE);
      if (rp.gunM) rp.gunM.visible = false;
      if (rp.batM) rp.batM.visible = false;

      const isMoto = v.type === 'moto' || !!v.bike;
      animateHumanoid(rp.m, isMoto ? 'sit_moto' : 'sit_car', { steer: 0, wheelie: v.wp || 0 }, dt);

      if (rp.tag) {
        rp.tag.visible = true;
        rp.tag.position.set(v.x, drawY + (v.type === 'bus' ? 3.7 : isMoto ? 2.3 : 2.55), v.z);
        updateNameTag(rp.tag, rp.nick, rp.color, rp.isHost, rp.hp);
      }
    } else {
      /* Jugador remoto a pie */
      if (rp.vehObj) disposeRemoteVehicle(rp);

      const prevX = rp.x, prevZ = rp.z;
      const distSq = (rp.tx - rp.x) ** 2 + (rp.tz - rp.z) ** 2;
      if (distSq > 784) {
        rp.x = rp.tx; rp.y = rp.ty; rp.z = rp.tz; rp.a = rp.ta;
      } else {
        rp.x += (rp.tx - rp.x) * kPos;
        rp.y += (rp.ty - rp.y) * kPos;
        rp.z += (rp.tz - rp.z) * kPos;
        rp.a = lerpAngle(rp.a, rp.ta, kAng);
      }

      const groundY = curInside >= 0 ? rp.y : Math.max(onSlab(rp.x, rp.z), rp.y);
      rp.m.visible = true;
      rp.m.scale.setScalar(PERSON_SCALE);
      rp.m.position.set(rp.x, groundY, rp.z);
      rp.m.rotation.set(0, rp.a, 0);

      /* Mostrar arma o bate equipado */
      const hasGun = !!rp.cur;
      const hasBat = !hasGun && (rp.hold === 'bate' || rp.hold === 'bat');
      if (rp.gunM) {
        rp.gunM.visible = hasGun;
        if (hasGun && rp.gunBox) {
          const longGun = rp.cur === 'ak' || rp.cur === 'esc';
          rp.gunBox.scale.set(0.055, 0.09, longGun ? 0.68 : rp.cur === 'smg' ? 0.42 : 0.28);
          rp.gunBox.position.set(0, 0.06, longGun ? 0.26 : 0.12);
        }
      }
      if (rp.batM) rp.batM.visible = hasBat;

      const moveSpd = dt > 0.001 ? Math.hypot(rp.x - prevX, rp.z - prevZ) / dt : 0;
      const isMoving = moveSpd > 0.45;
      const isRunning = moveSpd > 5.2;

      if (rp.punchT > 0) {
        rp.punchT = Math.max(0, rp.punchT - dt);
        _animPunch.u = 1 - rp.punchT / 0.42;
        _animPunch.side = rp.punchSide;
        _animPunch.isMoving = isMoving;
        _animPunch.pitch = 0;
        animateHumanoid(rp.m, rp.punchKind === 'bat' ? 'bat' : 'punch', _animPunch, dt);
      } else if (isMoving) {
        rp.ph += dt * (isRunning ? 10.5 : 6.4);
        _animWalk.ph = rp.ph;
        _animWalk.speed = cl(moveSpd, 1.5, 9.5);
        _animWalk.lockArmR = hasGun;
        animateHumanoid(rp.m, isRunning ? 'run' : 'walk', _animWalk, dt);
      } else {
        _animIdle.noArm = false;
        _animIdle.lockArmR = hasGun;
        animateHumanoid(rp.m, 'idle', _animIdle, dt);
      }

      if (hasGun) {
        try { applyWeaponAim(rp.m, rp.cur, 0, !!rp.aiming, dt); } catch (_) {}
      }

      if (rp.tag) {
        rp.tag.visible = true;
        rp.tag.position.set(rp.x, groundY + 2.45 * PERSON_SCALE + 0.35, rp.z);
        updateNameTag(rp.tag, rp.nick, rp.color, rp.isHost, rp.hp);
      }
    }
  }
}
