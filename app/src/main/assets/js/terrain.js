import * as THREE from 'three';
import { getTerrainHeight, getTerrainNormal } from './noise.js';

export const CHUNK_SIZE = 160;
export const CHUNK_SEGMENTS = 48;
export const VIEW_RADIUS_CHUNKS = 5; // 11x11 active chunks (~1.76km visible window, streaming seamlessly across 4.4km+)

/**
 * Custom PBR Terrain Material with height/slope biome blending and
 * procedural screen-space bump/normal perturbation for crisp up-close detail.
 */
export function createTerrainMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.95,
  });

  mat.onBeforeCompile = (shader) => {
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
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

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

        // 1. Lush emerald moss & sunlit meadow grass
        vec3 deepMoss = vec3(0.09, 0.25, 0.13);
        vec3 emeraldGrass = vec3(0.18, 0.40, 0.16);
        vec3 sunlitOlive = vec3(0.36, 0.44, 0.15);
        vec3 grassCol = mix(deepMoss, emeraldGrass, smoothstep(0.25, 0.72, macroPatch));
        grassCol = mix(grassCol, sunlitOlive, smoothstep(0.55, 0.92, midPatch) * 0.55);
        grassCol *= (0.85 + 0.30 * microGrain);

        // 2. Wet pebbles & damp shoreline sand around y ≈ 0
        float pebbles = pebblePattern(vWorldPos.xz * 2.6);
        vec3 sandCol = vec3(0.45, 0.38, 0.27);
        vec3 pebbleCol = mix(vec3(0.22, 0.21, 0.19), vec3(0.38, 0.35, 0.31), hash21(floor(vWorldPos.xz * 2.6)));
        vec3 shoreCol = mix(sandCol, pebbleCol, smoothstep(0.15, 0.75, pebbles));
        // Darken wet zone near and below water surface
        float wetness = 1.0 - smoothstep(-0.4, 1.15, h);
        shoreCol *= mix(1.0, 0.48, wetness);

        // 3. Rugged granite & slate rock cliffs on steep slopes
        float strata = sin(vWorldPos.y * 0.85 + fbmTerrain(vWorldPos.xz * 0.15) * 4.0) * 0.5 + 0.5;
        vec3 darkSlate = vec3(0.18, 0.18, 0.19);
        vec3 warmGranite = vec3(0.36, 0.33, 0.30);
        vec3 rockCol = mix(darkSlate, warmGranite, strata * 0.65 + midPatch * 0.35);
        rockCol *= (0.82 + 0.36 * fbmTerrain(vWorldPos.xz * 1.1 + vWorldPos.y * 0.3));

        // 4. High alpine stone & highland frost on towering peaks
        vec3 alpineCol = vec3(0.64, 0.68, 0.72);
        float alpineMask = smoothstep(74.0, 112.0, h) * (1.0 - smoothstep(0.35, 0.72, slope));

        // Blend shoreline -> grass -> rock cliffs -> alpine peaks
        float shoreBlend = 1.0 - smoothstep(0.8, 2.8, h);
        float rockBlend = smoothstep(0.20, 0.45, slope);

        vec3 terrainColor = mix(grassCol, shoreCol, shoreBlend);
        terrainColor = mix(terrainColor, rockCol, rockBlend);
        terrainColor = mix(terrainColor, alpineCol, alpineMask * 0.78);

        diffuseColor.rgb *= terrainColor;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rSlope = 1.0 - clamp(normalize(vWorldNormal).y, 0.0, 1.0);
        float rWetness = 1.0 - smoothstep(-0.3, 0.95, vWorldPos.y);
        float rRock = smoothstep(0.22, 0.46, rSlope);
        roughnessFactor = mix(0.88, 0.72, rRock);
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
          if (abs(det) > 1e-6) {
            float distFade = 1.0 - smoothstep(28.0, 125.0, length(vViewPosition));
            float bumpScale = mix(0.22, 0.48, smoothstep(0.18, 0.5, bSlope)) * distFade;
            vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
            vec3 nCand = abs(det) * normal - bumpScale * surfGrad;
            float nLen = length(nCand);
            if (nLen > 1e-5) normal = nCand / nLen;
          }
        }`
      );
  };

  mat.customProgramCacheKey = () => 'elderwild-pbr-terrain-v1';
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
