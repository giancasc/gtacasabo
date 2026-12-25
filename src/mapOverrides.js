/* ===== src/mapOverrides.js — Persistencia compartida (Visor + Juego + Antigravity), geometría de calles y bases de cemento ===== */
import { markShared } from './graphics.js';

export const OVERRIDES_VERSION = 1;

export const BASE_CATEGORIES = {
  edificio:  { label: 'Edificio',         accent: '#f0c850', slab: '#a6abb3' },
  comercio:  { label: 'Comercio / Local', accent: '#45a6e5', slab: '#aab0b8' },
  plaza:     { label: 'Plaza / Parque',   accent: '#67b357', slab: '#9ea89e' },
  terreno:   { label: 'Lote / Terreno',   accent: '#ff9844', slab: '#a8a39a' },
  infra:     { label: 'Infraestructura',  accent: '#c07cff', slab: '#9fa4ad' },
  otro:      { label: 'Otro',             accent: '#e0e6f0', slab: '#a6abb3' }
};

export function deepClone(obj) {
  return obj == null ? obj : JSON.parse(JSON.stringify(obj));
}

export function createEmptyOverrides() {
  return {
    version: OVERRIDES_VERSION,
    updatedAt: null,
    meta: {
      description: 'Ediciones de mapa y bases de referencia creadas desde el Visor Aéreo de GTA Casabó. Leído en vivo por el Visor, el Juego y Antigravity.'
    },
    routes: {
      modified: {},
      added: [],
      deleted: []
    },
    objects: {
      modified: {},
      added: [],
      deleted: []
    },
    bases: []
  };
}

export function normalizeOverrides(raw) {
  const base = createEmptyOverrides();
  if (!raw || typeof raw !== 'object') return base;
  base.version = raw.version || OVERRIDES_VERSION;
  base.updatedAt = raw.updatedAt || null;
  if (raw.meta && typeof raw.meta === 'object') {
    base.meta = Object.assign(base.meta, raw.meta);
  }
  if (raw.routes && typeof raw.routes === 'object') {
    base.routes.modified = (raw.routes.modified && typeof raw.routes.modified === 'object') ? deepClone(raw.routes.modified) : {};
    base.routes.added = Array.isArray(raw.routes.added) ? deepClone(raw.routes.added) : [];
    base.routes.deleted = Array.isArray(raw.routes.deleted) ? Array.from(new Set(raw.routes.deleted.filter(Boolean))) : [];
  }
  if (raw.objects && typeof raw.objects === 'object') {
    base.objects.modified = (raw.objects.modified && typeof raw.objects.modified === 'object') ? deepClone(raw.objects.modified) : {};
    base.objects.added = Array.isArray(raw.objects.added) ? deepClone(raw.objects.added) : [];
    base.objects.deleted = Array.isArray(raw.objects.deleted) ? Array.from(new Set(raw.objects.deleted.filter(Boolean))) : [];
  }
  if (Array.isArray(raw.bases)) {
    base.bases = raw.bases.map((b, idx) => normalizeBase(b, idx));
  }
  return base;
}

export function normalizeBase(b, idx = 0) {
  const cat = BASE_CATEGORIES[b?.category] ? b.category : 'edificio';
  const shape = b?.shape === 'poly' ? 'poly' : 'rect';
  const pts = Array.isArray(b?.pts)
    ? b.pts.filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]))
        .map(p => [round2(+p[0]), round2(+p[1])])
    : [];
  return {
    id: String(b?.id || ('base_' + (idx + 1))),
    label: String(b?.label || ('BASE ' + (idx + 1))),
    category: cat,
    status: b?.status === 'listo' ? 'listo' : 'pendiente',
    shape,
    x: Number.isFinite(+b?.x) ? +b.x : 0,
    z: Number.isFinite(+b?.z) ? +b.z : 0,
    y: Number.isFinite(+b?.y) ? +b.y : 0,
    autoY: b?.autoY !== false,
    yOffset: Number.isFinite(+b?.yOffset) ? +b.yOffset : 0,
    width: Math.max(2, Number.isFinite(+b?.width) ? +b.width : 24),
    depth: Math.max(2, Number.isFinite(+b?.depth) ? +b.depth : 18),
    height: Math.max(0.12, Number.isFinite(+b?.height) ? +b.height : 0.35),
    rotY: Number.isFinite(+b?.rotY) ? +b.rotY : 0,
    frontDir: Number.isFinite(+b?.frontDir) ? +b.frontDir : 0,
    cornerRadius: Math.max(0, Number.isFinite(+b?.cornerRadius) ? +b.cornerRadius : 0),
    pts,
    cornerRadii: (b?.cornerRadii && typeof b.cornerRadii === 'object') ? deepClone(b.cornerRadii) : {},
    flattenTerrain: b?.flattenTerrain !== false,
    padBlend: Math.max(1, Number.isFinite(+b?.padBlend) ? +b.padBlend : 9),
    visibleInGame: b?.visibleInGame !== false,
    color: b?.color || BASE_CATEGORIES[cat].slab,
    accentColor: b?.accentColor || BASE_CATEGORIES[cat].accent,
    notes: String(b?.notes || ''),
    screenshot: b?.screenshot ? String(b.screenshot) : '',
    areaM2: Number.isFinite(+b?.areaM2) ? +b.areaM2 : null,
    frontAngleDeg: Number.isFinite(+b?.frontAngleDeg) ? +b.frontAngleDeg : null,
    frontCardinal: b?.frontCardinal ? String(b.frontCardinal) : null,
    frontVector: Array.isArray(b?.frontVector) ? b.frontVector : null,
    nearestRoad: b?.nearestRoad || null,
    cornersWorld: Array.isArray(b?.cornersWorld) ? b.cornersWorld : []
  };
}

