/* ===== src/humanoid.js — Rig esquelético 17 huesos, piel humanoide low-poly (SkinnedMesh) y animador procedural ===== */
import { PERSON_SCALE, rnd, pick, cl, es_ } from './state.js';
import { M, UNIT_BOX, UNIT_SPH, markShared } from './graphics.js';

/* ---------- Atlas facial único compartido (1 CanvasTexture + 1 Material, 6 frames UV) ---------- */
const faceAtlas = (() => {
  const FW = 128, PI = Math.PI;
  const fc = document.createElement('canvas');
  fc.width = FW * 6;
  fc.height = FW;
  const g = fc.getContext('2d');
  const K = '#2a1a14';
  const E = [[11, 13, 6], 0, [15, 18, 3], [11, 9, 6], 0, [16, 16, 4]];
  g.lineCap = 'round';
  for (let e = 0; e < 6; e++) {
    g.save();
    g.translate(e * FW, 0);
    for (const s of [-1, 1]) {
      const x = 64 + s * 24, y = 58;
      g.strokeStyle = K;
      g.lineWidth = 6;
      g.beginPath();
      if (e === 1) g.arc(x, y + 4, 10, PI * 1.1, PI * 1.9);
      else if (e === 4) { g.moveTo(x - 9, y - 9); g.lineTo(x + 9, y + 9); g.moveTo(x + 9, y - 9); g.lineTo(x - 9, y + 9); }
      g.stroke();
      if (e !== 1 && e !== 4) {
        const [rx, ry, pr] = E[e];
        g.fillStyle = '#fff';
        g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill();
        g.lineWidth = 3; g.stroke();
        g.fillStyle = '#1a0f0a';
        g.beginPath(); g.arc(x + (e === 5 ? s * 3 : 0), y + (e === 3 ? 3 : 0), pr, 0, 7); g.fill();
      }
      g.lineWidth = 6;
      g.beginPath();
      const by = e === 5 ? (s < 0 ? 26 : 38) : e === 2 ? 30 : e === 1 ? 34 : 40;
      if (e === 3) { g.moveTo(x + s * 14, by - 8); g.lineTo(x - s * 14, by + 8); }
      else if (e === 2) { g.moveTo(x + s * 14, by + 8); g.lineTo(x - s * 14, by - 6); }
      else { g.moveTo(x - 12, by); g.quadraticCurveTo(x, by - (e === 1 ? 10 : 2), x + 12, by); }
      g.stroke();
    }
    g.strokeStyle = K;
    g.lineWidth = 5;
    g.beginPath();
    if (e === 0) { g.moveTo(50, 96); g.lineTo(78, 96); g.stroke(); }
    else if (e === 1 || e === 5) { const r = e === 5 ? 28 : 22; g.arc(64, 84, r, 0.1 * PI, 0.9 * PI); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.stroke(); }
    else if (e === 3) { g.arc(64, 112, 18, PI * 1.2, PI * 1.8); g.stroke(); }
    else { g.ellipse(64, 98, e === 2 ? 9 : 12, e === 2 ? 12 : 8, 0, 0, 7); g.fillStyle = '#5a1a1a'; g.fill(); g.stroke(); }
    if (e === 1) { g.fillStyle = 'rgba(255,90,90,.35)'; g.beginPath(); g.arc(26, 86, 9, 0, 7); g.arc(102, 86, 9, 0, 7); g.fill(); }
    if (e === 2) { g.fillStyle = '#6ec6ff'; g.beginPath(); g.ellipse(106, 30, 5, 8, 0, 0, 7); g.fill(); }
    g.restore();
  }
  const tex = markShared(new THREE.CanvasTexture(fc));
  tex.encoding = THREE.sRGBEncoding;
  const mat = markShared(new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.05 }));
  const frames = [0, 1, 2, 3, 4, 5].map(e => {
    const geo = markShared(new THREE.PlaneGeometry(0.25, 0.25));
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, (uv.getX(i) + e) / 6);
    }
    uv.needsUpdate = true;
    return geo;
  });
  return { mat, frames };
})();

/* ---------- Atlas facial monocromático GigaChad 256x256 (cejas gruesas, barba pintada al ras, sonrisa con dientes) ---------- */
const gigaFaceAtlas = (() => {
  const FW = 256, PI = Math.PI;
  const fc = document.createElement('canvas');
  fc.width = FW * 6;
  fc.height = FW;
  const g = fc.getContext('2d');
  const K = '#101013';
  const SH = 'rgba(16,16,20,0.78)';
  g.lineCap = 'round';
  g.lineJoin = 'round';

  for (let e = 0; e < 6; e++) {
    g.save();
    g.translate(e * FW, 0);

    /* 1. Sombras de cuencas oculares, pómulos y líneas de expresión */
    for (const s of [-1, 1]) {
      const ex = 128 + s * 40, ey = 80;
      const grad = g.createRadialGradient(ex, ey, 6, ex, ey, 40);
      grad.addColorStop(0, SH);
      grad.addColorStop(1, 'rgba(16,16,20,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(ex, ey, 40, 0, 7);
      g.fill();

      /* Ojos intensos / entrecejo */
      g.strokeStyle = K;
      g.lineWidth = 8;
      if (e === 4) {
        g.beginPath();
        g.moveTo(ex - 14, ey - 14); g.lineTo(ex + 14, ey + 14);
        g.moveTo(ex + 14, ey - 14); g.lineTo(ex - 14, ey + 14);
        g.stroke();
      } else {
        g.fillStyle = '#d8dade';
        g.beginPath();
        g.ellipse(ex, ey + 2, 17, e === 2 ? 16 : 8.5, 0, 0, 7);
        g.fill();
        g.strokeStyle = '#141418';
        g.lineWidth = 3.5;
        g.stroke();

        g.fillStyle = '#0d0d10';
        g.beginPath();
        g.arc(ex + (e === 5 ? s * 4 : 0), ey + 2, e === 2 ? 6.5 : 7.5, 0, 7);
        g.fill();
        g.fillStyle = '#f5f7fa';
        g.beginPath();
        g.arc(ex - 2.5, ey - 0.5, 2.4, 0, 7);
        g.fill();
      }

      /* Cejas gruesas GigaChad */
      g.strokeStyle = '#111115';
      g.lineWidth = 14;
      g.beginPath();
      const by = e === 5 ? (s < 0 ? 52 : 66) : e === 2 ? 50 : 60;
      if (e === 3) {
        g.moveTo(ex + s * 26, by - 12);
        g.lineTo(ex - s * 24, by + 10);
      } else if (e === 2) {
        g.moveTo(ex - 24, by + 2);
        g.quadraticCurveTo(ex, by - 14, ex + 24, by + 2);
      } else {
        g.moveTo(ex - 25, by + 3);
        g.quadraticCurveTo(ex, by - 4, ex + 25, by - (s > 0 ? 3 : -3));
      }
      g.stroke();

      /* Hundimiento de mejilla + surco nasogeniano marcado */
      g.strokeStyle = 'rgba(18,18,22,0.58)';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(128 + s * 22, 128);
      g.quadraticCurveTo(128 + s * 46, 146, 128 + s * 50, 182);
      g.stroke();
    }

    /* Sombra del entrecejo */
    g.strokeStyle = 'rgba(16,16,20,0.65)';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(122, 54); g.lineTo(122, 68);
    g.moveTo(134, 54); g.lineTo(134, 68);
    g.stroke();

    /* 3. Barba pintada al ras siguiendo la forma de la foto de referencia */
    const drawBeardPath = () => {
      g.beginPath();
      g.moveTo(0, 108);
      g.quadraticCurveTo(28, 134, 56, 152);
      g.quadraticCurveTo(72, 162, 82, 146);
      g.quadraticCurveTo(106, 136, 128, 138);
      g.quadraticCurveTo(150, 136, 174, 146);
      g.quadraticCurveTo(184, 162, 200, 152);
      g.quadraticCurveTo(228, 134, FW, 108);
      g.lineTo(FW, FW);
      g.lineTo(0, FW);
      g.closePath();
    };

    /* Halo suave de barba incipiente (transición realista en mejillas) */
    drawBeardPath();
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(24,24,29,0.42)';
    g.stroke();

    /* Relleno de barba con degradado oscuro hacia la mandíbula */
    const bGrad = g.createLinearGradient(0, 138, 0, FW);
    bGrad.addColorStop(0, 'rgba(28,28,33,0.90)');
    bGrad.addColorStop(0.45, 'rgba(20,20,24,0.96)');
    bGrad.addColorStop(1, 'rgba(15,15,18,0.99)');
    g.fillStyle = bGrad;
    drawBeardPath();
    g.fill();

    /* Sutil zona de piel bajo el labio inferior (como en la foto, la pera tiene barba pero los costados de la boca muestran textura) */
    for (const s of [-1, 1]) {
      const chG = g.createRadialGradient(128 + s * 44, 174, 2, 128 + s * 44, 174, 20);
      chG.addColorStop(0, 'rgba(78,80,86,0.34)');
      chG.addColorStop(1, 'rgba(78,80,86,0)');
      g.fillStyle = chG;
      g.beginPath();
      g.arc(128 + s * 44, 174, 20, 0, 7);
      g.fill();
    }

    /* Bigote definido sobre el labio superior */
    g.fillStyle = 'rgba(14,14,18,0.95)';
    g.beginPath();
    g.moveTo(76, 162);
    g.quadraticCurveTo(104, 140, 128, 145);
    g.quadraticCurveTo(152, 140, 180, 162);
    g.quadraticCurveTo(152, 155, 128, 156);
    g.quadraticCurveTo(104, 155, 76, 162);
    g.closePath();
    g.fill();

    /* 4. Sonrisa muy marcada con dientes definidos */
    if (e === 4) {
      g.fillStyle = '#111115';
      g.strokeStyle = K;
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(128, 176, 18, 12, 0, 0, 7);
      g.fill();
      g.stroke();
    } else if (e === 2) {
      g.fillStyle = '#111115';
      g.beginPath();
      g.ellipse(128, 178, 22, 14, 0, 0, 7);
      g.fill();
      g.fillStyle = '#eaecf0';
      g.fillRect(110, 166, 36, 8);
    } else if (e === 3) {
      /* Apretando los dientes en combate */
      g.save();
      g.beginPath();
      g.roundRect ? g.roundRect(92, 162, 72, 22, 9) : g.rect(92, 162, 72, 22);
      g.clip();
      g.fillStyle = '#e8eaef';
      g.fillRect(92, 162, 72, 22);
      g.strokeStyle = '#3c3e45';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(92, 173); g.lineTo(164, 173);
      for (let tx = 102; tx <= 154; tx += 10.4) {
        g.moveTo(tx, 162); g.lineTo(tx, 184);
      }
      g.stroke();
      g.restore();
      g.strokeStyle = K;
      g.lineWidth = 4;
      g.strokeRect(92, 162, 72, 22);
    } else {
      /* Sonrisa GigaChad amplia mostrando los dientes */
      const wSmile = e === 1 ? 46 : 41;
      const dSmile = e === 1 ? 26 : 21;
      const drawMouth = () => {
        g.beginPath();
        g.moveTo(128 - wSmile, 164);
        g.quadraticCurveTo(128, 159, 128 + wSmile, 164);
        g.quadraticCurveTo(128 + wSmile * 0.72, 164 + dSmile * 1.12, 128, 164 + dSmile * 1.15);
        g.quadraticCurveTo(128 - wSmile * 0.72, 164 + dSmile * 1.12, 128 - wSmile, 164);
        g.closePath();
      };

      /* Interior oscuro de la boca + dientes blancos con separación individual */
      g.save();
      drawMouth();
      g.clip();
      g.fillStyle = '#121216';
      g.fillRect(80, 154, 96, 44);

      /* Hilera superior de dientes */
      g.fillStyle = '#f2f4f8';
      g.beginPath();
      g.moveTo(128 - wSmile + 3, 162);
      g.lineTo(128 + wSmile - 3, 162);
      g.lineTo(128 + wSmile - 6, 175);
      g.quadraticCurveTo(128, 178, 128 - wSmile + 6, 175);
      g.closePath();
      g.fill();

      /* Hilera inferior sutil de dientes */
      g.fillStyle = '#cfd2d9';
      g.beginPath();
      g.moveTo(128 - wSmile + 12, 179);
      g.quadraticCurveTo(128, 181, 128 + wSmile - 12, 179);
      g.lineTo(128 + wSmile - 14, 188);
      g.lineTo(128 - wSmile + 14, 188);
      g.closePath();
      g.fill();

      /* Divisiones finas entre dientes */
      g.strokeStyle = 'rgba(70,74,82,0.72)';
      g.lineWidth = 1.6;
      g.beginPath();
      const teethX = [-27, -18, -9, 0, 9, 18, 27];
      for (let ti = 0; ti < teethX.length; ti++) {
        const tx = 128 + teethX[ti];
        g.moveTo(tx, 162);
        g.lineTo(tx, 176);
      }
      g.stroke();
      g.restore();

      /* Contorno marcado de labios y comisuras */
      drawMouth();
      g.strokeStyle = K;
      g.lineWidth = 4.2;
      g.stroke();

      /* Labio inferior iluminado */
      g.strokeStyle = '#6c6f77';
      g.lineWidth = 4.5;
      g.beginPath();
      g.moveTo(106, 169 + dSmile);
      g.quadraticCurveTo(128, 173 + dSmile, 150, 169 + dSmile);
      g.stroke();
    }

    /* Highlight sutil de barbilla esculpida sobre la barba */
    g.fillStyle = 'rgba(56,58,64,0.45)';
    g.beginPath();
    g.ellipse(128, 224, 24, 10, 0, 0, 7);
    g.fill();

    g.restore();
  }

  const tex = markShared(new THREE.CanvasTexture(fc));
  tex.encoding = THREE.sRGBEncoding;
  const mat = markShared(new THREE.MeshLambertMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  }));
  return { mat };
})();

