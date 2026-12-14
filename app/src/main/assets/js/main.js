import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { getTerrainHeight, getTerrainNormal, getBiomeName } from './noise.js';
import { TerrainManager } from './terrain.js';
import { WaterManager } from './water.js';
import { SkyAndLightingSystem } from './sky.js';
import { WorldPropsManager } from './props.js';
import { ExplorerController } from './player.js';
import { WildlifeManager } from './creatures.js';
import { ProceduralAudioEngine } from './audio.js';
import { MESHY_URLS, loadMeshyScript } from './meshyAdapter.js';
import { Texture4KStreamer } from './textureStreamer.js';

window.THREE = THREE;
window.__ELDERWILD_BOOTED__ = true;

let worldReadySent = false;

function reportProgress(pct, stage) {
  try {
    window.AndroidBridge?.onLoadProgress?.(Math.round(pct), String(stage || ''));
  } catch (_) {}
}

function reportEngineError(err) {
  const msg = (err && (err.message || err.reason?.message || String(err))) || 'WebGL initialization failed';
  console.error('ELDERWILD error:', msg, err);
  if (!worldReadySent) {
    try {
      window.AndroidBridge?.onEngineError?.(msg);
    } catch (_) {}
  }
}

window.addEventListener('error', (ev) => {
  reportEngineError(ev?.error || ev?.message || ev);
});
window.addEventListener('unhandledrejection', (ev) => {
  console.error('ELDERWILD unhandled rejection:', ev?.reason || ev);
});

reportProgress(15, 'Awakening WebGL2 Renderer…');

const canvas = document.getElementById('game-canvas');

function getViewportSize() {
  const w = Math.max(2, canvas.clientWidth || window.innerWidth || 1280);
  const h = Math.max(2, canvas.clientHeight || window.innerHeight || 720);
  return { w, h };
}

const initSize = getViewportSize();

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});

const deviceDpr = window.devicePixelRatio || 1;
let qualityMode = 'auto'; // 'auto' | 'high' | 'smooth'
let currentDprCap = Math.min(deviceDpr, 1.35);
let chunkBuildBudget = 2;

renderer.setPixelRatio(currentDprCap);
renderer.setSize(initSize.w, initSize.h, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const gl = renderer.getContext();
gl.getExtension('EXT_color_buffer_float');
gl.getExtension('EXT_color_buffer_half_float');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, initSize.w / initSize.h, 0.25, 7000);

