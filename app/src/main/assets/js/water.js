import * as THREE from 'three';
import { CHUNK_SIZE } from './terrain.js';
import { getTerrainHeight } from './noise.js';

const WATER_SEGMENTS = 32;
const MAX_RIPPLES = 12;
const MAX_SPLASH_PARTICLES = 240;

export class WaterManager {
  constructor(scene) {
    this.scene = scene;
    this.tiles = new Map();

    // Shader uniforms
    this.timeUniform = { value: 0 };
    this.sunDirUniform = { value: new THREE.Vector3(0.5, 0.2, -0.8) };
    this.sunColorUniform = { value: new THREE.Color(0xffad5c) };
    this.skyHorizonUniform = { value: new THREE.Color(0xd48a5b) };
    this.skyZenithUniform = { value: new THREE.Color(0x28588f) };

    // Ring buffer of interactive expanding ripples: vec4(x, z, startTime, strength)
    this.ripples = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -999, 0));
    this.ripplesUniform = { value: this.ripples };
    this.rippleWriteIdx = 0;

    // 4K streamed caustics & shoreline seafoam textures (initialized with valid 1x1 DataTextures)
    const dummyWaterTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    dummyWaterTex.wrapS = THREE.RepeatWrapping;
    dummyWaterTex.wrapT = THREE.RepeatWrapping;
    dummyWaterTex.needsUpdate = true;
    this.causticsTexUniform = { value: dummyWaterTex };
    this.foamTexUniform = { value: dummyWaterTex };
    this.hasCausticsUniform = { value: 0.0 };
    this.hasFoamUniform = { value: 0.0 };

    this.material = this.createWaterMaterial();
    this.initSplashParticles();
  }

  apply4kTexture(key, tex) {
    if (!tex) return;
    if (key === 'waterCaustics') {
      this.causticsTexUniform.value = tex;
      this.hasCausticsUniform.value = 1.0;
    } else if (key === 'waterFoam') {
      this.foamTexUniform.value = tex;
      this.hasFoamUniform.value = 1.0;
    }
  }

  createWaterMaterial() {
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffffff),
      roughness: 0.045,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 0.98,
      envMapIntensity: 1.85,
      transparent: true,
      opacity: 0.9,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.timeUniform;
      shader.uniforms.uSunDir = this.sunDirUniform;
      shader.uniforms.uSunColor = this.sunColorUniform;
      shader.uniforms.uSkyHorizon = this.skyHorizonUniform;
      shader.uniforms.uSkyZenith = this.skyZenithUniform;
      shader.uniforms.uRipples = this.ripplesUniform;
      shader.uniforms.uCausticsTex = this.causticsTexUniform;
      shader.uniforms.uFoamTex = this.foamTexUniform;
      shader.uniforms.uHasCaustics = this.hasCausticsUniform;
      shader.uniforms.uHasFoam = this.hasFoamUniform;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aTerrainY;
          uniform float uTime;
          uniform vec3 uSunDir;
          uniform vec4 uRipples[${MAX_RIPPLES}];
          varying float vWaterDepth;
          varying vec3 vWaterWorldPos;
          varying vec3 vViewSunDir;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec3 rawSunView = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
          float rawSunViewLen = length(rawSunView);
          vViewSunDir = rawSunViewLen > 1e-5 ? (rawSunView / rawSunViewLen) : vec3(0.0, 1.0, 0.0);
          vec4 wPos = modelMatrix * vec4(transformed, 1.0);
          float depthFactor = clamp(-aTerrainY, 0.0, 1.0);
          float wave = (sin(wPos.x * 0.42 + uTime * 1.55) * 0.032 +
                        cos(wPos.z * 0.51 - uTime * 1.25) * 0.028 +
                        sin((wPos.x + wPos.z) * 0.28 + uTime * 0.9) * 0.02) * depthFactor;

          // Subtle vertex displacement from nearby expanding ripples
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rip = uRipples[i];
            float age = uTime - rip.z;
            if (age > 0.0 && age < 3.5 && rip.w > 0.01) {
              float d = length(wPos.xz - rip.xy);
              float ringR = age * 4.6;
              float ring = exp(-abs(d - ringR) * 1.8) * exp(-age * 1.2) * rip.w;
              wave += sin((d - ringR) * 4.0) * ring * 0.06 * depthFactor;
            }
          }

          transformed.y += wave;
          vWaterDepth = -aTerrainY;
          vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uSkyHorizon;
          uniform vec3 uSkyZenith;
          uniform vec4 uRipples[${MAX_RIPPLES}];
          uniform sampler2D uCausticsTex;
          uniform sampler2D uFoamTex;
          uniform float uHasCaustics;
          uniform float uHasFoam;
          varying float vWaterDepth;
          varying vec3 vWaterWorldPos;
          varying vec3 vViewSunDir;

          float wHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }
          float wNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
                       mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
          }

          float dualRippleHeight(vec2 xz, float t) {
            vec2 uv1 = xz * 0.85 + vec2(t * 0.42, t * 0.26);
            vec2 uv2 = xz * 1.75 + vec2(-t * 0.31, t * 0.48);
            vec2 uv3 = xz * 3.40 + vec2(t * 0.24, -t * 0.36);
            float n = wNoise(uv1) * 0.50 + wNoise(uv2) * 0.32 + wNoise(uv3) * 0.18;

            // Interactive expanding concentric ripple rings
            for (int i = 0; i < ${MAX_RIPPLES}; i++) {
              vec4 rip = uRipples[i];
              float age = t - rip.z;
              if (age > 0.0 && age < 3.6 && rip.w > 0.01) {
                float d = length(xz - rip.xy);
                float ringR = age * 4.6;
                float env = exp(-abs(d - ringR) * 1.55) * exp(-age * 1.05) * rip.w;
                n += sin((d - ringR) * 5.2) * env * 0.42;
              }
            }
            return n;
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // Depth-based water absorption: crystal-clear turquoise shallows -> deep emerald-blue
          float depthClamped = clamp(vWaterDepth, 0.0, 8.0);
          float depthFactor = 1.0 - exp(-depthClamped * 0.52);
          vec3 shallowTurquoise = vec3(0.16, 0.52, 0.49);
          vec3 deepEmeraldBlue = vec3(0.02, 0.14, 0.20);
          vec3 waterCol = mix(shallowTurquoise, deepEmeraldBlue, depthFactor);

          if (uHasCaustics > 0.5) {
            vec2 cUvA = vWaterWorldPos.xz * 0.055 + vec2(uTime * 0.032, -uTime * 0.024);
            vec2 cUvB = vWaterWorldPos.xz * 0.038 + vec2(-uTime * 0.021, uTime * 0.028);
            vec3 cMix = min(texture2D(uCausticsTex, cUvA).rgb, texture2D(uCausticsTex, cUvB).rgb);
            float shallowCaustics = (1.0 - depthFactor) * smoothstep(-0.02, 0.22, vWaterDepth);
            waterCol += cMix * shallowCaustics * 0.42;
          }

          // Animated white shoreline foam rings where water meets terrain
          float shoreWave = sin(uTime * 2.4 - vWaterDepth * 14.0 + wNoise(vWaterWorldPos.xz * 1.4) * 3.0);
          float foamNoise = wNoise(vWaterWorldPos.xz * 2.6 + vec2(uTime * 0.32, -uTime * 0.24));
          if (uHasFoam > 0.5) {
            float f4k = texture2D(uFoamTex, vWaterWorldPos.xz * 0.12 + vec2(uTime * 0.03, uTime * 0.02)).r;
            foamNoise = mix(foamNoise, f4k, 0.58);
          }
          float shoreBand = 1.0 - smoothstep(0.02, 0.62, vWaterDepth);
          float foamRing = shoreBand * smoothstep(0.18, 0.72, foamNoise + shoreWave * 0.22);

          // Subtle ring crest foam on strong interactive splashes
          float splashFoam = 0.0;
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rip = uRipples[i];
            float age = uTime - rip.z;
            if (age > 0.0 && age < 2.2 && rip.w > 0.45) {
              float d = length(vWaterWorldPos.xz - rip.xy);
              float ringR = age * 4.6;
              splashFoam += exp(-abs(d - ringR) * 3.2) * exp(-age * 1.6) * (rip.w * 0.55);
            }
          }

          float totalFoam = clamp(foamRing * 0.85 + splashFoam, 0.0, 1.0);
          diffuseColor.rgb = mix(waterCol, vec3(0.95, 0.94, 0.90), totalFoam);
          diffuseColor.a = clamp(smoothstep(-0.06, 0.45, vWaterDepth) * 0.52 + depthFactor * 0.44 + totalFoam * 0.45, 0.0, 0.95);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            float hR = dualRippleHeight(vWaterWorldPos.xz, uTime);
            vec3 dPosX = dFdx(vViewPosition);
            vec3 dPosY = dFdy(vViewPosition);
            float dHx = dFdx(hR);
            float dHy = dFdy(hR);
            vec3 r1 = cross(dPosY, normal);
            vec3 r2 = cross(normal, dPosX);
            float det = dot(dPosX, r1);
            if (abs(det) > 1e-6) {
              vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
              vec3 nCand = abs(det) * normal - 0.26 * surfGrad;
              float nLen = length(nCand);
              if (nLen > 1e-5) normal = nCand / nLen;
            }
          }`
        )
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
          // Add Fresnel sky/horizon tint and crisp golden sun specular glints before distance fog
          {
            float vLen = length(vViewPosition);
            vec3 V = vLen > 1e-5 ? (vViewPosition / vLen) : vec3(0.0, 0.0, 1.0);
            float ndotv = clamp(dot(normal, V), 0.0, 1.0);
            float fresnel = 0.03 + 0.97 * pow(max(0.0001, 1.0 - ndotv), 5.0);

            vec3 worldVRaw = cameraPosition - vWaterWorldPos;
            float wVLen = length(worldVRaw);
            vec3 worldV = wVLen > 1e-5 ? (worldVRaw / wVLen) : vec3(0.0, 1.0, 0.0);
            float eW = 0.14;
            float rL = dualRippleHeight(vWaterWorldPos.xz - vec2(eW, 0.0), uTime);
            float rR = dualRippleHeight(vWaterWorldPos.xz + vec2(eW, 0.0), uTime);
            float rD = dualRippleHeight(vWaterWorldPos.xz - vec2(0.0, eW), uTime);
            float rU = dualRippleHeight(vWaterWorldPos.xz + vec2(0.0, eW), uTime);
            vec3 worldN = normalize(vec3((rL - rR) * 0.65, 1.0, (rD - rU) * 0.65));
            vec3 reflDir = reflect(-worldV, worldN);
            vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(reflDir.y * 1.4, 0.0, 1.0));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, skyRefl, fresnel * 0.38);

            // Sparkling sun specular glints across ripples
            float vsLen = length(vViewSunDir);
            vec3 viewSunDir = vsLen > 1e-5 ? (vViewSunDir / vsLen) : vec3(0.0, 1.0, 0.0);
            vec3 halfRaw = viewSunDir + V;
            float halfLen = length(halfRaw);
            vec3 halfVec = halfLen > 1e-5 ? (halfRaw / halfLen) : V;
            float spec = pow(max(dot(normal, halfVec), 0.0001), 220.0);
            float sparkle = smoothstep(0.62, 0.92, wNoise(vWaterWorldPos.xz * 4.5 + uTime * 1.2));
            gl_FragColor.rgb = clamp(gl_FragColor.rgb + uSunColor * spec * (2.2 + sparkle * 2.8), 0.0, 32.0);
          }`
        );
    };

    mat.customProgramCacheKey = () => 'elderwild-water-aaa-4k-v4';
    return mat;
  }

  initSplashParticles() {
    this.splashData = [];
    const positions = new Float32Array(MAX_SPLASH_PARTICLES * 3);
    for (let i = 0; i < MAX_SPLASH_PARTICLES; i++) {
      positions[i * 3 + 1] = -999;
      this.splashData.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
      });
    }

    this.splashGeo = new THREE.BufferGeometry();
    this.splashGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.splashMat = new THREE.PointsMaterial({
      color: 0xeaf8ff,
      size: 0.24,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.splashPoints = new THREE.Points(this.splashGeo, this.splashMat);
    this.splashPoints.frustumCulled = false;
    this.scene.add(this.splashPoints);
    this.splashCursor = 0;
  }

  spawnRipple(x, z, strength = 1.0) {
    this.ripples[this.rippleWriteIdx].set(x, z, this.timeUniform.value, strength);
    this.rippleWriteIdx = (this.rippleWriteIdx + 1) % MAX_RIPPLES;
  }

  spawnSplash(x, z, intensity = 1.0, count = 18) {
    this.spawnRipple(x, z, Math.min(1.6, intensity * 1.1));
    for (let i = 0; i < count; i++) {
      const p = this.splashData[this.splashCursor];
      this.splashCursor = (this.splashCursor + 1) % MAX_SPLASH_PARTICLES;
      const angle = Math.random() * Math.PI * 2;
      const speed = (1.2 + Math.random() * 2.8) * intensity;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.45;
      p.y = 0.08 + Math.random() * 0.15;
      p.z = z + (Math.random() - 0.5) * 0.45;
      p.vx = Math.cos(angle) * speed;
      p.vy = (2.8 + Math.random() * 3.8) * Math.min(1.5, intensity);
      p.vz = Math.sin(angle) * speed;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.45;
    }
  }

  onChunkLoaded(cx, cz, minY) {
    if (minY > 0.25) return;
    const key = `${cx},${cz}`;
    if (this.tiles.has(key)) return;

    const geom = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, WATER_SEGMENTS, WATER_SEGMENTS);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const terrainYAttr = new Float32Array(pos.count);
    const worldOffsetX = cx * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    const worldOffsetZ = cz * CHUNK_SIZE + CHUNK_SIZE * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + worldOffsetX;
      const wz = pos.getZ(i) + worldOffsetZ;
      terrainYAttr[i] = getTerrainHeight(wx, wz);
    }

    geom.setAttribute('aTerrainY', new THREE.BufferAttribute(terrainYAttr, 1));

    const mesh = new THREE.Mesh(geom, this.material);
    mesh.position.set(worldOffsetX, 0.0, worldOffsetZ);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();

    this.scene.add(mesh);
    this.tiles.set(key, { mesh, geometry: geom });
  }

  onChunkUnloaded(cx, cz) {
    const key = `${cx},${cz}`;
    const tile = this.tiles.get(key);
    if (tile) {
      this.scene.remove(tile.mesh);
      tile.geometry.dispose();
      this.tiles.delete(key);
    }
  }

  update(dt, elapsedTime, sunDirection, skyColors) {
    this.timeUniform.value = elapsedTime;
    if (sunDirection) {
      this.sunDirUniform.value.copy(sunDirection);
    }
    if (skyColors) {
      this.sunColorUniform.value.setHex(skyColors.sunColor);
      this.skyHorizonUniform.value.setHex(skyColors.fogColor);
      this.skyZenithUniform.value.setHex(skyColors.hemiSky);
    }

    // Step ballistic water splash droplets
    const pos = this.splashGeo.attributes.position;
    let anyActive = false;
    for (let i = 0; i < MAX_SPLASH_PARTICLES; i++) {
      const p = this.splashData[i];
      if (!p.active) continue;
      anyActive = true;
      p.life += dt;
      if (p.life >= p.maxLife || p.y < -0.15) {
        p.active = false;
        pos.setXYZ(i, 0, -999, 0);
        continue;
      }
      p.vy -= 14.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    if (anyActive) {
      pos.needsUpdate = true;
    }
  }
}
