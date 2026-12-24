/* ===== src/intro.js — Cinemática de introducción (Nueva Partida) con cobrador de dorsales enormes y subtítulos estilo GTA ===== */
import { GameState, PERSON_SCALE, SCRATCH, cl, es_, saveSlot } from './state.js';
import { Cam, INTERIORS_ROOT, M, UNIT_BOX, GraphicsController } from './graphics.js';
import { animateHumanoid } from './humanoid.js';

let _person = null;
let _say = null;
let _sms = null;
let _snd = null;
let _onEnd = null;

let _collector = null;
let _paperMesh = null;
let _paperGivenInScene = false;
let _curSubtitleIdx = -1;
let _walkPhase = 0;
let _camPhase = '';
const _look = { x: 0, y: 0, z: 0 };
const _basePose = new Map(); /* pose sin retoques, para que no se acumulen entre cuadros */

/* Elementos DOM de cinemática (barras letterbox, subtítulos GTA abajo y botón saltar) */
let _elRoot = null;
let _elSub = null;
let _elSkip = null;
let _elTicket = null;

const INTRO_CSS = `
#gta-sub .who{display:block;font-size:.7em;letter-spacing:1px;text-transform:uppercase;color:#f5c542}
#gta-sub i{font-style:normal;opacity:0;animation:gtaWord .12s forwards}
@keyframes gtaWord{to{opacity:1}}
#gta-intro-fade{position:absolute;inset:0;background:#000;opacity:0}
#gta-intro-overlay.on #gta-intro-fade{animation:gtaFade .9s ease-out}
@keyframes gtaFade{from{opacity:1}to{opacity:0}}
#gta-ticket{position:absolute;right:16px;top:18%;width:190px;padding:12px;border-radius:6px;background:#f6f3e8;color:#111;
  font:600 12px/1.5 sans-serif;text-align:center;box-shadow:0 8px 28px rgba(0,0,0,.55);
  opacity:0;transform:translateX(30px) rotate(3deg);transition:opacity .3s,transform .4s}
#gta-ticket.on{opacity:1;transform:rotate(-2deg)}
#gta-ticket b{display:block;font-size:26px;color:#b91c1c}`;

const ROOM_X = 3200;
const ROOM_Z = 2000;
const DOOR_Z = ROOM_Z - 7.45;     /* 1992.55 — puerta de entrada de casa_08 */
const STOP_Z = ROOM_Z - 4.95;     /* 1995.05 — frente al jugador */
const PLAYER_Z = ROOM_Z - 3.6;    /* 1996.40 — jugador parado en el living */

const INTRO_DURATION = 21.4;

const SUBTITLES = [
  {
    start: 2.3,
    end: 6.1,
    html: 'Buen día, campeón. Lindo rancho tenés acá... pero no vine de visita.'
  },
  {
    start: 6.2,
    end: 10.1,
    html: '¿Te acordás del <span class="gta-sub-blue">iPhone 19</span> que sacaste financiado en <span class="gta-sub-gold">12 cuotas</span>?'
  },
  {
    start: 10.2,
    end: 14.3,
    html: 'Acá tenés el papel de la <span class="gta-sub-gold">primera cuota</span>: <span class="gta-sub-green">$7.000</span> cada una. Doce veces.'
  },
  {
    start: 14.4,
    end: 18.2,
    html: 'Podés pagarlas desde el celular. <span class="gta-sub-red">No me hagas volver a buscarte</span>, ¿quedó claro?'
  }
];

function ensureIntroDOM() {
  if (_elRoot) return;
  const root = document.createElement('div');
  root.id = 'gta-intro-overlay';
  root.innerHTML =
    '<style>' + INTRO_CSS + '</style><div id="gta-intro-fade"></div>' +
    '<div id="gta-ticket">BOLETA DE PAGO<br>📱 iPhone 19<b>$7.000</b>Cuota 1 de 12</div>' +
    '<div class="gta-bar top"></div>' +
    '<div class="gta-bar bot"></div>' +
    '<div id="gta-sub-wrap"><div id="gta-sub"></div></div>' +
    '<button type="button" id="gta-intro-skip">[ESPACIO] Saltar intro</button>';
  document.body.appendChild(root);
  _elRoot = root;
  _elSub = root.querySelector('#gta-sub');
  _elSkip = root.querySelector('#gta-intro-skip');
  _elTicket = root.querySelector('#gta-ticket');
  _elSkip.addEventListener('pointerdown', e => {
    e.stopPropagation();
    skipIntro();
  });
}

