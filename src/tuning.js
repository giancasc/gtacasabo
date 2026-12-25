/* ===== Taller Los Diablos Custom: cámara fija + modificaciones simples ===== */
import { GameState } from './state.js';
import { Cam } from './graphics.js';

/* Encuadre (metros, relativo al elevador). Cambia estos números para ajustarlo. */
const CAM = { x: 3.5, y: 1.8, z: -2.6 }, MIRA = { x: 0, y: 0.7, z: 0 }, RUMBO = Math.PI / 2;

const CARPETAS = ['Pintura', 'Llantas', 'Neón', 'Alerón', 'Suspensión', 'Motor', 'Luces', 'Parrilla'];
const COLORES = [['Original', 'Original'], ['Negro', 0x0b0b0e], ['Blanco', 0xf2f2f2], ['Rojo', 0xc8102e], ['Azul', 0x1456d9], ['Amarillo', 0xffc400], ['Verde', 0x18a558], ['Violeta', 0x7b2ff7]];
const DURA = 2.8; /* segundos que tarda en entrar */
let auto = null, panel = null, armado = true, paso = 0, desde = null;

const esPieza = o => { for (; o; o = o.parent) if (o.userData.tuning) return true; return false; };
const mallas = v => { const l = []; v.m.traverse(o => { if (o.isMesh && o.geometry && !esPieza(o)) l.push(o); }); return l; };

/* Repinta el color que ocupa más superficie (normalmente la carrocería). */
function pintar(v, hex) {
  if (!v._pintura) {
    const area = {}, partes = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const o of mallas(v)) {
      const m = o.material;
      if (Array.isArray(m) || m.transparent || m.isMeshBasicMaterial || m.userData.nc) continue;
      const g = o.geometry, p = g.attributes.position, col = m.vertexColors ? g.attributes.color : null, ix = g.index;
      const claves = [];
      for (let i = 0, n = ix ? ix.count : p.count; i + 2 < n; i += 3) {
        const t = [0, 1, 2].map(k => ix ? ix.getX(i + k) : i + k);
        a.fromBufferAttribute(p, t[0]); b.fromBufferAttribute(p, t[1]); c.fromBufferAttribute(p, t[2]);
        const s = b.sub(a).cross(c.sub(a)).length();
        const k = col ? [col.getX(t[0]), col.getY(t[0]), col.getZ(t[0])].map(x => x.toFixed(2)).join() : m.color.getHexString();
        area[k] = (area[k] || 0) + s;
        claves.push([k, t]);
      }
      partes.push({ o, g, m, claves, col: !!col });
    }
    const top = Object.keys(area).sort((x, y) => area[y] - area[x])[0];
    v._pintura = { top, partes: partes.filter(q => q.claves.some(k => k[0] === top)) };
  }
  const nuevo = new THREE.Color(hex === 'Original' ? 0 : hex);
  for (const q of v._pintura.partes) {
    q.o.geometry = q.g; q.o.material = q.m;
    if (hex === 'Original') continue;
    if (q.col) {
      const g = q.g.clone(), col = g.attributes.color;
      for (const [k, t] of q.claves) if (k === v._pintura.top) for (const i of t) col.setXYZ(i, nuevo.r, nuevo.g, nuevo.b);
      q.o.geometry = g;
    } else {
      q.o.material = q.m.clone();
      q.o.material.color.copy(nuevo);
    }
  }
}