/* ---------- Textura de Pelo GigaChad 512x256 (peinado hacia atrás pintado al ras, sienes, patillas y nuca fade) ---------- */
const gigaHairAtlas = (() => {
  const W = 512, H = 256;
  const hc = document.createElement('canvas');
  hc.width = W;
  hc.height = H;
  const g = hc.getContext('2d');
  g.lineCap = 'round';
  g.lineJoin = 'round';

  /* Base de pelo oscuro monocromático con degradado de fade hacia abajo */
  const baseGrad = g.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0.0, '#1d1e24');
  baseGrad.addColorStop(0.45, '#15151a');
  baseGrad.addColorStop(0.78, '#19191f');
  baseGrad.addColorStop(1.0, '#23242a');
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, W, H);

  /* Sombras laterales de volumen y brillo superior peinado hacia atrás */
  const topSheen = g.createRadialGradient(W * 0.5, H * 0.28, 18, W * 0.5, H * 0.28, 145);
  topSheen.addColorStop(0, 'rgba(72,75,84,0.45)');
  topSheen.addColorStop(0.6, 'rgba(42,44,50,0.20)');
  topSheen.addColorStop(1, 'rgba(18,18,22,0)');
  g.fillStyle = topSheen;
  g.fillRect(0, 0, W, H);

  /* Hebras peinadas hacia atrás en frente/coronilla y degradado atrás (envuelto sin costura en x=0/W) */
  for (let i = 0; i < 160; i++) {
    const x0 = ((i * 73) % W);
    const y0 = 12 + ((i * 37) % 140);
    const isLight = (i % 3) === 0;
    g.strokeStyle = isLight
      ? 'rgba(84,88,98,0.34)'
      : 'rgba(10,10,13,0.58)';
    g.lineWidth = isLight ? 2.0 : 3.2;

    const drawStroke = ox => {
      g.beginPath();
      if (ox > 155 && ox < 357) {
        /* Frente y coronilla: peinado hacia arriba y atrás */
        const lean = (ox - 256) * 0.14;
        g.moveTo(ox, y0 + 24);
        g.quadraticCurveTo(ox + lean * 0.4, y0, ox + lean, Math.max(2, y0 - 44));
      } else {
        /* Costados y nuca: peinado hacia atrás y abajo */
        const dir = ox <= 155 ? -1 : 1;
        g.moveTo(ox, y0);
        g.quadraticCurveTo(ox + dir * 16, y0 + 18, ox + dir * 32, Math.min(H - 6, y0 + 42));
      }
      g.stroke();
    };
    drawStroke(x0);
    if (x0 < 45) drawStroke(x0 + W);
    if (x0 > W - 45) drawStroke(x0 - W);
  }

  /* Recorte limpio (destination-out) para frente, rostro, orejas y nuca fade como la foto de referencia */
  g.save();
  g.globalCompositeOperation = 'destination-out';

  /* A) Abertura frontal de rostro + línea de pelo peinado hacia atrás + sienes y patillas */
  const drawFaceCutout = () => {
    g.beginPath();
    g.moveTo(182, H);                    // borde interno patilla izq
    g.lineTo(186, 206);                  // sube delante de oreja
    g.quadraticCurveTo(192, 168, 198, 146); // sien izq
    g.quadraticCurveTo(205, 118, 224, 116); // entrada sutil izq
    g.quadraticCurveTo(244, 116, 256, 124); // centro frente (nacimiento suave)
    g.quadraticCurveTo(268, 116, 288, 116); // entrada sutil der
    g.quadraticCurveTo(307, 118, 314, 146); // sien der
    g.quadraticCurveTo(320, 168, 326, 206); // baja delante de oreja
    g.lineTo(330, H);                    // borde interno patilla der
    g.closePath();
  };
  drawFaceCutout();
  g.fillStyle = '#000';
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.stroke();

  /* B) Contorno inferior detrás de orejas y nuca (fade limpio arriba del cuello) */
  const drawNapeCutout = () => {
    g.beginPath();
    g.moveTo(-10, 196);
    g.quadraticCurveTo(64, 196, 112, 184);  // nuca -> detrás oreja izq
    g.quadraticCurveTo(140, 174, 162, 208); // arco sobre oreja izq -> patilla izq
    g.lineTo(166, H + 4);
    g.lineTo(-10, H + 4);
    g.closePath();

    g.moveTo(W + 10, 196);
    g.quadraticCurveTo(W - 64, 196, W - 112, 184); // nuca -> detrás oreja der
    g.quadraticCurveTo(W - 140, 174, W - 162, 208); // arco sobre oreja der -> patilla der
    g.lineTo(W - 166, H + 4);
    g.lineTo(W + 10, H + 4);
    g.closePath();
  };
  drawNapeCutout();
  g.fillStyle = '#000';
  g.fill();
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(0,0,0,0.5)';
  g.stroke();
  g.restore();

  const tex = markShared(new THREE.CanvasTexture(hc));
  tex.encoding = THREE.sRGBEncoding;
  tex.wrapS = THREE.RepeatWrapping;
  const mat = markShared(new THREE.MeshLambertMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  }));
  return { mat };
})();

const EM = ['', '😄', '😨', '😠', '😵', '🤪'];
const emojiTexCache = {};
function etex(e) {
  if (emojiTexCache[e]) return emojiTexCache[e];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.font = '48px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(EM[e], 32, 34);
  const t = markShared(new THREE.CanvasTexture(c));
  t.encoding = THREE.sRGBEncoding;
  emojiTexCache[e] = t;
  return t;
}

export function setF(g, e) {
  if (g && g.fm && g.fe !== e) {
    g.fe = e;
    const frames = g.faceFrames || faceAtlas.frames;
    g.fm.geometry = frames[e] || frames[0];
  }
}

export function bubble(g, e) {
  if (!g) return;
  if (!g.bb) {
    g.bb = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    g.bb.scale.set(0.7, 0.7, 1);
    g.bb.position.y = 2.38;
    g.add(g.bb);
  }
  g.bb.material.map = etex(e);
  g.bb.material.needsUpdate = true;
  g.bb.visible = true;
  g.bt = 2.2;
}

/* ---------- Definición anatómica de los 17 huesos ---------- */
export const BONE_DEFS = [
  { name: 'hips',      parent: -1, pos: [0,     0.88, 0] }, // 0
  { name: 'spine',     parent: 0,  pos: [0,     0.22, 0] }, // 1 (bind Y = 1.10)
  { name: 'chest',     parent: 1,  pos: [0,     0.28, 0] }, // 2 (bind Y = 1.38)
  { name: 'neck',      parent: 2,  pos: [0,     0.20, 0] }, // 3 (bind Y = 1.58)
  { name: 'head',      parent: 3,  pos: [0,     0.14, 0] }, // 4 (bind Y = 1.72)
  { name: 'upperArmL', parent: 2,  pos: [-0.31, 0.12, 0] }, // 5 (bind -0.31, 1.50, 0)
  { name: 'lowerArmL', parent: 5,  pos: [0,    -0.30, 0] }, // 6 (bind -0.31, 1.20, 0)
  { name: 'handL',     parent: 6,  pos: [0,    -0.27, 0] }, // 7 (bind -0.31, 0.93, 0)
  { name: 'upperArmR', parent: 2,  pos: [0.31,  0.12, 0] }, // 8 (bind +0.31, 1.50, 0)
  { name: 'lowerArmR', parent: 8,  pos: [0,    -0.30, 0] }, // 9 (bind +0.31, 1.20, 0)
  { name: 'handR',     parent: 9,  pos: [0,    -0.27, 0] }, // 10 (bind +0.31, 0.93, 0)
  { name: 'thighL',    parent: 0,  pos: [-0.14,-0.04, 0] }, // 11 (bind -0.14, 0.84, 0)
  { name: 'shinL',     parent: 11, pos: [0,    -0.40, 0] }, // 12 (bind -0.14, 0.44, 0)
  { name: 'footL',     parent: 12, pos: [0,    -0.38, 0] }, // 13 (bind -0.14, 0.06, 0)
  { name: 'thighR',    parent: 0,  pos: [0.14, -0.04, 0] }, // 14 (bind +0.14, 0.84, 0)
  { name: 'shinR',     parent: 14, pos: [0,    -0.40, 0] }, // 15 (bind +0.14, 0.44, 0)
  { name: 'footR',     parent: 15, pos: [0,    -0.38, 0] }  // 16 (bind +0.14, 0.06, 0)
];

export const BONE_INDEX = {};
for (let i = 0; i < BONE_DEFS.length; i++) BONE_INDEX[BONE_DEFS[i].name] = i;

/* ---------- Cache de materiales con skinning: true (obligatorio en Three.js r128) ---------- */
const skinnedMats = {};
export function getSkinnedMat(hex) {
  let m = skinnedMats[hex];
  if (!m) {
    m = markShared(new THREE.MeshLambertMaterial({ color: hex, skinning: true }));
    skinnedMats[hex] = m;
  }
  return m;
}