export function round2(v) {
  return Math.round((+v || 0) * 100) / 100;
}

export const MapOverrides = {
  data: createEmptyOverrides(),
  loaded: false,
  serverReady: false
};

export function getMapOverrides() {
  return MapOverrides.data;
}

export function setMapOverrides(nextData) {
  MapOverrides.data = normalizeOverrides(nextData);
  MapOverrides.loaded = true;
  return MapOverrides.data;
}

export async function loadMapOverrides(opts = {}) {
  const isVisorPage = !!(
    opts.preferApi ||
    (typeof location !== 'undefined' && /visor/i.test(location.pathname || ''))
  );
  const tryUrls = isVisorPage
    ? ['/api/map-overrides', './map_overrides.json']
    : ['./map_overrides.json'];
  for (let i = 0; i < tryUrls.length; i++) {
    const url = tryUrls[i];
    try {
      const resp = await fetch(url, { cache: 'no-store' });
      if (!resp.ok) continue;
      const json = await resp.json();
      if (url === '/api/map-overrides') MapOverrides.serverReady = true;
      if (json && json.exists === false) {
        MapOverrides.data = createEmptyOverrides();
        MapOverrides.loaded = true;
        return MapOverrides.data;
      }
      if (json && typeof json === 'object' && (json.routes || json.objects || json.bases)) {
        MapOverrides.data = normalizeOverrides(json);
        MapOverrides.loaded = true;
        return MapOverrides.data;
      }
    } catch (_) {
      /* Continuar al siguiente fallback */
    }
  }
  MapOverrides.data = createEmptyOverrides();
  MapOverrides.loaded = true;
  return MapOverrides.data;
}

export async function saveMapOverrides(data) {
  const payload = normalizeOverrides(data || MapOverrides.data);
  payload.updatedAt = new Date().toISOString();
  const bodyStr = JSON.stringify(payload, null, 2);
  try {
    const resp = await fetch('/api/map-overrides', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: bodyStr
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const info = await resp.json();
    if (!info || !info.ok) throw new Error(info?.error || 'Respuesta inválida');
    MapOverrides.data = payload;
    MapOverrides.serverReady = true;
    return { ok: true, relPath: info.relPath || 'map_overrides.json', backup: info.backup || '', fallback: false };
  } catch (err) {
    /* Fallback: descarga del JSON si el servidor no tiene /api/map-overrides */
    try {
      const blob = new Blob([bodyStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'map_overrides.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (_) {}
    MapOverrides.data = payload;
    return { ok: false, error: String(err?.message || err), fallback: true };
  }
}

/* ---------- PRNG determinista (Mulberry32) para IDs estables de casas/árboles/rocas ---------- */
export function createSeededRng(seed = 1337) {
  let a = seed >>> 0;
  const next = () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    rnd: (min, max) => min + next() * (max - min),
    pick: arr => arr[(next() * arr.length) | 0]
  };
}

/* ---------- Geometría editable de calles (Spline / Fillet / Recta / Corte / Rotonda) ---------- */
function sampleCatmullRom2D(ctrlPts, segsPerSpan = 8, closed = false) {
  const n = ctrlPts.length;
  if (n < 2) return ctrlPts.map(p => ({ x: p[0], z: p[1], y: 0 }));
  const out = [];
  const spans = closed ? n : n - 1;
  const get = i => {
    if (closed) return ctrlPts[((i % n) + n) % n];
    return ctrlPts[Math.max(0, Math.min(n - 1, i))];
  };
  for (let i = 0; i < spans; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const steps = Math.max(2, segsPerSpan | 0);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (
        (2 * p1[0]) +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
      );
      const z = 0.5 * (
        (2 * p1[1]) +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
      );
      out.push({ x, z, y: 0 });
    }
  }
  const endPt = closed ? ctrlPts[0] : ctrlPts[n - 1];
  out.push({ x: endPt[0], z: endPt[1], y: 0 });
  return out;
}

function subdividePolyline2D(poly, maxStep = 6.5) {
  if (poly.length < 2) return poly.map(p => ({ x: p[0], z: p[1], y: 0 }));
  const out = [{ x: poly[0][0], z: poly[0][1], y: 0 }];
  for (let i = 1; i < poly.length; i++) {
    const ax = poly[i - 1][0], az = poly[i - 1][1];
    const bx = poly[i][0], bz = poly[i][1];
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 1e-4) continue;
    const steps = Math.max(1, Math.ceil(dist / maxStep));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, y: 0 });
    }
  }
  return out;
}

