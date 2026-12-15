import * as THREE from 'three';
import { getTerrainHeight, getTerrainNormal } from './noise.js';

export const CHUNK_SIZE = 160;
export const CHUNK_SEGMENTS = 64; // High-poly 64x64 (8,192 tris per chunk)
export const VIEW_RADIUS_CHUNKS = 5; // 11x11 active chunks (~1.76km visible window, streaming seamlessly across 12.8km)

function makeDummyTex(r, g, b) {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Custom PBR Terrain Material with 5-biome 4K albedo/normal blending
 * (Whisperwoods, Sunfire Savanna, Sakura Valley, Elderfrost Tundra, Autumn Highlands),
 * slope-based sandstone/granite/ice stratification, and wet shoreline PBR.
 */
export function createTerrainMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.95,
  });

  const dummyAlbedo = makeDummyTex(255, 255, 255);
  const dummyNormal = makeDummyTex(128, 128, 255);

  mat.userData.u4k = {
    uMeadowTex: { value: dummyAlbedo },
    uSavannaTex: { value: dummyAlbedo },
    uSakuraTex: { value: dummyAlbedo },
    uTundraTex: { value: dummyAlbedo },
    uRockTex: { value: dummyAlbedo },
    uShoreTex: { value: dummyAlbedo },
    uMeadowNormalTex: { value: dummyNormal },
    uSavannaNormalTex: { value: dummyNormal },
    uTundraNormalTex: { value: dummyNormal },
    uRockNormalTex: { value: dummyNormal },
    uHasMeadow: { value: 0.0 },
    uHasSavanna: { value: 0.0 },
    uHasSakura: { value: 0.0 },
    uHasTundra: { value: 0.0 },
    uHasRock: { value: 0.0 },
    uHasShore: { value: 0.0 },
    uHasMeadowNormal: { value: 0.0 },
    uHasSavannaNormal: { value: 0.0 },
    uHasTundraNormal: { value: 0.0 },
    uHasRockNormal: { value: 0.0 },
  };

  mat.onBeforeCompile = (shader) => {
    const u4k = mat.userData.u4k;
    Object.assign(shader.uniforms, u4k);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uMeadowTex;
        uniform sampler2D uSavannaTex;
        uniform sampler2D uSakuraTex;
        uniform sampler2D uTundraTex;
        uniform sampler2D uRockTex;
        uniform sampler2D uShoreTex;
        uniform sampler2D uMeadowNormalTex;
        uniform sampler2D uSavannaNormalTex;
        uniform sampler2D uTundraNormalTex;
        uniform sampler2D uRockNormalTex;
        uniform float uHasMeadow;
        uniform float uHasSavanna;
        uniform float uHasSakura;
        uniform float uHasTundra;
        uniform float uHasRock;
        uniform float uHasShore;
        uniform float uHasMeadowNormal;
        uniform float uHasSavannaNormal;
        uniform float uHasTundraNormal;
        uniform float uHasRockNormal;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        vec3 sampleDual4k(sampler2D tex, vec2 worldXZ, float scaleA, float scaleB) {
          vec2 uvA = worldXZ * scaleA;
          vec2 uvB = vec2(worldXZ.x * 0.8 - worldXZ.y * 0.6, worldXZ.x * 0.6 + worldXZ.y * 0.8) * scaleB;
          return mix(texture2D(tex, uvA).rgb, texture2D(tex, uvB).rgb, 0.42);
        }

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbmTerrain(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * vNoise(p);
            p = rot * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        float pebblePattern(vec2 p) {
          vec2 n = floor(p);
          vec2 f = fract(p);
          float md = 8.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 o = vec2(hash21(n + g), hash21(n + g + 17.3));
              vec2 r = g + o - f;
              float d = dot(r, r);
              md = min(md, d);
            }
          }
          return 1.0 - smoothstep(0.02, 0.45, md);
        }

        // Returns vec4(savanna, sakura, tundra, autumn); forest = 1.0 - sum
        vec4 computeRegionWeights(vec2 xz) {
          float dOrigin = length(xz);
          if (dOrigin <= 260.0) return vec4(0.0);
          float centralMask = 1.0 - smoothstep(260.0, 520.0, dOrigin);
          float warpX = (fbmTerrain(xz * 0.00045 + vec2(7.1, -13.4)) - 0.5) * 190.0;
          float warpZ = (fbmTerrain(xz * 0.00045 + vec2(-19.3, 5.7)) - 0.5) * 190.0;
          vec2 w = xz + vec2(warpX, warpZ);

          float sRaw = smoothstep(320.0, 620.0, w.x) * (1.0 - centralMask);
          float kRaw = smoothstep(320.0, 620.0, -w.x) * (1.0 - centralMask);
          float tRaw = smoothstep(340.0, 640.0, -w.y) * (1.0 - centralMask);
          float aRaw = smoothstep(340.0, 640.0, w.y) * (1.0 - centralMask);

          float nsFactor = max(tRaw, aRaw);
          float ewFactor = max(sRaw, kRaw);
          float sav = sRaw * (1.0 - nsFactor * 0.35);
          float sak = kRaw * (1.0 - nsFactor * 0.35);
          float tun = tRaw * (1.0 - ewFactor * 0.35);
          float aut = aRaw * (1.0 - ewFactor * 0.35);
          float f = max(centralMask, 1.0 - min(1.0, sav + sak + tun + aut));
          float total = sav + sak + tun + aut + f;
          return vec4(sav, sak, tun, aut) / max(0.001, total);
        }

        float computeMicroBumpHeight(vec3 wp, float slope, float h) {
          float grassDetail = fbmTerrain(wp.xz * 1.4) * 0.16 + vNoise(wp.xz * 6.5) * 0.06;
          float rockDetail = fbmTerrain(wp.xz * 0.55 + wp.y * 0.45) * 0.45 + vNoise(wp.xz * 3.1) * 0.14;
          float pebbles = pebblePattern(wp.xz * 2.6) * 0.24;
          float shoreWeight = 1.0 - smoothstep(0.6, 2.5, abs(h));
          float rockWeight = smoothstep(0.22, 0.48, slope);
          float b = mix(grassDetail, rockDetail, rockWeight);
          return mix(b, pebbles, shoreWeight * (1.0 - rockWeight * 0.6));
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 wN = normalize(vWorldNormal);
        float slope = 1.0 - clamp(wN.y, 0.0, 1.0);
        float h = vWorldPos.y;

        float macroPatch = fbmTerrain(vWorldPos.xz * 0.035);
        float midPatch = fbmTerrain(vWorldPos.xz * 0.22);
        float microGrain = vNoise(vWorldPos.xz * 2.8);

        vec4 rw = computeRegionWeights(vWorldPos.xz);
        float wSav = rw.x;
        float wSak = rw.y;
        float wTun = rw.z;
        float wAut = rw.w;
        float wFor = max(0.0, 1.0 - (wSav + wSak + wTun + wAut));

        // 1A. Lush Forest Meadow
        vec3 deepMoss = vec3(0.09, 0.25, 0.13);
        vec3 emeraldGrass = vec3(0.18, 0.40, 0.16);
        vec3 sunlitOlive = vec3(0.36, 0.44, 0.15);
        vec3 forestCol = mix(deepMoss, emeraldGrass, smoothstep(0.25, 0.72, macroPatch));
        forestCol = mix(forestCol, sunlitOlive, smoothstep(0.55, 0.92, midPatch) * 0.55);
        forestCol *= (0.85 + 0.30 * microGrain);
        if (uHasMeadow > 0.5) {
          vec3 m4k = sampleDual4k(uMeadowTex, vWorldPos.xz, 0.085, 0.029);
          forestCol = mix(forestCol, m4k * (0.86 + 0.28 * macroPatch), 0.64);
        }

        // 1B. Sunfire Savanna (warm amber earth, golden savanna grass & terracotta dust)
        vec3 savDryGrass = vec3(0.62, 0.48, 0.21);
        vec3 savOchreEarth = vec3(0.49, 0.33, 0.17);
        vec3 savCol = mix(savOchreEarth, savDryGrass, smoothstep(0.22, 0.78, macroPatch));
        savCol *= (0.86 + 0.28 * microGrain);
        if (uHasSavanna > 0.5) {
          vec3 s4kSav = sampleDual4k(uSavannaTex, vWorldPos.xz, 0.08, 0.027);
          savCol = mix(savCol, s4kSav * (0.88 + 0.24 * midPatch), 0.70);
        }

        // 1C. Sakura Blossom Valley (mossy jade carpet scattered with fallen pink petals)
        vec3 sakMoss = vec3(0.16, 0.36, 0.22);
        vec3 sakPetalTint = vec3(0.76, 0.44, 0.56);
        float petalPatch = smoothstep(0.58, 0.85, midPatch);
        vec3 sakCol = mix(sakMoss, sakPetalTint, petalPatch * 0.42);
        if (uHasSakura > 0.5) {
          vec3 k4k = sampleDual4k(uSakuraTex, vWorldPos.xz, 0.095, 0.032);
          sakCol = mix(sakCol, k4k * (0.9 + 0.2 * macroPatch), 0.72);
        }

        // 1D. Elderfrost Tundra (crystalline snow & pale permafrost ice)
        vec3 snowWhite = vec3(0.84, 0.89, 0.94);
        vec3 iceSlate = vec3(0.56, 0.68, 0.78);
        vec3 tunCol = mix(iceSlate, snowWhite, smoothstep(0.25, 0.68, macroPatch));
        if (uHasTundra > 0.5) {
          vec3 t4k = sampleDual4k(uTundraTex, vWorldPos.xz, 0.075, 0.025);
          tunCol = mix(tunCol, t4k * (0.92 + 0.16 * microGrain), 0.72);
        }

        // 1E. Crimson Autumn Highlands (amber moss & fallen maple leaf litter)
        vec3 autAmber = vec3(0.42, 0.25, 0.11);
        vec3 autGold = vec3(0.62, 0.38, 0.14);
        vec3 autCol = mix(autAmber, autGold, smoothstep(0.28, 0.75, midPatch));
        if (uHasMeadow > 0.5) {
          vec3 am4k = sampleDual4k(uMeadowTex, vWorldPos.xz, 0.09, 0.03);
          autCol *= (0.72 + 0.55 * am4k.g);
        }

        vec3 groundCol = forestCol * wFor + savCol * wSav + sakCol * wSak + tunCol * wTun + autCol * wAut;

        // 2. Wet pebbles & damp shoreline sand around y ≈ 0
        float pebbles = pebblePattern(vWorldPos.xz * 2.6);
        vec3 sandCol = mix(vec3(0.45, 0.38, 0.27), vec3(0.54, 0.44, 0.30), wSav);
        sandCol = mix(sandCol, vec3(0.58, 0.66, 0.74), wTun);
        vec3 pebbleCol = mix(vec3(0.22, 0.21, 0.19), vec3(0.38, 0.35, 0.31), hash21(floor(vWorldPos.xz * 2.6)));
        vec3 shoreCol = mix(sandCol, pebbleCol, smoothstep(0.15, 0.75, pebbles));
        if (uHasShore > 0.5) {
          vec3 s4k = sampleDual4k(uShoreTex, vWorldPos.xz, 0.11, 0.041);
          shoreCol = mix(shoreCol, s4k, 0.62);
        }
        float wetness = 1.0 - smoothstep(-0.4, 1.15, h);
        shoreCol *= mix(1.0, 0.48, wetness);

        // 3. Rugged granite, sandstone mesa & arctic cliff strata on steep slopes
        float strata = sin(vWorldPos.y * 0.85 + fbmTerrain(vWorldPos.xz * 0.15) * 4.0) * 0.5 + 0.5;
        vec3 darkSlate = mix(vec3(0.18, 0.18, 0.19), vec3(0.34, 0.21, 0.14), wSav);
        vec3 warmGranite = mix(vec3(0.36, 0.33, 0.30), vec3(0.56, 0.36, 0.21), wSav);
        darkSlate = mix(darkSlate, vec3(0.26, 0.32, 0.38), wTun);
        warmGranite = mix(warmGranite, vec3(0.58, 0.66, 0.74), wTun);
        vec3 rockCol = mix(darkSlate, warmGranite, strata * 0.65 + midPatch * 0.35);
        rockCol *= (0.82 + 0.36 * fbmTerrain(vWorldPos.xz * 1.1 + vWorldPos.y * 0.3));
        if (uHasRock > 0.5) {
          vec2 cliffUV = vWorldPos.xz * 0.065 + vec2(vWorldPos.y * 0.055, vWorldPos.y * 0.025);
          vec3 r4k = sampleDual4k(uRockTex, cliffUV, 1.0, 0.45);
          vec3 rockTint = mix(vec3(1.0), vec3(1.22, 0.88, 0.68), wSav);
          rockTint = mix(rockTint, vec3(0.92, 1.05, 1.18), wTun);
          rockCol = mix(rockCol, r4k * rockTint * (0.84 + 0.32 * strata), 0.66);
        }

        // 4. High alpine stone & highland frost on towering peaks
        vec3 alpineCol = vec3(0.76, 0.82, 0.88);
        float alpineMask = smoothstep(72.0, 110.0, h) * (1.0 - smoothstep(0.35, 0.72, slope));

        float shoreBlend = 1.0 - smoothstep(0.8, 2.8, h);
        float rockBlend = smoothstep(0.20, 0.45, slope);

        vec3 terrainColor = mix(groundCol, shoreCol, shoreBlend);
        terrainColor = mix(terrainColor, rockCol, rockBlend);
        terrainColor = mix(terrainColor, alpineCol, alpineMask * 0.82);

        diffuseColor.rgb *= terrainColor;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rSlope = 1.0 - clamp(normalize(vWorldNormal).y, 0.0, 1.0);
        float rWetness = 1.0 - smoothstep(-0.3, 0.95, vWorldPos.y);
        float rRock = smoothstep(0.22, 0.46, rSlope);
        vec4 rBio = computeRegionWeights(vWorldPos.xz);
        float baseRough = mix(0.88, 0.46, rBio.z * 0.75);
        roughnessFactor = mix(baseRough, 0.72, rRock);
        roughnessFactor = mix(roughnessFactor, 0.14, rWetness * (1.0 - rRock * 0.4));`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 wN2 = normalize(vWorldNormal);
          float bSlope = 1.0 - clamp(wN2.y, 0.0, 1.0);
          float bH = computeMicroBumpHeight(vWorldPos, bSlope, vWorldPos.y);
          vec3 dPosX = dFdx(vViewPosition);
          vec3 dPosY = dFdy(vViewPosition);
          float dHx = dFdx(bH);
          float dHy = dFdy(bH);
          vec3 r1 = cross(dPosY, normal);
          vec3 r2 = cross(normal, dPosX);
          float det = dot(dPosX, r1);
          float distFade = 1.0 - smoothstep(28.0, 125.0, length(vViewPosition));
          if (abs(det) > 1e-6) {
            float bumpScale = mix(0.22, 0.48, smoothstep(0.18, 0.5, bSlope)) * distFade;
            vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
            vec3 nCand = abs(det) * normal - bumpScale * surfGrad;
            float nLen = length(nCand);
            if (nLen > 1e-5) normal = nCand / nLen;
          }
          // Layer streamed 4K PBR normal detail per biome in view space
          if (distFade > 0.02) {
            vec2 nTilt = vec2(0.0);
            float nShore = 1.0 - smoothstep(0.8, 2.8, vWorldPos.y);
            float nRock = smoothstep(0.20, 0.45, bSlope);
            vec4 nBio = computeRegionWeights(vWorldPos.xz);
            float wSoftGround = (1.0 - nShore) * (1.0 - nRock);
            if (uHasMeadowNormal > 0.5) {
              vec3 mn = sampleDual4k(uMeadowNormalTex, vWorldPos.xz, 0.085, 0.029) * 2.0 - 1.0;
              nTilt += mn.xy * wSoftGround * (1.0 - nBio.x - nBio.z) * 0.36;
            }
            if (uHasSavannaNormal > 0.5 && nBio.x > 0.02) {
              vec3 svn = sampleDual4k(uSavannaNormalTex, vWorldPos.xz, 0.08, 0.027) * 2.0 - 1.0;
              nTilt += svn.xy * wSoftGround * nBio.x * 0.42;
            }
            if (uHasTundraNormal > 0.5 && nBio.z > 0.02) {
              vec3 tn = sampleDual4k(uTundraNormalTex, vWorldPos.xz, 0.075, 0.025) * 2.0 - 1.0;
              nTilt += tn.xy * wSoftGround * nBio.z * 0.38;
            }
            if (uHasRockNormal > 0.5) {
              vec2 ruv = vWorldPos.xz * 0.065 + vec2(vWorldPos.y * 0.055, vWorldPos.y * 0.025);
              vec3 rn = sampleDual4k(uRockNormalTex, ruv, 1.0, 0.45) * 2.0 - 1.0;
              nTilt += rn.xy * max(nRock, nShore * 0.65) * 0.50;
            }
            vec3 viewPerturb = mat3(viewMatrix) * vec3(nTilt.x, 0.0, nTilt.y);
            vec3 nCand2 = normal + viewPerturb * distFade;
            float nLen2 = length(nCand2);
            if (nLen2 > 1e-5) normal = nCand2 / nLen2;
          }
        }`
      );
  };

  mat.customProgramCacheKey = () => 'elderwild-pbr-terrain-5biome-4k-v3';
  return mat;
}

