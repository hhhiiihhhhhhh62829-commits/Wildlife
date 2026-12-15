import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHUNK_SIZE } from './terrain.js';
import {
  createSeededRng,
  getTerrainHeight,
  getTerrainNormal,
  getBiomeWeights,
} from './noise.js';
import {
  MESHY_URLS,
  loadMeshyScript,
  instantiateMeshyEngine,
  invokeMeshyBuilder,
} from './meshyAdapter.js';

const MAX_INTERACTORS = 12; // Player + roaming/combat creatures
const BIOME_PARTICLE_COUNT = 320;

const FRUIT_REWARDS = {
  apple: { label: 'Crisp Apple', stamina: 28, hp: 18, buffSec: 10 },
  sunberry: { label: 'Glowing Sunberry', stamina: 40, hp: 24, buffSec: 14 },
  moon_mushroom: { label: 'Moon-Mushroom', stamina: 50, hp: 32, buffSec: 16 },
};

function createCanvasTex(size, drawFn, repeatX = 1, repeatY = 1, isColor = true) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class WorldPropsManager {
  constructor(scene) {
    this.scene = scene;
    this.chunkProps = new Map();
    this.chunkGrass = new Map();
    this.chunkColliders = new Map();
    this.loadedChunkCoords = new Map(); // key -> { cx, cz }
    this.grassQueue = [];
    this.lastGrassChunkX = Number.NaN;
    this.lastGrassChunkZ = Number.NaN;

    this.grassRadiusChunks = 2;
    this.grassDensityMultiplier = 1.0;

    this.sunshards = new Map();
    this.collectedIds = new Set();

    // Forageable trees, berry bushes, moon-mushrooms & active rigid-body fallen fruits
    this.forageNodes = new Map();
    this.dynamicFruits = [];
    this.foragedCount = 0;

    // Shared shader uniforms for wind & dynamic player/animal grass bending
    this.grassTimeUniform = { value: 0 };
    this.interactors = Array.from({ length: MAX_INTERACTORS }, () => new THREE.Vector4(0, -999, 0, 0));
    this.interactorsUniform = { value: this.interactors };

    // External MeshyNatureEngine integration handle
    this.meshyNature = null;

    this.initSharedAssets();
    this.initBiomeAtmosphereParticles();
    this.loadMeshyNatureEngine();
  }

  setQualityProfile(profile) {
    const nextRadius = profile.grassRadius ?? 2;
    const nextDensity = profile.grassDensity ?? 1.0;
    if (nextRadius !== this.grassRadiusChunks || Math.abs(nextDensity - this.grassDensityMultiplier) > 0.1) {
      this.grassRadiusChunks = nextRadius;
      this.grassDensityMultiplier = nextDensity;
      this.lastGrassChunkX = Number.NaN;
      this.lastGrassChunkZ = Number.NaN;
    }
  }

  async loadMeshyNatureEngine() {
    try {
      const [loadedNature, loadedGfx] = await Promise.all([
        loadMeshyScript('meshy-nature-engine', MESHY_URLS.nature, [
          'MeshyNatureEngine',
          'NatureEngine',
          'MeshyNature',
        ]),
        loadMeshyScript('meshy-graphics', MESHY_URLS.graphics, ['MeshyGraphics']),
      ]);

      const Gfx = loadedGfx ? (loadedGfx.exportValue || loadedGfx.module?.MeshyGraphics) : null;
      if (Gfx && typeof Gfx.createBarkTextures === 'function') {
        try {
          const barkTex = Gfx.createBarkTextures(1024);
          if (barkTex?.map && barkTex?.bumpMap && this.trunkMat && !this.trunkMat._has4kAlbedo) {
            this.trunkMat.map = barkTex.map;
            this.trunkMat.bumpMap = barkTex.bumpMap;
            this.trunkMat.bumpScale = 0.065;
            this.trunkMat.needsUpdate = true;
          }
        } catch (_) {}
      }

      if (!loadedNature) return;
      const Engine = loadedNature.exportValue || loadedNature.module?.MeshyNatureEngine;
      if (!Engine) return;

      // Pass a detached staging Group so addProceduralTree does not drop meshes at world origin
      const stagingScene = new THREE.Group();
      let engine = null;
      if (typeof Engine === 'function') {
        try {
          engine = new Engine(stagingScene);
        } catch (_) {
          engine = await instantiateMeshyEngine(
            loadedNature,
            [[stagingScene], [{ THREE, scene: stagingScene }], []],
            ['init', 'setup']
          );
        }
      }
      if (!engine) return;
      this.meshyNature = engine;

      let upgraded = false;
      if (typeof engine.addProceduralTree === 'function') {
        const treeConfigs = [
          {
            kind: 'oak',
            options: {
              position: new THREE.Vector3(0, 0, 0),
              height: 6.8,
              trunkRadius: 0.36,
              leafColor: 0x356926,
              leafHighlight: 0xa4d66b,
              seed: 17,
            },
          },
          {
            kind: 'willow',
            options: {
              position: new THREE.Vector3(0, 0, 0),
              height: 6.0,
              trunkRadius: 0.30,
              leafColor: 0x3f752d,
              leafHighlight: 0xbce278,
              seed: 43,
            },
          },
          {
            kind: 'pine',
            options: {
              position: new THREE.Vector3(0, 0, 0),
              height: 9.4,
              trunkRadius: 0.31,
              leafColor: 0x244f27,
              leafHighlight: 0x6ea34a,
              seed: 71,
            },
          },
          {
            kind: 'acacia',
            options: {
              position: new THREE.Vector3(0, 0, 0),
              height: 6.2,
              trunkRadius: 0.29,
              leafColor: 0x526122,
              leafHighlight: 0xb8bd46,
              seed: 109,
            },
          },
          {
            kind: 'sakura',
            options: {
              position: new THREE.Vector3(0, 0, 0),
              height: 6.5,
              trunkRadius: 0.31,
              leafColor: 0xe277a0,
              leafHighlight: 0xffd7e6,
              seed: 149,
            },
          },
          {
            kind: 'maple',
            options: {
              position: new THREE.Vector3(0, 0, 0),
              height: 6.6,
              trunkRadius: 0.33,
              leafColor: 0xa82a1a,
              leafHighlight: 0xf08c2e,
              seed: 193,
            },
          },
        ];

        for (const cfg of treeConfigs) {
          try {
            const treeGroup = engine.addProceduralTree(cfg.options);
            if (treeGroup && treeGroup.isObject3D) {
              treeGroup.position.set(0, 0, 0);
              if (this.applyMeshyTreeAsset(treeGroup, cfg.kind)) {
                upgraded = true;
              }
            }
          } catch (_) {
            // Continue gracefully
          }
        }
      } else {
        const upgradeAsset = async (typeCandidates, methodNames, spec) => {
          for (const t of typeCandidates) {
            const hit = await invokeMeshyBuilder(engine, methodNames, { ...spec, type: t, preset: t, THREE });
            if (hit && hit.obj) return hit.obj;
          }
          return null;
        };
        const [pineObj, oakObj, willowObj] = await Promise.all([
          upgradeAsset(['pine', 'pineTree', 'conifer'], ['createPineTree', 'createTree'], { height: 11 }),
          upgradeAsset(['oak', 'oakTree', 'deciduous'], ['createOakTree', 'createTree'], { height: 8.5 }),
          upgradeAsset(['willow', 'weepingWillow'], ['createWillowTree', 'createTree'], { height: 7.5 }),
        ]);
        if (pineObj && this.applyMeshyTreeAsset(pineObj, 'pine')) upgraded = true;
        if (oakObj && this.applyMeshyTreeAsset(oakObj, 'oak')) upgraded = true;
        if (willowObj && this.applyMeshyTreeAsset(willowObj, 'willow')) upgraded = true;
      }

      if (upgraded) {
        this.rebuildLoadedChunkNature();
      }
    } catch (_) {
      // Keep enhanced procedural organic nature assets cleanly
    }
  }

  splitMeshyObjectByMaterialRole(obj) {
    obj.updateMatrixWorld(true);
    const trunkGeos = [];
    const crownGeos = [];
    let trunkMat = null;
    let crownMat = null;
    const instMat = new THREE.Matrix4();
    const scaleMat = new THREE.Matrix4().makeScale(1.62, 1.62, 1.62);
    const instCol = new THREE.Color(0x66993b);

    obj.traverse((child) => {
      if (child.isInstancedMesh && child.geometry) {
        const baseG = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
        const step = 1;
        for (let i = 0; i < child.count; i += step) {
          child.getMatrixAt(i, instMat);
          const g = baseG.clone();
          g.applyMatrix4(scaleMat);
          g.applyMatrix4(instMat);
          g.applyMatrix4(child.matrixWorld);
          if (child.instanceColor) {
            child.getColorAt(i, instCol);
          } else {
            instCol.setHex(0xffffff);
          }
          const vCount = g.attributes.position.count;
          const colors = new Float32Array(vCount * 3);
          for (let v = 0; v < vCount; v++) {
            colors[v * 3] = instCol.r;
            colors[v * 3 + 1] = instCol.g;
            colors[v * 3 + 2] = instCol.b;
          }
          g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          crownGeos.push(g);
        }
        baseG.dispose();
        if (!crownMat && child.material) crownMat = child.material;
        return;
      }

      if (!child.isMesh || !child.geometry) return;
      const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
      g.applyMatrix4(child.matrixWorld);
      const name = (child.name || '').toLowerCase();
      const matColor = child.material && child.material.color ? child.material.color : null;
      const isGreenish = matColor ? matColor.g > matColor.r * 1.05 && matColor.g > matColor.b * 1.05 : false;
      const isCrown = /(leaf|leaves|foliage|crown|canopy|needle|frond|bush|blossom)/.test(name) || isGreenish;

      if (isCrown) {
        if (!g.attributes.color) {
          const vCount = g.attributes.position.count;
          const colors = new Float32Array(vCount * 3).fill(1.0);
          g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        }
        crownGeos.push(g);
        if (!crownMat && child.material) crownMat = child.material;
      } else {
        if (g.attributes.color) g.deleteAttribute('color');
        trunkGeos.push(g);
        if (!trunkMat && child.material) trunkMat = child.material;
      }
    });

    const mergeSafe = (geos) => {
      if (geos.length === 0) return null;
      if (geos.length === 1) return geos[0];
      const needsColor = geos.some((g) => Boolean(g.attributes.color));
      const allowed = new Set(needsColor ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv']);
      for (const g of geos) {
        for (const key of Object.keys(g.attributes)) {
          if (!allowed.has(key)) g.deleteAttribute(key);
        }
        const vCount = g.attributes.position ? g.attributes.position.count : 0;
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv && vCount > 0) {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
        }
        if (needsColor && !g.attributes.color && vCount > 0) {
          const cols = new Float32Array(vCount * 3);
          cols.fill(1.0);
          g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        }
      }
      try {
        return mergeGeometries(geos, false) || geos[0];
      } catch (_) {
        return geos[0];
      }
    };

    return {
      trunkGeo: mergeSafe(trunkGeos),
      crownGeo: mergeSafe(crownGeos),
      trunkMat,
      crownMat,
    };
  }

  applyMeshyTreeAsset(obj, kind) {
    const { trunkGeo, crownGeo, trunkMat } = this.splitMeshyObjectByMaterialRole(obj);
    if (!trunkGeo && !crownGeo) return false;

    if (trunkMat && trunkMat.map && this.trunkMat && !this.trunkMat._has4kAlbedo) {
      this.trunkMat.map = trunkMat.map;
      if (trunkMat.bumpMap && !this.trunkMat._has4kNormal) this.trunkMat.bumpMap = trunkMat.bumpMap;
      this.trunkMat.needsUpdate = true;
    }

    if (kind === 'pine') {
      if (trunkGeo) this.pineTrunkGeo = trunkGeo;
      if (crownGeo) this.pineCrownGeo = crownGeo;
      return true;
    }
    if (kind === 'oak') {
      if (trunkGeo) this.oakTrunkGeo = trunkGeo;
      if (crownGeo) this.oakCrownGeo = crownGeo;
      return true;
    }
    if (kind === 'willow') {
      if (trunkGeo) this.willowTrunkGeo = trunkGeo;
      if (crownGeo) this.willowCrownGeo = crownGeo;
      return true;
    }
    if (kind === 'acacia') {
      if (trunkGeo) {
        trunkGeo.scale(1.15, 1.05, 1.15);
        this.acaciaTrunkGeo = trunkGeo;
      }
      if (crownGeo) {
        // Wide flat-topped savanna umbrella canopy
        crownGeo.scale(1.62, 0.52, 1.62);
        crownGeo.translate(0, 2.55, 0);
        this.acaciaCrownGeo = crownGeo;
      }
      return true;
    }
    if (kind === 'sakura') {
      if (trunkGeo) {
        trunkGeo.scale(1.06, 1.0, 1.06);
        this.sakuraTrunkGeo = trunkGeo;
      }
      if (crownGeo) {
        crownGeo.scale(1.24, 0.88, 1.24);
        crownGeo.translate(0, 0.55, 0);
        this.sakuraCrownGeo = crownGeo;
      }
      return true;
    }
    if (kind === 'maple') {
      if (trunkGeo) this.mapleTrunkGeo = trunkGeo;
      if (crownGeo) this.mapleCrownGeo = crownGeo;
      return true;
    }
    return false;
  }

  rebuildLoadedChunkNature() {
    const coords = Array.from(this.loadedChunkCoords.values());
    for (const { cx, cz } of coords) {
      const key = `${cx},${cz}`;
      const record = this.chunkProps.get(key);
      if (record) {
        this.disposeGroupInstances(record.group);
        this.scene.remove(record.group);
        this.chunkProps.delete(key);
      }
      this.chunkColliders.delete(key);
      for (const [id, node] of this.forageNodes.entries()) {
        if (node.chunkKey === key) this.forageNodes.delete(id);
      }
      for (const [id, shard] of this.sunshards.entries()) {
        if (shard.chunkKey === key) this.sunshards.delete(id);
      }
      this.onChunkLoaded(cx, cz);
    }
    this.lastGrassChunkX = Number.NaN;
    this.lastGrassChunkZ = Number.NaN;
  }

  buildProceduralTextures() {
    this.barkMap = createCanvasTex(256, (ctx, s) => {
      ctx.fillStyle = '#473020';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 160; i++) {
        const x = Math.random() * s;
        const w = 2 + Math.random() * 6;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(24, 15, 10, 0.55)' : 'rgba(98, 72, 48, 0.35)';
        ctx.fillRect(x, 0, w, s);
      }
      for (let i = 0; i < 36; i++) {
        const x = Math.random() * s;
        const y = s * 0.45 + Math.random() * s * 0.55;
        ctx.fillStyle = 'rgba(42, 78, 34, 0.34)';
        ctx.beginPath();
        ctx.ellipse(x, y, 5 + Math.random() * 8, 12 + Math.random() * 24, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 2, 3, true);

    // Organic Foliage Sprig Alpha-Tested Texture
    this.foliageSprigTex = createCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      const cx = s * 0.5;
      const cy = s * 0.52;
      ctx.strokeStyle = '#3d2a1b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx, s * 0.94);
      ctx.lineTo(cx, s * 0.18);
      ctx.stroke();

      for (let i = 0; i < 64; i++) {
        const ang = (i / 64) * Math.PI * 2 + (i % 5) * 0.3;
        const rad = Math.pow((i * 19 % 100) / 100, 0.55) * (s * 0.39);
        const lx = cx + Math.cos(ang) * rad;
        const ly = cy + Math.sin(ang) * rad * 0.92;
        const r = 13 + (i % 7) * 2.5;
        const shade = 0.78 + ((i * 23) % 100) / 260;
        const gCol = Math.min(255, Math.round(150 * shade));
        const rCol = Math.min(255, Math.round(95 * shade));
        const bCol = Math.min(255, Math.round(70 * shade));
        ctx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
        ctx.beginPath();
        ctx.ellipse(lx, ly, r, r * 0.72, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 1, 1, true);

    // Delicate 5-Petal Cherry Blossom Sprig Alpha-Tested Texture
    this.sakuraSprigTex = createCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      const cx = s * 0.5;
      const cy = s * 0.52;
      ctx.strokeStyle = '#3e2729';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(cx, s * 0.94);
      ctx.lineTo(cx, s * 0.20);
      ctx.stroke();

      for (let i = 0; i < 58; i++) {
        const ang = (i / 58) * Math.PI * 2 + (i % 5) * 0.35;
        const rad = Math.pow((i * 29 % 100) / 100, 0.55) * (s * 0.39);
        const lx = cx + Math.cos(ang) * rad;
        const ly = cy + Math.sin(ang) * rad * 0.92;
        const r = 13 + (i % 6) * 2.5;
        const tint = (i % 3 === 0) ? 'rgb(255, 224, 236)' : (i % 2 === 0) ? 'rgb(250, 178, 206)' : 'rgb(235, 134, 174)';
        ctx.fillStyle = tint;
        ctx.beginPath();
        ctx.ellipse(lx, ly, r, r * 0.78, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 1, 1, true);

    // Craggy Granite + Lichen Rock Texture
    this.rockTex = createCanvasTex(256, (ctx, s) => {
      ctx.fillStyle = '#6b675f';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 320; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const r = 2 + Math.random() * 14;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(38, 36, 33, 0.25)' : 'rgba(145, 140, 130, 0.22)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 2, 2, true);

    // Soft radial sprite for drifting petals, snow, pollen
    this.particleSpriteTex = createCanvasTex(64, (ctx, s) => {
      const c = s * 0.5;
      const g = ctx.createRadialGradient(c, c, 2, c, c, c);
      g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.72)');
      g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    }, 1, 1, true);
  }

  buildOrganicCanopyCards(cardSpecs, topColor, bottomColor) {
    const geos = [];
    for (const spec of cardSpecs) {
      const p = new THREE.PlaneGeometry(spec.w, spec.h, 2, 2);
      const pos = p.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const edge = Math.abs(vx) / (spec.w * 0.5);
        pos.setZ(i, -edge * edge * 0.22 * spec.h);
        const t = THREE.MathUtils.clamp((vy / spec.h) + 0.5, 0, 1);
        const c = new THREE.Color().copy(bottomColor).lerp(topColor, t);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      p.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      p.computeVertexNormals();
      p.rotateX(spec.rx || 0);
      p.rotateY(spec.ry || 0);
      p.rotateZ(spec.rz || 0);
      p.translate(spec.x, spec.y, spec.z);
      geos.push(p);
    }
    return mergeGeometries(geos, false);
  }

  initSharedAssets() {
    this.buildProceduralTextures();

    const dummy4k = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    dummy4k.wrapS = THREE.RepeatWrapping;
    dummy4k.wrapT = THREE.RepeatWrapping;
    dummy4k.needsUpdate = true;

    this.leaf4kUniforms = {
      uLeaf4kMap: { value: dummy4k },
      uHasLeaf4k: { value: 0.0 },
    };
    this.sakura4kUniforms = {
      uSakura4kMap: { value: dummy4k },
      uHasSakura4k: { value: 0.0 },
    };
    this.grass4kUniforms = {
      uGrass4kMap: { value: dummy4k },
      uHasGrass4k: { value: 0.0 },
    };

    // 1. Bark PBR Materials (Oak/Pine/Willow, Acacia Savanna, Sakura Cherry)
    this.trunkMat = new THREE.MeshStandardMaterial({
      map: this.barkMap,
      bumpMap: this.barkMap,
      bumpScale: 0.08,
      color: 0xc2a892,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.acaciaTrunkMat = new THREE.MeshStandardMaterial({
      map: this.barkMap,
      bumpMap: this.barkMap,
      bumpScale: 0.09,
      color: 0xbda68b,
      roughness: 0.94,
      metalness: 0.02,
    });
    this.sakuraTrunkMat = new THREE.MeshStandardMaterial({
      map: this.barkMap,
      bumpMap: this.barkMap,
      bumpScale: 0.06,
      color: 0x7a595c,
      roughness: 0.80,
      metalness: 0.04,
    });

    // Organic alpha-tested wind-swaying Foliage Canopy Material
    const makeFoliageMat = (tintHex, key, useSakuraUniform = false) => {
      const mat = new THREE.MeshStandardMaterial({
        map: useSakuraUniform ? this.sakuraSprigTex : this.foliageSprigTex,
        alphaTest: 0.34,
        color: tintHex,
        vertexColors: true,
        roughness: 0.74,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = this.grassTimeUniform;
        shader.uniforms.uLeaf4kMap = useSakuraUniform
          ? this.sakura4kUniforms.uSakura4kMap
          : this.leaf4kUniforms.uLeaf4kMap;
        shader.uniforms.uHasLeaf4k = useSakuraUniform
          ? this.sakura4kUniforms.uHasSakura4k
          : this.leaf4kUniforms.uHasLeaf4k;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vLeaf4kUv;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vLeaf4kUv = uv;
            float hFrac = clamp((position.y - 2.0) / 7.5, 0.0, 1.0);
            float breeze = sin(uTime * 1.45 + position.x * 0.7 + position.z * 0.6);
            transformed.x += breeze * 0.14 * hFrac;
            transformed.z += cos(uTime * 1.2 + position.x * 0.5) * 0.10 * hFrac;`
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D uLeaf4kMap;
            uniform float uHasLeaf4k;
            varying vec2 vLeaf4kUv;`
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            if (uHasLeaf4k > 0.5) {
              vec3 leafTex = texture2D(uLeaf4kMap, vLeaf4kUv * 2.0).rgb;
              diffuseColor.rgb *= mix(vec3(1.0), leafTex * 1.32, 0.62);
            }`
          );
      };
      mat.customProgramCacheKey = () => `${key}-4k`;
      return mat;
    };

    // Tree 1: Pine + Tundra Snow Pine
    const pineTrunkMain = new THREE.CylinderGeometry(0.14, 0.48, 8.8, 10);
    pineTrunkMain.translate(0, 4.3, 0);
    const pineRootFlare = new THREE.CylinderGeometry(0.36, 0.64, 1.1, 10);
    pineRootFlare.translate(0, 0.5, 0);
    this.pineTrunkGeo = mergeGeometries([pineTrunkMain, pineRootFlare], false);

    const pineCards = [];
    const tiers = [
      { y: 3.4, r: 1.35, w: 3.3, h: 2.3, n: 6, tilt: 0.78 },
      { y: 5.1, r: 1.05, w: 2.8, h: 2.1, n: 5, tilt: 0.74 },
      { y: 6.7, r: 0.75, w: 2.3, h: 1.9, n: 4, tilt: 0.68 },
      { y: 8.2, r: 0.42, w: 1.7, h: 1.6, n: 4, tilt: 0.55 },
      { y: 9.4, r: 0.0, w: 1.25, h: 1.7, n: 2, tilt: 0.0 },
    ];
    for (const tier of tiers) {
      for (let i = 0; i < tier.n; i++) {
        const a = (i / tier.n) * Math.PI * 2 + tier.y * 0.4;
        pineCards.push({
          x: Math.cos(a) * tier.r,
          y: tier.y,
          z: Math.sin(a) * tier.r,
          w: tier.w,
          h: tier.h,
          rx: tier.tilt,
          ry: a + Math.PI * 0.5,
        });
      }
    }
    this.pineCrownGeo = this.buildOrganicCanopyCards(
      pineCards,
      new THREE.Color(0x8cd173),
      new THREE.Color(0x28542a)
    );
    this.pineCrownMat = makeFoliageMat(0x88bf7c, 'elderwild-pine-boughs-v3', false);
    this.snowPineCrownMat = makeFoliageMat(0xd4ebef, 'elderwild-snowpine-boughs-v3', false);

    // Tree 2: Ancient Gnarled Oak
    const oakMain = new THREE.CylinderGeometry(0.28, 0.66, 4.4, 12);
    oakMain.translate(0, 2.1, 0);
    const oakB1 = new THREE.CylinderGeometry(0.11, 0.24, 2.6, 8);
    oakB1.rotateZ(0.62);
    oakB1.translate(-0.85, 3.85, 0.18);
    const oakB2 = new THREE.CylinderGeometry(0.11, 0.23, 2.5, 8);
    oakB2.rotateZ(-0.56);
    oakB2.translate(0.82, 3.75, -0.22);
    const oakB3 = new THREE.CylinderGeometry(0.10, 0.20, 2.2, 8);
    oakB3.rotateX(0.55);
    oakB3.translate(0.1, 3.9, 0.72);
    this.oakTrunkGeo = mergeGeometries([oakMain, oakB1, oakB2, oakB3], false);

    const oakCards = [];
    const oakCenters = [
      [0, 5.6, 0, 3.6],
      [-1.55, 4.9, 0.55, 2.7],
      [1.45, 5.05, -0.45, 2.7],
      [0.25, 5.15, 1.35, 2.5],
      [-0.3, 6.2, -0.75, 2.5],
    ];
    for (const [ox, oy, oz, sz] of oakCenters) {
      oakCards.push({ x: ox, y: oy, z: oz, w: sz, h: sz * 0.85, rx: 0.2, ry: 0.2 });
      oakCards.push({ x: ox, y: oy, z: oz, w: sz, h: sz * 0.85, rx: -0.2, ry: 1.75 });
      oakCards.push({ x: ox, y: oy + 0.35, z: oz, w: sz * 0.92, h: sz * 0.92, rx: Math.PI * 0.45, ry: 0.6 });
    }
    this.oakCrownGeo = this.buildOrganicCanopyCards(
      oakCards,
      new THREE.Color(0xb8dc6e),
      new THREE.Color(0x3a6e2c)
    );
    this.oakCrownMat = makeFoliageMat(0x9bc76e, 'elderwild-oak-canopy-v3', false);

    // Tree 3: Shoreline Weeping Willow
    const willowTrunk = new THREE.CylinderGeometry(0.22, 0.54, 4.2, 10);
    willowTrunk.rotateZ(0.14);
    willowTrunk.translate(0.15, 2.0, 0);
    const willowBranch = new THREE.CylinderGeometry(0.11, 0.2, 2.2, 8);
    willowBranch.rotateZ(-0.48);
    willowBranch.translate(0.85, 3.85, 0.2);
    this.willowTrunkGeo = mergeGeometries([willowTrunk, willowBranch], false);

    const willowCards = [
      { x: 0.45, y: 4.5, z: 0, w: 4.2, h: 3.4, rx: 1.35, ry: 0.2 },
      { x: 0.45, y: 4.5, z: 0, w: 4.2, h: 3.4, rx: 1.35, ry: 1.8 },
    ];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = 1.95;
      willowCards.push({
        x: 0.45 + Math.cos(a) * r,
        y: 2.75,
        z: Math.sin(a) * r,
        w: 1.25,
        h: 3.3,
        rx: 0.08,
        ry: a,
      });
    }
    this.willowCrownGeo = this.buildOrganicCanopyCards(
      willowCards,
      new THREE.Color(0xbce278),
      new THREE.Color(0x477d34)
    );
    this.willowCrownMat = makeFoliageMat(0x9fd174, 'elderwild-willow-v3', false);

    // Tree 4: Savanna Flat-Topped Umbrella Acacia
    const acaciaMain = new THREE.CylinderGeometry(0.18, 0.45, 5.2, 10);
    acaciaMain.translate(0, 2.5, 0);
    const acB1 = new THREE.CylinderGeometry(0.08, 0.17, 2.9, 8);
    acB1.rotateZ(0.82);
    acB1.translate(-1.1, 4.9, 0.2);
    const acB2 = new THREE.CylinderGeometry(0.08, 0.17, 2.9, 8);
    acB2.rotateZ(-0.80);
    acB2.translate(1.1, 4.9, -0.2);
    this.acaciaTrunkGeo = mergeGeometries([acaciaMain, acB1, acB2], false);

    const acaciaCards = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const r = i === 0 ? 0 : 2.15;
      acaciaCards.push({
        x: Math.cos(a) * r,
        y: 5.8 + (i % 2) * 0.22,
        z: Math.sin(a) * r,
        w: 4.1,
        h: 3.6,
        rx: Math.PI * 0.48,
        ry: a,
      });
      acaciaCards.push({
        x: Math.cos(a) * r,
        y: 5.7,
        z: Math.sin(a) * r,
        w: 3.2,
        h: 1.4,
        rx: 0.15,
        ry: a + 0.5,
      });
    }
    this.acaciaCrownGeo = this.buildOrganicCanopyCards(
      acaciaCards,
      new THREE.Color(0xb8c448),
      new THREE.Color(0x4f5c1e)
    );
    this.acaciaCrownMat = makeFoliageMat(0xadb84e, 'elderwild-acacia-v3', false);

    // Tree 5: Sakura Cherry Blossom Tree
    this.sakuraTrunkGeo = this.oakTrunkGeo.clone();
    this.sakuraCrownGeo = this.buildOrganicCanopyCards(
      oakCards,
      new THREE.Color(0xffe0eb),
      new THREE.Color(0xe4749d)
    );
    this.sakuraCrownMat = makeFoliageMat(0xffd2e2, 'elderwild-sakura-v3', true);

    // Tree 6: Autumn Crimson Maple
    this.mapleTrunkGeo = this.oakTrunkGeo.clone();
    this.mapleCrownGeo = this.buildOrganicCanopyCards(
      oakCards,
      new THREE.Color(0xff9c38),
      new THREE.Color(0x9e2116)
    );
    this.mapleCrownMat = makeFoliageMat(0xf06d3c, 'elderwild-maple-v3', false);

    // 4. High-Poly Stratified Boulders (Icosahedron sub=4 -> 2,562 verts sculpted granite/sandstone/ice)
    this.rockGeo = new THREE.IcosahedronGeometry(1.5, 4);
    const rPos = this.rockGeo.attributes.position;
    const rColors = new Float32Array(rPos.count * 3);
    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const strata =
        0.82 +
        0.18 * Math.sin(vx * 3.1 + vy * 2.4 + vz * 1.9) +
        0.09 * Math.cos(vz * 5.2 - vx * 4.1) +
        0.04 * Math.sin(vy * 8.5 + vx * 6.0);
      const nx = vx * strata;
      const ny = vy * strata * 0.72;
      const nz = vz * strata;
      rPos.setXYZ(i, nx, ny, nz);

      const mossAmt = THREE.MathUtils.smoothstep(ny, 0.1, 0.72);
      rColors[i * 3] = THREE.MathUtils.lerp(0.50, 0.30, mossAmt);
      rColors[i * 3 + 1] = THREE.MathUtils.lerp(0.48, 0.52, mossAmt);
      rColors[i * 3 + 2] = THREE.MathUtils.lerp(0.44, 0.25, mossAmt);
    }
    this.rockGeo.setAttribute('color', new THREE.BufferAttribute(rColors, 3));
    this.rockGeo.computeVertexNormals();
    this.rockMat = new THREE.MeshStandardMaterial({
      map: this.rockTex,
      bumpMap: this.rockTex,
      bumpScale: 0.14,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.95,
    });

    // Savanna Sandstone Boulders & Mesas Outcrops
    this.sandstoneRockMat = new THREE.MeshStandardMaterial({
      map: this.rockTex,
      bumpMap: this.rockTex,
      bumpScale: 0.16,
      color: 0xd98b54,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.9,
    });

    // Tundra Glacial Ice Crystal Spires
    const c1 = new THREE.ConeGeometry(0.85, 3.2, 6);
    c1.translate(0, 1.4, 0);
    const c2 = new THREE.ConeGeometry(0.55, 2.2, 6);
    c2.rotateZ(0.45);
    c2.translate(-0.55, 0.9, 0.3);
    const c3 = new THREE.ConeGeometry(0.48, 2.0, 6);
    c3.rotateZ(-0.42);
    c3.rotateX(0.3);
    c3.translate(0.5, 0.85, -0.25);
    this.iceCrystalGeo = mergeGeometries([c1, c2, c3], false);
    this.iceCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0xbdeeff,
      emissive: 0x164c6b,
      emissiveIntensity: 0.28,
      roughness: 0.16,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.65,
    });

    // 5. High-Density Curved 6-Blade Tapered Grass Tuft Geometry (3 vertical segments/blade)
    this.grassGeo = this.createGrassTuftGeometry();
    this.grassMat = this.createInteractiveWindMaterial(0xffffff, 0.72, false);

    // 6. Wildflower Cluster Geometry
    this.flowerGeo = this.createWildflowerGeometry();
    this.flowerMat = this.createInteractiveWindMaterial(0xffffff, 0.60, true);

    // 7. Ancient Rune Monolith & Collectible Sunshards
    this.monolithMat = new THREE.MeshStandardMaterial({
      map: this.rockTex,
      bumpMap: this.rockTex,
      bumpScale: 0.08,
      color: 0x5c6066,
      roughness: 0.72,
      metalness: 0.14,
    });
    this.runeGlowMat = new THREE.MeshStandardMaterial({
      color: 0x46ffd6,
      emissive: 0x22e6c3,
      emissiveIntensity: 2.6,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.shardGeo = new THREE.OctahedronGeometry(0.62, 1);
    this.shardMat = new THREE.MeshStandardMaterial({
      color: 0xffd56b,
      emissive: 0xff9d2e,
      emissiveIntensity: 3.4,
      roughness: 0.12,
      metalness: 0.45,
    });
    this.shardRingGeo = new THREE.TorusGeometry(0.95, 0.045, 10, 32);
    this.shardRingMat = new THREE.MeshStandardMaterial({
      color: 0xffe49e,
      emissive: 0xffb84d,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0.7,
    });

    // 8. Harvestable Apple Trees, Sunberry Bushes & Luminescent Moon-Mushrooms
    const appTrunk = new THREE.CylinderGeometry(0.18, 0.42, 3.2, 10);
    appTrunk.translate(0, 1.5, 0);
    this.appleTreeTrunkGeo = appTrunk;
    this.appleTreeCrownGeo = this.buildOrganicCanopyCards(
      [
        { x: 0, y: 3.6, z: 0, w: 3.1, h: 2.5, rx: 0.2, ry: 0.1 },
        { x: 0, y: 3.6, z: 0, w: 3.1, h: 2.5, rx: -0.2, ry: 1.65 },
        { x: 0, y: 4.1, z: 0, w: 2.7, h: 2.7, rx: 1.4, ry: 0.5 },
      ],
      new THREE.Color(0x9bd162),
      new THREE.Color(0x2e6425)
    );
    this.appleTreeCrownMat = makeFoliageMat(0x88bf68, 'elderwild-apple-canopy-v3', false);

    this.appleGeo = new THREE.SphereGeometry(0.20, 12, 10);
    this.appleGeo.scale(1.0, 0.92, 1.0);
    this.appleMat = new THREE.MeshStandardMaterial({
      color: 0xe33b2d,
      emissive: 0x4a0e05,
      emissiveIntensity: 0.35,
      roughness: 0.28,
      metalness: 0.08,
    });

    this.bushGeo = this.buildOrganicCanopyCards(
      [
        { x: 0, y: 0.65, z: 0, w: 1.65, h: 1.25, rx: 0.15, ry: 0.0 },
        { x: 0, y: 0.65, z: 0, w: 1.65, h: 1.25, rx: -0.15, ry: 1.57 },
        { x: 0, y: 0.85, z: 0, w: 1.45, h: 1.45, rx: 1.45, ry: 0.4 },
      ],
      new THREE.Color(0x82bd5a),
      new THREE.Color(0x235224)
    );
    this.bushMat = makeFoliageMat(0x7fb568, 'elderwild-bush-v3', false);

    this.sunberryGeo = new THREE.SphereGeometry(0.14, 10, 8);
    this.sunberryMat = new THREE.MeshStandardMaterial({
      color: 0xffd24c,
      emissive: 0xff9918,
      emissiveIntensity: 2.8,
      roughness: 0.22,
      metalness: 0.1,
    });

    this.shroomStemGeo = new THREE.CylinderGeometry(0.055, 0.085, 0.45, 8);
    this.shroomStemGeo.translate(0, 0.22, 0);
    this.shroomStemMat = new THREE.MeshStandardMaterial({
      color: 0xd9e8e4,
      roughness: 0.7,
    });
    this.shroomCapGeo = new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
    this.shroomCapGeo.scale(1.25, 0.72, 1.25);
    this.shroomCapMat = new THREE.MeshStandardMaterial({
      color: 0x80ffec,
      emissive: 0x28f2d8,
      emissiveIntensity: 2.6,
      roughness: 0.25,
      metalness: 0.08,
    });
  }

  initBiomeAtmosphereParticles() {
    const positions = new Float32Array(BIOME_PARTICLE_COUNT * 3);
    const colors = new Float32Array(BIOME_PARTICLE_COUNT * 3);
    this.biomeParticleSeeds = new Array(BIOME_PARTICLE_COUNT);

    for (let i = 0; i < BIOME_PARTICLE_COUNT; i++) {
      const px = (Math.random() - 0.5) * 76;
      const py = 0.5 + Math.random() * 17;
      const pz = (Math.random() - 0.5) * 76;
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;
      colors[i * 3] = 1.0;
      colors[i * 3 + 1] = 0.92;
      colors[i * 3 + 2] = 0.72;
      this.biomeParticleSeeds[i] = {
        ox: px,
        oy: py,
        oz: pz,
        phase: Math.random() * Math.PI * 2,
        speed: 0.75 + Math.random() * 0.65,
      };
    }

    this.biomeParticleGeo = new THREE.BufferGeometry();
    this.biomeParticleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.biomeParticleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.biomeParticleMat = new THREE.PointsMaterial({
      map: this.particleSpriteTex,
      size: 0.42,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.biomeParticles = new THREE.Points(this.biomeParticleGeo, this.biomeParticleMat);
    this.biomeParticles.frustumCulled = false;
    this.scene.add(this.biomeParticles);
    this.lastBiomeParticleDominant = '';
  }

  createGrassTuftGeometry() {
    const blades = [];
    const bladeCount = 6;
    for (let b = 0; b < bladeCount; b++) {
      const a = (b / bladeCount) * Math.PI;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const offsetX = Math.cos(a * 2.1 + b) * 0.11;
      const offsetZ = Math.sin(a * 2.1 + b) * 0.11;
      const h = 0.78 + (b % 3) * 0.14;
      const w = 0.056;

      // 3 vertical segments per blade for smooth organic arch
      const positions = new Float32Array([
        offsetX - dx * w, 0.0, offsetZ - dz * w,
        offsetX + dx * w, 0.0, offsetZ + dz * w,

        offsetX - dx * (w * 0.78) + dz * 0.03, h * 0.34, offsetZ - dz * (w * 0.78) - dx * 0.03,
        offsetX + dx * (w * 0.78) + dz * 0.03, h * 0.34, offsetZ + dz * (w * 0.78) - dx * 0.03,

        offsetX - dx * (w * 0.45) + dz * 0.09, h * 0.68, offsetZ - dz * (w * 0.45) - dx * 0.09,
        offsetX + dx * (w * 0.45) + dz * 0.09, h * 0.68, offsetZ + dz * (w * 0.45) - dx * 0.09,

        offsetX + dz * 0.18, h, offsetZ - dx * 0.18,
      ]);
      const normals = new Float32Array([
        0, 0.9, 0.4,
        0, 0.9, 0.4,
        0, 0.92, 0.35,
        0, 0.92, 0.35,
        0, 0.96, 0.25,
        0, 0.96, 0.25,
        0, 1.0, 0.0,
      ]);
      // Neutral luminance gradient so biome instanceColor controls hue cleanly
      const colors = new Float32Array([
        0.34, 0.38, 0.30,
        0.34, 0.38, 0.30,
        0.65, 0.70, 0.60,
        0.65, 0.70, 0.60,
        0.88, 0.92, 0.84,
        0.88, 0.92, 0.84,
        1.0, 1.0, 0.98,
      ]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.setIndex([
        0, 1, 2, 1, 3, 2,
        2, 3, 4, 3, 5, 4,
        4, 5, 6,
      ]);
      blades.push(g);
    }
    return mergeGeometries(blades, false);
  }

  createWildflowerGeometry() {
    const stem = new THREE.CylinderGeometry(0.016, 0.024, 0.56, 5);
    stem.translate(0, 0.28, 0);
    const blossom = new THREE.CylinderGeometry(0.14, 0.04, 0.08, 7);
    blossom.translate(0, 0.58, 0);
    return mergeGeometries([stem, blossom], false);
  }

  createInteractiveWindMaterial(baseHex, roughness, isFlower) {
    const mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      roughness,
      metalness: 0.0,
      side: isFlower ? THREE.FrontSide : THREE.DoubleSide,
      vertexColors: !isFlower,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.grassTimeUniform;
      shader.uniforms.uInteractors = this.interactorsUniform;
      shader.uniforms.uGrass4kMap = this.grass4kUniforms.uGrass4kMap;
      shader.uniforms.uHasGrass4k = this.grass4kUniforms.uHasGrass4k;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform vec4 uInteractors[${MAX_INTERACTORS}];
          varying vec2 vGrass4kUv;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vGrass4kUv = vec2(clamp(position.x * 2.5 + 0.5, 0.0, 1.0), clamp(position.y / 0.94, 0.0, 1.0));
          #ifdef USE_INSTANCING
            vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
            float hFrac = clamp(position.y / 0.94, 0.0, 1.0);
            float bendPow = hFrac * hFrac;

            float wave1 = sin(instPos.x * 0.095 + uTime * 2.15 + instPos.z * 0.04);
            float wave2 = cos(instPos.z * 0.082 - uTime * 1.45);
            float gust = sin(instPos.x * 0.22 - instPos.z * 0.18 + uTime * 3.4) * 0.45;
            float windStrength = (wave1 * 0.55 + wave2 * 0.45 + gust + 0.35) * 0.34;
            vec3 worldDisp = vec3(windStrength * 0.85, -abs(windStrength) * 0.18, windStrength * 0.52) * bendPow;

            for (int i = 0; i < ${MAX_INTERACTORS}; i++) {
              vec4 actor = uInteractors[i];
              if (actor.w > 0.01) {
                vec2 diff = instPos.xz - actor.xz;
                float dist = length(diff);
                if (dist < actor.w && abs(instPos.y - actor.y) < 2.6) {
                  float push = 1.0 - dist / actor.w;
                  push = push * push;
                  vec2 dir = dist > 0.001 ? diff / dist : vec2(1.0, 0.0);
                  worldDisp.x += dir.x * push * 0.88 * hFrac;
                  worldDisp.z += dir.y * push * 0.88 * hFrac;
                  worldDisp.y -= push * 0.42 * hFrac;
                }
              }
            }

            mat3 instRot = mat3(instanceMatrix);
            float s2 = max(0.0001, dot(instRot[0], instRot[0]));
            transformed += vec3(
              dot(worldDisp, instRot[0]),
              dot(worldDisp, instRot[1]),
              dot(worldDisp, instRot[2])
            ) / s2;
          #endif`
        );

      if (!isFlower) {
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D uGrass4kMap;
            uniform float uHasGrass4k;
            varying vec2 vGrass4kUv;`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            if (uHasGrass4k > 0.5) {
              vec3 g4k = texture2D(uGrass4kMap, vGrass4kUv).rgb;
              float lum = dot(g4k, vec3(0.299, 0.587, 0.114));
              diffuseColor.rgb *= mix(0.82, 1.38, lum);
            }`
          );
      }
    };

    mat.customProgramCacheKey = () => (isFlower ? 'elderwild-flower-wind-v4' : 'elderwild-grass-wind-4k-v5');
    return mat;
  }

  apply4kTexture(key, tex) {
    if (!tex) return;
    if (key === 'barkAlbedo' && this.trunkMat) {
      this.trunkMat.map = tex;
      this.trunkMat._has4kAlbedo = true;
      this.trunkMat.needsUpdate = true;
    } else if (key === 'barkNormal') {
      for (const bm of [this.trunkMat, this.acaciaTrunkMat, this.sakuraTrunkMat]) {
        if (!bm) continue;
        bm.normalMap = tex;
        bm.normalScale = new THREE.Vector2(0.85, 0.85);
        bm.bumpMap = null;
        bm._has4kNormal = true;
        bm.needsUpdate = true;
      }
    } else if (key === 'barkRoughness' && this.trunkMat) {
      this.trunkMat.roughnessMap = tex;
      this.trunkMat.needsUpdate = true;
    } else if (key === 'acaciaBarkAlbedo' && this.acaciaTrunkMat) {
      this.acaciaTrunkMat.map = tex;
      this.acaciaTrunkMat.needsUpdate = true;
    } else if (key === 'sakuraBarkAlbedo' && this.sakuraTrunkMat) {
      this.sakuraTrunkMat.map = tex;
      this.sakuraTrunkMat.needsUpdate = true;
    } else if (key === 'leafAlbedo' && this.leaf4kUniforms) {
      this.leaf4kUniforms.uLeaf4kMap.value = tex;
      this.leaf4kUniforms.uHasLeaf4k.value = 1.0;
    } else if (key === 'leafNormal') {
      const foliageMats = [
        this.pineCrownMat,
        this.snowPineCrownMat,
        this.oakCrownMat,
        this.willowCrownMat,
        this.acaciaCrownMat,
        this.mapleCrownMat,
        this.appleTreeCrownMat,
        this.bushMat,
      ];
      for (const fm of foliageMats) {
        if (!fm) continue;
        fm.normalMap = tex;
        fm.normalScale = new THREE.Vector2(0.55, 0.55);
        fm.needsUpdate = true;
      }
    } else if (key === 'sakuraBlossomAlbedo' && this.sakura4kUniforms) {
      this.sakura4kUniforms.uSakura4kMap.value = tex;
      this.sakura4kUniforms.uHasSakura4k.value = 1.0;
    } else if (key === 'sakuraBlossomNormal' && this.sakuraCrownMat) {
      this.sakuraCrownMat.normalMap = tex;
      this.sakuraCrownMat.normalScale = new THREE.Vector2(0.55, 0.55);
      this.sakuraCrownMat.needsUpdate = true;
    } else if (key === 'iceCrystalAlbedo' && this.iceCrystalMat) {
      this.iceCrystalMat.map = tex;
      this.iceCrystalMat.needsUpdate = true;
    } else if (key === 'grassAlbedo' && this.grass4kUniforms) {
      this.grass4kUniforms.uGrass4kMap.value = tex;
      this.grass4kUniforms.uHasGrass4k.value = 1.0;
    } else if (key === 'rockAlbedo') {
      for (const rm of [this.rockMat, this.monolithMat, this.sandstoneRockMat]) {
        if (!rm) continue;
        rm.map = tex;
        rm.needsUpdate = true;
      }
    } else if (key === 'rockNormal') {
      for (const rm of [this.rockMat, this.monolithMat, this.sandstoneRockMat]) {
        if (!rm) continue;
        rm.normalMap = tex;
        rm.normalScale = new THREE.Vector2(0.9, 0.9);
        rm.bumpMap = null;
        rm.needsUpdate = true;
      }
    }
  }

  addAppleTreeNode(group, colliders, chunkKey, id, wx, wy, wz, rng) {
    const treeGroup = new THREE.Group();
    treeGroup.position.set(wx, wy, wz);
    const trunk = new THREE.Mesh(this.appleTreeTrunkGeo, this.trunkMat);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    const crown = new THREE.Mesh(this.appleTreeCrownGeo, this.appleTreeCrownMat);
    crown.castShadow = true;
    crown.receiveShadow = true;
    treeGroup.add(trunk, crown);

    const attachedFruits = [];
    const fruitCount = 5;
    for (let i = 0; i < fruitCount; i++) {
      const a = (i / fruitCount) * Math.PI * 2 + rng() * 0.6;
      const r = 1.05 + rng() * 0.65;
      const fy = 2.75 + rng() * 0.95;
      const apple = new THREE.Mesh(this.appleGeo, this.appleMat);
      apple.position.set(Math.cos(a) * r, fy, Math.sin(a) * r);
      apple.castShadow = true;
      treeGroup.add(apple);
      attachedFruits.push({
        mesh: apple,
        localX: apple.position.x,
        localY: apple.position.y,
        localZ: apple.position.z,
        kind: 'apple',
      });
    }

    group.add(treeGroup);
    colliders.push({ x: wx, z: wz, radius: 0.48, isFruitTree: true });

    this.forageNodes.set(id, {
      id,
      chunkKey,
      kind: 'apple_tree',
      prompt: 'Shake Apple Tree',
      x: wx,
      y: wy,
      z: wz,
      holder: treeGroup,
      fruits: attachedFruits,
      harvested: false,
      shakeTimer: 0,
    });
  }

  addSunberryBushNode(group, chunkKey, id, wx, wy, wz, rng) {
    const bushGroup = new THREE.Group();
    bushGroup.position.set(wx, wy, wz);
    const bush = new THREE.Mesh(this.bushGeo, this.bushMat);
    bush.castShadow = true;
    bush.receiveShadow = true;
    bushGroup.add(bush);

    const attachedFruits = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rng() * 0.5;
      const r = 0.58 + rng() * 0.34;
      const fy = 0.45 + rng() * 0.42;
      const berry = new THREE.Mesh(this.sunberryGeo, this.sunberryMat);
      berry.position.set(Math.cos(a) * r, fy, Math.sin(a) * r);
      bushGroup.add(berry);
      attachedFruits.push({
        mesh: berry,
        localX: berry.position.x,
        localY: berry.position.y,
        localZ: berry.position.z,
        kind: 'sunberry',
      });
    }

    group.add(bushGroup);
    this.forageNodes.set(id, {
      id,
      chunkKey,
      kind: 'sunberry_bush',
      prompt: 'Harvest Sunberries',
      x: wx,
      y: wy,
      z: wz,
      holder: bushGroup,
      fruits: attachedFruits,
      harvested: false,
      shakeTimer: 0,
    });
  }

  addMoonMushroomNode(group, chunkKey, id, wx, wy, wz, rng) {
    const cluster = new THREE.Group();
    cluster.position.set(wx, wy, wz);

    const attachedFruits = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rng() * 0.4;
      const r = i === 0 ? 0 : 0.34 + rng() * 0.22;
      const s = 0.78 + rng() * 0.45;
      const stem = new THREE.Mesh(this.shroomStemGeo, this.shroomStemMat);
      stem.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      stem.scale.setScalar(s);
      cluster.add(stem);

      const cap = new THREE.Mesh(this.shroomCapGeo, this.shroomCapMat);
      cap.position.set(Math.cos(a) * r, 0.42 * s, Math.sin(a) * r);
      cap.scale.setScalar(s);
      cluster.add(cap);
      attachedFruits.push({
        mesh: cap,
        localX: cap.position.x,
        localY: cap.position.y,
        localZ: cap.position.z,
        kind: 'moon_mushroom',
      });
    }

    group.add(cluster);
    this.forageNodes.set(id, {
      id,
      chunkKey,
      kind: 'moon_mushroom',
      prompt: 'Gather Moon-Mushrooms',
      x: wx,
      y: wy,
      z: wz,
      holder: cluster,
      fruits: attachedFruits,
      harvested: false,
      shakeTimer: 0,
    });
  }

  spawnFruitDrop(kind, wx, wy, wz) {
    const geo = kind === 'apple' ? this.appleGeo : kind === 'sunberry' ? this.sunberryGeo : this.shroomCapGeo;
    const mat = kind === 'apple' ? this.appleMat : kind === 'sunberry' ? this.sunberryMat : this.shroomCapMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(wx, wy, wz);
    mesh.castShadow = true;
    this.scene.add(mesh);
    const outAng = Math.random() * Math.PI * 2;
    this.dynamicFruits.push({
      mesh,
      kind,
      x: wx,
      y: wy,
      z: wz,
      vx: Math.cos(outAng) * 2.2,
      vy: 3.4,
      vz: Math.sin(outAng) * 2.2,
      radius: 0.2,
      age: 0,
      wasInWater: false,
      rippleCooldown: 0,
      phase: Math.random() * 6.28,
    });
  }

  detachNodeFruits(node) {
    if (!node || node.harvested) return false;
    node.harvested = true;
    node.shakeTimer = 0.45;

    for (let i = 0; i < node.fruits.length; i++) {
      const f = node.fruits[i];
      const wx = node.x + f.localX;
      const wy = node.y + f.localY;
      const wz = node.z + f.localZ;

      node.holder.remove(f.mesh);
      f.mesh.position.set(wx, wy, wz);
      this.scene.add(f.mesh);

      const outAng = Math.atan2(f.localZ, f.localX) + (Math.random() - 0.5) * 0.6;
      const outSpeed = 1.6 + Math.random() * 2.2;
      this.dynamicFruits.push({
        mesh: f.mesh,
        kind: f.kind,
        x: wx,
        y: wy,
        z: wz,
        vx: Math.cos(outAng) * outSpeed,
        vy: 1.8 + Math.random() * 2.2,
        vz: Math.sin(outAng) * outSpeed,
        radius: f.kind === 'apple' ? 0.2 : 0.16,
        age: 0,
        wasInWater: false,
        rippleCooldown: 0,
        phase: Math.random() * 6.28,
      });
    }
    node.fruits.length = 0;
    return true;
  }

  shakeNearbyTrees(playerPos, radius = 3.8) {
    let shaken = false;
    for (const node of this.forageNodes.values()) {
      if (node.harvested || node.kind !== 'apple_tree') continue;
      if (Math.hypot(playerPos.x - node.x, playerPos.z - node.z) <= radius) {
        if (this.detachNodeFruits(node)) shaken = true;
      }
    }
    return shaken;
  }

  triggerHarvest(playerPos, waterManager, onFruitForaged) {
    let nearestFruitIdx = -1;
    let nearestFruitDist = 3.2;
    for (let i = 0; i < this.dynamicFruits.length; i++) {
      const f = this.dynamicFruits[i];
      const d = Math.hypot(playerPos.x - f.x, playerPos.z - f.z);
      if (d < nearestFruitDist && Math.abs(playerPos.y + 0.9 - f.y) < 3.0) {
        nearestFruitDist = d;
        nearestFruitIdx = i;
      }
    }
    if (nearestFruitIdx >= 0) {
      const fruit = this.dynamicFruits.splice(nearestFruitIdx, 1)[0];
      this.scene.remove(fruit.mesh);
      this.foragedCount++;
      const info = FRUIT_REWARDS[fruit.kind] || FRUIT_REWARDS.apple;
      if (onFruitForaged) onFruitForaged(info.label, info.stamina, info.hp, info.buffSec, this.foragedCount);
      return true;
    }

    let bestNode = null;
    let bestDist = 4.8;
    for (const node of this.forageNodes.values()) {
      if (node.harvested) continue;
      const d = Math.hypot(playerPos.x - node.x, playerPos.z - node.z);
      if (d < bestDist && Math.abs(playerPos.y - node.y) < 4.5) {
        bestDist = d;
        bestNode = node;
      }
    }
    if (bestNode) {
      this.detachNodeFruits(bestNode);
      if (waterManager && bestNode.y < 1.2) {
        waterManager.spawnRipple(bestNode.x, bestNode.z, 0.4);
      }
      return true;
    }
    return false;
  }

  onChunkLoaded(cx, cz) {
    const key = `${cx},${cz}`;
    if (this.chunkProps.has(key)) return;
    this.loadedChunkCoords.set(key, { cx, cz });

    const seed = ((cx * 73856093) ^ (cz * 19349663) ^ 0x5f3759df) >>> 0;
    const rng = createSeededRng(seed);
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;

    const group = new THREE.Group();
    const colliders = [];
    const dummy = new THREE.Object3D();
    const upVec = new THREE.Vector3(0, 1, 0);
    const tiltNormal = new THREE.Vector3();
    const quat = new THREE.Quaternion();

    const pineTransforms = [];
    const snowPineTransforms = [];
    const oakTransforms = [];
    const willowTransforms = [];
    const acaciaTransforms = [];
    const sakuraTransforms = [];
    const mapleTransforms = [];

    const graniteRockTransforms = [];
    const sandstoneRockTransforms = [];
    const iceCrystalTransforms = [];

    for (let i = 0; i < 56; i++) {
      const wx = originX + rng() * CHUNK_SIZE;
      const wz = originZ + rng() * CHUNK_SIZE;
      if (Math.hypot(wx, wz) < 11) continue;

      const h = getTerrainHeight(wx, wz);
      if (h < 0.18 || h > 64) continue;
      const n = getTerrainNormal(wx, wz);
      if (n.y < 0.78) continue;

      const rotY = rng() * Math.PI * 2;
      const bw = getBiomeWeights(wx, wz);

      // Shoreline Willows (except in deep Tundra)
      if (h < 2.75 && n.y > 0.84 && bw.tundra < 0.5 && rng() < 0.62) {
        const scale = 0.85 + rng() * 0.55;
        willowTransforms.push({ x: wx, y: h - 0.25, z: wz, scale, rotY, nx: n.x, ny: n.y, nz: n.z });
        colliders.push({ x: wx, z: wz, radius: 0.62 * scale });
        continue;
      }

      if (h < 1.9) continue;

      const scale = 0.8 + rng() * 0.84;

      if (bw.dominant === 'savanna') {
        // Sparse sweeping Savanna Acacias
        if (rng() > 0.44) continue;
        acaciaTransforms.push({ x: wx, y: h - 0.22, z: wz, scale: scale * 1.08, rotY, nx: n.x, ny: n.y, nz: n.z });
        colliders.push({ x: wx, z: wz, radius: 0.62 * scale });
      } else if (bw.dominant === 'sakura') {
        if (rng() < 0.78) {
          sakuraTransforms.push({ x: wx, y: h - 0.22, z: wz, scale: scale * 1.05, rotY, nx: n.x, ny: n.y, nz: n.z });
          colliders.push({ x: wx, z: wz, radius: 0.65 * scale });
        } else {
          pineTransforms.push({ x: wx, y: h - 0.25, z: wz, scale, rotY, nx: n.x, ny: n.y, nz: n.z });
          colliders.push({ x: wx, z: wz, radius: 0.55 * scale });
        }
      } else if (bw.dominant === 'tundra') {
        if (rng() > 0.68) continue;
        snowPineTransforms.push({ x: wx, y: h - 0.25, z: wz, scale: scale * 0.95, rotY, nx: n.x, ny: n.y, nz: n.z });
        colliders.push({ x: wx, z: wz, radius: 0.55 * scale });
      } else if (bw.dominant === 'autumn') {
        if (rng() < 0.72) {
          mapleTransforms.push({ x: wx, y: h - 0.24, z: wz, scale, rotY, nx: n.x, ny: n.y, nz: n.z });
          colliders.push({ x: wx, z: wz, radius: 0.68 * scale });
        } else {
          pineTransforms.push({ x: wx, y: h - 0.25, z: wz, scale, rotY, nx: n.x, ny: n.y, nz: n.z });
          colliders.push({ x: wx, z: wz, radius: 0.55 * scale });
        }
      } else {
        // Central Forest / Meadows
        const isOak = h < 26 && rng() < 0.36;
        if (isOak) {
          oakTransforms.push({ x: wx, y: h - 0.25, z: wz, scale, rotY, nx: n.x, ny: n.y, nz: n.z });
          colliders.push({ x: wx, z: wz, radius: 0.68 * scale });
        } else {
          pineTransforms.push({ x: wx, y: h - 0.25, z: wz, scale, rotY, nx: n.x, ny: n.y, nz: n.z });
          colliders.push({ x: wx, z: wz, radius: 0.55 * scale });
        }
      }
    }

    for (let i = 0; i < 26; i++) {
      const wx = originX + rng() * CHUNK_SIZE;
      const wz = originZ + rng() * CHUNK_SIZE;
      if (Math.hypot(wx, wz) < 9) continue;
      const h = getTerrainHeight(wx, wz);
      if (h < -0.9 || h > 96) continue;
      const n = getTerrainNormal(wx, wz);
      if (n.y < 0.65) continue;

      const bw = getBiomeWeights(wx, wz);
      const scale = 0.65 + rng() * 1.55;
      const entry = {
        x: wx,
        y: h - 0.28 * scale,
        z: wz,
        scale,
        rotX: rng() * 0.5,
        rotY: rng() * Math.PI * 2,
        nx: n.x,
        ny: n.y,
        nz: n.z,
      };
      if (bw.dominant === 'tundra' && rng() < 0.52) {
        entry.y = h - 0.14 * scale;
        entry.rotX = (rng() - 0.5) * 0.25;
        iceCrystalTransforms.push(entry);
        colliders.push({ x: wx, z: wz, radius: 0.92 * scale });
      } else if (bw.dominant === 'savanna') {
        sandstoneRockTransforms.push(entry);
        colliders.push({ x: wx, z: wz, radius: 1.08 * scale });
      } else {
        graniteRockTransforms.push(entry);
        colliders.push({ x: wx, z: wz, radius: 1.08 * scale });
      }
    }

    const applyTreeTransform = (t, idx, trunks, crowns) => {
      dummy.position.set(t.x, t.y, t.z);
      tiltNormal.set(t.nx * 0.22, 1.0, t.nz * 0.22).normalize();
      quat.setFromUnitVectors(upVec, tiltNormal);
      dummy.quaternion.copy(quat);
      dummy.rotateY(t.rotY);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      if (trunks) trunks.setMatrixAt(idx, dummy.matrix);
      if (crowns) crowns.setMatrixAt(idx, dummy.matrix);
    };

    const addInstancedTreeSet = (transforms, trunkGeo, trunkMaterial, crownGeo, crownMaterial) => {
      if (!transforms.length || !trunkGeo || !crownGeo) return;
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMaterial, transforms.length);
      const crowns = new THREE.InstancedMesh(crownGeo, crownMaterial, transforms.length);
      trunks.castShadow = true;
      trunks.receiveShadow = true;
      crowns.castShadow = true;
      crowns.receiveShadow = true;
      transforms.forEach((t, idx) => applyTreeTransform(t, idx, trunks, crowns));
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      group.add(trunks, crowns);
    };

    addInstancedTreeSet(pineTransforms, this.pineTrunkGeo, this.trunkMat, this.pineCrownGeo, this.pineCrownMat);
    addInstancedTreeSet(snowPineTransforms, this.pineTrunkGeo, this.trunkMat, this.pineCrownGeo, this.snowPineCrownMat);
    addInstancedTreeSet(oakTransforms, this.oakTrunkGeo, this.trunkMat, this.oakCrownGeo, this.oakCrownMat);
    addInstancedTreeSet(willowTransforms, this.willowTrunkGeo, this.trunkMat, this.willowCrownGeo, this.willowCrownMat);
    addInstancedTreeSet(acaciaTransforms, this.acaciaTrunkGeo, this.acaciaTrunkMat, this.acaciaCrownGeo, this.acaciaCrownMat);
    addInstancedTreeSet(sakuraTransforms, this.sakuraTrunkGeo, this.sakuraTrunkMat, this.sakuraCrownGeo, this.sakuraCrownMat);
    addInstancedTreeSet(mapleTransforms, this.mapleTrunkGeo, this.trunkMat, this.mapleCrownGeo, this.mapleCrownMat);

    const addInstancedRocks = (transforms, geo, mat) => {
      if (!transforms.length) return;
      const rocks = new THREE.InstancedMesh(geo, mat, transforms.length);
      rocks.castShadow = true;
      rocks.receiveShadow = true;
      transforms.forEach((t, idx) => {
        dummy.position.set(t.x, t.y, t.z);
        tiltNormal.set(t.nx, t.ny, t.nz).normalize();
        quat.setFromUnitVectors(upVec, tiltNormal);
        dummy.quaternion.copy(quat);
        dummy.rotateY(t.rotY);
        dummy.rotateX(t.rotX);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        rocks.setMatrixAt(idx, dummy.matrix);
      });
      rocks.instanceMatrix.needsUpdate = true;
      rocks.computeBoundingSphere();
      group.add(rocks);
    };

    addInstancedRocks(graniteRockTransforms, this.rockGeo, this.rockMat);
    addInstancedRocks(sandstoneRockTransforms, this.rockGeo, this.sandstoneRockMat);
    addInstancedRocks(iceCrystalTransforms, this.iceCrystalGeo, this.iceCrystalMat);

    const isStarterChunk = cx === 0 && cz === 0;
    const isHeroChunk = cx === 0 && cz === -1;

    if (isStarterChunk) {
      const ax = -7;
      const az = -15;
      this.addAppleTreeNode(group, colliders, key, 'starter_apple_1', ax, getTerrainHeight(ax, az) - 0.12, az, rng);
      const bx = 6;
      const bz = -11;
      this.addSunberryBushNode(group, key, 'starter_berry_1', bx, getTerrainHeight(bx, bz) - 0.05, bz, rng);
    }
    if (isHeroChunk) {
      const mx1 = 10;
      const mz1 = -38;
      this.addMoonMushroomNode(group, key, 'starter_shroom_1', mx1, getTerrainHeight(mx1, mz1) - 0.04, mz1, rng);
      const ax2 = 28;
      const az2 = -42;
      this.addAppleTreeNode(group, colliders, key, 'hero_apple_2', ax2, getTerrainHeight(ax2, az2) - 0.12, az2, rng);
    }

    for (let i = 0; i < 6; i++) {
      const wx = originX + rng() * CHUNK_SIZE;
      const wz = originZ + rng() * CHUNK_SIZE;
      if (Math.hypot(wx, wz) < 10) continue;
      const bw = getBiomeWeights(wx, wz);
      if (bw.tundra > 0.65) continue;
      const h = getTerrainHeight(wx, wz);
      const n = getTerrainNormal(wx, wz);
      if (h > 2.1 && h < 28 && n.y > 0.85) {
        this.addAppleTreeNode(group, colliders, key, `apple_${cx}_${cz}_${i}`, wx, h - 0.12, wz, rng);
      }
    }

    for (let i = 0; i < 8; i++) {
      const wx = originX + rng() * CHUNK_SIZE;
      const wz = originZ + rng() * CHUNK_SIZE;
      if (Math.hypot(wx, wz) < 8) continue;
      const h = getTerrainHeight(wx, wz);
      const n = getTerrainNormal(wx, wz);
      if (h > 1.4 && h < 24 && n.y > 0.86) {
        this.addSunberryBushNode(group, key, `berry_${cx}_${cz}_${i}`, wx, h - 0.04, wz, rng);
      }
    }

    for (let i = 0; i < 14; i++) {
      const wx = originX + rng() * CHUNK_SIZE;
      const wz = originZ + rng() * CHUNK_SIZE;
      const h = getTerrainHeight(wx, wz);
      const n = getTerrainNormal(wx, wz);
      if (h > 0.12 && h < 4.5 && n.y > 0.82) {
        this.addMoonMushroomNode(group, key, `shroom_${cx}_${cz}_${i}`, wx, h - 0.03, wz, rng);
      }
    }

    if (isHeroChunk || ((Math.abs(cx) + Math.abs(cz)) % 3 === 1 && rng() < 0.42)) {
      const rx = isHeroChunk ? -10 : originX + CHUNK_SIZE * (0.25 + rng() * 0.5);
      const rz = isHeroChunk ? -34 : originZ + CHUNK_SIZE * (0.25 + rng() * 0.5);
      const rh = getTerrainHeight(rx, rz);
      const rn = getTerrainNormal(rx, rz);
      if (rh > 1.4 && rn.y > 0.85) {
        const rotY = isHeroChunk ? 0.35 : rng() * Math.PI * 2;
        const shrine = this.buildRuneArch();
        shrine.position.set(rx, rh - 0.3, rz);
        shrine.rotation.y = rotY;
        group.add(shrine);

        const c = Math.cos(rotY);
        const s = Math.sin(rotY);
        colliders.push({ x: rx - 2.3 * c, z: rz + 2.3 * s, radius: 0.95 });
        colliders.push({ x: rx + 2.3 * c, z: rz - 2.3 * s, radius: 0.95 });
      }
    }

    if (isStarterChunk || rng() < 0.52) {
      const sx = isStarterChunk ? 6 : originX + CHUNK_SIZE * (0.2 + rng() * 0.6);
      const sz = isStarterChunk ? -22 : originZ + CHUNK_SIZE * (0.2 + rng() * 0.6);
      const sh = getTerrainHeight(sx, sz);
      if (sh > 0.4) {
        const shardId = `shard_${cx}_${cz}`;
        if (!this.collectedIds.has(shardId)) {
          const shardHolder = new THREE.Group();
          shardHolder.position.set(sx, sh + 1.55, sz);

          const crystal = new THREE.Mesh(this.shardGeo, this.shardMat);
          crystal.castShadow = true;
          const ring = new THREE.Mesh(this.shardRingGeo, this.shardRingMat);
          shardHolder.add(crystal, ring);

          group.add(shardHolder);
          this.sunshards.set(shardId, {
            id: shardId,
            chunkKey: key,
            group: shardHolder,
            crystal,
            ring,
            x: sx,
            y: sh + 1.55,
            z: sz,
          });
        }
      }
    }

    this.scene.add(group);
    this.chunkProps.set(key, { group });
    this.chunkColliders.set(key, colliders);
  }

  buildGrassForChunk(cx, cz) {
    const key = `${cx},${cz}`;
    if (this.chunkGrass.has(key)) return;

    const seed = ((cx * 912931) ^ (cz * 482711) ^ 0x1a2b3c4d) >>> 0;
    const rng = createSeededRng(seed);
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;

    const dummy = new THREE.Object3D();
    const upVec = new THREE.Vector3(0, 1, 0);
    const surfNorm = new THREE.Vector3();
    const quat = new THREE.Quaternion();

    const grassTransforms = [];
    const flowerTransforms = [];

    const grassAttempts = Math.round(1700 * this.grassDensityMultiplier);
    for (let i = 0; i < grassAttempts; i++) {
      const wx = originX + rng() * CHUNK_SIZE;
      const wz = originZ + rng() * CHUNK_SIZE;
      const h = getTerrainHeight(wx, wz);
      if (h < 1.35 || h > 42) continue;
      const n = getTerrainNormal(wx, wz);
      if (n.y < 0.85) continue;

      const bw = getBiomeWeights(wx, wz);
      if (bw.tundra > 0.65 && rng() < 0.55) continue; // Frost barrens have sparser frost-tufts

      grassTransforms.push({
        x: wx,
        y: h - 0.04,
        z: wz,
        scale: (0.78 + rng() * 0.72) * (bw.savanna > 0.5 ? 1.25 : 1.0),
        rotY: rng() * Math.PI * 2,
        nx: n.x,
        ny: n.y,
        nz: n.z,
        bw,
      });
    }

    const flowerAttempts = Math.round(230 * this.grassDensityMultiplier);
    for (let i = 0; i < flowerAttempts; i++) {
      const wx = originX + rng() * CHUNK_SIZE;
      const wz = originZ + rng() * CHUNK_SIZE;
      const h = getTerrainHeight(wx, wz);
      if (h < 1.65 || h > 34) continue;
      const n = getTerrainNormal(wx, wz);
      if (n.y < 0.88) continue;

      const bw = getBiomeWeights(wx, wz);
      flowerTransforms.push({
        x: wx,
        y: h - 0.03,
        z: wz,
        scale: 0.75 + rng() * 0.55,
        rotY: rng() * Math.PI * 2,
        nx: n.x,
        ny: n.y,
        nz: n.z,
        huePick: rng(),
        dominant: bw.dominant,
      });
    }

    const grassGroup = new THREE.Group();

    if (grassTransforms.length > 0) {
      const grassMesh = new THREE.InstancedMesh(this.grassGeo, this.grassMat, grassTransforms.length);
      grassMesh.castShadow = false;
      grassMesh.receiveShadow = true;

      const cForest = new THREE.Color(0x6da842);
      const cSavanna = new THREE.Color(0xd2a44a);
      const cSakura = new THREE.Color(0x6aa65c);
      const cTundra = new THREE.Color(0x9fb8b6);
      const cAutumn = new THREE.Color(0xc47e33);
      const tint = new THREE.Color();

      grassTransforms.forEach((t, idx) => {
        dummy.position.set(t.x, t.y, t.z);
        surfNorm.set(t.nx * 0.35, 1.0, t.nz * 0.35).normalize();
        quat.setFromUnitVectors(upVec, surfNorm);
        dummy.quaternion.copy(quat);
        dummy.rotateY(t.rotY);
        dummy.scale.set(t.scale, t.scale * (0.85 + (idx % 5) * 0.08), t.scale);
        dummy.updateMatrix();
        grassMesh.setMatrixAt(idx, dummy.matrix);

        const v = 0.84 + ((idx * 37) % 100) / 310;
        const bw = t.bw;
        tint.setRGB(
          (cForest.r * bw.forest + cSavanna.r * bw.savanna + cSakura.r * bw.sakura + cTundra.r * bw.tundra + cAutumn.r * bw.autumn) * v,
          (cForest.g * bw.forest + cSavanna.g * bw.savanna + cSakura.g * bw.sakura + cTundra.g * bw.tundra + cAutumn.g * bw.autumn) * v,
          (cForest.b * bw.forest + cSavanna.b * bw.savanna + cSakura.b * bw.sakura + cTundra.b * bw.tundra + cAutumn.b * bw.autumn) * v
        );
        grassMesh.setColorAt(idx, tint);
      });
      grassMesh.instanceMatrix.needsUpdate = true;
      if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
      grassMesh.computeBoundingSphere();
      grassGroup.add(grassMesh);
    }

    if (flowerTransforms.length > 0) {
      const flowerMesh = new THREE.InstancedMesh(this.flowerGeo, this.flowerMat, flowerTransforms.length);
      flowerMesh.castShadow = false;
      flowerMesh.receiveShadow = true;

      const fColor = new THREE.Color();
      flowerTransforms.forEach((t, idx) => {
        dummy.position.set(t.x, t.y, t.z);
        surfNorm.set(t.nx * 0.35, 1.0, t.nz * 0.35).normalize();
        quat.setFromUnitVectors(upVec, surfNorm);
        dummy.quaternion.copy(quat);
        dummy.rotateY(t.rotY);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        flowerMesh.setMatrixAt(idx, dummy.matrix);

        if (t.dominant === 'sakura') {
          fColor.setHex(t.huePick < 0.6 ? 0xffb7cf : 0xffeef4);
        } else if (t.dominant === 'tundra') {
          fColor.setHex(t.huePick < 0.6 ? 0xb5e8ff : 0xeef9ff);
        } else if (t.dominant === 'savanna') {
          fColor.setHex(t.huePick < 0.55 ? 0xff9d3b : 0xffe066);
        } else if (t.dominant === 'autumn') {
          fColor.setHex(t.huePick < 0.55 ? 0xe84d2c : 0xffb84d);
        } else {
          if (t.huePick < 0.45) fColor.setHex(0xffd257);
          else if (t.huePick < 0.78) fColor.setHex(0xf4f1e6);
          else fColor.setHex(0xb88cff);
        }
        flowerMesh.setColorAt(idx, fColor);
      });
      flowerMesh.instanceMatrix.needsUpdate = true;
      if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
      flowerMesh.computeBoundingSphere();
      grassGroup.add(flowerMesh);
    }

    this.scene.add(grassGroup);
    this.chunkGrass.set(key, grassGroup);
  }

  prewarmGrass(playerX, playerZ) {
    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.buildGrassForChunk(pcx + dx, pcz + dz);
      }
    }
  }

  buildRuneArch() {
    const arch = new THREE.Group();
    const pillarGeo = new THREE.BoxGeometry(1.15, 6.2, 1.15);
    const p1 = new THREE.Mesh(pillarGeo, this.monolithMat);
    p1.position.set(-2.3, 3.0, 0);
    p1.rotation.z = -0.06;
    p1.castShadow = true;
    p1.receiveShadow = true;

    const p2 = new THREE.Mesh(pillarGeo, this.monolithMat);
    p2.position.set(2.3, 3.0, 0);
    p2.rotation.z = 0.06;
    p2.castShadow = true;
    p2.receiveShadow = true;

    const lintelGeo = new THREE.BoxGeometry(6.4, 1.05, 1.4);
    const lintel = new THREE.Mesh(lintelGeo, this.monolithMat);
    lintel.position.set(0, 6.2, 0);
    lintel.castShadow = true;
    lintel.receiveShadow = true;

    const runeRing = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.08, 10, 32), this.runeGlowMat);
    runeRing.position.set(0, 3.5, 0);

    arch.add(p1, p2, lintel, runeRing);
    return arch;
  }

  disposeGroupInstances(group) {
    group.traverse((child) => {
      if (child.isInstancedMesh) {
        child.dispose();
      }
    });
  }

  onChunkUnloaded(cx, cz) {
    const key = `${cx},${cz}`;
    this.loadedChunkCoords.delete(key);
    this.chunkColliders.delete(key);

    const record = this.chunkProps.get(key);
    if (record) {
      this.disposeGroupInstances(record.group);
      this.scene.remove(record.group);
      this.chunkProps.delete(key);
    }

    const grass = this.chunkGrass.get(key);
    if (grass) {
      this.disposeGroupInstances(grass);
      this.scene.remove(grass);
      this.chunkGrass.delete(key);
    }

    for (const [id, shard] of this.sunshards.entries()) {
      if (shard.chunkKey === key) this.sunshards.delete(id);
    }

    for (const [id, node] of this.forageNodes.entries()) {
      if (node.chunkKey === key) this.forageNodes.delete(id);
    }
  }

  resolveCollisions(pos, entityRadius = 0.5) {
    const pcx = Math.floor(pos.x / CHUNK_SIZE);
    const pcz = Math.floor(pos.z / CHUNK_SIZE);
    let hitFruitTree = false;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.chunkColliders.get(`${pcx + dx},${pcz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          const minDist = c.radius + entityRadius;
          const vx = pos.x - c.x;
          const vz = pos.z - c.z;
          const distSq = vx * vx + vz * vz;
          if (distSq < minDist * minDist && distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const push = (minDist - dist) / dist;
            pos.x += vx * push;
            pos.z += vz * push;
            if (c.isFruitTree) hitFruitTree = true;
          }
        }
      }
    }
    return hitFruitTree;
  }

  isPointBlocked(x, y, z, pad = 0.55) {
    const pcx = Math.floor(x / CHUNK_SIZE);
    const pcz = Math.floor(z / CHUNK_SIZE);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.chunkColliders.get(`${pcx + dx},${pcz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          const r = c.radius + pad;
          const vx = x - c.x;
          const vz = z - c.z;
          if (vx * vx + vz * vz < r * r) {
            const ground = getTerrainHeight(c.x, c.z);
            if (y < ground + 4.8) return true;
          }
        }
      }
    }
    return false;
  }

  updateBiomeParticles(dt, elapsed, playerPos) {
    if (!this.biomeParticleGeo) return;
    const dominant = getBiomeWeights(playerPos.x, playerPos.z).dominant;

    if (dominant !== this.lastBiomeParticleDominant) {
      this.lastBiomeParticleDominant = dominant;
      const colAttr = this.biomeParticleGeo.attributes.color;
      const cA = new THREE.Color();
      const cB = new THREE.Color();
      if (dominant === 'sakura') {
        cA.setHex(0xffb5cf);
        cB.setHex(0xffe8f0);
        this.biomeParticleMat.size = 0.44;
      } else if (dominant === 'tundra') {
        cA.setHex(0xeaf7ff);
        cB.setHex(0xcbe8ff);
        this.biomeParticleMat.size = 0.36;
      } else if (dominant === 'savanna') {
        cA.setHex(0xffd479);
        cB.setHex(0xf2ab55);
        this.biomeParticleMat.size = 0.28;
      } else if (dominant === 'autumn') {
        cA.setHex(0xe85a2a);
        cB.setHex(0xf7b239);
        this.biomeParticleMat.size = 0.42;
      } else {
        cA.setHex(0xffe787);
        cB.setHex(0xb8eb75);
        this.biomeParticleMat.size = 0.26;
      }
      const cTmp = new THREE.Color();
      for (let i = 0; i < BIOME_PARTICLE_COUNT; i++) {
        cTmp.copy(cA).lerp(cB, (i * 17 % 100) / 100);
        colAttr.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
      }
      colAttr.needsUpdate = true;
    }

    const posAttr = this.biomeParticleGeo.attributes.position;
    const fallRate =
      dominant === 'tundra' ? -2.2 :
      dominant === 'sakura' ? -1.15 :
      dominant === 'autumn' ? -0.95 :
      dominant === 'savanna' ? 0.38 : 0.18;

    for (let i = 0; i < BIOME_PARTICLE_COUNT; i++) {
      const s = this.biomeParticleSeeds[i];
      s.oy += fallRate * s.speed * dt;
      if (s.oy < 0.2) s.oy = 16.5;
      if (s.oy > 17.0) s.oy = 0.5;

      const swirl = elapsed * 0.85 * s.speed + s.phase;
      s.ox += Math.cos(swirl) * (dominant === 'tundra' ? 2.4 : 1.15) * dt;
      s.oz += Math.sin(swirl * 0.8) * 1.1 * dt;
      if (s.ox > 38) s.ox -= 76;
      if (s.ox < -38) s.ox += 76;
      if (s.oz > 38) s.oz -= 76;
      if (s.oz < -38) s.oz += 76;

      posAttr.setXYZ(i, playerPos.x + s.ox, playerPos.y + s.oy - 1.5, playerPos.z + s.oz);
    }
    posAttr.needsUpdate = true;
  }

  update(dt, elapsed, playerPos, stagPositions, onShardCollected, waterManager, onFruitForaged) {
    this.grassTimeUniform.value = elapsed;

    if (this.meshyNature && typeof this.meshyNature.update === 'function') {
      try {
        this.meshyNature.update(elapsed, playerPos);
      } catch (_) {}
    }

    this.updateBiomeParticles(dt, elapsed, playerPos);

    this.interactors[0].set(playerPos.x, playerPos.y, playerPos.z, 1.95);
    const stagCount = stagPositions ? Math.min(stagPositions.length, MAX_INTERACTORS - 1) : 0;
    for (let i = 0; i < MAX_INTERACTORS - 1; i++) {
      if (i < stagCount) {
        const sp = stagPositions[i];
        this.interactors[i + 1].set(sp.x, sp.y, sp.z, 1.55);
      } else {
        this.interactors[i + 1].set(0, -999, 0, 0);
      }
    }

    const pcx = Math.floor(playerPos.x / CHUNK_SIZE);
    const pcz = Math.floor(playerPos.z / CHUNK_SIZE);
    if (pcx !== this.lastGrassChunkX || pcz !== this.lastGrassChunkZ) {
      this.lastGrassChunkX = pcx;
      this.lastGrassChunkZ = pcz;

      const desired = [];
      for (let dz = -this.grassRadiusChunks; dz <= this.grassRadiusChunks; dz++) {
        for (let dx = -this.grassRadiusChunks; dx <= this.grassRadiusChunks; dx++) {
          const cx = pcx + dx;
          const cz = pcz + dz;
          const key = `${cx},${cz}`;
          if (!this.chunkGrass.has(key) && this.loadedChunkCoords.has(key)) {
            desired.push({ cx, cz, key, distSq: dx * dx + dz * dz });
          }
        }
      }
      desired.sort((a, b) => a.distSq - b.distSq);
      this.grassQueue = desired;

      for (const [key, gGroup] of this.chunkGrass.entries()) {
        const [gx, gz] = key.split(',').map(Number);
        if (Math.abs(gx - pcx) > this.grassRadiusChunks + 1 || Math.abs(gz - pcz) > this.grassRadiusChunks + 1) {
          this.disposeGroupInstances(gGroup);
          this.scene.remove(gGroup);
          this.chunkGrass.delete(key);
        }
      }
    }

    let builtGrass = 0;
    while (builtGrass < 2 && this.grassQueue.length > 0) {
      const next = this.grassQueue.shift();
      if (!this.chunkGrass.has(next.key) && this.loadedChunkCoords.has(next.key)) {
        this.buildGrassForChunk(next.cx, next.cz);
        builtGrass++;
      }
    }

    let nearbyHarvestLabel = '';
    let nearestHarvestDist = 4.6;
    for (const node of this.forageNodes.values()) {
      if (node.shakeTimer > 0) {
        node.shakeTimer = Math.max(0, node.shakeTimer - dt);
        node.holder.rotation.z = Math.sin(elapsed * 42) * 0.08 * (node.shakeTimer / 0.45);
      } else {
        node.holder.rotation.z = 0;
      }

      if (!node.harvested) {
        const d = Math.hypot(playerPos.x - node.x, playerPos.z - node.z);
        if (d < nearestHarvestDist && Math.abs(playerPos.y - node.y) < 4.5) {
          nearestHarvestDist = d;
          nearbyHarvestLabel = node.prompt;
        }
      }
    }

    for (let i = this.dynamicFruits.length - 1; i >= 0; i--) {
      const f = this.dynamicFruits[i];
      f.age += dt;
      if (f.rippleCooldown > 0) f.rippleCooldown -= dt;

      f.vy -= 21.0 * dt;

      const inWater = f.y < 0.06;
      if (inWater) {
        const sub = THREE.MathUtils.clamp(0.08 - f.y, 0.0, 0.4);
        f.vy += sub * 42.0 * dt;
        f.vy += Math.sin(elapsed * 3.8 + f.phase) * 0.14 * dt;
        f.vx *= Math.exp(-3.6 * dt);
        f.vz *= Math.exp(-3.6 * dt);
        f.vy *= Math.exp(-5.0 * dt);

        if (!f.wasInWater && waterManager) {
          waterManager.spawnSplash(f.x, f.z, 0.42, 6);
        } else if (Math.hypot(f.vx, f.vz) > 0.35 && f.rippleCooldown <= 0 && waterManager) {
          f.rippleCooldown = 0.65;
          waterManager.spawnRipple(f.x, f.z, 0.3);
        }
      }
      f.wasInWater = inWater;

      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;

      const groundY = getTerrainHeight(f.x, f.z);
      if (f.y <= groundY + f.radius) {
        f.y = groundY + f.radius;
        if (f.vy < -1.2) f.vy = -f.vy * 0.42;
        else f.vy = 0;
        const n = getTerrainNormal(f.x, f.z);
        f.vx += n.x * 11.5 * dt;
        f.vz += n.z * 11.5 * dt;
        const groundDrag = Math.exp(-1.8 * dt);
        f.vx *= groundDrag;
        f.vz *= groundDrag;
      }

      f.mesh.position.set(f.x, f.y, f.z);
      f.mesh.rotation.z -= (f.vx / Math.max(0.1, f.radius)) * dt;
      f.mesh.rotation.x += (f.vz / Math.max(0.1, f.radius)) * dt;

      const distPlayer = Math.hypot(playerPos.x - f.x, playerPos.z - f.z);
      if (f.age > 0.28 && distPlayer < 1.85 && Math.abs(playerPos.y + 0.9 - f.y) < 2.6) {
        this.scene.remove(f.mesh);
        this.dynamicFruits.splice(i, 1);
        this.foragedCount++;
        const info = FRUIT_REWARDS[f.kind] || FRUIT_REWARDS.apple;
        if (onFruitForaged) onFruitForaged(info.label, info.stamina, info.hp, info.buffSec, this.foragedCount);
        continue;
      }
      if (distPlayer < 3.2 && !nearbyHarvestLabel) {
        nearbyHarvestLabel = f.kind === 'apple' ? 'Pick Fallen Apple' : f.kind === 'sunberry' ? 'Pick Sunberry' : 'Pick Moon-Mushroom';
      }
      if (f.age > 45 || distPlayer > 180) {
        this.scene.remove(f.mesh);
        this.dynamicFruits.splice(i, 1);
      }
    }

    let nearestDist = Infinity;
    let nearestBearing = null;

    for (const [id, shard] of this.sunshards.entries()) {
      shard.crystal.rotation.y = elapsed * 1.8;
      shard.crystal.position.y = Math.sin(elapsed * 2.4 + shard.x) * 0.22;
      shard.ring.rotation.x = elapsed * 1.1;
      shard.ring.rotation.y = -elapsed * 0.9;

      const dist = Math.hypot(playerPos.x - shard.x, playerPos.z - shard.z);
      if (dist < 2.8 && Math.abs(playerPos.y + 1.1 - shard.y) < 3.2) {
        this.collectedIds.add(id);
        shard.group.visible = false;
        this.sunshards.delete(id);
        if (onShardCollected) onShardCollected(this.collectedIds.size, shard);
        continue;
      }

      if (dist < nearestDist) {
        nearestDist = dist;
        nearestBearing = {
          dist: Math.round(dist),
          angleRad: Math.atan2(shard.x - playerPos.x, -(shard.z - playerPos.z)),
        };
      }
    }

    return {
      shardsCollected: this.collectedIds.size,
      nearestShard: nearestBearing,
      nearbyHarvestLabel,
      foragedCount: this.foragedCount,
    };
  }
}
