/* ===== src/viceParking.js — Estacionamiento Vice City (4 plantas, rampas zig-zag, Stunt Jump, barreras y neón) ===== */
import { GameState } from './state.js';
import { isShared, disposeMaterial, MATERIAL_TEXTURE_KEYS } from './graphics.js';

export const VICE_PARKING_CONFIG = {
  id: 'landmark_vice_parking',
  glb: 'assets/models/estacionamiento_vice.glb',
  x: 558.0,
  z: -198.0,
  baseY: 1.31,
  halfW: 32.0,
  halfD: 19.0,
  floorH: 4.2,
  levels: [0.0, 4.2, 8.4, 12.6],
  // Ramp X bounds & Z bays (Three.js Y-up coords: z = -BlenderY)
  rampX0: -18.0,
  rampX1: 18.0,
  northZ0: -18.6,
  northZ1: -9.4,
  southZ0: 9.4,
  southZ1: 18.6,
  // Stunt jump ramp on ROOF SW corner (launching -X West)
  stuntX0: -31.8,
  stuntX1: -22.2,
  stuntZ0: 10.4,
  stuntZ1: 16.6,
  stuntRise: 2.55,
};

/* Plazas dispersas por las 4 plantas para los autos de la ex-dealership y cancha azul */
export const VICE_PARKING_SPAWNS = {
  // P1 (Planta Baja, ly=0.0): Mercedes G-Class / Yukon en fila Sur-Este
  yk: {
    x: VICE_PARKING_CONFIG.x + 15.0,
    z: VICE_PARKING_CONFIG.z + 15.6,
    y: VICE_PARKING_CONFIG.baseY + 0.0,
    a: Math.PI,
    floor: 'P1'
  },
  // P1 (Planta Baja, ly=0.0): Mercedes-Benz SL R129 Rosa en plaza central-Este Sur mirando a la entrada
  sl_r129: {
    x: VICE_PARKING_CONFIG.x + 13.5,
    z: VICE_PARKING_CONFIG.z + 6.75,
    y: VICE_PARKING_CONFIG.baseY + 0.0,
    a: 0,
    floor: 'P1'
  },
  // P1 (Planta Baja, ly=0.0): Supermoto 450 Negro Mate cerca de la entrada Sur-Oeste
  supermoto: {
    x: VICE_PARKING_CONFIG.x - 13.5,
    z: VICE_PARKING_CONFIG.z + 14.5,
    y: VICE_PARKING_CONFIG.baseY + 0.0,
    a: 0.45,
    floor: 'P1'
  },
  // P2 (Piso 1, ly=4.2): Suzuki GSX-R Rosa en plaza central-Oeste Norte
  gsxr: {
    x: VICE_PARKING_CONFIG.x - 13.5,
    z: VICE_PARKING_CONFIG.z - 6.75,
    y: VICE_PARKING_CONFIG.baseY + 4.2,
    a: 0,
    floor: 'P2'
  },
  // P2 (Piso 1, ly=4.2): Lamborghini en pared Este mirando al Oeste
  lambo: {
    x: VICE_PARKING_CONFIG.x + 28.6,
    z: VICE_PARKING_CONFIG.z + 1.4,
    y: VICE_PARKING_CONFIG.baseY + 4.2,
    a: -Math.PI / 2,
    floor: 'P2'
  },
  // P3 (Piso 2, ly=8.4): BMW M1 Baroque Damask en plaza central-Este Sur
  bmw_m1: {
    x: VICE_PARKING_CONFIG.x + 13.5,
    z: VICE_PARKING_CONFIG.z + 6.75,
    y: VICE_PARKING_CONFIG.baseY + 8.4,
    a: Math.PI,
    floor: 'P3'
  },
  // ROOF (Azotea, ly=12.6): Lamborghini Huracán alineado en la pista del Stunt Jump mirando al Oeste (-X)
  huracan: {
    x: VICE_PARKING_CONFIG.x - 14.5,
    z: VICE_PARKING_CONFIG.z + 13.5,
    y: VICE_PARKING_CONFIG.baseY + 12.6,
    a: -Math.PI / 2,
    floor: 'ROOF'
  }
};

