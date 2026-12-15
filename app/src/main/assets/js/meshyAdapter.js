import * as THREE from 'three';

export const MESHY_URLS = {
  char: 'https://cdn.jsdelivr.net/gh/hhhiiihhhhhhh62829-commits/MeshyCharEngine@main/MeshyCharEngine.js',
  nature: 'https://cdn.jsdelivr.net/gh/hhhiiihhhhhhh62829-commits/MeshyCharEngine@main/MeshyNatureEngine.js',
  graphics: 'https://cdn.jsdelivr.net/gh/hhhiiihhhhhhh62829-commits/MeshyCharEngine@main/MeshyGraphics.js',
};

const loadedCache = new Map();

function ensureWindowThree() {
  if (typeof window !== 'undefined' && !window.THREE) {
    window.THREE = THREE;
  }
}

function rewriteMeshyImports(source) {
  if (!source) return source;
  return source
    .replace(
      /import\s*\*\s*as\s+THREE\s+from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import * as THREE from 'three'"
    )
    .replace(
      /import\s*\{\s*MarchingCubes\s*\}\s*from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js'"
    )
    .replace(
      /import\s*\{\s*GLTFExporter\s*\}\s*from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'"
    )
    .replace(
      /import\s*\{\s*RoomEnvironment\s*\}\s*from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'"
    )
    .replace(
      /import\s*\{\s*EffectComposer\s*\}\s*from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'"
    )
    .replace(
      /import\s*\{\s*RenderPass\s*\}\s*from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'"
    )
    .replace(
      /import\s*\{\s*UnrealBloomPass\s*\}\s*from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'"
    )
    .replace(
      /import\s*\{\s*OutputPass\s*\}\s*from\s+['"][^'"]*esm\.sh[^'"]*['"]/g,
      "import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'"
    )
    .replace(
      /from\s+['"]\.\/MeshyGraphics\.js['"]/g,
      "from 'meshy-graphics'"
    )
    .replace(
      /from\s+['"]https:\/\/esm\.sh\/three[^'"]*\/examples\/jsm\/([^'"]+)['"]/g,
      "from 'three/addons/$1'"
    )
    .replace(
      /from\s+['"]https:\/\/esm\.sh\/three[^'"]*['"]/g,
      "from 'three'"
    );
}

/**
 * Loads an external Meshy module from jsDelivr CDN (rewriting esm.sh imports cleanly)
 * with fast timeout fallback to the bundled local importmap copy so devices never hang offline.
 */
export async function loadMeshyScript(importKey, cdnUrl, globalCandidates = [], timeoutMs = 2000) {
  if (loadedCache.has(importKey)) {
    return loadedCache.get(importKey);
  }

  ensureWindowThree();

  const loadPromise = (async () => {
    // 1. Check if already on window global
    for (const g of globalCandidates) {
      if (typeof window !== 'undefined' && window[g]) {
        return { exportValue: window[g], module: null, allCandidates: [window[g]] };
      }
    }

    // 2. Load bundled local Meshy module instantaneously first (zero network latency / offline-safe)
    let mod = null;
    try {
      mod = await import(importKey);
    } catch (_) {
      mod = null;
    }

    // 3. Optional CDN fallback only if local bundled module is absent
    let source = '';
    if (!mod && cdnUrl) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        const resp = await fetch(cdnUrl, {
          mode: 'cors',
          cache: 'default',
          signal: controller ? controller.signal : undefined,
        }).catch(() => null);
        if (resp && resp.ok) {
          source = await resp.text();
        }
      } catch (_) {
        source = '';
      } finally {
        if (timer) clearTimeout(timer);
      }

      const looksEsm =
        source &&
        (/\bexport\s+(?:default|const|let|var|function|class|\{)/.test(source) ||
          /\bimport\s+[\w*{]/.test(source));

      if (source && looksEsm) {
        const patched = rewriteMeshyImports(source);
        const blobUrl = URL.createObjectURL(new Blob([patched], { type: 'application/javascript' }));
        try {
          mod = await import(/* @vite-ignore */ blobUrl);
        } catch (_) {
          mod = null;
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      }
    }

    if (!mod && source && !looksEsm) {
      await new Promise((resolve) => {
        const blobUrl = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
        const script = document.createElement('script');
        script.src = blobUrl;
        script.onload = () => {
          URL.revokeObjectURL(blobUrl);
          resolve();
        };
        script.onerror = () => {
          URL.revokeObjectURL(blobUrl);
          resolve();
        };
        document.head.appendChild(script);
      });
    }

    const candidates = [];
    if (mod) {
      for (const g of globalCandidates) {
        if (mod[g]) candidates.push(mod[g]);
      }
      if (mod.default) candidates.push(mod.default);
      for (const val of Object.values(mod)) {
        if (val) candidates.push(val);
      }
    }
    if (typeof window !== 'undefined') {
      for (const g of globalCandidates) {
        if (window[g]) candidates.push(window[g]);
      }
    }

    return {
      exportValue: candidates[0] || null,
      module: mod,
      allCandidates: candidates,
    };
  })();

  loadedCache.set(importKey, loadPromise);
  return loadPromise;
}

export function extractObject3D(candidate) {
  if (!candidate) return null;
  if (candidate.isObject3D) return candidate;
  for (const k of ['mesh', 'model', 'scene', 'group', 'character', 'creature', 'asset', 'root', 'rig', 'object']) {
    if (candidate[k] && candidate[k].isObject3D) return candidate[k];
  }
  return null;
}

export async function instantiateMeshyEngine(loaded, ctorArgSets = [], initMethodNames = []) {
  if (!loaded) return null;
  const targets = [
    ...(loaded.allCandidates || []),
    loaded.exportValue,
    loaded.module,
  ].filter(Boolean);

  for (const Target of targets) {
    if (typeof Target === 'function') {
      for (const args of ctorArgSets) {
        try {
          const inst = new Target(...args);
          if (inst && typeof inst.then === 'function') {
            const awaited = await inst;
            if (awaited) return awaited;
          }
          if (inst) return inst;
        } catch (_) {
          // Try next constructor signature
        }
      }
      for (const args of ctorArgSets) {
        try {
          const res = await Target(...args);
          if (res) return res;
        } catch (_) {
          // Try next function signature
        }
      }
    } else if (typeof Target === 'object') {
      for (const m of initMethodNames) {
        if (typeof Target[m] === 'function') {
          for (const args of ctorArgSets) {
            try {
              const res = await Target[m](...args);
              if (res) return res;
            } catch (_) {
              // Continue probing
            }
          }
        }
      }
      return Target;
    }
  }
  return null;
}

/**
 * Invokes builder methods on MeshyNatureEngine or MeshyCharEngine using a variety
 * of signature conventions and returns any extracted THREE.Object3D + metadata.
 */
export async function invokeMeshyBuilder(engine, methodNames, spec) {
  if (!engine) return null;

  const tryCall = async (fn, ctx) => {
    const argSets = [
      [spec],
      [THREE, spec],
      [spec.type || spec.species || spec.preset, spec],
      [spec.type || spec.species || spec.preset],
      [],
    ];
    for (const args of argSets) {
      try {
        const res = await fn.apply(ctx, args);
        const obj = extractObject3D(res);
        if (obj) return { obj, raw: res };
      } catch (_) {
        // Try next signature
      }
    }
    return null;
  };

  for (const name of methodNames) {
    if (typeof engine[name] === 'function') {
      const hit = await tryCall(engine[name], engine);
      if (hit) return hit;
    }
  }
  if (typeof engine === 'function') {
    const hit = await tryCall(engine, null);
    if (hit) return hit;
  }
  return null;
}
