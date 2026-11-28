'use strict';

/**
 * Couleurs, palettes de ciel et conversion physique (corps noir, tonemap).
 */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function hexToRgb(hex) {
  let h = String(hex || '#000000').trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return [0, 0, 0];
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

function rgbToHex(rgb) {
  const c = (v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c) {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function hexToLinear(hex) {
  const [r, g, b] = hexToRgb(hex);
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

/** Approximation de la couleur d'un corps noir (1000–40000 K), normalisée. */
function blackbody(kelvin) {
  const t = clamp(kelvin, 1000, 40000) / 100;
  let r;
  let g;
  let b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const out = [clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255];
  const max = Math.max(out[0], out[1], out[2]) || 1;
  return [out[0] / max, out[1] / max, out[2] / max];
}

/** Couleur stellaire linéaire, désaturée vers le blanc selon `saturation`. */
function starColor(kelvin, saturation = 0.8) {
  const bb = blackbody(kelvin);
  const s = clamp01(saturation);
  return [
    srgbToLinear(lerp(1, bb[0], s)),
    srgbToLinear(lerp(1, bb[1], s)),
    srgbToLinear(lerp(1, bb[2], s)),
  ];
}

/** Températures par classe spectrale, avec poids réalistes. */
// Répartition des étoiles VISIBLES (et non de toutes les étoiles de la
// galaxie, dominées par des naines rouges invisibles à l’œil nu) : les
// étoiles qu’on voit sont surtout des A blanches et des K orangées, plus
// des B bleutées très lumineuses.
const SPECTRAL_TYPES = [
  { type: 'M', temp: 3300, weight: 0.04 },
  { type: 'K', temp: 4500, weight: 0.3 },
  { type: 'G', temp: 5800, weight: 0.15 },
  { type: 'F', temp: 6900, weight: 0.19 },
  { type: 'A', temp: 9500, weight: 0.22 },
  { type: 'B', temp: 16000, weight: 0.095 },
  { type: 'O', temp: 30000, weight: 0.005 },
];

function pickSpectralType(rng) {
  return rng.weighted(SPECTRAL_TYPES.map((s) => [s, s.weight]));
}

/** Tonemap ACES filmique (version courte, stable). */
function aces(x) {
  const v = Math.max(0, x);
  return (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
}

function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function mixRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/* ------------------------------- palettes ------------------------------- */

/**
 * Chaque palette décrit le dégradé zénith -> horizon (stops en sRGB)
 * et la couleur de lueur d'horizon.
 */
const SKY_PALETTES = {
  'nuit-profonde': {
    label: 'Nuit profonde',
    stops: [[0, '#010208'], [0.42, '#04081a'], [0.76, '#0a1430'], [1, '#17243f']],
    glow: '#2b3b5c',
  },
  'bleu-nuit': {
    label: 'Bleu nuit',
    stops: [[0, '#02050d'], [0.4, '#06132b'], [0.74, '#0d2145'], [1, '#1c3559']],
    glow: '#3a5580',
  },
  magnetique: {
    label: 'Magnétique',
    stops: [[0, '#05020d'], [0.4, '#160828'], [0.74, '#28103f'], [1, '#421a4c']],
    glow: '#5a2a5f',
  },
  saharienne: {
    label: 'Saharienne',
    stops: [[0, '#04050c'], [0.42, '#0d1222'], [0.76, '#1c2233'], [1, '#342c38']],
    glow: '#6b4a3a',
  },
  boreale: {
    label: 'Boréale',
    stops: [[0, '#010509'], [0.4, '#03131d'], [0.74, '#05202b'], [1, '#0a2c33']],
    glow: '#1c5a55',
  },
  volcanique: {
    label: 'Volcanique',
    stops: [[0, '#080306'], [0.4, '#17070c'], [0.74, '#280d12'], [1, '#3a1518']],
    glow: '#7a2a1e',
  },
  glaciaire: {
    label: 'Glaciaire',
    stops: [[0, '#03070f'], [0.4, '#081421'], [0.74, '#0f2237'], [1, '#1a334c']],
    glow: '#315a76',
  },
  crepuscule: {
    label: 'Crépuscule',
    stops: [[0, '#080d26'], [0.34, '#151c44'], [0.62, '#352a54'], [0.84, '#63384e'], [1, '#8a4a4a']],
    glow: '#c27a4a',
  },
  encre: {
    label: 'Encre',
    stops: [[0, '#000000'], [0.5, '#020203'], [0.8, '#07070b'], [1, '#101018']],
    glow: '#232333',
  },
  cyberpunk: {
    label: 'Cyberpunk',
    stops: [[0, '#03010c'], [0.38, '#0e0326'], [0.7, '#260846'], [1, '#4a1250']],
    glow: '#a02a7a',
  },
  'vert-aurore': {
    label: 'Vert aurore',
    stops: [[0, '#010705'], [0.4, '#03140f'], [0.74, '#062219'], [1, '#0a3025']],
    glow: '#1a6a4a',
  },
  cuivre: {
    label: 'Cuivre',
    stops: [[0, '#080406'], [0.4, '#170a0f'], [0.74, '#281218'], [1, '#3b1b1e']],
    glow: '#7a3a2a',
  },
  brume: {
    label: 'Brume',
    stops: [[0, '#080a10'], [0.4, '#121620'], [0.74, '#1c2230'], [1, '#2a3140']],
    glow: '#4a5568',
  },
  indigo: {
    label: 'Indigo',
    stops: [[0, '#03030d'], [0.42, '#090920'], [0.76, '#111134'], [1, '#1a1a48']],
    glow: '#34346e',
  },
  sepia: {
    label: 'Sépia',
    stops: [[0, '#080604'], [0.4, '#120e0a'], [0.74, '#1c1610'], [1, '#2a2118']],
    glow: '#4a3828',
  },
  'nuit-verte': {
    label: 'Nuit verte',
    stops: [[0, '#02060a'], [0.4, '#061420'], [0.74, '#0a2230'], [1, '#12323f']],
    glow: '#2a5a5a',
  },
  'rose-polaire': {
    label: 'Rose polaire',
    stops: [[0, '#04030c'], [0.4, '#120a24'], [0.74, '#241238'], [1, '#3a1c44']],
    glow: '#6a2f5a',
  },
};

/** Palettes de voie lactée : [extérieur froid, cœur chaud, poussière]. */
const MILKY_WAY_PALETTES = {
  naturelle: {
    label: 'Naturelle',
    cool: '#b9c8ff',
    core: '#ffe3b8',
    dust: '#241a2a',
    ha: '#ff8a6a',
  },
  chaude: {
    label: 'Chaude',
    cool: '#e8d3b0',
    core: '#ffcf8a',
    dust: '#2a1c18',
    ha: '#ff7048',
  },
  froide: {
    label: 'Froide',
    cool: '#a8c8ff',
    core: '#dce6ff',
    dust: '#151a2a',
    ha: '#ff7a9a',
  },
  rose: {
    label: 'Rose',
    cool: '#ffc0d8',
    core: '#ffe0c8',
    dust: '#2a1620',
    ha: '#ff5a7a',
  },
  emeraude: {
    label: 'Émeraude',
    cool: '#b8ffe0',
    core: '#f0ffd0',
    dust: '#12201a',
    ha: '#ff9a6a',
  },
  or: {
    label: 'Or',
    cool: '#ffe8b0',
    core: '#ffc060',
    dust: '#241a10',
    ha: '#ff6a3a',
  },
};

const NEBULA_PALETTES = {
  emission: { label: 'Émission (H-alpha)', colors: ['#ff4a5a', '#ff7a8a', '#ffb0a0'] },
  reflexion: { label: 'Réflexion', colors: ['#4a7aff', '#7aa8ff', '#b0d0ff'] },
  orion: { label: 'Orion', colors: ['#ff5a7a', '#8a6aff', '#4ab0ff'] },
  carene: { label: 'Carène', colors: ['#ff8a4a', '#ff4a6a', '#c05aff'] },
  voile: { label: 'Voile', colors: ['#4affc0', '#4a9aff', '#ff5a9a'] },
  monochrome: { label: 'Monochrome', colors: ['#c8d8ff', '#a0b8e0', '#e0e8ff'] },
};

const AURORA_PALETTES = {
  verte: { label: 'Verte', low: '#3aff9a', mid: '#6affc8', high: '#c8a0ff', glow: '#1a8a5a' },
  violette: { label: 'Violette', low: '#a05aff', mid: '#d08aff', high: '#ff8ae0', glow: '#5a2a8a' },
  rouge: { label: 'Rouge', low: '#ff5a6a', mid: '#ff8a7a', high: '#ffc0a0', glow: '#8a2a2a' },
  mixte: { label: 'Mixte', low: '#4aff9a', mid: '#8ae0ff', high: '#d08aff', glow: '#2a6a8a' },
  cyan: { label: 'Cyan', low: '#4affd8', mid: '#8ae0ff', high: '#c8c0ff', glow: '#1a6a7a' },
};

const LANDSCAPE_TYPES = {
  none: { label: 'Aucun (ciel seul)' },
  montagnes: { label: 'Montagnes' },
  alpes: { label: 'Alpes acérées' },
  collines: { label: 'Collines douces' },
  dunes: { label: 'Dunes' },
  foret: { label: 'Forêt de sapins' },
  lac: { label: 'Lac et montagnes' },
  ocean: { label: 'Océan' },
  desert: { label: 'Désert de rochers' },
  savane: { label: 'Savane' },
  arctique: { label: 'Banquise et icebergs' },
  ville: { label: 'Ville' },
  ruines: { label: 'Ruines antiques' },
  canyon: { label: 'Canyon' },
  volcan: { label: 'Volcan' },
};

const PROP_TYPES = {
  tente: { label: 'Tente éclairée' },
  feu: { label: 'Feu de camp' },
  telescope: { label: 'Télescope et astronome' },
  arbre: { label: 'Arbre solitaire' },
  sapins: { label: 'Bosquet de sapins' },
  cabane: { label: 'Cabane' },
  phare: { label: 'Phare' },
  moulin: { label: 'Éolienne' },
  eglise: { label: 'Église' },
  bateau: { label: 'Voilier' },
  cactus: { label: 'Cactus' },
  menhirs: { label: 'Menhirs' },
  personnage: { label: 'Silhouette' },
  observatoire: { label: 'Observatoire' },
  lucioles: { label: 'Lucioles' },
};

const METEOR_SHOWERS = {
  perseides: { label: 'Perséides', radiantRa: 3.13, radiantDec: 58, peak: '08-12' },
  geminides: { label: 'Géminides', radiantRa: 7.47, radiantDec: 32, peak: '12-14' },
  quadrantides: { label: 'Quadrantides', radiantRa: 15.47, radiantDec: 49, peak: '01-03' },
  lyrides: { label: 'Lyrides', radiantRa: 18.13, radiantDec: 34, peak: '04-22' },
  eta_aquarides: { label: 'Êta Aquarides', radiantRa: 22.47, radiantDec: -1, peak: '05-06' },
  orionides: { label: 'Orionides', radiantRa: 6.35, radiantDec: 16, peak: '10-21' },
  leonides: { label: 'Léonides', radiantRa: 10.27, radiantDec: 22, peak: '11-17' },
  draconides: { label: 'Draconides', radiantRa: 17.47, radiantDec: 54, peak: '10-08' },
};

const PLANETS = {
  mercure: { label: 'Mercure', color: '#d8c8b0', magnitude: -0.4 },
  venus: { label: 'Vénus', color: '#fff4d8', magnitude: -4.2 },
  mars: { label: 'Mars', color: '#ff8a5a', magnitude: 1.4 },
  jupiter: { label: 'Jupiter', color: '#ffe8c0', magnitude: -2.2 },
  saturne: { label: 'Saturne', color: '#ffe0a0', magnitude: 0.6 },
  uranus: { label: 'Uranus', color: '#b8f0ff', magnitude: 5.7 },
  neptune: { label: 'Neptune', color: '#8aa8ff', magnitude: 7.8 },
};

module.exports = {
  clamp,
  clamp01,
  lerp,
  smoothstep,
  hexToRgb,
  rgbToHex,
  hexToLinear,
  srgbToLinear,
  linearToSrgb,
  blackbody,
  starColor,
  SPECTRAL_TYPES,
  pickSpectralType,
  aces,
  mixRgb,
  SKY_PALETTES,
  MILKY_WAY_PALETTES,
  NEBULA_PALETTES,
  AURORA_PALETTES,
  LANDSCAPE_TYPES,
  PROP_TYPES,
  METEOR_SHOWERS,
  PLANETS,
};