const _cfg = VICE_PARKING_CONFIG;
let _active = false;
let _baseY = _cfg.baseY;
let _colliders3D = []; // [minX, minZ, maxX, maxZ, minY, maxY] in local garage space
let _emissiveMats = []; // { mat, baseIntensity, isNeon }

/* Construye la tabla de colisiones 3D con cotas Y exactas para cada planta */
function buildColliders3D() {
  const cols = [];
  const add = (x0, z0, x1, z1, y0, y1) => {
    cols.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y0, y1]);
  };
  const wt = 0.40;
  const xMin = -32.0, xMax = 32.0;
  const zMin = -19.0, zMax = 19.0; // -Z = North, +Z = South (Entrance!)
  const rx0 = _cfg.rampX0, rx1 = _cfg.rampX1;
  const n0 = _cfg.northZ0, n1 = _cfg.northZ1;
  const s0 = _cfg.southZ0, s1 = _cfg.southZ1;

  for (let li = 0; li < _cfg.levels.length; li++) {
    const y0 = _cfg.levels[li];
    const h = li === 0 ? 1.05 : 1.15;
    const y1 = y0 + h;

    // South perimeter (+Z): P1 has grand open IN/OUT entrance X = [-9..+9]
    if (li === 0) {
      add(xMin, zMax - wt, -9.0, zMax, y0, y1);
      add(9.0, zMax - wt, xMax, zMax, y0, y1);
      // Portal jamb piers flanking entrance (exact Blender footprint: x=±8.8..±9.8, z=18.55..19.35)
      add(-9.8, zMax - 0.45, -8.8, zMax + 0.35, y0, y0 + 3.8);
      add(8.8, zMax - 0.45, 9.8, zMax + 0.35, y0, y0 + 3.8);
      // Central entrance divider pier (exact Blender footprint: x=-0.82..0.82, z=18.00..19.30)
      add(-0.82, zMax - 1.0, 0.82, zMax + 0.30, y0, y0 + 3.85);
      // Ticket kiosks (Kiosk_In / Kiosk_Out at x=±0.85, z=19.25)
      add(-1.17, zMax - 0.10, 1.17, zMax + 0.60, y0, y0 + 1.28);
    } else {
      add(xMin, zMax - wt, xMax, zMax, y0, y1);
    }

    // North perimeter (-Z)
    add(xMin, zMin, xMax, zMin + wt, y0, y1);

    // East perimeter (+X)
    add(xMax - wt, zMin + wt, xMax, zMax - wt, y0, y1);

    // West perimeter (-X): ROOF leaves Stunt Jump mouth Z = [10.0..17.0] completely OPEN!
    if (li === 3) {
      add(xMin, zMin + wt, xMin + wt, 10.0, y0, y1);
      add(xMin, 17.0, xMin + wt, zMax - wt, y0, y1);
    } else {
      add(xMin, zMin + wt, xMin + wt, zMax - wt, y0, y1);
    }
  }

  // Ramp-well safety parapets (match Walls_Exterior in Blender)
  // P2: North cutout (-18..18, -18.6..-9.4)
  add(rx0, n1, rx1, n1 + 0.28, 4.2, 5.5);
  add(rx0 - 0.28, n0, rx0, n1 + 0.28, 4.2, 5.5);
  // P3: South cutout (-18..18, 9.4..18.6)
  add(rx0, s0 - 0.28, rx1, s0, 8.4, 9.7);
  add(rx1, s0 - 0.28, rx1 + 0.28, s1, 8.4, 9.7);
  // P3: North Ramp-3 well
  add(rx0, n1, rx1, n1 + 0.28, 8.4, 9.7);
  add(rx1, n0, rx1 + 0.28, n1 + 0.28, 8.4, 9.7);
  // ROOF: North Ramp-3 cutout
  add(rx0, n1, rx1, n1 + 0.30, 12.6, 14.0);
  add(rx0 - 0.30, n0, rx0, n1 + 0.30, 12.6, 14.0);

  // Ramp 1 & Ramp 2 under-end vertical closure walls (block driving under the low slabs)
  add(rx1 - 0.35, n0, rx1, n1, 0.0, 3.8);    // Under Ramp 1 high end on P1
  add(rx0, s0, rx0 + 0.35, s1, 4.2, 8.0);    // Under Ramp 2 high end on P2

  // Structural interior columns (skip absent P1 center column at X=0; tight to chamfered 0.34m shaft)
  const colXs = [-18.0, -9.0, 0.0, 9.0, 18.0];
  const colZs = [-9.4, -4.45, 4.45, 9.4];
  const ch = 0.31;
  for (let li = 0; li < 3; li++) {
    const y0 = _cfg.levels[li];
    const y1 = y0 + 3.8;
    for (const cx of colXs) {
      for (const cz of colZs) {
        if (li === 0 && cx === 0.0 && (cz === 9.4 || cz === 4.45)) continue;
        add(cx - ch, cz - ch, cx + ch, cz + ch, y0, y1);
      }
    }
  }

  // Ramp inner safety barrier walls (24 fine steps matching exact sloped wall edges)
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const sx0 = rx0 + (rx1 - rx0) * t0;
    const sx1 = rx0 + (rx1 - rx0) * t1;
    // Ramp 1 (North bay, W->E, z = n1 = -9.4 -> Blender inner wall y=9.15..9.50 -> Three z=-9.50..-9.15)
    const r1yBot = 4.2 * t0;
    const r1yTop = 4.2 * t1;
    add(sx0, n1 - 0.10, sx1, n1 + 0.25, r1yBot, r1yTop + 0.95);
    // Ramp 1 enclosed spandrel below ramp down to P1
    if (r1yBot > 0.05) add(sx0, n1 - 0.10, sx1, n1 + 0.25, 0.0, r1yBot);

    // Ramp 2 (South bay, E->W, z = s0 = +9.4 -> Three z=9.15..9.50)
    const r2yBot = 4.2 + 4.2 * (1.0 - t1);
    const r2yTop = 4.2 + 4.2 * (1.0 - t0);
    add(sx0, s0 - 0.25, sx1, s0 + 0.10, r2yBot, r2yTop + 0.95);
    // Ramp 2 enclosed spandrel down to P2
    if (r2yBot > 4.25) add(sx0, s0 - 0.25, sx1, s0 + 0.10, 4.2, r2yBot);

    // Ramp 3 (North bay, W->E, z = n1 = -9.4)
    const r3yBot = 8.4 + 4.2 * t0;
    const r3yTop = 8.4 + 4.2 * t1;
    add(sx0, n1 - 0.10, sx1, n1 + 0.25, r3yBot, r3yTop + 0.95);
  }

  // NE corner stairwell bulkhead (Blender x=29.3..31.6, y=16.4..18.6 -> Three z=-18.6..-16.4)
  add(29.3, -18.6, 31.6, -16.4, 0.0, 15.5);

  return cols;
}