export class TerrainManager {
  constructor(scene, onChunkLoaded, onChunkUnloaded) {
    this.scene = scene;
    this.onChunkLoaded = onChunkLoaded;
    this.onChunkUnloaded = onChunkUnloaded;
    this.material = createTerrainMaterial();
    this.chunks = new Map();
    this.pendingQueue = [];
    this.lastPlayerChunkX = Number.NaN;
    this.lastPlayerChunkZ = Number.NaN;
  }

  apply4kTexture(key, tex) {
    const u4k = this.material?.userData?.u4k;
    if (!u4k || !tex) return;
    if (key === 'meadowAlbedo') {
      u4k.uMeadowTex.value = tex;
      u4k.uHasMeadow.value = 1.0;
    } else if (key === 'savannaAlbedo') {
      u4k.uSavannaTex.value = tex;
      u4k.uHasSavanna.value = 1.0;
    } else if (key === 'sakuraAlbedo') {
      u4k.uSakuraTex.value = tex;
      u4k.uHasSakura.value = 1.0;
    } else if (key === 'tundraAlbedo') {
      u4k.uTundraTex.value = tex;
      u4k.uHasTundra.value = 1.0;
    } else if (key === 'rockAlbedo') {
      u4k.uRockTex.value = tex;
      u4k.uHasRock.value = 1.0;
    } else if (key === 'shoreAlbedo') {
      u4k.uShoreTex.value = tex;
      u4k.uHasShore.value = 1.0;
    } else if (key === 'meadowNormal') {
      u4k.uMeadowNormalTex.value = tex;
      u4k.uHasMeadowNormal.value = 1.0;
    } else if (key === 'savannaNormal') {
      u4k.uSavannaNormalTex.value = tex;
      u4k.uHasSavannaNormal.value = 1.0;
    } else if (key === 'tundraNormal') {
      u4k.uTundraNormalTex.value = tex;
      u4k.uHasTundraNormal.value = 1.0;
    } else if (key === 'rockNormal') {
      u4k.uRockNormalTex.value = tex;
      u4k.uHasRockNormal.value = 1.0;
    }
  }

