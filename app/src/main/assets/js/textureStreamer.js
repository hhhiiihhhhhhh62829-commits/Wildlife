import * as THREE from 'three';

export const TEXTURE_4K_MANIFEST = [
  // Primary Terrain & Biomes
  { key: 'meadowAlbedo', url: './textures/4k/terrain_meadow_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'primary', group: 'terrain' },
  { key: 'savannaAlbedo', url: './textures/4k/terrain_savanna_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'primary', group: 'terrain' },
  { key: 'sakuraAlbedo', url: './textures/4k/terrain_sakura_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'primary', group: 'terrain' },
  { key: 'tundraAlbedo', url: './textures/4k/terrain_tundra_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'primary', group: 'terrain' },
  { key: 'rockAlbedo', url: './textures/4k/terrain_rock_albedo_4k.png', srgb: true, repeat: [2, 2], tier: 'primary', group: 'terrain' },
  { key: 'shoreAlbedo', url: './textures/4k/terrain_shore_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'secondary', group: 'terrain' },
  { key: 'meadowNormal', url: './textures/4k/terrain_meadow_normal_4k.png', srgb: false, repeat: [1, 1], tier: 'secondary', group: 'terrain' },
  { key: 'savannaNormal', url: './textures/4k/terrain_savanna_normal_4k.png', srgb: false, repeat: [1, 1], tier: 'secondary', group: 'terrain' },
  { key: 'tundraNormal', url: './textures/4k/terrain_tundra_normal_4k.png', srgb: false, repeat: [1, 1], tier: 'secondary', group: 'terrain' },
  { key: 'rockNormal', url: './textures/4k/terrain_rock_normal_4k.png', srgb: false, repeat: [2, 2], tier: 'secondary', group: 'props' },
  { key: 'shoreNormal', url: './textures/4k/terrain_shore_normal_4k.png', srgb: false, repeat: [1, 1], tier: 'secondary', group: 'terrain' },

  // Flora, Trees, Sakura, Ice & Foliage
  { key: 'barkAlbedo', url: './textures/4k/bark_oak_albedo_4k.png', srgb: true, repeat: [2, 3], tier: 'primary', group: 'props' },
  { key: 'barkNormal', url: './textures/4k/bark_oak_normal_4k.png', srgb: false, repeat: [2, 3], tier: 'secondary', group: 'props' },
  { key: 'barkRoughness', url: './textures/4k/bark_oak_roughness_4k.png', srgb: false, repeat: [2, 3], tier: 'secondary', group: 'props' },
  { key: 'acaciaBarkAlbedo', url: './textures/4k/bark_acacia_albedo_4k.png', srgb: true, repeat: [2, 3], tier: 'secondary', group: 'props' },
  { key: 'sakuraBarkAlbedo', url: './textures/4k/bark_sakura_albedo_4k.png', srgb: true, repeat: [2, 3], tier: 'secondary', group: 'props' },
  { key: 'leafAlbedo', url: './textures/4k/foliage_leaf_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'primary', group: 'props' },
  { key: 'leafNormal', url: './textures/4k/foliage_leaf_normal_4k.png', srgb: false, repeat: [1, 1], tier: 'secondary', group: 'props' },
  { key: 'sakuraBlossomAlbedo', url: './textures/4k/sakura_blossom_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'primary', group: 'props' },
  { key: 'sakuraBlossomNormal', url: './textures/4k/sakura_blossom_normal_4k.png', srgb: false, repeat: [1, 1], tier: 'secondary', group: 'props' },
  { key: 'iceCrystalAlbedo', url: './textures/4k/ice_crystal_albedo_4k.png', srgb: true, repeat: [2, 2], tier: 'secondary', group: 'props' },
  { key: 'grassAlbedo', url: './textures/4k/grass_blade_albedo_4k.png', srgb: true, repeat: [1, 1], tier: 'secondary', group: 'props' },

  // Water & Atmosphere
  { key: 'waterCaustics', url: './textures/4k/water_caustics_4k.png', srgb: true, repeat: [1, 1], tier: 'primary', group: 'water' },
  { key: 'waterFoam', url: './textures/4k/water_foam_4k.png', srgb: true, repeat: [1, 1], tier: 'secondary', group: 'water' },
  { key: 'skyNebula', url: './textures/4k/sky_nebula_4k.png', srgb: true, repeat: [1, 1], tier: 'secondary', group: 'sky' },

  // Hero Armor, Leather, Cloak & Micro-Skin
  { key: 'heroTunicAlbedo', url: './textures/4k/hero_tunic_albedo_4k.png', srgb: true, repeat: [2, 2], tier: 'primary', group: 'player' },
  { key: 'heroTunicNormal', url: './textures/4k/hero_tunic_normal_4k.png', srgb: false, repeat: [2, 2], tier: 'secondary', group: 'player' },
  { key: 'heroLeatherAlbedo', url: './textures/4k/hero_leather_albedo_4k.png', srgb: true, repeat: [2, 2], tier: 'secondary', group: 'player' },
  { key: 'heroLeatherNormal', url: './textures/4k/hero_leather_normal_4k.png', srgb: false, repeat: [2, 2], tier: 'secondary', group: 'player' },
  { key: 'heroCloakWeave', url: './textures/4k/hero_cloak_weave_4k.png', srgb: true, repeat: [3, 3], tier: 'secondary', group: 'player' },
  { key: 'heroSkinMicro', url: './textures/4k/hero_skin_micro_4k.png', srgb: false, repeat: [4, 4], tier: 'secondary', group: 'player' },
];

export class Texture4KStreamer {
  constructor(renderer, onTexturesUpdated) {
    this.renderer = renderer;
    this.onTexturesUpdated = onTexturesUpdated;
    this.textures = new Map();
    this.currentTier = 'balanced';
    this.streamGeneration = 0;
    this.isStreaming = false;
    this.hwCaps = this.detectHardwareCapabilities();
  }

  detectHardwareCapabilities() {
    const gl = this.renderer.getContext();
    const maxTexSize = this.renderer.capabilities.maxTextureSize || 2048;
    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 4);
    const deviceMemory = typeof navigator !== 'undefined' && navigator.deviceMemory ? navigator.deviceMemory : 4;
    let rendererName = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        rendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      }
    } catch (_) {}
    const isSoftwareGl = /(swiftshader|llvmpipe|softpipe|emulator|subzero)/i.test(rendererName);
    return { maxTexSize, maxAnisotropy, deviceMemory, rendererName, isSoftwareGl };
  }

  getTargetResolution(tierType, qualityTier) {
    const { maxTexSize, deviceMemory, isSoftwareGl } = this.hwCaps;
    if (isSoftwareGl || deviceMemory < 3) {
      return Math.min(maxTexSize, tierType === 'primary' ? 512 : 256);
    }
    if (qualityTier === 'high') {
      const prim = deviceMemory >= 8 ? 4096 : 2048;
      const sec = deviceMemory >= 8 ? 1024 : 512;
      return Math.min(maxTexSize, tierType === 'primary' ? prim : sec);
    }
    if (qualityTier === 'smooth') {
      return Math.min(maxTexSize, tierType === 'primary' ? 512 : 256);
    }
    // balanced / auto — keep 31 textures safely inside ~75MB mobile VRAM
    const prim = deviceMemory >= 6 ? 1024 : 512;
    const sec = 512;
    return Math.min(maxTexSize, tierType === 'primary' ? prim : sec);
  }

  async decode4KTexture(entry, qualityTier) {
    const targetRes = this.getTargetResolution(entry.tier, qualityTier);
    const resp = await fetch(entry.url, { cache: 'default' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${entry.url}`);
    const blob = await resp.blob();

    let sourceImage = null;
    if (typeof createImageBitmap === 'function') {
      try {
        if (targetRes < 4096) {
          sourceImage = await createImageBitmap(blob, {
            resizeWidth: targetRes,
            resizeHeight: targetRes,
            resizeQuality: 'high',
          });
        } else {
          sourceImage = await createImageBitmap(blob);
        }
      } catch (_) {
        sourceImage = null;
      }
    }

    if (!sourceImage) {
      const objUrl = URL.createObjectURL(blob);
      try {
        sourceImage = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`Image decode failed: ${entry.url}`));
          img.src = objUrl;
        });
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }

    const tex = new THREE.Texture(sourceImage);
    tex.flipY = !(typeof ImageBitmap !== 'undefined' && sourceImage instanceof ImageBitmap);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(entry.repeat[0], entry.repeat[1]);
    tex.anisotropy = this.hwCaps.maxAnisotropy;
    tex.colorSpace = entry.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  async startStreaming(qualityTier = 'balanced') {
    this.currentTier = qualityTier;
    const gen = ++this.streamGeneration;
    this.isStreaming = true;

    // Wait briefly so initial world rendering settles cleanly
    await new Promise((r) => setTimeout(r, 900));

    for (const entry of TEXTURE_4K_MANIFEST) {
      if (gen !== this.streamGeneration) return;
      try {
        const tex = await this.decode4KTexture(entry, qualityTier);
        if (gen !== this.streamGeneration) {
          tex.dispose();
          return;
        }
        const prev = this.textures.get(entry.key);
        this.textures.set(entry.key, tex);
        if (this.onTexturesUpdated) {
          this.onTexturesUpdated(entry.key, tex, this.textures, entry.group);
        }
        if (prev && prev !== tex) {
          prev.dispose();
        }
      } catch (_) {
        // Non-fatal: keep procedural shader fallback cleanly
      }
      // Yield between textures so WebGL stays responsive at 60 FPS
      await new Promise((r) => setTimeout(r, 140));
    }

    if (gen === this.streamGeneration) {
      this.isStreaming = false;
    }
  }

  setQualityTier(tier) {
    if (tier === this.currentTier) return;
    if (tier === 'high' || this.currentTier === 'high') {
      this.startStreaming(tier);
    } else {
      this.currentTier = tier;
    }
  }
}