/* Consulta rápida: devuelve la altura de la superficie transitable en (x, z) más cercana por debajo de refY */
export function viceParkingSurfaceY(x, z, refY = null) {
  if (!_active) return null;
  const lx = x - _cfg.x;
  const lz = z - _cfg.z;
  // Pequeña zona de acceso frontal desde Av. Carlos María Ramírez (z = -173.2 -> -179.0)
  if (lx < -32.25 || lx > 32.25 || lz < -19.25 || lz > 19.25) return null;

  // Sin altura de referencia (ej. árboles/utilitarios), devolver planta baja
  if (refY == null || !Number.isFinite(refY)) return _baseY;

  const lyRef = refY - _baseY;
  const maxStepUp = 1.45; // permite subir rampas suaves sin saltar al piso superior (3.8m arriba)
  let best = -Infinity;

  const consider = (sy) => {
    if (sy <= lyRef + maxStepUp && sy > best) best = sy;
  };

  const inRect = (rx0, rx1, rz0, rz1) => lx >= rx0 && lx <= rx1 && lz >= rz0 && lz <= rz1;
  const inNorthWell = inRect(_cfg.rampX0, _cfg.rampX1, _cfg.northZ0, _cfg.northZ1);
  const inSouthWell = inRect(_cfg.rampX0, _cfg.rampX1, _cfg.southZ0, _cfg.southZ1);

  // Deck P1 (siempre sólido)
  consider(0.0);

  // Deck P2 (hueco sobre Rampa 1)
  if (!inNorthWell) consider(4.2);

  // Deck P3 (huecos sobre Rampa 2 y Rampa 3)
  if (!inNorthWell && !inSouthWell) consider(8.4);

  // Deck ROOF (hueco sobre Rampa 3)
  if (!inNorthWell) consider(12.6);

  // Ramp_P1_P2 (Norte, W->E: -18 -> +18)
  if (inRect(_cfg.rampX0 - 0.35, _cfg.rampX1 + 0.35, _cfg.northZ0, _cfg.northZ1)) {
    const t = Math.max(0, Math.min(1, (lx - _cfg.rampX0) / 36.0));
    consider(4.2 * t);
  }

  // Ramp_P2_P3 (Sur, E->W: +18 -> -18)
  if (inRect(_cfg.rampX0 - 0.35, _cfg.rampX1 + 0.35, _cfg.southZ0, _cfg.southZ1)) {
    const t = Math.max(0, Math.min(1, (_cfg.rampX1 - lx) / 36.0));
    consider(4.2 + 4.2 * t);
  }

  // Ramp_P3_ROOF (Norte, W->E: -18 -> +18)
  if (inRect(_cfg.rampX0 - 0.35, _cfg.rampX1 + 0.35, _cfg.northZ0, _cfg.northZ1)) {
    const t = Math.max(0, Math.min(1, (lx - _cfg.rampX0) / 36.0));
    consider(8.4 + 4.2 * t);
  }

  // StuntRamp_Roof (Suroeste azotea, lanza hacia -X Oeste)
  if (inRect(_cfg.stuntX0, _cfg.stuntX1 + 0.2, _cfg.stuntZ0, _cfg.stuntZ1)) {
    const t = Math.max(0, Math.min(1, (_cfg.stuntX1 - lx) / 9.6));
    consider(12.6 + _cfg.stuntRise * t);
  }

  return best > -Infinity ? (_baseY + best) : _baseY;
}

