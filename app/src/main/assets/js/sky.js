import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export const TIME_PRESETS = {
  golden_hour: {
    id: 'golden_hour',
    label: 'Golden Hour',
    skyElevation: 6.5,
    lightElevation: 6.5,
    azimuth: 152,
    turbidity: 8.8,
    rayleigh: 2.75,
    mieCoefficient: 0.0065,
    mieDirectionalG: 0.86,
    sunColor: 0xffad5c,
    sunIntensity: 3.4,
    hemiSky: 0x7ba7de,
    hemiGround: 0x4d3a24,
    hemiIntensity: 0.95,
    fogColor: 0xd48a5b,
    fogDensity: 0.00135,
    exposure: 1.2,
    bloomStrength: 0.45,
    bloomThreshold: 0.88,
    envIntensity: 1.1,
    starOpacity: 0.0,
    moonOpacity: 0.0,
    fireflyGlow: 0.8,
    skyDarken: 1.0,
  },
  high_noon: {
    id: 'high_noon',
    label: 'High Noon',
    skyElevation: 58.0,
    lightElevation: 58.0,
    azimuth: 165,
    turbidity: 2.3,
    rayleigh: 1.1,
    mieCoefficient: 0.0032,
    mieDirectionalG: 0.78,
    sunColor: 0xfff5e4,
    sunIntensity: 3.6,
    hemiSky: 0x94cbff,
    hemiGround: 0x3b4d33,
    hemiIntensity: 1.15,
    fogColor: 0xa4cbe8,
    fogDensity: 0.00095,
    exposure: 1.12,
    bloomStrength: 0.35,
    bloomThreshold: 0.9,
    envIntensity: 1.0,
    starOpacity: 0.0,
    moonOpacity: 0.0,
    fireflyGlow: 0.15,
    skyDarken: 1.0,
  },
  twilight: {
    id: 'twilight',
    label: 'Twilight',
    skyElevation: -1.4,
    lightElevation: 7.5,
    azimuth: 144,
    turbidity: 12.0,
    rayleigh: 3.6,
    mieCoefficient: 0.011,
    mieDirectionalG: 0.88,
    sunColor: 0xff785e,
    sunIntensity: 2.1,
    hemiSky: 0x625ba3,
    hemiGround: 0x1e1a2b,
    hemiIntensity: 0.85,
    fogColor: 0x4b3b66,
    fogDensity: 0.0016,
    exposure: 1.15,
    bloomStrength: 0.52,
    bloomThreshold: 0.84,
    envIntensity: 0.95,
    starOpacity: 0.55,
    moonOpacity: 0.35,
    fireflyGlow: 1.35,
    skyDarken: 0.72,
  },
  moonlit_night: {
    id: 'moonlit_night',
    label: 'Moonlit Night',
    skyElevation: -14.0,
    lightElevation: 32.0,
    azimuth: -42,
    turbidity: 1.4,
    rayleigh: 0.25,
    mieCoefficient: 0.0018,
    mieDirectionalG: 0.72,
    sunColor: 0x9ec2ff,
    sunIntensity: 1.45,
    hemiSky: 0x253e70,
    hemiGround: 0x0b1320,
    hemiIntensity: 0.65,
    fogColor: 0x0b1426,
    fogDensity: 0.00165,
    exposure: 1.08,
    bloomStrength: 0.58,
    bloomThreshold: 0.82,
    envIntensity: 0.85,
    starOpacity: 1.0,
    moonOpacity: 1.0,
    fireflyGlow: 1.75,
    skyDarken: 0.08,
  },
};