/* ---------- Constructor de Malla Low-Poly Lofted con Pesos Esqueléticos ---------- */
function buildBodyGeometry(style = 'casual') {
  const isJacket = style === 'jacket';
  const pos = [];
  const sIdx = [];
  const sWgt = [];
  const triGroups = [[], [], [], [], []]; // 0:skin, 1:shirt, 2:pants, 3:shoes, 4:detail

  function pushVert(x, y, z, i0, w0, i1, w1, i2 = 0, w2 = 0) {
    const sum = w0 + w1 + w2 || 1;
    const idx = pos.length / 3;
    pos.push(x, y, z);
    sIdx.push(i0, i1, i2, 0);
    sWgt.push(w0 / sum, w1 / sum, w2 / sum, 0);
    return idx;
  }

  function addTri(matIdx, a, b, c) {
    triGroups[matIdx].push(a, b, c);
  }

  function addQuad(matIdx, a, b, c, d) {
    triGroups[matIdx].push(a, b, c, a, c, d);
  }

  /* Loft de secciones elípticas/octogonales */
  function buildLoft(rings, segs, capBottomMat, capTopMat) {
    const ringVerts = [];
    for (let r = 0; r < rings.length; r++) {
      const rg = rings[r];
      const cx = rg.cx || 0;
      const cy = rg.cy;
      const cz = rg.cz || 0;
      const rx = rg.rx;
      const rz = rg.rz;
      const vs = [];
      for (let k = 0; k < segs; k++) {
        const th = (k / segs) * Math.PI * 2 + (rg.phase || 0);
        const cs = Math.cos(th);
        const sn = Math.sin(th);
        const px = cx + cs * rx;
        const pz = cz + sn * rz + (rg.frontPush && sn > 0 ? sn * rg.frontPush : 0);
        vs.push(pushVert(px, cy, pz, rg.i0, rg.w0, rg.i1 || 0, rg.w1 || 0, rg.i2 || 0, rg.w2 || 0));
      }
      ringVerts.push(vs);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const mat = rings[r + 1].mat != null ? rings[r + 1].mat : rings[r].mat;
      const A = ringVerts[r];
      const B = ringVerts[r + 1];
      for (let k = 0; k < segs; k++) {
        const k1 = (k + 1) % segs;
        addQuad(mat, A[k], B[k], B[k1], A[k1]);
      }
    }
    if (capBottomMat != null) {
      const r0 = rings[0];
      const v0 = ringVerts[0];
      const center = pushVert(r0.cx || 0, r0.cy, r0.cz || 0, r0.i0, r0.w0, r0.i1 || 0, r0.w1 || 0, r0.i2 || 0, r0.w2 || 0);
      for (let k = 0; k < segs; k++) {
        addTri(capBottomMat, center, v0[k], v0[(k + 1) % segs]);
      }
    }
    if (capTopMat != null) {
      const rL = rings[rings.length - 1];
      const vL = ringVerts[ringVerts.length - 1];
      const center = pushVert(rL.cx || 0, rL.cy, rL.cz || 0, rL.i0, rL.w0, rL.i1 || 0, rL.w1 || 0, rL.i2 || 0, rL.w2 || 0);
      for (let k = 0; k < segs; k++) {
        addTri(capTopMat, center, vL[(k + 1) % segs], vL[k]);
      }
    }
  }

  /* 1. Torso + Pelvis + Cinturón + Cuello (8 lados) */
  buildLoft([
    { cy: 0.78, rx: 0.21, rz: 0.145, mat: 2, i0: 0, w0: 1 },                         // base pelvis
    { cy: 0.89, rx: 0.235, rz: 0.155, mat: 2, i0: 0, w0: 0.9, i1: 1, w1: 0.1 },      // caderas
    { cy: 0.93, rx: 0.228, rz: 0.15,  mat: 4, i0: 0, w0: 0.7, i1: 1, w1: 0.3 },      // cinturón
    { cy: 1.00, rx: 0.225, rz: 0.148, mat: 1, i0: 0, w0: 0.35, i1: 1, w1: 0.65 },    // cintura baja
    { cy: 1.14, rx: 0.245, rz: 0.155, mat: 1, i0: 1, w0: 0.7, i1: 2, w1: 0.3 },      // abdomen
    { cy: 1.32, rx: 0.285, rz: 0.175, frontPush: 0.02, mat: 1, i0: 2, w0: 0.8, i1: 1, w1: 0.2 }, // pecho
    { cy: 1.48, rx: 0.305, rz: 0.168, frontPush: 0.015, mat: 1, i0: 2, w0: 0.95, i1: 3, w1: 0.05 }, // hombros
    { cy: 1.54, rx: 0.155, rz: 0.13,  mat: 1, i0: 2, w0: 0.6, i1: 3, w1: 0.4 },      // base cuello camisa
    { cy: 1.58, rx: 0.088, rz: 0.088, mat: 0, i0: 3, w0: 0.75, i1: 2, w1: 0.25 },    // cuello bajo
    { cy: 1.67, rx: 0.084, rz: 0.086, mat: 0, i0: 4, w0: 0.7, i1: 3, w1: 0.3 }       // cuello alto dentro cabeza
  ], 8, 2, 0);

  /* 2. Brazos izquierdo (-X, hueso 5,6,7) y derecho (+X, hueso 8,9,10) (6 lados, triple anillo en codo) */
  for (let side = 0; side < 2; side++) {
    const sx = side === 0 ? -0.31 : 0.31;
    const bUp = side === 0 ? 5 : 8;
    const bLow = side === 0 ? 6 : 9;
    const bHand = side === 0 ? 7 : 10;
    const sleeveMat = 1;
    const foreMat = isJacket ? 1 : 0;
    const ph = Math.PI / 6;
    buildLoft([
      { cx: sx, cy: 0.82, cz: 0.01,  rx: 0.058, rz: 0.068, phase: ph, mat: 0, i0: bHand, w0: 0.95, i1: bLow, w1: 0.05 }, // nudillos/dedos
      { cx: sx, cy: 0.92, cz: 0.01,  rx: 0.064, rz: 0.066, phase: ph, mat: 0, i0: bHand, w0: 0.65, i1: bLow, w1: 0.35 }, // muñeca
      { cx: sx, cy: 1.04, cz: 0.0,   rx: 0.072, rz: 0.072, phase: ph, mat: foreMat, i0: bLow, w0: 0.95, i1: bHand, w1: 0.05 }, // antebrazo bajo
      { cx: sx, cy: 1.155, cz: -0.004, rx: 0.080, rz: 0.080, phase: ph, mat: foreMat, i0: bLow, w0: 0.85, i1: bUp, w1: 0.15 }, // codo inferior
      { cx: sx, cy: 1.20, cz: -0.014, rx: 0.084, rz: 0.086, phase: ph, mat: foreMat, i0: bLow, w0: 0.50, i1: bUp, w1: 0.50 }, // olécranon / codo centro
      { cx: sx, cy: 1.245, cz: -0.004, rx: 0.086, rz: 0.084, phase: ph, mat: isJacket ? 1 : 0, i0: bUp, w0: 0.85, i1: bLow, w1: 0.15 }, // codo superior
      { cx: sx, cy: 1.33, cz: 0.0,   rx: 0.095, rz: 0.095, phase: ph, mat: sleeveMat, i0: bUp, w0: 0.95, i1: 2, w1: 0.05 }, // borde manga
      { cx: sx, cy: 1.49, cz: 0.0,   rx: 0.105, rz: 0.105, phase: ph, mat: sleeveMat, i0: bUp, w0: 0.72, i1: 2, w1: 0.28 }, // deltoides
      { cx: sx * 0.78, cy: 1.54, cz: 0.0, rx: 0.095, rz: 0.095, phase: ph, mat: sleeveMat, i0: 2, w0: 0.7, i1: bUp, w1: 0.3 } // encastre hombro
    ], 6, 0, 1);
  }

  /* 3. Piernas izquierda (-X, hueso 11,12,13) y derecha (+X, hueso 14,15,16) (6 lados, triple anillo en rodilla) */
  for (let side = 0; side < 2; side++) {
    const lx = side === 0 ? -0.14 : 0.14;
    const bThigh = side === 0 ? 11 : 14;
    const bShin = side === 0 ? 12 : 15;
    const bFoot = side === 0 ? 13 : 16;
    const ph = Math.PI / 6;
    buildLoft([
      { cx: lx, cy: 0.00,  cz: 0.055, rx: 0.094, rz: 0.155, frontPush: 0.025, phase: ph, mat: 4, i0: bFoot, w0: 1 }, // suela
      { cx: lx, cy: 0.045, cz: 0.055, rx: 0.092, rz: 0.150, frontPush: 0.025, phase: ph, mat: 3, i0: bFoot, w0: 0.95, i1: bShin, w1: 0.05 }, // zapatilla
      { cx: lx, cy: 0.105, cz: 0.015, rx: 0.084, rz: 0.102, phase: ph, mat: 3, i0: bFoot, w0: 0.65, i1: bShin, w1: 0.35 }, // tobillo zapatilla
      { cx: lx, cy: 0.19,  cz: 0.0,   rx: 0.085, rz: 0.092, phase: ph, mat: 2, i0: bShin, w0: 0.95, i1: bFoot, w1: 0.05 }, // pantorrilla baja
      { cx: lx, cy: 0.29,  cz: -0.015, rx: 0.098, rz: 0.106, phase: ph, mat: 2, i0: bShin, w0: 0.95, i1: bThigh, w1: 0.05 }, // gemelo
      { cx: lx, cy: 0.385, cz: 0.004, rx: 0.095, rz: 0.100, phase: ph, mat: 2, i0: bShin, w0: 0.85, i1: bThigh, w1: 0.15 }, // rodilla inferior
      { cx: lx, cy: 0.44,  cz: 0.010, rx: 0.098, rz: 0.105, frontPush: 0.024, phase: ph, mat: 2, i0: bShin, w0: 0.52, i1: bThigh, w1: 0.48 }, // rótula / rodilla centro
      { cx: lx, cy: 0.495, cz: 0.004, rx: 0.102, rz: 0.106, phase: ph, mat: 2, i0: bThigh, w0: 0.85, i1: bShin, w1: 0.15 }, // rodilla superior
      { cx: lx, cy: 0.66,  cz: 0.0,   rx: 0.114, rz: 0.118, phase: ph, mat: 2, i0: bThigh, w0: 0.9, i1: bShin, w1: 0.1 },  // muslo
      { cx: lx, cy: 0.84,  cz: 0.0,   rx: 0.122, rz: 0.125, phase: ph, mat: 2, i0: bThigh, w0: 0.72, i1: 0, w1: 0.28 },    // cadera
      { cx: lx * 0.9, cy: 0.90, cz: 0.0, rx: 0.112, rz: 0.115, phase: ph, mat: 2, i0: 0, w0: 0.75, i1: bThigh, w1: 0.25 } // encastre pelvis
    ], 6, 4, 2);
  }

  /* Convertir a geometría no-indexada ordenada por grupo de material para facetado low-poly nítido */
  const flatPos = [];
  const flatIdx = [];
  const flatWgt = [];
  const geo = new THREE.BufferGeometry();
  let vertCursor = 0;

  for (let m = 0; m < triGroups.length; m++) {
    const tris = triGroups[m];
    const start = vertCursor;
    for (let t = 0; t < tris.length; t++) {
      const vi = tris[t];
      flatPos.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]);
      flatIdx.push(sIdx[vi * 4], sIdx[vi * 4 + 1], sIdx[vi * 4 + 2], sIdx[vi * 4 + 3]);
      flatWgt.push(sWgt[vi * 4], sWgt[vi * 4 + 1], sWgt[vi * 4 + 2], sWgt[vi * 4 + 3]);
      vertCursor++;
    }
    if (tris.length > 0) {
      geo.addGroup(start, tris.length, m);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(flatPos, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(flatIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(flatWgt, 4));
  geo.computeVertexNormals();
  return markShared(geo);
}

const BODY_GEOS = {
  casual: buildBodyGeometry('casual'),
  jacket: buildBodyGeometry('jacket')
};

/* ---------- Geometría GigaChad Hiper-Musculosa en Escala de Grises + Jeans Oscuros ---------- */
const _gigaCol = new THREE.Color();
function buildGigaChadBodyGeometry() {
  const pos = [];
  const col = [];
  const sIdx = [];
  const sWgt = [];
  const triGroups = [[], []]; // 0: piel muscular gris, 1: jeans/cinturón/botas oscuras

  function pushVert(x, y, z, shadeHex, i0, w0, i1, w1, i2 = 0, w2 = 0) {
    const sum = w0 + w1 + w2 || 1;
    const idx = pos.length / 3;
    pos.push(x, y, z);
    _gigaCol.setHex(shadeHex);
    col.push(_gigaCol.r, _gigaCol.g, _gigaCol.b);
    sIdx.push(i0, i1, i2, 0);
    sWgt.push(w0 / sum, w1 / sum, w2 / sum, 0);
    return idx;
  }

  function addTri(matIdx, a, b, c) {
    triGroups[matIdx].push(a, b, c);
  }

  function addQuad(matIdx, a, b, c, d) {
    triGroups[matIdx].push(a, b, c, a, c, d);
  }

  function shadeLerp(hexA, hexB, t) {
    const ar = (hexA >> 16) & 255, ag = (hexA >> 8) & 255, ab = hexA & 255;
    const br = (hexB >> 16) & 255, bg = (hexB >> 8) & 255, bb = hexB & 255;
    const r = Math.round(ar + (br - ar) * t);
    const g = Math.round(ag + (bg - ag) * t);
    const b = Math.round(ab + (bb - ab) * t);
    return (r << 16) | (g << 8) | b;
  }

  function buildLoft(rings, segs, capBottomMat, capTopMat) {
    const ringVerts = [];
    for (let r = 0; r < rings.length; r++) {
      const rg = rings[r];
      const cx = rg.cx || 0;
      const cy = rg.cy;
      const cz = rg.cz || 0;
      const vs = [];
      for (let k = 0; k < segs; k++) {
        const th = (k / segs) * Math.PI * 2 + (rg.phase || 0);
        const cs = Math.cos(th);
        const sn = Math.sin(th);
        let px = cx + cs * rg.rx;
        let pz = cz + sn * rg.rz;
        let vCol = rg.col;

        if (rg.sculpt) {
          const out = rg.sculpt(cs, sn, px, pz);
          if (out.dx) px += out.dx;
          if (out.dz) pz += out.dz;
          if (out.col != null) vCol = out.col;
        }
        vs.push(pushVert(px, cy, pz, vCol, rg.i0, rg.w0, rg.i1 || 0, rg.w1 || 0, rg.i2 || 0, rg.w2 || 0));
      }
      ringVerts.push(vs);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const mat = rings[r + 1].mat != null ? rings[r + 1].mat : rings[r].mat;
      const A = ringVerts[r], B = ringVerts[r + 1];
      for (let k = 0; k < segs; k++) {
        const k1 = (k + 1) % segs;
        addQuad(mat, A[k], B[k], B[k1], A[k1]);
      }
    }
    if (capBottomMat != null) {
      const r0 = rings[0], v0 = ringVerts[0];
      const center = pushVert(r0.cx || 0, r0.cy, r0.cz || 0, r0.col, r0.i0, r0.w0, r0.i1 || 0, r0.w1 || 0, r0.i2 || 0, r0.w2 || 0);
      for (let k = 0; k < segs; k++) addTri(capBottomMat, center, v0[k], v0[(k + 1) % segs]);
    }
    if (capTopMat != null) {
      const rL = rings[rings.length - 1], vL = ringVerts[ringVerts.length - 1];
      const center = pushVert(rL.cx || 0, rL.cy, rL.cz || 0, rL.col, rL.i0, rL.w0, rL.i1 || 0, rL.w1 || 0, rL.i2 || 0, rL.w2 || 0);
      for (let k = 0; k < segs; k++) addTri(capTopMat, center, vL[(k + 1) % segs], vL[k]);
    }
  }

  /* 1. Torso en V hiper-musculoso (12 lados) con sombreado claroscuro en pecho, 6-pack y dorsales */
  const sculptAb = (depth, baseLight, darkGroove) => (cs, sn) => {
    const absCs = Math.abs(cs);
    if (sn > 0.25) {
      /* Frente: dos columnas abdominales con surco línea alba al centro */
      const centerGroove = Math.exp(-Math.pow(absCs * 3.8, 2));
      const sideEdge = Math.max(0, 1 - Math.abs(absCs - 0.36) * 2.5);
      const dz = (sideEdge * 0.026 - centerGroove * 0.018) * depth;
      const t = cl(centerGroove * 0.92, 0, 1);
      return { dz, col: shadeLerp(baseLight, darkGroove, t) };
    }
    if (sn < -0.25) {
      /* Espalda: surco espinal central y lumbares */
      const spineGroove = Math.exp(-Math.pow(absCs * 4.2, 2));
      const latBump = Math.max(0, 1 - Math.abs(absCs - 0.48) * 2.2);
      const dz = -(latBump * 0.022 - spineGroove * 0.020) * depth;
      return { dz, col: shadeLerp(baseLight, darkGroove, cl(spineGroove * 0.85, 0, 1)) };
    }
    /* Laterales / oblicuos sombreados */
    return { col: shadeLerp(baseLight, darkGroove, 0.52) };
  };

  const sculptPec = (baseLight, darkGroove) => (cs, sn) => {
    const absCs = Math.abs(cs);
    if (sn > 0.18) {
      /* Pectorales dobles grandes con hendidura esternal oscura en el medio */
      const sternum = Math.exp(-Math.pow(absCs * 4.4, 2));
      const pecPeak = Math.max(0, 1 - Math.abs(absCs - 0.44) * 2.1);
      const dz = pecPeak * 0.058 - sternum * 0.026;
      return { dz, col: shadeLerp(baseLight, darkGroove, cl(sternum * 0.96, 0, 1)) };
    }
    if (sn < -0.18) {
      /* Dorsales anchos y surco espinal profundo (visible en 3ª persona) */
      const spineGroove = Math.exp(-Math.pow(absCs * 4.5, 2));
      const latPeak = Math.max(0, 1 - Math.abs(absCs - 0.52) * 2.0);
      const dz = -(latPeak * 0.045 - spineGroove * 0.028);
      return { dz, col: shadeLerp(baseLight, darkGroove, cl(spineGroove * 0.92, 0, 1)) };
    }
    return { col: shadeLerp(baseLight, darkGroove, 0.45) };
  };

  buildLoft([
    { cy: 0.78, rx: 0.215, rz: 0.148, col: 0x222429, mat: 1, i0: 0, w0: 1 },                        // base pelvis jeans
    { cy: 0.89, rx: 0.238, rz: 0.158, col: 0x2c2f36, mat: 1, i0: 0, w0: 0.9, i1: 1, w1: 0.1 },     // caderas jeans
    { cy: 0.94, rx: 0.232, rz: 0.152, col: 0x16171b, mat: 1, i0: 0, w0: 0.7, i1: 1, w1: 0.3 },     // cinturón oscuro
    { cy: 0.965, rx: 0.218, rz: 0.142, col: 0x28282d, mat: 0, i0: 0, w0: 0.45, i1: 1, w1: 0.55 },  // transición cintura baja
    { cy: 1.02, rx: 0.222, rz: 0.145, col: 0x8e9096, mat: 0, i0: 1, w0: 0.75, i1: 0, w1: 0.25, sculpt: sculptAb(1.0, 0x9fa2a8, 0x242429) },  // abs bajo
    { cy: 1.09, rx: 0.236, rz: 0.150, col: 0x52545a, mat: 0, i0: 1, w0: 0.85, i1: 2, w1: 0.15, sculpt: sculptAb(0.35, 0x62646b, 0x1e1e23) }, // surco horizontal abs
    { cy: 1.15, rx: 0.255, rz: 0.160, col: 0x9fa2a8, mat: 0, i0: 1, w0: 0.65, i1: 2, w1: 0.35, sculpt: sculptAb(1.15, 0xa8abb2, 0x232328) }, // abs medio
    { cy: 1.21, rx: 0.268, rz: 0.164, col: 0x45474d, mat: 0, i0: 2, w0: 0.55, i1: 1, w1: 0.45, sculpt: sculptAb(0.25, 0x56585f, 0x1a1a1f) }, // corte bajo pectorales
    { cy: 1.33, rx: 0.325, rz: 0.188, col: 0xb6b8be, mat: 0, i0: 2, w0: 0.85, i1: 1, w1: 0.15, sculpt: sculptPec(0xb8babf, 0x202025) },       // pectorales / dorsales
    { cy: 1.44, rx: 0.348, rz: 0.185, col: 0xb4b6bc, mat: 0, i0: 2, w0: 0.95, i1: 3, w1: 0.05, sculpt: sculptPec(0xb4b6bc, 0x26262c) },       // pecho alto / espalda V
    { cy: 1.52, rx: 0.275, rz: 0.155, col: 0x86888e, mat: 0, i0: 2, w0: 0.65, i1: 3, w1: 0.35, sculpt: (cs, sn) => ({ col: sn < 0 ? 0x6c6e74 : 0x909298 }) }, // trapecios masivos
    { cy: 1.58, rx: 0.116, rz: 0.110, col: 0x76787e, mat: 0, i0: 3, w0: 0.78, i1: 2, w1: 0.22 },   // cuello musculoso base
    { cy: 1.67, rx: 0.106, rz: 0.104, col: 0x888a90, mat: 0, i0: 4, w0: 0.70, i1: 3, w1: 0.30 }    // cuello alto
  ], 12, 1, 0);

  /* 2. Brazos descubiertos hiper-musculosos (8 lados, triple anillo en codo) */
  for (let side = 0; side < 2; side++) {
    const sx = side === 0 ? -0.325 : 0.325;
    const bUp = side === 0 ? 5 : 8;
    const bLow = side === 0 ? 6 : 9;
    const bHand = side === 0 ? 7 : 10;
    const ph = Math.PI / 8;
    const armCol = (cs, sn) => {
      const outer = (side === 0 ? cs < -0.2 : cs > 0.2);
      const base = outer ? 0xb0b2b8 : 0x787a80;
      const shade = sn < -0.35 ? 0x484a50 : sn > 0.35 ? base : shadeLerp(base, 0x2b2b30, 0.45);
      return { col: shade };
    };
    buildLoft([
      { cx: sx, cy: 0.82, cz: 0.01,  rx: 0.066, rz: 0.074, phase: ph, col: 0x7a7c82, mat: 0, i0: bHand, w0: 0.95, i1: bLow, w1: 0.05 }, // puño
      { cx: sx, cy: 0.92, cz: 0.01,  rx: 0.070, rz: 0.070, phase: ph, col: 0x585a60, mat: 0, i0: bHand, w0: 0.65, i1: bLow, w1: 0.35 }, // muñeca
      { cx: sx, cy: 1.05, cz: 0.0,   rx: 0.088, rz: 0.088, phase: ph, col: 0x989aa0, mat: 0, i0: bLow, w0: 0.95, i1: bHand, w1: 0.05, sculpt: armCol }, // antebrazo musculoso
      { cx: sx, cy: 1.155, cz: -0.004, rx: 0.094, rz: 0.094, phase: ph, col: 0x62646a, mat: 0, i0: bLow, w0: 0.85, i1: bUp, w1: 0.15 }, // codo inferior
      { cx: sx, cy: 1.20, cz: -0.016, rx: 0.096, rz: 0.098, phase: ph, col: 0x45474c, mat: 0, i0: bLow, w0: 0.50, i1: bUp, w1: 0.50 }, // olécranon / codo
      { cx: sx, cy: 1.245, cz: -0.004, rx: 0.102, rz: 0.100, phase: ph, col: 0x66686e, mat: 0, i0: bUp, w0: 0.85, i1: bLow, w1: 0.15 }, // codo superior
      { cx: sx, cy: 1.33, cz: 0.005, rx: 0.118, rz: 0.118, phase: ph, col: 0xb2b4ba, mat: 0, i0: bUp, w0: 0.95, i1: bLow, w1: 0.05, sculpt: armCol }, // bíceps/tríceps pico
      { cx: sx, cy: 1.41, cz: 0.0,   rx: 0.110, rz: 0.110, phase: ph, col: 0x42444a, mat: 0, i0: bUp, w0: 0.90, i1: 2, w1: 0.10 }, // surco deltoides-bíceps
      { cx: sx, cy: 1.49, cz: 0.0,   rx: 0.132, rz: 0.128, phase: ph, col: 0xb8babf, mat: 0, i0: bUp, w0: 0.72, i1: 2, w1: 0.28, sculpt: armCol }, // deltoides grande
      { cx: sx * 0.78, cy: 1.54, cz: 0.0, rx: 0.110, rz: 0.110, phase: ph, col: 0x686a70, mat: 0, i0: 2, w0: 0.7, i1: bUp, w1: 0.3 } // encastre hombro
    ], 8, 0, 0);
  }

  /* 3. Piernas con jeans gris carbón oscuro (8 lados, triple anillo en rodilla) */
  for (let side = 0; side < 2; side++) {
    const lx = side === 0 ? -0.145 : 0.145;
    const bThigh = side === 0 ? 11 : 14;
    const bShin = side === 0 ? 12 : 15;
    const bFoot = side === 0 ? 13 : 16;
    const ph = Math.PI / 8;
    const jeanCol = (cs, sn) => ({
      col: sn > 0.35 ? 0x3b3f47 : sn < -0.35 ? 0x22242a : 0x2b2e35
    });
    buildLoft([
      { cx: lx, cy: 0.00,  cz: 0.055, rx: 0.098, rz: 0.160, phase: ph, col: 0x16171a, mat: 1, i0: bFoot, w0: 1 }, // suela bota
      { cx: lx, cy: 0.048, cz: 0.055, rx: 0.096, rz: 0.154, phase: ph, col: 0x222429, mat: 1, i0: bFoot, w0: 0.95, i1: bShin, w1: 0.05 }, // bota oscura
      { cx: lx, cy: 0.105, cz: 0.015, rx: 0.088, rz: 0.105, phase: ph, col: 0x1c1e22, mat: 1, i0: bFoot, w0: 0.65, i1: bShin, w1: 0.35 }, // tobillo
      { cx: lx, cy: 0.19,  cz: 0.0,   rx: 0.090, rz: 0.096, phase: ph, col: 0x282b31, mat: 1, i0: bShin, w0: 0.95, i1: bFoot, w1: 0.05, sculpt: jeanCol },
      { cx: lx, cy: 0.29,  cz: -0.015, rx: 0.106, rz: 0.114, phase: ph, col: 0x343840, mat: 1, i0: bShin, w0: 0.95, i1: bThigh, w1: 0.05, sculpt: jeanCol }, // gemelo
      { cx: lx, cy: 0.385, cz: 0.004, rx: 0.102, rz: 0.106, phase: ph, col: 0x24272d, mat: 1, i0: bShin, w0: 0.85, i1: bThigh, w1: 0.15 }, // rodilla inferior
      { cx: lx, cy: 0.44,  cz: 0.012, rx: 0.106, rz: 0.112, phase: ph, col: 0x42464f, mat: 1, i0: bShin, w0: 0.52, i1: bThigh, w1: 0.48, sculpt: (cs, sn) => ({ dz: sn > 0 ? sn * 0.025 : 0, col: sn > 0.25 ? 0x444852 : 0x1e2025 }) }, // rótula
      { cx: lx, cy: 0.495, cz: 0.004, rx: 0.110, rz: 0.112, phase: ph, col: 0x262930, mat: 1, i0: bThigh, w0: 0.85, i1: bShin, w1: 0.15 }, // rodilla superior
      { cx: lx, cy: 0.66,  cz: 0.0,   rx: 0.128, rz: 0.130, phase: ph, col: 0x383c44, mat: 1, i0: bThigh, w0: 0.9, i1: bShin, w1: 0.1, sculpt: jeanCol }, // cuádriceps
      { cx: lx, cy: 0.84,  cz: 0.0,   rx: 0.132, rz: 0.134, phase: ph, col: 0x2e3138, mat: 1, i0: bThigh, w0: 0.72, i1: 0, w1: 0.28, sculpt: jeanCol },
      { cx: lx * 0.9, cy: 0.90, cz: 0.0, rx: 0.118, rz: 0.120, phase: ph, col: 0x22242a, mat: 1, i0: 0, w0: 0.75, i1: bThigh, w1: 0.25 }
    ], 8, 1, 1);
  }

  const flatPos = [];
  const flatCol = [];
  const flatIdx = [];
  const flatWgt = [];
  const geo = new THREE.BufferGeometry();
  let vertCursor = 0;

  for (let m = 0; m < triGroups.length; m++) {
    const tris = triGroups[m];
    const start = vertCursor;
    for (let t = 0; t < tris.length; t++) {
      const vi = tris[t];
      flatPos.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]);
      flatCol.push(col[vi * 3], col[vi * 3 + 1], col[vi * 3 + 2]);
      flatIdx.push(sIdx[vi * 4], sIdx[vi * 4 + 1], sIdx[vi * 4 + 2], sIdx[vi * 4 + 3]);
      flatWgt.push(sWgt[vi * 4], sWgt[vi * 4 + 1], sWgt[vi * 4 + 2], sWgt[vi * 4 + 3]);
      vertCursor++;
    }
    if (tris.length > 0) geo.addGroup(start, tris.length, m);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(flatPos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(flatCol, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(flatIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(flatWgt, 4));
  geo.computeVertexNormals();
  return markShared(geo);
}

BODY_GEOS.gigachad = buildGigaChadBodyGeometry();

const gigaSkinMat = markShared(new THREE.MeshPhongMaterial({
  color: 0xffffff,
  specular: 0x52565e,
  shininess: 28,
  skinning: true,
  vertexColors: true
}));
const gigaClothMat = markShared(new THREE.MeshLambertMaterial({
  color: 0xffffff,
  skinning: true,
  vertexColors: true
}));
const gigaHeadMat = markShared(new THREE.MeshPhongMaterial({
  color: 0xffffff,
  specular: 0x444850,
  shininess: 20,
  vertexColors: true
}));

/* ---------- Cabeza Low-Poly Esculpida + Peinados Low-Poly Compartidos ---------- */
const HEAD_GEO = (() => {
  /* Cabeza facetada centrada en (0, 0, 0) relativo al hueso head (bind Y = 1.72) */
  const rings = [
    { cy: -0.15, cz: 0.015, rx: 0.105, rz: 0.115 }, // mentón / mandíbula inferior
    { cy: -0.08, cz: 0.015, rx: 0.165, rz: 0.175 }, // pómulos / mandíbula
    { cy:  0.00, cz: 0.005, rx: 0.190, rz: 0.195 }, // zona ojos
    { cy:  0.10, cz: 0.000, rx: 0.185, rz: 0.195 }, // frente
    { cy:  0.18, cz: -0.005, rx: 0.145, rz: 0.160 }, // corona baja
    { cy:  0.22, cz: -0.010, rx: 0.075, rz: 0.085 }  // coronilla
  ];
  const segs = 8;
  const pos = [];
  const tris = [];
  const ringVs = [];
  for (let r = 0; r < rings.length; r++) {
    const rg = rings[r];
    const vs = [];
    for (let k = 0; k < segs; k++) {
      const th = (k / segs) * Math.PI * 2 + Math.PI / segs;
      vs.push(pos.length / 3);
      pos.push(Math.cos(th) * rg.rx, rg.cy, rg.cz + Math.sin(th) * rg.rz);
    }
    ringVs.push(vs);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const A = ringVs[r], B = ringVs[r + 1];
    for (let k = 0; k < segs; k++) {
      const k1 = (k + 1) % segs;
      tris.push(A[k], B[k], B[k1], A[k], B[k1], A[k1]);
    }
  }
  const cBot = pos.length / 3; pos.push(0, -0.16, 0.015);
  for (let k = 0; k < segs; k++) tris.push(cBot, ringVs[0][k], ringVs[0][(k + 1) % segs]);
  const cTop = pos.length / 3; pos.push(0, 0.23, -0.01);
  const topR = ringVs[ringVs.length - 1];
  for (let k = 0; k < segs; k++) tris.push(cTop, topR[(k + 1) % segs], topR[k]);

  /* Nariz y orejas fusionadas en la misma geometría (ahorra 3 draw calls por humanoide) */
  const sph = new THREE.SphereGeometry(1, 8, 6);
  const sp = sph.attributes.position, si = sph.index.array;
  const addBlob = (sx, sy, sz, px, py, pz) => {
    const base = pos.length / 3;
    for (let i = 0; i < sp.count; i++) pos.push(sp.getX(i) * sx + px, sp.getY(i) * sy + py, sp.getZ(i) * sz + pz);
    for (let i = 0; i < si.length; i++) tris.push(base + si[i]);
  };
  addBlob(0.032, 0.036, 0.042, 0, -0.025, 0.21);
  addBlob(0.028, 0.052, 0.04, -0.195, -0.005, 0);
  addBlob(0.028, 0.052, 0.04, 0.195, -0.005, 0);
  sph.dispose();

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(tris);
  const nonIdx = g.toNonIndexed();
  g.dispose();
  nonIdx.computeVertexNormals();
  return markShared(nonIdx);
})();

const HAIR_GEOS = (() => {
  /* 0: Corte clásico / fade */
  const g0 = markShared(new THREE.SphereGeometry(0.208, 8, 6, 0, Math.PI * 2, 0, 1.38).toNonIndexed());
  g0.computeVertexNormals();
  /* 1: Jopo / copete */
  const g1 = markShared(new THREE.BoxGeometry(0.36, 0.16, 0.39).toNonIndexed());
  g1.translate(0, 0.16, 0.02);
  g1.computeVertexNormals();
  /* 2: Melena / bob */
  const g2 = markShared(new THREE.CylinderGeometry(0.205, 0.23, 0.34, 8).toNonIndexed());
  g2.translate(0, 0.06, -0.025);
  g2.computeVertexNormals();
  /* 3: Buzz / militar corto */
  const g3 = markShared(new THREE.SphereGeometry(0.198, 8, 5, 0, Math.PI * 2, 0, 1.2).toNonIndexed());
  g3.computeVertexNormals();
  /* 4: Rulos / afro */
  const g4 = markShared(new THREE.DodecahedronGeometry(0.245, 0).toNonIndexed());
  g4.translate(0, 0.08, -0.015);
  g4.computeVertexNormals();
  return [g0, g1, g2, g3, g4];
})();

const HAIR_COLORS = [0x151515, 0x3b2314, 0x6d4220, 0xd8b467, 0x7c1d18, 0x263238];
const SHOE_COLORS = [0x1d1f24, 0x2a2f3a, 0x3b2820, 0xeaeaea, 0x1565c0];

function buildCopHat(headBone) {
  const cap = new THREE.Group();
  const crown = new THREE.Mesh(UNIT_BOX, M(0x141d52));
  crown.scale.set(0.38, 0.14, 0.40);
  crown.position.set(0, 0.22, -0.01);
  cap.add(crown);

  const band = new THREE.Mesh(UNIT_BOX, M(0x0c112e));
  band.scale.set(0.395, 0.05, 0.41);
  band.position.set(0, 0.155, -0.005);
  cap.add(band);

  const visor = new THREE.Mesh(UNIT_BOX, M(0x111111));
  visor.scale.set(0.35, 0.025, 0.18);
  visor.position.set(0, 0.135, 0.22);
  visor.rotation.x = 0.18;
  cap.add(visor);

  const badge = new THREE.Mesh(UNIT_BOX, M(0xffd54f));
  badge.scale.set(0.06, 0.06, 0.02);
  badge.position.set(0, 0.22, 0.195);
  cap.add(badge);

  headBone.add(cap);
  return cap;
}

/* ---------- Cabeza GigaChad Esculpida (gran mandíbula cuadrada, pómulos, barba y pelo pintados al ras) ---------- */
const { geo: GIGACHAD_HEAD_GEO, faceFrames: GIGACHAD_FACE_FRAMES, hairGeo: GIGACHAD_HAIR_GEO } = (() => {
  const rings = [
    { cy: -0.205, cz: 0.068, rx: 0.148, rz: 0.118, col: 0x151519, jaw: 1.0 }, // base del mentón cuadrado saliente
    { cy: -0.155, cz: 0.062, rx: 0.184, rz: 0.148, col: 0x18181c, jaw: 1.0 }, // gran mandíbula inferior
    { cy: -0.095, cz: 0.042, rx: 0.194, rz: 0.165, col: 0x1c1c21, jaw: 0.85 }, // ángulo mandibular ancho + boca
    { cy: -0.032, cz: 0.022, rx: 0.180, rz: 0.172, col: 0x6c6e74, cheekHollow: true }, // mejillas hundidas
    { cy:  0.030, cz: 0.015, rx: 0.198, rz: 0.184, col: 0xa4a6ac, cheekBone: true },   // pómulos altos marcados
    { cy:  0.090, cz: 0.014, rx: 0.184, rz: 0.186, col: 0x989aa0, brow: true },        // arco superciliar fuerte
    { cy:  0.155, cz: 0.002, rx: 0.168, rz: 0.178, col: 0x8e9096, hairline: true },    // frente alta / nacimiento del pelo
    { cy:  0.212, cz: -0.012, rx: 0.136, rz: 0.154, col: 0x1a1a1f, hairTop: true },    // cráneo peinado hacia atrás
    { cy:  0.242, cz: -0.020, rx: 0.072, rz: 0.092, col: 0x24242a, hairTop: true }     // coronilla
  ];

  function evalPoint(r, th) {
    const rg = rings[r];
    const cs = Math.cos(th), sn = Math.sin(th);
    const absCs = Math.abs(cs);
    let px = cs * rg.rx;
    let pz = rg.cz + sn * rg.rz;
    let hex = rg.col;

    /* Gran mandíbula cuadrada y mentón prominente */
    if (rg.jaw && sn > -0.15) {
      const frontAmt = Math.max(0, sn);
      const jawCorner = Math.exp(-Math.pow((absCs - 0.68) * 3.2, 2));
      px *= 1 + jawCorner * 0.12 * rg.jaw;
      pz += (frontAmt * 0.024 + jawCorner * 0.016) * rg.jaw;
    }
    /* Mejillas hundidas debajo del pómulo */
    if (rg.cheekHollow && absCs > 0.42 && sn > -0.1) {
      const hollow = Math.exp(-Math.pow((absCs - 0.68) * 3.0, 2));
      px *= 1 - hollow * 0.075;
      pz -= hollow * 0.012;
      hex = 0x45474d;
    }
    /* Pómulos iluminados */
    if (rg.cheekBone && sn > 0.15) {
      hex = absCs > 0.45 ? 0xb4b6bc : 0x9c9ea4;
    }
    /* Arco superciliar saliente */
    if (rg.brow && sn > 0.35) {
      pz += 0.015 * sn;
      hex = absCs < 0.4 ? 0x86888e : 0xa6a8ae;
    }
    /* Sienes, nuca y pelo pintados al ras sin bloques sobresalientes */
    if (rg.hairTop) {
      hex = (sn > -0.2 && absCs < 0.65) ? 0x26262d : 0x17171b;
    } else if (rg.hairline) {
      hex = sn > 0.32 ? 0xa4a6ac : 0x18181d;
    } else if (r >= 3 && r <= 5) {
      if (sn < -0.28) hex = r === 5 ? 0x18181c : 0x5c5e64; // nuca / pelo atrás
      else if (absCs > 0.80 && sn > -0.25 && r <= 4) hex = 0x1b1b20; // patillas pintadas al ras
      else if (absCs > 0.78 && r === 5) hex = 0x18181c; // sien con pelo
    } else if (r <= 2) {
      if (sn < -0.35) hex = 0x4c4e54; // parte trasera de la cabeza bajo la nuca
      else if (r === 2 && absCs < 0.45 && sn > 0.65) hex = 0x7a7c82; // zona boca/bigote bajo máscara
    }

    return { x: px, y: rg.cy, z: pz, hex, cs, sn };
  }

  /* 1. Geometría sólida de cabeza (16 lados) */
  const segs = 16;
  const pos = [], col = [], tris = [], ringVs = [];
  const cTmp = new THREE.Color();
  for (let r = 0; r < rings.length; r++) {
    const vs = [];
    for (let k = 0; k < segs; k++) {
      const th = (k / segs) * Math.PI * 2;
      const p = evalPoint(r, th);
      vs.push(pos.length / 3);
      pos.push(p.x, p.y, p.z);
      cTmp.setHex(p.hex);
      col.push(cTmp.r, cTmp.g, cTmp.b);
    }
    ringVs.push(vs);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const A = ringVs[r], B = ringVs[r + 1];
    for (let k = 0; k < segs; k++) {
      const k1 = (k + 1) % segs;
      tris.push(A[k], B[k], B[k1], A[k], B[k1], A[k1]);
    }
  }
  const cBot = pos.length / 3; pos.push(0, -0.21, 0.055); cTmp.setHex(0x131317); col.push(cTmp.r, cTmp.g, cTmp.b);
  for (let k = 0; k < segs; k++) tris.push(cBot, ringVs[0][k], ringVs[0][(k + 1) % segs]);
  const cTop = pos.length / 3; pos.push(0, 0.252, -0.022); cTmp.setHex(0x26262d); col.push(cTmp.r, cTmp.g, cTmp.b);
  const topR = ringVs[ringVs.length - 1];
  for (let k = 0; k < segs; k++) tris.push(cTop, topR[(k + 1) % segs], topR[k]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(tris);
  const nonIdx = g.toNonIndexed();
  g.dispose();
  nonIdx.computeVertexNormals();
  markShared(nonIdx);

  /* 2. Máscara facial curva pegada al ras del rostro (barba pintada + sonrisa con dientes + cejas) */
  const fCols = 10;
  const fRowStart = 0, fRowEnd = 6; // cubre desde base del mentón (-0.205) hasta nacimiento del pelo (+0.155)
  const thStart = Math.PI * 0.88;  // lado izquierdo de la vista frontal (-X -> u=0)
  const thEnd   = Math.PI * 0.12;  // lado derecho de la vista frontal (+X -> u=1)
  const fPos = [], fUv = [], fIdx = [];
  const fRows = fRowEnd - fRowStart;

  for (let rr = 0; rr <= fRows; rr++) {
    const r = fRowStart + rr;
    const vCoord = rr / fRows; // 0 en mentón, 1 en frente
    for (let cc = 0; cc <= fCols; cc++) {
      const uCoord = cc / fCols;
      const th = thStart + (thEnd - thStart) * uCoord;
      const p = evalPoint(r, th);
      fPos.push(p.x + p.cs * 0.0025, p.y, p.z + p.sn * 0.0025);
      fUv.push(uCoord, vCoord);
    }
  }
  const stride = fCols + 1;
  for (let rr = 0; rr < fRows; rr++) {
    for (let cc = 0; cc < fCols; cc++) {
      const a = rr * stride + cc;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      fIdx.push(a, b, c, a, c, d);
    }
  }

  const faceFrames = [0, 1, 2, 3, 4, 5].map(frameIdx => {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
    const uvArr = new Float32Array(fUv.length);
    for (let i = 0; i < fUv.length; i += 2) {
      uvArr[i] = (fUv[i] + frameIdx) / 6;
      uvArr[i + 1] = fUv[i + 1];
    }
    fg.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    fg.setIndex(fIdx);
    fg.computeVertexNormals();
    return markShared(fg);
  });

  /* 3. Casquete curvo de pelo pintado al ras (peinado hacia atrás + sienes + patillas + nuca) */
  const hCols = 24;
  const hRowStart = 3, hRowEnd = 8; // r=3 (-0.032) hasta r=8 (+0.242) + ápice coronilla (+0.252)
  const hRows = (hRowEnd - hRowStart) + 1;
  const hPos = [], hUv = [], hIdx = [];

  for (let rr = 0; rr <= hRows; rr++) {
    const vCoord = rr / hRows;
    const isApex = rr === hRows;
    const r = isApex ? hRowEnd : (hRowStart + rr);
    for (let cc = 0; cc <= hCols; cc++) {
      const uCoord = cc / hCols; // 0 y 1 = espalda (-PI/2), 0.5 = frente (+PI/2)
      const th = -Math.PI / 2 + uCoord * Math.PI * 2;
      if (isApex) {
        hPos.push(0, 0.2555, -0.022);
      } else {
        const p = evalPoint(r, th);
        const topLift = r >= 7 ? 0.0026 : 0.001;
        hPos.push(p.x + p.cs * 0.0032, p.y + topLift, p.z + p.sn * 0.0032);
      }
      hUv.push(uCoord, vCoord);
    }
  }
  const hStride = hCols + 1;
  for (let rr = 0; rr < hRows; rr++) {
    for (let cc = 0; cc < hCols; cc++) {
      const a = rr * hStride + cc;
      const b = a + hStride;
      const c = b + 1;
      const d = a + 1;
      hIdx.push(a, b, c, a, c, d);
    }
  }
  const hairGeo = new THREE.BufferGeometry();
  hairGeo.setAttribute('position', new THREE.Float32BufferAttribute(hPos, 3));
  hairGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hUv, 2));
  hairGeo.setIndex(hIdx);
  hairGeo.computeVertexNormals();
  markShared(hairGeo);

  return { geo: nonIdx, faceFrames, hairGeo };
})();

/* Nariz cincelada low-poly para GigaChad */
const GIGACHAD_NOSE_GEO = (() => {
  const g = new THREE.ConeGeometry(0.034, 0.088, 4);
  g.rotateY(Math.PI / 4);
  g.scale(0.80, 1.0, 1.25);
  const nonIdx = g.toNonIndexed();
  g.dispose();
  nonIdx.computeVertexNormals();
  return markShared(nonIdx);
})();

function buildHeadVisuals(g, skinCol, o) {
  const hv = g.rig.headVisuals;
  while (hv.children.length) hv.remove(hv.children[0]);

  if (o.skin === 'gigachad') {
    const headMesh = new THREE.Mesh(GIGACHAD_HEAD_GEO, gigaHeadMat);
    headMesh.userData.isHead = true;
    hv.add(headMesh);

    const nose = new THREE.Mesh(GIGACHAD_NOSE_GEO, M(0x989aa0));
    nose.position.set(0, 0.006, 0.208);
    nose.rotation.x = 0.22;
    hv.add(nose);

    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(UNIT_SPH, M(0x787a80));
      ear.scale.set(0.026, 0.054, 0.042);
      ear.position.set(s * 0.198, 0.005, -0.01);
      hv.add(ear);
    }

    const facePlane = new THREE.Mesh(GIGACHAD_FACE_FRAMES[0], gigaFaceAtlas.mat);
    hv.add(facePlane);

    const hairShell = new THREE.Mesh(GIGACHAD_HAIR_GEO, gigaHairAtlas.mat);
    hairShell.userData.isHair = true;
    hv.add(hairShell);

    g.faceFrames = GIGACHAD_FACE_FRAMES;
    g.fm = facePlane;
    g.fe = 0;
    return;
  }

  /* Cabeza clásica */
  const skinMat = M(skinCol);
  const headMesh = new THREE.Mesh(HEAD_GEO, skinMat);
  headMesh.userData.isHead = true;
  hv.add(headMesh);

  const facePlane = new THREE.Mesh(faceAtlas.frames[0], faceAtlas.mat);
  facePlane.position.set(0, 0.008, 0.203);
  hv.add(facePlane);

  const hairCol = o.hairCol != null ? o.hairCol : pick(HAIR_COLORS);
  const hairIdx = o.hair != null ? cl(o.hair | 0, 0, HAIR_GEOS.length - 1) : ((Math.random() * HAIR_GEOS.length) | 0);
  const hairMesh = new THREE.Mesh(HAIR_GEOS[hairIdx], M(hairCol));
  if (hairIdx === 0 || hairIdx === 3) {
    hairMesh.position.set(0, 0.04, -0.01);
  }
  hairMesh.userData.isHair = true;
  hv.add(hairMesh);

  if (hairIdx === 0 && Math.random() < 0.45 && o.hat !== 'cop') {
    const backHair = new THREE.Mesh(UNIT_BOX, M(hairCol));
    backHair.scale.set(0.36, 0.24, 0.12);
    backHair.position.set(0, -0.03, -0.15);
    hv.add(backHair);
  }

  if (o.hat === 'cop') {
    buildCopHat(hv);
  }

  g.faceFrames = faceAtlas.frames;
  g.fm = facePlane;
  g.fe = 0;
}