/* Colisión círculo-AABB 3D según la planta actual (body.y) */
export function collideViceParking(o, r) {
  if (!_active || !_colliders3D.length) return false;
  const lx = o.x - _cfg.x;
  const lz = o.z - _cfg.z;
  if (Math.abs(lx) > 34.5 + r || Math.abs(lz) > 22.5 + r) return false;

  const wy = (o.y != null && Number.isFinite(o.y))
    ? o.y
    : ((GameState.P && GameState.P.y != null) ? GameState.P.y : _baseY);
  const ly = wy - _baseY;

  let hitAny = false;
  for (let i = 0; i < _colliders3D.length; i++) {
    const c = _colliders3D[i];
    // Filtrado vertical ajustado: solo colisiona si está a la altura real de ese muro/columna
    if (ly + 0.90 <= c[4] || ly >= c[5] - 0.14) continue;
    const curLx = o.x - _cfg.x;
    const curLz = o.z - _cfg.z;
    const clx = curLx < c[0] ? c[0] : curLx > c[2] ? c[2] : curLx;
    const clz = curLz < c[1] ? c[1] : curLz > c[3] ? c[3] : curLz;
    const dx = curLx - clx;
    const dz = curLz - clz;
    if (dx * dx + dz * dz < r * r) {
      hitAny = true;
      if (dx || dz) {
        const d = Math.hypot(dx, dz) || 1;
        o.x = _cfg.x + clx + (dx / d) * r;
        o.z = _cfg.z + clz + (dz / d) * r;
      } else {
        const dl = curLx - c[0], dr = c[2] - curLx;
        const dt = curLz - c[1], db = c[3] - curLz;
        const mn = Math.min(dl, dr, dt, db);
        if (mn === dl) o.x = _cfg.x + c[0] - r;
        else if (mn === dr) o.x = _cfg.x + c[2] + r;
        else if (mn === dt) o.z = _cfg.z + c[1] - r;
        else o.z = _cfg.z + c[3] + r;
      }
    }
  }
  return hitAny;
}