function menu(carpeta) {
  panel.textContent = '';
  const fila = (texto, accion, muestra) => {
    const b = document.createElement(accion ? 'button' : 'div');
    b.style.cssText = 'display:flex;justify-content:space-between;align-items:center;width:100%;box-sizing:border-box;padding:9px 12px;border:0;border-bottom:1px solid #fff2;background:transparent;color:#fff;font:600 14px system-ui;text-align:left';
    b.textContent = texto;
    if (muestra) {
      const i = document.createElement('span');
      i.textContent = muestra[0];
      if (muestra[1]) i.style.cssText = 'width:18px;height:18px;border-radius:3px;border:1px solid #fff8;background:' + muestra[1];
      b.appendChild(i);
    }
    if (accion) {
      b.onclick = accion;
      b.onpointerenter = b.onpointerdown = () => { b.style.background = '#fff'; b.style.color = '#000'; };
      b.onpointerleave = () => { b.style.background = 'transparent'; b.style.color = '#fff'; };
    }
    panel.appendChild(b);
    return b;
  };
  const titulo = fila('LOS DIABLOS CUSTOM');
  titulo.style.cssText += ';background:#b3261e;font:italic 900 17px system-ui';
  const sub = fila(carpeta ? carpeta.toUpperCase() : 'CATEGORÍAS');
  sub.style.cssText += ';background:#000;font-size:11px;letter-spacing:1px';
  if (!carpeta) {
    for (const c of CARPETAS) fila(c, () => menu(c), ['›']);
    fila('✔ Salir', cerrar);
    return;
  }
  if (carpeta === 'Pintura') {
    for (const [n, hex] of COLORES) {
      const puesto = (auto.color || 'Original') === hex;
      fila((puesto ? '✔ ' : '') + n, () => { auto.color = hex; pintar(auto, hex); menu(carpeta); },
        hex === 'Original' ? null : ['', '#' + hex.toString(16).padStart(6, '0')]);
    }
  } else fila('Próximamente');
  fila('‹ Atrás', () => menu(null));
}

function mostrarMenu() {
  panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:10px;top:10px;z-index:9999;width:min(38vw,270px);max-height:calc(100% - 20px);overflow:auto;background:#000c';
  for (const ev of ['pointerdown', 'touchstart', 'mousedown', 'wheel']) panel.addEventListener(ev, e => e.stopPropagation(), { passive: true });
  document.body.appendChild(panel);
  menu(null);
}

function cerrar() {
  if (panel) panel.remove();
  panel = auto = null;
  Cam.clearViewOffset();
}

export function updateTuning(dt) {
  const { P, world } = GameState;
  const bay = world && world.tuningBay;
  const lm = !bay && world && world.LM && world.LM.find(l => l && l.n === 'Los Diablos Custom');
  if (!bay && !lm) return;
  const hx = bay ? bay.hx : lm.x + 6;
  const hz = bay ? bay.hz : lm.z;
  const rotY = bay ? (bay.rotY || 0) : 0;
  const cos = Math.cos(rotY), sin = Math.sin(rotY);
  const elevX = hx + 12 * cos;
  const elevZ = hz - 12 * sin;
  const v = P.veh;
  let enPorton = false;
  if (v) {
    const dx = v.x - hx, dz = v.z - hz;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    enPorton = lx > -0.5 && lx < 18 && Math.abs(lz) < 2.8;
  }
  if (!v || Math.hypot(v.x - elevX, v.z - elevZ) > 16) armado = true;
  if (auto && auto !== v) cerrar();
  if (!auto && enPorton && armado) {
    auto = v; armado = false; paso = 0;
    desde = { x: v.x, z: v.z, a: v.a };
  }
  if (!auto) return;

  /* Entrada animada: avanza desde el portón hasta el elevador */
  paso = Math.min(1, paso + dt / DURA);
  const e = paso * paso * (3 - 2 * paso);
  const centrar = Math.min(1, e * 2.5); /* primero se alinea, después llega */
  const rumbo = RUMBO + rotY;
  const giro = Math.atan2(Math.sin(rumbo - desde.a), Math.cos(rumbo - desde.a));
  const d0x = desde.x - hx, d0z = desde.z - hz;
  const l0x = d0x * cos - d0z * sin;
  const l0z = d0x * sin + d0z * cos;
  const curLx = l0x + (12 - l0x) * e;
  const curLz = l0z * (1 - centrar);
  v.x = hx + curLx * cos + curLz * sin;
  v.z = hz - curLx * sin + curLz * cos;
  v.a = desde.a + giro * centrar;
  v.v = v.vx = v.vz = v.roll = v.pitch = 0;
  v.m.position.x = v.x; v.m.position.z = v.z;
  v.m.rotation.set(0, v.a, 0);
  v.m.visible = true;
  if (paso === 1 && !panel) mostrarMenu();

  /* La cámara sigue al auto y lo deja centrado en la mitad derecha */
  const y = v.m.position.y;
  Cam.position.set(
    elevX + CAM.x * cos + CAM.z * sin,
    y + CAM.y,
    elevZ - CAM.x * sin + CAM.z * cos
  );
  Cam.lookAt(v.x + MIRA.x, y + MIRA.y, v.z + MIRA.z);
  Cam.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.25 * e, 0, innerWidth, innerHeight);
}