/* ---------- Creación del Humanoide Completo ---------- */
export function createHumanoid(shirtCol, pantsCol, skinCol, parent = null, opts = null) {
  const o = opts || {};
  const skinId = o.skin === 'gigachad' ? 'gigachad' : 'classic';
  const style = skinId === 'gigachad' ? 'gigachad' : (o.style === 'jacket' ? 'jacket' : 'casual');
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';

  /* 1. Crear 17 huesos */
  const boneList = [];
  const bones = {};
  const bindPos = [];
  for (let i = 0; i < BONE_DEFS.length; i++) {
    const d = BONE_DEFS[i];
    const b = new THREE.Bone();
    b.name = d.name;
    b.position.set(d.pos[0], d.pos[1], d.pos[2]);
    b.rotation.order = 'YXZ';
    if (d.parent >= 0) boneList[d.parent].add(b);
    boneList.push(b);
    bones[d.name] = b;
    bindPos.push([d.pos[0], d.pos[1], d.pos[2]]);
  }

  /* 2. SkinnedMesh con materiales skinning:true */
  const shoeCol = o.shoeCol != null ? o.shoeCol : pick(SHOE_COLORS);
  const classicMats = [
    getSkinnedMat(skinCol),
    getSkinnedMat(shirtCol),
    getSkinnedMat(pantsCol),
    getSkinnedMat(shoeCol),
    getSkinnedMat(0x181a1f)
  ];
  const gigaMats = [gigaSkinMat, gigaClothMat];
  const mesh = new THREE.SkinnedMesh(BODY_GEOS[style], skinId === 'gigachad' ? gigaMats : classicMats);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.add(bones.hips);

  const skeleton = new THREE.Skeleton(boneList);
  mesh.bind(skeleton);
  g.add(mesh);

  /* 3. Contenedor de visuales de cabeza (permite cambiar skin en vivo sin afectar huesos ni accesorios) */
  const headVisuals = new THREE.Group();
  bones.head.add(headVisuals);

  const baseScale = PERSON_SCALE * (skinId === 'gigachad' ? 1.06 : (o.varyBuild ? rnd(0.95, 1.05) : 1));
  g.rig = {
    bones,
    boneList,
    skeleton,
    mesh,
    headVisuals,
    skin: skinId,
    style: o.style === 'jacket' ? 'jacket' : 'casual',
    classicMats,
    gigaMats,
    baseShirtCol: shirtCol,
    baseSkinCol: skinCol,
    baseOpts: o,
    baseScale,
    bindPos,
    ragdoll: null
  };

  buildHeadVisuals(g, skinCol, Object.assign({}, o, { skin: skinId }));

  g.arms = [bones.upperArmL, bones.upperArmR];
  g.legs = [bones.thighL, bones.thighR];
  g.hg = bones.head;
  g.tor = bones.chest;
  g.handL = bones.handL;
  g.handR = bones.handR;
  g.headMount = bones.head;
  g.ia = { t: rnd(0, 9), lt: 0, ly: 0, ar: 0, ai: 0 };

  g.scale.setScalar(baseScale);
  if (parent) parent.add(g);
  return g;
}

