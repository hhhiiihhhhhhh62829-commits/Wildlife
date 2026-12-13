// Deterministic 2D Simplex-style Gradient Noise + Multi-Octave World Heightfield

const PERM = new Uint8Array(512);
const GRAD2 = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
];

(function initPerm(seed = 133742) {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = seed >>> 0;
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) {
    PERM[i] = p[i & 255];
  }
})();

export function hash2D(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function createSeededRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

export function simplex2D(xin, yin) {
  let n0 = 0, n1 = 0, n2 = 0;
  const s = (xin + yin) * F2;
  const i = Math.floor(xin + s);
  const j = Math.floor(yin + s);
  const t = (i + j) * G2;
  const X0 = i - t;
  const Y0 = j - t;
  const x0 = xin - X0;
  const y0 = yin - Y0;

  let i1, j1;
  if (x0 > y0) {
    i1 = 1; j1 = 0;
  } else {
    i1 = 0; j1 = 1;
  }

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1.0 + 2.0 * G2;
  const y2 = y0 - 1.0 + 2.0 * G2;

  const ii = i & 255;
  const jj = j & 255;
  const gi0 = PERM[ii + PERM[jj]] % 12;
  const gi1 = PERM[ii + i1 + PERM[jj + j1]] % 12;
  const gi2 = PERM[ii + 1 + PERM[jj + 1]] % 12;

  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
    t0 *= t0;
    const g = GRAD2[gi0];
    n0 = t0 * t0 * (g[0] * x0 + g[1] * y0);
  }

  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
    t1 *= t1;
    const g = GRAD2[gi1];
    n1 = t1 * t1 * (g[0] * x1 + g[1] * y1);
  }

  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
    t2 *= t2;
    const g = GRAD2[gi2];
    n2 = t2 * t2 * (g[0] * x2 + g[1] * y2);
  }

  return 70.0 * (n0 + n1 + n2);
}

export function fbm2D(x, z, octaves = 5, lacunarity = 2.02, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * simplex2D(x * freq, z * freq);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

export function ridged2D(x, z, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let weight = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    let signal = 1.0 - Math.abs(simplex2D(x * freq, z * freq));
    signal *= signal;
    signal *= weight;
    weight = Math.min(1.0, Math.max(0.0, signal * 1.8));
    sum += signal * amp;
    norm += amp;
    freq *= 2.1;
    amp *= 0.5;
  }
  return sum / norm;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// World bounds: 4km x 4km+ explorable (-2200m to +2200m soft border mountains)
export const WORLD_HALF_EXTENT = 2200;

/**
 * Deterministic multi-octave terrain height in meters:
 * - Sunken pond/lake depressions (y < 0)
 * - Rolling emerald meadows (y ~ 2..28m)
 * - Towering jagged mountain peaks (y up to ~150m)
 */
export function getTerrainHeight(x, z) {
  // Domain warp for organic winding valleys and mountain ridges
  const warpX = fbm2D(x * 0.00075 + 11.3, z * 0.00075 - 4.7, 3) * 145.0;
  const warpZ = fbm2D(x * 0.00075 - 23.1, z * 0.00075 + 17.9, 3) * 145.0;
  const wx = x + warpX;
  const wz = z + warpZ;

  // 1. Rolling emerald meadow base
  const meadow = fbm2D(wx * 0.0014, wz * 0.0014, 4) * 18.0 + 7.5;

  // 2. Winding valley channels (riverbed / valley troughs where |noise| is near 0)
  const valleyRaw = Math.abs(fbm2D(wx * 0.00085 + 5.1, wz * 0.00085 + 9.4, 3));
  const valleyCarve = (1.0 - smoothstep(0.0, 0.24, valleyRaw)) * 14.5;

  // 3. Natural pond & lake basins (y < 0 depressions)
  const basinRaw = fbm2D(x * 0.0022 - 41.2, z * 0.0022 + 27.8, 3);
  const pondDepression = smoothstep(0.14, 0.48, basinRaw) * 16.5;

  // 4. Mountain massif mask + jagged ridged peaks
  const massifRaw = fbm2D(wx * 0.00062 + 88.2, wz * 0.00062 - 33.6, 3);
  const mountainMask = smoothstep(-0.02, 0.42, massifRaw);
  const jagged = ridged2D(wx * 0.0019 + 3.4, wz * 0.0019 - 8.1, 5);
  const peaks = Math.pow(jagged, 1.45) * 148.0 * mountainMask;

  // 5. Fine rolling undulation
  const detail = fbm2D(x * 0.009, z * 0.009, 3) * 2.4;

  let h = meadow + peaks + detail - valleyCarve - pondDepression;

  // Scenic starting vista near (0, 0): gentle ridge overlooking a pond at (18, -58)
  const distSpawn = Math.hypot(x, z);
  if (distSpawn < 110) {
    const spawnBlend = 1.0 - smoothstep(25, 110, distSpawn);
    const spawnTarget = 6.2 + Math.sin(x * 0.035) * 1.1;
    h = h * (1.0 - spawnBlend) + spawnTarget * spawnBlend;
  }

  // Hero Pond basin right in front of spawn at (18, -68) so player immediately sees golden reflections
  const distHeroPond = Math.hypot(x - 18, z + 68);
  if (distHeroPond < 62) {
    const pondMask = 1.0 - smoothstep(14, 62, distHeroPond);
    h -= pondMask * (h + 5.8) * 0.85;
  }

  // Soft dramatic perimeter mountain wall beyond 2050m to frame the 4.2km x 4.2km world
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > 1950) {
    const wall = smoothstep(1950, 2350, edgeDist);
    h += wall * (95.0 + ridged2D(x * 0.003, z * 0.003, 3) * 65.0);
  }

  return h;
}

export function getTerrainNormal(x, z, eps = 0.65) {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);

  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1.0;
  return { x: nx / len, y: ny / len, z: nz / len };
}

export function getBiomeName(x, z, h, normalY) {
  if (h < -0.2) return "Mirror Pond Basin";
  if (h < 1.8) return "Pebbled Shoreline";
  if (h > 85) return "Elderfrost Crags";
  if (h > 46 || normalY < 0.78) return "Highland Granite Cliffs";
  if (Math.hypot(x, z) < 120) return "Sunlit Overlook";
  const m = fbm2D(x * 0.003, z * 0.003, 2);
  return m > 0.08 ? "Emerald Whisperwoods" : "Amberwind Meadows";
}