function setSubtitle(idx) {
  if (_curSubtitleIdx === idx) return;
  _curSubtitleIdx = idx;
  if (!_elSub) return;
  if (idx < 0 || !SUBTITLES[idx]) {
    _elSub.classList.remove('on');
    _elSub.innerHTML = '';
  } else {
    _elSub.innerHTML = '<span class="who">Cobrador</span>' + wordByWord(SUBTITLES[idx].html);
    _elSub.classList.add('on');
  }
}

/* Las palabras aparecen de a una, respetando los colores */
function wordByWord(html) {
  let n = 0;
  return html.replace(/(<[^>]+>)|([^<\s]+)/g, (m, tag, word) =>
    tag || '<i style="animation-delay:' + (n++ * 0.09).toFixed(2) + 's">' + word + '</i>');
}

function createPaperTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#f6f3e8';
  g.fillRect(0, 0, 128, 160);
  g.fillStyle = '#14171f';
  g.fillRect(0, 0, 128, 28);
  g.fillStyle = '#f5c542';
  g.font = 'bold 13px sans-serif';
  g.textAlign = 'center';
  g.fillText('BOLETA DE PAGO', 64, 18);
  g.fillStyle = '#111';
  g.font = 'bold 14px sans-serif';
  g.fillText('iPHONE 19', 64, 52);
  g.fillStyle = '#444';
  g.font = '11px sans-serif';
  g.fillText('CUOTA 1 DE 12', 64, 72);
  g.fillStyle = '#b91c1c';
  g.font = 'bold 20px sans-serif';
  g.fillText('$7.000', 64, 102);
  g.strokeStyle = '#999';
  g.lineWidth = 2;
  g.strokeRect(10, 114, 108, 2);
  g.fillStyle = '#666';
  g.fillRect(14, 126, 70, 5);
  g.fillRect(14, 136, 94, 5);
  g.fillRect(14, 146, 52, 5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildCollectorNPC() {
  if (!_person) return null;
  const g = _person(0x101116, 0x0c0d11, 0xd8a178, INTERIORS_ROOT, {
    style: 'jacket',
    hair: 3,
    hairCol: 0x121216,
    shoeCol: 0x09090b
  });

  /* Señor grande e imponente: más alto y mucho más ancho de arriba */
  const s = PERSON_SCALE * 1.24;
  g.scale.set(s * 1.08, s, s * 1.08);
  if (g.rig) g.rig.baseScale = s;

  const bones = g.rig && g.rig.bones;
  const suitMat = M(0x0f1015);
  const suitAccentMat = M(0x171922);
  const shirtMat = M(0xf2f4f8);
  const tieMat = M(0x8e1b22);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x050608,
    roughness: 0.14,
    metalness: 0.72
  });

  /* Dorsales MUY grandes (V-taper brutal en traje negro) + hombros anchos + camisa y corbata */
  if (bones && bones.chest) {
    const torsoGroup = new THREE.Group();

    /* Pecho / espalda superior masiva */
    const upperBack = new THREE.Mesh(UNIT_BOX, suitMat);
    upperBack.scale.set(0.68, 0.34, 0.34);
    upperBack.position.set(0, 0.16, -0.02);
    torsoGroup.add(upperBack);

    /* Dorsales izquierdo y derecho sobresaliendo bien anchos en V */
    for (const side of [-1, 1]) {
      const lat = new THREE.Mesh(UNIT_BOX, suitMat);
      lat.scale.set(0.28, 0.38, 0.28);
      lat.position.set(side * 0.31, 0.08, -0.03);
      lat.rotation.z = side * 0.36;
      torsoGroup.add(lat);

      const latLower = new THREE.Mesh(UNIT_BOX, suitMat);
      latLower.scale.set(0.18, 0.26, 0.24);
      latLower.position.set(side * 0.21, -0.09, -0.02);
      latLower.rotation.z = side * 0.22;
      torsoGroup.add(latLower);

      /* Hombreras de traje anchas */
      const shoulder = new THREE.Mesh(UNIT_BOX, suitAccentMat);
      shoulder.scale.set(0.24, 0.16, 0.28);
      shoulder.position.set(side * 0.36, 0.25, 0.0);
      shoulder.rotation.z = side * -0.14;
      torsoGroup.add(shoulder);

      /* Solapas del saco */
      const lapel = new THREE.Mesh(UNIT_BOX, suitAccentMat);
      lapel.scale.set(0.085, 0.28, 0.04);
      lapel.position.set(side * 0.09, 0.13, 0.16);
      lapel.rotation.z = side * -0.22;
      torsoGroup.add(lapel);
    }

    /* Camisa blanca en V + corbata bordo oscuro */
    const shirtV = new THREE.Mesh(UNIT_BOX, shirtMat);
    shirtV.scale.set(0.16, 0.26, 0.03);
    shirtV.position.set(0, 0.15, 0.15);
    torsoGroup.add(shirtV);

    const tie = new THREE.Mesh(UNIT_BOX, tieMat);
    tie.scale.set(0.055, 0.27, 0.036);
    tie.position.set(0, 0.10, 0.164);
    torsoGroup.add(tie);

    const tieKnot = new THREE.Mesh(UNIT_BOX, tieMat);
    tieKnot.scale.set(0.07, 0.06, 0.042);
    tieKnot.position.set(0, 0.24, 0.168);
    torsoGroup.add(tieKnot);

    /* Separar levemente los hombros para que los brazos calcen con los dorsales enormes */
    if (bones.upperArmL) bones.upperArmL.position.x -= 0.12;
    if (bones.upperArmR) bones.upperArmR.position.x += 0.12;

    bones.chest.add(torsoGroup);
  }

  /* Lentes negros (gafas oscuras estilo agente/cobrador) */
  if (g.rig && g.rig.headVisuals) {
    const glasses = new THREE.Group();
    const lensL = new THREE.Mesh(UNIT_BOX, glassMat);
    lensL.scale.set(0.115, 0.068, 0.03);
    lensL.position.set(-0.072, 0.032, 0.215);
    glasses.add(lensL);

    const lensR = new THREE.Mesh(UNIT_BOX, glassMat);
    lensR.scale.set(0.115, 0.068, 0.03);
    lensR.position.set(0.072, 0.032, 0.215);
    glasses.add(lensR);

    const bridge = new THREE.Mesh(UNIT_BOX, suitMat);
    bridge.scale.set(0.06, 0.024, 0.028);
    bridge.position.set(0, 0.042, 0.216);
    glasses.add(bridge);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(UNIT_BOX, suitMat);
      arm.scale.set(0.022, 0.024, 0.22);
      arm.position.set(side * 0.132, 0.038, 0.11);
      glasses.add(arm);
    }

    g.rig.headVisuals.add(glasses);
  }

  /* Papel de pago en la mano derecha */
  if (bones && bones.handR) {
    const paperGeo = new THREE.BoxGeometry(0.18, 0.24, 0.008);
    const paperMat = new THREE.MeshLambertMaterial({ map: createPaperTexture() });
    const paper = new THREE.Mesh(paperGeo, paperMat);
    paper.position.set(0.02, -0.08, 0.09);
    paper.rotation.set(-0.35, 0.15, 0.08);
    bones.handR.add(paper);
    _paperMesh = paper;
  }

  g.position.set(ROOM_X, 0, DOOR_Z);
  g.rotation.set(0, 0, 0);
  g.visible = true;
  return g;
}