export function roundPolyline2D(ctrlPts, defaultRadius = 0, cornerRadii = {}, closed = false) {
  const n = ctrlPts.length;
  if (n < 2) return ctrlPts.slice();
  if (n === 2) return closed ? [ctrlPts[0], ctrlPts[1], ctrlPts[0]] : ctrlPts.slice();

  const out = [];
  const startIdx = closed ? 0 : 1;
  const endIdx = closed ? n - 1 : n - 2;

  if (!closed) out.push([ctrlPts[0][0], ctrlPts[0][1]]);

  for (let i = startIdx; i <= endIdx; i++) {
    const prev = ctrlPts[(i - 1 + n) % n];
    const curr = ctrlPts[i];
    const next = ctrlPts[(i + 1) % n];

    const rawR = cornerRadii && cornerRadii[i] != null ? +cornerRadii[i] : +defaultRadius;
    const r = Number.isFinite(rawR) && rawR > 0.15 ? rawR : 0;

    const v1x = prev[0] - curr[0], v1z = prev[1] - curr[1];
    const v2x = next[0] - curr[0], v2z = next[1] - curr[1];
    const len1 = Math.hypot(v1x, v1z);
    const len2 = Math.hypot(v2x, v2z);

    if (r <= 0.15 || len1 < 0.4 || len2 < 0.4) {
      out.push([curr[0], curr[1]]);
      continue;
    }

    const u1x = v1x / len1, u1z = v1z / len1;
    const u2x = v2x / len2, u2z = v2z / len2;
    const dot = Math.max(-0.999, Math.min(0.999, u1x * u2x + u1z * u2z));
    const angle = Math.acos(dot);
    if (angle < 0.08 || angle > Math.PI - 0.05) {
      out.push([curr[0], curr[1]]);
      continue;
    }

    const halfAng = angle * 0.5;
    const tanHalf = Math.tan(halfAng);
    let tangentDist = r / tanHalf;
    const maxTangent = Math.min(len1, len2) * 0.46;
    let effR = r;
    if (tangentDist > maxTangent) {
      tangentDist = maxTangent;
      effR = tangentDist * tanHalf;
    }
    if (effR < 0.15) {
      out.push([curr[0], curr[1]]);
      continue;
    }

    const pStartX = curr[0] + u1x * tangentDist;
    const pStartZ = curr[1] + u1z * tangentDist;
    const pEndX = curr[0] + u2x * tangentDist;
    const pEndZ = curr[1] + u2z * tangentDist;

    let bx = u1x + u2x, bz = u1z + u2z;
    const bLen = Math.hypot(bx, bz);
    if (bLen < 1e-5) {
      out.push([curr[0], curr[1]]);
      continue;
    }
    bx /= bLen;
    bz /= bLen;
    const centerDist = effR / Math.sin(halfAng);
    const cx = curr[0] + bx * centerDist;
    const cz = curr[1] + bz * centerDist;

    const a0 = Math.atan2(pStartZ - cz, pStartX - cx);
    let a1 = Math.atan2(pEndZ - cz, pEndX - cx);
    let da = a1 - a0;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;

    const arcSteps = Math.max(4, Math.min(20, Math.ceil((Math.abs(da) * effR) / 1.4)));
    for (let s = 0; s <= arcSteps; s++) {
      const ang = a0 + (da * s) / arcSteps;
      out.push([cx + Math.cos(ang) * effR, cz + Math.sin(ang) * effR]);
    }
  }

  if (!closed) {
    out.push([ctrlPts[n - 1][0], ctrlPts[n - 1][1]]);
  } else if (out.length > 0) {
    out.push([out[0][0], out[0][1]]);
  }
  return out;
}

export function sampleEditableRoute(rt, safePts = null) {
  const pts = safePts || rt.pts || [];
  if (pts.length < 2) return pts.map(p => ({ x: p[0], z: p[1], y: 0 }));

  const hasPerCorner = rt.cornerRadii && Object.values(rt.cornerRadii).some(v => +v > 0.15);
  const mode = rt.curveMode || (hasPerCorner || (rt.defaultCornerRadius > 0.15) ? 'fillet' : 'spline');

  if (mode === 'straight') {
    const base = rt.closed ? pts.concat([pts[0]]) : pts;
    return subdividePolyline2D(base, 6.0);
  }
  if (mode === 'fillet') {
    const rounded = roundPolyline2D(pts, rt.defaultCornerRadius || 0, rt.cornerRadii || {}, !!rt.closed);
    return subdividePolyline2D(rounded, 5.5);
  }
  return sampleCatmullRom2D(pts, rt.segs || 8, !!rt.closed);
}

export function makeRoundaboutPoints(cx, cz, radius = 14, count = 16) {
  const pts = [];
  const r = Math.max(6, radius);
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2;
    pts.push([round2(cx + Math.cos(ang) * r), round2(cz + Math.sin(ang) * r)]);
  }
  return pts;
}

