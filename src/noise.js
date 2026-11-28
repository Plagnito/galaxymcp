'use strict';

/**
 * Bruit de valeur déterministe (2D/3D) + fBm, ridged et domain warping.
 * Suffisamment rapide pour calculer des nébuleuses en basse résolution.
 */

const { makeRng } = require('./rng');

const F = (t) => t * t * t * (t * (t * 6 - 15) + 10); // smoothstep quintique
const lerp = (a, b, t) => a + (b - a) * t;

function buildPerm(seed) {
  const rng = makeRng(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return perm;
}

/** Bruit de valeur 2D dans [-1, 1]. */
function createNoise2D(seed) {
  const perm = buildPerm(seed);
  const val = (ix, iy) => (perm[(perm[ix & 255] + (iy & 255)) & 255] / 127.5) - 1;

  return function noise2D(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = F(xf);
    const v = F(yf);
    const aa = val(xi, yi);
    const ba = val(xi + 1, yi);
    const ab = val(xi, yi + 1);
    const bb = val(xi + 1, yi + 1);
    return lerp(lerp(aa, ba, u), lerp(ab, bb, u), v);
  };
}

/** Bruit de valeur 3D dans [-1, 1]. */
function createNoise3D(seed) {
  const perm = buildPerm(seed);
  const val = (ix, iy, iz) =>
    (perm[(perm[(perm[ix & 255] + (iy & 255)) & 255] + (iz & 255)) & 255] / 127.5) - 1;

  return function noise3D(x, y, z) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const u = F(x - xi);
    const v = F(y - yi);
    const w = F(z - zi);
    const x00 = lerp(val(xi, yi, zi), val(xi + 1, yi, zi), u);
    const x10 = lerp(val(xi, yi + 1, zi), val(xi + 1, yi + 1, zi), u);
    const x01 = lerp(val(xi, yi, zi + 1), val(xi + 1, yi, zi + 1), u);
    const x11 = lerp(val(xi, yi + 1, zi + 1), val(xi + 1, yi + 1, zi + 1), u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
  };
}

/** Somme de plusieurs octaves, normalisée dans [-1, 1]. */
function fbm(noise, x, y, octaves = 5, lacunarity = 2, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Crêtes : 1 - |bruit|, idéal pour les filaments de poussière. */
function ridged(noise, x, y, octaves = 5, lacunarity = 2, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise(x * freq, y * freq));
    sum += amp * n * n;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Déformation de domaine pour obtenir des volutes organiques. */
function warpedFbm(noise, x, y, octaves = 5, warp = 1.6) {
  const qx = fbm(noise, x + 5.2, y + 1.3, 3);
  const qy = fbm(noise, x + 8.7, y + 4.1, 3);
  return fbm(noise, x + warp * qx, y + warp * qy, octaves);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

module.exports = {
  createNoise2D,
  createNoise3D,
  fbm,
  ridged,
  warpedFbm,
  clamp01,
  smoothstep,
  lerp,
};
