/* Recorta dibujo de vehículos y mallas estáticas diminutas solo durante el render (sin escaneos periódicos) */
import { GameState } from './state.js';
import { W2, INTERIORS_ROOT } from './graphics.js';

const FAR2 = 100 * 100, MID2 = 25 * 25, SMALL = 0.2;
const cache = new WeakMap();
const hidden = [];

function smallParts(root) {
  const rev = ((root._detailRev | 0) << 10) + root.children.length;
  const c = cache.get(root);
  if (c && c.rev === rev) return c.list;
  const list = [];
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    if (o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis() < SMALL) {
      o.castShadow = false; /* una pieza diminuta no aporta sombra visible */
      list.push(o);
    }
  });
  cache.set(root, { list, rev });
  return list;
}

function hide(o) {
  if (o.visible) { o.visible = false; hidden.push(o); }
}

export function cullVehicles(vehs, cam) {
  if (!vehs) return;
  const cx = cam.position.x, cz = cam.position.z;
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (!w || !w.m || !w.m.visible) continue;
    const dx = w.x - cx, dz = w.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 > FAR2) hide(w.m);
    else if (d2 > MID2) {
      const parts = smallParts(w.m);
      for (let j = 0; j < parts.length; j++) hide(parts[j]);
    }
  }
}

export function restoreVehicles() {
  for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
  hidden.length = 0;
}

/* Escenario estático: oculta solo mallas estáticas chicas que en pantalla miden unos píxeles.
   - Omite InstancedMesh (ya tienen chunk culling propio y BlobShadows es dinámico).
   - Omite entidades dinámicas (vehículos, NPCs, policías, cajas, portones, jugador).
   - Solo escanea durante la carga inicial (3 pasadas) y vuelve a escanear cuando invalidatePerfCull() avisa de una carga o reconstrucción. */
const RATIO = 0.008;
const MAX_STATIC_RADIUS = 3.2; /* > 3.2 m recién se ocultaría a > 400 m (más allá de Cam.far) */
const SCAN_DELAYS_MS = [250, 4000, 12000];
const _tmpCenter = new THREE.Vector3();
let items = [];
let scanIdx = 0;
let scanStartMs = -1;

export function invalidatePerfCull() {
  scanIdx = 0;
  scanStartMs = -1;
}

function scan(scene, vehs) {
  const skip = new Set();
  skip.add(W2);
  skip.add(INTERIORS_ROOT);
  const { world, runtime } = GameState;
  if (runtime && runtime.pm) skip.add(runtime.pm);
  if (vehs) {
    for (let i = 0; i < vehs.length; i++) if (vehs[i] && vehs[i].m) skip.add(vehs[i].m);
  }
  if (world) {
    if (world.cops) for (let i = 0; i < world.cops.length; i++) {
      const c = world.cops[i];
      if (c && c.m) skip.add(c.m);
      if (c && c.of && c.of.m) skip.add(c.of.m);
    }
    if (world.npcs) for (let i = 0; i < world.npcs.length; i++) if (world.npcs[i] && world.npcs[i].m) skip.add(world.npcs[i].m);
    if (world.gates) for (let i = 0; i < world.gates.length; i++) if (world.gates[i] && world.gates[i].m) skip.add(world.gates[i].m);
    if (world.TUR) for (let i = 0; i < world.TUR.length; i++) {
      const ps = world.TUR[i] && world.TUR[i].ps;
      if (ps) for (let j = 0; j < ps.length; j++) if (ps[j]) skip.add(ps[j]);
    }
    if (world.cashes) for (let i = 0; i < world.cashes.length; i++) if (world.cashes[i] && world.cashes[i].m) skip.add(world.cashes[i].m);
    if (world.TR) for (let i = 0; i < world.TR.length; i++) if (world.TR[i] && world.TR[i].m) skip.add(world.TR[i].m);
  }
  if (runtime && runtime.mansionKeyDrop && runtime.mansionKeyDrop.m) skip.add(runtime.mansionKeyDrop.m);
  if (runtime && runtime.anuelKeyDrop && runtime.anuelKeyDrop.m) skip.add(runtime.anuelKeyDrop.m);

  items = [];
  const walk = o => {
    if (!o || skip.has(o) || o.rig || (o.userData && o.userData.noPerfCull)) return;
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry) {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const s = o.geometry.boundingSphere;
      if (s) {
        const size = s.radius * o.matrixWorld.getMaxScaleOnAxis();
        if (size > 0 && size < MAX_STATIC_RADIUS) {
          const thresh = Math.max(20, size / RATIO) + size;
          items.push({ o, c: s.center, t2: thresh * thresh });
        }
      }
    }
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) walk(ch[i]);
  };
  walk(scene);
}

export function cullScene(scene, vehs, cam) {
  if (GameState.G.inside >= 0) return;
  if (scanIdx < SCAN_DELAYS_MS.length) {
    const now = performance.now();
    if (scanStartMs < 0) scanStartMs = now;
    if (now - scanStartMs >= SCAN_DELAYS_MS[scanIdx]) {
      scan(scene, vehs || []);
      scanIdx++;
    }
  }
  const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
  let writeIdx = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const o = it.o;
    if (!o) continue;
    let p = o;
    let inScene = false;
    let optedOut = false;
    let vis = true;
    while (p) {
      if (p.userData && p.userData.noPerfCull) { optedOut = true; break; }
      if (!p.visible) vis = false;
      if (p === scene) { inScene = true; break; }
      p = p.parent;
    }
    if (!inScene || optedOut) continue;
    if (writeIdx !== i) items[writeIdx] = it;
    writeIdx++;
    if (!vis) continue;
    _tmpCenter.copy(it.c).applyMatrix4(o.matrixWorld);
    const dx = _tmpCenter.x - cx, dy = _tmpCenter.y - cy, dz = _tmpCenter.z - cz;
    if (dx * dx + dy * dy + dz * dz > it.t2) hide(o);
  }
  if (writeIdx !== items.length) items.length = writeIdx;
}
