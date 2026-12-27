/* ===== src/visorEditor.js — Editor 3D completo de objetos, calles y bases de cemento para Antigravity ===== */
import { invalidatePerfCull } from './perfCull.js';
import { GameState, cl } from './state.js';
import { S, Cam, WORLD_ROOT, GraphicsController, disposeObj } from './graphics.js';
import {
  getTerrainHeight, onSlab, worldRefs,
  rebuildRoadsAndTerrain, rebuildConcreteBases,
  spawnCustomWorldObject, removeCustomWorldObject
} from './world.js';
import { HOUSE_BY_ID, HOUSE_DEFS } from './housesData.js';
import { TREE_BY_ID, resolveTreeDef } from './treesData.js';
import {
  BASE_CATEGORIES,
  getMapOverrides, setMapOverrides, saveMapOverrides,
  deepClone, round2, normalizeBase,
  sampleEditableRoute, makeRoundaboutPoints,
  projectPointToPolyline, splitRouteAtProjection, cutMiddleOfRoute,
  getBaseCentroidAndBounds, signedDistToBase2D,
  frontAngleInfo, enrichOverridesForAntigravity, buildAntigravityReferenceText
} from './mapOverrides.js';

const $ = id => document.getElementById(id);

/* Geometrías y materiales compartidos para gizmos/handles (cero fugas GPU) */
const GEO_SPHERE = new THREE.SphereGeometry(1, 12, 10);
const GEO_BOX = new THREE.BoxGeometry(1, 1, 1);
const GEO_CONE = new THREE.ConeGeometry(0.75, 2.0, 10);
const GEO_DIAMOND = new THREE.OctahedronGeometry(1, 0);
const GEO_RING = new THREE.RingGeometry(0.84, 1.0, 36);
GEO_RING.rotateX(-Math.PI / 2);

const makeGizmoMat = (hex, opacity = 0.95) => new THREE.MeshBasicMaterial({
  color: hex,
  transparent: opacity < 1,
  opacity,
  depthTest: false,
  depthWrite: false,
  side: THREE.DoubleSide
});

const MAT = {
  gold: makeGizmoMat(0xf0c850, 0.96),
  orange: makeGizmoMat(0xff7722, 0.98),
  green: makeGizmoMat(0x52e068, 0.96),
  cyan: makeGizmoMat(0x38d0ff, 0.96),
  magenta: makeGizmoMat(0xe058ff, 0.96),
  red: makeGizmoMat(0xff4242, 0.96),
  white: makeGizmoMat(0xffffff, 0.92),
  ribbon: makeGizmoMat(0xf0c850, 0.34),
  ribbonCut: makeGizmoMat(0xff3838, 0.48),
  baseGhost: makeGizmoMat(0x67b357, 0.35),
  snapRing: makeGizmoMat(0x38d0ff, 0.95)
};