export function projectPointToPolyline(x, z, pts, closed = false) {
  const n = pts.length;
  const segCount = closed ? n : n - 1;
  let best = { segIdx: 0, t: 0, x: pts[0][0], z: pts[0][1], dist: Infinity, arcLen: 0 };
  let acc = 0;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const lenSq = dx * dx + dz * dz;
    const len = Math.sqrt(lenSq);
    let t = lenSq > 1e-6 ? ((x - a[0]) * dx + (z - a[1]) * dz) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const px = a[0] + dx * t;
    const pz = a[1] + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.dist) {
      best = { segIdx: i, t, x: px, z: pz, dist: d, arcLen: acc + len * t };
    }
    acc += len;
  }
  return best;
}

export function splitRouteAtProjection(rt, proj, makeUniqueNameFn) {
  const pts = (rt.pts || []).map(p => [round2(p[0]), round2(p[1])]);
  if (pts.length < 2) return null;

  const splitPt = [round2(proj.x), round2(proj.z)];

  if (rt.closed) {
    /* Abrir un anillo cerrado justo en el punto de corte */
    const n = pts.length;
    const idxAfter = (proj.segIdx + 1) % n;
    const opened = [splitPt];
    for (let k = 0; k < n; k++) {
      opened.push(pts[(idxAfter + k) % n]);
    }
    opened.push(splitPt);
    return [{
      ...deepClone(rt),
      closed: false,
      pts: opened,
      cornerRadii: {}
    }];
  }

  const seg = proj.segIdx;
  const ptsA = pts.slice(0, seg + 1);
  if (Math.hypot(splitPt[0] - ptsA[ptsA.length - 1][0], splitPt[1] - ptsA[ptsA.length - 1][1]) > 0.35) {
    ptsA.push(splitPt);
  }
  const ptsB = [];
  if (Math.hypot(splitPt[0] - pts[seg + 1][0], splitPt[1] - pts[seg + 1][1]) > 0.35) {
    ptsB.push(splitPt);
  }
  for (let i = seg + 1; i < pts.length; i++) ptsB.push(pts[i]);

  if (ptsA.length < 2 || ptsB.length < 2) return null;

  const oldRadii = rt.cornerRadii || {};
  const radiiA = {};
  const radiiB = {};
  for (const [kStr, val] of Object.entries(oldRadii)) {
    const k = parseInt(kStr, 10);
    if (k < seg + 1) radiiA[k] = val;
    else {
      const shifted = k - seg;
      if (shifted > 0 && shifted < ptsB.length - 1) radiiB[shifted] = val;
    }
  }

  const partA = {
    ...deepClone(rt),
    pts: ptsA,
    cornerRadii: radiiA
  };
  const partB = {
    ...deepClone(rt),
    name: makeUniqueNameFn ? makeUniqueNameFn(rt.name + '_b') : (rt.name + '_b'),
    pts: ptsB,
    cornerRadii: radiiB
  };
  return [partA, partB];
}

export function cutMiddleOfRoute(rt, proj1, proj2, makeUniqueNameFn) {
  if (rt.closed) {
    /* Para anillo cerrado: abrir en proj1 y cortar hasta proj2 */
    const pts = (rt.pts || []).map(p => [round2(p[0]), round2(p[1])]);
    const n = pts.length;
    let pA = proj1, pB = proj2;
    if (pA.arcLen > pB.arcLen) { const tmp = pA; pA = pB; pB = tmp; }
    /* Conservar el arco largo desde pB -> fin -> inicio -> pA */
    const keep = [[round2(pB.x), round2(pB.z)]];
    let idx = (pB.segIdx + 1) % n;
    let safety = 0;
    while (idx !== ((pA.segIdx + 1) % n) && safety++ < n + 2) {
      keep.push(pts[idx]);
      idx = (idx + 1) % n;
    }
    keep.push([round2(pA.x), round2(pA.z)]);
    if (keep.length < 2) return null;
    return [{ ...deepClone(rt), closed: false, pts: keep, cornerRadii: {} }];
  }

  let p1 = proj1, p2 = proj2;
  if (p1.arcLen > p2.arcLen) { const tmp = p1; p1 = p2; p2 = tmp; }
  const pts = (rt.pts || []).map(p => [round2(p[0]), round2(p[1])]);

  const ptsA = pts.slice(0, p1.segIdx + 1);
  const sp1 = [round2(p1.x), round2(p1.z)];
  if (Math.hypot(sp1[0] - ptsA[ptsA.length - 1][0], sp1[1] - ptsA[ptsA.length - 1][1]) > 0.35) ptsA.push(sp1);

  const sp2 = [round2(p2.x), round2(p2.z)];
  const ptsB = [];
  if (p2.segIdx + 1 < pts.length) {
    if (Math.hypot(sp2[0] - pts[p2.segIdx + 1][0], sp2[1] - pts[p2.segIdx + 1][1]) > 0.35) ptsB.push(sp2);
    for (let i = p2.segIdx + 1; i < pts.length; i++) ptsB.push(pts[i]);
  }

  const results = [];
  if (ptsA.length >= 2) {
    results.push({ ...deepClone(rt), pts: ptsA, cornerRadii: {} });
  }
  if (ptsB.length >= 2) {
    results.push({
      ...deepClone(rt),
      name: results.length ? (makeUniqueNameFn ? makeUniqueNameFn(rt.name + '_tramo2') : (rt.name + '_tramo2')) : rt.name,
      pts: ptsB,
      cornerRadii: {}
    });
  }
  return results.length ? results : null;
}