function supportsHalfFloatFbo() {
  try {
    const hasFloat =
      gl.getExtension('EXT_color_buffer_float') ||
      gl.getExtension('EXT_color_buffer_half_float');
    if (!hasFloat && typeof WebGL2RenderingContext !== 'undefined' && !(gl instanceof WebGL2RenderingContext)) {
      return false;
    }
    const rt = new THREE.WebGLRenderTarget(8, 8, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    renderer.setRenderTarget(prev);
    rt.dispose();
    return complete;
  } catch (_) {
    return false;
  }
}

let useComposer = supportsHalfFloatFbo();
let composer = null;
let bloomPass = null;

if (useComposer) {
  try {
    const composerTarget = new THREE.WebGLRenderTarget(initSize.w, initSize.h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    composer = new EffectComposer(renderer, composerTarget);
    composer.addPass(new RenderPass(scene, camera));

    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initSize.w, initSize.h),
      0.45,
      0.55,
      0.88
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  } catch (_) {
    useComposer = false;
    composer = null;
    bloomPass = null;
  }
}

// World Subsystems
reportProgress(35, 'Sculpting Mountains & Valleys…');
const audioEngine = new ProceduralAudioEngine();
const skySystem = new SkyAndLightingSystem(scene, renderer, bloomPass);
const waterManager = new WaterManager(scene);
const propsManager = new WorldPropsManager(scene);
const wildlife = new WildlifeManager(scene);
const terrainManager = new TerrainManager(
  scene,
  (cx, cz, minY) => {
    waterManager.onChunkLoaded(cx, cz, minY);
    propsManager.onChunkLoaded(cx, cz);
    wildlife.onChunkLoaded(cx, cz, minY);
  },
  (cx, cz) => {
    waterManager.onChunkUnloaded(cx, cz);
    propsManager.onChunkUnloaded(cx, cz);
    wildlife.onChunkUnloaded(cx, cz);
  }
);

const player = new ExplorerController(scene, camera, audioEngine);

const textureStreamer = new Texture4KStreamer(renderer, (key, tex, _all, group) => {
  if (group === 'terrain') terrainManager.apply4kTexture(key, tex);
  else if (group === 'water') waterManager.apply4kTexture(key, tex);
  else if (group === 'props') propsManager.apply4kTexture(key, tex);
  else if (group === 'player') player.apply4kTexture(key, tex);
  else if (group === 'sky') skySystem.apply4kTexture(key, tex);
});

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

// Strictly integrate MeshyGraphics.js texture/AAA polish without overriding 4km Golden Hour Sky
let meshyGraphics = null;
let meshyHandlesRender = false;

async function initMeshyGraphics() {
  try {
    const loaded = await loadMeshyScript('meshy-graphics', MESHY_URLS.graphics, [
      'MeshyGraphics',
      'GraphicsEngine',
    ]);
    const Gfx = loaded ? (loaded.exportValue || loaded.module?.MeshyGraphics) : null;
    if (!Gfx) return;
    meshyGraphics = Gfx;
    window.MeshyGraphicsKit = Gfx;
  } catch (_) {
    meshyGraphics = null;
    meshyHandlesRender = false;
  }
}

function applyPerformanceProfile(tier) {
  const { w, h } = getViewportSize();
  if (tier === 'smooth') {
    currentDprCap = Math.min(deviceDpr, 1.0);
    chunkBuildBudget = 1;
    propsManager.setQualityProfile({ grassRadius: 1, grassDensity: 0.52 });
    wildlife.setQualityProfile({ creatureDist: 200 });
    useComposer = false;
  } else if (tier === 'balanced') {
    currentDprCap = Math.min(deviceDpr, 1.25);
    chunkBuildBudget = 2;
    propsManager.setQualityProfile({ grassRadius: 2, grassDensity: 0.78 });
    wildlife.setQualityProfile({ creatureDist: 250 });
    useComposer = Boolean(composer);
  } else {
    currentDprCap = Math.min(deviceDpr, 1.65);
    chunkBuildBudget = 3;
    propsManager.setQualityProfile({ grassRadius: 2, grassDensity: 1.0 });
    wildlife.setQualityProfile({ creatureDist: 320 });
    useComposer = Boolean(composer);
  }

  renderer.setPixelRatio(currentDprCap);
  renderer.setSize(w, h, false);
  if (composer) composer.setSize(w, h);
  if (bloomPass) bloomPass.resolution.set(w, h);
  if (meshyGraphics && typeof meshyGraphics.setQuality === 'function') {
    try {
      meshyGraphics.setQuality(tier === 'smooth' ? 'low' : tier === 'balanced' ? 'medium' : 'high');
    } catch (_) {}
  }
}

function setGraphicsQualityMode(mode) {
  qualityMode = mode;
  if (mode === 'high') {
    applyPerformanceProfile('high');
    textureStreamer.setQualityTier('high');
  } else if (mode === 'smooth') {
    applyPerformanceProfile('smooth');
    textureStreamer.setQualityTier('smooth');
  } else {
    applyPerformanceProfile('balanced');
    textureStreamer.setQualityTier('balanced');
  }
}

applyPerformanceProfile('balanced');

function handleFruitForaged(label, staminaGain, hpGain, buffDurationSec, totalForaged) {
  player.applyForageReward(staminaGain, buffDurationSec, hpGain || 16);
  audioEngine.playHarvestChime(false);
  if (window.AndroidBridge && window.AndroidBridge.onFruitForaged) {
    window.AndroidBridge.onFruitForaged(label, totalForaged);
  }
}

function performHarvestInteract() {
  audioEngine.unlock();
  player.triggerHarvestSwing();
  const harvested = propsManager.triggerHarvest(player.position, waterManager, handleFruitForaged);
  if (harvested) {
    audioEngine.playHarvestChime(false);
  }
}

function performAttack() {
  audioEngine.unlock();
  if (!player.triggerAttack()) return;

  const damage = player.buffTimer > 0 ? 34 : 25;
  const facing = player.firstPerson ? player.yaw : player.meshGroup.rotation.y;
  const res = wildlife.handlePlayerAttack(
    player.position,
    facing,
    damage,
    propsManager,
    (mobName) => {
      if (window.AndroidBridge && window.AndroidBridge.onMobDefeated) {
        window.AndroidBridge.onMobDefeated(mobName);
      }
    }
  );
  if (res.hitCount > 0) {
    audioEngine.playHitImpact(Boolean(res.defeatedName));
  }
}

function angleDegFromNorth(dx, dz) {
  return Math.round((((Math.atan2(dx, -dz) * 180) / Math.PI) % 360 + 360) % 360);
}

function scanCompassBeacons(px, pz) {
  let nearestPondDist = Infinity;
  let nearestPondBearing = -1;
  let bestPeakScore = -Infinity;
  let nearestPeakBearing = -1;

  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    for (const dist of [24, 56, 110, 175]) {
      const sx = px + cosA * dist;
      const sz = pz + sinA * dist;
      const h = getTerrainHeight(sx, sz);
      if (h < -0.15 && dist < nearestPondDist) {
        nearestPondDist = dist;
        nearestPondBearing = angleDegFromNorth(sx - px, sz - pz);
      }
      if (h > 30 && h > bestPeakScore) {
        bestPeakScore = h;
        nearestPeakBearing = angleDegFromNorth(sx - px, sz - pz);
      }
    }
  }

  if (nearestPondBearing < 0) {
    const hd = Math.hypot(18 - px, -68 - pz);
    if (hd < 260) {
      nearestPondDist = hd;
      nearestPondBearing = angleDegFromNorth(18 - px, -68 - pz);
    }
  }

  let nearestHerdDist = Infinity;
  let nearestHerdBearing = -1;
  for (const ent of wildlife.entities) {
    if (ent.isBird) continue;
    const d = Math.hypot(ent.root.position.x - px, ent.root.position.z - pz);
    if (d < nearestHerdDist && d < 220) {
      nearestHerdDist = d;
      nearestHerdBearing = angleDegFromNorth(ent.root.position.x - px, ent.root.position.z - pz);
    }
  }

  return {
    nearestPondDist: Number.isFinite(nearestPondDist) ? Math.round(nearestPondDist) : -1,
    nearestPondBearing,
    nearestPeakBearing,
    nearestHerdBearing,
  };
}