function destroyCollector() {
  if (_collector) {
    if (_collector.parent) _collector.parent.remove(_collector);
    _collector = null;
  }
  _paperMesh = null;
  _basePose.clear();
}

/* Suma una rotación sobre la animación base sin que se acumule */
function addRot(bone, x, z = 0) {
  if (!bone) return;
  if (!_basePose.has(bone)) _basePose.set(bone, bone.quaternion.clone());
  bone.rotation.x += x;
  bone.rotation.z += z;
}

function restorePose() {
  for (const [bone, q] of _basePose) bone.quaternion.copy(q);
  _basePose.clear();
}

function grantPaymentPaper(showToast) {
  const { P, debt } = GameState;
  debt.active = 1;
  debt.paperGiven = 1;
  if (!P.inv.cuotaPaper) P.inv.cuotaPaper = 1;
  _paperGivenInScene = true;
  if (_paperMesh) _paperMesh.visible = false;
  if (showToast && _elTicket) _elTicket.classList.add('on');
  if (showToast && _say) {
    _say('📄 Recibiste: Boleta iPhone 19 (Cuota 1/12 · $7.000)');
  }
  if (_snd) {
    try { _snd('cash'); } catch (_) {}
  }
}

export function initIntro(deps) {
  _person = deps.person || null;
  _say = deps.say || null;
  _sms = deps.sms || null;
  _snd = deps.snd || null;
  _onEnd = deps.onEnd || null;
  ensureIntroDOM();
}