export function setHumanoidSkin(g, skinId) {
  if (!g || !g.rig) return;
  const nextSkin = skinId === 'gigachad' ? 'gigachad' : 'classic';
  const rig = g.rig;
  rig.skin = nextSkin;
  if (nextSkin === 'gigachad') {
    rig.mesh.geometry = BODY_GEOS.gigachad;
    rig.mesh.material = rig.gigaMats;
    rig.baseScale = PERSON_SCALE * 1.06;
  } else {
    rig.mesh.geometry = BODY_GEOS[rig.style || 'casual'];
    rig.mesh.material = rig.classicMats;
    rig.baseScale = PERSON_SCALE;
  }
  buildHeadVisuals(g, rig.baseSkinCol, Object.assign({}, rig.baseOpts || {}, { skin: nextSkin }));
  g.scale.setScalar(rig.baseScale);
}

export function setShirtColor(g, hex) {
  if (!g || !g.rig || g.rig.skin === 'gigachad') return;
  const mats = g.rig.mesh.material;
  if (Array.isArray(mats) && mats.length > 1) {
    mats[1] = getSkinnedMat(hex);
  }
}

export function resetShirtColor(g) {
  if (!g || !g.rig) return;
  setShirtColor(g, g.rig.baseShirtCol);
}

export function attachToBone(g, obj, boneName, x = 0, y = 0, z = 0) {
  if (!g || !g.rig || !obj) return obj;
  const b = g.rig.bones[boneName] || g;
  obj.position.set(x, y, z);
  b.add(obj);
  return obj;
}

