/* ===== src/mp-protocol.js — Protocolo Multijugador WebRTC (PeerJS), SHA-256 y Núcleo del Servidor ===== */

export const MP_PROTOCOL_VERSION = 1;
export const MP_PEER_PREFIX = 'gtacasabo-v1-';
export const MAX_RACE_ROUTE_POINTS = 180;
export const MAX_RACE_CHECKPOINTS = 12;
export const MAX_OFFROAD_PLAYERS = 8;
export const VALID_PLAYER_SKINS = ['classic', 'hoodie_cargo', 'capucha_lentes'];

export function sanitizePlayerSkin(skin) {
  return VALID_PLAYER_SKINS.includes(skin) ? skin : 'classic';
}

function formatOffroadTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  if (mins > 0) {
    return mins + ':' + rem.toFixed(2).padStart(5, '0');
  }
  return rem.toFixed(2) + 's';
}

export function sanitizeRaceCheckpoints(list, maxCount = MAX_RACE_CHECKPOINTS) {
  if (!Array.isArray(list)) return [];
  const cap = Math.max(0, Math.min(MAX_RACE_CHECKPOINTS, Number(maxCount) || MAX_RACE_CHECKPOINTS));
  const out = [];
  for (let i = 0; i < list.length && out.length < cap; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') continue;
    const pt = sanitizeRacePoint(raw, 1);
    if (!pt) continue;
    const rawR = Number(raw.r);
    const r = Number.isFinite(rawR)
      ? Math.max(8, Math.min(35, Math.round(rawR * 10) / 10))
      : 18;
    let dup = false;
    for (let j = 0; j < out.length; j++) {
      if (Math.hypot(out[j].x - pt.x, out[j].z - pt.z) < 1.0) {
        dup = true;
        break;
      }
    }
    if (dup) continue;
    out.push({ x: pt.x, z: pt.z, r });
  }
  return out;
}

export function sanitizeRacePoint(p, decimals = 1) {
  if (!p || typeof p !== 'object') return null;
  const x = Number(p.x);
  const z = Number(p.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (Math.abs(x) > 50000 || Math.abs(z) > 50000) return null;
  const f = Math.pow(10, decimals);
  return { x: Math.round(x * f) / f, z: Math.round(z * f) / f };
}

export function sanitizeRaceStopTarget(st) {
  if (!st || typeof st !== 'object') return null;
  const x = Number(st.x);
  const z = Number(st.z);
  const yaw = Number(st.yaw);
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw)) return null;
  if (Math.abs(x) > 50000 || Math.abs(z) > 50000) return null;
  return {
    x: Math.round(x * 100) / 100,
    z: Math.round(z * 100) / 100,
    yaw: Math.round(yaw * 1000) / 1000
  };
}

export function sanitizeRaceRoute(route, maxPoints = MAX_RACE_ROUTE_POINTS) {
  if (!Array.isArray(route)) return null;
  const clean = [];
  for (let i = 0; i < route.length; i++) {
    const pt = sanitizeRacePoint(route[i], 1);
    if (!pt) continue;
    const prev = clean[clean.length - 1];
    if (prev && prev.x === pt.x && prev.z === pt.z) continue;
    clean.push(pt);
  }
  if (clean.length < 2) return null;
  if (clean.length <= maxPoints) return clean;
  const out = [];
  const lastIdx = clean.length - 1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? lastIdx : Math.round((i * lastIdx) / (maxPoints - 1));
    out.push(clean[idx]);
  }
  return out;
}

export const PLAYER_COLORS = [
  '#45a6e5', '#67b357', '#f0c850', '#ff6b6b', '#c084fc',
  '#22d3ee', '#fb923c', '#f472b6', '#a3e635', '#38bdf8',
  '#facc15', '#34d399', '#e879f9', '#fb7185', '#60a5fa', '#fde047'
];

export const PEER_OPTIONS = {
  host: '0.peerjs.com',
  port: 443,
  path: '/',
  secure: true,
  pingInterval: 5000,
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  }
};

/* ---------- SHA-256 en JavaScript puro (funciona en HTTP, HTTPS y cualquier navegador) ---------- */
const _K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

export function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input ?? ''));
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + _K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(v => v.toString(16).padStart(8, '0'))
    .join('');
}

export function randomNonce() {
  const arr = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < 16; i++) arr[i] = (Math.random() * 256) | 0;
  }
  return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
}