export function startNewGameIntro() {
  const { G, P, intro, input, hooks } = GameState;
  ensureIntroDOM();

  /* Asignar casa_08 aleatoria si todavía no está asignada */
  let hd = hooks?.getHomeDoor?.();
  if (!GameState.home.assigned || !hd) {
    hd = hooks?.assignRandomHome?.();
  }

  /* Entrar instantáneamente al interior de la Casona Quinta asignada */
  if (hd && hooks?.enterRoomInstant) {
    hooks.enterRoomInstant(hd, { x: ROOM_X, z: PLAYER_Z, a: Math.PI });
  } else {
    P.x = ROOM_X;
    P.z = PLAYER_Z;
    P.y = 0;
    P.a = Math.PI;
  }

  input.camYaw = Math.PI;
  input.camPitch = 0;
  input.aiming = 0;
  input.firing = 0;

  destroyCollector();
  _collector = buildCollectorNPC();
  _paperGivenInScene = false;
  _curSubtitleIdx = -1;
  _walkPhase = 0;
  _camPhase = '';
  if (_elTicket) _elTicket.classList.remove('on');
  if (_elSkip) _elSkip.textContent = document.body.classList.contains('is-touch') ? 'Saltar intro ▸▸' : '[ESPACIO] Saltar intro';

  intro.active = 1;
  intro.phase = 'enter';
  intro.t = 0;
  intro.skipReq = 0;

  if (_elRoot) _elRoot.classList.add('on');
  setSubtitle(-1);
  if (_snd) {
    try { _snd('door'); } catch (_) {}
  }
  GraphicsController.markDirty();
}

export function skipIntro() {
  const { intro } = GameState;
  if (!intro.active) return;
  intro.skipReq = 1;
}

export function finishIntro() {
  const { G, P, intro, input } = GameState;
  if (!intro.active) return;

  if (!_paperGivenInScene) {
    grantPaymentPaper(false);
  }

  destroyCollector();
  intro.active = 0;
  intro.phase = 'idle';
  intro.t = 0;
  intro.skipReq = 0;

  if (_elRoot) _elRoot.classList.remove('on');
  setSubtitle(-1);

  input.camYaw = Math.PI;
  input.camPitch = 0;

  /* Persistir partida con la casa marcada y la boleta ya recibida */
  if (G.slot != null) {
    saveSlot(G.slot);
  }

  if (_say) {
    _say('🏠 Tu casa quedó marcada en el mapa · 📄 Abrí la boleta o el celular para pagar el iPhone 19');
  }
  if (_sms) {
    _sms(
      'Financiera Casabó',
      'Plan iPhone 19 activo: 12 cuotas de $7.000. Abrí la app "iPhone 19" en tu celular o tocá la boleta en el inventario para pagar.'
    );
  }
  if (_onEnd) _onEnd();
}

function setCamSmooth(tx, ty, tz, lx, ly, lz, dt) {
  const { phase } = GameState.intro;
  const cut = phase !== _camPhase;
  _camPhase = phase;
  const k = cut ? 1 : 1 - Math.exp(-5.5 * dt);
  SCRATCH.camTarget.set(tx, ty, tz);
  Cam.position.lerp(SCRATCH.camTarget, k);
  _look.x += (lx - _look.x) * k;
  _look.y += (ly - _look.y) * k;
  _look.z += (lz - _look.z) * k;
  SCRATCH.lk.set(_look.x, _look.y, _look.z);
  Cam.lookAt(SCRATCH.lk);
}