/* ---------- Geometría y Física de Bases de Cemento ---------- */
export function getBaseRawCornersWorld(base) {
  if (base.shape === 'poly' && Array.isArray(base.pts) && base.pts.length >= 3) {
    return base.pts.map(p => [round2(p[0]), round2(p[1])]);
  }
  const hw = (base.width || 20) * 0.5;
  const hd = (base.depth || 16) * 0.5;
  const cos = Math.cos(base.rotY || 0);
  const sin = Math.sin(base.rotY || 0);
  const local = [
    [-hw, -hd],
    [ hw, -hd],
    [ hw,  hd],
    [-hw,  hd]
  ];
  return local.map(([lx, lz]) => [
    round2(base.x + lx * cos + lz * sin),
    round2(base.z - lx * sin + lz * cos)
  ]);
}

export function getBaseCentroidAndBounds(base) {
  const pts = getBaseRawCornersWorld(base);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let sx = 0, sz = 0;
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0], pz = pts[i][1];
    sx += px; sz += pz;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (pz < minZ) minZ = pz;
    if (pz > maxZ) maxZ = pz;
  }
  const n = pts.length || 1;
  return {
    cx: base.shape === 'poly' ? sx / n : base.x,
    cz: base.shape === 'poly' ? sz / n : base.z,
    minX, maxX, minZ, maxZ,
    spanW: Math.max(2, maxX - minX),
    spanD: Math.max(2, maxZ - minZ)
  };
}

