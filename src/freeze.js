/* Recalcula matrices solo de los objetos visibles que cambiaron */
let stamp = 1;

function matrixChanged(e, c) {
  const m = c.m || (c.m = new Array(16).fill(NaN));
  let changed = false;
  for (let i = 0; i < 16; i++) if (m[i] !== e[i]) { m[i] = e[i]; changed = true; }
  return changed;
}

function walk(o, parent) {
  if (!o.visible) return;
  const p = o.position, q = o.quaternion, s = o.scale;
  let c = o._fz;
  if (!c) c = o._fz = { v: 0, pv: -1, px: NaN, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 0, sx: 0, sy: 0, sz: 0 };
  const pv = parent ? parent._fz.v : 0;
  /* Sin matrixAutoUpdate: recalcular solo si alguien cambió o.matrix */
  const manual = !o.matrixAutoUpdate && matrixChanged(o.matrix.elements, c);
  if (o.isCamera) {
    o.updateMatrixWorld();
    c.v = ++stamp;
  } else if (manual || o.matrixWorldNeedsUpdate || c.pv !== pv ||
      c.px !== p.x || c.py !== p.y || c.pz !== p.z ||
      c.qx !== q.x || c.qy !== q.y || c.qz !== q.z || c.qw !== q.w ||
      c.sx !== s.x || c.sy !== s.y || c.sz !== s.z) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    if (o.matrixWorldAutoUpdate) {
      if (parent) o.matrixWorld.multiplyMatrices(parent.matrixWorld, o.matrix);
      else o.matrixWorld.copy(o.matrix);
    }
    if (o.isSkinnedMesh) {
      if (o.bindMode === 'detached') o.bindMatrixInverse.copy(o.bindMatrix).invert();
      else o.bindMatrixInverse.copy(o.matrixWorld).invert();
    }
    o.matrixWorldNeedsUpdate = false;
    c.pv = pv; c.v = ++stamp;
    c.px = p.x; c.py = p.y; c.pz = p.z;
    c.qx = q.x; c.qy = q.y; c.qz = q.z; c.qw = q.w;
    c.sx = s.x; c.sy = s.y; c.sz = s.z;
  }
  const kids = o.children;
  for (let i = 0; i < kids.length; i++) walk(kids[i], o);
}

export function updateChanged(scene) {
  walk(scene, null);
}