let activeTouchId = null;
let lastTouchX = 0;
let lastTouchY = 0;
let pointerDown = false;

canvas.addEventListener('pointerdown', (e) => {
  audioEngine.unlock();
  if (activeTouchId === null) {
    activeTouchId = e.pointerId;
    lastTouchX = e.clientX;
    lastTouchY = e.clientY;
    pointerDown = true;
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (pointerDown && e.pointerId === activeTouchId) {
    const dx = e.clientX - lastTouchX;
    const dy = e.clientY - lastTouchY;
    lastTouchX = e.clientX;
    lastTouchY = e.clientY;
    player.addLookDelta(dx, dy);
  }
});

const endPointer = (e) => {
  if (e.pointerId === activeTouchId) {
    activeTouchId = null;
    pointerDown = false;
  }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

window.addEventListener('keydown', (e) => {
  audioEngine.unlock();
  player.keys.add(e.code);
  if (e.code === 'Space') player.jump();
  if (e.code === 'KeyE' || e.code === 'KeyF') performHarvestInteract();
  if (e.code === 'KeyJ' || e.code === 'KeyQ') performAttack();
  if (e.code === 'KeyV') player.toggleCameraMode();
  if (e.code === 'KeyM') audioEngine.toggleMute();
  if (e.code === 'Digit1') skySystem.setTimeOfDay('golden_hour');
  if (e.code === 'Digit2') skySystem.setTimeOfDay('high_noon');
  if (e.code === 'Digit3') skySystem.setTimeOfDay('twilight');
  if (e.code === 'Digit4') skySystem.setTimeOfDay('moonlit_night');
});

window.addEventListener('keyup', (e) => {
  player.keys.delete(e.code);
});

function handleResize() {
  const { w, h } = getViewportSize();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  if (composer) composer.setSize(w, h);
  if (bloomPass) bloomPass.resolution.set(w, h);
  if (meshyGraphics && typeof meshyGraphics.resize === 'function') {
    try {
      meshyGraphics.resize(w, h);
    } catch (_) {}
  }
}

window.addEventListener('resize', handleResize);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(handleResize).observe(canvas);
}

let isEnginePaused = false;
const clock = new THREE.Clock();

// Bridge API for Jetpack Compose HUD & Android Lifecycle
window.ElderwildBridge = {
  setTimeOfDay: (presetId) => {
    audioEngine.unlock();
    skySystem.setTimeOfDay(presetId);
    if (meshyGraphics && typeof meshyGraphics.setTimeOfDay === 'function') {
      try {
        meshyGraphics.setTimeOfDay(presetId);
      } catch (_) {}
    }
  },
  setJoystickInput: (nx, ny) => {
    audioEngine.unlock();
    player.setJoystick(nx, ny);
  },
  addLookDelta: (dx, dy) => player.addLookDelta(dx, dy),
  setSprinting: (active) => {
    audioEngine.unlock();
    player.isSprinting = Boolean(active);
  },
  triggerJump: () => {
    audioEngine.unlock();
    player.jump();
  },
  triggerHarvest: () => performHarvestInteract(),
  triggerAttack: () => performAttack(),
  toggleCameraMode: () => {
    player.toggleCameraMode();
    return player.firstPerson;
  },
  setGraphicsQuality: (mode) => setGraphicsQualityMode(mode),
  setMuted: (muted) => audioEngine.setMuted(muted),
  toggleMute: () => {
    audioEngine.unlock();
    return audioEngine.toggleMute();
  },
  setPaused: (paused) => {
    isEnginePaused = Boolean(paused);
    audioEngine.setPaused(isEnginePaused);
    if (!isEnginePaused) {
      clock.getDelta();
    }
  },
};

let frameCount = 0;
let totalFrames = 0;
let fpsAcc = 0;
let currentFps = 60;
let autoEvalTimer = 0;
let autoTier = 'balanced';
let telemetryTimer = 0;
let beaconTimer = 0;
let fboProbeStage = 0;
const probePixel = new Uint8Array(4);
let cachedBeacons = {
  nearestPondDist: 55,
  nearestPondBearing: 15,
  nearestPeakBearing: 320,
  nearestHerdBearing: 335,
};

function renderFrame(dt, elapsed) {
  if (meshyHandlesRender && meshyGraphics) {
    try {
      meshyGraphics.render(dt, elapsed);
      return;
    } catch (_) {
      meshyHandlesRender = false;
    }
  }

  if (useComposer && composer) {
    try {
      const shouldProbe =
        ((fboProbeStage === 0 && totalFrames >= 3) || (fboProbeStage === 1 && totalFrames >= 12)) &&
        gl.drawingBufferWidth > 16 &&
        gl.drawingBufferHeight > 16;
      if (shouldProbe) {
        while (gl.getError() !== gl.NO_ERROR) {}
      }

      composer.render();

      if (shouldProbe) {
        fboProbeStage++;
        const probes = [
          [0.5, 0.85],
          [0.2, 0.45],
          [0.8, 0.65],
        ];
        let anyNonBlack = false;
        let hasGlError = false;
        for (let p = 0; p < probes.length; p++) {
          const px = Math.floor(gl.drawingBufferWidth * probes[p][0]);
          const py = Math.floor(gl.drawingBufferHeight * probes[p][1]);
          gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probePixel);
          if (gl.getError() !== gl.NO_ERROR) {
            hasGlError = true;
            break;
          }
          if (probePixel[0] > 0 || probePixel[1] > 0 || probePixel[2] > 0) {
            anyNonBlack = true;
          }
        }
        if (hasGlError || !anyNonBlack) {
          useComposer = false;
          composer = null;
          bloomPass = null;
          renderer.render(scene, camera);
        }
      }
      return;
    } catch (_) {
      useComposer = false;
      composer = null;
      bloomPass = null;
    }
  }
  renderer.render(scene, camera);
}