export class SkyAndLightingSystem {
  constructor(scene, renderer, bloomPass) {
    this.scene = scene;
    this.renderer = renderer;
    this.bloomPass = bloomPass;

    // 1. Procedural Sky Dome in main scene (half-extent 2000m, well inside camera.far=7000)
    this.sky = new Sky();
    this.sky.scale.setScalar(4000);
    this.scene.add(this.sky);

    // 2. Dedicated mini-scene for real-time PMREMGenerator sky reflections
    // PMREMGenerator uses internal far=100, so envSky scale=50 (half-extent 25m) stays inside frustum!
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(50);
    this.envScene.add(this.envSky);
    this.envAmbient = new THREE.AmbientLight(0x162442, 0.25);
    this.envScene.add(this.envAmbient);
    this.currentEnvRT = null;
    this.pmremSupported = this.checkFloatFboSupport(renderer);

    // 3. Starfield, 4K Night Nebula Dome & Moon for Twilight / Moonlit Night
    this.stars = this.createStarfield();
    this.scene.add(this.stars);

    this.nebulaMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.0,
      fog: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.nebulaSphere = new THREE.Mesh(new THREE.SphereGeometry(2350, 32, 24), this.nebulaMat);
    this.nebulaSphere.visible = false;
    this.scene.add(this.nebulaSphere);

    this.moonMesh = this.createMoon();
    this.scene.add(this.moonMesh);

    // 4. Exponential distance fog
    this.fog = new THREE.FogExp2(0xd48a5b, 0.00135);
    this.scene.fog = this.fog;

    // 5. Directional Sun / Moon light with 140m radius razor-sharp shadow frustum
    this.sunLight = new THREE.DirectionalLight(0xffad5c, 3.4);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;

    const shadowRadius = 140; // 140m radius centered tightly around player
    this.shadowSpan = shadowRadius * 2;
    this.sunLight.shadow.camera.left = -shadowRadius;
    this.sunLight.shadow.camera.right = shadowRadius;
    this.sunLight.shadow.camera.top = shadowRadius;
    this.sunLight.shadow.camera.bottom = -shadowRadius;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 650;
    this.sunLight.shadow.bias = -0.00038;
    this.sunLight.shadow.normalBias = 0.032;

    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 6. Hemisphere fill light
    this.hemiLight = new THREE.HemisphereLight(0x7ba7de, 0x4d3a24, 0.95);
    this.scene.add(this.hemiLight);

    // 7. State for smooth Time-of-Day transitions
    this.sunDirection = new THREE.Vector3();
    this.shadowDirection = new THREE.Vector3();
    this.currentState = { ...TIME_PRESETS.golden_hour };
    this.targetPreset = TIME_PRESETS.golden_hour;
    this.transitionProgress = 1.0;
    this.pmremTimer = 0;

    this.applyStateImmediate(TIME_PRESETS.golden_hour);
  }