  chunkKey(cx, cz) {
    return `${cx},${cz}`;
  }

  update(playerX, playerZ, maxBuildsPerFrame = 3) {
    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);

    if (pcx !== this.lastPlayerChunkX || pcz !== this.lastPlayerChunkZ) {
      this.lastPlayerChunkX = pcx;
      this.lastPlayerChunkZ = pcz;

      // Determine desired chunks
      const desired = [];
      for (let dz = -VIEW_RADIUS_CHUNKS; dz <= VIEW_RADIUS_CHUNKS; dz++) {
        for (let dx = -VIEW_RADIUS_CHUNKS; dx <= VIEW_RADIUS_CHUNKS; dx++) {
          const cx = pcx + dx;
          const cz = pcz + dz;
          const distSq = dx * dx + dz * dz;
          if (distSq <= (VIEW_RADIUS_CHUNKS + 0.6) * (VIEW_RADIUS_CHUNKS + 0.6)) {
            const key = this.chunkKey(cx, cz);
            if (!this.chunks.has(key)) {
              desired.push({ cx, cz, key, distSq });
            }
          }
        }
      }

      // Build closest chunks first
      desired.sort((a, b) => a.distSq - b.distSq);
      this.pendingQueue = desired;

      // Unload chunks far from player
      const unloadRadiusSq = (VIEW_RADIUS_CHUNKS + 2.2) * (VIEW_RADIUS_CHUNKS + 2.2);
      for (const [key, chunk] of this.chunks.entries()) {
        const dx = chunk.cx - pcx;
        const dz = chunk.cz - pcz;
        if (dx * dx + dz * dz > unloadRadiusSq) {
          this.scene.remove(chunk.mesh);
          chunk.geometry.dispose();
          if (this.onChunkUnloaded) this.onChunkUnloaded(chunk.cx, chunk.cz);
          this.chunks.delete(key);
        }
      }
    }