export function normalizeServerName(name) {
  return String(name ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function sanitizeDisplayText(str, maxLen = 28) {
  return String(str ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function serverNameToPeerId(name) {
  const norm = normalizeServerName(name);
  const slug = norm.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 18) || 'sala';
  const hash = sha256Hex('gtacasabo-room-v1:' + norm).slice(0, 14);
  return MP_PEER_PREFIX + slug + '-' + hash;
}

export function computeAuthProof(nonce, password, serverName) {
  const norm = normalizeServerName(serverName);
  return sha256Hex('auth-v1:' + String(nonce) + ':' + String(password ?? '') + ':' + norm);
}

export function getPeerCtor() {
  const ctor = (typeof window !== 'undefined' && window.Peer) || (typeof globalThis !== 'undefined' && globalThis.Peer);
  return typeof ctor === 'function' ? ctor : null;
}

export function describePeerError(err, context = 'client', serverName = '') {
  const type = err && err.type ? err.type : '';
  if (type === 'unavailable-id') {
    return 'Ya existe un servidor abierto con el nombre "' + serverName + '". Elegí otro nombre o cerrá la otra pestaña.';
  }
  if (type === 'peer-unavailable') {
    return 'No se encontró ningún servidor abierto con el nombre "' + serverName + '". Verificá que el anfitrión lo haya iniciado.';
  }
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
    return 'No se pudo conectar al servicio de señalización (revisá tu conexión a internet).';
  }
  if (type === 'webrtc') {
    return 'Error de conexión WebRTC con el servidor. Intentá de nuevo.';
  }
  if (type === 'browser-incompatible') {
    return 'Tu navegador no soporta WebRTC para multijugador.';
  }
  return (err && err.message) ? err.message : (context === 'host' ? 'No se pudo iniciar el servidor.' : 'Error al conectar con el servidor.');
}

/* ---------- Núcleo autoritativo del Servidor (compartido entre Host In-Game y Servidor Dedicado) ---------- */
export class MultiplayerServerCore {
  constructor(opts = {}) {
    this.serverName = sanitizeDisplayText(opts.serverName || 'Casabo Server', 32) || 'Casabo Server';
    this.password = String(opts.password ?? '');
    this.maxPlayers = Math.max(2, Math.min(32, Number(opts.maxPlayers) || 16));
    this.pvp = opts.pvp !== false;
    this.isDedicated = !!opts.isDedicated;
    this.peerId = serverNameToPeerId(this.serverName);

    this.peer = null;
    this.running = false;
    this._stopped = false;
    this._nextNum = 1;
    this._colorIdx = 0;

    /* Map<playerId, { id, nick, skin, color, isHost, ping, joinedAt, conn, state }> */
    this.players = new Map();
    /* Map<DataConnection, { nonce, timer, authed, playerId }> */
    this.pending = new Map();
    this.chatHistory = [];
    this._activeRaces = new Map();
    this._offroadLobby = null;
    this._offroadNextLobbyId = 1;
    this._offroadCountdownTimer = null;
    this._offroadGraceTimer = null;
    this._offroadCleanupTimer = null;
    this._offroadLastStandingsBroadcast = 0;
    this.world = { T: 9, dayN: 0, wx: 'sol', uGarageOpen: false };
    this.simOwnerId = this.isDedicated ? null : 'host';
    this.worldSnapshot = null;

    this._onLog = opts.onLog || (() => {});
    this._onPlayersChange = opts.onPlayersChange || (() => {});
    this._onChat = opts.onChat || (() => {});
    this._onStatusChange = opts.onStatusChange || (() => {});
    this._onEvent = opts.onEvent || (() => {});
    this._heartbeatTimer = null;
    this._worldSyncTimer = null;
  }

  _pickColor() {
    const c = PLAYER_COLORS[this._colorIdx % PLAYER_COLORS.length];
    this._colorIdx++;
    return c;
  }

  _uniqueNick(raw) {
    let base = sanitizeDisplayText(raw, 20) || 'Jugador';
    const existing = new Set();
    for (const p of this.players.values()) existing.add(p.nick.toLowerCase());
    if (!existing.has(base.toLowerCase())) return base;
    for (let i = 2; i < 99; i++) {
      const cand = base.slice(0, 16) + ' (' + i + ')';
      if (!existing.has(cand.toLowerCase())) return cand;
    }
    return base + '_' + ((Math.random() * 90 + 10) | 0);
  }

  _log(text, level = 'info') {
    this._onLog({ ts: Date.now(), text, level });
  }

  _pushChat(entry) {
    this.chatHistory.push(entry);
    if (this.chatHistory.length > 40) this.chatHistory.shift();
    this._onChat(entry);
  }

  _safeSend(conn, payload) {
    if (!conn || !conn.open) return;
    try {
      conn.send(payload);
    } catch (_) {}
  }

  broadcast(payload, exceptPlayerId = null) {
    for (const p of this.players.values()) {
      if (p.id === exceptPlayerId) continue;
      if (p.conn && p.conn.open) {
        this._safeSend(p.conn, payload);
      }
    }
  }

  getPlayerSummaries() {
    const out = [];
    for (const p of this.players.values()) {
      out.push({
        id: p.id,
        nick: p.nick,
        skin: p.skin,
        color: p.color,
        isHost: !!p.isHost,
        ping: p.ping | 0,
        state: p.state || null
      });
    }
    return out;
  }

  start() {
    return new Promise((resolve, reject) => {
      const PeerCtor = getPeerCtor();
      if (!PeerCtor) {
        reject(new Error('No se cargó la librería PeerJS. Recargá la página.'));
        return;
      }
      this._stopped = false;
      this._onStatusChange('starting', 'Abriendo servidor "' + this.serverName + '"...');
      this._log('Registrando servidor "' + this.serverName + '" (' + this.peerId + ')...');

      let settled = false;
      const peer = new PeerCtor(this.peerId, PEER_OPTIONS);
      this.peer = peer;

      const startTimeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.stop();
          reject(new Error('Tiempo de espera agotado al conectar con el servidor de señalización.'));
        }
      }, 15000);

      peer.on('open', id => {
        if (this._stopped) return;
        clearTimeout(startTimeout);
        this.running = true;
        this._onStatusChange('open', 'Servidor activo');
        this._log('Servidor "' + this.serverName + '" ONLINE (ID: ' + id + ')', 'ok');
        this._startTimers();
        if (!settled) {
          settled = true;
          resolve({ peerId: id, serverName: this.serverName });
        }
      });

      peer.on('connection', conn => {
        if (this._stopped || !this.running) {
          try { conn.close(); } catch (_) {}
          return;
        }
        this._handleIncomingConnection(conn);
      });

      peer.on('disconnected', () => {
        if (this._stopped) return;
        this._log('Señalización desconectada temporalmente, reconectando...', 'warn');
        this._onStatusChange('reconnecting', 'Reconectando señalización...');
        setTimeout(() => {
          if (!this._stopped && this.peer && !this.peer.destroyed && this.peer.disconnected) {
            try { this.peer.reconnect(); } catch (_) {}
          }
        }, 1800);
      });

      peer.on('error', err => {
        const msg = describePeerError(err, 'host', this.serverName);
        this._log('Error PeerJS: ' + msg, 'err');
        if (!settled) {
          settled = true;
          clearTimeout(startTimeout);
          this.stop();
          reject(new Error(msg));
        } else if (err && err.type === 'unavailable-id') {
          this._onStatusChange('error', msg);
        }
      });

      peer.on('close', () => {
        if (!this._stopped) {
          this.running = false;
          this._onStatusChange('closed', 'Servidor cerrado');
        }
      });
    });
  }

  _startTimers() {
    this._stopTimers();
    this._worldSyncTimer = setInterval(() => {
      if (!this.running) return;
      if (this.isDedicated) {
        /* Avanzar reloj del mundo en servidor dedicado (igual que clockSystem: +dt/60) */
        const prevT = this.world.T;
        this.world.T = (this.world.T + 2.5 / 60) % 24;
        if (this.world.T < prevT - 5) this.world.dayN++;
      }
      this.broadcast({ t: 'world', T: this.world.T, dayN: this.world.dayN, wx: this.world.wx });
    }, 2500);

    this._heartbeatTimer = setInterval(() => {
      if (!this.running) return;
      const now = Date.now();
      for (const p of Array.from(this.players.values())) {
        if (p.isHost) continue;
        if (!p.conn || !p.conn.open || (p.lastSeen && now - p.lastSeen > 22000)) {
          this._removePlayer(p.id, 'se desconectó (timeout)');
        }
      }
    }, 4000);
  }

  _stopTimers() {
    if (this._worldSyncTimer) { clearInterval(this._worldSyncTimer); this._worldSyncTimer = null; }
    if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
  }

  addLocalHostPlayer({ nick, skin = 'classic' }) {
    const id = 'host';
    const player = {
      id,
      nick: this._uniqueNick(nick || 'Anfitrión'),
      skin: sanitizePlayerSkin(skin),
      color: this._pickColor(),
      isHost: true,
      ping: 0,
      joinedAt: Date.now(),
      lastSeen: Date.now(),
      conn: null,
      state: null
    };
    this.players.set(id, player);
    this._onPlayersChange(this.getPlayerSummaries());
    return player;
  }

  updateLocalHostState(state) {
    const hostP = this.players.get('host');
    if (!hostP) return;
    hostP.state = state;
    hostP.lastSeen = Date.now();
    if (state.skin) hostP.skin = sanitizePlayerSkin(state.skin);
    this.broadcast({ t: 'state', id: 'host', s: state }, 'host');
  }

  emitLocalHostEvent(msg) {
    if (!this.running) return;
    if (msg.t === 'chat') {
      const hostP = this.players.get('host');
      const text = sanitizeDisplayText(msg.text, 160);
      if (!text) return;
      const entry = {
        t: 'chat',
        id: hostP ? hostP.id : 'server',
        nick: hostP ? hostP.nick : 'SERVIDOR',
        color: hostP ? hostP.color : '#f0c850',
        text,
        ts: Date.now(),
        sys: !hostP
      };
      this._pushChat(entry);
      this.broadcast(entry);
      return;
    }
    if (msg.t === 'shoot' || msg.t === 'melee' || msg.t === 'horn' || msg.t === 'door' || msg.t === 'veh_park') {
      this.broadcast({ ...msg, id: 'host' }, 'host');
      return;
    }
    if (msg.t === 'u_garage') {
      this.world.uGarageOpen = !!msg.open;
      this.broadcast({ t: 'u_garage', id: 'host', open: !!msg.open }, 'host');
      return;
    }
    if (msg.t === 'world_sync') {
      this.worldSnapshot = msg.ws || null;
      this.broadcast({ t: 'world_sync', ws: msg.ws }, 'host');
      return;
    }
    if (msg.t === 'hit') {
      this._handleHitEvent('host', msg);
      return;
    }
    if (msg.t === 'race_start' || msg.t === 'race_progress' || msg.t === 'race_finish' || msg.t === 'race_cancel') {
      this._handleRaceEvent('host', msg);
      return;
    }
    if (
      msg.t === 'offroad_lobby_create' ||
      msg.t === 'offroad_lobby_join' ||
      msg.t === 'offroad_lobby_leave' ||
      msg.t === 'offroad_lobby_start' ||
      msg.t === 'offroad_race_progress' ||
      msg.t === 'offroad_race_finish' ||
      msg.t === 'offroad_race_cancel'
    ) {
      this._handleOffroadEvent('host', msg);
      return;
    }
    if (msg.t === 'killed') {
      const hostP = this.players.get('host');
      const killer = msg.killerId ? this.players.get(msg.killerId) : null;
      const line = killer
        ? '💀 ' + killer.nick + ' eliminó a ' + (hostP ? hostP.nick : 'Anfitrión')
        : '💀 ' + (hostP ? hostP.nick : 'Anfitrión') + ' fue eliminado';
      this._broadcastSystemChat(line);
    }
  }

  _handleIncomingConnection(conn) {
    const nonce = randomNonce();
    const meta = { nonce, authed: false, playerId: null, timer: null };
    this.pending.set(conn, meta);

    meta.timer = setTimeout(() => {
      if (!meta.authed) {
        this._safeSend(conn, { t: 'auth_fail', msg: 'Tiempo de autenticación agotado.' });
        try { conn.close(); } catch (_) {}
        this.pending.delete(conn);
      }
    }, 10000);

    const sendChallenge = () => {
      this._safeSend(conn, {
        t: 'challenge',
        v: MP_PROTOCOL_VERSION,
        nonce,
        serverName: this.serverName,
        count: this.players.size,
        maxPlayers: this.maxPlayers,
        pvp: this.pvp,
        needPass: this.password.length > 0
      });
    };

    if (conn.open) sendChallenge();
    else conn.on('open', sendChallenge);

    conn.on('data', data => {
      if (!data || typeof data !== 'object') return;
      this._handleClientData(conn, meta, data);
    });

    conn.on('close', () => {
      clearTimeout(meta.timer);
      this.pending.delete(conn);
      if (meta.playerId && this.players.has(meta.playerId)) {
        this._removePlayer(meta.playerId, 'salió del servidor');
      }
    });

    conn.on('error', () => {
      clearTimeout(meta.timer);
      this.pending.delete(conn);
      if (meta.playerId && this.players.has(meta.playerId)) {
        this._removePlayer(meta.playerId, 'perdió conexión');
      }
    });
  }

  _handleClientData(conn, meta, data) {
    if (!meta.authed) {
      if (data.t !== 'auth') return;
      clearTimeout(meta.timer);
      const expected = computeAuthProof(meta.nonce, this.password, this.serverName);
      if (data.proof !== expected) {
        this._log('Intento fallido de acceso (contraseña incorrecta) desde ' + sanitizeDisplayText(data.nick || 'Desconocido', 20), 'warn');
        this._safeSend(conn, { t: 'auth_fail', msg: 'Contraseña incorrecta.' });
        setTimeout(() => { try { conn.close(); } catch (_) {} }, 150);
        this.pending.delete(conn);
        return;
      }
      if (this.players.size >= this.maxPlayers) {
        this._safeSend(conn, { t: 'auth_fail', msg: 'El servidor está lleno (' + this.maxPlayers + '/' + this.maxPlayers + ').' });
        setTimeout(() => { try { conn.close(); } catch (_) {} }, 150);
        this.pending.delete(conn);
        return;
      }

      const id = 'p' + (this._nextNum++);
      const player = {
        id,
        nick: this._uniqueNick(data.nick || 'Jugador'),
        skin: sanitizePlayerSkin(data.skin),
        color: this._pickColor(),
        isHost: false,
        ping: 0,
        joinedAt: Date.now(),
        lastSeen: Date.now(),
        conn,
        state: null
      };
      meta.authed = true;
      meta.playerId = id;
      this.pending.delete(conn);
      this.players.set(id, player);
      if (!this.simOwnerId || !this.players.has(this.simOwnerId)) {
        this.simOwnerId = this.isDedicated ? id : 'host';
      }

      this._safeSend(conn, {
        t: 'welcome',
        id,
        serverName: this.serverName,
        maxPlayers: this.maxPlayers,
        pvp: this.pvp,
        simOwnerId: this.simOwnerId,
        world: { ...this.world },
        worldSync: this.worldSnapshot || null,
        offroadLobby: this._serializeOffroadLobby(this._offroadLobby),
        players: this.getPlayerSummaries(),
        chat: this.chatHistory.slice(-20)
      });

      const summary = {
        id: player.id,
        nick: player.nick,
        skin: player.skin,
        color: player.color,
        isHost: false,
        ping: 0,
        state: null
      };
      this.broadcast({ t: 'join', player: summary }, id);
      if (this.isDedicated && this.simOwnerId === id) {
        this.broadcast({ t: 'sim_owner', id: this.simOwnerId });
        this._log('Autoridad de NPCs/vehículos asignada a ' + player.nick + ' (' + id + ')', 'ok');
      }
      this._onPlayersChange(this.getPlayerSummaries());
      this._onEvent({ t: 'join', player: summary });
      this._broadcastSystemChat('🟢 ' + player.nick + ' entró al servidor');
      this._log(player.nick + ' (' + id + ') conectado. Total: ' + this.players.size + '/' + this.maxPlayers, 'ok');
      return;
    }

    const player = this.players.get(meta.playerId);
    if (!player) return;
    player.lastSeen = Date.now();

    switch (data.t) {
      case 'ping': {
        if (typeof data.rtt === 'number' && Number.isFinite(data.rtt)) {
          player.ping = Math.max(0, Math.min(999, Math.round(data.rtt)));
        }
        this._safeSend(conn, { t: 'pong', ts: data.ts, pings: this._collectPings() });
        break;
      }
      case 'state': {
        if (!data.s || typeof data.s !== 'object') return;
        player.state = data.s;
        if (VALID_PLAYER_SKINS.includes(data.s.skin)) player.skin = data.s.skin;
        const pkt = { t: 'state', id: player.id, s: data.s };
        this.broadcast(pkt, player.id);
        this._onEvent(pkt);
        break;
      }
      case 'chat': {
        const text = sanitizeDisplayText(data.text, 160);
        if (!text) return;
        const entry = {
          t: 'chat',
          id: player.id,
          nick: player.nick,
          color: player.color,
          text,
          ts: Date.now(),
          sys: false
        };
        this._pushChat(entry);
        this.broadcast(entry);
        this._log('[CHAT] ' + player.nick + ': ' + text);
        break;
      }
      case 'shoot': {
        const pkt = {
          t: 'shoot',
          id: player.id,
          cur: data.cur,
          ox: +data.ox || 0, oy: +data.oy || 0, oz: +data.oz || 0,
          dx: +data.dx || 0, dy: +data.dy || 0, dz: +data.dz || 1,
          yaw: +data.yaw || 0
        };
        this.broadcast(pkt, player.id);
        this._onEvent(pkt);
        break;
      }
      case 'melee': {
        const pkt = { t: 'melee', id: player.id, kind: data.kind === 'bat' ? 'bat' : 'fist', side: data.side ? 1 : 0 };
        this.broadcast(pkt, player.id);
        this._onEvent(pkt);
        break;
      }
      case 'horn': {
        const pkt = { t: 'horn', id: player.id, x: +data.x || 0, z: +data.z || 0 };
        this.broadcast(pkt, player.id);
        this._onEvent(pkt);
        break;
      }
      case 'door': {
        const side = (data.side === 'fr' || data.side === 'fl' || data.side === 'both') ? data.side : 'fr';
        const pkt = {
          t: 'door',
          id: player.id,
          targetId: sanitizeDisplayText(data.targetId || '', 24),
          side,
          open: !!data.open
        };
        this.broadcast(pkt, player.id);
        this._onEvent(pkt);
        break;
      }
      case 'u_garage': {
        const open = !!data.open;
        this.world.uGarageOpen = open;
        const pkt = { t: 'u_garage', id: player.id, open };
        this.broadcast(pkt, player.id);
        this._onEvent(pkt);
        break;
      }
      case 'world_sync': {
        if (player.id !== this.simOwnerId) return;
        if (!data.ws || typeof data.ws !== 'object') return;
        this.worldSnapshot = data.ws;
        this.broadcast({ t: 'world_sync', ws: data.ws }, player.id);
        break;
      }
      case 'veh_park': {
        const wid = sanitizeDisplayText(data.wid || '', 32);
        if (!wid) return;
        const pkt = {
          t: 'veh_park',
          id: player.id,
          wid,
          x: Number(data.x) || 0,
          z: Number(data.z) || 0,
          y: Number(data.y) || 0,
          a: Number(data.a) || 0
        };
        if (this.worldSnapshot && Array.isArray(this.worldSnapshot.v)) {
          for (let i = 0; i < this.worldSnapshot.v.length; i++) {
            const row = this.worldSnapshot.v[i];
            if (row && row[0] === wid) {
              row[2] = Math.round(pkt.x * 100) / 100;
              row[3] = Math.round(pkt.z * 100) / 100;
              row[4] = Math.round(pkt.y * 100) / 100;
              row[5] = Math.round(pkt.a * 1000) / 1000;
              row[6] = 0;
              break;
            }
          }
        }
        this.broadcast(pkt, player.id);
        this._onEvent(pkt);
        break;
      }
      case 'hit': {
        this._handleHitEvent(player.id, data);
        break;
      }
      case 'race_start':
      case 'race_progress':
      case 'race_finish':
      case 'race_cancel': {
        this._handleRaceEvent(player.id, data);
        break;
      }
      case 'offroad_lobby_create':
      case 'offroad_lobby_join':
      case 'offroad_lobby_leave':
      case 'offroad_lobby_start':
      case 'offroad_race_progress':
      case 'offroad_race_finish':
      case 'offroad_race_cancel': {
        this._handleOffroadEvent(player.id, data);
        break;
      }
      case 'killed': {
        const killer = data.killerId ? this.players.get(data.killerId) : null;
        const line = killer
          ? '💀 ' + killer.nick + ' eliminó a ' + player.nick
          : '💀 ' + player.nick + ' fue eliminado';
        this._broadcastSystemChat(line);
        break;
      }
      case 'leave': {
        this._removePlayer(player.id, 'salió del servidor');
        break;
      }
    }
  }

  _handleHitEvent(fromId, data) {
    if (!this.pvp) return;
    const attacker = this.players.get(fromId);
    const target = this.players.get(data.targetId);
    if (!attacker || !target || attacker.id === target.id) return;
    const dmg = Math.max(1, Math.min(120, Math.round(Number(data.dmg) || 10)));
    const pkt = {
      t: 'hit',
      fromId: attacker.id,
      fromNick: attacker.nick,
      targetId: target.id,
      dmg,
      weapon: sanitizeDisplayText(data.weapon || 'fist', 16),
      head: !!data.head,
      fx: Number(data.fx) || 0,
      fy: Number(data.fy) || 0,
      fz: Number(data.fz) || 0
    };
    if (target.isHost) {
      this._onEvent(pkt);
    } else if (target.conn && target.conn.open) {
      this._safeSend(target.conn, pkt);
    }
  }

  _deliverToPlayer(player, pkt) {
    if (!player) return;
    if (player.isHost) {
      this._onEvent(pkt);
    } else if (player.conn && player.conn.open) {
      this._safeSend(player.conn, pkt);
    }
  }

  _deliverToAll(pkt) {
    this.broadcast(pkt);
    if (!this.isDedicated && this.players.has('host')) {
      this._onEvent(pkt);
    }
  }

  _deliverToOffroadParticipants(pkt) {
    const lobby = this._offroadLobby;
    if (!lobby || !Array.isArray(lobby.players)) return;
    for (let i = 0; i < lobby.players.length; i++) {
      const p = this.players.get(lobby.players[i].id);
      if (p) this._deliverToPlayer(p, pkt);
    }
  }

  _clearOffroadTimers() {
    if (this._offroadCountdownTimer) {
      clearTimeout(this._offroadCountdownTimer);
      this._offroadCountdownTimer = null;
    }
    if (this._offroadGraceTimer) {
      clearTimeout(this._offroadGraceTimer);
      this._offroadGraceTimer = null;
    }
    if (this._offroadCleanupTimer) {
      clearTimeout(this._offroadCleanupTimer);
      this._offroadCleanupTimer = null;
    }
  }

  _serializeOffroadLobby(lobby) {
    if (!lobby || lobby.phase === 'idle') {
      return {
        active: false,
        lobbyId: 0,
        hostId: null,
        hostNick: '',
        laps: 2,
        phase: 'idle',
        players: [],
        startAtMs: 0,
        winnerId: null,
        winnerNick: ''
      };
    }
    return {
      active: true,
      lobbyId: lobby.lobbyId | 0,
      hostId: lobby.hostId || null,
      hostNick: lobby.hostNick || '',
      laps: lobby.laps | 0,
      phase: lobby.phase,
      players: lobby.players.map(p => ({
        id: p.id,
        nick: p.nick,
        slot: p.slot | 0,
        lap: p.lap | 0,
        cpIdx: p.cpIdx | 0,
        distToNext: Math.round((Number(p.distToNext) || 0) * 10) / 10,
        finished: !!p.finished,
        finishTime: p.finished ? Math.round((Number(p.finishTime) || 0) * 100) / 100 : 0,
        place: p.place | 0
      })),
      startAtMs: lobby.startAtMs || 0,
      winnerId: lobby.winnerId || null,
      winnerNick: lobby.winnerNick || ''
    };
  }

  _recomputeOffroadStandings(lobby) {
    if (!lobby || !Array.isArray(lobby.players)) return;
    if (lobby.phase === 'lobby' || lobby.phase === 'countdown') {
      lobby.players.sort((a, b) => (a.slot | 0) - (b.slot | 0));
      for (let i = 0; i < lobby.players.length; i++) {
        lobby.players[i].place = i + 1;
      }
      return;
    }
    lobby.players.sort((a, b) => {
      if (a.finished && b.finished) {
        if (a.finishTime !== b.finishTime) return a.finishTime - b.finishTime;
        if (a.finishOrder !== b.finishOrder) return a.finishOrder - b.finishOrder;
        return (a.slot | 0) - (b.slot | 0);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (b.lap !== a.lap) return b.lap - a.lap;
      if (b.cpIdx !== a.cpIdx) return b.cpIdx - a.cpIdx;
      if (a.distToNext !== b.distToNext) return a.distToNext - b.distToNext;
      return (a.slot | 0) - (b.slot | 0);
    });
    for (let i = 0; i < lobby.players.length; i++) {
      lobby.players[i].place = i + 1;
    }
  }

  _finalizeOffroadRace() {
    const lobby = this._offroadLobby;
    if (!lobby || lobby.phase === 'finished') return;
    this._clearOffroadTimers();
    lobby.phase = 'finished';
    this._recomputeOffroadStandings(lobby);
    if (lobby.players.length > 0) {
      lobby.winnerId = lobby.players[0].id;
      lobby.winnerNick = lobby.players[0].nick;
    }
    const lid = lobby.lobbyId;
    const finalSnap = this._serializeOffroadLobby(lobby);
    this._deliverToAll({
      t: 'offroad_race_end',
      lobby: finalSnap
    });
    if (lobby.winnerNick) {
      this._broadcastSystemChat('🏁 Carrera Off-Road finalizada — Ganador: 🏆 ' + lobby.winnerNick + '!');
    }
    this._log('[OFFROAD] Carrera #' + lid + ' finalizada. Ganador: ' + (lobby.winnerNick || 'N/A'), 'ok');
    this._offroadCleanupTimer = setTimeout(() => {
      this._offroadCleanupTimer = null;
      if (this._offroadLobby && this._offroadLobby.lobbyId === lid) {
        this._offroadLobby = null;
        this._deliverToAll({
          t: 'offroad_lobby_state',
          reason: 'cleanup',
          lobby: this._serializeOffroadLobby(null)
        });
      }
    }, 6500);
  }

  _removePlayerFromOffroadLobby(playerId, fromDisconnect = false) {
    const lobby = this._offroadLobby;
    if (!lobby) return;
    const idx = lobby.players.findIndex(p => p.id === playerId);
    if (idx < 0) return;

    const removed = lobby.players[idx];
    lobby.players.splice(idx, 1);

    if (lobby.phase === 'lobby') {
      if (lobby.players.length === 0) {
        this._clearOffroadTimers();
        this._offroadLobby = null;
        this._deliverToAll({
          t: 'offroad_lobby_state',
          reason: 'empty',
          byId: playerId,
          lobby: this._serializeOffroadLobby(null)
        });
        return;
      }
      if (lobby.hostId === playerId) {
        lobby.hostId = lobby.players[0].id;
        lobby.hostNick = lobby.players[0].nick;
        this._broadcastSystemChat('🏁 ' + lobby.hostNick + ' es el nuevo anfitrión de la sala Off-Road.');
      }
      this._recomputeOffroadStandings(lobby);
      this._deliverToAll({
        t: 'offroad_lobby_state',
        reason: fromDisconnect ? 'disconnect' : 'leave',
        byId: playerId,
        lobby: this._serializeOffroadLobby(lobby)
      });
      return;
    }

    if (lobby.phase === 'countdown' || lobby.phase === 'racing') {
      if (lobby.players.length < 1) {
        const lid = lobby.lobbyId;
        this._clearOffroadTimers();
        this._offroadLobby = null;
        this._deliverToAll({
          t: 'offroad_race_cancel',
          lobbyId: lid,
          byId: playerId,
          byNick: removed.nick,
          reason: 'No quedaron pilotos en la carrera',
          lobby: this._serializeOffroadLobby(null)
        });
        return;
      }
      if (lobby.hostId === playerId) {
        lobby.hostId = lobby.players[0].id;
        lobby.hostNick = lobby.players[0].nick;
      }
      this._recomputeOffroadStandings(lobby);
      if (lobby.players.every(p => p.finished)) {
        this._finalizeOffroadRace();
        return;
      }
      this._deliverToAll({
        t: 'offroad_lobby_state',
        reason: fromDisconnect ? 'disconnect' : 'leave',
        byId: playerId,
        lobby: this._serializeOffroadLobby(lobby)
      });
    }
  }

  _handleOffroadEvent(fromId, data) {
    if (!data || typeof data !== 'object') return;
    const sender = this.players.get(fromId);
    if (!sender) return;

    if (data.t === 'offroad_lobby_create') {
      const rawLaps = Number(data.laps);
      const laps = Number.isFinite(rawLaps) ? Math.max(1, Math.min(3, Math.round(rawLaps))) : 2;
      if (this._offroadLobby && this._offroadLobby.phase !== 'idle' && this._offroadLobby.phase !== 'finished') {
        this._deliverToPlayer(sender, {
          t: 'offroad_lobby_state',
          reason: 'sync',
          lobby: this._serializeOffroadLobby(this._offroadLobby)
        });
        return;
      }
      this._clearOffroadTimers();
      const lobbyId = this._offroadNextLobbyId++;
      this._offroadLobby = {
        lobbyId,
        hostId: sender.id,
        hostNick: sender.nick,
        laps,
        phase: 'lobby',
        players: [{
          id: sender.id,
          nick: sender.nick,
          slot: 0,
          lap: 1,
          cpIdx: 0,
          distToNext: 9999,
          finished: false,
          finishTime: 0,
          finishOrder: 0,
          place: 1
        }],
        startAtMs: 0,
        winnerId: null,
        winnerNick: '',
        _finishSeq: 0
      };
      this._deliverToAll({
        t: 'offroad_lobby_state',
        reason: 'create',
        byId: sender.id,
        lobby: this._serializeOffroadLobby(this._offroadLobby)
      });
      this._broadcastSystemChat(
        '🏁 ' + sender.nick + ' creó una carrera Off-Road (' + laps + (laps === 1 ? ' vuelta' : ' vueltas') + ') · ¡Acercate al Circuito Off-Road o abrí el menú para unirte!'
      );
      this._log('[OFFROAD] ' + sender.nick + ' creó sala #' + lobbyId + ' (' + laps + 'v)', 'ok');
      return;
    }

    if (data.t === 'offroad_lobby_join') {
      const lobby = this._offroadLobby;
      if (!lobby || lobby.phase !== 'lobby') {
        this._deliverToPlayer(sender, {
          t: 'offroad_lobby_state',
          reason: 'sync',
          lobby: this._serializeOffroadLobby(lobby)
        });
        return;
      }
      if (lobby.players.some(p => p.id === sender.id) || lobby.players.length >= MAX_OFFROAD_PLAYERS) {
        this._deliverToPlayer(sender, {
          t: 'offroad_lobby_state',
          reason: 'sync',
          lobby: this._serializeOffroadLobby(lobby)
        });
        return;
      }
      const usedSlots = new Set(lobby.players.map(p => p.slot));
      let slot = 0;
      while (usedSlots.has(slot) && slot < MAX_OFFROAD_PLAYERS) slot++;
      if (slot >= MAX_OFFROAD_PLAYERS) return;

      lobby.players.push({
        id: sender.id,
        nick: sender.nick,
        slot,
        lap: 1,
        cpIdx: 0,
        distToNext: 9999,
        finished: false,
        finishTime: 0,
        finishOrder: 0,
        place: lobby.players.length + 1
      });
      this._recomputeOffroadStandings(lobby);
      this._deliverToAll({
        t: 'offroad_lobby_state',
        reason: 'join',
        byId: sender.id,
        lobby: this._serializeOffroadLobby(lobby)
      });
      this._broadcastSystemChat('🏁 ' + sender.nick + ' se unió a la carrera Off-Road (' + lobby.players.length + ' pilotos)');
      return;
    }

    if (data.t === 'offroad_lobby_leave') {
      this._removePlayerFromOffroadLobby(sender.id, false);
      return;
    }

    if (data.t === 'offroad_lobby_start') {
      const lobby = this._offroadLobby;
      if (!lobby || lobby.phase !== 'lobby') return;
      if (lobby.hostId !== sender.id) return;
      if (lobby.players.length < 2) return;

      this._clearOffroadTimers();
      lobby.players.sort((a, b) => (a.slot | 0) - (b.slot | 0));
      for (let i = 0; i < lobby.players.length; i++) {
        const p = lobby.players[i];
        p.slot = i;
        p.lap = 1;
        p.cpIdx = 0;
        p.distToNext = 9999;
        p.finished = false;
        p.finishTime = 0;
        p.finishOrder = 0;
        p.place = i + 1;
      }
      const now = Date.now();
      lobby.phase = 'countdown';
      lobby.startAtMs = now + 3500;
      lobby.winnerId = null;
      lobby.winnerNick = '';
      lobby._finishSeq = 0;
      this._offroadLastStandingsBroadcast = 0;

      const lid = lobby.lobbyId;
      this._offroadCountdownTimer = setTimeout(() => {
        this._offroadCountdownTimer = null;
        if (this._offroadLobby && this._offroadLobby.lobbyId === lid && this._offroadLobby.phase === 'countdown') {
          this._offroadLobby.phase = 'racing';
          this._deliverToAll({
            t: 'offroad_lobby_state',
            reason: 'racing',
            lobby: this._serializeOffroadLobby(this._offroadLobby)
          });
        }
      }, 3500);

      this._deliverToAll({
        t: 'offroad_race_start',
        startAtMs: lobby.startAtMs,
        serverNowMs: now,
        lobby: this._serializeOffroadLobby(lobby)
      });
      this._broadcastSystemChat(
        '🏁 ¡ARRANCA la carrera Off-Road (' + lobby.laps + (lobby.laps === 1 ? ' vuelta' : ' vueltas') + ', ' + lobby.players.length + ' pilotos)!'
      );
      this._log('[OFFROAD] Carrera #' + lid + ' iniciada (' + lobby.players.length + ' pilotos, ' + lobby.laps + 'v)', 'ok');
      return;
    }

    if (data.t === 'offroad_race_progress') {
      const lobby = this._offroadLobby;
      if (!lobby) return;
      if (Number(data.lobbyId) !== lobby.lobbyId) return;
      const now = Date.now();
      if (lobby.phase === 'countdown' && now >= lobby.startAtMs - 500) {
        if (now >= lobby.startAtMs) lobby.phase = 'racing';
      } else if (lobby.phase !== 'racing') {
        return;
      }

      const entry = lobby.players.find(p => p.id === sender.id);
      if (!entry || entry.finished) return;

      const rawLap = Math.floor(Number(data.lap));
      const rawCp = Math.floor(Number(data.cpIdx));
      const rawDist = Number(data.distToNext);
      const clampedLap = Number.isFinite(rawLap) ? Math.max(1, Math.min(lobby.laps, rawLap)) : entry.lap;
      const clampedCp = Number.isFinite(rawCp) ? Math.max(0, Math.min(64, rawCp)) : entry.cpIdx;

      if (clampedLap > entry.lap) {
        entry.lap = clampedLap;
        entry.cpIdx = clampedCp;
      } else if (clampedLap === entry.lap && clampedCp >= entry.cpIdx) {
        entry.cpIdx = clampedCp;
      }
      if (Number.isFinite(rawDist) && rawDist >= 0) {
        entry.distToNext = Math.min(99999, Math.round(rawDist * 10) / 10);
      }

      this._recomputeOffroadStandings(lobby);

      if (now - this._offroadLastStandingsBroadcast >= 180) {
        this._offroadLastStandingsBroadcast = now;
        this._deliverToOffroadParticipants({
          t: 'offroad_race_standings',
          lobby: this._serializeOffroadLobby(lobby)
        });
      }
      return;
    }

    if (data.t === 'offroad_race_finish') {
      const lobby = this._offroadLobby;
      if (!lobby) return;
      if (Number(data.lobbyId) !== lobby.lobbyId) return;
      if (lobby.phase !== 'racing' && lobby.phase !== 'countdown') return;

      const entry = lobby.players.find(p => p.id === sender.id);
      if (!entry || entry.finished) return;

      entry.finished = true;
      entry.finishTime = Math.max(1, Math.min(3600, Math.round((Number(data.timeSec) || 1) * 100) / 100));
      entry.finishOrder = ++lobby._finishSeq;
      entry.lap = lobby.laps;
      entry.distToNext = 0;

      if (lobby.phase === 'countdown') lobby.phase = 'racing';
      this._recomputeOffroadStandings(lobby);

      if (lobby.players.length > 0 && lobby.players[0].finished) {
        lobby.winnerId = lobby.players[0].id;
        lobby.winnerNick = lobby.players[0].nick;
      }
      if (!this._offroadGraceTimer) {
        const lid = lobby.lobbyId;
        this._offroadGraceTimer = setTimeout(() => {
          this._offroadGraceTimer = null;
          if (this._offroadLobby && this._offroadLobby.lobbyId === lid && this._offroadLobby.phase !== 'finished') {
            this._finalizeOffroadRace();
          }
        }, 20000);
      }

      this._offroadLastStandingsBroadcast = Date.now();
      this._deliverToOffroadParticipants({
        t: 'offroad_race_standings',
        lobby: this._serializeOffroadLobby(lobby)
      });
      this._broadcastSystemChat(
        '🏆 ' + sender.nick + ' terminó ' + entry.place + '° en el Circuito Off-Road (' + formatOffroadTime(entry.finishTime) + ')!'
      );

      if (lobby.players.every(p => p.finished)) {
        this._finalizeOffroadRace();
      }
      return;
    }

    if (data.t === 'offroad_race_cancel') {
      const lobby = this._offroadLobby;
      if (!lobby || lobby.phase === 'idle') return;
      if (lobby.hostId !== sender.id) return;
      const lid = lobby.lobbyId;
      const reason = sanitizeDisplayText(data.reason || 'Carrera cancelada por el anfitrión', 64);
      this._clearOffroadTimers();
      this._offroadLobby = null;
      this._deliverToAll({
        t: 'offroad_race_cancel',
        lobbyId: lid,
        byId: sender.id,
        byNick: sender.nick,
        reason,
        lobby: this._serializeOffroadLobby(null)
      });
      this._broadcastSystemChat('🏁 ' + sender.nick + ' canceló la carrera Off-Road.');
    }
  }

  _findActiveRace(raceId, aId, bId = null) {
    for (const [key, r] of this._activeRaces.entries()) {
      if (r.raceId !== raceId) continue;
      if (bId) {
        if ((r.a === aId && r.b === bId) || (r.a === bId && r.b === aId)) return { key, race: r };
      } else if (r.a === aId || r.b === aId) {
        return { key, race: r };
      }
    }
    return null;
  }

  _isPlayerInActiveRace(playerId) {
    for (const r of this._activeRaces.values()) {
      if (r.a === playerId || r.b === playerId) return true;
    }
    return false;
  }

  _handleRaceEvent(fromId, data) {
    if (!data || typeof data !== 'object') return;
    const sender = this.players.get(fromId);
    if (!sender) return;

    const raceId = Number(data.raceId);
    if (!Number.isInteger(raceId) || raceId <= 0 || raceId > 0x7fffffff) return;

    if (data.t === 'race_start') {
      const target = this.players.get(data.toId);
      if (!target || target.id === sender.id) return;
      if (this._isPlayerInActiveRace(sender.id) || this._isPlayerInActiveRace(target.id)) {
        this._deliverToPlayer(sender, {
          t: 'race_cancel',
          raceId,
          fromId: target.id,
          fromNick: target.nick,
          reason: 'Alguno ya está en una carrera'
        });
        return;
      }
      const stopA = sanitizeRaceStopTarget(data.stopA);
      const stopB = sanitizeRaceStopTarget(data.stopB);
      const finish = sanitizeRacePoint(data.finish, 1);
      const route = sanitizeRaceRoute(data.route, MAX_RACE_ROUTE_POINTS);
      const checkpoints = sanitizeRaceCheckpoints(data.checkpoints, MAX_RACE_CHECKPOINTS);
      const sharedYaw = Number(data.sharedYaw);
      if (!stopA || !stopB || !finish || !route || !Number.isFinite(sharedYaw)) return;

      const laneA = Number(data.laneA) >= 0 ? 1 : -1;
      const laneB = Number(data.laneB) >= 0 ? 1 : -1;
      const brakeDurationMs = Math.max(800, Math.min(4000, Math.round(Number(data.brakeDurationMs) || 2000)));
      let totalDist = Number(data.totalDist);
      if (!Number.isFinite(totalDist) || totalDist < 0) {
        totalDist = 0;
        for (let i = 1; i < route.length; i++) {
          totalDist += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
        }
      }
      totalDist = Math.max(0, Math.min(50000, Math.round(totalDist * 10) / 10));
      const startTs = Number.isFinite(Number(data.startTs)) ? Number(data.startTs) : Date.now();

      const key = sender.id + ':' + raceId;
      this._activeRaces.set(key, {
        key,
        raceId,
        a: sender.id,
        b: target.id,
        winnerId: null,
        checkpointCount: checkpoints.length,
        cpProgress: {
          [sender.id]: 0,
          [target.id]: 0
        }
      });

      const pkt = {
        t: 'race_start',
        raceId,
        fromId: sender.id,
        fromNick: sender.nick,
        toId: target.id,
        toNick: target.nick,
        stopA,
        stopB,
        laneA,
        laneB,
        sharedYaw: Math.round(sharedYaw * 1000) / 1000,
        brakeDurationMs,
        route,
        checkpoints,
        finish,
        totalDist,
        startTs
      };
      this._deliverToPlayer(target, pkt);
      this._broadcastSystemChat('🏁 ' + sender.nick + ' vs ' + target.nick + ' — ¡Carrera en paralelo!');
      this._log('[RACE] ' + sender.nick + ' vs ' + target.nick + ' (' + Math.round(totalDist) + 'm, ' + route.length + ' pts, ' + checkpoints.length + ' PCs)', 'ok');
      return;
    }

    if (data.t === 'race_progress') {
      const target = this.players.get(data.toId);
      if (!target || target.id === sender.id) return;
      const distLeft = Number(data.distLeft);
      if (!Number.isFinite(distLeft)) return;
      const speed = Number(data.speed);
      const found = this._findActiveRace(raceId, sender.id, target.id);
      const maxCp = found ? (found.race.checkpointCount | 0) : MAX_RACE_CHECKPOINTS;
      let cpIdxOut;
      if (data.cpIdx != null && Number.isFinite(Number(data.cpIdx))) {
        const clampedCp = Math.max(0, Math.min(maxCp, Math.floor(Number(data.cpIdx))));
        if (found) {
          const prevCp = found.race.cpProgress[sender.id] | 0;
          cpIdxOut = Math.max(prevCp, clampedCp);
          found.race.cpProgress[sender.id] = cpIdxOut;
        } else {
          cpIdxOut = clampedCp;
        }
      } else if (found) {
        cpIdxOut = found.race.cpProgress[sender.id] | 0;
      }
      const pkt = {
        t: 'race_progress',
        raceId,
        fromId: sender.id,
        distLeft: Math.max(0, Math.min(50000, Math.round(distLeft * 10) / 10)),
        speed: Number.isFinite(speed) ? Math.max(0, Math.min(200, Math.round(speed * 10) / 10)) : 0
      };
      if (cpIdxOut !== undefined) pkt.cpIdx = cpIdxOut;
      this._deliverToPlayer(target, pkt);
      return;
    }

    if (data.t === 'race_finish') {
      const found = this._findActiveRace(raceId, sender.id, data.toId || null);
      const target = found
        ? this.players.get(found.race.a === sender.id ? found.race.b : found.race.a)
        : this.players.get(data.toId);
      if (found) {
        if (found.race.winnerId) return; // Primer ganador es autoritativo
        const cpCount = found.race.checkpointCount | 0;
        const trackedCp = found.race.cpProgress[sender.id] | 0;
        const rawProvidedCp = Number(data.cpIdx);
        const providedCp = Number.isFinite(rawProvidedCp) ? Math.floor(rawProvidedCp) : 0;
        const validatedCp = Math.max(0, Math.min(cpCount, Math.max(providedCp, trackedCp)));
        if (cpCount > 0 && validatedCp < cpCount) {
          this._deliverToPlayer(sender, {
            t: 'race_finish_rejected',
            raceId,
            cpIdx: trackedCp,
            cpCount
          });
          return;
        }
        found.race.cpProgress[sender.id] = validatedCp;
        found.race.winnerId = sender.id;
        this._activeRaces.delete(found.key);
      } else if (!target || target.id === sender.id) {
        return;
      }

      const rawTime = Number(data.timeMs);
      const timeMs = Number.isFinite(rawTime) ? Math.max(0, Math.min(3600000, Math.round(rawTime))) : 0;
      const pkt = {
        t: 'race_finish',
        raceId,
        winnerId: sender.id,
        winnerNick: sender.nick,
        timeMs
      };
      this._deliverToPlayer(sender, pkt);
      if (target && target.id !== sender.id) {
        this._deliverToPlayer(target, pkt);
        this._broadcastSystemChat('🏆 ' + sender.nick + ' le ganó la carrera a ' + target.nick);
      } else {
        this._broadcastSystemChat('🏆 ' + sender.nick + ' ganó la carrera');
      }
      return;
    }

    if (data.t === 'race_cancel') {
      const found = this._findActiveRace(raceId, sender.id, data.toId || null);
      const target = found
        ? this.players.get(found.race.a === sender.id ? found.race.b : found.race.a)
        : this.players.get(data.toId);
      if (found) this._activeRaces.delete(found.key);
      if (!target || target.id === sender.id) return;
      const pkt = {
        t: 'race_cancel',
        raceId,
        fromId: sender.id,
        fromNick: sender.nick,
        reason: sanitizeDisplayText(data.reason || 'Carrera cancelada', 64)
      };
      this._deliverToPlayer(target, pkt);
    }
  }

  _collectPings() {
    const out = {};
    for (const p of this.players.values()) out[p.id] = p.ping | 0;
    return out;
  }

  _broadcastSystemChat(text) {
    const entry = { t: 'chat', id: 'sys', nick: 'SERVIDOR', color: '#f0c850', text, ts: Date.now(), sys: true };
    this._pushChat(entry);
    this.broadcast(entry);
  }

  _removePlayer(playerId, reason = 'salió') {
    const p = this.players.get(playerId);
    if (!p) return;
    this.players.delete(playerId);
    this._removePlayerFromOffroadLobby(playerId, true);
    for (const [key, r] of Array.from(this._activeRaces.entries())) {
      if (r.a === playerId || r.b === playerId) {
        this._activeRaces.delete(key);
        const oppId = r.a === playerId ? r.b : r.a;
        const opp = this.players.get(oppId);
        if (opp) {
          this._deliverToPlayer(opp, {
            t: 'race_cancel',
            raceId: r.raceId,
            fromId: playerId,
            fromNick: p.nick,
            reason: 'El rival se desconectó'
          });
        }
      }
    }
    if (p.conn) {
      try { p.conn.close(); } catch (_) {}
    }
    this.broadcast({ t: 'leave', id: playerId, nick: p.nick });
    if (this.isDedicated && this.simOwnerId === playerId) {
      const nextP = this.players.values().next().value || null;
      this.simOwnerId = nextP ? nextP.id : null;
      if (this.simOwnerId) {
        this.broadcast({ t: 'sim_owner', id: this.simOwnerId });
        this._log('Autoridad de NPCs/vehículos transferida a ' + nextP.nick + ' (' + this.simOwnerId + ')', 'ok');
      } else {
        this.worldSnapshot = null;
      }
    }
    this._onPlayersChange(this.getPlayerSummaries());
    this._onEvent({ t: 'leave', id: playerId, nick: p.nick });
    this._broadcastSystemChat('🔴 ' + p.nick + ' ' + reason);
    this._log(p.nick + ' (' + playerId + ') ' + reason + '. Total: ' + this.players.size, 'info');
  }

  kickPlayer(playerId, reason = 'Expulsado por el anfitrión') {
    const p = this.players.get(playerId);
    if (!p || p.isHost) return false;
    if (p.conn && p.conn.open) {
      this._safeSend(p.conn, { t: 'kicked', msg: reason });
    }
    setTimeout(() => this._removePlayer(playerId, 'fue expulsado'), 120);
    return true;
  }

  setPvp(enabled) {
    this.pvp = !!enabled;
    this.broadcast({ t: 'config', pvp: this.pvp });
    this._onEvent({ t: 'config', pvp: this.pvp });
    this._broadcastSystemChat(this.pvp ? '⚔️ PvP ACTIVADO por el anfitrión' : '🛡️ PvP DESACTIVADO por el anfitrión');
  }

  setWorld(T, dayN, wx) {
    if (Number.isFinite(T)) this.world.T = ((T % 24) + 24) % 24;
    if (Number.isFinite(dayN)) this.world.dayN = dayN | 0;
    if (wx) this.world.wx = wx;
    this.broadcast({ t: 'world', T: this.world.T, dayN: this.world.dayN, wx: this.world.wx });
    this._onEvent({ t: 'world', T: this.world.T, dayN: this.world.dayN, wx: this.world.wx });
  }

  sendServerChat(text) {
    const clean = sanitizeDisplayText(text, 160);
    if (!clean) return;
    const entry = { t: 'chat', id: 'server', nick: 'SERVIDOR', color: '#f0c850', text: clean, ts: Date.now(), sys: true };
    this._pushChat(entry);
    this.broadcast(entry);
    this._log('[SERVIDOR] ' + clean);
  }

  stop() {
    this._stopped = true;
    this._stopTimers();
    if (this.running) {
      this.broadcast({ t: 'server_close', msg: 'El anfitrión cerró el servidor.' });
    }
    this.running = false;
    for (const [conn, meta] of this.pending.entries()) {
      clearTimeout(meta.timer);
      try { conn.close(); } catch (_) {}
    }
    this.pending.clear();
    for (const p of this.players.values()) {
      if (p.conn) { try { p.conn.close(); } catch (_) {} }
    }
    this.players.clear();
    this._activeRaces.clear();
    this._clearOffroadTimers();
    this._offroadLobby = null;
    this.worldSnapshot = null;
    this.simOwnerId = this.isDedicated ? null : 'host';
    if (this.peer) {
      try { this.peer.destroy(); } catch (_) {}
      this.peer = null;
    }
    this._onPlayersChange([]);
    this._onStatusChange('closed', 'Servidor detenido');
  }
}
