/* ===== src/vehicleDynamics.js — Choques con forma de cápsula, impulso y giro ===== */
/* Convención: frente = (sin a, cos a); un impulso J en el brazo r cambia yawVel en (rz*Jx - rx*Jz) / I */

const HALF = {
  moto: [0.44, 1.02], truck: [1.08, 2.68], bus: [1.15, 5.1], yukon: [1.12, 2.48],
  electric: [1.02, 2.32], lambo: [1.12, 2.44], bentley: [1.01, 2.42], rolls: [0.99, 2.70],
  saveiro: [0.90, 2.38], cle53: [0.98, 2.43], sl_r129: [0.98, 2.26], pagani: [1.04, 2.27], bmw_m1: [0.96, 2.25],
  corvette: [1.04, 2.32], huracan: [1.06, 2.25], honda_acty: [0.72, 1.67],
  porsche_911_dakar: [0.98, 2.28], buggy_baja: [1.02, 1.98],
  ford_f150_raptor: [1.14, 2.79], toyota_hilux_dakar: [1.06, 2.64],
  yamaha_raptor_700: [0.60, 0.95], canam_outlander_1000: [0.64, 1.10]
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function getShape(v) {
  const [hx, hz] = v.bike ? [0.34, 0.92] : (v.isHondaActy ? HALF.honda_acty : (HALF[v.type] || [0.96, 2.15]));
  const radius = hx * 0.95;
  return { radius, half: Math.max(0, hz - radius), inertia: (hx * hx + hz * hz) / 3 };
}

/* Mueve el vehículo en pasos cortos (para no atravesar muros) y resuelve cada contacto.
   Devuelve el golpe más fuerte del cuadro, o null. */
export function moveWithWalls(v, dt, hit) {
  const s = getShape(v);
  const dist = Math.hypot(v.vx, v.vz) * dt;
  const steps = clamp(Math.ceil(dist / (s.radius * 0.6)), 1, 8);
  const probes = s.half > 0 ? Math.ceil((2 * s.half) / s.radius) + 1 : 1;
  const h = dt / steps;
  const o = { x: 0, y: v.y != null ? v.y : 0, z: 0 };
  let worst = null;
  for (let step = 0; step < steps; step++) {
    v.x += v.vx * h;
    v.z += v.vz * h;
    o.y = v.y != null ? v.y : 0;
    const fx = Math.sin(v.a), fz = Math.cos(v.a);
    for (let i = 0; i < probes; i++) {
      const off = probes === 1 ? 0 : -s.half + (2 * s.half * i) / (probes - 1);
      o.x = v.x + fx * off;
      o.z = v.z + fz * off;
      const x0 = o.x, z0 = o.z;
      if (!hit(o, s.radius)) continue;
      const px = o.x - x0, pz = o.z - z0;
      const len = Math.hypot(px, pz);
      if (len < 1e-5) continue;
      const nx = px / len, nz = pz / len;
      v.x += px;
      v.z += pz;
      const rx = fx * off - nx * s.radius, rz = fz * off - nz * s.radius;
      const w = v.yawVel || 0;
      const ux = v.vx + w * rz, uz = v.vz - w * rx;
      const vn = ux * nx + uz * nz;
      if (vn >= 0) continue;
      const speed = -vn;
      const e = speed > 8 ? 0.22 : 0.05;
      const rn = rz * nx - rx * nz;
      const j = (1 + e) * speed / (1 + rn * rn / s.inertia);
      /* Fricción contra la pared: raspar frena y hace girar */
      const tx = -nz, tz = nx;
      const rt = rz * tx - rx * tz;
      const jt = clamp(-(ux * tx + uz * tz) / (1 + rt * rt / s.inertia), -0.3 * j, 0.3 * j);
      v.vx += j * nx + jt * tx;
      v.vz += j * nz + jt * tz;
      v.yawVel = clamp(w + (j * rn + jt * rt) / s.inertia * (speed > 6 ? 1.6 : 1), -9, 9);
      if (!worst || speed > worst.speed) worst = { speed, nx, nz, x: v.x + rx, z: v.z + rz };
    }
  }
  return worst;
}

/* Puntos más cercanos entre los ejes longitudinales de dos vehículos */
function closest(a, sa, b, sb) {
  const ax = Math.sin(a.a) * sa.half, az = Math.cos(a.a) * sa.half;
  const bx = Math.sin(b.a) * sb.half, bz = Math.cos(b.a) * sb.half;
  let best = null;
  const test = (px, pz, cx, cz, dx, dz, flip) => {
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-9 ? clamp(((px - cx) * dx + (pz - cz) * dz) / l2, -1, 1) : 0;
    const qx = cx + dx * t, qz = cz + dz * t;
    const d = Math.hypot(qx - px, qz - pz);
    if (!best || d < best.d - 1e-6) {
      best = flip ? { d, ax: qx, az: qz, bx: px, bz: pz } : { d, ax: px, az: pz, bx: qx, bz: qz };
    }
  };
  /* Primero los centros, para que un choque paralelo y centrado no invente giro */
  test(a.x, a.z, b.x, b.z, bx, bz, false);
  test(b.x, b.z, a.x, a.z, ax, az, true);
  for (const k of [-1, 1]) {
    test(a.x + ax * k, a.z + az * k, b.x, b.z, bx, bz, false);
    test(b.x + bx * k, b.z + bz * k, a.x, a.z, ax, az, true);
  }
  return best;
}

/* Choque entre dos vehículos con conservación de momento. Devuelve el golpe o null. */
export function collidePair(a, ma, b, mb) {
  const sa = getShape(a), sb = getShape(b);
  const reach = sa.half + sb.half + sa.radius + sb.radius;
  if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return null;
  const c = closest(a, sa, b, sb);
  const overlap = sa.radius + sb.radius - c.d;
  if (overlap <= 0 || c.d < 0.01) return null;
  const nx = (c.bx - c.ax) / c.d, nz = (c.bz - c.az) / c.d; /* de a hacia b */
  const total = ma + mb;
  a.x -= nx * overlap * mb / total;
  a.z -= nz * overlap * mb / total;
  b.x += nx * overlap * ma / total;
  b.z += nz * overlap * ma / total;

  const px = c.ax + nx * sa.radius, pz = c.az + nz * sa.radius;
  const rax = px - a.x, raz = pz - a.z, rbx = px - b.x, rbz = pz - b.z;
  const wa = a.yawVel || 0, wb = b.yawVel || 0;
  const ux = (a.vx || 0) + wa * raz - (b.vx || 0) - wb * rbz;
  const uz = (a.vz || 0) - wa * rax - (b.vz || 0) + wb * rbx;
  const vn = ux * nx + uz * nz;
  if (vn <= 0) return null;

  const ia = ma * sa.inertia, ib = mb * sb.inertia;
  const effective = (dx, dz) => {
    const ca = raz * dx - rax * dz, cb = rbz * dx - rbx * dz;
    return { ca, cb, m: 1 / ma + 1 / mb + ca * ca / ia + cb * cb / ib };
  };
  const n = effective(nx, nz);
  const j = 1.2 * vn / n.m;
  const tx = -nz, tz = nx;
  const t = effective(tx, tz);
  const jt = clamp((ux * tx + uz * tz) / t.m, -0.3 * j, 0.3 * j);

  a.vx = (a.vx || 0) - (j * nx + jt * tx) / ma;
  a.vz = (a.vz || 0) - (j * nz + jt * tz) / ma;
  b.vx = (b.vx || 0) + (j * nx + jt * tx) / mb;
  b.vz = (b.vz || 0) + (j * nz + jt * tz) / mb;
  a.yawVel = clamp(wa - (j * n.ca + jt * t.ca) / ia * (vn > 6 ? 1.6 : 1), -9, 9);
  b.yawVel = clamp(wb + (j * n.cb + jt * t.cb) / ib * (vn > 6 ? 1.6 : 1), -9, 9);
  return { speed: vn, nx, nz, x: px, z: pz };
}