    // Stream in up to maxBuildsPerFrame chunks per frame
    let built = 0;
    while (built < maxBuildsPerFrame && this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift();
      if (this.chunks.has(next.key)) continue;
      this.buildChunk(next.cx, next.cz, next.key);
      built++;
    }
  }

  prewarmAround(playerX, playerZ, radiusChunks = 2) {
    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);
    for (let dz = -radiusChunks; dz <= radiusChunks; dz++) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = this.chunkKey(cx, cz);
        if (!this.chunks.has(key)) {
          this.buildChunk(cx, cz, key);
        }
      }
    }
  }

  buildChunk(cx, cz, key) {
    const geom = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, CHUNK_SEGMENTS, CHUNK_SEGMENTS);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const norm = geom.attributes.normal;
    const worldOffsetX = cx * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    const worldOffsetZ = cz * CHUNK_SIZE + CHUNK_SIZE * 0.5;

    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = lx + worldOffsetX;
      const wz = lz + worldOffsetZ;
      const h = getTerrainHeight(wx, wz);
      pos.setY(i, h);
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;

      // Analytical terrain normal ensures seamless lighting across chunk borders
      const n = getTerrainNormal(wx, wz);
      norm.setXYZ(i, n.x, n.y, n.z);
    }

    pos.needsUpdate = true;
    norm.needsUpdate = true;
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, this.material);
    mesh.position.set(worldOffsetX, 0, worldOffsetZ);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();

    this.scene.add(mesh);

    const chunkRecord = { cx, cz, key, mesh, geometry: geom, minY, maxY };
    this.chunks.set(key, chunkRecord);

    if (this.onChunkLoaded) {
      this.onChunkLoaded(cx, cz, minY, maxY);
    }
  }

  getActiveChunkCount() {
    return this.chunks.size;
  }
}
