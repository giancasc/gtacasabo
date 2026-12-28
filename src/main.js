/* ===== src/main.js — Bootstrap determinista y Game Loop único (sin monkey-patching) ===== */
import './three-globals.js';
import { updateTuning } from './tuning.js';
import {
  GameState, P_, O, loadOptions, saveSlot, newMatch, tickTimers
} from './state.js';
import { R, S, Cam, sun, GraphicsController, FrustumCull } from './graphics.js';
import { initWorld, exitNow, skyU, updateWorld } from './world.js';
import { loadMapOverrides } from './mapOverrides.js';
import { initPhysics, invalidateHG, updatePhysics } from './physics.js';
import { initEntities, person, dmg, updateEntities } from './entities.js';
import { RagdollSystem } from './ragdoll.js';
import { cullVehicles, cullScene, restoreVehicles } from './perfCull.js';
import { updateChanged } from './freeze.js';
import { initActivities, updateActivities, initStreetRaces } from './activities.js';
import { initOffroadRaces, updateOffroadRaces } from './offroadRaces.js';
import { initIntro, startNewGameIntro, skipIntro, updateIntro } from './intro.js';
import { initAudio, snd, updateAudio, updateAudioAlways, getMusicBus, stopMenuAudioImmediate } from './audio.js';
import { installAssetLoadingTracker, initLoading, isLoadingActive, startLoadingScreen } from './loading.js';
import {
  initUI, isMenuVisible, say, fade, sms, closeShop,
  tickFPS, updateUI
} from './ui.js';
import {
  MP, initMultiplayer, isMultiplayerActive, notifyLocalFaint, updateMultiplayer
} from './multiplayer.js';

function handlePlayerFaint() {
  notifyLocalFaint();
  const { G, P, SH, SEAT, runtime } = GameState;
  GameState.hooks?.stopPlayerRagdoll?.();
  if (G.inside >= 0) exitNow();
  P.hp = 100;
  P.money = Math.floor(P.money / 2);
  P.enteringVeh = null;
  P.hailingBus = false;
  P.hailArmT = 0;
  GameState.hooks?.cancelLeatherBagGrab?.(false);
  GameState.hooks?.cancelBusRideImmediate?.(false);
  GameState.hooks?.cancelPassengerImmediate?.(false);
  if (GameState.hooks?.forceDetachPlayerVehicle) {
    GameState.hooks.forceDetachPlayerVehicle({ stopVehicle: true, showPlayer: true });
  } else if (P.veh) {
    P.veh.v = 0;
    P.veh.vx = 0;
    P.veh.vz = 0;
    P.veh.wl = 0;
    P.veh = null;
  }
  if (runtime.pm) runtime.pm.visible = true;
  P.x = O + 4 * P_ + 6;
  P.z = O + 3 * P_ + 10;
  P.y = 0.2;
  P.vy = 0;
  SEAT.on = 0;
  if (SH.open) closeShop();
  say('Te eliminaron... perdiste plata');
}

/* 1. Cargar opciones guardadas, ediciones del mapa (map_overrides.json) y migrar saves */
loadOptions();
await loadMapOverrides();

/* 2. Inicializar subsistemas en orden determinista */
installAssetLoadingTracker();
initAudio({ isMenuVisible, isLoadingVisible: isLoadingActive });
initLoading({ getMusicBus });
initPhysics({ dmg, say, snd });
initWorld({ person, say, sms, fade, invalidateHG });
initEntities({ say, snd, sms, onPlayerFaint: handlePlayerFaint });
initMultiplayer({ say, snd });
initActivities({ person, say, snd, sms, fade });
initStreetRaces();
initOffroadRaces({ person, say, snd, sms, fade });
initIntro({ person, say, sms, snd });
GameState.hooks = GameState.hooks || {};
GameState.hooks.startNewGameIntro = startNewGameIntro;
GameState.hooks.skipIntro = skipIntro;
GameState.hooks.startLoadingScreen = (onDone) => {
  stopMenuAudioImmediate();
  startLoadingScreen(onDone);
};
GameState.hooks.isLoadingActive = isLoadingActive;
initUI();

/* 3. Aplicar configuración gráfica única */
GraphicsController.apply();