/* Adjunta automáticamente un objeto definido en espacio del personaje completo (0..2.2m) al hueso correcto */
export function attachAuto(g, obj, x, y, z) {
  if (!g || !g.rig || !obj) return obj;
  let boneName = 'chest';
  let by = 1.38;
  if (y >= 1.60) {
    boneName = 'head';
    by = 1.72;
  } else if (y < 1.00) {
    boneName = 'hips';
    by = 0.88;
  }
  return attachToBone(g, obj, boneName, x, y - by, z);
}

export function resetHumanoidPose(g) {
  if (!g || !g.rig) return;
  const { boneList, bindPos, baseScale } = g.rig;
  for (let i = 0; i < boneList.length; i++) {
    const b = boneList[i];
    const bp = bindPos[i];
    b.position.set(bp[0], bp[1], bp[2]);
    b.quaternion.identity();
    b.scale.set(1, 1, 1);
  }
  g.rotation.set(0, g.rotation.y || 0, 0);
  g.scale.setScalar(baseScale || PERSON_SCALE);
}

export function disposeHumanoid(g) {
  if (!g || !g.rig) return;
  if (g.rig.skeleton) {
    try { g.rig.skeleton.dispose(); } catch (_) {}
  }
}

/* ---------- Helpers biomecánicos de marcha y combate ---------- */
const _legEval = { thigh: 0, shin: 0, foot: 0 };
function evalGaitLeg(phase, isRun, amp) {
  const s = Math.sin(phase);
  const swingLift = Math.max(0, -Math.sin(phase - 1.25));
  const stanceFlex = Math.max(0, Math.sin(phase - 0.35)) * (isRun ? 0.28 : 0.16);

  if (isRun) {
    _legEval.thigh = (-s * 0.96 - 0.14) * amp;
    _legEval.shin = (0.14 + Math.pow(swingLift, 0.85) * 1.55 + stanceFlex) * amp;
    _legEval.foot = (-_legEval.shin * 0.30 + (s < 0 ? 0.34 : -0.22) * Math.abs(s)) * amp;
  } else {
    _legEval.thigh = (-s * 0.56 - 0.04) * amp;
    _legEval.shin = (0.08 + swingLift * 0.92 + stanceFlex) * amp;
    _legEval.foot = (-_legEval.shin * 0.36 + (s < 0 ? 0.28 : -0.24) * Math.abs(s)) * amp;
  }
  return _legEval;
}