export function updateIntro(dt) {
  const { intro, P, runtime } = GameState;
  if (!intro.active) return;

  if (intro.skipReq) {
    finishIntro();
    return;
  }

  intro.t += dt;
  const t = intro.t;

  const pm = runtime.pm;
  if (pm) {
    pm.visible = true;
    pm.position.set(P.x, P.y, P.z);
    pm.rotation.set(0, P.a, 0);
    animateHumanoid(pm, 'idle', { t }, dt);
  }

  /* Actualizar subtítulos estilo GTA */
  let subIdx = -1;
  for (let i = 0; i < SUBTITLES.length; i++) {
    if (t >= SUBTITLES[i].start && t <= SUBTITLES[i].end) {
      subIdx = i;
      break;
    }
  }
  setSubtitle(subIdx);

  /* Animación del cobrador y cámara cinematográfica */
  if (_collector) {
    let colSpeed = 0;
    let colZ = STOP_Z;
    let colRotY = 0;
    let handingPaper = 0;
    let adjustGlasses = 0;

    if (t < 2.5) {
      /* Fase 1: Entra caminando pesado desde la puerta hacia el jugador */
      intro.phase = 'enter';
      const u = es_(t / 2.5);
      colZ = DOOR_Z + (STOP_Z - DOOR_Z) * u;
      colRotY = 0;
      colSpeed = 1.65;
      /* Plano contrapicado amplio mostrando su llegada imponente */
      setCamSmooth(
        ROOM_X + 1.55 - u * 0.25,
        1.18 + u * 0.14,
        PLAYER_Z - 0.15,
        ROOM_X,
        1.32,
        colZ + 0.15,
        dt
      );
    } else if (t < 6.2) {
      /* Fase 2: Primer diálogo — plano medio sobre el hombro del jugador */
      intro.phase = 'talk1';
      colZ = STOP_Z;
      colRotY = 0;
      setCamSmooth(
        ROOM_X + 1.25,
        1.42,
        PLAYER_Z + 0.65 - (t - 2.5) * 0.07,
        ROOM_X - 0.05,
        1.42,
        STOP_Z,
        dt
      );
    } else if (t < 10.2) {
      /* Fase 3: Habla del iPhone 19 en 12 cuotas — contrapicado destacando dorsales y lentes */
      intro.phase = 'talk2';
      colZ = STOP_Z;
      colRotY = 0.06 * Math.sin((t - 6.2) * 1.1);
      setCamSmooth(
        ROOM_X - 1.15,
        1.28,
        STOP_Z + 1.55 - (t - 6.2) * 0.06,
        ROOM_X,
        1.48,
        STOP_Z,
        dt
      );
    } else if (t < 14.4) {
      /* Fase 4: Extiende el brazo y te entrega el papel de pago de $7.000 */
      intro.phase = 'handover';
      colZ = STOP_Z;
      colRotY = 0;
      const u = cl((t - 10.2) / 0.85, 0, 1);
      const back = cl((t - 13.4) / 0.7, 0, 1);
      handingPaper = es_(u) * (1 - es_(back));

      if (t >= 12.6 && !_paperGivenInScene) {
        grantPaymentPaper(true);
      }

      /* Plano lateral cercano a la entrega del papel */
      setCamSmooth(
        ROOM_X + 1.38,
        1.32,
        (STOP_Z + PLAYER_Z) * 0.5 + 0.18,
        ROOM_X,
        1.24,
        (STOP_Z + PLAYER_Z) * 0.5,
        dt
      );
    } else if (t < 18.2) {
      /* Fase 5: Advertencia final + se acomoda los lentes */
      intro.phase = 'talk3';
      colZ = STOP_Z;
      colRotY = 0;
      const u = cl((t - 15.2) / 0.5, 0, 1);
      const b = cl((t - 16.5) / 0.5, 0, 1);
      adjustGlasses = es_(u) * (1 - es_(b));

      setCamSmooth(
        ROOM_X - 0.95,
        1.22,
        PLAYER_Z + 0.45 - (t - 14.4) * 0.07,
        ROOM_X,
        1.52,
        STOP_Z,
        dt
      );
    } else {
      /* Fase 6: Se da vuelta, camina hacia la puerta y sale */
      intro.phase = 'exit';
      const turnU = cl((t - 18.2) / 0.55, 0, 1);
      const walkU = es_(cl((t - 18.7) / 2.5, 0, 1));
      colRotY = es_(turnU) * Math.PI;
      colZ = STOP_Z + (DOOR_Z - STOP_Z) * walkU;
      colSpeed = t > 18.65 ? 1.8 : 0;

      setCamSmooth(
        ROOM_X + 1.1,
        1.48,
        PLAYER_Z + 0.9,
        ROOM_X,
        1.35,
        colZ,
        dt
      );
    }

    if (colSpeed > 0.1) _walkPhase += dt * 6.2;

    _collector.position.set(ROOM_X, 0, colZ);
    _collector.rotation.set(0, colRotY, 0);

    restorePose();
    animateHumanoid(
      _collector,
      colSpeed > 0.1 ? 'walk' : 'idle',
      colSpeed > 0.1 ? { ph: _walkPhase, speed: colSpeed } : { t },
      dt
    );

    /* Poses expresivas encima de la animación base: postura ancha por dorsales + entrega de papel / ajuste de lentes */
    const bones = _collector.rig && _collector.rig.bones;
    if (bones) {
      addRot(bones.upperArmL, 0, -0.24);
      addRot(bones.upperArmR, -handingPaper * 1.25, 0.24 - handingPaper * 0.34);
      addRot(bones.forearmR, -handingPaper * 0.35);
      if (adjustGlasses > 0.001) {
        addRot(bones.upperArmL, -adjustGlasses * 1.45, adjustGlasses * 0.56);
        addRot(bones.forearmL, -adjustGlasses * 1.35);
      }
      /* Asiente mientras habla */
      if (subIdx >= 0) addRot(bones.head, Math.sin(t * 7) * 0.05);
    }
  }

  if (t >= INTRO_DURATION) {
    finishIntro();
  }
}
