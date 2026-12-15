import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createSeededRng, getTerrainHeight, getTerrainNormal, getBiomeWeights } from './noise.js';
import { CHUNK_SIZE } from './terrain.js';
import {
  MESHY_URLS,
  loadMeshyScript,
} from './meshyAdapter.js';

export const WILDLIFE_STATES = {
  GRAZE_IDLE: 'Graze_Idle',
  WANDER_WALK: 'Wander_Walk',
  DRINK_WATER: 'Drink_Water',
  FLEE_GALLOP: 'Flee_Gallop',
  SOAR_FLY: 'Soar_Fly',
  CHASE_TARGET: 'Chase_Target',
  ATTACK_WINDUP: 'Attack_Windup',
  ATTACK_STRIKE: 'Attack_Strike',
  STAGGER_HIT: 'Stagger_Hit',
};

const CREATURE_SPECS = {
  // Non-Hostile (Passive)
  stag: {
    name: 'Sunlit Stag',
    disposition: 'passive',
    isBird: false,
    maxHp: 55,
    damage: 0,
    baseSpeed: 3.1,
    fleeSpeed: 12.2,
    aggroRange: 0,
    attackRange: 0,
    height: 1.75,
    dropFruit: 'apple',
  },
  fox: {
    name: 'Meadow Fox',
    disposition: 'passive',
    isBird: false,
    maxHp: 35,
    damage: 0,
    baseSpeed: 2.8,
    fleeSpeed: 10.0,
    aggroRange: 0,
    attackRange: 0,
    height: 0.72,
    dropFruit: 'sunberry',
  },
  flamingo: {
    name: 'Sun-Flamingo',
    disposition: 'passive',
    isBird: true,
    maxHp: 25,
    damage: 0,
    baseSpeed: 11.2,
    fleeSpeed: 14.0,
    aggroRange: 0,
    attackRange: 0,
    height: 1.0,
    dropFruit: null,
  },
  stork: {
    name: 'Valley Heron',
    disposition: 'passive',
    isBird: true,
    maxHp: 25,
    damage: 0,
    baseSpeed: 11.8,
    fleeSpeed: 14.5,
    aggroRange: 0,
    attackRange: 0,
    height: 1.1,
    dropFruit: null,
  },
  parrot: {
    name: 'Emerald Songbird',
    disposition: 'passive',
    isBird: true,
    maxHp: 20,
    damage: 0,
    baseSpeed: 10.6,
    fleeSpeed: 13.5,
    aggroRange: 0,
    attackRange: 0,
    height: 0.6,
    dropFruit: null,
  },

  // Neutral (Attack ONLY when attacked first)
  boar: {
    name: 'Ironhorn Boar',
    disposition: 'neutral',
    isBird: false,
    maxHp: 85,
    damage: 12,
    baseSpeed: 2.5,
    chaseSpeed: 9.8,
    aggroRange: 18,
    attackRange: 2.25,
    height: 1.05,
    dropFruit: 'apple',
  },
  wolf: {
    name: 'Timber Wolf',
    disposition: 'neutral',
    isBird: false,
    maxHp: 75,
    damage: 11,
    baseSpeed: 3.3,
    chaseSpeed: 11.2,
    aggroRange: 22,
    attackRange: 2.15,
    height: 0.98,
    dropFruit: 'sunberry',
  },
  moss_golem: {
    name: 'Moss Guardian',
    disposition: 'neutral',
    isBird: false,
    maxHp: 170,
    damage: 20,
    baseSpeed: 1.9,
    chaseSpeed: 6.4,
    aggroRange: 24,
    attackRange: 2.95,
    height: 2.55,
    dropFruit: 'moon_mushroom',
  },

  // Hostile (Attack on sight)
  shadow_warg: {
    name: 'Shadow Warg',
    disposition: 'hostile',
    isBird: false,
    maxHp: 95,
    damage: 14,
    baseSpeed: 3.4,
    chaseSpeed: 11.6,
    aggroRange: 20,
    attackRange: 2.35,
    height: 1.18,
    dropFruit: 'sunberry',
  },
  thorn_imp: {
    name: 'Blighted Raider',
    disposition: 'hostile',
    isBird: false,
    maxHp: 80,
    damage: 13,
    baseSpeed: 3.0,
    chaseSpeed: 9.6,
    aggroRange: 19,
    attackRange: 2.3,
    height: 1.48,
    dropFruit: 'apple',
  },
  ash_wraith: {
    name: 'Ash Sentinel',
    disposition: 'hostile',
    isBird: false,
    maxHp: 135,
    damage: 18,
    baseSpeed: 2.8,
    chaseSpeed: 9.2,
    aggroRange: 22,
    attackRange: 2.65,
    height: 2.05,
    dropFruit: 'moon_mushroom',
  },
};

const MAX_DUST_PARTICLES = 180;
const MAX_COMBAT_PARTICLES = 140;

export class WildlifeManager {
  constructor(scene) {
    this.scene = scene;

    this.meshyCharEngine = null;
    this.meshyCreatureTemplates = new Map();
    this.glbCreatureTemplates = new Map();
    this.chunkEntities = new Map();
    this.entities = [];
    this.groundPositions = [];
    this.maxVisibleDistance = 280;

    this.initMaterials();
    this.initDustParticles();
    this.initCombatParticles();
    this.initFireflies();
    this.loadMeshyCreatureGenerator();
  }

  setQualityProfile(profile) {
    this.maxVisibleDistance = profile.creatureDist ?? 280;
  }