/* 4. Pipeline de sistemas (ítem 2.2) */
let _clockFrame = 0;
const clockSystem = {
  name: 'clock',
  update(dt) {
    const { time, O: Opt } = GameState;
    time.T = (time.T + dt / 60) % 24;
    if (time.T < time.pT - 5) {
      time.dayN++;
      newMatch();
      const P = GameState.P;
      if ((P.bank | 0) > 0) {
        const gain = Math.min(5000, Math.max(1, Math.floor(P.bank * 0.02)));
        P.bank += gain;
        if (!Array.isArray(P.bankTx)) P.bankTx = [];
        P.bankTx.push({ type: 'in', label: 'Interés diario (2%)', amt: gain, t: '00:00' });
        if (P.bankTx.length > 20) P.bankTx.shift();
        sms('MyMoney', '¡Ganaste +$' + gain + ' de interés diario! Saldo en cuenta: $' + P.bank + '.');
      }
    }
    time.pT = time.T;
    tickTimers(dt);
    if (!Opt.perf || (_clockFrame++ & 3) === 0) skyU();
  }
};

export const systems = [
  clockSystem,
  { name: 'physics',  update: updatePhysics },
  { name: 'intro',    update: updateIntro },
  { name: 'frustum',  update: () => FrustumCull.update(Cam) },
  { name: 'entities',   update: updateEntities },
  { name: 'multiplayer', update: updateMultiplayer },
  { name: 'activities', update: updateActivities },
  { name: 'offroadRaces', update: updateOffroadRaces },
  { name: 'world',      update: updateWorld },
  { name: 'audio',    update: updateAudio },
  { name: 'ui',       update: updateUI }
];

/* 5. Game loop único con skip de render en pausa, FPS integrado y autosave cada 90s */
let autosaveAcc = 0;
let _shadowAcc = 0;
let prevFrameNow = performance.now();

function loop(now) {
  requestAnimationFrame(loop);

  const { G, SH, runtime, time } = GameState;
  const FI = time.FI;
  const tol = FI <= 18 ? 4 : 2;
  if (FI && now - time.last < FI - tol) return;

  const rawMs = now - prevFrameNow;
  prevFrameNow = now;
  const rawDt = Math.min(0.05, Math.max(0, (now - time.last) / 1000));
  time.last = now;

  tickFPS(now);
  updateAudioAlways(Math.min(0.1, rawMs * 0.001));

  if (!G.paused) {
    const targetScale = Number.isFinite(time.targetScale) ? time.targetScale : 1;
    const curScale = Number.isFinite(time.scale) ? time.scale : 1;
    const scaleRate = targetScale < curScale ? 5.5 : 3.2;
    time.scale = curScale + (targetScale - curScale) * Math.min(1, rawDt * scaleRate);
    if (Math.abs(time.scale - targetScale) < 0.002) time.scale = targetScale;
    const dt = rawDt * time.scale;

    time.elapsed += dt;
    GraphicsController.tickAdapt(rawMs);

    for (let i = 0; i < systems.length; i++) {
      const sys = systems[i];
      const stepDt = (sys.name === 'multiplayer' || sys.name === 'audio' || sys.name === 'ui') ? rawDt : dt;
      sys.update(stepDt);
    }

    updateTuning(dt);
    autosaveAcc += rawDt;
    if (autosaveAcc >= 90) {
      autosaveAcc = 0;
      if (!document.hidden && G.started && !G.busy && G.inside < 0 && !SH.open && !runtime.mOpen && G.slot != null) {
        saveSlot(G.slot, say);
      }
    }

    _shadowAcc += rawDt;
    const shadowInterval = GameState.O.perf ? 0.075 : 0.052;
    if (R.shadowMap.enabled && sun.castShadow && G.inside < 0 && _shadowAcc >= shadowInterval) {
      _shadowAcc = 0;
      R.shadowMap.needsUpdate = true;
    }
    cullVehicles(GameState.world.vehs, Cam);
    cullScene(S, GameState.world.vehs, Cam);
    S.matrixWorldAutoUpdate = false;
    updateChanged(S);
    R.render(S, Cam);
    S.matrixWorldAutoUpdate = true;
    restoreVehicles();
    GraphicsController.needsRedraw = false;
  } else {
    if (isMultiplayerActive()) {
      updateMultiplayer(rawDt);
    }
    if (GraphicsController.needsRedraw) {
      R.render(S, Cam);
      GraphicsController.needsRedraw = false;
    }
  }
}

/* Fachada limpia de inspección / depuración */
window.__GAME = {
  state: GameState,
  graphics: GraphicsController,
  renderer: R,
  systems,
  ragdoll: RagdollSystem,
  multiplayer: MP
};

requestAnimationFrame(loop);