  createStarfield() {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.88 + 0.12); // upper hemisphere
      const r = 2200;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const tint = 0.75 + Math.random() * 0.25;
      colors[i * 3] = tint;
      colors[i * 3 + 1] = tint;
      colors[i * 3 + 2] = 1.0;
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 16,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.0,
      fog: false,
      depthWrite: false,
    });
    return new THREE.Points(geom, mat);
  }

  createMoon() {
    const geom = new THREE.SphereGeometry(110, 24, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xdce9ff).multiplyScalar(1.8),
      transparent: true,
      opacity: 0.0,
      fog: false,
    });
    return new THREE.Mesh(geom, mat);
  }

  apply4kTexture(key, tex) {
    if (key === 'skyNebula' && tex && this.nebulaMat) {
      this.nebulaMat.map = tex;
      this.nebulaMat.needsUpdate = true;
      this.nebulaSphere.visible = this.currentState.starOpacity > 0.02;
    }
  }

  setTimeOfDay(presetId) {
    const next = TIME_PRESETS[presetId];
    if (!next || next.id === this.targetPreset.id) return;
    this.targetPreset = next;
    this.transitionProgress = 0.0;
  }

  applyStateImmediate(preset) {
    this.currentState = { ...preset };
    this.syncUniformsAndLights();
    this.rebuildEnvironmentMap();
  }

  syncUniformsAndLights() {
    const s = this.currentState;
    const phi = THREE.MathUtils.degToRad(90 - s.skyElevation);
    const theta = THREE.MathUtils.degToRad(s.azimuth);
    this.sunDirection.setFromSphericalCoords(1, phi, theta);

    // Shadow-casting directional light angle
    const shadowElev = Math.max(5.5, s.lightElevation);
    const shadowPhi = THREE.MathUtils.degToRad(90 - shadowElev);
    this.shadowDirection.setFromSphericalCoords(1, shadowPhi, theta);

    // Update main Sky shader
    const uniforms = this.sky.material.uniforms;
    uniforms['turbidity'].value = s.turbidity;
    uniforms['rayleigh'].value = s.rayleigh;
    uniforms['mieCoefficient'].value = s.mieCoefficient;
    uniforms['mieDirectionalG'].value = s.mieDirectionalG;
    uniforms['sunPosition'].value.copy(this.sunDirection);

    // Night sky tint modulation on sky dome
    this.sky.material.transparent = false;
    // Update envSky for PMREM
    const envUniforms = this.envSky.material.uniforms;
    envUniforms['turbidity'].value = s.turbidity;
    envUniforms['rayleigh'].value = s.rayleigh;
    envUniforms['mieCoefficient'].value = s.mieCoefficient;
    envUniforms['mieDirectionalG'].value = s.mieDirectionalG;
    envUniforms['sunPosition'].value.copy(this.sunDirection);

    // Lights
    this.sunLight.color.setHex(s.sunColor);
    this.sunLight.intensity = s.sunIntensity;
    this.hemiLight.color.setHex(s.hemiSky);
    this.hemiLight.groundColor.setHex(s.hemiGround);
    this.hemiLight.intensity = s.hemiIntensity;

    // Fog
    this.fog.color.setHex(s.fogColor);
    this.fog.density = s.fogDensity;

    // Renderer & Bloom
    this.renderer.toneMappingExposure = s.exposure;
    if (this.bloomPass) {
      this.bloomPass.strength = s.bloomStrength;
      this.bloomPass.threshold = s.bloomThreshold;
    }
    this.scene.environmentIntensity = s.envIntensity;

    // Stars, 4K Night Nebula & Moon
    this.stars.material.opacity = s.starOpacity;
    this.stars.visible = s.starOpacity > 0.02;

    if (this.nebulaMat) {
      this.nebulaMat.opacity = s.starOpacity * 0.42;
      this.nebulaSphere.visible = Boolean(this.nebulaMat.map) && s.starOpacity > 0.02;
    }

    this.moonMesh.material.opacity = s.moonOpacity;
    this.moonMesh.visible = s.moonOpacity > 0.02;
  }

  checkFloatFboSupport(renderer) {
    try {
      const gl = renderer.getContext();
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
      const prevTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(rt);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      renderer.setRenderTarget(prevTarget);
      rt.dispose();
      return status === gl.FRAMEBUFFER_COMPLETE;
    } catch (_) {
      return false;
    }
  }

  rebuildEnvironmentMap() {
    if (!this.pmremSupported) return;
    try {
      // At Moonlit Night, reduce sky brightness in envScene so reflections are moody midnight blue
      const isNight = this.currentState.skyDarken < 0.35;
      this.envSky.visible = !isNight;
      this.envScene.background = isNight ? new THREE.Color(0x0b162c) : null;

      const nextRT = this.pmremGenerator.fromScene(this.envScene, 0.035);
      this.scene.environment = nextRT.texture;
      if (this.currentEnvRT) {
        this.currentEnvRT.dispose();
      }
      this.currentEnvRT = nextRT;
    } catch (_) {
      this.pmremSupported = false;
    }
  }

  lerpHexColor(aHex, bHex, t) {
    const c1 = new THREE.Color(aHex);
    const c2 = new THREE.Color(bHex);
    return c1.lerp(c2, t).getHex();
  }

  update(dt, playerPos) {
    // Smooth Time-of-Day interpolation
    if (this.transitionProgress < 1.0) {
      this.transitionProgress = Math.min(1.0, this.transitionProgress + dt * 1.15);
      const t = this.transitionProgress;
      const smooth = t * t * (3 - 2 * t);
      const a = this.currentState;
      const b = this.targetPreset;

      const stepLerp = Math.min(1.0, dt * 4.5);
      a.skyElevation = THREE.MathUtils.lerp(a.skyElevation, b.skyElevation, stepLerp);
      a.lightElevation = THREE.MathUtils.lerp(a.lightElevation, b.lightElevation, stepLerp);
      a.azimuth = THREE.MathUtils.lerp(a.azimuth, b.azimuth, stepLerp);
      a.turbidity = THREE.MathUtils.lerp(a.turbidity, b.turbidity, stepLerp);
      a.rayleigh = THREE.MathUtils.lerp(a.rayleigh, b.rayleigh, stepLerp);
      a.mieCoefficient = THREE.MathUtils.lerp(a.mieCoefficient, b.mieCoefficient, stepLerp);
      a.mieDirectionalG = THREE.MathUtils.lerp(a.mieDirectionalG, b.mieDirectionalG, stepLerp);
      a.sunColor = this.lerpHexColor(a.sunColor, b.sunColor, stepLerp);
      a.sunIntensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, stepLerp);
      a.hemiSky = this.lerpHexColor(a.hemiSky, b.hemiSky, stepLerp);
      a.hemiGround = this.lerpHexColor(a.hemiGround, b.hemiGround, stepLerp);
      a.hemiIntensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, stepLerp);
      a.fogColor = this.lerpHexColor(a.fogColor, b.fogColor, stepLerp);
      a.fogDensity = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, stepLerp);
      a.exposure = THREE.MathUtils.lerp(a.exposure, b.exposure, stepLerp);
      a.bloomStrength = THREE.MathUtils.lerp(a.bloomStrength, b.bloomStrength, stepLerp);
      a.bloomThreshold = THREE.MathUtils.lerp(a.bloomThreshold, b.bloomThreshold, stepLerp);
      a.envIntensity = THREE.MathUtils.lerp(a.envIntensity, b.envIntensity, stepLerp);
      a.starOpacity = THREE.MathUtils.lerp(a.starOpacity, b.starOpacity, stepLerp);
      a.moonOpacity = THREE.MathUtils.lerp(a.moonOpacity, b.moonOpacity, stepLerp);
      a.fireflyGlow = THREE.MathUtils.lerp(a.fireflyGlow, b.fireflyGlow, stepLerp);
      a.skyDarken = THREE.MathUtils.lerp(a.skyDarken, b.skyDarken, stepLerp);

      if (smooth >= 0.99) {
        this.currentState = { ...b };
      }
      this.syncUniformsAndLights();

      this.pmremTimer += dt;
      if (this.pmremTimer > 0.25 || this.transitionProgress >= 1.0) {
        this.pmremTimer = 0;
        this.rebuildEnvironmentMap();
      }
    }

    // Keep Sky, Stars, Nebula and Moon centered on player so horizon never moves
    this.sky.position.set(playerPos.x, 0, playerPos.z);
    this.stars.position.set(playerPos.x, 0, playerPos.z);
    if (this.nebulaSphere) {
      this.nebulaSphere.position.set(playerPos.x, 0, playerPos.z);
    }

    // Moon sits opposite sunset or at night light direction
    const moonDir = new THREE.Vector3().setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - 32),
      THREE.MathUtils.degToRad(-42)
    );
    this.moonMesh.position.set(
      playerPos.x + moonDir.x * 2100,
      moonDir.y * 2100,
      playerPos.z + moonDir.z * 2100
    );

    // Position directional sun & snap shadow target to texel grid around 140m radius
    const worldUnitsPerTexel = this.shadowSpan / 2048;
    const snapX = Math.round(playerPos.x / worldUnitsPerTexel) * worldUnitsPerTexel;
    const snapZ = Math.round(playerPos.z / worldUnitsPerTexel) * worldUnitsPerTexel;
    const snapY = Math.round(playerPos.y / worldUnitsPerTexel) * worldUnitsPerTexel;

    this.sunLight.target.position.set(snapX, snapY, snapZ);
    this.sunLight.position.set(
      snapX + this.shadowDirection.x * 280,
      snapY + this.shadowDirection.y * 280,
      snapZ + this.shadowDirection.z * 280
    );
    this.sunLight.target.updateMatrixWorld();
  }

  getFireflyGlow() {
    return this.currentState.fireflyGlow;
  }

  getSunDirection() {
    return this.sunDirection;
  }

  getWaterColors() {
    return {
      sunColor: this.currentState.sunColor,
      fogColor: this.currentState.fogColor,
      hemiSky: this.currentState.hemiSky,
    };
  }
}