  initMaterials() {
    this.mats = {
      stagCoat: new THREE.MeshStandardMaterial({ color: 0x8e5d38, roughness: 0.72, metalness: 0.04 }),
      stagBelly: new THREE.MeshStandardMaterial({ color: 0xd8c3a5, roughness: 0.8 }),
      antler: new THREE.MeshStandardMaterial({ color: 0xd9c39b, roughness: 0.65, metalness: 0.05 }),
      foxCoat: new THREE.MeshStandardMaterial({ color: 0xd96829, roughness: 0.72, metalness: 0.04 }),
      whiteFur: new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.78 }),
      boarCoat: new THREE.MeshStandardMaterial({ color: 0x45352d, roughness: 0.86, metalness: 0.04 }),
      boarTusk: new THREE.MeshStandardMaterial({ color: 0xefe6cf, roughness: 0.38, metalness: 0.08 }),
      wolfFur: new THREE.MeshStandardMaterial({ color: 0x6f7782, roughness: 0.76, metalness: 0.05 }),
      golemStone: new THREE.MeshStandardMaterial({ color: 0x565c57, roughness: 0.88, metalness: 0.06 }),
      golemMoss: new THREE.MeshStandardMaterial({ color: 0x2f6330, roughness: 0.85 }),
      golemRune: new THREE.MeshStandardMaterial({
        color: 0x6bffc6,
        emissive: 0x26e8a6,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      }),
      wargFur: new THREE.MeshStandardMaterial({ color: 0x1b1a22, roughness: 0.68, metalness: 0.14 }),
      impSkin: new THREE.MeshStandardMaterial({ color: 0x3f5e39, roughness: 0.74, metalness: 0.05 }),
      impArmor: new THREE.MeshStandardMaterial({ color: 0x4d3423, roughness: 0.82, metalness: 0.12 }),
      wraithIron: new THREE.MeshStandardMaterial({ color: 0x242633, roughness: 0.35, metalness: 0.72 }),
      wraithCloak: new THREE.MeshStandardMaterial({ color: 0x26142e, roughness: 0.85, side: THREE.DoubleSide }),
      wraithCore: new THREE.MeshStandardMaterial({
        color: 0xcf78ff,
        emissive: 0xa133ff,
        emissiveIntensity: 2.8,
        roughness: 0.2,
      }),
      crimsonEye: new THREE.MeshStandardMaterial({
        color: 0xff5a5a,
        emissive: 0xff1e1e,
        emissiveIntensity: 2.8,
      }),
      amberEye: new THREE.MeshStandardMaterial({
        color: 0xffd26b,
        emissive: 0xff9b1e,
        emissiveIntensity: 2.2,
      }),
      darkEye: new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.2 }),
      hoof: new THREE.MeshStandardMaterial({ color: 0x211c19, roughness: 0.6 }),
      flamingo: new THREE.MeshStandardMaterial({ color: 0xf490a3, roughness: 0.56 }),
      stork: new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: 0.58 }),
      parrot: new THREE.MeshStandardMaterial({ color: 0x2fc463, roughness: 0.54 }),
      beak: new THREE.MeshStandardMaterial({ color: 0xe6a139, roughness: 0.45 }),
    };
  }

  async loadMeshyCreatureGenerator() {
    // 1. Load bundled local rigged .glb wildlife models first (instant offline load)
    this.loadLocalWildlifeGlbs().catch(() => {});

    // 2. Load MeshyCharEngine.js + MeshyGraphics.js and sculpt organic high-poly SDF fantasy creatures
    try {
      const [loaded, loadedGfx] = await Promise.all([
        loadMeshyScript('meshy-char-engine', MESHY_URLS.char, [
          'MeshyCharEngine',
          'CharacterEngine',
          'CharEngine',
        ]),
        loadMeshyScript('meshy-graphics', MESHY_URLS.graphics, ['MeshyGraphics']),
      ]);

      const Gfx = loadedGfx ? (loadedGfx.exportValue || loadedGfx.module?.MeshyGraphics) : null;
      if (Gfx) {
        if (typeof Gfx.createSkinTextures === 'function') {
          try {
            const hideTex = Gfx.createSkinTextures(512);
            if (hideTex?.bumpMap) {
              for (const mk of ['stagCoat', 'foxCoat', 'wolfFur', 'golemStone', 'wargFur']) {
                if (this.mats[mk]) {
                  this.mats[mk].bumpMap = hideTex.bumpMap;
                  this.mats[mk].bumpScale = 0.015;
                  this.mats[mk].needsUpdate = true;
                }
              }
            }
          } catch (_) {}
        }
        if (typeof Gfx.createIrisTexture === 'function') {
          try {
            if (this.mats.amberEye) {
              this.mats.amberEye.map = Gfx.createIrisTexture('#d98622', 256);
              this.mats.amberEye.needsUpdate = true;
            }
            if (this.mats.crimsonEye) {
              this.mats.crimsonEye.map = Gfx.createIrisTexture('#cc1c1c', 256);
              this.mats.crimsonEye.needsUpdate = true;
            }
          } catch (_) {}
        }
      }

      const Engine = loaded ? (loaded.exportValue || loaded.module?.MeshyCharEngine) : null;
      if (!Engine || typeof Engine !== 'function') return;
      this.meshyCharEngine = Engine;

      const bakeMarchingCubesToStaticMesh = (root) => {
        const replacements = [];
        root.traverse((child) => {
          if (child.isMesh && child.geometry && typeof child.count === 'number' && child.field instanceof Float32Array) {
            const activeCount = Math.min(child.count, child.geometry.attributes.position?.count || 0);
            const geo = new THREE.BufferGeometry();
            if (activeCount > 0) {
              for (const attrName of ['position', 'normal', 'uv', 'color']) {
                const srcAttr = child.geometry.getAttribute(attrName);
                if (srcAttr && srcAttr.array) {
                  const itemSize = srcAttr.itemSize;
                  const sliced = srcAttr.array.slice(0, activeCount * itemSize);
                  geo.setAttribute(attrName, new THREE.BufferAttribute(sliced, itemSize));
                }
              }
              geo.computeBoundingBox();
              geo.computeBoundingSphere();
            }
            const staticMesh = new THREE.Mesh(geo, child.material);
            staticMesh.name = child.name || 'BakedMeshyBody';
            staticMesh.position.copy(child.position);
            staticMesh.rotation.copy(child.rotation);
            staticMesh.scale.copy(child.scale);
            staticMesh.castShadow = true;
            staticMesh.receiveShadow = true;
            replacements.push({ parent: child.parent, oldMesh: child, newMesh: staticMesh, activeCount });
          }
        });
        for (const rep of replacements) {
          if (rep.parent && rep.activeCount > 0) {
            rep.parent.add(rep.newMesh);
            rep.parent.remove(rep.oldMesh);
          } else if (rep.parent) {
            rep.parent.remove(rep.oldMesh);
          }
          rep.oldMesh.geometry?.dispose?.();
        }
        return replacements.some((r) => r.activeCount > 0);
      };

      const buildSdfCreature = (species) => {
        try {
          const sdf = new Engine(56);
          if (typeof sdf.addMuscleSegment !== 'function' || typeof sdf.compileBody !== 'function') {
            return null;
          }
          if (species === 'moss_golem') {
            sdf
              .addAnatomicalVolume({ center: [0, 1.35, 0], radii: [0.46, 0.42, 0.34], blend: 0.14 })
              .addAnatomicalVolume({ center: [0, 0.88, 0], radii: [0.28, 0.24, 0.24], blend: 0.12 })
              .addAnatomicalVolume({ center: [0, 1.88, 0.04], radii: [0.20, 0.20, 0.20], blend: 0.10 })
              .addMuscleSegment({ start: [-0.46, 1.48, 0], end: [-0.62, 0.82, 0.12], radiusStart: 0.16, radiusEnd: 0.19, blend: 0.10 })
              .addMuscleSegment({ start: [0.46, 1.48, 0], end: [0.62, 0.82, 0.12], radiusStart: 0.16, radiusEnd: 0.19, blend: 0.10 })
              .addMuscleSegment({ start: [-0.22, 0.82, 0], end: [-0.24, 0.14, 0], radiusStart: 0.16, radiusEnd: 0.14, blend: 0.09 })
              .addMuscleSegment({ start: [0.22, 0.82, 0], end: [0.24, 0.14, 0], radiusStart: 0.16, radiusEnd: 0.14, blend: 0.09 });
            const root = sdf.compileBody({ skinColor: 0x4d564c, boundingSize: 2.3 });
            const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 1), this.mats.golemRune);
            core.position.set(0, 1.35, 0.32);
            const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), this.mats.golemRune);
            eyeL.position.set(-0.08, 1.88, 0.21);
            const eyeR = eyeL.clone();
            eyeR.position.x = 0.08;
            root.add(core, eyeL, eyeR);
            return root;
          }
          if (species === 'ash_wraith') {
            sdf
              .addAnatomicalVolume({ center: [0, 1.38, 0], radii: [0.28, 0.34, 0.20], blend: 0.11 })
              .addAnatomicalVolume({ center: [0, 1.82, 0.02], radii: [0.16, 0.19, 0.17], blend: 0.08 })
              .addMuscleSegment({ start: [-0.28, 1.50, 0], end: [-0.42, 0.94, 0.15], radiusStart: 0.08, radiusEnd: 0.06, blend: 0.08 })
              .addMuscleSegment({ start: [0.28, 1.50, 0], end: [0.42, 0.94, 0.15], radiusStart: 0.08, radiusEnd: 0.06, blend: 0.08 })
              .addMuscleSegment({ start: [0, 1.12, 0], end: [0, 0.28, -0.10], radiusStart: 0.22, radiusEnd: 0.08, blend: 0.12 });
            if (typeof sdf.addTaperedStrand === 'function') {
              sdf.addTaperedStrand({ points: [[-0.1, 1.95, 0], [-0.18, 2.22, -0.04]], baseRadius: 0.045, color: 0x1b1824 });
              sdf.addTaperedStrand({ points: [[0.1, 1.95, 0], [0.18, 2.22, -0.04]], baseRadius: 0.045, color: 0x1b1824 });
            }
            const root = sdf.compileBody({ skinColor: 0x2a2433, boundingSize: 2.2 });
            const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), this.mats.wraithCore);
            eyeL.position.set(-0.06, 1.82, 0.16);
            const eyeR = eyeL.clone();
            eyeR.position.x = 0.06;
            const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 1), this.mats.wraithCore);
            orb.position.set(0, 1.38, 0.20);
            root.add(eyeL, eyeR, orb);
            return root;
          }
          if (species === 'shadow_warg') {
            sdf
              .addMuscleSegment({ start: [0, 0.72, -0.45], end: [0, 0.78, 0.42], radiusStart: 0.22, radiusEnd: 0.26, blend: 0.12 })
              .addAnatomicalVolume({ center: [0, 0.95, 0.56], radii: [0.16, 0.15, 0.22], blend: 0.09 })
              .addMuscleSegment({ start: [-0.16, 0.68, 0.30], end: [-0.16, 0.10, 0.32], radiusStart: 0.08, radiusEnd: 0.05, blend: 0.07 })
              .addMuscleSegment({ start: [0.16, 0.68, 0.30], end: [0.16, 0.10, 0.32], radiusStart: 0.08, radiusEnd: 0.05, blend: 0.07 })
              .addMuscleSegment({ start: [-0.16, 0.66, -0.34], end: [-0.16, 0.10, -0.36], radiusStart: 0.09, radiusEnd: 0.05, blend: 0.07 })
              .addMuscleSegment({ start: [0.16, 0.66, -0.34], end: [0.16, 0.10, -0.36], radiusStart: 0.09, radiusEnd: 0.05, blend: 0.07 });
            const root = sdf.compileBody({ skinColor: 0x1d1a24, boundingSize: 1.65 });
            const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 10), this.mats.crimsonEye);
            eyeL.position.set(-0.08, 0.99, 0.70);
            const eyeR = eyeL.clone();
            eyeR.position.x = 0.08;
            root.add(eyeL, eyeR);
            return root;
          }
          return null;
        } catch (_) {
          return null;
        }
      };

      for (const species of ['moss_golem', 'ash_wraith', 'shadow_warg']) {
        const spec = CREATURE_SPECS[species];
        const obj = buildSdfCreature(species);
        if (!obj) continue;
        if (!bakeMarchingCubesToStaticMesh(obj)) continue;
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(obj);
        const sz = new THREE.Vector3();
        box.getSize(sz);
        if (sz.y > 0.05) {
          const sc = spec.height / sz.y;
          obj.scale.multiplyScalar(sc);
          obj.updateMatrixWorld(true);
          const b2 = new THREE.Box3().setFromObject(obj);
          obj.position.y -= b2.min.y;
        }
        obj.traverse((c) => {
          if (c.isMesh) {
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        this.meshyCreatureTemplates.set(species, obj);
      }

      for (const ent of this.entities) {
        if (!ent.hasMeshyModel && !ent.isGlb && this.meshyCreatureTemplates.has(ent.species)) {
          const clone = this.meshyCreatureTemplates.get(ent.species).clone(true);
          this.applyBiomeTintToModel(clone, ent.species, ent.biomeVariant);
          while (ent.modelPivot.children.length > 0) {
            ent.modelPivot.remove(ent.modelPivot.children[0]);
          }
          ent.modelPivot.add(clone);
          ent.hasMeshyModel = true;
          ent.parts = null;
        }
      }
    } catch (_) {
      // Keep articulated 3D creature rigs cleanly
    }
  }

  async loadLocalWildlifeGlbs() {
    const glbMap = {
      stag: './models/Horse.glb',
      fox: './models/Fox.glb',
      flamingo: './models/Flamingo.glb',
      stork: './models/Stork.glb',
      parrot: './models/Parrot.glb',
    };
    const loader = new GLTFLoader();

    await Promise.all(
      Object.entries(glbMap).map(
        ([species, url]) =>
          new Promise((resolve) => {
            loader.load(
              url,
              (gltf) => {
                if (gltf && gltf.scene) {
                  const spec = CREATURE_SPECS[species];
                  gltf.scene.updateMatrixWorld(true);
                  const box = new THREE.Box3().setFromObject(gltf.scene);
                  const sz = new THREE.Vector3();
                  box.getSize(sz);
                  if (sz.y > 0.01 && Number.isFinite(sz.y)) {
                    const sc = spec.height / sz.y;
                    gltf.scene.scale.multiplyScalar(sc);
                    gltf.scene.updateMatrixWorld(true);
                    const b2 = new THREE.Box3().setFromObject(gltf.scene);
                    const ctr = new THREE.Vector3();
                    b2.getCenter(ctr);
                    gltf.scene.position.x -= ctr.x;
                    gltf.scene.position.z -= ctr.z;
                    if (!spec.isBird) gltf.scene.position.y -= b2.min.y;
                  }
                  gltf.scene.traverse((c) => {
                    if (c.isMesh) {
                      c.castShadow = true;
                      c.receiveShadow = true;
                    }
                  });
                  this.glbCreatureTemplates.set(species, {
                    scene: gltf.scene,
                    animations: gltf.animations || [],
                  });

                  // Upgrade any already-spawned entities of this species
                  for (const ent of this.entities) {
                    if (ent.species === species && !ent.isGlb) {
                      const upgraded = this.instantiateGlbCreature(species, ent.biomeVariant);
                      if (upgraded) {
                        while (ent.modelPivot.children.length > 0) {
                          ent.modelPivot.remove(ent.modelPivot.children[0]);
                        }
                        ent.modelPivot.add(upgraded.pivot);
                        ent.parts = null;
                        ent.mixer = upgraded.mixer;
                        ent.glbActions = upgraded.actions;
                        ent.activeGlbAction = upgraded.activeAction;
                        ent.isGlb = true;
                      }
                    }
                  }
                }
                resolve();
              },
              undefined,
              () => resolve()
            );
          })
      )
    );
  }

  applyBiomeTintToModel(root, species, variant) {
    if (!variant || variant === 'forest') return;
    let tintHex = null;
    if (variant === 'tundra') {
      if (species === 'fox' || species === 'wolf') tintHex = 0xe8f3f8;
      else if (species === 'moss_golem') tintHex = 0x9cd6eb;
      else if (species === 'stag') tintHex = 0xc9d2d8;
    } else if (variant === 'savanna') {
      if (species === 'stag') tintHex = 0xd9a156;
      else if (species === 'fox') tintHex = 0xe3b468;
      else if (species === 'moss_golem') tintHex = 0x8f5638;
    } else if (variant === 'sakura') {
      if (species === 'fox') tintHex = 0xffdbe8;
      else if (species === 'stag') tintHex = 0xf2d9d4;
      else if (species === 'stork') tintHex = 0xffeef4;
    } else if (variant === 'autumn') {
      if (species === 'stag') tintHex = 0xb55a30;
      else if (species === 'moss_golem') tintHex = 0x824c28;
    }
    if (!tintHex) return;

    root.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      const cloned = mats.map((m) => {
        if (!m.isMaterial || (m.emissiveIntensity && m.emissiveIntensity > 1.0)) return m;
        const c = m.clone();
        c.color.lerp(new THREE.Color(tintHex), 0.58);
        return c;
      });
      child.material = Array.isArray(child.material) ? cloned : cloned[0];
    });
  }

  instantiateGlbCreature(species, variant = 'forest') {
    const tpl = this.glbCreatureTemplates.get(species);
    if (!tpl) return null;
    const clone = SkeletonUtils.clone(tpl.scene);
    this.applyBiomeTintToModel(clone, species, variant);
    const pivot = new THREE.Group();
    pivot.add(clone);

    let mixer = null;
    const actions = {};
    let activeAction = null;
    if (tpl.animations.length > 0) {
      mixer = new THREE.AnimationMixer(clone);
      for (const clip of tpl.animations) {
        const act = mixer.clipAction(clip);
        actions[(clip.name || 'default').toLowerCase()] = act;
      }
      activeAction = actions.walk || actions.run || Object.values(actions)[0] || null;
      if (activeAction) activeAction.play();
    }
    return { pivot, parts: null, hasMeshyModel: false, isGlb: true, mixer, actions, activeAction };
  }

  /**
   * Generates a detailed, articulated 3D creature model with PBR shading,
   * joints, horns/antlers/tusks/wings, and expressive eyes for every species.
   */
  buildCreature3DModel(species, variant = 'forest') {
    if (this.glbCreatureTemplates.has(species)) {
      const hit = this.instantiateGlbCreature(species, variant);
      if (hit) return hit;
    }
    if (this.meshyCreatureTemplates.has(species)) {
      const pivot = new THREE.Group();
      const clone = this.meshyCreatureTemplates.get(species).clone(true);
      this.applyBiomeTintToModel(clone, species, variant);
      pivot.add(clone);
      return { pivot, parts: null, hasMeshyModel: true, isGlb: false, mixer: null, actions: null, activeAction: null };
    }

    const pivot = new THREE.Group();
    const markShadows = (g) => {
      g.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
        }
      });
    };

    // --- 1. SOARING BIRDS (Flamingo / Stork / Parrot) ---
    if (species === 'flamingo' || species === 'stork' || species === 'parrot') {
      const bodyMat =
        species === 'flamingo' ? this.mats.flamingo : species === 'stork' ? this.mats.stork : this.mats.parrot;
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.44, 6, 10), bodyMat);
      body.rotation.x = Math.PI / 2;

      const chest = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), bodyMat);
      chest.position.set(0, 0.02, 0.18);

      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.06, species === 'parrot' ? 0.16 : 0.42, 8),
        bodyMat
      );
      neck.rotation.x = 0.55;
      neck.position.set(0, 0.16, 0.34);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), bodyMat);
      head.position.set(0, species === 'parrot' ? 0.18 : 0.32, species === 'parrot' ? 0.36 : 0.48);

      const beak = new THREE.Mesh(
        new THREE.ConeGeometry(0.036, species === 'stork' ? 0.24 : 0.14, 6),
        this.mats.beak
      );
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, -0.01, 0.11);
      head.add(beak);

      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 5), bodyMat);
      tail.rotation.x = -Math.PI * 0.46;
      tail.scale.set(1.2, 1.0, 0.25);
      tail.position.set(0, 0.02, -0.38);

      const buildWing = (side) => {
        const wGroup = new THREE.Group();
        wGroup.position.set(side * 0.13, 0.05, 0.06);
        const inner = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.035, 0.24), bodyMat);
        inner.position.set(side * 0.21, 0, -0.02);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.16), bodyMat);
        tip.position.set(side * 0.54, 0, -0.06);
        tip.rotation.y = -side * 0.22;
        wGroup.add(inner, tip);
        return wGroup;
      };
      const wingL = buildWing(-1);
      const wingR = buildWing(1);

      pivot.add(body, chest, neck, head, tail, wingL, wingR);
      markShadows(pivot);
      return { pivot, parts: { wingL, wingR, head }, hasMeshyModel: false };
    }

    // --- 2. QUADRUPEDS (Stag, Fox, Boar, Wolf, Shadow Warg) ---
    if (species === 'stag' || species === 'fox' || species === 'boar' || species === 'wolf' || species === 'shadow_warg') {
      const isStag = species === 'stag';
      const isFox = species === 'fox';
      const isBoar = species === 'boar';
      const isWolf = species === 'wolf';
      const isWarg = species === 'shadow_warg';
      const s = isStag ? 1.05 : isBoar ? 0.85 : isWarg ? 0.98 : isFox ? 0.58 : 0.82;

      const coatMat = isStag
        ? this.mats.stagCoat
        : isFox
          ? this.mats.foxCoat
          : isBoar
            ? this.mats.boarCoat
            : isWarg
              ? this.mats.wargFur
              : this.mats.wolfFur;

      const bodyGroup = new THREE.Group();
      bodyGroup.position.y = (isBoar ? 0.64 : isStag ? 1.04 : 0.72) * s;
      pivot.add(bodyGroup);

      const torso = new THREE.Mesh(
        new THREE.CapsuleGeometry((isBoar ? 0.34 : 0.25) * s, (isBoar ? 0.65 : 0.84) * s, 6, 10),
        coatMat
      );
      torso.rotation.x = Math.PI / 2;
      bodyGroup.add(torso);

      // Chest ruff or belly patch
      if (isFox || isWolf || isStag) {
        const chestMat = isStag ? this.mats.stagBelly : this.mats.whiteFur;
        const chest = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s, 8, 8), chestMat);
        chest.position.set(0, -0.06 * s, 0.32 * s);
        bodyGroup.add(chest);
      }

      // Dorsal spikes on Shadow Warg or bristle ridge on Ironhorn Boar
      if (isWarg || isBoar) {
        const ridgeCount = 5;
        for (let i = 0; i < ridgeCount; i++) {
          const spike = new THREE.Mesh(
            new THREE.ConeGeometry((isWarg ? 0.065 : 0.045) * s, (isWarg ? 0.28 : 0.16) * s, 5),
            isWarg ? this.mats.wraithIron : coatMat
          );
          spike.position.set(0, (isBoar ? 0.34 : 0.28) * s, (0.34 - i * 0.17) * s);
          spike.rotation.x = -0.35;
          bodyGroup.add(spike);
        }
      }

      // Neck + Head Group
      const headPivot = new THREE.Group();
      headPivot.position.set(0, (isStag ? 0.24 : 0.12) * s, (isBoar ? 0.42 : 0.46) * s);
      bodyGroup.add(headPivot);

      if (isStag) {
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * s, 0.17 * s, 0.48 * s, 8), coatMat);
        neck.position.set(0, 0.16 * s, 0.08 * s);
        neck.rotation.x = 0.45;
        headPivot.add(neck);
      }

      const skull = new THREE.Mesh(
        new THREE.BoxGeometry(0.24 * s, 0.22 * s, 0.28 * s),
        coatMat
      );
      skull.position.set(0, (isStag ? 0.36 : 0.12) * s, (isStag ? 0.18 : 0.14) * s);
      headPivot.add(skull);

      const snout = new THREE.Mesh(
        new THREE.ConeGeometry(0.10 * s, 0.26 * s, 7),
        isBoar ? this.mats.hoof : coatMat
      );
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, -0.02 * s, 0.22 * s);
      skull.add(snout);

      // Eyes (Glowing crimson for Shadow Warg, amber for Boar/Wolf, dark for Stag/Fox)
      const eyeMat = isWarg ? this.mats.crimsonEye : isBoar || species === 'wolf' ? this.mats.amberEye : this.mats.darkEye;
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.026 * s, 6, 6), eyeMat);
      eyeL.position.set(-0.095 * s, 0.04 * s, 0.11 * s);
      const eyeR = eyeL.clone();
      eyeR.position.x = 0.095 * s;
      skull.add(eyeL, eyeR);

      // Ears
      const earGeo = new THREE.ConeGeometry(0.055 * s, 0.15 * s, 5);
      const earL = new THREE.Mesh(earGeo, coatMat);
      earL.position.set(-0.095 * s, 0.14 * s, -0.04 * s);
      earL.rotation.z = 0.32;
      const earR = earL.clone();
      earR.position.x = 0.095 * s;
      earR.rotation.z = -0.32;
      skull.add(earL, earR);

      // Antlers (Stag), Tusks (Boar), or Curved Horns (Shadow Warg)
      if (isStag) {
        for (const side of [-1, 1]) {
          const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.02 * s, 0.03 * s, 0.56 * s, 6), this.mats.antler);
          beam.position.set(side * 0.13 * s, 0.30 * s, -0.04 * s);
          beam.rotation.z = -side * 0.42;
          beam.rotation.x = -0.25;
          const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.014 * s, 0.02 * s, 0.26 * s, 5), this.mats.antler);
          tine.position.set(side * 0.20 * s, 0.36 * s, 0.05 * s);
          tine.rotation.x = 0.5;
          skull.add(beam, tine);
        }
      } else if (isBoar) {
        for (const side of [-1, 1]) {
          const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.032 * s, 0.24 * s, 6), this.mats.boarTusk);
          tusk.position.set(side * 0.11 * s, -0.04 * s, 0.24 * s);
          tusk.rotation.set(0.35, 0, -side * 0.65);
          skull.add(tusk);
        }
      } else if (isWarg) {
        for (const side of [-1, 1]) {
          const horn = new THREE.Mesh(new THREE.ConeGeometry(0.042 * s, 0.32 * s, 6), this.mats.wraithIron);
          horn.position.set(side * 0.11 * s, 0.18 * s, -0.06 * s);
          horn.rotation.set(-0.55, 0, -side * 0.38);
          skull.add(horn);
        }
      }

      // Tail
      const tailMat = isFox ? this.mats.whiteFur : coatMat;
      const tail = new THREE.Mesh(
        new THREE.CapsuleGeometry((isFox ? 0.08 : 0.055) * s, (isStag ? 0.14 : 0.42) * s, 4, 6),
        tailMat
      );
      tail.position.set(0, 0.06 * s, -0.56 * s);
      tail.rotation.x = isStag ? 0.6 : 1.05;
      bodyGroup.add(tail);

      // 4 Articulated Legs
      const legLen = (isBoar ? 0.52 : isStag ? 0.92 : 0.62) * s;
      const legs = [];
      const legOffsets = [
        [-0.16 * s, -0.1 * s, 0.34 * s],
        [0.16 * s, -0.1 * s, 0.34 * s],
        [-0.16 * s, -0.1 * s, -0.34 * s],
        [0.16 * s, -0.1 * s, -0.34 * s],
      ];
      for (const [lx, ly, lz] of legOffsets) {
        const legPivot = new THREE.Group();
        legPivot.position.set(lx, bodyGroup.position.y + ly, lz);
        const legMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * s, 0.038 * s, legLen, 7), coatMat);
        legMesh.position.y = -legLen * 0.45;
        const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.044 * s, 0.048 * s, 0.08 * s, 6), this.mats.hoof);
        hoof.position.y = -legLen * 0.9;
        legPivot.add(legMesh, hoof);
        pivot.add(legPivot);
        legs.push(legPivot);
      }

      markShadows(pivot);
      return { pivot, parts: { bodyGroup, headPivot, legs, eyeMat }, hasMeshyModel: false };
    }

    // --- 3. BIPEDAL FANTASY CREATURES (Moss Guardian Golem, Blighted Raider, Ash Sentinel) ---
    const isGolem = species === 'moss_golem';
    const isWraith = species === 'ash_wraith';
    const scale = isGolem ? 1.38 : isWraith ? 1.12 : 0.85;

    const torsoMat = isGolem ? this.mats.golemStone : isWraith ? this.mats.wraithIron : this.mats.impSkin;
    const accentMat = isGolem ? this.mats.golemMoss : isWraith ? this.mats.wraithCloak : this.mats.impArmor;
    const coreMat = isGolem ? this.mats.golemRune : isWraith ? this.mats.wraithCore : this.mats.crimsonEye;

    const bodyGroup = new THREE.Group();
    bodyGroup.position.y = 0.92 * scale;
    pivot.add(bodyGroup);

    const torso = new THREE.Mesh(
      isGolem
        ? new THREE.DodecahedronGeometry(0.42 * scale, 0)
        : new THREE.CylinderGeometry(0.24 * scale, 0.16 * scale, 0.56 * scale, 8),
      torsoMat
    );
    torso.position.y = 0.28 * scale;
    bodyGroup.add(torso);

    // Moss crown / Cloak / Leather harness
    const mantle = new THREE.Mesh(
      isWraith ? new THREE.ConeGeometry(0.38 * scale, 0.95 * scale, 8, 1, true) : new THREE.CylinderGeometry(0.29 * scale, 0.25 * scale, 0.24 * scale, 8),
      accentMat
    );
    mantle.position.set(0, isWraith ? 0.08 * scale : 0.44 * scale, isWraith ? -0.06 * scale : 0);
    bodyGroup.add(mantle);

    if (isGolem || isWraith) {
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.12 * scale, 0), coreMat);
      core.position.set(0, 0.32 * scale, 0.28 * scale);
      bodyGroup.add(core);
    }

    // Head
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.62 * scale, 0);
    bodyGroup.add(headPivot);

    const headMesh = new THREE.Mesh(
      isGolem ? new THREE.DodecahedronGeometry(0.20 * scale, 0) : new THREE.SphereGeometry(0.17 * scale, 10, 8),
      torsoMat
    );
    headMesh.position.y = 0.14 * scale;
    headPivot.add(headMesh);

    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.032 * scale, 6, 6), coreMat);
    eyeL.position.set(-0.065 * scale, 0.15 * scale, 0.15 * scale);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.065 * scale;
    headPivot.add(eyeL, eyeR);

    if (species === 'thorn_imp') {
      // Pointed ears
      for (const side of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045 * scale, 0.18 * scale, 5), torsoMat);
        ear.position.set(side * 0.18 * scale, 0.16 * scale, 0);
        ear.rotation.z = -side * 1.1;
        headPivot.add(ear);
      }
    } else if (isWraith) {
      // Horned Shadow Crown
      for (const side of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.045 * scale, 0.28 * scale, 6), this.mats.wraithIron);
        horn.position.set(side * 0.12 * scale, 0.30 * scale, 0);
        horn.rotation.z = -side * 0.42;
        headPivot.add(horn);
      }
    }

    // Arms + Weapon / Boulder Fists
    const armL = new THREE.Group();
    armL.position.set(-0.36 * scale, 0.46 * scale, 0);
    const armMeshL = new THREE.Mesh(
      new THREE.CapsuleGeometry(isGolem ? 0.12 * scale : 0.065 * scale, 0.44 * scale, 5, 7),
      torsoMat
    );
    armMeshL.position.y = -0.24 * scale;
    armL.add(armMeshL);

    const armR = new THREE.Group();
    armR.position.set(0.36 * scale, 0.46 * scale, 0);
    const armMeshR = armMeshL.clone();
    armR.add(armMeshR);

    if (species === 'thorn_imp' || isWraith) {
      const weaponMat = isWraith ? this.mats.wraithCore : this.mats.impArmor;
      const weapon = new THREE.Mesh(
        new THREE.BoxGeometry(0.06 * scale, 0.72 * scale, 0.08 * scale),
        weaponMat
      );
      weapon.position.set(0, -0.45 * scale, 0.26 * scale);
      weapon.rotation.x = Math.PI * 0.42;
      armR.add(weapon);
    }

    bodyGroup.add(armL, armR);

    // Legs (2 sturdy bipedal limbs; Ash Wraith hovers with shadow wisps)
    const legs = [];
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.16 * scale, bodyGroup.position.y - 0.02 * scale, 0);
      const legMesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(isGolem ? 0.12 * scale : 0.075 * scale, 0.56 * scale, 5, 7),
        isWraith ? accentMat : torsoMat
      );
      legMesh.position.y = -0.40 * scale;
      leg.add(legMesh);
      pivot.add(leg);
      legs.push(leg);
    }

    markShadows(pivot);
    return { pivot, parts: { bodyGroup, headPivot, armL, armR, legs, isBiped: true, isGolem, isWraith }, hasMeshyModel: false };
  }

  getVariantDisplayName(species, specName, variant) {
    if (variant === 'tundra') {
      if (species === 'fox') return 'Arctic Snow Fox';
      if (species === 'wolf') return 'Frostfang Wolf';
      if (species === 'moss_golem') return 'Glacier Sentinel';
      if (species === 'stag') return 'Elderfrost Elk';
    } else if (variant === 'savanna') {
      if (species === 'stag') return 'Sunfire Gazelle';
      if (species === 'fox') return 'Golden Jackal';
      if (species === 'moss_golem') return 'Redstone Colossus';
      if (species === 'boar') return 'Savanna Warthog';
    } else if (variant === 'sakura') {
      if (species === 'fox') return 'Sakura Spirit Fox';
      if (species === 'stork') return 'Blossom Crane';
      if (species === 'moss_golem') return 'Jade Shrine Guardian';
    } else if (variant === 'autumn') {
      if (species === 'stag') return 'Crimsonhart Stag';
      if (species === 'moss_golem') return 'Amberbark Guardian';
    }
    return specName;
  }

  spawnEntity(chunkList, species, x, y, z, herdCenterX, herdCenterZ, rng, biomeVariant = 'forest') {
    const spec = CREATURE_SPECS[species] || CREATURE_SPECS.stag;
    const root = new THREE.Group();
    const modelPivot = new THREE.Group();
    root.add(modelPivot);
    root.position.set(x, y, z);

    const visual = this.buildCreature3DModel(species, biomeVariant);
    modelPivot.add(visual.pivot);

    const ent = {
      id: `${species}_${Math.round(x)}_${Math.round(z)}_${Math.floor(rng() * 9999)}`,
      species,
      biomeVariant,
      name: this.getVariantDisplayName(species, spec.name, biomeVariant),
      disposition: spec.disposition, // 'passive' | 'neutral' | 'hostile'
      provoked: false,
      isBird: spec.isBird,
      maxHp: spec.maxHp,
      hp: spec.maxHp,
      damage: spec.damage,
      aggroRange: spec.aggroRange || 0,
      attackRange: spec.attackRange || 2.2,
      dropFruit: spec.dropFruit,
      root,
      modelPivot,
      parts: visual.parts,
      hasMeshyModel: visual.hasMeshyModel,
      isGlb: Boolean(visual.isGlb),
      mixer: visual.mixer || null,
      glbActions: visual.actions || null,
      activeGlbAction: visual.activeAction || null,
      state: spec.isBird ? WILDLIFE_STATES.SOAR_FLY : WILDLIFE_STATES.WANDER_WALK,
      heading: rng() * Math.PI * 2,
      stateTimer: 3 + rng() * 6,
      thirstTimer: 12 + rng() * 24,
      attackCooldown: 0,
      windupTimer: 0,
      hitFlashTimer: 0,
      knockVx: 0,
      knockVz: 0,
      drinkTarget: null,
      herdCenterX,
      herdCenterZ,
      baseSpeed: spec.baseSpeed,
      fleeSpeed: spec.fleeSpeed || 11.0,
      chaseSpeed: spec.chaseSpeed || 9.5,
      orbitRadius: 24 + rng() * 34,
      orbitAngle: rng() * Math.PI * 2,
      altitudeOffset: 16 + rng() * 24,
      phase: rng() * 12,
      rippleCooldown: 0,
      dustCooldown: 0,
    };

    this.scene.add(root);
    chunkList.push(ent);
    this.entities.push(ent);
  }

  onChunkLoaded(cx, cz, minY = 0) {
    const key = `${cx},${cz}`;
    if (this.chunkEntities.has(key)) return;

    const seed = ((cx * 49157) ^ (cz * 98317) ^ 0x9e3779b9) >>> 0;
    const rng = createSeededRng(seed);
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;
    const list = [];

    const chunkCenterX = originX + CHUNK_SIZE * 0.5;
    const chunkCenterZ = originZ + CHUNK_SIZE * 0.5;
    const chunkBiome = getBiomeWeights(chunkCenterX, chunkCenterZ).dominant;

    const isStarterChunk = cx === 0 && cz === 0;
    const isHeroPondChunk = cx === 0 && cz === -1;

    if (isStarterChunk) {
      for (let i = 0; i < 3; i++) {
        const hx = -14 + i * 4.5 + (rng() - 0.5) * 3;
        const hz = -28 + (rng() - 0.5) * 6;
        this.spawnEntity(list, 'stag', hx, Math.max(0.2, getTerrainHeight(hx, hz)), hz, -14, -28, rng, 'forest');
      }
      this.spawnEntity(list, 'fox', 13, getTerrainHeight(13, -24), -24, 13, -24, rng, 'forest');

      const bx = -24;
      const bz = -18;
      this.spawnEntity(list, 'boar', bx, getTerrainHeight(bx, bz), bz, bx, bz, rng, 'forest');
      const wx = 26;
      const wz = -22;
      this.spawnEntity(list, 'wolf', wx, getTerrainHeight(wx, wz), wz, wx, wz, rng, 'forest');

      const ix = 42;
      const iz = -46;
      this.spawnEntity(list, 'thorn_imp', ix, getTerrainHeight(ix, iz), iz, ix, iz, rng, 'forest');
    }

    if (isHeroPondChunk) {
      for (let i = 0; i < 2; i++) {
        const hx = 34 + i * 5;
        const hz = -54 + i * 4;
        this.spawnEntity(list, 'stag', hx, Math.max(0.2, getTerrainHeight(hx, hz)), hz, 34, -54, rng, 'forest');
      }
      this.spawnEntity(list, 'moss_golem', -12, getTerrainHeight(-12, -38), -38, -12, -38, rng, 'forest');
      this.spawnEntity(list, 'shadow_warg', -32, getTerrainHeight(-32, -64), -64, -32, -64, rng, 'forest');

      this.spawnEntity(list, 'flamingo', 18, 22, -68, 18, -68, rng, 'forest');
      this.spawnEntity(list, 'flamingo', 24, 24, -64, 18, -68, rng, 'forest');
      this.spawnEntity(list, 'stork', 10, 28, -74, 18, -68, rng, 'forest');
      this.spawnEntity(list, 'parrot', 6, 19, -52, 12, -56, rng, 'forest');
    }

    if (!isStarterChunk && !isHeroPondChunk && minY < 62) {
      // 1. Passive Stag / Gazelle / Elk Herd
      if (rng() < 0.50) {
        const cxSpot = originX + CHUNK_SIZE * (0.25 + rng() * 0.5);
        const czSpot = originZ + CHUNK_SIZE * (0.25 + rng() * 0.5);
        const h = getTerrainHeight(cxSpot, czSpot);
        const n = getTerrainNormal(cxSpot, czSpot);
        if (h > 1.0 && h < 36 && n.y > 0.86) {
          const herdSize = 2 + (rng() < 0.4 ? 1 : 0);
          for (let i = 0; i < herdSize; i++) {
            const hx = cxSpot + (rng() - 0.5) * 14;
            const hz = czSpot + (rng() - 0.5) * 14;
            const hy = getTerrainHeight(hx, hz);
            if (hy > 0.3 && hy < 40) {
              this.spawnEntity(list, 'stag', hx, hy, hz, cxSpot, czSpot, rng, chunkBiome);
            }
          }
        }
      }

      // 2. Passive Biome Fox (Snow Fox / Spirit Fox / Jackal / Meadow Fox)
      if (rng() < 0.45) {
        const fx = originX + CHUNK_SIZE * (0.2 + rng() * 0.6);
        const fz = originZ + CHUNK_SIZE * (0.2 + rng() * 0.6);
        const fh = getTerrainHeight(fx, fz);
        const fn = getTerrainNormal(fx, fz);
        if (fh > 0.8 && fh < 44 && fn.y > 0.82) {
          this.spawnEntity(list, 'fox', fx, fh, fz, fx, fz, rng, chunkBiome);
        }
      }

      // 3. Neutral Mobs (Ironhorn Boar / Timber or Frost Wolf / Moss or Glacier Sentinel)
      if (rng() < 0.58) {
        const nx = originX + CHUNK_SIZE * (0.2 + rng() * 0.6);
        const nz = originZ + CHUNK_SIZE * (0.2 + rng() * 0.6);
        const nh = getTerrainHeight(nx, nz);
        const nn = getTerrainNormal(nx, nz);
        if (nh > 1.2 && nh < 46 && nn.y > 0.80) {
          const pick = rng();
          const neutralSpecies =
            chunkBiome === 'tundra'
              ? (pick < 0.62 ? 'wolf' : 'moss_golem')
              : chunkBiome === 'savanna'
                ? (pick < 0.55 ? 'boar' : 'moss_golem')
                : pick < 0.42 ? 'boar' : pick < 0.78 ? 'wolf' : 'moss_golem';
          this.spawnEntity(list, neutralSpecies, nx, nh, nz, nx, nz, rng, chunkBiome);
          if (neutralSpecies === 'wolf' && rng() < 0.58) {
            const wx2 = nx + 4.5;
            const wz2 = nz + 3.5;
            this.spawnEntity(list, 'wolf', wx2, getTerrainHeight(wx2, wz2), wz2, nx, nz, rng, chunkBiome);
          }
        }
      }

      // 4. Hostile Mobs (Shadow Warg / Blighted Raider / Ash Sentinel)
      if (rng() < 0.54) {
        const ex = originX + CHUNK_SIZE * (0.2 + rng() * 0.6);
        const ez = originZ + CHUNK_SIZE * (0.2 + rng() * 0.6);
        const eh = getTerrainHeight(ex, ez);
        const en = getTerrainNormal(ex, ez);
        if (eh > 1.5 && eh < 65 && en.y > 0.76) {
          const hostileSpecies = eh > 28 ? 'ash_wraith' : rng() < 0.5 ? 'shadow_warg' : 'thorn_imp';
          this.spawnEntity(list, hostileSpecies, ex, eh, ez, ex, ez, rng, chunkBiome);
        }
      }

      // 5. Soaring Bird Flocks
      if (rng() < 0.56) {
        const bx = originX + CHUNK_SIZE * (0.3 + rng() * 0.4);
        const bz = originZ + CHUNK_SIZE * (0.3 + rng() * 0.4);
        const birdTypes =
          chunkBiome === 'sakura'
            ? ['stork', 'flamingo']
            : chunkBiome === 'tundra'
              ? ['stork']
              : minY < 0
                ? ['flamingo', 'stork', 'parrot']
                : ['stork', 'parrot'];
        const species = birdTypes[Math.floor(rng() * birdTypes.length)];
        const flockCount = 2 + (rng() < 0.4 ? 1 : 0);
        for (let i = 0; i < flockCount; i++) {
          const sx = bx + (rng() - 0.5) * 18;
          const sz = bz + (rng() - 0.5) * 18;
          const ground = Math.max(0, getTerrainHeight(sx, sz));
          this.spawnEntity(list, species, sx, ground + 22 + rng() * 14, sz, bx, bz, rng, chunkBiome);
        }
      }
    }

    this.chunkEntities.set(key, list);
  }

  onChunkUnloaded(cx, cz) {
    const key = `${cx},${cz}`;
    const list = this.chunkEntities.get(key);
    if (!list) return;

    for (const ent of list) {
      if (ent.mixer) {
        ent.mixer.stopAllAction();
        ent.mixer.uncacheRoot(ent.root);
      }
      this.scene.remove(ent.root);
      const idx = this.entities.indexOf(ent);
      if (idx !== -1) this.entities.splice(idx, 1);
    }
    this.chunkEntities.delete(key);
  }

  findNearbyShoreline(x, z) {
    let best = null;
    let bestScore = Infinity;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      for (const dist of [14, 28, 44, 60]) {
        const tx = x + Math.cos(ang) * dist;
        const tz = z + Math.sin(ang) * dist;
        const h = getTerrainHeight(tx, tz);
        if (h >= -0.08 && h <= 0.55) {
          const score = dist + Math.abs(h - 0.15) * 10;
          if (score < bestScore) {
            bestScore = score;
            best = { x: tx, z: tz };
          }
        }
      }
    }
    return best;
  }

  initDustParticles() {
    const positions = new Float32Array(MAX_DUST_PARTICLES * 3);
    this.dustData = [];
    for (let i = 0; i < MAX_DUST_PARTICLES; i++) {
      positions[i * 3 + 1] = -999;
      this.dustData.push({ active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.7 });
    }
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: 0xd9c29c,
      size: 0.42,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(this.dustGeo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);
    this.dustCursor = 0;
  }

  initCombatParticles() {
    const positions = new Float32Array(MAX_COMBAT_PARTICLES * 3);
    this.sparkData = [];
    for (let i = 0; i < MAX_COMBAT_PARTICLES; i++) {
      positions[i * 3 + 1] = -999;
      this.sparkData.push({ active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5 });
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.sparkMat = new THREE.PointsMaterial({
      color: 0xffc65c,
      size: 0.34,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);
    this.sparkCursor = 0;
  }

  spawnCombatSparks(x, y, z, count = 12) {
    for (let i = 0; i < count; i++) {
      const p = this.sparkData[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_COMBAT_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 4.5;
      p.active = true;
      p.x = x;
      p.y = y + 0.85;
      p.z = z;
      p.vx = Math.cos(a) * spd;
      p.vy = 1.5 + Math.random() * 3.5;
      p.vz = Math.sin(a) * spd;
      p.life = 0;
      p.maxLife = 0.32 + Math.random() * 0.25;
    }
  }

  spawnDust(x, y, z, heading) {
    for (let i = 0; i < 3; i++) {
      const p = this.dustData[this.dustCursor];
      this.dustCursor = (this.dustCursor + 1) % MAX_DUST_PARTICLES;
      p.active = true;
      p.x = x - Math.sin(heading) * 0.55 + (Math.random() - 0.5) * 0.45;
      p.y = y + 0.14 + Math.random() * 0.16;
      p.z = z - Math.cos(heading) * 0.55 + (Math.random() - 0.5) * 0.45;
      p.vx = (Math.random() - 0.5) * 1.4 - Math.sin(heading) * 1.2;
      p.vy = 0.75 + Math.random() * 1.1;
      p.vz = (Math.random() - 0.5) * 1.4 - Math.cos(heading) * 1.2;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.35;
    }
  }

  initFireflies() {
    const count = 220;
    const positions = new Float32Array(count * 3);
    this.fireflyOffsets = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.fireflyOffsets[i * 3] = (Math.random() - 0.5) * 95;
      this.fireflyOffsets[i * 3 + 1] = 0.6 + Math.random() * 9.5;
      this.fireflyOffsets[i * 3 + 2] = (Math.random() - 0.5) * 95;
      positions[i * 3] = this.fireflyOffsets[i * 3];
      positions[i * 3 + 1] = this.fireflyOffsets[i * 3 + 1];
      positions[i * 3 + 2] = this.fireflyOffsets[i * 3 + 2];
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.fireflyMat = new THREE.PointsMaterial({
      color: new THREE.Color(0xffe178).multiplyScalar(2.4),
      size: 0.36,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.fireflies = new THREE.Points(geom, this.fireflyMat);
    this.scene.add(this.fireflies);
  }

  getStagPositions() {
    return this.groundPositions;
  }

  /**
   * Player melee sweep against nearby ground creatures.
   * Passive mobs bolt in fear, Neutral mobs become provoked and attack back,
   * Hostile mobs stagger and counter-attack.
   */
  handlePlayerAttack(playerPos, facingYaw, damage, propsManager, onMobDefeated) {
    const fwdX = -Math.sin(facingYaw);
    const fwdZ = -Math.cos(facingYaw);
    let hitCount = 0;
    let defeatedName = '';

    for (let i = this.entities.length - 1; i >= 0; i--) {
      const ent = this.entities[i];
      if (ent.isBird) continue;

      const dx = ent.root.position.x - playerPos.x;
      const dz = ent.root.position.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 3.75 || Math.abs(ent.root.position.y - playerPos.y) > 3.2) continue;

      const dot = dist > 0.05 ? (dx * fwdX + dz * fwdZ) / dist : 1.0;
      if (dist > 1.75 && dot < 0.15) continue;

      hitCount++;
      ent.hp = Math.max(0, ent.hp - damage);
      ent.hitFlashTimer = 0.22;
      ent.state = WILDLIFE_STATES.STAGGER_HIT;
      ent.stateTimer = 0.32;
      const kbDirX = dist > 0.05 ? dx / dist : fwdX;
      const kbDirZ = dist > 0.05 ? dz / dist : fwdZ;
      ent.knockVx = kbDirX * 8.5;
      ent.knockVz = kbDirZ * 8.5;

      this.spawnCombatSparks(ent.root.position.x, ent.root.position.y, ent.root.position.z, 14);

      if (ent.hp <= 0) {
        defeatedName = ent.name;
        this.spawnCombatSparks(ent.root.position.x, ent.root.position.y, ent.root.position.z, 24);
        if (propsManager && ent.dropFruit) {
          propsManager.spawnFruitDrop(
            ent.dropFruit,
            ent.root.position.x,
            ent.root.position.y + 0.8,
            ent.root.position.z
          );
        }
        if (ent.mixer) {
          ent.mixer.stopAllAction();
          ent.mixer.uncacheRoot(ent.root);
        }
        this.scene.remove(ent.root);
        this.entities.splice(i, 1);
        for (const list of this.chunkEntities.values()) {
          const ci = list.indexOf(ent);
          if (ci !== -1) list.splice(ci, 1);
        }
        if (onMobDefeated) onMobDefeated(ent.name, ent.disposition);
        continue;
      }

      if (ent.disposition === 'passive') {
        ent.state = WILDLIFE_STATES.FLEE_GALLOP;
        ent.stateTimer = 6.0;
        ent.heading = Math.atan2(kbDirX, kbDirZ);
      } else if (ent.disposition === 'neutral') {
        // Neutral mob (and nearby same-species packmates) retaliate ONLY because player attacked!
        ent.provoked = true;
        ent.state = WILDLIFE_STATES.CHASE_TARGET;
        ent.stateTimer = 14.0;
        for (const other of this.entities) {
          if (
            other !== ent &&
            other.species === ent.species &&
            Math.hypot(other.root.position.x - ent.root.position.x, other.root.position.z - ent.root.position.z) < 16
          ) {
            other.provoked = true;
            other.state = WILDLIFE_STATES.CHASE_TARGET;
            other.stateTimer = 14.0;
          }
        }
      } else if (ent.disposition === 'hostile') {
        ent.state = WILDLIFE_STATES.CHASE_TARGET;
      }
    }

    return { hitCount, defeatedName };
  }

  getNearestMobTelemetry(playerPos) {
    let best = null;
    let bestScore = Infinity;

    for (const ent of this.entities) {
      if (ent.isBird) continue;
      const d = Math.hypot(ent.root.position.x - playerPos.x, ent.root.position.z - playerPos.z);
      if (d > 16) continue;
      const isAggro = ent.disposition === 'hostile' || ent.provoked;
      const score = d - (isAggro ? 5.0 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = {
          name: ent.name,
          tier: ent.provoked ? 'provoked' : ent.disposition,
          hp: Math.round(ent.hp),
          maxHp: ent.maxHp,
          dist: Math.round(d),
        };
      }
    }
    return best;
  }

  update(dt, elapsed, playerPos, fireflyGlow, waterManager, propsManager, playerIsSprinting = false, onPlayerHit = null) {
    this.groundPositions.length = 0;

    for (let idx = 0; idx < this.entities.length; idx++) {
      const ent = this.entities[idx];
      const pos = ent.root.position;
      const distPlayer = Math.hypot(pos.x - playerPos.x, pos.z - playerPos.z);

      if (distPlayer > this.maxVisibleDistance) {
        ent.root.visible = false;
        continue;
      }
      ent.root.visible = true;

      if (ent.isBird) {
        ent.state = WILDLIFE_STATES.SOAR_FLY;
        const angularSpeed = ent.baseSpeed / Math.max(18, ent.orbitRadius);
        ent.orbitAngle += angularSpeed * dt;

        const targetX = ent.herdCenterX + Math.cos(ent.orbitAngle) * ent.orbitRadius;
        const targetZ = ent.herdCenterZ + Math.sin(ent.orbitAngle) * ent.orbitRadius;
        const ground = Math.max(0.0, getTerrainHeight(targetX, targetZ));
        const targetY = ground + ent.altitudeOffset + Math.sin(elapsed * 0.8 + ent.phase) * 2.5;

        ent.heading = Math.atan2(targetX - pos.x, targetZ - pos.z);
        pos.x = THREE.MathUtils.lerp(pos.x, targetX, Math.min(1, dt * 3.5));
        pos.z = THREE.MathUtils.lerp(pos.z, targetZ, Math.min(1, dt * 3.5));
        pos.y = THREE.MathUtils.lerp(pos.y, targetY, Math.min(1, dt * 2.2));

        ent.root.rotation.y = ent.heading;
        ent.modelPivot.rotation.z = -0.24;

        if (ent.mixer) {
          ent.mixer.update(dt * (1.05 + Math.sin(elapsed + ent.phase) * 0.12));
        } else if (ent.parts && ent.parts.wingL && ent.parts.wingR) {
          const flapCycle = Math.sin(elapsed * 0.7 + ent.phase) > -0.35;
          const flap = Math.sin(elapsed * 8.5 + ent.phase) * (flapCycle ? 0.58 : 0.08);
          ent.parts.wingL.rotation.z = flap;
          ent.parts.wingR.rotation.z = -flap;
        }
        continue;
      }

      // Ground Entities (Passive + Neutral + Hostile)
      this.groundPositions.push(pos);
      if (ent.rippleCooldown > 0) ent.rippleCooldown -= dt;
      if (ent.dustCooldown > 0) ent.dustCooldown -= dt;
      if (ent.attackCooldown > 0) ent.attackCooldown -= dt;
      if (ent.hitFlashTimer > 0) ent.hitFlashTimer -= dt;
      ent.stateTimer -= dt;
      ent.thirstTimer -= dt;

      // Apply knockback decay if struck
      if (Math.hypot(ent.knockVx, ent.knockVz) > 0.2) {
        pos.x += ent.knockVx * dt;
        pos.z += ent.knockVz * dt;
        const kDecay = Math.exp(-9.0 * dt);
        ent.knockVx *= kDecay;
        ent.knockVz *= kDecay;
      }

      const isAggroActive =
        ent.disposition === 'hostile' || (ent.disposition === 'neutral' && ent.provoked);

      // Visual Hit Flash feedback
      if (ent.hitFlashTimer > 0) {
        const s = 1.0 + Math.sin(ent.hitFlashTimer * 38) * 0.06;
        ent.modelPivot.scale.set(s, s, s);
      } else {
        ent.modelPivot.scale.set(1, 1, 1);
      }

      // Aggro Acquisition & De-aggro Check
      if (isAggroActive && ent.state !== WILDLIFE_STATES.STAGGER_HIT) {
        if (distPlayer <= ent.aggroRange && Math.abs(pos.y - playerPos.y) < 12) {
          if (
            ent.state !== WILDLIFE_STATES.ATTACK_WINDUP &&
            ent.state !== WILDLIFE_STATES.ATTACK_STRIKE
          ) {
            ent.state = WILDLIFE_STATES.CHASE_TARGET;
          }
        } else if (distPlayer > ent.aggroRange + 12) {
          if (ent.disposition === 'neutral') ent.provoked = false;
          ent.state = WILDLIFE_STATES.WANDER_WALK;
        }
      } else if (ent.disposition === 'passive') {
        const alertRadius = playerIsSprinting ? 25 : 12.5;
        const foxAlert = ent.species === 'fox' ? alertRadius + 3 : alertRadius;
        if (distPlayer < foxAlert && ent.state !== WILDLIFE_STATES.FLEE_GALLOP) {
          ent.state = WILDLIFE_STATES.FLEE_GALLOP;
          ent.stateTimer = 4.2 + Math.random() * 2.5;
          ent.heading = Math.atan2(pos.x - playerPos.x, pos.z - playerPos.z) + (Math.random() - 0.5) * 0.45;
          ent.drinkTarget = null;

          for (const other of this.entities) {
            if (other !== ent && !other.isBird && other.disposition === 'passive' && other.state !== WILDLIFE_STATES.FLEE_GALLOP) {
              const hd = Math.hypot(other.root.position.x - pos.x, other.root.position.z - pos.z);
              if (hd < 18) {
                other.state = WILDLIFE_STATES.FLEE_GALLOP;
                other.stateTimer = 3.8 + Math.random() * 2.0;
                other.heading = ent.heading + (Math.random() - 0.5) * 0.35;
                other.drinkTarget = null;
              }
            }
          }
        }
      }

      // Passive & Calm Neutral Thirst Check
      if (
        !isAggroActive &&
        ent.thirstTimer <= 0 &&
        ent.state !== WILDLIFE_STATES.FLEE_GALLOP &&
        ent.state !== WILDLIFE_STATES.DRINK_WATER &&
        ent.state !== WILDLIFE_STATES.STAGGER_HIT
      ) {
        const shore = this.findNearbyShoreline(pos.x, pos.z);
        if (shore) {
          ent.state = WILDLIFE_STATES.DRINK_WATER;
          ent.drinkTarget = shore;
          ent.stateTimer = 14.0;
        } else {
          ent.thirstTimer = 10.0;
        }
      }

      // State Machine Step
      let moveSpeed = 0;
      let headDip = 0;
      let windupPose = 0;

      if (ent.state === WILDLIFE_STATES.STAGGER_HIT) {
        moveSpeed = 0;
        if (ent.stateTimer <= 0) {
          ent.state = isAggroActive ? WILDLIFE_STATES.CHASE_TARGET : WILDLIFE_STATES.WANDER_WALK;
          ent.stateTimer = 4.0;
        }
      } else if (ent.state === WILDLIFE_STATES.ATTACK_WINDUP) {
        moveSpeed = 0;
        ent.heading = Math.atan2(playerPos.x - pos.x, playerPos.z - pos.z);
        ent.windupTimer -= dt;
        windupPose = 1.0;
        if (ent.windupTimer <= 0) {
          ent.state = WILDLIFE_STATES.ATTACK_STRIKE;
          ent.stateTimer = 0.25;
          ent.attackCooldown = 1.35;
          if (distPlayer <= ent.attackRange + 0.85 && Math.abs(pos.y - playerPos.y) < 2.8 && onPlayerHit) {
            const dirX = distPlayer > 0.05 ? (playerPos.x - pos.x) / distPlayer : Math.sin(ent.heading);
            const dirZ = distPlayer > 0.05 ? (playerPos.z - pos.z) / distPlayer : Math.cos(ent.heading);
            onPlayerHit(ent.damage, ent.name, dirX, dirZ);
          }
        }
      } else if (ent.state === WILDLIFE_STATES.ATTACK_STRIKE) {
        moveSpeed = ent.chaseSpeed * 0.7;
        windupPose = -0.8;
        if (ent.stateTimer <= 0) {
          ent.state = WILDLIFE_STATES.CHASE_TARGET;
        }
      } else if (ent.state === WILDLIFE_STATES.CHASE_TARGET) {
        ent.heading = Math.atan2(playerPos.x - pos.x, playerPos.z - pos.z);
        if (distPlayer <= ent.attackRange && ent.attackCooldown <= 0) {
          ent.state = WILDLIFE_STATES.ATTACK_WINDUP;
          ent.windupTimer = 0.42;
          moveSpeed = 0;
        } else {
          moveSpeed = distPlayer > ent.attackRange * 0.85 ? ent.chaseSpeed : 0;
          if (ent.dustCooldown <= 0 && pos.y > 0.2 && moveSpeed > 5) {
            ent.dustCooldown = 0.22;
            this.spawnDust(pos.x, pos.y, pos.z, ent.heading);
          }
        }
      } else if (ent.state === WILDLIFE_STATES.FLEE_GALLOP) {
        moveSpeed = ent.fleeSpeed;
        if (ent.dustCooldown <= 0 && pos.y > 0.2) {
          ent.dustCooldown = 0.14;
          this.spawnDust(pos.x, pos.y, pos.z, ent.heading);
        }
        if (ent.stateTimer <= 0 && distPlayer > 28) {
          ent.state = WILDLIFE_STATES.WANDER_WALK;
          ent.stateTimer = 4 + Math.random() * 5;
        }
      } else if (ent.state === WILDLIFE_STATES.DRINK_WATER && ent.drinkTarget) {
        const dx = ent.drinkTarget.x - pos.x;
        const dz = ent.drinkTarget.z - pos.z;
        const dShore = Math.hypot(dx, dz);
        if (dShore > 1.6) {
          ent.heading = Math.atan2(dx, dz);
          moveSpeed = ent.baseSpeed * 0.95;
        } else {
          moveSpeed = 0;
          headDip = 0.38 + Math.sin(elapsed * 3.8 + ent.phase) * 0.05;
          if (ent.rippleCooldown <= 0 && waterManager) {
            ent.rippleCooldown = 1.1;
            waterManager.spawnRipple(
              pos.x + Math.sin(ent.heading) * 0.85,
              pos.z + Math.cos(ent.heading) * 0.85,
              0.42
            );
          }
          if (ent.stateTimer < 9.5) {
            ent.thirstTimer = 22 + Math.random() * 20;
            ent.drinkTarget = null;
            ent.state = WILDLIFE_STATES.WANDER_WALK;
            ent.heading += Math.PI * 0.85;
            ent.stateTimer = 5 + Math.random() * 5;
          }
        }
        if (ent.stateTimer <= 0) {
          ent.thirstTimer = 18;
          ent.drinkTarget = null;
          ent.state = WILDLIFE_STATES.WANDER_WALK;
          ent.stateTimer = 5;
        }
      } else if (ent.state === WILDLIFE_STATES.GRAZE_IDLE) {
        moveSpeed = 0;
        headDip = 0.30 + Math.sin(elapsed * 2.6 + ent.phase) * 0.06;
        if (ent.stateTimer <= 0) {
          ent.state = WILDLIFE_STATES.WANDER_WALK;
          ent.heading += (Math.random() - 0.5) * 2.2;
          ent.stateTimer = 4.5 + Math.random() * 6.5;
        }
      } else {
        ent.state = WILDLIFE_STATES.WANDER_WALK;
        moveSpeed = ent.baseSpeed;
        ent.heading += Math.sin(elapsed * 0.45 + ent.phase) * 0.28 * dt;
        const dHerd = Math.hypot(pos.x - ent.herdCenterX, pos.z - ent.herdCenterZ);
        if (dHerd > 42) {
          const toHome = Math.atan2(ent.herdCenterX - pos.x, ent.herdCenterZ - pos.z);
          ent.heading = THREE.MathUtils.lerp(ent.heading, toHome, dt * 1.4);
        }
        if (ent.stateTimer <= 0) {
          ent.state = WILDLIFE_STATES.GRAZE_IDLE;
          ent.stateTimer = 2.8 + Math.random() * 3.8;
        }
      }

      // Advance Movement + Grounding + Obstacle Avoidance
      if (moveSpeed > 0.01) {
        const nx = pos.x + Math.sin(ent.heading) * moveSpeed * dt;
        const nz = pos.z + Math.cos(ent.heading) * moveSpeed * dt;
        const nh = getTerrainHeight(nx, nz);

        if (nh < -0.35 || nh > 68) {
          ent.heading += Math.PI * 0.72;
        } else {
          pos.set(nx, nh, nz);
          if (propsManager && propsManager.resolveCollisions) {
            propsManager.resolveCollisions(pos, ent.species === 'moss_golem' ? 0.9 : 0.55);
            pos.y = getTerrainHeight(pos.x, pos.z);
          }
          if (pos.y < -0.02 && ent.rippleCooldown <= 0 && waterManager) {
            ent.rippleCooldown = 0.55;
            waterManager.spawnRipple(pos.x, pos.z, 0.52);
          }
        }
      } else {
        pos.y = getTerrainHeight(pos.x, pos.z);
      }

      ent.root.rotation.y = ent.heading;
      const n = getTerrainNormal(pos.x, pos.z);
      const fwdSlope = n.x * Math.sin(ent.heading) + n.z * Math.cos(ent.heading);
      const targetPitch = headDip * 0.4 - fwdSlope * 0.45 + windupPose * -0.18;
      ent.modelPivot.rotation.x = THREE.MathUtils.lerp(ent.modelPivot.rotation.x, targetPitch, Math.min(1, dt * 8));

      // Articulated Limb & Posture Animation (or GLB AnimationMixer for rigged wildlife)
      if (ent.mixer) {
        if (ent.glbActions) {
          const desired =
            moveSpeed > 7.0
              ? ent.glbActions.run || ent.glbActions.walk || Object.values(ent.glbActions)[0]
              : moveSpeed > 0.25
                ? ent.glbActions.walk || ent.glbActions.run || Object.values(ent.glbActions)[0]
                : ent.glbActions.survey || ent.glbActions.idle || Object.values(ent.glbActions)[0];
          if (desired && desired !== ent.activeGlbAction) {
            if (ent.activeGlbAction) ent.activeGlbAction.fadeOut(0.2);
            desired.reset().fadeIn(0.2).play();
            ent.activeGlbAction = desired;
          }
        }
        const rate = moveSpeed > 0.2 ? Math.max(0.65, moveSpeed / Math.max(1, ent.baseSpeed)) : 0.35;
        ent.mixer.update(dt * rate);
      } else if (ent.parts) {
        const p = ent.parts;
        if (p.isBiped) {
          const swing = moveSpeed > 0.1 ? Math.sin(elapsed * (moveSpeed * 1.65) + ent.phase) * 0.55 : 0;
          if (p.legs.length >= 2) {
            p.legs[0].rotation.x = swing;
            p.legs[1].rotation.x = -swing;
          }
          if (p.isWraith) {
            p.bodyGroup.position.y = 1.05 + Math.sin(elapsed * 3.0 + ent.phase) * 0.12;
          }
          if (windupPose > 0.5) {
            p.armL.rotation.x = -2.0;
            p.armR.rotation.x = -2.2;
          } else if (windupPose < -0.2) {
            p.armL.rotation.x = 0.6;
            p.armR.rotation.x = 1.1;
          } else {
            p.armL.rotation.x = -swing * 0.7;
            p.armR.rotation.x = swing * 0.7;
          }
        } else if (p.legs && p.legs.length === 4) {
          if (moveSpeed > 0.1) {
            const freq = moveSpeed > 7 ? moveSpeed * 1.35 : moveSpeed * 2.1;
            const swing = Math.sin(elapsed * freq + ent.phase) * (moveSpeed > 7 ? 0.68 : 0.45);
            p.legs[0].rotation.x = swing;
            p.legs[3].rotation.x = swing;
            p.legs[1].rotation.x = -swing;
            p.legs[2].rotation.x = -swing;
          } else {
            for (const l of p.legs) l.rotation.x = THREE.MathUtils.lerp(l.rotation.x, 0, dt * 8);
          }
          if (p.headPivot) {
            p.headPivot.rotation.x = THREE.MathUtils.lerp(p.headPivot.rotation.x, headDip * 1.35, dt * 7);
          }
        }
      } else if (ent.hasMeshyModel) {
        const isWraith = ent.species === 'ash_wraith';
        const isGolem = ent.species === 'moss_golem';
        let bobY = 0;
        let rollZ = 0;
        let lungeZ = 0;
        if (isWraith) {
          bobY = 0.14 + Math.sin(elapsed * 3.1 + ent.phase) * 0.12;
          rollZ = Math.sin(elapsed * 2.2 + ent.phase) * 0.06;
        } else if (moveSpeed > 0.1) {
          const strideFreq = isGolem ? moveSpeed * 1.45 : moveSpeed * 1.75;
          const stepWave = Math.sin(elapsed * strideFreq + ent.phase);
          bobY = Math.abs(stepWave) * (isGolem ? 0.075 : 0.11);
          rollZ = stepWave * (isGolem ? 0.055 : 0.038);
        } else {
          bobY = Math.sin(elapsed * 2.0 + ent.phase) * 0.02;
        }
        if (windupPose > 0.5) {
          bobY += isWraith ? 0.24 : 0.12;
          lungeZ = -0.14;
        } else if (windupPose < -0.2) {
          lungeZ = 0.24;
        }
        ent.modelPivot.position.y = THREE.MathUtils.lerp(ent.modelPivot.position.y, bobY, Math.min(1, dt * 10));
        ent.modelPivot.position.z = THREE.MathUtils.lerp(ent.modelPivot.position.z, lungeZ, Math.min(1, dt * 12));
        ent.modelPivot.rotation.z = THREE.MathUtils.lerp(ent.modelPivot.rotation.z, rollZ, Math.min(1, dt * 10));
      }
    }

    // Step Dust Particles
    const dPos = this.dustGeo.attributes.position;
    let dustDirty = false;
    for (let i = 0; i < MAX_DUST_PARTICLES; i++) {
      const p = this.dustData[i];
      if (!p.active) continue;
      dustDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        dPos.setXYZ(i, 0, -999, 0);
        continue;
      }
      p.vy -= 2.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      dPos.setXYZ(i, p.x, p.y, p.z);
    }
    if (dustDirty) dPos.needsUpdate = true;

    // Step Combat Hit Spark Particles
    const sPos = this.sparkGeo.attributes.position;
    let sparkDirty = false;
    for (let i = 0; i < MAX_COMBAT_PARTICLES; i++) {
      const p = this.sparkData[i];
      if (!p.active) continue;
      sparkDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        sPos.setXYZ(i, 0, -999, 0);
        continue;
      }
      p.vy -= 10.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      sPos.setXYZ(i, p.x, p.y, p.z);
    }
    if (sparkDirty) sPos.needsUpdate = true;

    // Step Fireflies around Player
    const fPos = this.fireflies.geometry.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const ox = this.fireflyOffsets[i * 3];
      const oy = this.fireflyOffsets[i * 3 + 1];
      const oz = this.fireflyOffsets[i * 3 + 2];
      const wx = playerPos.x + ox + Math.sin(elapsed * 0.7 + i) * 2.4;
      const wz = playerPos.z + oz + Math.cos(elapsed * 0.6 + i * 1.3) * 2.4;
      const ground = Math.max(0.0, getTerrainHeight(wx, wz));
      const wy = ground + oy + Math.sin(elapsed * 1.5 + i * 0.7) * 0.65;
      fPos.setXYZ(i, wx, wy, wz);
    }
    fPos.needsUpdate = true;
    this.fireflyMat.opacity = Math.min(1.0, fireflyGlow * 0.65);
  }
}