export function createVisorEditor(ctx) {
  const state = {
    mode: 'editor', // 'editor' | 'flight'
    tool: 'select', // 'select' | 'draw-road' | 'draw-roundabout' | 'draw-base-rect' | 'draw-base-poly' | 'place-obj'
    roadSubTool: 'nodes', // 'nodes' | 'move-all' | 'extend-start' | 'extend-end' | 'cut-split' | 'cut-range'
    activeTab: 'inspector',
    basesFilter: 'all',

    snapEnabled: true,
    snapGrid: true,
    snapRoad: true,
    snapAngle: true,
    gridStep: 2,
    showRoads: true,
    autoRebuild: true,

    /* Selección actual: { kind: 'object'|'road'|'base', id: string, nodeIdx?: number } */
    sel: null,
    dirty: false,
    undoStack: [],
    redoStack: [],

    /* Estado de arrastre / dibujo activo */
    drag: null,
    drawRoadPts: [],
    drawBaseRectStart: null,
    drawBasePolyPts: [],
    cutRangeFirst: null,
    placeRotY: 0,
    roundaboutRadius: 14,
    roundaboutWidth: 10.4,

    lastGroundPt: null,
    lastSnapInfo: null,
    pointerScreen: { x: 0, y: 0 },
    hoverChanged: false
  };

  /* Grupos 3D del editor (separados del mundo real, ocultables en modo Vuelo/Captura) */
  const editorRoot = new THREE.Group();
  editorRoot.name = 'visorEditorRoot';
  S.add(editorRoot);

  const roadsOverlayGroup = new THREE.Group();
  const gizmoGroup = new THREE.Group();
  const previewGroup = new THREE.Group();
  const snapMarkerGroup = new THREE.Group();
  editorRoot.add(roadsOverlayGroup, gizmoGroup, previewGroup, snapMarkerGroup);

  const snapRingMesh = new THREE.Mesh(GEO_RING, MAT.snapRing);
  snapRingMesh.renderOrder = 30;
  snapRingMesh.visible = false;
  snapMarkerGroup.add(snapRingMesh);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const tmpVec = new THREE.Vector3();
  const tmpVec2 = new THREE.Vector3();

  /* Referencias DOM */
  const el = {
    toolbar: $('ed-toolbar'),
    subbar: $('ed-subbar'),
    measure: $('v-measure'),
    btnMode: $('btn-mode-toggle'),
    btnTopdown: $('btn-topdown'),
    btnSnap: $('btn-snap'),
    btnUndo: $('btn-undo'),
    btnRedo: $('btn-redo'),
    btnSave: $('btn-save'),
    inspector: $('ed-inspector-content'),
    chkSnapGrid: $('chk-snap-grid'),
    chkSnapRoad: $('chk-snap-road'),
    chkSnapAngle: $('chk-snap-angle'),
    chkShowRoads: $('chk-show-roads'),
    selGridSize: $('sel-grid-size'),
    lblGridStep: $('lbl-grid-step'),
    lblBasesCount: $('lbl-bases-count'),
    lblRoadsCount: $('lbl-roads-count'),
    basesList: $('ed-bases-list'),
    roadsList: $('ed-roads-list'),
    objsList: $('ed-objs-list'),
    inpSearchBases: $('inp-search-bases'),
    inpSearchRoads: $('inp-search-roads'),
    inpSearchObjs: $('inp-search-objs'),
    btnNewBaseRect: $('btn-new-base-rect'),
    btnNewBasePoly: $('btn-new-base-poly'),
    btnCopyAllBases: $('btn-copy-all-bases'),
    btnPanelDrawRoad: $('btn-panel-draw-road'),
    btnPanelDrawRound: $('btn-panel-draw-round'),
    btnRebuildRoads: $('btn-rebuild-roads'),
    chkAutoRebuild: $('chk-auto-rebuild'),
    selSpawnItem: $('sel-spawn-item'),
    btnActivatePlace: $('btn-activate-place'),
    hint: $('v-hint')
  };

  /* ---------- Utilidades generales ---------- */
  function clearGroupMeshes(grp) {
    while (grp.children.length) {
      const ch = grp.children[0];
      grp.remove(ch);
      ch.traverse(o => {
        if (o.geometry && o.geometry !== GEO_SPHERE && o.geometry !== GEO_BOX && o.geometry !== GEO_CONE && o.geometry !== GEO_DIAMOND && o.geometry !== GEO_RING) {
          o.geometry.dispose();
        }
        if (o.material && !Object.values(MAT).includes(o.material)) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
    }
  }

  function handleScaleAt(x, y, z, mult = 1) {
    const dist = Math.hypot(Cam.position.x - x, Cam.position.y - y, Cam.position.z - z);
    return cl(dist * 0.017 * mult, 0.55, 6.0);
  }

  function setDirty(flag = true) {
    state.dirty = !!flag;
    if (el.btnSave) {
      el.btnSave.classList.toggle('dirty', state.dirty);
      el.btnSave.textContent = state.dirty ? '💾 Guardar*' : '💾 Guardar';
    }
  }

  function pushUndo() {
    const snap = deepClone(getMapOverrides());
    state.undoStack.push(snap);
    if (state.undoStack.length > 40) state.undoStack.shift();
    state.redoStack.length = 0;
    updateUndoButtons();
  }

  function updateUndoButtons() {
    if (el.btnUndo) el.btnUndo.disabled = state.undoStack.length === 0;
    if (el.btnRedo) el.btnRedo.disabled = state.redoStack.length === 0;
  }

  function getActiveRouteByName(name) {
    const list = GameState.world.activeRoutes || [];
    return list.find(r => r.name === name) || null;
  }

  function getDefaultRouteByName(name) {
    const list = GameState.world.defaultRoutes || [];
    return list.find(r => r.name === name) || null;
  }

  function makeUniqueRouteName(baseName) {
    const clean = String(baseName || 'calle_custom').replace(/[^a-zA-Z0-9_]/g, '_');
    const used = new Set((GameState.world.activeRoutes || []).map(r => r.name));
    const ov = getMapOverrides();
    for (const r of (ov.routes.added || [])) used.add(r.name);
    if (!used.has(clean)) return clean;
    let n = 2;
    while (used.has(`${clean}_${n}`)) n++;
    return `${clean}_${n}`;
  }

  function makeUniqueId(prefix) {
    const ov = getMapOverrides();
    const used = new Set([
      ...(ov.bases || []).map(b => b.id),
      ...(ov.objects.added || []).map(o => o.id),
      ...(GameState.world.editableObjects || []).map(o => o.id)
    ]);
    let n = 1;
    while (used.has(`${prefix}_${n}`)) n++;
    return `${prefix}_${n}`;
  }

  function showMeasure(text, clientX, clientY) {
    if (!el.measure) return;
    if (!text) {
      el.measure.classList.remove('show');
      return;
    }
    el.measure.textContent = text;
    el.measure.style.left = Math.min(innerWidth - 190, Math.max(12, clientX + 16)) + 'px';
    el.measure.style.top = Math.min(innerHeight - 40, Math.max(12, clientY - 28)) + 'px';
    el.measure.classList.add('show');
  }

  function hideMeasure() {
    if (el.measure) el.measure.classList.remove('show');
  }

  function updateSubbar(html = '') {
    if (!el.subbar) return;
    if (!html || state.mode !== 'editor') {
      el.subbar.classList.remove('show');
      el.subbar.innerHTML = '';
      return;
    }
    el.subbar.innerHTML = html;
    el.subbar.classList.add('show');
  }

  function setTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.ed-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.ed-tab-body').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tabName));
  }

  /* ---------- Sincronización completa de snapshot (para Undo / Redo) ---------- */
  function applyFullOverridesSnapshot(prevOv, nextOv) {
    const routesChanged = JSON.stringify(prevOv.routes) !== JSON.stringify(nextOv.routes);
    const basesChanged = JSON.stringify(prevOv.bases) !== JSON.stringify(nextOv.bases);

    setMapOverrides(nextOv);

    /* Sincronizar objetos existentes (modified / deleted) */
    const modMap = nextOv.objects.modified || {};
    const delSet = new Set(nextOv.objects.deleted || []);
    const addedMap = new Map((nextOv.objects.added || []).map(o => [o.id, o]));

    const currentObjs = (GameState.world.editableObjects || []).slice();
    for (let i = 0; i < currentObjs.length; i++) {
      const rec = currentObjs[i];
      if (rec.isCustom) {
        const sp = addedMap.get(rec.id);
        if (!sp) {
          if (rec.kind === 'vehicle') ctx.removeCustomVehicle?.(rec.id);
          else removeCustomWorldObject(rec.id);
        } else {
          rec.applyTransform(+sp.x || 0, +sp.z || 0, +sp.dy || 0, +sp.rotY || 0, +sp.scale || 1, false);
        }
      } else {
        const mod = modMap[rec.id];
        const del = delSet.has(rec.id);
        rec.isModified = !!mod;
        rec.applyTransform(
          mod && Number.isFinite(+mod.x) ? +mod.x : rec.origX,
          mod && Number.isFinite(+mod.z) ? +mod.z : rec.origZ,
          mod && Number.isFinite(+mod.dy) ? +mod.dy : (rec.origDy || 0),
          mod && Number.isFinite(+mod.rotY) ? +mod.rotY : (rec.origRotY || 0),
          mod && Number.isFinite(+mod.scale) ? +mod.scale : (rec.origScale || 1),
          del
        );
      }
    }

    /* Spawnear objetos custom que existan en nextOv y no en escena */
    for (const sp of (nextOv.objects.added || [])) {
      if (GameState.world.editableObjectMap?.has(sp.id)) continue;
      if (sp.kind === 'vehicle') ctx.spawnCustomVehicle?.(sp);
      else spawnCustomWorldObject(sp);
    }

    if (routesChanged) {
      rebuildRoadsAndTerrain();
      ctx.repositionVehicles?.();
    } else if (basesChanged) {
      rebuildRoadsAndTerrain();
      ctx.repositionVehicles?.();
    }

    /* Validar selección */
    if (state.sel) {
      if (state.sel.kind === 'base' && !nextOv.bases.find(b => b.id === state.sel.id)) state.sel = null;
      else if (state.sel.kind === 'road' && !getActiveRouteByName(state.sel.id)) state.sel = null;
      else if (state.sel.kind === 'object' && !GameState.world.editableObjectMap?.has(state.sel.id)) state.sel = null;
    }

    setDirty(true);
    refreshAllUI();
    rebuildEditorVisuals();
  }

  function undo() {
    if (!state.undoStack.length) return;
    const cur = deepClone(getMapOverrides());
    const prev = state.undoStack.pop();
    state.redoStack.push(cur);
    updateUndoButtons();
    applyFullOverridesSnapshot(cur, prev);
    ctx.showToast('↩️ Deshacer', 'Se restauró el paso anterior.', null, false);
  }

  function redo() {
    if (!state.redoStack.length) return;
    const cur = deepClone(getMapOverrides());
    const next = state.redoStack.pop();
    state.undoStack.push(cur);
    updateUndoButtons();
    applyFullOverridesSnapshot(cur, next);
    ctx.showToast('↪️ Rehacer', 'Se reaplicó el cambio.', null, false);
  }

  /* ---------- Guardado en map_overrides.json (con metadatos Antigravity) ---------- */
  async function saveAll() {
    const ov = getMapOverrides();
    enrichOverridesForAntigravity(ov, GameState.world.mapRoutes || [], getTerrainHeight);
    const res = await saveMapOverrides(ov);
    if (res.ok) {
      setDirty(false);
      const bakTxt = res.backup ? ` (backup: ${res.backup})` : '';
      ctx.showToast('💾 map_overrides.json guardado', 'Aplicado al Visor, al Juego y listo para Antigravity' + bakTxt, null, false);
    } else {
      ctx.showToast('⚠️ Descargado map_overrides.json', 'Abrí con abrir_visor.bat para guardar directo en la carpeta del juego.', null, false);
    }
    refreshAllUI();
  }

  /* ---------- Raycasting al terreno y Snap ---------- */
  function setRayFromClient(clientX, clientY) {
    const rect = ctx.canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, Cam);
  }

  function raycastGround(clientX, clientY) {
    setRayFromClient(clientX, clientY);
    if (worldRefs.terrain) {
      const hits = raycaster.intersectObjects(worldRefs.terrain.children, true);
      if (hits.length) {
        const pt = hits[0].point;
        return { x: pt.x, y: pt.y, z: pt.z, hitTerrain: true };
      }
    }
    groundPlane.constant = -2.0;
    if (raycaster.ray.intersectPlane(groundPlane, tmpVec)) {
      const y = getTerrainHeight(tmpVec.x, tmpVec.z);
      return { x: tmpVec.x, y, z: tmpVec.z, hitTerrain: false };
    }
    return null;
  }

  function applySnap(x, z, opts = {}) {
    let sx = x, sz = z;
    let snappedType = null;
    if (!state.snapEnabled || opts.noSnap) {
      snapRingMesh.visible = false;
      return { x: round2(sx), z: round2(sz), snappedType: null };
    }

    /* 1. Snap a nodos existentes de calles (imán de empalme exacto) */
    if (state.snapRoad && opts.allowRoadSnap !== false) {
      const routes = GameState.world.activeRoutes || [];
      const snapR = Math.max(3.2, Math.min(9.0, Cam.position.y * 0.045));
      let bestD = snapR;
      let bestPt = null;
      for (let i = 0; i < routes.length; i++) {
        const rt = routes[i];
        const pts = rt.pts || [];
        for (let j = 0; j < pts.length; j++) {
          if (opts.ignoreRoute === rt.name && opts.ignoreNode === j) continue;
          const d = Math.hypot(x - pts[j][0], z - pts[j][1]);
          if (d < bestD) {
            bestD = d;
            bestPt = pts[j];
          }
        }
      }
      if (bestPt) {
        sx = bestPt[0];
        sz = bestPt[1];
        snappedType = 'road';
      }
    }

    /* 2. Snap de ángulo 15° / 90° respecto a punto ancla */
    if (!snappedType && state.snapAngle && opts.anchorPt) {
      const ax = opts.anchorPt[0], az = opts.anchorPt[1];
      const dx = x - ax, dz = z - az;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.5) {
        let ang = Math.atan2(dz, dx);
        const step = Math.PI / 12; // 15 grados
        const snappedAng = Math.round(ang / step) * step;
        if (Math.abs(ang - snappedAng) < 0.095) {
          const snappedDist = state.snapGrid ? Math.max(state.gridStep, Math.round(dist / state.gridStep) * state.gridStep) : dist;
          sx = ax + Math.cos(snappedAng) * snappedDist;
          sz = az + Math.sin(snappedAng) * snappedDist;
          snappedType = 'angle';
        }
      }
    }

    /* 3. Snap a grilla XZ */
    if (!snappedType && state.snapGrid) {
      const step = state.gridStep || 2;
      sx = Math.round(x / step) * step;
      sz = Math.round(z / step) * step;
      snappedType = 'grid';
    }

    if (snappedType === 'road') {
      const gy = getTerrainHeight(sx, sz) + 0.55;
      const sc = handleScaleAt(sx, gy, sz, 1.5);
      snapRingMesh.position.set(sx, gy, sz);
      snapRingMesh.scale.set(sc, sc, sc);
      snapRingMesh.visible = true;
    } else {
      snapRingMesh.visible = false;
    }

    return { x: round2(sx), z: round2(sz), snappedType };
  }

  /* ---------- Edición de Calles (helpers de datos + vista previa 60 FPS + reconstrucción 3D) ---------- */
  function commitRouteEdit(routeObj, opts = {}) {
    const ov = getMapOverrides();
    const isCustom = (ov.routes.added || []).some(r => r.name === routeObj.name) || routeObj.isCustom;
    const clean = {
      name: routeObj.name,
      width: cl(round2(routeObj.width || 10.4), 4, 28),
      closed: !!routeObj.closed,
      segs: routeObj.segs || 8,
      guardrails: !!routeObj.guardrails,
      hasSidewalk: routeObj.hasSidewalk !== false,
      curveMode: routeObj.curveMode || 'fillet',
      defaultCornerRadius: Math.max(0, round2(routeObj.defaultCornerRadius || 0)),
      cornerRadii: routeObj.cornerRadii ? deepClone(routeObj.cornerRadii) : {},
      pts: routeObj.pts.map(p => [round2(p[0]), round2(p[1])])
    };

    if (isCustom) {
      const idx = ov.routes.added.findIndex(r => r.name === clean.name);
      if (idx >= 0) ov.routes.added[idx] = clean;
      else ov.routes.added.push(clean);
    } else {
      ov.routes.deleted = (ov.routes.deleted || []).filter(n => n !== clean.name);
      ov.routes.modified[clean.name] = clean;
    }
    setDirty(true);
    if (opts.rebuild !== false && (state.autoRebuild || opts.forceRebuild)) {
      rebuildRoadsAndTerrain();
      ctx.repositionVehicles?.();
    } else {
      /* Actualizar copia en activeRoutes para mantener overlays sincronizados */
      const active = getActiveRouteByName(clean.name);
      if (active) Object.assign(active, clean, { isModified: !isCustom, isCustom });
    }
    rebuildEditorVisuals();
    refreshAllUI();
  }

  function deleteRouteByName(name) {
    const rt = getActiveRouteByName(name);
    if (!rt) return;
    pushUndo();
    const ov = getMapOverrides();
    const addedIdx = (ov.routes.added || []).findIndex(r => r.name === name);
    if (addedIdx >= 0) {
      ov.routes.added.splice(addedIdx, 1);
    } else {
      delete ov.routes.modified[name];
      if (!ov.routes.deleted.includes(name)) ov.routes.deleted.push(name);
    }
    if (state.sel && state.sel.kind === 'road' && state.sel.id === name) state.sel = null;
    setDirty(true);
    rebuildRoadsAndTerrain();
    ctx.repositionVehicles?.();
    rebuildEditorVisuals();
    refreshAllUI();
    ctx.showToast('🗑️ Calle eliminada', name, null, false);
  }

  function resetRouteToDefault(name) {
    const def = getDefaultRouteByName(name);
    if (!def) return;
    pushUndo();
    const ov = getMapOverrides();
    delete ov.routes.modified[name];
    ov.routes.deleted = (ov.routes.deleted || []).filter(n => n !== name);
    setDirty(true);
    rebuildRoadsAndTerrain();
    ctx.repositionVehicles?.();
    rebuildEditorVisuals();
    refreshAllUI();
    ctx.showToast('↺ Calle restaurada', name + ' volvió a su trazado original.', null, false);
  }

  function buildRoadRibbonPreview(rt, mat = MAT.ribbon, yBoost = 0.65) {
    const samples = sampleEditableRoute(rt);
    if (samples.length < 2) return null;
    const hw = (rt.width || 10.4) * 0.5;
    const pos = [];
    const idx = [];
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      let tx = next.x - prev.x, tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len; tz /= len;
      const nx = -tz, nz = tx;
      const y = Math.max(0.8, getTerrainHeight(p.x, p.z)) + yBoost;
      pos.push(p.x - nx * hw, y, p.z - nz * hw, p.x + nx * hw, y, p.z + nz * hw);
      if (i > 0) {
        const b = (i - 1) * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 18;
    return m;
  }

  /* ---------- Edición de Objetos (helpers) ---------- */
  function commitObjectTransform(rec, x, z, dy, rotY, scale, deleted = false) {
    if (!rec) return;
    const ov = getMapOverrides();
    rec.applyTransform(round2(x), round2(z), round2(dy), round2(rotY), round2(scale), !!deleted);
    if (rec.isCustom) {
      const list = ov.objects.added || [];
      const item = list.find(o => o.id === rec.id);
      if (deleted) {
        ov.objects.added = list.filter(o => o.id !== rec.id);
        if (rec.kind === 'vehicle') ctx.removeCustomVehicle?.(rec.id);
        else removeCustomWorldObject(rec.id);
        if (state.sel && state.sel.kind === 'object' && state.sel.id === rec.id) state.sel = null;
      } else if (item) {
        item.x = round2(x);
        item.z = round2(z);
        item.dy = round2(dy);
        item.rotY = round2(rotY);
        item.scale = round2(scale);
      }
    } else {
      if (deleted) {
        if (!ov.objects.deleted.includes(rec.id)) ov.objects.deleted.push(rec.id);
        delete ov.objects.modified[rec.id];
        rec.isModified = false;
      } else {
        ov.objects.deleted = (ov.objects.deleted || []).filter(id => id !== rec.id);
        ov.objects.modified[rec.id] = {
          x: round2(x),
          z: round2(z),
          dy: round2(dy),
          rotY: round2(rotY),
          scale: round2(scale)
        };
        rec.isModified = true;
      }
    }
    setDirty(true);
    GraphicsController.markDirty();
    invalidatePerfCull();
  }

  function resetObjectToOriginal(rec) {
    if (!rec || rec.isCustom) return;
    pushUndo();
    const ov = getMapOverrides();
    delete ov.objects.modified[rec.id];
    ov.objects.deleted = (ov.objects.deleted || []).filter(id => id !== rec.id);
    rec.isModified = false;
    rec.applyTransform(rec.origX, rec.origZ, rec.origDy || 0, rec.origRotY || 0, rec.origScale || 1, false);
    setDirty(true);
    rebuildEditorVisuals();
    refreshAllUI();
    ctx.showToast('↺ Objeto restaurado', rec.label + ' volvió a su lugar original.', null, false);
  }

  function duplicateSelected() {
    if (!state.sel) return;
    if (state.sel.kind === 'object') {
      const rec = GameState.world.editableObjectMap?.get(state.sel.id);
      if (!rec) return;
      if (rec.kind === 'landmark') {
        ctx.showToast('ℹ️ Edificio único', 'Los complejos emblemáticos se pueden mover/rotar, pero no duplicar.', null, false);
        return;
      }
      pushUndo();
      const id = makeUniqueId('custom_' + rec.kind);
      const spec = {
        id,
        kind: rec.kind,
        modelId: rec.subType,
        vehType: rec.subType,
        label: rec.label,
        x: round2(rec.x + 8),
        z: round2(rec.z + 8),
        dy: round2(rec.dy || 0),
        rotY: round2(rec.rotY || 0),
        scale: round2(rec.scale || 1),
        colorHex: rec.colorHex || null
      };
      getMapOverrides().objects.added.push(spec);
      const created = spec.kind === 'vehicle' ? ctx.spawnCustomVehicle?.(spec) : spawnCustomWorldObject(spec);
      if (created) {
        state.sel = { kind: 'object', id: created.id };
        setDirty(true);
        rebuildEditorVisuals();
        refreshAllUI();
        ctx.showToast('📄 Objeto duplicado', created.label, null, false);
      }
    } else if (state.sel.kind === 'base') {
      const ov = getMapOverrides();
      const orig = ov.bases.find(b => b.id === state.sel.id);
      if (!orig) return;
      pushUndo();
      const copy = deepClone(orig);
      copy.id = makeUniqueId('base');
      copy.label = orig.label + ' (copia)';
      copy.screenshot = '';
      if (copy.shape === 'poly') {
        copy.pts = (copy.pts || []).map(p => [round2(p[0] + 10), round2(p[1] + 10)]);
      } else {
        copy.x = round2(copy.x + 10);
        copy.z = round2(copy.z + 10);
      }
      ov.bases.push(copy);
      setDirty(true);
      if (copy.flattenTerrain && state.autoRebuild) rebuildRoadsAndTerrain();
      else rebuildConcreteBases();
      state.sel = { kind: 'base', id: copy.id };
      rebuildEditorVisuals();
      refreshAllUI();
      ctx.showToast('🧱 Base duplicada', copy.label, null, false);
    }
  }

  function deleteSelected() {
    if (!state.sel) return;
    if (state.sel.kind === 'object') {
      const rec = GameState.world.editableObjectMap?.get(state.sel.id);
      if (!rec) return;
      pushUndo();
      commitObjectTransform(rec, rec.x, rec.z, rec.dy, rec.rotY, rec.scale, true);
      state.sel = null;
      rebuildEditorVisuals();
      refreshAllUI();
      ctx.showToast('🗑️ Objeto eliminado/oculto', rec.label + ' (Ctrl+Z para deshacer)', null, false);
    } else if (state.sel.kind === 'base') {
      const ov = getMapOverrides();
      const idx = ov.bases.findIndex(b => b.id === state.sel.id);
      if (idx < 0) return;
      pushUndo();
      const removed = ov.bases.splice(idx, 1)[0];
      state.sel = null;
      setDirty(true);
      if (removed.flattenTerrain && state.autoRebuild) rebuildRoadsAndTerrain();
      else rebuildConcreteBases();
      rebuildEditorVisuals();
      refreshAllUI();
      ctx.showToast('🗑️ Base eliminada', removed.label, null, false);
    } else if (state.sel.kind === 'road') {
      const rt = getActiveRouteByName(state.sel.id);
      if (!rt) return;
      if (state.sel.nodeIdx != null && rt.pts.length > 2) {
        pushUndo();
        const copy = deepClone(rt);
        copy.pts.splice(state.sel.nodeIdx, 1);
        copy.cornerRadii = {};
        state.sel.nodeIdx = null;
        commitRouteEdit(copy);
        ctx.showToast('🗑️ Nodo eliminado', rt.name, null, false);
      } else {
        deleteRouteByName(rt.name);
      }
    }
  }

  /* ---------- Bases de Cemento: crear, actualizar, copiar referencia y capturar vista ---------- */
  function getSelectedBase() {
    if (!state.sel || state.sel.kind !== 'base') return null;
    return (getMapOverrides().bases || []).find(b => b.id === state.sel.id) || null;
  }

  function createConcreteBase(spec) {
    pushUndo();
    const ov = getMapOverrides();
    const id = makeUniqueId('base');
    const num = ov.bases.length + 1;
    const base = normalizeBase({
      id,
      label: spec.label || ('BASE ' + num),
      category: spec.category || 'edificio',
      status: 'pendiente',
      shape: spec.shape || 'rect',
      x: spec.x || 0,
      z: spec.z || 0,
      width: spec.width || 24,
      depth: spec.depth || 18,
      height: 0.38,
      rotY: spec.rotY || 0,
      frontDir: 0,
      cornerRadius: 0,
      pts: spec.pts || [],
      flattenTerrain: true,
      padBlend: 9,
      visibleInGame: true,
      notes: spec.notes || ''
    }, num - 1);
    const cb = getBaseCentroidAndBounds(base);
    if (base.shape === 'poly') {
      base.x = round2(cb.cx);
      base.z = round2(cb.cz);
      base.width = round2(cb.spanW);
      base.depth = round2(cb.spanD);
    }
    base.y = round2(Math.max(0.8, getTerrainHeight(base.x, base.z)));
    ov.bases.push(base);
    enrichOverridesForAntigravity(ov, GameState.world.mapRoutes || [], getTerrainHeight);
    setDirty(true);
    if (base.flattenTerrain && state.autoRebuild) rebuildRoadsAndTerrain();
    else rebuildConcreteBases();
    state.sel = { kind: 'base', id: base.id };
    setTool('select');
    setTab('inspector');
    rebuildEditorVisuals();
    refreshAllUI();
    setTimeout(() => {
      const lblInp = $('ed-base-label');
      if (lblInp) { lblInp.focus(); lblInp.select(); }
    }, 40);
    ctx.showToast('🧱 Base de cemento creada', `${base.label} (${round2(base.width)}×${round2(base.depth)}m)`, null, false);
    return base;
  }

  function updateBaseVisuals(base, rebuildTerrain = false) {
    enrichOverridesForAntigravity(getMapOverrides(), GameState.world.mapRoutes || [], getTerrainHeight);
    setDirty(true);
    if (rebuildTerrain && base.flattenTerrain && state.autoRebuild) {
      rebuildRoadsAndTerrain();
    } else {
      rebuildConcreteBases();
    }
    rebuildEditorVisuals();
  }

  function focusCameraOnBase(base) {
    if (!base) return;
    const cb = getBaseCentroidAndBounds(base);
    const span = Math.max(cb.spanW, cb.spanD, 18);
    const y = Math.max(1, getTerrainHeight(cb.cx, cb.cz));
    const fi = frontAngleInfo(base);
    /* Posicionar la cámara desde el lado del FRENTE en ángulo 3/4 elevado para ver fachada y cartel */
    const dist = span * 1.35 + 16;
    const camX = cb.cx + fi.vector[0] * dist * 0.72 + fi.vector[1] * dist * 0.45;
    const camZ = cb.cz + fi.vector[1] * dist * 0.72 - fi.vector[0] * dist * 0.45;
    const camY = y + Math.max(22, span * 1.05);
    ctx.setCameraLookAt(camX, camY, camZ, cb.cx, y + 1.5, cb.cz);
  }

  function focusCameraOnSelection() {
    if (!state.sel) return;
    if (state.sel.kind === 'base') {
      focusCameraOnBase(getSelectedBase());
    } else if (state.sel.kind === 'object') {
      const rec = GameState.world.editableObjectMap?.get(state.sel.id);
      if (!rec) return;
      const y = Math.max(0.5, getTerrainHeight(rec.x, rec.z));
      const d = Math.max(24, (rec.radius || 8) * 2.8);
      ctx.setCameraLookAt(rec.x - d * 0.8, y + d * 0.85, rec.z - d * 0.8, rec.x, y + 2, rec.z);
    } else if (state.sel.kind === 'road') {
      const rt = getActiveRouteByName(state.sel.id);
      if (!rt || !rt.pts.length) return;
      const mid = rt.pts[(rt.pts.length / 2) | 0];
      const y = Math.max(1, getTerrainHeight(mid[0], mid[1]));
      ctx.setCameraLookAt(mid[0] - 42, y + 65, mid[1] - 42, mid[0], y, mid[1]);
    }
  }

  async function copyBaseReference(basesOrOne) {
    const ov = getMapOverrides();
    enrichOverridesForAntigravity(ov, GameState.world.mapRoutes || [], getTerrainHeight);
    const txt = buildAntigravityReferenceText(basesOrOne);
    try {
      await navigator.clipboard.writeText(txt);
      ctx.showToast('📋 Referencia copiada', 'Pegala directo en el chat de Antigravity.', null, false);
    } catch (_) {
      window.prompt('Copiá esta referencia para Antigravity:', txt);
    }
  }

  async function captureBaseView(base) {
    if (!base) return;
    focusCameraOnBase(base);
    /* Ocultar temporalmente solo los gizmos de edición, pero DEJAR visible la losa, etiqueta 3D y flecha FRENTE */
    const prevVis = editorRoot.visible;
    editorRoot.visible = false;
    try {
      const relPath = await ctx.captureBaseScreenshot?.(base.label || base.id);
      if (relPath) {
        pushUndo();
        base.screenshot = relPath;
        setDirty(true);
        refreshAllUI();
        ctx.showToast('📸 Vista de base vinculada', `${base.label} → ${relPath} (Ctrl+S para guardar)`, null, true);
      }
    } finally {
      editorRoot.visible = prevVis;
    }
  }

  /* ---------- Construcción de Visuales 3D del Editor (overlays de calles + gizmos) ---------- */
  function rebuildEditorVisuals() {
    clearGroupMeshes(roadsOverlayGroup);
    clearGroupMeshes(gizmoGroup);
    editorRoot.visible = (state.mode === 'editor');
    if (state.mode !== 'editor') return;

    /* 1. Trazas de calles (si está activado o hay calle seleccionada / herramienta de calle) */
    const showRoadLines = state.showRoads || state.tool === 'draw-road' || state.tool === 'draw-roundabout' || (state.sel && state.sel.kind === 'road');
    if (showRoadLines) {
      const routes = GameState.world.activeRoutes || [];
      for (let i = 0; i < routes.length; i++) {
        const rt = routes[i];
        const isSel = state.sel && state.sel.kind === 'road' && state.sel.id === rt.name;
        const samples = sampleEditableRoute(rt);
        if (samples.length < 2) continue;

        const pts3 = samples.map(p => new THREE.Vector3(p.x, Math.max(0.5, getTerrainHeight(p.x, p.z)) + (isSel ? 0.8 : 0.45), p.z));
        const lGeo = new THREE.BufferGeometry().setFromPoints(pts3);
        const lCol = isSel ? 0xf0c850 : (rt.isCustom ? 0x67e883 : rt.isModified ? 0xff9844 : 0x3da5e6);
        const lMat = new THREE.LineBasicMaterial({ color: lCol, transparent: true, opacity: isSel ? 1.0 : 0.52, depthTest: !isSel });
        const line = new THREE.Line(lGeo, lMat);
        line.renderOrder = isSel ? 22 : 10;
        roadsOverlayGroup.add(line);

        if (isSel) {
          const rib = buildRoadRibbonPreview(rt, MAT.ribbon, 0.55);
          if (rib) roadsOverlayGroup.add(rib);

          /* Nodos de control de la calle seleccionada */
          const cpts = rt.pts || [];
          for (let j = 0; j < cpts.length; j++) {
            const px = cpts[j][0], pz = cpts[j][1];
            const py = Math.max(0.5, getTerrainHeight(px, pz)) + 1.1;
            const isNodeSel = state.sel.nodeIdx === j;
            const mat = isNodeSel ? MAT.orange : (j === 0 ? MAT.green : (j === cpts.length - 1 && !rt.closed) ? MAT.cyan : MAT.gold);
            const sp = new THREE.Mesh(GEO_SPHERE, mat);
            const sc = handleScaleAt(px, py, pz, isNodeSel ? 1.35 : 1.05);
            sp.position.set(px, py, pz);
            sp.scale.setScalar(sc);
            sp.renderOrder = 26;
            sp.userData.handle = { type: 'road-node', routeName: rt.name, nodeIdx: j };
            roadsOverlayGroup.add(sp);
          }

          /* Manijas '+' en punto medio de cada tramo para insertar nodos fácilmente */
          const segCount = rt.closed ? cpts.length : cpts.length - 1;
          for (let j = 0; j < segCount; j++) {
            const a = cpts[j], b = cpts[(j + 1) % cpts.length];
            const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
            const my = Math.max(0.5, getTerrainHeight(mx, mz)) + 1.05;
            const dm = new THREE.Mesh(GEO_DIAMOND, MAT.white);
            const sc = handleScaleAt(mx, my, mz, 0.72);
            dm.position.set(mx, my, mz);
            dm.scale.setScalar(sc);
            dm.renderOrder = 25;
            dm.userData.handle = { type: 'road-insert', routeName: rt.name, segIdx: j, x: mx, z: mz };
            roadsOverlayGroup.add(dm);
          }

          /* Manijas de ESTIRAR (flechas verdes/cian más allá del inicio y fin para alargar la calle) */
          if (!rt.closed && cpts.length >= 2) {
            const addExtendHandle = (endName, tipPt, prevPt, mat) => {
              let dx = tipPt[0] - prevPt[0], dz = tipPt[1] - prevPt[1];
              const len = Math.hypot(dx, dz) || 1;
              dx /= len; dz /= len;
              const extDist = Math.max(4.5, (rt.width || 10) * 0.55);
              const ex = tipPt[0] + dx * extDist;
              const ez = tipPt[1] + dz * extDist;
              const ey = Math.max(0.5, getTerrainHeight(ex, ez)) + 1.2;
              const cone = new THREE.Mesh(GEO_CONE, mat);
              const sc = handleScaleAt(ex, ey, ez, 1.1);
              cone.position.set(ex, ey, ez);
              cone.scale.setScalar(sc);
              /* Apuntar cono a lo largo de (dx, 0, dz) */
              cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, 0, dz));
              cone.renderOrder = 27;
              cone.userData.handle = { type: 'road-extend', routeName: rt.name, end: endName };
              roadsOverlayGroup.add(cone);
            };
            addExtendHandle('start', cpts[0], cpts[1], MAT.green);
            addExtendHandle('end', cpts[cpts.length - 1], cpts[cpts.length - 2], MAT.cyan);
          }
        }
      }
    }

    /* 2. Gizmo para OBJETO seleccionado */
    if (state.sel && state.sel.kind === 'object') {
      const rec = GameState.world.editableObjectMap?.get(state.sel.id);
      if (rec && !rec.deleted) {
        const y = getTerrainHeight(rec.x, rec.z) + (rec.dy || 0);
        const r = Math.max(2.5, (rec.radius || 5) * (rec.scale || 1));

        /* Aro base en el suelo */
        const ring = new THREE.Mesh(GEO_RING, MAT.gold);
        ring.position.set(rec.x, y + 0.35, rec.z);
        ring.scale.set(r + 0.9, r + 0.9, r + 0.9);
        ring.renderOrder = 24;
        ring.userData.handle = { type: 'obj-move', id: rec.id };
        gizmoGroup.add(ring);

        /* Flecha verde vertical Y (altura) */
        const topY = y + Math.max(4.5, (rec.height || 5) * (rec.scale || 1)) + 2.5;
        const yStemGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(rec.x, y + 0.4, rec.z),
          new THREE.Vector3(rec.x, topY, rec.z)
        ]);
        gizmoGroup.add(new THREE.Line(yStemGeo, new THREE.LineBasicMaterial({ color: 0x52e068, depthTest: false })));
        const yCone = new THREE.Mesh(GEO_CONE, MAT.green);
        const ySc = handleScaleAt(rec.x, topY, rec.z, 1.1);
        yCone.position.set(rec.x, topY, rec.z);
        yCone.scale.setScalar(ySc);
        yCone.renderOrder = 27;
        yCone.userData.handle = { type: 'obj-y', id: rec.id };
        gizmoGroup.add(yCone);

        /* Manija cian de rotación (rotY) */
        const rotDist = r + 3.2;
        const rx = rec.x + Math.sin(rec.rotY || 0) * rotDist;
        const rz = rec.z + Math.cos(rec.rotY || 0) * rotDist;
        const rotLineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(rec.x, y + 0.6, rec.z),
          new THREE.Vector3(rx, y + 0.6, rz)
        ]);
        gizmoGroup.add(new THREE.Line(rotLineGeo, new THREE.LineBasicMaterial({ color: 0x38d0ff, depthTest: false })));
        const rotKnob = new THREE.Mesh(GEO_SPHERE, MAT.cyan);
        rotKnob.position.set(rx, y + 0.8, rz);
        rotKnob.scale.setScalar(handleScaleAt(rx, y + 0.8, rz, 1.05));
        rotKnob.renderOrder = 27;
        rotKnob.userData.handle = { type: 'obj-rot', id: rec.id };
        gizmoGroup.add(rotKnob);
      }
    }

    /* 3. Gizmo para BASE DE CEMENTO seleccionada */
    if (state.sel && state.sel.kind === 'base') {
      const base = getSelectedBase();
      if (base) {
        const cb = getBaseCentroidAndBounds(base);
        const cx = base.shape === 'poly' ? cb.cx : base.x;
        const cz = base.shape === 'poly' ? cb.cz : base.z;
        const groundY = getTerrainHeight(cx, cz);
        const topY = (base.autoY !== false ? (Math.max(0.8, groundY) + (base.yOffset || 0)) : base.y) + (base.height || 0.35) + 0.6;

        if (base.shape === 'rect') {
          const hw = base.width * 0.5, hd = base.depth * 0.5;
          const cos = Math.cos(base.rotY || 0), sin = Math.sin(base.rotY || 0);
          const toW = (lx, lz) => [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos];

          /* 4 manijas de bordes (estirar N/S/E/O manteniendo lado opuesto fijo) */
          const edges = [
            { side: 'e', lx: hw, lz: 0 },
            { side: 'w', lx: -hw, lz: 0 },
            { side: 's', lx: 0, lz: hd },
            { side: 'n', lx: 0, lz: -hd }
          ];
          for (const ed of edges) {
            const [wx, wz] = toW(ed.lx, ed.lz);
            const h = new THREE.Mesh(GEO_BOX, MAT.cyan);
            const sc = handleScaleAt(wx, topY, wz, 1.15);
            h.position.set(wx, topY, wz);
            h.scale.set(sc * 1.4, sc * 0.65, sc * 1.4);
            h.rotation.y = base.rotY || 0;
            h.renderOrder = 27;
            h.userData.handle = { type: 'base-edge', id: base.id, side: ed.side };
            gizmoGroup.add(h);
          }

          /* 4 esquinas para estirar en 2 ejes */
          for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const [wx, wz] = toW(sx * hw, sz * hd);
            const h = new THREE.Mesh(GEO_SPHERE, MAT.gold);
            const sc = handleScaleAt(wx, topY, wz, 0.95);
            h.position.set(wx, topY, wz);
            h.scale.setScalar(sc);
            h.renderOrder = 27;
            h.userData.handle = { type: 'base-corner', id: base.id, sx, sz };
            gizmoGroup.add(h);
          }

          /* Manija magenta de rotación de la base */
          const [rx, rz] = toW(0, hd + Math.max(4.5, hd * 0.25));
          const rotLineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(cx, topY, cz),
            new THREE.Vector3(rx, topY, rz)
          ]);
          gizmoGroup.add(new THREE.Line(rotLineGeo, new THREE.LineBasicMaterial({ color: 0xe058ff, depthTest: false })));
          const rotH = new THREE.Mesh(GEO_SPHERE, MAT.magenta);
          rotH.position.set(rx, topY + 0.3, rz);
          rotH.scale.setScalar(handleScaleAt(rx, topY, rz, 1.1));
          rotH.renderOrder = 28;
          rotH.userData.handle = { type: 'base-rot', id: base.id };
          gizmoGroup.add(rotH);
        } else {
          /* Polígono: vértices arrastrables + puntos medios '+' para insertar esquinas */
          const pts = base.pts || [];
          for (let i = 0; i < pts.length; i++) {
            const px = pts[i][0], pz = pts[i][1];
            const isNodeSel = state.sel.nodeIdx === i;
            const sp = new THREE.Mesh(GEO_SPHERE, isNodeSel ? MAT.orange : MAT.gold);
            sp.position.set(px, topY, pz);
            sp.scale.setScalar(handleScaleAt(px, topY, pz, isNodeSel ? 1.3 : 1.05));
            sp.renderOrder = 27;
            sp.userData.handle = { type: 'base-poly-pt', id: base.id, nodeIdx: i };
            gizmoGroup.add(sp);

            const nxt = pts[(i + 1) % pts.length];
            const mx = (px + nxt[0]) * 0.5, mz = (pz + nxt[1]) * 0.5;
            const dm = new THREE.Mesh(GEO_DIAMOND, MAT.cyan);
            dm.position.set(mx, topY, mz);
            dm.scale.setScalar(handleScaleAt(mx, topY, mz, 0.72));
            dm.renderOrder = 26;
            dm.userData.handle = { type: 'base-poly-insert', id: base.id, segIdx: i, x: mx, z: mz };
            gizmoGroup.add(dm);
          }
        }

        /* Manija verde de dirección FRENTE / ENTRADA (común a rectángulo y polígono) */
        const fi = frontAngleInfo(base);
        const fDist = Math.max(cb.spanW, cb.spanD) * 0.5 + 4.5;
        const fx = cx + fi.vector[0] * fDist;
        const fz = cz + fi.vector[1] * fDist;
        const fLineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(cx, topY + 0.3, cz),
          new THREE.Vector3(fx, topY + 0.3, fz)
        ]);
        gizmoGroup.add(new THREE.Line(fLineGeo, new THREE.LineBasicMaterial({ color: 0x52e068, depthTest: false })));
        const fCone = new THREE.Mesh(GEO_CONE, MAT.green);
        fCone.position.set(fx, topY + 0.4, fz);
        fCone.scale.setScalar(handleScaleAt(fx, topY + 0.4, fz, 1.25));
        fCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(fi.vector[0], 0, fi.vector[1]));
        fCone.renderOrder = 28;
        fCone.userData.handle = { type: 'base-front', id: base.id };
        gizmoGroup.add(fCone);
      }
    }

    GraphicsController.markDirty();
    invalidatePerfCull();
  }

  /* ---------- Selección bajo el cursor ---------- */
  function pickHandleUnderCursor(clientX, clientY) {
    setRayFromClient(clientX, clientY);
    const hits = raycaster.intersectObjects([gizmoGroup, roadsOverlayGroup], true);
    for (let i = 0; i < hits.length; i++) {
      let o = hits[i].object;
      while (o) {
        if (o.userData && o.userData.handle) return { handle: o.userData.handle, point: hits[i].point };
        o = o.parent;
      }
    }
    return null;
  }

  function pickEntityUnderCursor(clientX, clientY) {
    setRayFromClient(clientX, clientY);
    const gp = raycastGround(clientX, clientY);

    /* 1. Bases de cemento */
    if (worldRefs.basesGroup) {
      const bHits = raycaster.intersectObjects(worldRefs.basesGroup.children, true);
      for (let i = 0; i < bHits.length; i++) {
        let o = bHits[i].object;
        while (o) {
          if (o.userData && o.userData.baseId) {
            return { kind: 'base', id: o.userData.baseId, point: bHits[i].point };
          }
          o = o.parent;
        }
      }
    }
    if (gp) {
      const bases = getMapOverrides().bases || [];
      for (let i = bases.length - 1; i >= 0; i--) {
        if (signedDistToBase2D(gp.x, gp.z, bases[i]) <= 0.35) {
          return { kind: 'base', id: bases[i].id, point: new THREE.Vector3(gp.x, gp.y, gp.z) };
        }
      }
    }

    /* 2. Objetos editables (raycast directo a grupos de landmarks/custom/vehículos + prueba analítica a casas/árboles/postes/rocas instanciados) */
    let bestObj = null;
    let bestObjDist = Infinity;

    const groupRoots = [];
    worldRefs.editableObjectGroups.forEach(g => { if (g && g.visible) groupRoots.push(g); });
    for (const w of (GameState.world.vehs || [])) {
      if (w && w.m && w.m.visible && w._editorId) groupRoots.push(w.m);
    }
    if (groupRoots.length) {
      const mHits = raycaster.intersectObjects(groupRoots, true);
      for (let i = 0; i < mHits.length; i++) {
        let o = mHits[i].object;
        let eid = null;
        while (o) {
          if (o.userData && o.userData.editableId) { eid = o.userData.editableId; break; }
          o = o.parent;
        }
        if (eid && mHits[i].distance < bestObjDist) {
          bestObjDist = mHits[i].distance;
          bestObj = { kind: 'object', id: eid, point: mHits[i].point };
          break;
        }
      }
    }

    /* Prueba analítica ultra rápida rayo vs esfera envolvente de TODOS los objetos instanciados (casas GLB, árboles, postes, rocas) */
    const allObjs = GameState.world.editableObjects || [];
    const ro = raycaster.ray.origin;
    const rd = raycaster.ray.direction;
    for (let i = 0; i < allObjs.length; i++) {
      const rec = allObjs[i];
      if (!rec || rec.deleted || rec.group) continue;
      const sc = rec.scale || 1;
      const h = (rec.height || 4) * sc;
      const r = Math.max(1.3, (rec.radius || 3.5) * sc * 0.85);
      const cy = getTerrainHeight(rec.x, rec.z) + (rec.dy || 0) + h * 0.45;
      const ox = rec.x - ro.x, oy = cy - ro.y, oz = rec.z - ro.z;
      const proj = ox * rd.x + oy * rd.y + oz * rd.z;
      if (proj < 0 || proj > bestObjDist) continue;
      const d2 = (ox * ox + oy * oy + oz * oz) - proj * proj;
      if (d2 <= r * r) {
        bestObjDist = proj;
        bestObj = { kind: 'object', id: rec.id, point: new THREE.Vector3(rec.x, cy, rec.z) };
      }
    }

    if (bestObj) return bestObj;

    /* 3. Calles (por distancia a la traza sobre el suelo) */
    if (gp) {
      const routes = GameState.world.activeRoutes || [];
      let bestRt = null;
      let bestD = Infinity;
      for (let i = 0; i < routes.length; i++) {
        const rt = routes[i];
        const samples = sampleEditableRoute(rt).map(p => [p.x, p.z]);
        if (samples.length < 2) continue;
        const pr = projectPointToPolyline(gp.x, gp.z, samples, false);
        const tol = Math.max((rt.width || 10.4) * 0.68, 6.2);
        if (pr.dist <= tol && pr.dist < bestD) {
          bestD = pr.dist;
          bestRt = { kind: 'road', id: rt.name, point: new THREE.Vector3(pr.x, gp.y, pr.z) };
        }
      }
      if (bestRt) return bestRt;
    }

    return null;
  }

  /* ---------- Dibujo de previews temporales a 60 FPS ---------- */
  function updateLivePreview(clientX, clientY) {
    clearGroupMeshes(previewGroup);
    if (state.mode !== 'editor') { hideMeasure(); return; }

    /* Preview de calle mientras se arrastra un nodo / estiramiento / mover entera */
    if (state.drag && state.drag.previewRoute) {
      const rib = buildRoadRibbonPreview(state.drag.previewRoute, MAT.ribbon, 0.7);
      if (rib) previewGroup.add(rib);
      return;
    }

    /* Preview de rectángulo mientras se dibuja nueva Base de Cemento */
    if (state.tool === 'draw-base-rect' && state.drawBaseRectStart && state.lastGroundPt) {
      const a = state.drawBaseRectStart;
      const b = state.lastGroundPt;
      const w = Math.max(2, Math.abs(b.x - a.x));
      const d = Math.max(2, Math.abs(b.z - a.z));
      const cx = (a.x + b.x) * 0.5;
      const cz = (a.z + b.z) * 0.5;
      const cy = Math.max(0.8, getTerrainHeight(cx, cz)) + 0.5;
      const m = new THREE.Mesh(GEO_BOX, MAT.baseGhost);
      m.position.set(cx, cy, cz);
      m.scale.set(w, 0.5, d);
      m.renderOrder = 22;
      previewGroup.add(m);
      showMeasure(`Base: ${round2(w)} m × ${round2(d)} m (${Math.round(w * d)} m²)`, clientX, clientY);
      return;
    }

    /* Preview de polígono mientras se dibuja nueva Base Poligonal */
    if (state.tool === 'draw-base-poly' && state.drawBasePolyPts.length > 0 && state.lastGroundPt) {
      const pts = state.drawBasePolyPts.concat([[state.lastGroundPt.x, state.lastGroundPt.z]]);
      const pts3 = pts.map(p => new THREE.Vector3(p[0], Math.max(0.8, getTerrainHeight(p[0], p[1])) + 0.85, p[1]));
      if (pts3.length >= 3) pts3.push(pts3[0].clone());
      const lGeo = new THREE.BufferGeometry().setFromPoints(pts3);
      previewGroup.add(new THREE.Line(lGeo, new THREE.LineBasicMaterial({ color: 0x67e883, depthTest: false })));
      for (const p of state.drawBasePolyPts) {
        const py = Math.max(0.8, getTerrainHeight(p[0], p[1])) + 0.9;
        const sp = new THREE.Mesh(GEO_SPHERE, MAT.gold);
        sp.position.set(p[0], py, p[1]);
        sp.scale.setScalar(handleScaleAt(p[0], py, p[1], 0.95));
        previewGroup.add(sp);
      }
      const prev = state.drawBasePolyPts[state.drawBasePolyPts.length - 1];
      const len = Math.hypot(state.lastGroundPt.x - prev[0], state.lastGroundPt.z - prev[1]);
      showMeasure(`Polígono (${state.drawBasePolyPts.length} pts) · Tramo: ${round2(len)} m · Doble clic o Enter cierra`, clientX, clientY);
      return;
    }

    /* Preview de nueva calle dibujada punto por punto */
    if (state.tool === 'draw-road' && state.drawRoadPts.length > 0 && state.lastGroundPt) {
      const pts = state.drawRoadPts.concat([[state.lastGroundPt.x, state.lastGroundPt.z]]);
      const tempRt = { name: '_preview', width: 10.4, closed: false, curveMode: 'fillet', defaultCornerRadius: 6, pts };
      const rib = buildRoadRibbonPreview(tempRt, MAT.ribbon, 0.7);
      if (rib) previewGroup.add(rib);
      const prev = state.drawRoadPts[state.drawRoadPts.length - 1];
      const dx = state.lastGroundPt.x - prev[0], dz = state.lastGroundPt.z - prev[1];
      const len = Math.hypot(dx, dz);
      const deg = Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360);
      showMeasure(`Nueva calle: ${round2(len)} m · ${deg}° · Doble clic o Enter termina`, clientX, clientY);
      return;
    }

    /* Preview de nueva rotonda */
    if (state.tool === 'draw-roundabout' && state.lastGroundPt) {
      const pts = makeRoundaboutPoints(state.lastGroundPt.x, state.lastGroundPt.z, state.roundaboutRadius, 16);
      const rib = buildRoadRibbonPreview({ width: state.roundaboutWidth, closed: true, curveMode: 'spline', segs: 3, pts }, MAT.ribbon, 0.7);
      if (rib) previewGroup.add(rib);
      showMeasure(`Rotonda R=${state.roundaboutRadius}m · Ancho=${state.roundaboutWidth}m · Clic para colocar`, clientX, clientY);
      return;
    }

    /* Preview de corte de calle (cut-split / cut-range) */
    if (state.sel && state.sel.kind === 'road' && (state.roadSubTool === 'cut-split' || state.roadSubTool === 'cut-range') && state.lastGroundPt) {
      const rt = getActiveRouteByName(state.sel.id);
      if (rt) {
        const pr = projectPointToPolyline(state.lastGroundPt.x, state.lastGroundPt.z, rt.pts, rt.closed);
        const py = Math.max(0.8, getTerrainHeight(pr.x, pr.z)) + 1.0;
        const cutRing = new THREE.Mesh(GEO_RING, MAT.red);
        cutRing.position.set(pr.x, py, pr.z);
        cutRing.scale.setScalar((rt.width || 10) * 0.58);
        cutRing.renderOrder = 29;
        previewGroup.add(cutRing);

        if (state.roadSubTool === 'cut-range' && state.cutRangeFirst) {
          const p0 = state.cutRangeFirst;
          const y0 = Math.max(0.8, getTerrainHeight(p0.x, p0.z)) + 1.0;
          const ring0 = new THREE.Mesh(GEO_RING, MAT.red);
          ring0.position.set(p0.x, y0, p0.z);
          ring0.scale.setScalar((rt.width || 10) * 0.58);
          previewGroup.add(ring0);
          const spanGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(p0.x, y0 + 0.5, p0.z),
            new THREE.Vector3(pr.x, py + 0.5, pr.z)
          ]);
          previewGroup.add(new THREE.Line(spanGeo, new THREE.LineBasicMaterial({ color: 0xff3838, depthTest: false })));
          showMeasure(`✂️ Recortar tramo (${round2(Math.abs(pr.arcLen - p0.arcLen))} m) · 2º clic confirma`, clientX, clientY);
        } else {
          showMeasure(state.roadSubTool === 'cut-split' ? '✂️ Clic para dividir calle en 2 aquí' : '✂️ 1er clic: inicio del tramo a recortar', clientX, clientY);
        }
        return;
      }
    }

    /* Preview de extensión de calle (extend-start / extend-end) */
    if (state.sel && state.sel.kind === 'road' && (state.roadSubTool === 'extend-start' || state.roadSubTool === 'extend-end') && state.lastGroundPt) {
      const rt = getActiveRouteByName(state.sel.id);
      if (rt && rt.pts.length >= 2) {
        const anchor = state.roadSubTool === 'extend-start' ? rt.pts[0] : rt.pts[rt.pts.length - 1];
        const tempRt = {
          width: rt.width, closed: false, curveMode: 'straight',
          pts: [anchor, [state.lastGroundPt.x, state.lastGroundPt.z]]
        };
        const rib = buildRoadRibbonPreview(tempRt, MAT.ribbon, 0.7);
        if (rib) previewGroup.add(rib);
        const dx = state.lastGroundPt.x - anchor[0], dz = state.lastGroundPt.z - anchor[1];
        const deg = Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360);
        showMeasure(`Estirar: +${round2(Math.hypot(dx, dz))} m · ${deg}° · Clic agrega tramo`, clientX, clientY);
        return;
      }
    }

    /* Preview fantasma al colocar objeto nuevo */
    if (state.tool === 'place-obj' && state.lastGroundPt) {
      const [kind, sub] = (el.selSpawnItem?.value || 'house:casa_01').split(':');
      let w = 4, h = 4, d = 4;
      if (kind === 'house') {
        const def = HOUSE_BY_ID[sub] || HOUSE_DEFS[0];
        w = def.width; h = def.height; d = def.depth;
      } else if (kind === 'kiosk') { w = 7; h = 4; d = 7; }
      else if (kind === 'busStop') { w = 4.4; h = 2.8; d = 2.0; }
      else if (kind === 'tree') {
        const tDef = resolveTreeDef(sub);
        w = tDef.width; h = tDef.height; d = tDef.depth;
      }
      else if (kind === 'pole') { w = 0.8; h = 5.6; d = 0.8; }
      else if (kind === 'rock') { w = 3.6; h = 2; d = 3.2; }
      else if (kind === 'vehicle') { w = 2.4; h = 1.6; d = sub === 'bus' ? 10.5 : 4.8; }
      const m = new THREE.Mesh(GEO_BOX, MAT.baseGhost);
      const gy = getTerrainHeight(state.lastGroundPt.x, state.lastGroundPt.z);
      m.position.set(state.lastGroundPt.x, gy + h * 0.5, state.lastGroundPt.z);
      m.scale.set(w, h, d);
      m.rotation.y = state.placeRotY;
      m.renderOrder = 22;
      previewGroup.add(m);
      showMeasure(`Colocar ${sub} · R rotar (${Math.round(((state.placeRotY * 180) / Math.PI + 360) % 360)}°) · Clic coloca`, clientX, clientY);
      return;
    }

    if (!state.drag) hideMeasure();
  }

  /* ---------- Cambio de Modo y Herramienta ---------- */
  function setMode(nextMode) {
    state.mode = nextMode === 'flight' ? 'flight' : 'editor';
    document.body.classList.toggle('mode-editor', state.mode === 'editor');
    document.body.classList.toggle('mode-flight', state.mode === 'flight');
    if (el.btnMode) {
      el.btnMode.classList.toggle('active', state.mode === 'editor');
      el.btnMode.textContent = state.mode === 'editor' ? '🛠️ Editor' : '✈️ Vuelo';
    }
    if (state.mode === 'flight') {
      cancelActiveDrawing();
      hideMeasure();
      updateSubbar('');
    } else if (document.pointerLockElement === ctx.canvas) {
      try { document.exitPointerLock(); } catch (_) {}
    }
    if (el.hint) {
      el.hint.innerHTML = state.mode === 'editor'
        ? '<b>Clic izq.</b> seleccionar/editar · <b>Clic der.</b> mirar · <b>WASD/Espacio/C</b> volar · <b>T</b> Cenital 90° · <b>Tab</b> Vuelo limpio · <b>R</b> rotar · <b>Ctrl+Z/Y</b> deshacer · <b>Ctrl+S</b> guardar'
        : '<b>MODO VUELO LIMPIO</b> · <b>Clic</b> mirar con mouse (Esc suelta) · <b>WASD</b> volar · <b>F2/P</b> captura · <b>Tab</b> volver al Editor';
    }
    rebuildEditorVisuals();
    ctx.onModeChange?.(state.mode);
  }

  function cancelActiveDrawing() {
    state.drag = null;
    state.drawRoadPts.length = 0;
    state.drawBaseRectStart = null;
    state.drawBasePolyPts.length = 0;
    state.cutRangeFirst = null;
    clearGroupMeshes(previewGroup);
    snapRingMesh.visible = false;
    hideMeasure();
  }

  function setTool(nextTool) {
    if (state.mode !== 'editor') setMode('editor');
    cancelActiveDrawing();
    state.tool = nextTool || 'select';
    if (state.tool !== 'select') state.roadSubTool = 'nodes';
    document.body.classList.toggle('tool-draw', state.tool !== 'select');
    document.querySelectorAll('#ed-toolbar [data-tool]').forEach(b => {
      b.classList.toggle('active', b.dataset.tool === state.tool);
    });
    refreshSubbarForCurrentState();
    rebuildEditorVisuals();
  }

  function setRoadSubTool(sub) {
    state.roadSubTool = sub || 'nodes';
    state.cutRangeFirst = null;
    clearGroupMeshes(previewGroup);
    refreshSubbarForCurrentState();
    renderInspector();
  }

  function refreshSubbarForCurrentState() {
    if (state.mode !== 'editor') { updateSubbar(''); return; }
    if (state.tool === 'draw-road') {
      updateSubbar('🛣️ <b>Dibujar calle nueva:</b> clic punto por punto en el mapa · <b>Doble clic o Enter</b> finaliza · <b>Esc</b> cancela');
      return;
    }
    if (state.tool === 'draw-roundabout') {
      updateSubbar(`⭕ <b>Crear rotonda:</b> clic donde ubicar el centro · Radio: <input id="sub-rr" type="number" value="${state.roundaboutRadius}" min="6" max="45" style="width:52px" class="v-input"> m · Ancho: <input id="sub-rw" type="number" value="${state.roundaboutWidth}" min="6" max="20" step="0.5" style="width:52px" class="v-input"> m`);
      const rr = $('sub-rr'), rw = $('sub-rw');
      if (rr) rr.oninput = () => { state.roundaboutRadius = cl(parseFloat(rr.value) || 14, 6, 45); };
      if (rw) rw.oninput = () => { state.roundaboutWidth = cl(parseFloat(rw.value) || 10.4, 6, 20); };
      return;
    }
    if (state.tool === 'draw-base-rect') {
      updateSubbar('🧱 <b>Nueva Base de Cemento Rectangular:</b> mantené apretado y arrastrá de una esquina a la otra en el mapa · <b>Esc</b> cancela');
      return;
    }
    if (state.tool === 'draw-base-poly') {
      updateSubbar('⬠ <b>Nueva Base Poligonal:</b> clic para cada vértice · <b>Doble clic, Enter o clic en el 1er punto</b> cierra el polígono · <b>Esc</b> cancela');
      return;
    }
    if (state.tool === 'place-obj') {
      const label = el.selSpawnItem?.selectedOptions?.[0]?.textContent || 'Objeto';
      updateSubbar(`➕ <b>Colocar ${label}:</b> clic en el mapa · <b>R</b> rotar · <b>Esc</b> volver a Seleccionar`);
      return;
    }
    if (state.sel && state.sel.kind === 'road') {
      if (state.roadSubTool === 'cut-split') {
        updateSubbar('✂️ <b>Cortar calle en 2:</b> hacé clic sobre el punto de la calle donde querés dividirla · <button class="v-btn sm" id="sub-cancel-rt">Listo</button>');
        const b = $('sub-cancel-rt'); if (b) b.onclick = () => setRoadSubTool('nodes');
        return;
      }
      if (state.roadSubTool === 'cut-range') {
        updateSubbar('✂️ <b>Recortar tramo (hueco):</b> marcá 2 puntos sobre la calle para quitar el tramo del medio · <button class="v-btn sm" id="sub-cancel-rt">Listo</button>');
        const b = $('sub-cancel-rt'); if (b) b.onclick = () => setRoadSubTool('nodes');
        return;
      }
      if (state.roadSubTool === 'extend-start' || state.roadSubTool === 'extend-end') {
        updateSubbar(`📏 <b>Estirar calle (${state.roadSubTool === 'extend-start' ? 'inicio' : 'fin'}):</b> clic para agregar nuevos tramos · <button class="v-btn sm" id="sub-cancel-rt">Terminar</button>`);
        const b = $('sub-cancel-rt'); if (b) b.onclick = () => setRoadSubTool('nodes');
        return;
      }
      if (state.roadSubTool === 'move-all') {
        updateSubbar('🖐️ <b>Mover calle entera:</b> arrastrá sobre la calle para trasladar todos sus puntos juntos · <button class="v-btn sm" id="sub-cancel-rt">Volver a nodos</button>');
        const b = $('sub-cancel-rt'); if (b) b.onclick = () => setRoadSubTool('nodes');
        return;
      }
    }
    updateSubbar('');
  }

  /* ---------- Eventos de Pointer sobre el Canvas (solo en Modo Editor) ---------- */
  function finishDrawRoad() {
    if (state.drawRoadPts.length < 2) {
      cancelActiveDrawing();
      return;
    }
    pushUndo();
    const name = makeUniqueRouteName('calle_nueva');
    const newRt = {
      name,
      width: 10.4,
      closed: false,
      segs: 8,
      guardrails: false,
      hasSidewalk: true,
      curveMode: 'fillet',
      defaultCornerRadius: 6,
      cornerRadii: {},
      pts: state.drawRoadPts.map(p => [round2(p[0]), round2(p[1])]),
      isCustom: true
    };
    state.drawRoadPts.length = 0;
    clearGroupMeshes(previewGroup);
    commitRouteEdit(newRt, { forceRebuild: true });
    state.sel = { kind: 'road', id: name };
    setTool('select');
    setTab('inspector');
    ctx.showToast('🛣️ Calle creada', `${name} (${newRt.pts.length} nodos)`, null, false);
  }

  function finishDrawBasePoly() {
    if (state.drawBasePolyPts.length < 3) {
      cancelActiveDrawing();
      return;
    }
    const pts = state.drawBasePolyPts.map(p => [round2(p[0]), round2(p[1])]);
    state.drawBasePolyPts.length = 0;
    clearGroupMeshes(previewGroup);
    createConcreteBase({ shape: 'poly', pts });
  }

  function onPointerDown(e) {
    if (state.mode !== 'editor' || e.button !== 0) return false;
    state.pointerScreen.x = e.clientX;
    state.pointerScreen.y = e.clientY;

    const rawGp = raycastGround(e.clientX, e.clientY);

    /* ---- Herramientas de creación ---- */
    if (state.tool === 'draw-road') {
      if (!rawGp) return true;
      const anchor = state.drawRoadPts.length ? state.drawRoadPts[state.drawRoadPts.length - 1] : null;
      const sn = applySnap(rawGp.x, rawGp.z, { anchorPt: anchor });
      /* Evitar punto duplicado exacto (el dblclick dispara 2 pointerdown) */
      if (anchor && Math.hypot(sn.x - anchor[0], sn.z - anchor[1]) < 0.6) return true;
      state.drawRoadPts.push([sn.x, sn.z]);
      state.lastGroundPt = { x: sn.x, y: rawGp.y, z: sn.z };
      updateLivePreview(e.clientX, e.clientY);
      return true;
    }

    if (state.tool === 'draw-roundabout') {
      if (!rawGp) return true;
      const sn = applySnap(rawGp.x, rawGp.z);
      pushUndo();
      const name = makeUniqueRouteName('rotonda_custom');
      const newRt = {
        name,
        width: state.roundaboutWidth,
        closed: true,
        segs: 3,
        guardrails: false,
        hasSidewalk: true,
        curveMode: 'spline',
        defaultCornerRadius: 0,
        cornerRadii: {},
        pts: makeRoundaboutPoints(sn.x, sn.z, state.roundaboutRadius, 16),
        isCustom: true
      };
      commitRouteEdit(newRt, { forceRebuild: true });
      state.sel = { kind: 'road', id: name };
      setTool('select');
      setTab('inspector');
      ctx.showToast('⭕ Rotonda creada', `${name} (R=${state.roundaboutRadius}m)`, null, false);
      return true;
    }

    if (state.tool === 'draw-base-rect') {
      if (!rawGp) return true;
      const sn = applySnap(rawGp.x, rawGp.z);
      state.drawBaseRectStart = { x: sn.x, z: sn.z };
      state.lastGroundPt = { x: sn.x, y: rawGp.y, z: sn.z };
      return true;
    }

    if (state.tool === 'draw-base-poly') {
      if (!rawGp) return true;
      const anchor = state.drawBasePolyPts.length ? state.drawBasePolyPts[state.drawBasePolyPts.length - 1] : null;
      const sn = applySnap(rawGp.x, rawGp.z, { anchorPt: anchor });
      /* Cerrar si clic cerca del primer vértice y ya hay >= 3 puntos */
      if (state.drawBasePolyPts.length >= 3) {
        const first = state.drawBasePolyPts[0];
        if (Math.hypot(sn.x - first[0], sn.z - first[1]) < Math.max(3.0, Cam.position.y * 0.04)) {
          finishDrawBasePoly();
          return true;
        }
      }
      if (anchor && Math.hypot(sn.x - anchor[0], sn.z - anchor[1]) < 0.6) return true;
      state.drawBasePolyPts.push([sn.x, sn.z]);
      state.lastGroundPt = { x: sn.x, y: rawGp.y, z: sn.z };
      updateLivePreview(e.clientX, e.clientY);
      return true;
    }

    if (state.tool === 'place-obj') {
      if (!rawGp) return true;
      const sn = applySnap(rawGp.x, rawGp.z);
      const [kind, sub] = (el.selSpawnItem?.value || 'house:casa_01').split(':');
      pushUndo();
      const id = makeUniqueId('custom_' + kind);
      const spec = {
        id,
        kind,
        modelId: (kind === 'house' || kind === 'tree') ? sub : undefined,
        vehType: kind === 'vehicle' ? sub : undefined,
        label: kind === 'house'
          ? (HOUSE_BY_ID[sub]?.name || sub)
          : (kind === 'tree' ? (TREE_BY_ID[sub]?.name || resolveTreeDef(sub).name) : sub),
        x: sn.x,
        z: sn.z,
        dy: 0,
        rotY: round2(state.placeRotY),
        scale: 1
      };
      getMapOverrides().objects.added.push(spec);
      const created = kind === 'vehicle' ? ctx.spawnCustomVehicle?.(spec) : spawnCustomWorldObject(spec);
      if (created) {
        setDirty(true);
        state.sel = { kind: 'object', id: created.id };
        rebuildEditorVisuals();
        refreshAllUI();
        ctx.showToast('➕ Objeto colocado', `${created.label} en (${sn.x}, ${sn.z})`, null, false);
      }
      return true;
    }

    /* ---- Subherramientas de calle seleccionada (cortar / recortar / estirar) ---- */
    if (state.sel && state.sel.kind === 'road' && rawGp) {
      const rt = getActiveRouteByName(state.sel.id);
      if (rt) {
        if (state.roadSubTool === 'cut-split') {
          const pr = projectPointToPolyline(rawGp.x, rawGp.z, rt.pts, rt.closed);
          const parts = splitRouteAtProjection(rt, pr, makeUniqueRouteName);
          if (parts && parts.length) {
            pushUndo();
            commitRouteEdit(parts[0], { rebuild: false });
            if (parts[1]) {
              parts[1].isCustom = true;
              commitRouteEdit(parts[1], { forceRebuild: true });
            } else {
              rebuildRoadsAndTerrain();
              ctx.repositionVehicles?.();
            }
            setRoadSubTool('nodes');
            ctx.showToast('✂️ Calle cortada', parts.length === 2 ? `Dividida en ${parts[0].name} y ${parts[1].name}` : `Anillo abierto: ${parts[0].name}`, null, false);
          }
          return true;
        }
        if (state.roadSubTool === 'cut-range') {
          const pr = projectPointToPolyline(rawGp.x, rawGp.z, rt.pts, rt.closed);
          if (!state.cutRangeFirst) {
            state.cutRangeFirst = pr;
            updateLivePreview(e.clientX, e.clientY);
          } else {
            const parts = cutMiddleOfRoute(rt, state.cutRangeFirst, pr, makeUniqueRouteName);
            state.cutRangeFirst = null;
            if (parts && parts.length) {
              pushUndo();
              commitRouteEdit(parts[0], { rebuild: false });
              if (parts[1]) {
                parts[1].isCustom = true;
                commitRouteEdit(parts[1], { forceRebuild: true });
              } else {
                rebuildRoadsAndTerrain();
                ctx.repositionVehicles?.();
              }
              setRoadSubTool('nodes');
              ctx.showToast('✂️ Tramo recortado', `Se quitó el segmento intermedio de ${rt.name}`, null, false);
            }
          }
          return true;
        }
        if (state.roadSubTool === 'extend-start' || state.roadSubTool === 'extend-end') {
          const anchor = state.roadSubTool === 'extend-start' ? rt.pts[0] : rt.pts[rt.pts.length - 1];
          const sn = applySnap(rawGp.x, rawGp.z, { anchorPt: anchor });
          pushUndo();
          const copy = deepClone(rt);
          if (state.roadSubTool === 'extend-start') {
            copy.pts.unshift([sn.x, sn.z]);
            /* Desplazar índices de cornerRadii +1 */
            const shifted = {};
            for (const [k, v] of Object.entries(copy.cornerRadii || {})) shifted[parseInt(k, 10) + 1] = v;
            copy.cornerRadii = shifted;
          } else {
            copy.pts.push([sn.x, sn.z]);
          }
          commitRouteEdit(copy);
          ctx.showToast('📏 Calle estirada', `${rt.name} ahora tiene ${copy.pts.length} nodos`, null, false);
          return true;
        }
      }
    }

    /* ---- 1. Verificar clic sobre una manija/gizmo activa ---- */
    const hitHandle = pickHandleUnderCursor(e.clientX, e.clientY);
    if (hitHandle && rawGp) {
      const h = hitHandle.handle;
      if (h.type === 'road-node') {
        const rt = getActiveRouteByName(h.routeName);
        if (!rt) return true;
        state.sel = { kind: 'road', id: rt.name, nodeIdx: h.nodeIdx };
        state.drag = {
          type: 'road-node',
          routeName: rt.name,
          nodeIdx: h.nodeIdx,
          previewRoute: deepClone(rt),
          moved: false,
          startX: rawGp.x,
          startZ: rawGp.z
        };
        rebuildEditorVisuals();
        renderInspector();
        return true;
      }
      if (h.type === 'road-insert') {
        const rt = getActiveRouteByName(h.routeName);
        if (!rt) return true;
        pushUndo();
        const copy = deepClone(rt);
        const insIdx = h.segIdx + 1;
        copy.pts.splice(insIdx, 0, [round2(h.x), round2(h.z)]);
        const shifted = {};
        for (const [k, v] of Object.entries(copy.cornerRadii || {})) {
          const ki = parseInt(k, 10);
          shifted[ki >= insIdx ? ki + 1 : ki] = v;
        }
        copy.cornerRadii = shifted;
        state.sel = { kind: 'road', id: rt.name, nodeIdx: insIdx };
        state.drag = {
          type: 'road-node',
          routeName: rt.name,
          nodeIdx: insIdx,
          previewRoute: copy,
          alreadyPushedUndo: true,
          moved: true,
          startX: h.x,
          startZ: h.z
        };
        updateLivePreview(e.clientX, e.clientY);
        renderInspector();
        return true;
      }
      if (h.type === 'road-extend') {
        const rt = getActiveRouteByName(h.routeName);
        if (!rt) return true;
        pushUndo();
        const copy = deepClone(rt);
        let newIdx;
        if (h.end === 'start') {
          copy.pts.unshift([copy.pts[0][0], copy.pts[0][1]]);
          const shifted = {};
          for (const [k, v] of Object.entries(copy.cornerRadii || {})) shifted[parseInt(k, 10) + 1] = v;
          copy.cornerRadii = shifted;
          newIdx = 0;
        } else {
          const last = copy.pts[copy.pts.length - 1];
          copy.pts.push([last[0], last[1]]);
          newIdx = copy.pts.length - 1;
        }
        state.sel = { kind: 'road', id: rt.name, nodeIdx: newIdx };
        state.drag = {
          type: 'road-node',
          routeName: rt.name,
          nodeIdx: newIdx,
          previewRoute: copy,
          alreadyPushedUndo: true,
          moved: true,
          startX: rawGp.x,
          startZ: rawGp.z
        };
        return true;
      }
      if (h.type === 'obj-move' || h.type === 'obj-y' || h.type === 'obj-rot') {
        const rec = GameState.world.editableObjectMap?.get(h.id);
        if (!rec) return true;
        state.drag = {
          type: h.type,
          id: rec.id,
          origX: rec.x, origZ: rec.z, origDy: rec.dy || 0, origRotY: rec.rotY || 0,
          startGpX: rawGp.x, startGpZ: rawGp.z,
          startClientY: e.clientY,
          moved: false
        };
        return true;
      }
      if (h.type === 'base-edge' || h.type === 'base-corner' || h.type === 'base-rot' || h.type === 'base-front' || h.type === 'base-poly-pt' || h.type === 'base-poly-insert') {
        const base = (getMapOverrides().bases || []).find(b => b.id === h.id);
        if (!base) return true;
        if (h.type === 'base-poly-insert') {
          pushUndo();
          const insIdx = h.segIdx + 1;
          base.pts.splice(insIdx, 0, [round2(h.x), round2(h.z)]);
          state.sel = { kind: 'base', id: base.id, nodeIdx: insIdx };
          state.drag = {
            type: 'base-poly-pt',
            id: base.id,
            nodeIdx: insIdx,
            alreadyPushedUndo: true,
            moved: true,
            startGpX: h.x, startGpZ: h.z
          };
          updateBaseVisuals(base, false);
          renderInspector();
          return true;
        }
        if (h.type === 'base-poly-pt') {
          state.sel = { kind: 'base', id: base.id, nodeIdx: h.nodeIdx };
          renderInspector();
        }
        state.drag = {
          type: h.type,
          id: base.id,
          side: h.side,
          sx: h.sx,
          sz: h.sz,
          nodeIdx: h.nodeIdx,
          origBase: deepClone(base),
          startGpX: rawGp.x,
          startGpZ: rawGp.z,
          moved: false
        };
        return true;
      }
    }

    /* ---- 2. Seleccionar entidad bajo el cursor (Base / Objeto / Calle) ---- */
    const hit = pickEntityUnderCursor(e.clientX, e.clientY);
    if (!hit) {
      state.sel = null;
      state.roadSubTool = 'nodes';
      refreshSubbarForCurrentState();
      rebuildEditorVisuals();
      renderInspector();
      return true;
    }

    state.sel = { kind: hit.kind, id: hit.id, nodeIdx: null };
    if (hit.kind !== 'road') state.roadSubTool = 'nodes';
    setTab('inspector');
    refreshSubbarForCurrentState();
    rebuildEditorVisuals();
    renderInspector();

    /* Iniciar arrastre inmediato al mantener apretado sobre objeto, base o calle (en modo mover entera / Alt) */
    if (rawGp) {
      if (hit.kind === 'object') {
        const rec = GameState.world.editableObjectMap?.get(hit.id);
        if (rec) {
          state.drag = {
            type: 'obj-move',
            id: rec.id,
            origX: rec.x, origZ: rec.z, origDy: rec.dy || 0, origRotY: rec.rotY || 0,
            startGpX: rawGp.x, startGpZ: rawGp.z,
            startClientX: e.clientX, startClientY: e.clientY,
            moved: false
          };
        }
      } else if (hit.kind === 'base') {
        const base = getSelectedBase();
        if (base) {
          state.drag = {
            type: 'base-move',
            id: base.id,
            origBase: deepClone(base),
            startGpX: rawGp.x, startGpZ: rawGp.z,
            startClientX: e.clientX, startClientY: e.clientY,
            moved: false
          };
        }
      } else if (hit.kind === 'road' && (state.roadSubTool === 'move-all' || e.altKey)) {
        const rt = getActiveRouteByName(hit.id);
        if (rt) {
          state.drag = {
            type: 'road-move-all',
            routeName: rt.name,
            origPts: deepClone(rt.pts),
            previewRoute: deepClone(rt),
            startGpX: rawGp.x, startGpZ: rawGp.z,
            startClientX: e.clientX, startClientY: e.clientY,
            moved: false
          };
        }
      }
    }
    return true;
  }

  function onPointerMove(e) {
    if (state.mode !== 'editor') return false;
    state.pointerScreen.x = e.clientX;
    state.pointerScreen.y = e.clientY;

    const rawGp = raycastGround(e.clientX, e.clientY);

    /* ---- Arrastrando un elemento o manija ---- */
    if (state.drag) {
      const d = state.drag;
      if (d.startClientX != null && !d.moved) {
        if (Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) < 4) return true;
      }

      if (d.type === 'obj-move' && rawGp) {
        if (!d.moved) { pushUndo(); d.moved = true; }
        const rec = GameState.world.editableObjectMap?.get(d.id);
        if (!rec) return true;
        const dx = rawGp.x - d.startGpX, dz = rawGp.z - d.startGpZ;
        const sn = applySnap(d.origX + dx, d.origZ + dz);
        rec.applyTransform(sn.x, sn.z, rec.dy || 0, rec.rotY || 0, rec.scale || 1, false);
        rebuildEditorVisuals();
        showMeasure(`Mover: X ${sn.x} · Z ${sn.z}`, e.clientX, e.clientY);
        return true;
      }

      if (d.type === 'obj-y') {
        if (!d.moved) { pushUndo(); d.moved = true; }
        const rec = GameState.world.editableObjectMap?.get(d.id);
        if (!rec) return true;
        const dyPx = d.startClientY - e.clientY;
        const scaleSens = Math.max(0.04, Cam.position.y * 0.0022);
        let nextDy = round2(d.origDy + dyPx * scaleSens);
        if (state.snapEnabled && state.snapGrid) nextDy = round2(Math.round(nextDy * 2) / 2);
        rec.applyTransform(rec.x, rec.z, nextDy, rec.rotY || 0, rec.scale || 1, false);
        rebuildEditorVisuals();
        showMeasure(`Altura ΔY: ${nextDy >= 0 ? '+' : ''}${nextDy} m`, e.clientX, e.clientY);
        return true;
      }

      if (d.type === 'obj-rot' && rawGp) {
        if (!d.moved) { pushUndo(); d.moved = true; }
        const rec = GameState.world.editableObjectMap?.get(d.id);
        if (!rec) return true;
        let ang = Math.atan2(rawGp.x - rec.x, rawGp.z - rec.z);
        if (state.snapEnabled && state.snapAngle) {
          const step = Math.PI / 12;
          ang = Math.round(ang / step) * step;
        }
        rec.applyTransform(rec.x, rec.z, rec.dy || 0, round2(ang), rec.scale || 1, false);
        rebuildEditorVisuals();
        showMeasure(`Rotación: ${Math.round(((ang * 180) / Math.PI + 360) % 360)}°`, e.clientX, e.clientY);
        return true;
      }

      if (d.type === 'road-node' && rawGp) {
        if (!d.moved) {
          if (!d.alreadyPushedUndo) pushUndo();
          d.moved = true;
        }
        const rt = d.previewRoute;
        const anchor = d.nodeIdx > 0 ? rt.pts[d.nodeIdx - 1] : (rt.pts.length > 1 ? rt.pts[1] : null);
        const sn = applySnap(rawGp.x, rawGp.z, { anchorPt: anchor, ignoreRoute: rt.name, ignoreNode: d.nodeIdx });
        rt.pts[d.nodeIdx] = [sn.x, sn.z];
        updateLivePreview(e.clientX, e.clientY);
        if (anchor) {
          const dx = sn.x - anchor[0], dz = sn.z - anchor[1];
          const deg = Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360);
          showMeasure(`Nodo #${d.nodeIdx} · ${round2(Math.hypot(dx, dz))} m · ${deg}°`, e.clientX, e.clientY);
        } else {
          showMeasure(`Nodo #${d.nodeIdx}: X ${sn.x} · Z ${sn.z}`, e.clientX, e.clientY);
        }
        return true;
      }

      if (d.type === 'road-move-all' && rawGp) {
        if (!d.moved) { pushUndo(); d.moved = true; }
        let dx = rawGp.x - d.startGpX, dz = rawGp.z - d.startGpZ;
        if (state.snapEnabled && state.snapGrid) {
          const st = state.gridStep || 2;
          dx = Math.round(dx / st) * st;
          dz = Math.round(dz / st) * st;
        }
        d.previewRoute.pts = d.origPts.map(p => [round2(p[0] + dx), round2(p[1] + dz)]);
        updateLivePreview(e.clientX, e.clientY);
        showMeasure(`Mover calle: ΔX ${round2(dx)}m · ΔZ ${round2(dz)}m`, e.clientX, e.clientY);
        return true;
      }

      if (d.type.startsWith('base-') && rawGp) {
        const base = (getMapOverrides().bases || []).find(b => b.id === d.id);
        if (!base) return true;
        if (!d.moved) {
          if (!d.alreadyPushedUndo) pushUndo();
          d.moved = true;
        }
        if (d.type === 'base-move') {
          let dx = rawGp.x - d.startGpX, dz = rawGp.z - d.startGpZ;
          if (state.snapEnabled && state.snapGrid) {
            const st = state.gridStep || 2;
            dx = Math.round(dx / st) * st;
            dz = Math.round(dz / st) * st;
          }
          if (base.shape === 'poly') {
            base.pts = d.origBase.pts.map(p => [round2(p[0] + dx), round2(p[1] + dz)]);
            const cb = getBaseCentroidAndBounds(base);
            base.x = round2(cb.cx); base.z = round2(cb.cz);
          } else {
            base.x = round2(d.origBase.x + dx);
            base.z = round2(d.origBase.z + dz);
          }
          rebuildConcreteBases();
          rebuildEditorVisuals();
          showMeasure(`Base "${base.label}": X ${base.x} · Z ${base.z}`, e.clientX, e.clientY);
          return true;
        }
        if (d.type === 'base-edge') {
          const ob = d.origBase;
          const cos = Math.cos(ob.rotY || 0), sin = Math.sin(ob.rotY || 0);
          const dx = rawGp.x - ob.x, dz = rawGp.z - ob.z;
          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;
          const snapLen = v => (state.snapEnabled && state.snapGrid) ? Math.max(2, Math.round(v / (state.gridStep || 2)) * (state.gridStep || 2)) : Math.max(2, round2(v));
          if (d.side === 'e' || d.side === 'w') {
            const sign = d.side === 'e' ? 1 : -1;
            const oppLocalX = -sign * ob.width * 0.5;
            const newW = snapLen((lx - oppLocalX) * sign);
            const newCenterLocalX = oppLocalX + sign * newW * 0.5;
            base.width = round2(newW);
            base.x = round2(ob.x + newCenterLocalX * cos);
            base.z = round2(ob.z - newCenterLocalX * sin);
          } else {
            const sign = d.side === 's' ? 1 : -1;
            const oppLocalZ = -sign * ob.depth * 0.5;
            const newD = snapLen((lz - oppLocalZ) * sign);
            const newCenterLocalZ = oppLocalZ + sign * newD * 0.5;
            base.depth = round2(newD);
            base.x = round2(ob.x + newCenterLocalZ * sin);
            base.z = round2(ob.z + newCenterLocalZ * cos);
          }
          rebuildConcreteBases();
          rebuildEditorVisuals();
          showMeasure(`Tamaño: ${round2(base.width)} m × ${round2(base.depth)} m`, e.clientX, e.clientY);
          return true;
        }
        if (d.type === 'base-corner') {
          const ob = d.origBase;
          const cos = Math.cos(ob.rotY || 0), sin = Math.sin(ob.rotY || 0);
          const dx = rawGp.x - ob.x, dz = rawGp.z - ob.z;
          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;
          const oppX = -d.sx * ob.width * 0.5;
          const oppZ = -d.sz * ob.depth * 0.5;
          const snapLen = v => (state.snapEnabled && state.snapGrid) ? Math.max(2, Math.round(v / (state.gridStep || 2)) * (state.gridStep || 2)) : Math.max(2, round2(v));
          const newW = snapLen((lx - oppX) * d.sx);
          const newD = snapLen((lz - oppZ) * d.sz);
          const cLX = oppX + d.sx * newW * 0.5;
          const cLZ = oppZ + d.sz * newD * 0.5;
          base.width = round2(newW);
          base.depth = round2(newD);
          base.x = round2(ob.x + cLX * cos + cLZ * sin);
          base.z = round2(ob.z - cLX * sin + cLZ * cos);
          rebuildConcreteBases();
          rebuildEditorVisuals();
          showMeasure(`Tamaño: ${round2(base.width)} m × ${round2(base.depth)} m`, e.clientX, e.clientY);
          return true;
        }
        if (d.type === 'base-rot') {
          let ang = Math.atan2(rawGp.x - base.x, rawGp.z - base.z);
          if (state.snapEnabled && state.snapAngle) {
            const step = Math.PI / 12;
            ang = Math.round(ang / step) * step;
          }
          base.rotY = round2(ang);
          rebuildConcreteBases();
          rebuildEditorVisuals();
          showMeasure(`Rotación base: ${Math.round(((ang * 180) / Math.PI + 360) % 360)}°`, e.clientX, e.clientY);
          return true;
        }
        if (d.type === 'base-front') {
          const cb = getBaseCentroidAndBounds(base);
          const cx = base.shape === 'poly' ? cb.cx : base.x;
          const cz = base.shape === 'poly' ? cb.cz : base.z;
          /* Azimut mundo: 0 = Norte (-Z), PI/2 = Este (+X) */
          let worldAz = Math.atan2(rawGp.x - cx, -(rawGp.z - cz));
          if (state.snapEnabled && state.snapAngle) {
            const step = Math.PI / 4; // 45° / 90° cómodo para frente
            worldAz = Math.round(worldAz / step) * step;
          }
          base.frontDir = base.shape === 'poly' ? round2(worldAz) : round2(worldAz + (base.rotY || 0));
          rebuildConcreteBases();
          rebuildEditorVisuals();
          const fi = frontAngleInfo(base);
          showMeasure(`FRENTE / ENTRADA → ${fi.cardinal} (${fi.deg}°)`, e.clientX, e.clientY);
          return true;
        }
        if (d.type === 'base-poly-pt') {
          const anchor = base.pts[(d.nodeIdx - 1 + base.pts.length) % base.pts.length];
          const sn = applySnap(rawGp.x, rawGp.z, { anchorPt: anchor });
          base.pts[d.nodeIdx] = [sn.x, sn.z];
          const cb = getBaseCentroidAndBounds(base);
          base.x = round2(cb.cx); base.z = round2(cb.cz);
          base.width = round2(cb.spanW); base.depth = round2(cb.spanD);
          rebuildConcreteBases();
          rebuildEditorVisuals();
          showMeasure(`Vértice #${d.nodeIdx}: X ${sn.x} · Z ${sn.z}`, e.clientX, e.clientY);
          return true;
        }
      }
      return true;
    }

    /* ---- Hover / dibujo activo sin drag ---- */
    if (rawGp) {
      let anchor = null;
      if (state.tool === 'draw-road' && state.drawRoadPts.length) anchor = state.drawRoadPts[state.drawRoadPts.length - 1];
      else if (state.tool === 'draw-base-poly' && state.drawBasePolyPts.length) anchor = state.drawBasePolyPts[state.drawBasePolyPts.length - 1];
      else if (state.sel?.kind === 'road' && (state.roadSubTool === 'extend-start' || state.roadSubTool === 'extend-end')) {
        const rt = getActiveRouteByName(state.sel.id);
        if (rt && rt.pts.length) anchor = state.roadSubTool === 'extend-start' ? rt.pts[0] : rt.pts[rt.pts.length - 1];
      }
      const sn = applySnap(rawGp.x, rawGp.z, { anchorPt: anchor });
      state.lastGroundPt = { x: sn.x, y: rawGp.y, z: sn.z };
      updateLivePreview(e.clientX, e.clientY);
    }
    return false;
  }

  function onPointerUp(e) {
    if (state.mode !== 'editor' || e.button !== 0) return false;

    /* Finalizar dibujo de Base Rectangular */
    if (state.tool === 'draw-base-rect' && state.drawBaseRectStart) {
      const a = state.drawBaseRectStart;
      const rawGp = raycastGround(e.clientX, e.clientY);
      const sn = rawGp ? applySnap(rawGp.x, rawGp.z) : (state.lastGroundPt || a);
      state.drawBaseRectStart = null;
      clearGroupMeshes(previewGroup);
      hideMeasure();
      const w = Math.max(4, Math.abs(sn.x - a.x));
      const d = Math.max(4, Math.abs(sn.z - a.z));
      const cx = (a.x + sn.x) * 0.5;
      const cz = (a.z + sn.z) * 0.5;
      createConcreteBase({
        shape: 'rect',
        x: round2(cx),
        z: round2(cz),
        width: round2(w < 3 ? 20 : w),
        depth: round2(d < 3 ? 16 : d)
      });
      return true;
    }

    if (!state.drag) return false;
    const d = state.drag;
    state.drag = null;
    snapRingMesh.visible = false;
    clearGroupMeshes(previewGroup);
    hideMeasure();

    if (d.moved) {
      if (d.type === 'obj-move' || d.type === 'obj-y' || d.type === 'obj-rot') {
        const rec = GameState.world.editableObjectMap?.get(d.id);
        if (rec) {
          commitObjectTransform(rec, rec.x, rec.z, rec.dy || 0, rec.rotY || 0, rec.scale || 1, false);
          renderInspector();
          renderObjectsList();
        }
      } else if (d.type === 'road-node' || d.type === 'road-move-all') {
        commitRouteEdit(d.previewRoute);
      } else if (d.type.startsWith('base-')) {
        const base = (getMapOverrides().bases || []).find(b => b.id === d.id);
        if (base) {
          updateBaseVisuals(base, true);
          refreshAllUI();
        }
      }
    }
    return true;
  }

  function onDoubleClick(e) {
    if (state.mode !== 'editor') return;
    if (state.tool === 'draw-road' && state.drawRoadPts.length >= 2) {
      finishDrawRoad();
    } else if (state.tool === 'draw-base-poly' && state.drawBasePolyPts.length >= 3) {
      finishDrawBasePoly();
    }
  }

  /* ---------- Atajos de Teclado del Editor ---------- */
  function onKeyDown(e) {
    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
    const isTextInput = isTyping && document.activeElement.type !== 'checkbox' && document.activeElement.type !== 'range';

    /* Atajos globales que funcionan incluso en inputs */
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      saveAll();
      return true;
    }
    if (!isTextInput && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return true;
    }
    if (!isTextInput && (e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
      e.preventDefault();
      redo();
      return true;
    }
    if (!isTextInput && (e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
      e.preventDefault();
      duplicateSelected();
      return true;
    }

    if (isTextInput) {
      if (e.code === 'Escape') document.activeElement.blur();
      return false;
    }

    if (e.code === 'Tab') {
      e.preventDefault();
      setMode(state.mode === 'editor' ? 'flight' : 'editor');
      return true;
    }
    if (e.code === 'KeyT') {
      e.preventDefault();
      ctx.toggleTopDown?.();
      return true;
    }
    if (state.mode !== 'editor') return false;

    if (e.code === 'Escape') {
      if (state.tool !== 'select') setTool('select');
      else if (state.roadSubTool !== 'nodes') setRoadSubTool('nodes');
      else { state.sel = null; rebuildEditorVisuals(); renderInspector(); }
      return true;
    }
    if (e.code === 'Enter') {
      if (state.tool === 'draw-road' && state.drawRoadPts.length >= 2) { finishDrawRoad(); return true; }
      if (state.tool === 'draw-base-poly' && state.drawBasePolyPts.length >= 3) { finishDrawBasePoly(); return true; }
    }
    if (e.code === 'Digit1') { setTool('select'); return true; }
    if (e.code === 'Digit2') { setTool('draw-road'); return true; }
    if (e.code === 'Digit3') { setTool('draw-base-rect'); return true; }
    if (e.code === 'Digit4') { setTool('draw-base-poly'); return true; }
    if (e.code === 'Digit5') { setTool('place-obj'); return true; }

    if (e.code === 'KeyF' && state.sel) {
      e.preventDefault();
      focusCameraOnSelection();
      return true;
    }
    if (e.code === 'KeyR') {
      e.preventDefault();
      const step = (e.shiftKey ? -1 : 1) * (Math.PI / 12);
      if (state.tool === 'place-obj') {
        state.placeRotY += step;
        updateLivePreview(state.pointerScreen.x, state.pointerScreen.y);
      } else if (state.sel?.kind === 'object') {
        const rec = GameState.world.editableObjectMap?.get(state.sel.id);
        if (rec) {
          pushUndo();
          commitObjectTransform(rec, rec.x, rec.z, rec.dy || 0, (rec.rotY || 0) + step, rec.scale || 1, false);
          rebuildEditorVisuals();
          renderInspector();
        }
      } else if (state.sel?.kind === 'base') {
        const base = getSelectedBase();
        if (base && base.shape === 'rect') {
          pushUndo();
          base.rotY = round2((base.rotY || 0) + step);
          updateBaseVisuals(base, true);
          renderInspector();
        }
      }
      return true;
    }
    if (e.code === 'KeyG' && state.sel?.kind === 'object') {
      const rec = GameState.world.editableObjectMap?.get(state.sel.id);
      if (rec) {
        pushUndo();
        commitObjectTransform(rec, rec.x, rec.z, 0, rec.rotY || 0, rec.scale || 1, false);
        rebuildEditorVisuals();
        renderInspector();
      }
      return true;
    }
    if ((e.code === 'Delete' || e.code === 'Backspace') && state.sel) {
      e.preventDefault();
      deleteSelected();
      return true;
    }
    return false;
  }

  /* ---------- Renderizado del Panel Inspector y Listas ---------- */
  function escapeHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderInspector() {
    if (!el.inspector) return;
    if (!state.sel) {
      el.inspector.innerHTML = `
        <div class="ed-empty">
          <b>Nada seleccionado</b><br>
          Hacé clic izquierdo sobre cualquier <b>casa, edificio, árbol, poste, auto, calle o base de cemento</b> para editarlo.<br><br>
          Tips rápidos: <b>T</b> Vista Cenital 90° · <b>R</b> rotar · <b>F</b> enfocar · <b>Ctrl+D</b> duplicar · <b>Ctrl+S</b> guardar.
        </div>`;
      return;
    }

    /* ---- INSPECTOR DE OBJETO ---- */
    if (state.sel.kind === 'object') {
      const rec = GameState.world.editableObjectMap?.get(state.sel.id);
      if (!rec) { state.sel = null; renderInspector(); return; }
      const deg = Math.round(((rec.rotY || 0) * 180) / Math.PI);
      const kindLabels = {
        house: 'Casa GLB', landmark: 'Edificio Emblemático', kiosk: 'Kiosco',
        busStop: 'Parada de Bus', tree: 'Árbol', pole: 'Poste / Farol', rock: 'Roca', vehicle: 'Vehículo'
      };
      el.inspector.innerHTML = `
        <div class="v-sec">
          <div class="v-sec-title">
            <span>📦 ${escapeHtml(kindLabels[rec.kind] || rec.kind)}</span>
            <span class="v-badge">${escapeHtml(rec.id)}</span>
          </div>
          <div style="font-size:13px;font-weight:800;color:#fff">${escapeHtml(rec.label)}</div>
          <div class="v-grid-3">
            <div class="v-field"><label>X</label><input id="ed-obj-x" type="number" step="0.5" class="v-input" value="${round2(rec.x)}"></div>
            <div class="v-field"><label>Z</label><input id="ed-obj-z" type="number" step="0.5" class="v-input" value="${round2(rec.z)}"></div>
            <div class="v-field"><label>ΔY (alt.)</label><input id="ed-obj-dy" type="number" step="0.2" class="v-input" value="${round2(rec.dy || 0)}"></div>
          </div>
          <div class="v-grid-2">
            <div class="v-field"><label>Rotación (°)</label><input id="ed-obj-rot" type="number" step="5" class="v-input" value="${deg}"></div>
            <div class="v-field"><label>Escala</label><input id="ed-obj-sc" type="number" step="0.05" min="0.2" max="4" class="v-input" value="${round2(rec.scale || 1)}"></div>
          </div>
          <div class="v-grid-4">
            <button type="button" class="v-btn sm" id="ed-obj-rotm">-90°</button>
            <button type="button" class="v-btn sm" id="ed-obj-rotp">+90°</button>
            <button type="button" class="v-btn sm" id="ed-obj-gnd" title="Pegar al terreno (G)">⬇ Suelo</button>
            <button type="button" class="v-btn sm" id="ed-obj-focus" title="Enfocar cámara (F)">🎯 Ir</button>
          </div>
          <div class="v-grid-2" style="margin-top:3px">
            ${rec.kind !== 'landmark' ? '<button type="button" class="v-btn sm primary" id="ed-obj-dup">📄 Duplicar</button>' : '<button type="button" class="v-btn sm" id="ed-obj-focus2">🎯 Enfocar</button>'}
            <button type="button" class="v-btn sm danger" id="ed-obj-del">🗑️ Eliminar</button>
          </div>
          ${!rec.isCustom ? '<button type="button" class="v-btn sm" id="ed-obj-reset">↺ Restaurar posición original</button>' : ''}
        </div>`;

      const applyNum = () => {
        pushUndo();
        const nx = parseFloat($('ed-obj-x').value);
        const nz = parseFloat($('ed-obj-z').value);
        const ndy = parseFloat($('ed-obj-dy').value);
        const nrot = ((parseFloat($('ed-obj-rot').value) || 0) * Math.PI) / 180;
        const nsc = cl(parseFloat($('ed-obj-sc').value) || 1, 0.2, 4);
        commitObjectTransform(rec, Number.isFinite(nx) ? nx : rec.x, Number.isFinite(nz) ? nz : rec.z, Number.isFinite(ndy) ? ndy : 0, nrot, nsc, false);
        rebuildEditorVisuals();
      };
      for (const id of ['ed-obj-x', 'ed-obj-z', 'ed-obj-dy', 'ed-obj-rot', 'ed-obj-sc']) {
        const inp = $(id);
        if (inp) inp.onchange = applyNum;
      }
      $('ed-obj-rotm').onclick = () => { pushUndo(); commitObjectTransform(rec, rec.x, rec.z, rec.dy || 0, (rec.rotY || 0) - Math.PI / 2, rec.scale || 1, false); rebuildEditorVisuals(); renderInspector(); };
      $('ed-obj-rotp').onclick = () => { pushUndo(); commitObjectTransform(rec, rec.x, rec.z, rec.dy || 0, (rec.rotY || 0) + Math.PI / 2, rec.scale || 1, false); rebuildEditorVisuals(); renderInspector(); };
      $('ed-obj-gnd').onclick = () => { pushUndo(); commitObjectTransform(rec, rec.x, rec.z, 0, rec.rotY || 0, rec.scale || 1, false); rebuildEditorVisuals(); renderInspector(); };
      $('ed-obj-focus').onclick = () => focusCameraOnSelection();
      if ($('ed-obj-focus2')) $('ed-obj-focus2').onclick = () => focusCameraOnSelection();
      if ($('ed-obj-dup')) $('ed-obj-dup').onclick = () => duplicateSelected();
      $('ed-obj-del').onclick = () => deleteSelected();
      if ($('ed-obj-reset')) $('ed-obj-reset').onclick = () => resetObjectToOriginal(rec);
      return;
    }

    /* ---- INSPECTOR DE CALLE ---- */
    if (state.sel.kind === 'road') {
      const rt = getActiveRouteByName(state.sel.id);
      if (!rt) { state.sel = null; renderInspector(); return; }
      const nIdx = state.sel.nodeIdx;
      const hasNode = nIdx != null && rt.pts[nIdx];
      const nodeRadius = hasNode && rt.cornerRadii && rt.cornerRadii[nIdx] != null ? rt.cornerRadii[nIdx] : (rt.defaultCornerRadius || 0);
      const isDefault = !!getDefaultRouteByName(rt.name);

      el.inspector.innerHTML = `
        <div class="v-sec">
          <div class="v-sec-title">
            <span>🛣️ Calle: ${escapeHtml(rt.name)}</span>
            <span class="v-badge">${rt.pts.length} nodos</span>
          </div>
          <div class="v-grid-2">
            <button type="button" class="v-btn sm ${state.roadSubTool === 'nodes' ? 'active' : ''}" id="ed-rt-nodes">🔵 Nodos</button>
            <button type="button" class="v-btn sm ${state.roadSubTool === 'move-all' ? 'active' : ''}" id="ed-rt-moveall">🖐️ Mover entera</button>
            <button type="button" class="v-btn sm ${state.roadSubTool === 'extend-start' ? 'active' : ''}" id="ed-rt-exts">⬅ Estirar inicio</button>
            <button type="button" class="v-btn sm ${state.roadSubTool === 'extend-end' ? 'active' : ''}" id="ed-rt-exte">➡ Estirar fin</button>
            <button type="button" class="v-btn sm ${state.roadSubTool === 'cut-split' ? 'warn' : ''}" id="ed-rt-split">✂️ Cortar en 2</button>
            <button type="button" class="v-btn sm ${state.roadSubTool === 'cut-range' ? 'warn' : ''}" id="ed-rt-range">✂️ Recortar tramo</button>
          </div>
          <div class="v-row" style="margin-top:4px">
            <label>Ancho calzada</label>
            <span id="ed-rt-w-lbl">${round2(rt.width)} m</span>
          </div>
          <input id="ed-rt-w" type="range" class="v-range" min="4" max="24" step="0.4" value="${rt.width}">
          <div class="v-field">
            <label>Modo de trazado / Redondeo</label>
            <select id="ed-rt-mode" class="v-select">
              <option value="straight" ${rt.curveMode === 'straight' ? 'selected' : ''}>📐 Recta (esquinas vivas)</option>
              <option value="fillet" ${rt.curveMode === 'fillet' ? 'selected' : ''}>⭕ Redondeada por radio (Fillet)</option>
              <option value="spline" ${rt.curveMode === 'spline' ? 'selected' : ''}>〰️ Curva suave continua (Spline)</option>
            </select>
          </div>
          <div class="v-row">
            <label>Radio redondeo general</label>
            <span id="ed-rt-rad-lbl">${round2(rt.defaultCornerRadius || 0)} m</span>
          </div>
          <input id="ed-rt-rad" type="range" class="v-range" min="0" max="30" step="1" value="${rt.defaultCornerRadius || 0}">
          <div class="v-grid-2">
            <button type="button" class="v-btn sm" id="ed-rt-quick-round">⭕ Redondear (8m)</button>
            <button type="button" class="v-btn sm" id="ed-rt-quick-straight">📐 Hacer recta</button>
          </div>
          <div class="v-checks">
            <label class="v-chk"><input type="checkbox" id="ed-rt-sw" ${rt.hasSidewalk !== false ? 'checked' : ''}> Con veredas</label>
            <label class="v-chk"><input type="checkbox" id="ed-rt-closed" ${rt.closed ? 'checked' : ''}> Anillo cerrado</label>
          </div>
          ${hasNode ? `
          <div style="background:rgba(255,152,68,.12);border:1px solid rgba(255,152,68,.45);border-radius:5px;padding:7px;margin-top:4px;display:flex;flex-direction:column;gap:5px">
            <div class="v-sec-title" style="color:#ffbe82">Nodo seleccionado #${nIdx}</div>
            <div class="v-grid-2">
              <div class="v-field"><label>X</label><input id="ed-nd-x" type="number" step="0.5" class="v-input" value="${round2(rt.pts[nIdx][0])}"></div>
              <div class="v-field"><label>Z</label><input id="ed-nd-z" type="number" step="0.5" class="v-input" value="${round2(rt.pts[nIdx][1])}"></div>
            </div>
            <div class="v-row"><label>Radio en esta esquina</label><span id="ed-nd-r-lbl">${round2(nodeRadius)} m</span></div>
            <input id="ed-nd-r" type="range" class="v-range" min="0" max="35" step="1" value="${nodeRadius}">
            ${rt.pts.length > 2 ? '<button type="button" class="v-btn sm danger" id="ed-nd-del">🗑️ Borrar este nodo</button>' : ''}
          </div>` : ''}
          <div class="v-grid-2" style="margin-top:4px">
            <button type="button" class="v-btn sm" id="ed-rt-focus">🎯 Enfocar</button>
            <button type="button" class="v-btn sm danger" id="ed-rt-del">🗑️ Eliminar calle</button>
          </div>
          ${isDefault ? '<button type="button" class="v-btn sm" id="ed-rt-reset">↺ Restaurar calle original</button>' : ''}
        </div>`;

      $('ed-rt-nodes').onclick = () => setRoadSubTool('nodes');
      $('ed-rt-moveall').onclick = () => setRoadSubTool('move-all');
      $('ed-rt-exts').onclick = () => setRoadSubTool('extend-start');
      $('ed-rt-exte').onclick = () => setRoadSubTool('extend-end');
      $('ed-rt-split').onclick = () => setRoadSubTool('cut-split');
      $('ed-rt-range').onclick = () => setRoadSubTool('cut-range');
      $('ed-rt-focus').onclick = () => focusCameraOnSelection();
      $('ed-rt-del').onclick = () => deleteRouteByName(rt.name);
      if ($('ed-rt-reset')) $('ed-rt-reset').onclick = () => resetRouteToDefault(rt.name);

      const applyRtProp = (mutator) => {
        pushUndo();
        const copy = deepClone(rt);
        mutator(copy);
        commitRouteEdit(copy);
      };
      const wInp = $('ed-rt-w');
      wInp.oninput = () => { $('ed-rt-w-lbl').textContent = round2(parseFloat(wInp.value)) + ' m'; };
      wInp.onchange = () => applyRtProp(c => { c.width = parseFloat(wInp.value); });
      $('ed-rt-mode').onchange = e => applyRtProp(c => { c.curveMode = e.target.value; });
      const rInp = $('ed-rt-rad');
      rInp.oninput = () => { $('ed-rt-rad-lbl').textContent = round2(parseFloat(rInp.value)) + ' m'; };
      rInp.onchange = () => applyRtProp(c => {
        c.defaultCornerRadius = parseFloat(rInp.value);
        if (c.defaultCornerRadius > 0) c.curveMode = 'fillet';
      });
      $('ed-rt-quick-round').onclick = () => applyRtProp(c => { c.curveMode = 'fillet'; c.defaultCornerRadius = 8; });
      $('ed-rt-quick-straight').onclick = () => applyRtProp(c => { c.curveMode = 'straight'; c.defaultCornerRadius = 0; c.cornerRadii = {}; });
      $('ed-rt-sw').onchange = e => applyRtProp(c => { c.hasSidewalk = e.target.checked; });
      $('ed-rt-closed').onchange = e => applyRtProp(c => { c.closed = e.target.checked; });

      if (hasNode) {
        const ndX = $('ed-nd-x'), ndZ = $('ed-nd-z'), ndR = $('ed-nd-r');
        const applyNdPos = () => applyRtProp(c => {
          c.pts[nIdx] = [round2(parseFloat(ndX.value) || 0), round2(parseFloat(ndZ.value) || 0)];
        });
        ndX.onchange = applyNdPos;
        ndZ.onchange = applyNdPos;
        ndR.oninput = () => { $('ed-nd-r-lbl').textContent = round2(parseFloat(ndR.value)) + ' m'; };
        ndR.onchange = () => applyRtProp(c => {
          c.cornerRadii = c.cornerRadii || {};
          c.cornerRadii[nIdx] = parseFloat(ndR.value);
          if (parseFloat(ndR.value) > 0) c.curveMode = 'fillet';
        });
        if ($('ed-nd-del')) {
          $('ed-nd-del').onclick = () => {
            applyRtProp(c => { c.pts.splice(nIdx, 1); c.cornerRadii = {}; });
            state.sel.nodeIdx = null;
            renderInspector();
          };
        }
      }
      return;
    }

    /* ---- INSPECTOR DE BASE DE CEMENTO (ANTIGRAVITY) ---- */
    if (state.sel.kind === 'base') {
      const base = getSelectedBase();
      if (!base) { state.sel = null; renderInspector(); return; }
      const fi = frontAngleInfo(base);
      const rotDeg = Math.round(((base.rotY || 0) * 180) / Math.PI);
      const roadInfo = base.nearestRoad ? `${base.nearestRoad.name} (${base.nearestRoad.dist} m)` : '—';
      const catOpts = Object.entries(BASE_CATEGORIES).map(([k, v]) =>
        `<option value="${k}" ${base.category === k ? 'selected' : ''}>${v.label}</option>`
      ).join('');
      const hasPolyNode = base.shape === 'poly' && state.sel.nodeIdx != null && base.pts[state.sel.nodeIdx];

      el.inspector.innerHTML = `
        <div class="v-sec">
          <div class="v-sec-title">
            <span>🧱 Base de Cemento</span>
            <span class="v-badge ${base.status === 'listo' ? 'done' : 'pending'}">${base.status === 'listo' ? '✓ LISTO' : '● PENDIENTE'}</span>
          </div>
          <div class="v-field">
            <label>Etiqueta (visible en 3D y para Antigravity)</label>
            <input id="ed-base-label" type="text" class="v-input" value="${escapeHtml(base.label)}" placeholder="Ej: BANCO BROU, ESTACIÓN ANCAP...">
          </div>
          <div class="v-grid-2">
            <div class="v-field">
              <label>Categoría</label>
              <select id="ed-base-cat" class="v-select">${catOpts}</select>
            </div>
            <div class="v-field">
              <label>Estado</label>
              <select id="ed-base-status" class="v-select">
                <option value="pendiente" ${base.status === 'pendiente' ? 'selected' : ''}>⏳ Pendiente</option>
                <option value="listo" ${base.status === 'listo' ? 'selected' : ''}>✅ Listo</option>
              </select>
            </div>
          </div>
          <div class="v-field">
            <label>Notas / Briefing para Antigravity</label>
            <textarea id="ed-base-notes" class="v-textarea" placeholder="Ej: Edificio moderno de 2 pisos mirando a la calle, vidrio azul, estacionamiento adelante...">${escapeHtml(base.notes || '')}</textarea>
          </div>
          <div class="v-grid-2">
            <button type="button" class="v-btn sm primary" id="ed-base-copy">📋 Copiar ref. chat</button>
            <button type="button" class="v-btn sm primary" id="ed-base-shot">📸 Capturar base</button>
          </div>
          ${base.screenshot ? `<div style="font-size:10.5px;color:#b7f3a8;font-family:monospace;overflow:hidden;text-overflow:ellipsis">📷 ${escapeHtml(base.screenshot)}</div>` : ''}
          <div style="font-size:10.5px;color:#b8c5dc">Calle más cercana: <b style="color:#fff">${escapeHtml(roadInfo)}</b></div>

          <div class="v-sec-title" style="margin-top:4px">Orientación del FRENTE / ENTRADA</div>
          <div style="font-size:11px;color:#b7f3a8">Mira hacia: <b>${escapeHtml(fi.cardinal)} (${fi.deg}°)</b></div>
          <div class="v-grid-4">
            <button type="button" class="v-btn sm" data-fdir="0">⬆ Norte</button>
            <button type="button" class="v-btn sm" data-fdir="90">➡ Este</button>
            <button type="button" class="v-btn sm" data-fdir="180">⬇ Sur</button>
            <button type="button" class="v-btn sm" data-fdir="270">⬅ Oeste</button>
          </div>

          <div class="v-sec-title" style="margin-top:4px">Dimensiones y Posición (${base.shape === 'poly' ? 'Polígono' : 'Rectángulo'})</div>
          <div class="v-grid-3">
            <div class="v-field"><label>X</label><input id="ed-base-x" type="number" step="0.5" class="v-input" value="${round2(base.x)}"></div>
            <div class="v-field"><label>Z</label><input id="ed-base-z" type="number" step="0.5" class="v-input" value="${round2(base.z)}"></div>
            <div class="v-field"><label>Altura losa</label><input id="ed-base-h" type="number" step="0.05" min="0.12" max="4" class="v-input" value="${round2(base.height)}"></div>
          </div>
          ${base.shape === 'rect' ? `
          <div class="v-grid-3">
            <div class="v-field"><label>Ancho (m)</label><input id="ed-base-w" type="number" step="0.5" min="2" class="v-input" value="${round2(base.width)}"></div>
            <div class="v-field"><label>Largo (m)</label><input id="ed-base-d" type="number" step="0.5" min="2" class="v-input" value="${round2(base.depth)}"></div>
            <div class="v-field"><label>Rot (°)</label><input id="ed-base-rot" type="number" step="5" class="v-input" value="${rotDeg}"></div>
          </div>` : ''}
          <div class="v-row">
            <label>Redondear esquinas</label>
            <span id="ed-base-cr-lbl">${round2(base.cornerRadius || 0)} m</span>
          </div>
          <input id="ed-base-cr" type="range" class="v-range" min="0" max="16" step="0.5" value="${base.cornerRadius || 0}">
          <div class="v-grid-2">
            <label class="v-chk"><input type="checkbox" id="ed-base-flat" ${base.flattenTerrain !== false ? 'checked' : ''}> Nivelar terreno</label>
            <label class="v-chk"><input type="checkbox" id="ed-base-vis" ${base.visibleInGame !== false ? 'checked' : ''}> Visible en juego</label>
          </div>
          <div class="v-grid-2">
            <label class="v-chk"><input type="checkbox" id="ed-base-autoy" ${base.autoY !== false ? 'checked' : ''}> Altura auto</label>
            <div class="v-field"><label>${base.autoY !== false ? 'ΔY sobre suelo' : 'Cota Y fija'}</label><input id="ed-base-y" type="number" step="0.2" class="v-input" value="${round2(base.autoY !== false ? (base.yOffset || 0) : base.y)}"></div>
          </div>
          ${hasPolyNode ? `
          <div style="background:rgba(255,152,68,.12);border:1px solid rgba(255,152,68,.45);border-radius:5px;padding:6px;display:flex;flex-direction:column;gap:5px">
            <div class="v-sec-title" style="color:#ffbe82">Vértice #${state.sel.nodeIdx}</div>
            <div class="v-grid-2">
              <div class="v-field"><label>X</label><input id="ed-bp-x" type="number" step="0.5" class="v-input" value="${round2(base.pts[state.sel.nodeIdx][0])}"></div>
              <div class="v-field"><label>Z</label><input id="ed-bp-z" type="number" step="0.5" class="v-input" value="${round2(base.pts[state.sel.nodeIdx][1])}"></div>
            </div>
            ${base.pts.length > 3 ? '<button type="button" class="v-btn sm danger" id="ed-bp-del">🗑️ Borrar vértice</button>' : ''}
          </div>` : ''}
          <div class="v-grid-3" style="margin-top:4px">
            <button type="button" class="v-btn sm" id="ed-base-focus">🎯 Ir</button>
            <button type="button" class="v-btn sm" id="ed-base-dup">📄 Copiar</button>
            <button type="button" class="v-btn sm danger" id="ed-base-del">🗑️ Borrar</button>
          </div>
        </div>`;

      const mutBase = (fn, rebuildTerrain = false, reRenderPanel = false) => {
        pushUndo();
        fn();
        updateBaseVisuals(base, rebuildTerrain);
        renderBasesList();
        if (reRenderPanel) renderInspector();
      };

      $('ed-base-label').onchange = e => mutBase(() => { base.label = e.target.value.trim() || base.id; }, false, false);
      $('ed-base-notes').onchange = e => mutBase(() => { base.notes = e.target.value; }, false, false);
      $('ed-base-cat').onchange = e => mutBase(() => {
        base.category = e.target.value;
        const catDef = BASE_CATEGORIES[base.category] || BASE_CATEGORIES.edificio;
        base.color = catDef.slab;
        base.accentColor = catDef.accent;
      }, false, false);
      $('ed-base-status').onchange = e => mutBase(() => { base.status = e.target.value; }, false, true);
      $('ed-base-copy').onclick = () => copyBaseReference(base);
      $('ed-base-shot').onclick = () => captureBaseView(base);

      el.inspector.querySelectorAll('[data-fdir]').forEach(btn => {
        btn.onclick = () => mutBase(() => {
          const degWorld = parseFloat(btn.dataset.fdir) || 0;
          const worldRad = (degWorld * Math.PI) / 180;
          base.frontDir = base.shape === 'poly' ? round2(worldRad) : round2(worldRad + (base.rotY || 0));
        }, false, true);
      });

      const applyGeom = () => mutBase(() => {
        const nx = parseFloat($('ed-base-x').value);
        const nz = parseFloat($('ed-base-z').value);
        if (Number.isFinite(nx) && Number.isFinite(nz)) {
          if (base.shape === 'poly') {
            const dx = nx - base.x, dz = nz - base.z;
            base.pts = base.pts.map(p => [round2(p[0] + dx), round2(p[1] + dz)]);
          }
          base.x = round2(nx);
          base.z = round2(nz);
        }
        const nh = parseFloat($('ed-base-h').value);
        if (Number.isFinite(nh)) base.height = cl(nh, 0.12, 4);
        if (base.shape === 'rect') {
          const nw = parseFloat($('ed-base-w').value);
          const nd = parseFloat($('ed-base-d').value);
          const nr = parseFloat($('ed-base-rot').value);
          if (Number.isFinite(nw)) base.width = Math.max(2, round2(nw));
          if (Number.isFinite(nd)) base.depth = Math.max(2, round2(nd));
          if (Number.isFinite(nr)) base.rotY = round2((nr * Math.PI) / 180);
        }
        const yVal = parseFloat($('ed-base-y').value);
        if (Number.isFinite(yVal)) {
          if (base.autoY !== false) base.yOffset = round2(yVal);
          else base.y = round2(yVal);
        }
      }, true, false);

      for (const id of ['ed-base-x', 'ed-base-z', 'ed-base-h', 'ed-base-w', 'ed-base-d', 'ed-base-rot', 'ed-base-y']) {
        const inp = $(id);
        if (inp) inp.onchange = applyGeom;
      }
      const crInp = $('ed-base-cr');
      crInp.oninput = () => { $('ed-base-cr-lbl').textContent = round2(parseFloat(crInp.value)) + ' m'; };
      crInp.onchange = () => mutBase(() => { base.cornerRadius = parseFloat(crInp.value) || 0; }, false, false);
      $('ed-base-flat').onchange = e => mutBase(() => { base.flattenTerrain = e.target.checked; }, true, false);
      $('ed-base-vis').onchange = e => mutBase(() => { base.visibleInGame = e.target.checked; }, false, false);
      $('ed-base-autoy').onchange = e => mutBase(() => { base.autoY = e.target.checked; }, true, true);

      if (hasPolyNode) {
        const bpx = $('ed-bp-x'), bpz = $('ed-bp-z');
        const applyPt = () => mutBase(() => {
          base.pts[state.sel.nodeIdx] = [round2(parseFloat(bpx.value) || 0), round2(parseFloat(bpz.value) || 0)];
        }, true, false);
        bpx.onchange = applyPt;
        bpz.onchange = applyPt;
        if ($('ed-bp-del')) {
          $('ed-bp-del').onclick = () => {
            mutBase(() => { base.pts.splice(state.sel.nodeIdx, 1); }, true, false);
            state.sel.nodeIdx = null;
            renderInspector();
          };
        }
      }

      $('ed-base-focus').onclick = () => focusCameraOnBase(base);
      $('ed-base-dup').onclick = () => duplicateSelected();
      $('ed-base-del').onclick = () => deleteSelected();
    }
  }

  function renderBasesList() {
    if (!el.basesList) return;
    const bases = getMapOverrides().bases || [];
    if (el.lblBasesCount) el.lblBasesCount.textContent = String(bases.length);
    const q = (el.inpSearchBases?.value || '').trim().toLowerCase();
    const filtered = bases.filter(b => {
      if (state.basesFilter !== 'all' && b.status !== state.basesFilter) return false;
      if (q && !(b.label.toLowerCase().includes(q) || (b.notes || '').toLowerCase().includes(q) || b.id.toLowerCase().includes(q))) return false;
      return true;
    });
    if (!filtered.length) {
      el.basesList.innerHTML = '<div class="ed-empty">Todavía no hay bases de cemento aquí.<br>Usá <b>+ Rectangular</b> o <b>+ Poligonal</b> para marcarle a Antigravity dónde construir.</div>';
      return;
    }
    el.basesList.innerHTML = filtered.map(b => {
      const sel = state.sel && state.sel.kind === 'base' && state.sel.id === b.id;
      const fi = frontAngleInfo(b);
      return `
        <div class="ed-card ${sel ? 'selected' : ''}" data-bid="${escapeHtml(b.id)}">
          <div class="ed-card-head">
            <span class="ed-card-title">🧱 ${escapeHtml(b.label)}</span>
            <span class="v-badge ${b.status === 'listo' ? 'done' : 'pending'}">${b.status === 'listo' ? '✓ Listo' : '⏳ Pend.'}</span>
          </div>
          <div class="ed-card-sub">X:${round2(b.x)} Z:${round2(b.z)} · ${round2(b.width)}×${round2(b.depth)}m · Frente ${fi.cardinal.split(' ')[0]}</div>
          ${b.notes ? `<div class="ed-card-sub" style="color:#ffe082">"${escapeHtml(b.notes)}"</div>` : ''}
          <div class="ed-card-acts">
            <button type="button" class="v-btn sm" data-bact="go">📍 Ir</button>
            <button type="button" class="v-btn sm" data-bact="copy">📋 Copiar</button>
            <button type="button" class="v-btn sm" data-bact="shot">📸 Foto</button>
          </div>
        </div>`;
    }).join('');

    el.basesList.querySelectorAll('.ed-card').forEach(card => {
      const bid = card.dataset.bid;
      const base = bases.find(b => b.id === bid);
      card.onclick = e => {
        const actBtn = e.target.closest('[data-bact]');
        state.sel = { kind: 'base', id: bid, nodeIdx: null };
        rebuildEditorVisuals();
        if (actBtn) {
          e.stopPropagation();
          const act = actBtn.dataset.bact;
          if (act === 'go') { focusCameraOnBase(base); setTab('inspector'); renderInspector(); }
          else if (act === 'copy') copyBaseReference(base);
          else if (act === 'shot') captureBaseView(base);
          return;
        }
        focusCameraOnBase(base);
        setTab('inspector');
        renderInspector();
      };
    });
  }

  function renderRoadsList() {
    if (!el.roadsList) return;
    const routes = GameState.world.activeRoutes || [];
    if (el.lblRoadsCount) el.lblRoadsCount.textContent = String(routes.length);
    const q = (el.inpSearchRoads?.value || '').trim().toLowerCase();
    const filtered = routes.filter(r => !q || r.name.toLowerCase().includes(q));
    filtered.sort((a, b) => (b.isCustom - a.isCustom) || (b.isModified - a.isModified) || a.name.localeCompare(b.name));

    el.roadsList.innerHTML = filtered.map(r => {
      const sel = state.sel && state.sel.kind === 'road' && state.sel.id === r.name;
      const tag = r.isCustom ? '<span class="v-badge done">NUEVA</span>' : (r.isModified ? '<span class="v-badge pending">EDITADA</span>' : '');
      return `
        <div class="ed-card ${sel ? 'selected' : ''}" data-rname="${escapeHtml(r.name)}">
          <div class="ed-card-head">
            <span class="ed-card-title">🛣️ ${escapeHtml(r.name)}</span>
            ${tag}
          </div>
          <div class="ed-card-sub">${r.pts.length} nodos · ancho ${round2(r.width)}m · ${r.curveMode}${r.closed ? ' · cerrada' : ''}</div>
        </div>`;
    }).join('');

    el.roadsList.querySelectorAll('.ed-card').forEach(card => {
      card.onclick = () => {
        state.sel = { kind: 'road', id: card.dataset.rname, nodeIdx: null };
        state.roadSubTool = 'nodes';
        setTool('select');
        focusCameraOnSelection();
        setTab('inspector');
        rebuildEditorVisuals();
        renderInspector();
      };
    });
  }

  function renderObjectsList() {
    if (!el.objsList) return;
    const objs = (GameState.world.editableObjects || []).filter(o => !o.deleted);
    const q = (el.inpSearchObjs?.value || '').trim().toLowerCase();
    const featured = objs.filter(o => {
      if (q) return o.label.toLowerCase().includes(q) || o.id.toLowerCase().includes(q) || o.kind.toLowerCase().includes(q);
      return o.kind === 'landmark' || o.isCustom || o.isModified;
    }).slice(0, 80);

    if (!featured.length) {
      el.objsList.innerHTML = '<div class="ed-empty">No hay coincidencias.</div>';
      return;
    }
    el.objsList.innerHTML = featured.map(o => {
      const sel = state.sel && state.sel.kind === 'object' && state.sel.id === o.id;
      const tag = o.isCustom ? '<span class="v-badge done">NUEVO</span>' : (o.isModified ? '<span class="v-badge pending">MOVIDO</span>' : '');
      return `
        <div class="ed-card ${sel ? 'selected' : ''}" data-oid="${escapeHtml(o.id)}">
          <div class="ed-card-head">
            <span class="ed-card-title">${escapeHtml(o.label)}</span>
            ${tag}
          </div>
          <div class="ed-card-sub">${escapeHtml(o.id)} · X:${round2(o.x)} Z:${round2(o.z)}</div>
        </div>`;
    }).join('');

    el.objsList.querySelectorAll('.ed-card').forEach(card => {
      card.onclick = () => {
        state.sel = { kind: 'object', id: card.dataset.oid };
        setTool('select');
        focusCameraOnSelection();
        setTab('inspector');
        rebuildEditorVisuals();
        renderInspector();
      };
    });
  }

  function refreshAllUI() {
    renderInspector();
    renderBasesList();
    renderRoadsList();
    renderObjectsList();
    updateUndoButtons();
  }

  /* ---------- Enlace de eventos DOM del Editor ---------- */
  function bindEditorUI() {
    if (el.btnMode) el.btnMode.onclick = () => setMode(state.mode === 'editor' ? 'flight' : 'editor');
    if (el.btnTopdown) el.btnTopdown.onclick = () => ctx.toggleTopDown?.();
    if (el.btnUndo) el.btnUndo.onclick = () => undo();
    if (el.btnRedo) el.btnRedo.onclick = () => redo();
    if (el.btnSave) el.btnSave.onclick = () => saveAll();

    document.querySelectorAll('#ed-toolbar [data-tool]').forEach(btn => {
      btn.onclick = () => setTool(btn.dataset.tool);
    });

    if (el.btnSnap) {
      el.btnSnap.onclick = () => {
        state.snapEnabled = !state.snapEnabled;
        el.btnSnap.classList.toggle('active', state.snapEnabled);
      };
    }

    document.querySelectorAll('.ed-tab').forEach(btn => {
      btn.onclick = () => setTab(btn.dataset.tab);
    });

    if (el.chkSnapGrid) el.chkSnapGrid.onchange = () => { state.snapGrid = el.chkSnapGrid.checked; };
    if (el.chkSnapRoad) el.chkSnapRoad.onchange = () => { state.snapRoad = el.chkSnapRoad.checked; };
    if (el.chkSnapAngle) el.chkSnapAngle.onchange = () => { state.snapAngle = el.chkSnapAngle.checked; };
    if (el.chkShowRoads) el.chkShowRoads.onchange = () => { state.showRoads = el.chkShowRoads.checked; rebuildEditorVisuals(); };
    if (el.selGridSize) {
      el.selGridSize.onchange = () => {
        state.gridStep = parseFloat(el.selGridSize.value) || 2;
        if (el.lblGridStep) el.lblGridStep.textContent = state.gridStep + 'm';
        el.selGridSize.blur();
      };
    }

    if (el.btnNewBaseRect) el.btnNewBaseRect.onclick = () => setTool('draw-base-rect');
    if (el.btnNewBasePoly) el.btnNewBasePoly.onclick = () => setTool('draw-base-poly');
    if (el.btnCopyAllBases) {
      el.btnCopyAllBases.onclick = () => {
        const pending = (getMapOverrides().bases || []).filter(b => b.status !== 'listo');
        copyBaseReference(pending.length ? pending : (getMapOverrides().bases || []));
      };
    }
    document.querySelectorAll('#bases-filter-row [data-bfilter]').forEach(btn => {
      btn.onclick = () => {
        state.basesFilter = btn.dataset.bfilter;
        document.querySelectorAll('#bases-filter-row [data-bfilter]').forEach(b => b.classList.toggle('active', b === btn));
        renderBasesList();
      };
    });
    if (el.inpSearchBases) el.inpSearchBases.oninput = () => renderBasesList();
    if (el.inpSearchRoads) el.inpSearchRoads.oninput = () => renderRoadsList();
    if (el.inpSearchObjs) el.inpSearchObjs.oninput = () => renderObjectsList();

    if (el.btnPanelDrawRoad) el.btnPanelDrawRoad.onclick = () => setTool('draw-road');
    if (el.btnPanelDrawRound) el.btnPanelDrawRound.onclick = () => setTool('draw-roundabout');
    if (el.btnRebuildRoads) {
      el.btnRebuildRoads.onclick = () => {
        rebuildRoadsAndTerrain();
        ctx.repositionVehicles?.();
        rebuildEditorVisuals();
        ctx.showToast('🔄 Mapa 3D reconstruido', 'Calles, veredas, terreno y bases actualizados.', null, false);
      };
    }
    if (el.chkAutoRebuild) el.chkAutoRebuild.onchange = () => { state.autoRebuild = el.chkAutoRebuild.checked; };
    if (el.btnActivatePlace) el.btnActivatePlace.onclick = () => setTool('place-obj');
    if (el.selSpawnItem) el.selSpawnItem.onchange = () => { if (state.tool === 'place-obj') refreshSubbarForCurrentState(); el.selSpawnItem.blur(); };

    window.addEventListener('beforeunload', e => {
      if (state.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  /* Mantener escala visual de los handles agradable al volar cerca o lejos */
  let _lastCamH = -1;
  function tickEditor() {
    if (state.mode !== 'editor') return;
    if (Math.abs(Cam.position.y - _lastCamH) > 6 && !state.drag && state.sel) {
      _lastCamH = Cam.position.y;
      rebuildEditorVisuals();
    }
  }

  bindEditorUI();
  setMode('editor');
  refreshAllUI();

  return {
    state,
    editorRoot,
    setMode,
    setTool,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onDoubleClick,
    onKeyDown,
    tickEditor,
    refreshAllUI,
    rebuildEditorVisuals,
    saveAll,
    undo,
    redo,
    setEditorOverlayVisible(vis) {
      editorRoot.visible = !!vis && state.mode === 'editor';
    }
  };
}