/* Ajusta brillo de materiales neón/fluorescentes según factor nocturno [0..1] */
export function updateViceParkingNightGlow(nightFactor) {
  if (!_emissiveMats.length) return;
  const nf = Math.max(0, Math.min(1, nightFactor || 0));
  for (let i = 0; i < _emissiveMats.length; i++) {
    const entry = _emissiveMats[i];
    if (entry.isNeon) {
      entry.mat.emissiveIntensity = entry.baseIntensity * (0.65 + nf * 1.15);
    } else {
      entry.mat.emissiveIntensity = entry.baseIntensity * (0.40 + nf * 0.90);
    }
  }
}

/* Construcción y carga del modelo GLB + barreras automáticas */
export function buildViceParking(ctx) {
  const {
    baseY, B, attachAsyncLandmarkMesh,
    WORLD_ROOT, GraphicsController, updateWorldChunks, LM, sp
  } = ctx;

  _baseY = baseY;
  _cfg.baseY = baseY;
  const floorOffsets = { P1: 0.0, P2: 4.2, P3: 8.4, ROOF: 12.6 };
  for (const key in VICE_PARKING_SPAWNS) {
    const spItem = VICE_PARKING_SPAWNS[key];
    if (spItem && spItem.floor in floorOffsets) {
      spItem.y = baseY + floorOffsets[spItem.floor];
    }
  }
  _colliders3D = buildColliders3D();
  _emissiveMats = [];
  _active = true;

  const cx = _cfg.x;
  const cz = _cfg.z;

  // Explanada asfaltada frontal conectando la entrada (z = -179) al nivel de la vereda de Av. Carlos María Ramírez (z = -175.7)
  B(66.4, 0.30, 3.8, 0x20242c, cx, baseY - 0.30, cz + 20.7, false, false);
  // Base de concreto bajo la huella completa anclada al terreno para evitar huecos visuales en los bordes
  B(64.4, 0.45, 38.4, 0x454952, cx, baseY - 0.46, cz, false, false);

  // Publicar referencia global para minimapa / colisiones / físicas
  GameState.world.viceParking = {
    x: cx,
    z: cz,
    baseY,
    halfW: _cfg.halfW,
    halfD: _cfg.halfD,
    entranceZ: cz + 19.0
  };

  // Contenedor 3D del modelo GLB (rotY = 0 -> fachada/entrada hacia +Z Sur = Av. Carlos María Ramírez!)
  const holder = new THREE.Group();
  holder.position.set(cx, baseY, cz);
  WORLD_ROOT.add(holder);

  const registerBarrierGate = (mesh, id, laneCenterX, openAngle) => {
    GameState.world.gates = GameState.world.gates || [];
    GameState.world.gates.push({
      id,
      kind: 'vice_barrier',
      pivot: mesh,
      gateCx: laneCenterX,
      gateCz: cz + 19.25,
      gateY: baseY,
      openAng: openAngle,
      ang: 0,
      omega: 0,
      wasOpen: false,
      sndCd: 0
    });
  };

  const loadGlb = (tries = 0) => {
    if (typeof THREE.GLTFLoader === 'undefined') {
      if (tries < 60) setTimeout(() => loadGlb(tries + 1), 150);
      else console.warn('GLTFLoader no disponible para', _cfg.glb);
      return;
    }
    const loader = new THREE.GLTFLoader();
    loader.load(
      _cfg.glb,
      gl => {
        const root = gl.scene;
        let barrierIn = null;
        let barrierOut = null;

        // Eliminar artefactos 3D de luz (tubos de techo y luces de azotea) manteniendo neones y carteles
        const lightFixturesToRemove = [];
        root.traverse(o => {
          if (/^(CeilingLights_All|RoofLights_All)(?:_\d+)?$/i.test(o.name)) {
            lightFixturesToRemove.push(o);
          }
        });
        for (const fixture of lightFixturesToRemove) {
          if (fixture.parent) fixture.parent.remove(fixture);
        }
        if (lightFixturesToRemove.length) {
          const keptGeos = new Set();
          const keptMats = new Set();
          const keptTex = new Set();
          root.traverse(o => {
            if (!o.isMesh) return;
            if (o.geometry) keptGeos.add(o.geometry);
            if (o.material) {
              const list = Array.isArray(o.material) ? o.material : [o.material];
              for (let i = 0; i < list.length; i++) {
                const m = list[i];
                if (!m) continue;
                keptMats.add(m);
                for (let k = 0; k < MATERIAL_TEXTURE_KEYS.length; k++) {
                  const tex = m[MATERIAL_TEXTURE_KEYS[k]];
                  if (tex) keptTex.add(tex);
                }
              }
            }
          });
          for (const fixture of lightFixturesToRemove) {
            fixture.traverse(child => {
              if (child.isInstancedMesh && !isShared(child) && typeof child.dispose === 'function') {
                child.dispose();
              }
              if (child.geometry && !isShared(child.geometry) && !keptGeos.has(child.geometry)) {
                keptGeos.add(child.geometry);
                child.geometry.dispose();
              }
              if (child.material) {
                const list = Array.isArray(child.material) ? child.material : [child.material];
                for (let i = 0; i < list.length; i++) {
                  const m = list[i];
                  if (!m || isShared(m) || keptMats.has(m)) continue;
                  keptMats.add(m);
                  disposeMaterial(m, keptTex);
                }
              }
            });
          }
        }

        root.traverse(o => {
          if (o.name === 'Barrier_In') barrierIn = o;
          if (o.name === 'Barrier_Out') barrierOut = o;
          if (!o.isMesh) return;

          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const isNeonOrSign = /Sign_|Neon|Lights|LevelSigns/i.test(o.name);
          o.castShadow = !isNeonOrSign;
          o.receiveShadow = !isNeonOrSign;

          for (const mat of mats) {
            if (!mat) continue;
            const mName = mat.name || '';
            const hasEmissive = mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.05);
            if (hasEmissive || /Neon|Fluorescent|Sign_InOut/i.test(mName)) {
              const isNeon = /Neon|Sign_InOut/i.test(mName);
              const baseInt = Math.max(mat.emissiveIntensity || 1.0, isNeon ? 1.6 : 1.0);
              mat.emissiveIntensity = baseInt;
              if (!_emissiveMats.some(e => e.mat === mat)) {
                _emissiveMats.push({ mat, baseIntensity: baseInt, isNeon });
              }
            }
            if (/Paint_|LevelBadges|Sign_Clearance/i.test(mName)) {
              mat.polygonOffset = true;
              mat.polygonOffsetFactor = -1;
              mat.polygonOffsetUnits = -1;
            }
          }
          attachAsyncLandmarkMesh(_cfg.id, o, o.castShadow);
        });

        holder.add(root);

        if (barrierIn) {
          registerBarrierGate(barrierIn, 'vice_barrier_in', cx - 4.8, -1.35);
        }
        if (barrierOut) {
          registerBarrierGate(barrierOut, 'vice_barrier_out', cx + 4.8, 1.35);
        }

        if (typeof updateWorldChunks === 'function' && GameState.P) {
          updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
        }
        if (GraphicsController && GraphicsController.markDirty) {
          GraphicsController.markDirty();
        }
      },
      undefined,
      err => console.warn('Error cargando', _cfg.glb, err)
    );
  };
  loadGlb();

  if (Array.isArray(LM)) LM.push({ n: 'Vice Parking', x: cx, z: cz + 20.0 });
  if (Array.isArray(sp)) sp.push([cx, cz, 0x20242c]);

  return holder;
}
