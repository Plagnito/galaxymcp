'use strict';

/**
 * Aléatoire déterministe : un même seed et un même jeu d'options
 * produisent exactement la même image.
 */

/** FNV-1a 32 bits, stable entre plateformes. */
function hash32(input) {
  const str = String(input);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Générateur mulberry32, rapide et de qualité suffisante pour du rendu. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed lisible et reproductible (entier 1..999 999 999). */
function randomSeed() {
  return 1 + Math.floor(Math.random() * 999999998);
}

/**
 * Petit objet aléatoire pratique, dérivé d'une graine numérique ou textuelle.
 * `fork(label)` crée un sous-flux indépendant : ajouter une fonctionnalité
 * ne décale pas les tirages des autres fonctions.
 */
function makeRng(seed) {
  const base = typeof seed === 'number' && Number.isFinite(seed)
    ? seed >>> 0
    : hash32(seed === undefined || seed === null ? randomSeed() : seed);
  const next = mulberry32(base);
  let gaussCache = null;

  const rng = {
    seed: base,
    next,
    range(min, max) {
      return min + (max - min) * next();
    },
    int(min, max) {
      return Math.floor(min + (max - min + 1) * next());
    },
    chance(p) {
      return next() < p;
    },
    pick(list) {
      if (!list || list.length === 0) return undefined;
      return list[Math.floor(next() * list.length)];
    },
    /** Tirage pondéré : [[valeur, poids], ...]. */
    weighted(entries) {
      let total = 0;
      for (const [, weight] of entries) total += Math.max(0, weight);
      if (total <= 0) return entries.length ? entries[0][0] : undefined;
      let r = next() * total;
      for (const [value, weight] of entries) {
        r -= Math.max(0, weight);
        if (r <= 0) return value;
      }
      return entries[entries.length - 1][0];
    },
    gauss(mean = 0, std = 1) {
      if (gaussCache !== null) {
        const v = gaussCache;
        gaussCache = null;
        return mean + std * v;
      }
      let u = 0;
      let v = 0;
      while (u === 0) u = next();
      while (v === 0) v = next();
      const mag = Math.sqrt(-2 * Math.log(u));
      gaussCache = mag * Math.sin(2 * Math.PI * v);
      return mean + std * mag * Math.cos(2 * Math.PI * v);
    },
    shuffle(list) {
      const copy = list.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
    fork(label) {
      return makeRng(hash32(`${base}:${label}`));
    },
  };

  return rng;
}

/** Distribution approximative des magnitudes stellaires (loi de puissance). */
function sampleMagnitude(rng, limit = 6.5) {
  // Beaucoup de faibles, quelques brillantes.
  const u = rng.next();
  return limit - Math.pow(u, 0.42) * limit;
}

module.exports = { hash32, mulberry32, makeRng, randomSeed, sampleMagnitude };