export function computePolygonArea2D(pts) {
  if (!pts || pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    sum += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(sum * 0.5);
}

export function pointInPolygon2D(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const hit = ((zi > pz) !== (zj > pz)) && (px < ((xj - xi) * (pz - zi)) / ((zj - zi) || 1e-9) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

export function signedDistToPoly2D(px, pz, poly) {
  let minD2 = Infinity;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = poly[j][0], az = poly[j][1];
    const bx = poly[i][0], bz = poly[i][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 1e-8 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const cx = ax + dx * t, cz = az + dz * t;
    const d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
    if (d2 < minD2) minD2 = d2;
  }
  const d = Math.sqrt(minD2);
  return pointInPolygon2D(px, pz, poly) ? -d : d;
}

export function signedDistToBase2D(px, pz, base) {
  if (base.shape === 'poly' && base.pts && base.pts.length >= 3) {
    return signedDistToPoly2D(px, pz, base.pts);
  }
  const dx = px - base.x;
  const dz = pz - base.z;
  const cos = Math.cos(base.rotY || 0);
  const sin = Math.sin(base.rotY || 0);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const hx = (base.width || 20) * 0.5;
  const hz = (base.depth || 16) * 0.5;
  const r = Math.min(base.cornerRadius || 0, Math.min(hx, hz) * 0.9);
  const qx = Math.abs(lx) - (hx - r);
  const qz = Math.abs(lz) - (hz - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

/* Orientación de frente en convención brújula de GTA Casabó:
   0° = Norte (-Z), 90° = Este (+X), 180° = Sur (+Z), 270° = Oeste (-X) */
export function frontAngleInfo(base) {
  const worldRad = base.shape === 'poly'
    ? (base.frontDir || 0)
    : ((base.frontDir || 0) - (base.rotY || 0));
  const fx = Math.sin(worldRad);
  const fz = -Math.cos(worldRad);
  let deg = Math.round(((worldRad * 180) / Math.PI) % 360);
  if (deg < 0) deg += 360;
  const dirs = ['Norte (-Z)', 'Noreste (+X,-Z)', 'Este (+X)', 'Sureste (+X,+Z)', 'Sur (+Z)', 'Suroeste (-X,+Z)', 'Oeste (-X)', 'Noroeste (-X,-Z)'];
  const cardinal = dirs[Math.round(deg / 45) % 8];
  return {
    rad: worldRad,
    deg,
    vector: [round2(fx), round2(fz)],
    cardinal
  };
}

export function findNearestRoad(x, z, mapRoutes) {
  if (!Array.isArray(mapRoutes) || !mapRoutes.length) return null;
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < mapRoutes.length; i++) {
    const rt = mapRoutes[i];
    const pts = rt.pts;
    if (!pts || pts.length < 2) continue;
    for (let j = 0; j < pts.length - 1; j++) {
      const ax = pts[j][0], az = pts[j][1];
      const bx = pts[j + 1][0], bz = pts[j + 1][1];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 1e-6 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestD) {
        bestD = d;
        best = { name: rt.name, dist: round2(d), point: [round2(px), round2(pz)] };
      }
    }
  }
  return best;
}

export function enrichOverridesForAntigravity(overrides, mapRoutes, getTerrainHeightFn) {
  if (!overrides || !Array.isArray(overrides.bases)) return overrides;
  overrides.updatedAt = new Date().toISOString();
  for (let i = 0; i < overrides.bases.length; i++) {
    const b = overrides.bases[i];
    const cb = getBaseCentroidAndBounds(b);
    if (b.shape === 'poly') {
      b.x = round2(cb.cx);
      b.z = round2(cb.cz);
      b.width = round2(cb.spanW);
      b.depth = round2(cb.spanD);
    } else {
      b.x = round2(b.x);
      b.z = round2(b.z);
      b.width = round2(b.width);
      b.depth = round2(b.depth);
    }
    const groundY = getTerrainHeightFn ? getTerrainHeightFn(b.x, b.z) : (b.y || 0);
    if (b.autoY !== false) {
      b.y = round2(Math.max(0.8, groundY) + (b.yOffset || 0));
    } else {
      b.y = round2(b.y);
    }
    const corners = getBaseRawCornersWorld(b);
    b.cornersWorld = corners;
    b.areaM2 = round2(b.shape === 'poly' ? computePolygonArea2D(corners) : (b.width * b.depth));
    const fi = frontAngleInfo(b);
    b.frontAngleDeg = fi.deg;
    b.frontCardinal = fi.cardinal;
    b.frontVector = fi.vector;
    b.nearestRoad = findNearestRoad(b.x, b.z, mapRoutes);
  }
  return overrides;
}

export function buildAntigravityReferenceText(basesInput) {
  const list = Array.isArray(basesInput) ? basesInput : [basesInput].filter(Boolean);
  if (!list.length) return 'No hay bases de cemento seleccionadas.';
  const lines = [
    '=== REFERENCIA DE BASES DE CEMENTO (map_overrides.json) ==='
  ];
  for (const b of list) {
    const fi = frontAngleInfo(b);
    const roadTxt = b.nearestRoad
      ? `${b.nearestRoad.name} (a ${b.nearestRoad.dist} m, punto [${b.nearestRoad.point[0]}, ${b.nearestRoad.point[1]}])`
      : 'sin dato';
    lines.push('');
    lines.push(`• Etiqueta: "${b.label}" (ID: ${b.id} · Estado: ${b.status.toUpperCase()} · Categoría: ${b.category})`);
    lines.push(`  Centro: X=${round2(b.x)}, Y=${round2(b.y)}, Z=${round2(b.z)} · Forma: ${b.shape === 'poly' ? 'Polígono (' + (b.pts?.length || 0) + ' vértices)' : `Rectángulo ${round2(b.width)}m × ${round2(b.depth)}m`}`);
    lines.push(`  Rotación base: ${Math.round(((b.rotY || 0) * 180) / Math.PI)}° · FRENTE / ENTRADA mira hacia: ${fi.cardinal} (${fi.deg}°, vector [${fi.vector[0]}, ${fi.vector[1]}])`);
    lines.push(`  Calle más cercana: ${roadTxt}`);
    if (b.cornersWorld && b.cornersWorld.length) {
      lines.push(`  Vértices mundo [X,Z]: ${b.cornersWorld.map(p => `[${p[0]}, ${p[1]}]`).join(', ')}`);
    }
    if (b.notes) {
      lines.push(`  Instrucción / Nota: ${b.notes}`);
    }
    if (b.screenshot) {
      lines.push(`  Captura de referencia: ${b.screenshot}`);
    }
  }
  lines.push('');
  lines.push('(Todos los datos completos están guardados en map_overrides.json en la raíz del proyecto.)');
  return lines.join('\n');
}

/* ---------- Texturas procedurales y construcción 3D de Bases de Cemento ---------- */
let _concreteTex = null;
function getConcreteTexture() {
  if (_concreteTex) return _concreteTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#adb2b8';
  g.fillRect(0, 0, 256, 256);
  const rng = createSeededRng(90210);
  for (let i = 0; i < 1800; i++) {
    const v = 148 + ((rng.next() * 48) | 0);
    g.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    g.fillRect(rng.next() * 256, rng.next() * 256, 2 + rng.next() * 3, 2 + rng.next() * 3);
  }
  /* Juntas de dilatación de losa de hormigón */
  g.strokeStyle = 'rgba(65,70,78,0.38)';
  g.lineWidth = 2;
  for (let p = 0; p < 256; p += 64) {
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.18, 0.18);
  _concreteTex = markShared(tex);
  return _concreteTex;
}

function makeSlabDecalTexture(base, isVisorMode) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 512);

  const accent = base.accentColor || '#f0c850';
  const isDone = base.status === 'listo';

  /* Borde pintado estilo obra / demarcación */
  g.strokeStyle = accent;
  g.lineWidth = 14;
  g.setLineDash(base.visibleInGame ? [] : [24, 16]);
  g.strokeRect(18, 18, 476, 476);
  g.setLineDash([]);

  /* Esquinas reforzadas */
  g.fillStyle = accent;
  const cs = 34;
  g.fillRect(10, 10, cs, 10); g.fillRect(10, 10, 10, cs);
  g.fillRect(502 - cs, 10, cs, 10); g.fillRect(492, 10, 10, cs);
  g.fillRect(10, 492, cs, 10); g.fillRect(10, 502 - cs, 10, cs);
  g.fillRect(502 - cs, 492, cs, 10); g.fillRect(492, 502 - cs, 10, cs);

  /* Flecha gigante de FRENTE / ENTRADA (en el canvas, arriba = -Z local si frontDir = 0) */
  g.save();
  g.translate(256, 256);
  g.rotate(base.frontDir || 0);
  /* Cuerpo de flecha apuntando hacia arriba (Y negativa en canvas = -Z en plano XZ) */
  g.fillStyle = isDone ? '#67b357' : '#f0c850';
  g.strokeStyle = '#11161f';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(0, -214);
  g.lineTo(54, -142);
  g.lineTo(22, -142);
  g.lineTo(22, -88);
  g.lineTo(-22, -88);
  g.lineTo(-22, -142);
  g.lineTo(-54, -142);
  g.closePath();
  g.fill();
  g.stroke();

  g.font = '900 32px "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#090d14';
  g.lineWidth = 7;
  g.strokeText('FRENTE', 0, -56);
  g.fillText('FRENTE', 0, -56);
  g.restore();

  /* Texto central pintado sobre el hormigón */
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const title = String(base.label || 'BASE').toUpperCase().slice(0, 26);
  g.font = '900 50px "Segoe UI", Arial Black, sans-serif';
  g.strokeStyle = 'rgba(10,14,20,0.88)';
  g.lineWidth = 10;
  g.strokeText(title, 256, 286, 440);
  g.fillStyle = '#ffffff';
  g.fillText(title, 256, 286, 440);

  const dims = base.shape === 'poly'
    ? `POLÍGONO (${(base.pts || []).length} PTS) · ~${Math.round(base.areaM2 || computePolygonArea2D(base.pts || []))} m²`
    : `${round2(base.width)}m × ${round2(base.depth)}m`;
  g.font = '700 28px monospace';
  g.lineWidth = 6;
  g.strokeText(dims, 256, 344, 430);
  g.fillStyle = accent;
  g.fillText(dims, 256, 344, 430);

  if (isVisorMode && !base.visibleInGame) {
    g.font = '800 24px "Segoe UI", sans-serif';
    g.strokeText('SOLO REFERENCIA VISOR', 256, 405, 430);
    g.fillStyle = '#ff8a80';
    g.fillText('SOLO REFERENCIA VISOR', 256, 405, 430);
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBaseBillboardSprite(base) {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 172;
  const g = c.getContext('2d');
  const accent = base.accentColor || '#f0c850';
  const isDone = base.status === 'listo';

  g.fillStyle = 'rgba(10,14,22,0.88)';
  g.fillRect(6, 6, 628, 160);
  g.strokeStyle = accent;
  g.lineWidth = 6;
  g.strokeRect(6, 6, 628, 160);

  /* Badge de estado */
  g.fillStyle = isDone ? '#2e7d32' : '#d98218';
  g.fillRect(22, 20, 152, 34);
  g.fillStyle = '#ffffff';
  g.font = '800 21px "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(isDone ? '✓ LISTO' : '● PENDIENTE', 98, 37);

  /* Categoría + ID */
  g.textAlign = 'left';
  g.fillStyle = '#c8d4e6';
  g.font = '700 21px monospace';
  const catLabel = BASE_CATEGORIES[base.category]?.label || base.category;
  const visTxt = base.visibleInGame ? '' : ' · [OCULTA EN JUEGO]';
  g.fillText(`${catLabel.toUpperCase()} · ${base.id}${visTxt}`, 190, 38);

  /* Título principal */
  g.fillStyle = '#ffffff';
  g.font = '900 44px "Segoe UI", sans-serif';
  g.fillText(String(base.label || 'BASE').slice(0, 26), 22, 92, 596);

  /* Línea inferior: dimensiones + nota */
  const fi = frontAngleInfo(base);
  const metaLine = `${round2(base.width)}×${round2(base.depth)}m · Frente: ${fi.cardinal.split(' ')[0]}${base.notes ? ' · ' + base.notes : ''}`;
  g.fillStyle = accent;
  g.font = '600 22px "Segoe UI", sans-serif';
  g.fillText(metaLine.slice(0, 56), 22, 138, 596);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false });
  const sp = new THREE.Sprite(mat);
  sp.renderOrder = 15;
  return sp;
}

export function buildConcreteBaseGroup(base, isVisorMode, getTerrainHeightFn) {
  if (!isVisorMode && !base.visibleInGame) return null;

  const grp = new THREE.Group();
  grp.userData.baseId = base.id;
  grp.userData.isConcreteBase = true;

  const cb = getBaseCentroidAndBounds(base);
  const cx = base.shape === 'poly' ? cb.cx : base.x;
  const cz = base.shape === 'poly' ? cb.cz : base.z;
  const groundY = getTerrainHeightFn ? getTerrainHeightFn(cx, cz) : (base.y || 0);
  const baseY = base.autoY !== false ? (Math.max(0.8, groundY) + (base.yOffset || 0)) : base.y;
  const slabH = Math.max(0.12, base.height || 0.35);
  const skirtDepth = 9.0;

  /* Construir contorno 2D local alrededor de (cx, cz) */
  let local2D;
  if (base.shape === 'poly' && base.pts && base.pts.length >= 3) {
    const rel = base.pts.map(p => [p[0] - cx, p[1] - cz]);
    local2D = roundPolyline2D(rel, base.cornerRadius || 0, base.cornerRadii || {}, true);
    if (local2D.length > 1) local2D.pop(); /* Quitar cierre duplicado para THREE.Shape */
  } else {
    const hw = (base.width || 20) * 0.5;
    const hd = (base.depth || 16) * 0.5;
    const rectPts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    local2D = roundPolyline2D(rectPts, base.cornerRadius || 0, {}, true);
    if (local2D.length > 1) local2D.pop();
  }

  /* Shape en plano XY que luego rotamos X +90° => (x, y_shape) -> (x, 0, y_shape) */
  const shape = new THREE.Shape();
  if (local2D.length >= 3) {
    shape.moveTo(local2D[0][0], local2D[0][1]);
    for (let i = 1; i < local2D.length; i++) shape.lineTo(local2D[i][0], local2D[i][1]);
    shape.closePath();
  }

  const extrudeH = slabH + skirtDepth;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: extrudeH, bevelEnabled: false });
  /* RotateX(+PI/2) mapea (x, y, z_ext) -> (x, -z_ext, y). Por eso ponemos top en y = baseY + slabH! */
  geo.rotateX(Math.PI / 2);

  const slabColor = new THREE.Color(base.color || '#a6abb3');
  const ghostMode = isVisorMode && !base.visibleInGame;
  const slabMat = new THREE.MeshLambertMaterial({
    map: getConcreteTexture(),
    color: slabColor,
    transparent: ghostMode,
    opacity: ghostMode ? 0.58 : 1.0
  });
  const slabMesh = new THREE.Mesh(geo, slabMat);
  slabMesh.position.set(0, slabH, 0);
  slabMesh.castShadow = !ghostMode;
  slabMesh.receiveShadow = true;
  slabMesh.userData.baseId = base.id;
  slabMesh.userData.isConcreteBase = true;
  grp.add(slabMesh);

  /* Borde perimetral coloreado en el filo superior */
  if (local2D.length >= 3) {
    const linePts = local2D.map(p => new THREE.Vector3(p[0], slabH + 0.05, p[1]));
    linePts.push(linePts[0].clone());
    const borderGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const borderMat = new THREE.LineBasicMaterial({ color: base.accentColor || '#f0c850' });
    const borderLine = new THREE.Line(borderGeo, borderMat);
    grp.add(borderLine);
  }

  /* Calcomanía pintada sobre la losa (etiqueta + flecha de FRENTE) */
  const decalW = base.shape === 'poly' ? Math.max(4, cb.spanW * 0.72) : Math.max(2, base.width - 0.4);
  const decalD = base.shape === 'poly' ? Math.max(4, cb.spanD * 0.72) : Math.max(2, base.depth - 0.4);
  const decalTex = makeSlabDecalTexture(base, isVisorMode);
  const decalGeo = new THREE.PlaneGeometry(decalW, decalD);
  decalGeo.rotateX(-Math.PI / 2);
  const decalMat = new THREE.MeshBasicMaterial({
    map: decalTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const decalMesh = new THREE.Mesh(decalGeo, decalMat);
  decalMesh.position.set(0, slabH + 0.03, 0);
  decalMesh.renderOrder = 3;
  decalMesh.userData.baseId = base.id;
  decalMesh.userData.isConcreteBase = true;
  grp.add(decalMesh);

  /* Flecha 3D sobresaliente en el borde del FRENTE para verlo incluso de costado */
  const fRad = base.frontDir || 0;
  const fDist = (base.shape === 'poly' ? Math.min(cb.spanW, cb.spanD) : Math.min(base.width, base.depth)) * 0.5 + 1.8;
  const coneGeo = new THREE.ConeGeometry(1.15, 2.8, 4);
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({ color: base.status === 'listo' ? 0x67b357 : 0xf0c850 });
  const frontCone = new THREE.Mesh(coneGeo, coneMat);
  frontCone.position.set(Math.sin(fRad) * fDist, slabH + 0.55, -Math.cos(fRad) * fDist);
  frontCone.rotation.y = -fRad;
  frontCone.userData.baseId = base.id;
  grp.add(frontCone);

  /* Cartel 3D flotante visible desde lejos */
  const billboard = makeBaseBillboardSprite(base);
  const scaleFactor = Math.max(0.75, Math.min(2.2, Math.max(cb.spanW, cb.spanD) / 22));
  billboard.scale.set(17 * scaleFactor, 4.6 * scaleFactor, 1);
  billboard.position.set(0, slabH + 4.8 + scaleFactor * 1.6, 0);
  billboard.userData.baseId = base.id;
  billboard.userData.isBaseBillboard = true;
  grp.add(billboard);

  grp.position.set(cx, baseY, cz);
  grp.rotation.y = base.shape === 'poly' ? 0 : (base.rotY || 0);
  grp.userData.computedY = baseY;
  return grp;
}