function animate() {
  requestAnimationFrame(animate);
  if (isEnginePaused) return;

  try {
    const dt = Math.min(0.05, clock.getDelta());
    const elapsed = clock.elapsedTime;

    totalFrames++;
    frameCount++;
    fpsAcc += dt;
    if (fpsAcc >= 0.5) {
      currentFps = Math.round(frameCount / fpsAcc);
      frameCount = 0;
      fpsAcc = 0;
    }

    // Adaptive Device Performance Governor in 'auto' mode
    if (qualityMode === 'auto' && totalFrames > 90) {
      autoEvalTimer += dt;
      if (autoEvalTimer >= 2.2) {
        autoEvalTimer = 0;
        if (currentFps < 38 && autoTier !== 'smooth') {
          autoTier = 'smooth';
          applyPerformanceProfile('smooth');
        } else if (currentFps >= 54 && autoTier === 'smooth') {
          autoTier = 'balanced';
          applyPerformanceProfile('balanced');
        } else if (currentFps >= 57 && autoTier === 'balanced' && totalFrames > 360) {
          autoTier = 'high';
          applyPerformanceProfile('high');
        }
      }
    }

    player.update(dt, elapsed, skySystem.getFireflyGlow(), waterManager, propsManager);
    terrainManager.update(player.position.x, player.position.z, chunkBuildBudget);
    skySystem.update(dt, player.position);
    waterManager.update(dt, elapsed, skySystem.getSunDirection(), skySystem.getWaterColors());

    if (meshyGraphics && typeof meshyGraphics.update === 'function') {
      try {
        meshyGraphics.update(dt, elapsed, camera, player.position);
      } catch (_) {}
    }

    const playerSprintingNow =
      player.isSprinting || player.keys.has('ShiftLeft') || player.keys.has('ShiftRight');
    wildlife.update(
      dt,
      elapsed,
      player.position,
      skySystem.getFireflyGlow(),
      waterManager,
      propsManager,
      playerSprintingNow,
      (dmg, mobName, dirX, dirZ) => {
        player.takeDamage(dmg, dirX, dirZ);
      }
    );

    const propStatus = propsManager.update(
      dt,
      elapsed,
      player.position,
      wildlife.getStagPositions(),
      (count) => {
        audioEngine.playHarvestChime(true);
        if (window.AndroidBridge && window.AndroidBridge.onShardCollected) {
          window.AndroidBridge.onShardCollected(count);
        }
      },
      waterManager,
      handleFruitForaged
    );

    beaconTimer += dt;
    if (beaconTimer >= 0.35) {
      beaconTimer = 0;
      cachedBeacons = scanCompassBeacons(player.position.x, player.position.z);
    }

    const speedHoriz = Math.hypot(player.velocity.x, player.velocity.z);
    const waterProximity = player.isInWater ? 0 : cachedBeacons.nearestPondDist;
    const isNightish = (skySystem.currentState?.starOpacity || 0) > 0.25;
    audioEngine.updateAmbience(elapsed, player.position.y, speedHoriz, player.isGliding, waterProximity, isNightish);

    renderFrame(dt, elapsed);

    if (!worldReadySent) {
      worldReadySent = true;
      reportProgress(100, 'Realm Ready');
      if (window.AndroidBridge && window.AndroidBridge.onWorldReady) {
        window.AndroidBridge.onWorldReady();
      }
    }

    telemetryTimer += dt;
    if (telemetryTimer >= 0.1) {
      telemetryTimer = 0;
      if (window.AndroidBridge && window.AndroidBridge.onTelemetry) {
        const h = getTerrainHeight(player.position.x, player.position.z);
        const n = getTerrainNormal(player.position.x, player.position.z);
        const headingDeg = (((-player.yaw * 180) / Math.PI) % 360 + 360) % 360;
        const targetMob = wildlife.getNearestMobTelemetry(player.position);
        const payload = {
          x: Math.round(player.position.x),
          y: Math.round(h * 10) / 10,
          z: Math.round(player.position.z),
          heading: Math.round(headingDeg),
          biome: getBiomeName(player.position.x, player.position.z, h, n.y),
          chunks: terrainManager.getActiveChunkCount(),
          fps: currentFps,
          shards: propStatus.shardsCollected,
          nearestShardDist: propStatus.nearestShard ? propStatus.nearestShard.dist : -1,
          nearestShardBearing: propStatus.nearestShard
            ? Math.round((((propStatus.nearestShard.angleRad * 180) / Math.PI) % 360 + 360) % 360)
            : -1,
          nearestPondBearing: cachedBeacons.nearestPondBearing,
          nearestPeakBearing: cachedBeacons.nearestPeakBearing,
          nearestHerdBearing: cachedBeacons.nearestHerdBearing,
          firstPerson: player.firstPerson,
          isSwimming: player.isSwimming,
          isInWater: player.isInWater,
          isClimbing: player.isClimbing,
          isGliding: player.isGliding,
          hp: Math.round(player.hp),
          maxHp: player.maxHp,
          hitFlash: player.hitFlashTimer > 0.15,
          stamina: Math.round(player.stamina),
          buffRemaining: Math.round(player.buffTimer),
          nearbyHarvestLabel: propStatus.nearbyHarvestLabel || '',
          foragedCount: propStatus.foragedCount || 0,
          targetMob,
          graphicsQuality: qualityMode,
        };
        window.AndroidBridge.onTelemetry(JSON.stringify(payload));
      }
    }
  } catch (err) {
    reportEngineError(err);
  }
}

async function bootWorld() {
  try {
    await nextFrame();
    reportProgress(65, 'Planting Ancient Forests…');
    terrainManager.prewarmAround(player.position.x, player.position.z, 1);

    await nextFrame();
    reportProgress(82, 'Sowing Wind-Swayed Meadows…');
    propsManager.prewarmGrass(player.position.x, player.position.z);

    initMeshyGraphics();
    await nextFrame();
    reportProgress(94, 'Kindling Golden Hour Sun…');
    clock.getDelta();
    animate();
    textureStreamer.startStreaming('balanced');
  } catch (err) {
    reportEngineError(err);
  }
}

bootWorld();