/* ---------- Animador Procedural Esquelético ---------- */
let _lk = 0.3;
function lerpR(bone, ax, ay, az, blend = _lk) {
  const r = bone.rotation;
  r.x += (ax - r.x) * blend;
  r.y += (ay - r.y) * blend;
  r.z += (az - r.z) * blend;
}

export function animateHumanoid(g, mode, params, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  const p = params || {};
  const k = 1 - Math.exp(-18 * Math.min(dt, 0.05));
  _lk = k;

  /* Restaurar altura de caderas por defecto excepto sentado/golpe */
  let hipY = 0.88;
  let hipZ = 0;

  if (mode === 'walk' || mode === 'run') {
    const ph = p.ph || 0;
    const spd = p.speed != null ? p.speed : 4.5;
    const isRun = mode === 'run' || spd > 6.2;
    const amp = isRun
      ? cl(0.80 + (spd / 8.5) * 0.25, 0.78, 1.08)
      : cl(0.72 + (spd / 5.7) * 0.30, 0.70, 1.05);
    const s = Math.sin(ph);
    const c = Math.cos(ph);

    /* Caderas con rebote vertical y balanceo pélvico real */
    hipY = isRun
      ? (0.855 + Math.cos(ph * 2) * 0.065 * amp)
      : (0.875 - Math.abs(s) * 0.042 * amp);
    lerpR(b.hips, 0, s * (isRun ? 0.16 : 0.10) * amp, c * (isRun ? 0.06 : 0.045) * amp);

    /* Torso inclinado adelante + contratorsión contra caderas + cabeza estabilizada */
    lerpR(b.spine, (isRun ? 0.24 : 0.07) * amp, -s * (isRun ? 0.18 : 0.10) * amp, -c * 0.025 * amp);
    lerpR(b.chest, (isRun ? 0.13 : 0.04) * amp, -s * (isRun ? 0.16 : 0.09) * amp, 0);
    lerpR(b.neck, -(isRun ? 0.20 : 0.06) * amp, s * (isRun ? 0.18 : 0.10) * amp, 0);
    lerpR(b.head, -(isRun ? 0.08 : 0.02) * amp, s * (isRun ? 0.08 : 0.05) * amp, 0);

    /* Piernas con flexión real de rodilla y tobillo */
    const legL = evalGaitLeg(ph, isRun, amp);
    lerpR(b.thighL, legL.thigh, 0, -0.025);
    lerpR(b.shinL, legL.shin, 0, 0);
    lerpR(b.footL, legL.foot, 0, 0);

    const legR = evalGaitLeg(ph + Math.PI, isRun, amp);
    lerpR(b.thighR, legR.thigh, 0, 0.025);
    lerpR(b.shinR, legR.shin, 0, 0);
    lerpR(b.footR, legR.foot, 0, 0);

    /* Brazos opuestos a las piernas con flexión dinámica de codo */
    const uaL = s * (isRun ? 1.05 : 0.52) * amp;
    const uaR = -s * (isRun ? 1.05 : 0.52) * amp;
    const fwdL = Math.max(0, -uaL);
    const fwdR = Math.max(0, -uaR);
    const elL = isRun
      ? (-1.08 - fwdL * 0.72)
      : (-0.14 - fwdL * 1.22);
    const elR = isRun
      ? (-1.08 - fwdR * 0.72)
      : (-0.14 - fwdR * 1.22);

    if (!p.lockArmL) {
      lerpR(b.upperArmL, uaL, fwdL * (isRun ? 0.22 : 0.08), -0.08);
      lerpR(b.lowerArmL, elL, 0, 0);
      lerpR(b.handL, 0, 0, 0);
    }
    if (!p.lockArmR) {
      lerpR(b.upperArmR, uaR, -fwdR * (isRun ? 0.22 : 0.08), 0.08);
      lerpR(b.lowerArmR, elR, 0, 0);
      lerpR(b.handR, 0, 0, 0);
    }
  } else if (mode === 'punch') {
    const u = cl(p.u || 0, 0, 1);
    const side = p.side === 0 ? 0 : 1; // 0: izq, 1: der
    const sg = side === 1 ? 1 : -1;
    const w = 0.20, s = 0.38, r = 0.86;
    const wt = es_(u / 0.10) * (u > r ? 1 - es_((u - r) / (1 - r)) : 1);
    const seg = (a0, a1) => {
      if (u < w) return a0 * es_(u / w);
      if (u < s) {
        const t = (u - w) / (s - w);
        return a0 + (a1 - a0) * (1 - Math.pow(1 - t, 3));
      }
      return a1 * (1 - es_((u - s) / (1 - s)));
    };

    const legBlend = p.isMoving ? wt * 0.65 : wt;
    hipY = 0.88 - 0.10 * wt;
    hipZ = 0.05 * wt;

    /* Caderas y torso con látigo de golpe y cabeza fija al objetivo */
    const twist = seg(-0.42, 0.58) * sg;
    lerpR(b.hips, 0, -twist * 0.25, 0, 0.85);
    lerpR(b.spine, seg(-0.08, 0.24) * wt, -twist * 0.45, 0, 0.85);
    lerpR(b.chest, seg(-0.04, 0.12) * wt, -twist * 0.55, 0, 0.85);
    lerpR(b.neck, -0.14 * wt, twist * 0.55, 0, 0.85);
    lerpR(b.head, -0.04 * wt, twist * 0.35, 0, 0.85);

    /* Stance de boxeo: rodilla adelantada absorbe, rodilla trasera empuja */
    const thFront = side === 1 ? b.thighL : b.thighR;
    const shFront = side === 1 ? b.shinL : b.shinR;
    const ftFront = side === 1 ? b.footL : b.footR;
    const thBack = side === 1 ? b.thighR : b.thighL;
    const shBack = side === 1 ? b.shinR : b.shinL;
    const ftBack = side === 1 ? b.footR : b.footL;

    lerpR(thFront, -0.58 * legBlend, 0, -sg * 0.06 * legBlend, 0.85);
    lerpR(shFront, 0.72 * legBlend, 0, 0, 0.85);
    lerpR(ftFront, -0.14 * legBlend, 0, 0, 0.85);
    lerpR(thBack, 0.46 * legBlend, 0, sg * 0.08 * legBlend, 0.85);
    lerpR(shBack, 0.52 * legBlend, 0, 0, 0.85);
    lerpR(ftBack, -0.22 * legBlend, 0, 0, 0.85);

    /* Brazo atacante: carga codo muy doblado (-1.98 rad) -> extiende explosivo (-0.08 rad) en impacto */
    const uaAtk = side === 0 ? b.upperArmL : b.upperArmR;
    const laAtk = side === 0 ? b.lowerArmL : b.lowerArmR;
    const uaGrd = side === 0 ? b.upperArmR : b.upperArmL;
    const laGrd = side === 0 ? b.lowerArmR : b.lowerArmL;

    let elbowAtk;
    if (u < w) {
      elbowAtk = -0.3 - 1.68 * es_(u / w);
    } else if (u < s) {
      const t = (u - w) / (s - w);
      elbowAtk = -1.98 + 1.90 * (1 - Math.pow(1 - t, 3));
    } else if (u < r) {
      elbowAtk = -0.08 - 1.18 * es_((u - s) / (r - s));
    } else {
      elbowAtk = -1.26 + 1.02 * es_((u - r) / (1 - r));
    }

    lerpR(uaAtk, seg(0.45, -1.58), -sg * seg(-0.1, 0.24), sg * 0.10 * wt, 0.9);
    lerpR(laAtk, elbowAtk, 0, 0, 0.9);
    /* Brazo de guardia protegiendo la cara */
    lerpR(uaGrd, -0.95 * wt, sg * 0.35 * wt, -sg * 0.14 * wt, 0.85);
    lerpR(laGrd, -1.90 * wt, 0, 0, 0.85);
  } else if (mode === 'bat') {
    const u = cl(p.u || 0, 0, 1);
    const w = 0.30, s = 0.52, r = 0.92;
    const wt = es_(u / 0.10) * (u > r ? 1 - es_((u - r) / (1 - r)) : 1);
    const seg = (a0, a1) => {
      if (u < w) return a0 * es_(u / w);
      if (u < s) {
        const t = (u - w) / (s - w);
        return a0 + (a1 - a0) * (1 - Math.pow(1 - t, 3));
      }
      return a1 * (1 - es_((u - s) / (1 - s)));
    };

    hipY = 0.88 - 0.12 * wt;
    const tw = seg(0.55, -0.78);
    lerpR(b.hips, 0, tw * 0.3, 0, 0.85);
    lerpR(b.spine, seg(-0.10, 0.28) * wt, tw * 0.45, 0, 0.85);
    lerpR(b.chest, seg(-0.05, 0.14) * wt, tw * 0.55, 0, 0.85);
    lerpR(b.neck, -0.14 * wt, -tw * 0.65, 0, 0.85);
    lerpR(b.head, 0, -tw * 0.25, 0, 0.85);

    lerpR(b.thighL, -0.62 * wt, 0, -0.08 * wt, 0.85);
    lerpR(b.shinL, 0.76 * wt, 0, 0, 0.85);
    lerpR(b.footL, -0.14 * wt, 0, 0, 0.85);
    lerpR(b.thighR, 0.44 * wt, 0, 0.08 * wt, 0.85);
    lerpR(b.shinR, 0.60 * wt, 0, 0, 0.85);
    lerpR(b.footR, -0.22 * wt, 0, 0, 0.85);

    const elbowR = u < w
      ? -0.35 - 1.05 * es_(u / w)
      : u < s
        ? -1.40 + 1.28 * (1 - Math.pow(1 - (u - w) / (s - w), 3))
        : -0.12 - 0.85 * es_((u - s) / (1 - s));

    lerpR(b.upperArmR, seg(-2.35, -1.10), seg(0.35, -0.95), seg(0.55, -0.35), 0.9);
    lerpR(b.lowerArmR, elbowR, 0, 0, 0.9);
    lerpR(b.upperArmL, seg(-1.15, -0.85), -0.35 * wt, -0.15 * wt, 0.85);
    lerpR(b.lowerArmL, -1.55 * wt, 0, 0, 0.85);
  } else if (mode === 'brawl') {
    const ph = p.ph || 0;
    const s = Math.sin(ph);
    const jabL = Math.max(0, s);
    const jabR = Math.max(0, -s);
    hipY = 0.80 + Math.abs(Math.cos(ph)) * 0.03;
    lerpR(b.hips, 0, s * 0.24, 0);
    lerpR(b.spine, 0.16, -s * 0.22, 0);
    lerpR(b.chest, 0.08, -s * 0.20, 0);
    lerpR(b.neck, -0.18, s * 0.28, 0);
    lerpR(b.thighL, -0.45 + s * 0.12, 0, -0.08);
    lerpR(b.shinL, 0.56 - s * 0.1, 0, 0);
    lerpR(b.thighR, 0.28 - s * 0.12, 0, 0.08);
    lerpR(b.shinR, 0.48 + s * 0.1, 0, 0);
    lerpR(b.upperArmL, -0.85 - jabL * 0.72, jabL * 0.25, -0.15);
    lerpR(b.lowerArmL, -1.85 + jabL * 1.65, 0, 0);
    lerpR(b.upperArmR, -0.85 - jabR * 0.72, -jabR * 0.25, 0.15);
    lerpR(b.lowerArmR, -1.85 + jabR * 1.65, 0, 0);
  } else if (mode === 'air') {
    hipY = 0.90;
    lerpR(b.spine, 0.14, 0, 0);
    lerpR(b.chest, 0.08, 0, 0);
    lerpR(b.neck, -0.1, 0, 0);
    lerpR(b.thighL, -0.55, 0, -0.08);
    lerpR(b.thighR, 0.25, 0, 0.08);
    lerpR(b.shinL, 0.95, 0, 0);
    lerpR(b.shinR, 0.45, 0, 0);
    lerpR(b.upperArmL, -0.45, 0, -0.42);
    lerpR(b.upperArmR, -0.45, 0, 0.42);
    lerpR(b.lowerArmL, -0.75, 0, 0);
    lerpR(b.lowerArmR, -0.75, 0, 0);
  } else if (mode === 'sit_car') {
    const steer = p.steer || 0;
    hipY = 0.68;
    hipZ = -0.05;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, -0.10, 0, 0);
    lerpR(b.chest, -0.06, 0, 0);
    lerpR(b.neck, 0.10, steer * 0.25, 0);
    lerpR(b.head, 0, 0, 0);
    lerpR(b.thighL, -1.42, 0.06, -0.05);
    lerpR(b.thighR, -1.42, -0.06, 0.05);
    lerpR(b.shinL, 1.32, 0, 0);
    lerpR(b.shinR, 1.32, 0, 0);
    lerpR(b.footL, -0.2, 0, 0);
    lerpR(b.footR, -0.2, 0, 0);
    lerpR(b.upperArmL, -0.92 - steer * 0.22, 0.15, 0.06);
    lerpR(b.upperArmR, -0.92 + steer * 0.22, -0.15, -0.06);
    lerpR(b.lowerArmL, -0.55, 0, 0);
    lerpR(b.lowerArmR, -0.55, 0, 0);
  } else if (mode === 'sit_moto') {
    const steer = p.steer || 0;
    hipY = 0.72;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, 0.24, 0, 0);
    lerpR(b.chest, 0.14, 0, 0);
    lerpR(b.neck, -0.24, steer * 0.3, 0);
    lerpR(b.thighL, -0.88, 0.18, -0.24);
    lerpR(b.thighR, -0.88, -0.18, 0.24);
    lerpR(b.shinL, 1.15, 0, 0);
    lerpR(b.shinR, 1.15, 0, 0);
    lerpR(b.upperArmL, -1.05 - steer * 0.25, 0, -0.12);
    lerpR(b.upperArmR, -1.05 + steer * 0.25, 0, 0.12);
    lerpR(b.lowerArmL, -0.45, 0, 0);
    lerpR(b.lowerArmR, -0.45, 0, 0);
  } else if (mode === 'sit_stadium') {
    hipY = 0.66;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, 0.05, 0, 0);
    lerpR(b.chest, 0, 0, 0);
    lerpR(b.thighL, -1.45, 0, -0.04);
    lerpR(b.thighR, -1.45, 0, 0.04);
    lerpR(b.shinL, 1.38, 0, 0);
    lerpR(b.shinR, 1.38, 0, 0);
    const cheer = p.cheer ? (-2.3 + Math.sin((p.time || 0) * 12) * 0.35) : -0.45;
    lerpR(b.upperArmL, cheer, 0, p.cheer ? -0.28 : -0.08);
    lerpR(b.upperArmR, cheer, 0, p.cheer ? 0.28 : 0.08);
    lerpR(b.lowerArmL, p.cheer ? -0.35 : -0.75, 0, 0);
    lerpR(b.lowerArmR, p.cheer ? -0.35 : -0.75, 0, 0);
  } else if (mode === 'handsup') {
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, -0.05, 0, 0);
    lerpR(b.chest, 0, 0, 0);
    lerpR(b.thighL, 0, 0, -0.04);
    lerpR(b.thighR, 0, 0, 0.04);
    lerpR(b.shinL, 0.06, 0, 0);
    lerpR(b.shinR, 0.06, 0, 0);
    lerpR(b.upperArmL, -2.55, 0, -0.22);
    lerpR(b.upperArmR, -2.55, 0, 0.22);
    lerpR(b.lowerArmL, -0.45, 0, 0);
    lerpR(b.lowerArmR, -0.45, 0, 0);
  } else if (mode === 'cuffed') {
    const isMoving = !!p.moving;
    const ph = p.ph || 0;
    const amp = cl(p.amp || 0.78, 0.55, 0.95);
    const s = isMoving ? Math.sin(ph) : 0;
    const c = isMoving ? Math.cos(ph) : 0;

    hipY = isMoving ? (0.87 - Math.abs(s) * 0.03 * amp) : 0.875;
    lerpR(b.hips, 0, s * 0.06 * amp, c * 0.03 * amp);
    lerpR(b.spine, 0.09, -s * 0.04 * amp, 0);
    lerpR(b.chest, 0.05, -s * 0.04 * amp, 0);
    lerpR(b.neck, 0.14, 0, 0);
    lerpR(b.head, 0.08, Math.sin((p.time || ph * 0.35)) * 0.14, 0);

    if (isMoving) {
      const legL = evalGaitLeg(ph, false, amp);
      lerpR(b.thighL, legL.thigh, 0, -0.025);
      lerpR(b.shinL, legL.shin, 0, 0);
      lerpR(b.footL, legL.foot, 0, 0);

      const legR = evalGaitLeg(ph + Math.PI, false, amp);
      lerpR(b.thighR, legR.thigh, 0, 0.025);
      lerpR(b.shinR, legR.shin, 0, 0);
      lerpR(b.footR, legR.foot, 0, 0);
    } else {
      lerpR(b.thighL, -0.03, 0, -0.035);
      lerpR(b.thighR, 0.02, 0, 0.035);
      lerpR(b.shinL, 0.08, 0, 0);
      lerpR(b.shinR, 0.06, 0, 0);
      lerpR(b.footL, -0.04, 0, 0);
      lerpR(b.footR, -0.06, 0, 0);
    }

    /* Ambos brazos esposados con las manos juntas detrás de la espalda */
    lerpR(b.upperArmL, 0.75, 1.15, -0.28);
    lerpR(b.lowerArmL, -0.90, 0, 0);
    lerpR(b.handL, 0.12, 0, 0);
    lerpR(b.upperArmR, 0.75, -1.15, 0.28);
    lerpR(b.lowerArmR, -0.90, 0, 0);
    lerpR(b.handR, 0.12, 0, 0);
  } else if (mode === 'wave') {
    const t = p.time || 0;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, 0.02, 0, 0);
    lerpR(b.chest, 0, 0, 0);
    lerpR(b.thighL, 0, 0, -0.03);
    lerpR(b.thighR, 0, 0, 0.03);
    lerpR(b.shinL, 0.04, 0, 0);
    lerpR(b.shinR, 0.04, 0, 0);
    lerpR(b.upperArmL, 0.04, 0, -0.08);
    lerpR(b.lowerArmL, -0.18, 0, 0);
    lerpR(b.upperArmR, -2.35 + Math.sin(t * 7) * 0.25, 0, 0.25);
    lerpR(b.lowerArmR, -0.45 + Math.cos(t * 7) * 0.25, 0, 0);
  } else {
    /* idle */
    const a = g.ia;
    a.t += dt;
    a.lt -= dt;
    if (a.lt <= 0) {
      a.lt = rnd(1.5, 4);
      a.ly = pick([-0.75, -0.4, 0, 0.4, 0.75]);
      if (Math.random() < 0.35) { a.ar = 1.4; a.ai = Math.random() < 0.5 ? 0 : 1; }
      else if (!g.sm && !p.lockArmR && Math.random() < 0.28) { a.comb = 1.9; }
    }
    a.ar = Math.max(0, a.ar - dt);
    a.comb = Math.max(0, (a.comb || 0) - dt);
    const combP = a.comb > 0 ? 1 - a.comb / 1.9 : 0;
    const combW = a.comb > 0 ? Math.sin(Math.PI * combP) : 0;
    const br = Math.sin(a.t * 2.2);

    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, br * 0.015, 0, 0);
    lerpR(b.chest, -br * 0.02, 0, 0);
    b.chest.scale.set(1 + br * 0.02, 1 + br * 0.015, 1 + br * 0.025);
    lerpR(b.neck, Math.sin(a.t * 0.9) * 0.04, a.ly * 0.35, 0, 1 - Math.exp(-3 * dt));
    lerpR(b.head, Math.sin(a.t * 0.9) * 0.03 - combW * 0.16, a.ly * 0.65 * (1 - combW * 0.7), 0, 1 - Math.exp(-3 * dt));

    lerpR(b.thighL, -0.04, 0, -0.035);
    lerpR(b.thighR, 0.02, 0, 0.035);
    lerpR(b.shinL, 0.09, 0, 0);
    lerpR(b.shinR, 0.07, 0, 0);
    lerpR(b.footL, -0.04, 0, 0);
    lerpR(b.footR, -0.07, 0, 0);

    if (!p.noArm) {
      for (let i = 0; i < 2; i++) {
        if ((i === 0 && p.lockArmL) || (i === 1 && p.lockArmR)) continue;
        const ua = i === 0 ? b.upperArmL : b.upperArmR;
        const la = i === 0 ? b.lowerArmL : b.lowerArmR;
        if (i === 1 && combW > 0.01) {
          const sweep = Math.sin(combP * Math.PI * 2) * 0.22;
          lerpR(ua, -2.55 * combW + sweep * 0.4, 0, -0.785 * combW);
          lerpR(la, -0.26 - 1.45 * combW - sweep, 0, 0);
          continue;
        }
        let lift = a.ar > 0 && i === a.ai ? Math.sin(Math.PI * (1 - a.ar / 1.4)) : 0;
        if (g.sm && i === 1) {
          const u = (a.t % 4) / 4;
          lift = u < 0.3 ? Math.sin((u / 0.3) * Math.PI) : 0;
          if (lift > 0.9 && p.onPuff && Math.random() < 0.2) p.onPuff(g);
        }
        const ax = -lift * (g.sm ? 1.35 : 1.1) + Math.sin(a.t * 1.7 + i) * 0.04;
        const az = (i ? 1 : -1) * (0.06 + br * 0.02);
        lerpR(ua, ax, 0, az);
        lerpR(la, -0.26 - lift * 0.58, 0, 0);
      }
    }
  }

  b.hips.position.y += (hipY - b.hips.position.y) * k;
  b.hips.position.z += (hipZ - b.hips.position.z) * k;
}
