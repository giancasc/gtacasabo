/* Recorta dibujo de vehículos solo durante el render (no altera la lógica del juego) */
const FAR2 = 100 * 100, MID2 = 25 * 25, SMALL = 0.2;
const cache = new WeakMap();
const hidden = [];

function smallParts(root, now) {
  let c = cache.get(root);
  if (c && now < c.until) return c.list;
  const list = [];
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    if (o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis() < SMALL) {
      o.castShadow = false; /* una pieza diminuta no aporta sombra visible */
      list.push(o);
    }
  });
  cache.set(root, { list, until: now + 3000 }); /* los modelos cargan en diferido */
  return list;
}

function hide(o) {
  if (o.visible) { o.visible = false; hidden.push(o); }
}

export function cullVehicles(vehs, cam) {
  if (!vehs) return;
  const now = performance.now();
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (!w || !w.m || !w.m.visible) continue;
    const dx = w.x - cam.position.x, dz = w.z - cam.position.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > FAR2) hide(w.m);
    else {
      const parts = smallParts(w.m, now);
      if (d2 > MID2) for (let j = 0; j < parts.length; j++) hide(parts[j]);
    }
  }
}

export function restoreVehicles() {
  for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
  hidden.length = 0;
}

/* Escenario: oculta las mallas que en pantalla miden apenas unos píxeles */
const RATIO = 0.008;
let items = [], nextScan = 0;

function scan(scene, vehs) {
  const skip = new Set(vehs.map(v => v.m));
  items = [];
  const walk = o => {
    if (skip.has(o)) return;
    if (o.isMesh && !o.isSkinnedMesh && o.geometry && !(o.isInstancedMesh && !o.count)) {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      let s = o.geometry.boundingSphere, size = s.radius * o.matrixWorld.getMaxScaleOnAxis(), reach = size;
      if (o.isInstancedMesh) { /* tamaño de la pieza más grande y alcance del grupo entero */
        const a = o.instanceMatrix.array;
        let k = 0;
        for (let i = 0; i < o.count * 16; i += 16)
          for (let c = i; c < i + 12; c += 4) k = Math.max(k, Math.hypot(a[c], a[c + 1], a[c + 2]));
        size *= k;
        if (!o.boundingSphere) o.computeBoundingSphere();
        s = o.boundingSphere;
        reach = s.radius * o.matrixWorld.getMaxScaleOnAxis();
      }
      items.push({ o, p: s.center.clone().applyMatrix4(o.matrixWorld), r: size, reach });
    }
    for (let i = 0; i < o.children.length; i++) walk(o.children[i]);
  };
  walk(scene);
}

export function cullScene(scene, vehs, cam) {
  const now = performance.now();
  if (now >= nextScan) { nextScan = now + 6000; scan(scene, vehs || []); }
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const d = it.p.distanceTo(cam.position) - it.reach;
    if (d > 20 && it.r < d * RATIO) hide(it.o);
  }
}
