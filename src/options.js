'use strict';

/**
 * Schéma d’options de Galaxie Studio : valeurs par défaut, fusion profonde,
 * normalisation, résolutions et catalogue lisible par l’interface.
 */

const { randomSeed } = require('./rng');
const {
  SKY_PALETTES,
  MILKY_WAY_PALETTES,
  NEBULA_PALETTES,
  AURORA_PALETTES,
  LANDSCAPE_TYPES,
  PROP_TYPES,
  METEOR_SHOWERS,
} = require('./color');
const { PRESETS, PRESET_IDS, getPreset } = require('./presets');

const DEFAULTS = {
  preset: null,
  seed: null,
  width: null,
  height: null,
  aspect: '16:9',
  resolution: 'hd',
  supersample: 'auto',
  date: null,
  latitude: 44.5,
  longitude: 6.5,
  timezone: 1,
  bortle: 2,
  style: 'photo',
  palette: 'nuit-profonde',
  sky: {
    gradient: 1,
    glow: 1,
    airglow: 0.22,
    lightPollution: 0.12,
    lightPollutionX: 0.5,
    horizonGlow: 1,
  },
  stars: {
    density: 1,
    brightness: 1,
    colors: 0.85,
    spikes: 0.6,
    limitingMagnitude: 6.8,
    halo: 0.5,
  },
  milkyWay: {
    enabled: true,
    intensity: 1,
    palette: 'naturelle',
    width: 9,
    core: 1,
    dust: 1,
    structure: 1,
    align: 'diagonale',
    angle: -32,
    offsetX: 0,
    offsetY: 0,
    nebula: 0.5,
    map: true,
  },
  camera: {
    mode: 'auto',
    target: 'voie-lactee',
    ra: null,
    dec: null,
    fov: 78,
    roll: 0,
    projection: 'gnomonique',
  },
  constellations: {
    show: 'aucune',
    lines: 0.35,
    labels: 0.5,
    starLabels: 0,
    color: '#8fb4ff',
    glow: 0.5,
  },
  moon: {
    enabled: true,
    phase: 'auto',
    scale: 6,
    x: null,
    y: null,
    glow: 1,
    earthshine: 0.08,
    halo: 0.6,
    color: '#fff6e0',
  },
  planets: {
    show: 'auto',
    labels: false,
    scale: 2,
    glow: 1,
    giant: {
      enabled: false,
      x: 0.7,
      y: 0.3,
      radius: 0.15,
      color1: '#c98a5a',
      color2: '#f0d8a8',
      bands: 1.2,
      rings: true,
      ringColor: '#d8c0a0',
      moons: 2,
    },
  },
  meteors: {
    count: 3,
    shower: 'auto',
    intensity: 1,
    angle: null,
  },
  satellites: { count: 0 },
  aurora: {
    enabled: false,
    intensity: 1,
    palette: 'verte',
    height: 0.35,
    curtain: 1,
  },
  clouds: {
    amount: 0.14,
    opacity: 0.5,
    height: 0.55,
    color: '#0a0e18',
  },
  landscape: {
    type: 'montagnes',
    horizon: 0.78,
    layers: 3,
    haze: 0.35,
    color: '#05060a',
    detail: 1,
    water: false,
    reflection: 0.6,
    ripple: 1,
    snow: 0,
    foreground: 0.5,
  },
  props: [],
  post: {
    exposure: 1,
    contrast: 1.05,
    saturation: 1,
    temperature: 0,
    tint: 0,
    bloom: 0.5,
    bloomThreshold: 0.7,
    halation: 0.2,
    grain: 0.06,
    vignette: 0.35,
    chromatic: 0.15,
    tonemap: 'aces',
    sharpen: 0.2,
    lift: 0,
    gamma: 1,
  },
  labels: {
    title: null,
    subtitle: null,
    signature: null,
    color: '#dfe8ff',
    opacity: 0.75,
    position: 'bas-gauche',
    scale: 1,
  },
  frame: { enabled: false, width: 0.02, color: '#000000' },
  output: { format: 'png', quality: 9 },
  metadata: true,
};

const ASPECTS = {
  '16:9': { label: '16:9 — paysage', ratio: 16 / 9 },
  '9:16': { label: '9:16 — portrait', ratio: 9 / 16 },
  '1:1': { label: '1:1 — carré', ratio: 1 },
  '4:5': { label: '4:5 — portrait réseau', ratio: 4 / 5 },
  '3:2': { label: '3:2 — photo', ratio: 3 / 2 },
  '2:3': { label: '2:3 — portrait photo', ratio: 2 / 3 },
  '21:9': { label: '21:9 — cinéma', ratio: 21 / 9 },
  '2:1': { label: '2:1 — panoramique', ratio: 2 },
  '5:4': { label: '5:4 — classique', ratio: 5 / 4 },
  '4:3': { label: '4:3 — classique', ratio: 4 / 3 },
};

const RESOLUTIONS = {
  preview: { label: 'Aperçu (960 px)', longEdge: 960 },
  hd: { label: 'HD (1600 px)', longEdge: 1600 },
  '2k': { label: '2K (2560 px)', longEdge: 2560 },
  '4k': { label: '4K (3840 px)', longEdge: 3840 },
  custom: { label: 'Personnalisée', longEdge: null },
};

const STYLES = {
  photo: { label: 'Photo réaliste' },
  peinture: { label: 'Peinture' },
  affiche: { label: 'Affiche graphique' },
  minimal: { label: 'Minimal' },
  'science-fiction': { label: 'Science-fiction' },
  argentique: { label: 'Argentique' },
  aquarelle: { label: 'Aquarelle' },
};

const TARGETS = {
  'voie-lactee': { label: 'Cœur de la Voie lactée' },
  lune: { label: 'Lune' },
  orion: { label: 'Orion' },
  scorpion: { label: 'Scorpion' },
  cygne: { label: 'Cygne' },
  'croix-du-sud': { label: 'Croix du Sud' },
  pleiades: { label: 'Pléiades' },
  andromede: { label: 'Andromède' },
  random: { label: 'Champ aléatoire' },
  personnalise: { label: 'Position manuelle (RA/Dec)' },
};

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function deepClone(value) {
  if (Array.isArray(value)) return value.map(deepClone);
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepClone(v);
    return out;
  }
  return value;
}

function deepMerge(base, patch) {
  if (!isPlainObject(patch)) return deepClone(patch);
  const out = isPlainObject(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = deepMerge(out[key], value);
    } else {
      out[key] = deepClone(value);
    }
  }
  return out;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, fallback, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
};

function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'galaxie';
}

function resolveAspect(aspect) {
  if (typeof aspect === 'number' && Number.isFinite(aspect) && aspect > 0) {
    return { id: String(aspect), ratio: aspect, label: `Ratio ${aspect.toFixed(2)}` };
  }
  const key = String(aspect || '16:9').trim();
  if (ASPECTS[key]) return { id: key, ratio: ASPECTS[key].ratio, label: ASPECTS[key].label };
  const m = key.match(/^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/i);
  if (m) {
    const ratio = Number(m[1]) / Number(m[2]);
    if (Number.isFinite(ratio) && ratio > 0) return { id: key, ratio, label: `${m[1]}:${m[2]}` };
  }
  return { id: '16:9', ratio: 16 / 9, label: ASPECTS['16:9'].label };
}

function dimensionsFor(aspect, resolution, width, height) {
  const a = resolveAspect(aspect);
  const resKey = RESOLUTIONS[resolution] ? resolution : 'hd';
  const longEdge = RESOLUTIONS[resKey].longEdge;
  let w = Number(width);
  let h = Number(height);
  const explicit = Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0;

  if (explicit && (resKey === 'custom' || !longEdge)) {
    // dimensions fournies telles quelles
  } else if (explicit && resKey !== 'custom') {
    // la résolution imposée prime, sauf si l’utilisateur a demandé custom
    const edge = longEdge;
    if (a.ratio >= 1) {
      w = edge;
      h = Math.round(edge / a.ratio);
    } else {
      h = edge;
      w = Math.round(edge * a.ratio);
    }
  } else {
    const edge = longEdge || 1600;
    if (a.ratio >= 1) {
      w = edge;
      h = Math.round(edge / a.ratio);
    } else {
      h = edge;
      w = Math.round(edge * a.ratio);
    }
  }

  w = Math.max(64, Math.round(w / 2) * 2);
  h = Math.max(64, Math.round(h / 2) * 2);
  return { width: w, height: h, aspect: a };
}

function resolveSupersample(requested, width, height) {
  let ssaa;
  if (requested === 'auto' || requested === undefined || requested === null) {
    ssaa = width * height <= 1_600_000 ? 2 : 1;
  } else {
    ssaa = clamp(Math.round(Number(requested) || 1), 1, 3);
  }
  // Plafond mémoire : ~12 M de pixels internes.
  while (ssaa > 1 && width * height * ssaa * ssaa > 12_000_000) ssaa -= 1;
  return ssaa;
}

function normalizeProps(props) {
  if (!props) return [];
  const list = Array.isArray(props) ? props : [props];
  return list
    .map((p) => {
      if (typeof p === 'string') return { type: p, x: 0.5, scale: 1, flip: false };
      if (!isPlainObject(p)) return null;
      const type = String(p.type || p.prop || '').toLowerCase();
      if (!PROP_TYPES[type]) return null;
      return {
        type,
        x: num(p.x, 0.5, -0.2, 1.2),
        y: p.y === undefined || p.y === null ? null : num(p.y, 0.9, 0, 1.2),
        scale: num(p.scale, 1, 0.15, 4),
        flip: Boolean(p.flip),
      };
    })
    .filter(Boolean);
}

function normalizeShow(value, allowed, fallback = 'aucune') {
  if (Array.isArray(value)) return value.map((v) => String(v).toLowerCase()).filter(Boolean);
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).toLowerCase();
}

/**
 * Applique preset + surcharges + valeurs par défaut, puis normalise.
 * Ne modifie jamais l’objet d’entrée.
 */
function normalizeOptions(input = {}) {
  const raw = isPlainObject(input) ? deepClone(input) : {};
  const preset = getPreset(raw.preset);
  let merged = deepMerge(DEFAULTS, preset ? preset.options : {});
  merged = deepMerge(merged, raw);
  if (preset) merged.preset = preset.id;

  // Dimensions
  const dims = dimensionsFor(merged.aspect, merged.resolution, merged.width, merged.height);
  merged.width = dims.width;
  merged.height = dims.height;
  merged.aspect = dims.aspect.id;
  merged.aspectRatio = dims.aspect.ratio;
  merged.supersample = resolveSupersample(merged.supersample, merged.width, merged.height);

  // Seed
  if (merged.seed === null || merged.seed === undefined || merged.seed === '') {
    merged.seed = randomSeed();
  } else if (typeof merged.seed !== 'number') {
    const n = Number(merged.seed);
    merged.seed = Number.isFinite(n) ? Math.abs(Math.floor(n)) : String(merged.seed);
  }

  // Lieu et date d’observation (sert à la Lune, aux planètes et aux métadonnées).
  merged.latitude = num(merged.latitude, 44.5, -89.9, 89.9);
  merged.longitude = num(merged.longitude, 6.5, -180, 180);
  merged.timezone = num(merged.timezone, 1, -12, 14);
  merged.bortle = Math.round(num(merged.bortle, 2, 1, 9));
  if (merged.date === undefined) merged.date = null;

  // Énumérations
  if (!SKY_PALETTES[merged.palette]) merged.palette = 'nuit-profonde';
  if (!STYLES[merged.style]) merged.style = 'photo';
  if (!MILKY_WAY_PALETTES[merged.milkyWay.palette]) merged.milkyWay.palette = 'naturelle';
  if (!AURORA_PALETTES[merged.aurora.palette]) merged.aurora.palette = 'verte';
  if (!LANDSCAPE_TYPES[merged.landscape.type]) merged.landscape.type = 'montagnes';
  if (!TARGETS[merged.camera.target]) merged.camera.target = 'voie-lactee';
  if (!['gnomonique', 'stereographique'].includes(merged.camera.projection)) {
    merged.camera.projection = 'gnomonique';
  }
  if (!['auto', 'reinhard', 'aces', 'filmique'].includes(merged.post.tonemap)) {
    merged.post.tonemap = 'aces';
  }
  if (!['png', 'apng'].includes(merged.output.format)) merged.output.format = 'png';
  if (!['bas-gauche', 'bas-droite', 'haut-gauche', 'haut-droite', 'centre'].includes(merged.labels.position)) {
    merged.labels.position = 'bas-gauche';
  }
  if (!METEOR_SHOWERS[merged.meteors.shower]) merged.meteors.shower = 'auto';

  // Nombres
  merged.sky.gradient = num(merged.sky.gradient, 1, 0, 2);
  merged.sky.glow = num(merged.sky.glow, 1, 0, 3);
  merged.sky.airglow = num(merged.sky.airglow, 0.22, 0, 2);
  merged.sky.lightPollution = num(merged.sky.lightPollution, 0.12, 0, 2);
  merged.sky.lightPollutionX = num(merged.sky.lightPollutionX, 0.5, -0.5, 1.5);
  merged.sky.horizonGlow = num(merged.sky.horizonGlow, 1, 0, 3);

  merged.stars.density = num(merged.stars.density, 1, 0, 3);
  merged.stars.brightness = num(merged.stars.brightness, 1, 0, 3);
  merged.stars.colors = num(merged.stars.colors, 0.85, 0, 1);
  merged.stars.spikes = num(merged.stars.spikes, 0.6, 0, 2);
  merged.stars.limitingMagnitude = num(merged.stars.limitingMagnitude, 6.8, 3, 9);
  merged.stars.halo = num(merged.stars.halo, 0.5, 0, 2);

  merged.milkyWay.intensity = num(merged.milkyWay.intensity, 1, 0, 3);
  merged.milkyWay.width = num(merged.milkyWay.width, 9, 2, 30);
  merged.milkyWay.core = num(merged.milkyWay.core, 1, 0, 2);
  merged.milkyWay.dust = num(merged.milkyWay.dust, 1, 0, 2);
  merged.milkyWay.structure = num(merged.milkyWay.structure, 1, 0, 2);
  merged.milkyWay.angle = num(merged.milkyWay.angle, -32, -180, 180);
  merged.milkyWay.offsetX = num(merged.milkyWay.offsetX, 0, -0.5, 0.5);
  merged.milkyWay.offsetY = num(merged.milkyWay.offsetY, 0, -0.5, 0.5);
  merged.milkyWay.nebula = num(merged.milkyWay.nebula, 0.5, 0, 2);
  // Carte réelle de l’ESO par défaut ; false revient au modèle procédural.
  merged.milkyWay.map = merged.milkyWay.map !== false && merged.milkyWay.map !== 'false';
  if (!['horizontale', 'verticale', 'diagonale', 'aucune'].includes(merged.milkyWay.align)) {
    merged.milkyWay.align = 'diagonale';
  }

  merged.camera.fov = num(merged.camera.fov, 78, 12, 140);
  merged.camera.roll = num(merged.camera.roll, 0, -180, 180);
  merged.camera.ra = merged.camera.ra === null || merged.camera.ra === undefined
    ? null : num(merged.camera.ra, 0, 0, 360);
  merged.camera.dec = merged.camera.dec === null || merged.camera.dec === undefined
    ? null : num(merged.camera.dec, 0, -89.5, 89.5);

  merged.constellations.show = normalizeShow(merged.constellations.show, null, 'aucune');
  merged.constellations.lines = num(merged.constellations.lines, 0.35, 0, 2);
  merged.constellations.labels = num(merged.constellations.labels, 0.5, 0, 2);
  merged.constellations.starLabels = num(merged.constellations.starLabels, 0, 0, 2);
  merged.constellations.glow = num(merged.constellations.glow, 0.5, 0, 2);

  merged.moon.scale = num(merged.moon.scale, 6, 1, 40);
  merged.moon.x = merged.moon.x === null || merged.moon.x === undefined ? null : num(merged.moon.x, 0.7, -0.2, 1.2);
  merged.moon.y = merged.moon.y === null || merged.moon.y === undefined ? null : num(merged.moon.y, 0.25, -0.2, 1.2);
  merged.moon.glow = num(merged.moon.glow, 1, 0, 3);
  merged.moon.earthshine = num(merged.moon.earthshine, 0.08, 0, 1);
  merged.moon.halo = num(merged.moon.halo, 0.6, 0, 2);
  if (merged.moon.phase !== 'auto') {
    const p = Number(merged.moon.phase);
    merged.moon.phase = Number.isFinite(p) ? ((p % 1) + 1) % 1 : 'auto';
  }

  merged.planets.show = normalizeShow(merged.planets.show, null, 'auto');
  merged.planets.scale = num(merged.planets.scale, 2, 0.5, 12);
  merged.planets.glow = num(merged.planets.glow, 1, 0, 3);
  merged.planets.giant.radius = num(merged.planets.giant.radius, 0.15, 0.02, 0.45);
  merged.planets.giant.x = num(merged.planets.giant.x, 0.7, -0.2, 1.2);
  merged.planets.giant.y = num(merged.planets.giant.y, 0.3, -0.2, 1.2);
  merged.planets.giant.bands = num(merged.planets.giant.bands, 1.2, 0, 4);
  merged.planets.giant.moons = Math.round(num(merged.planets.giant.moons, 2, 0, 8));

  merged.meteors.count = Math.round(num(merged.meteors.count, 3, 0, 80));
  merged.meteors.intensity = num(merged.meteors.intensity, 1, 0, 3);
  merged.meteors.angle = merged.meteors.angle === null || merged.meteors.angle === undefined
    ? null : num(merged.meteors.angle, 0, -180, 180);

  merged.satellites.count = Math.round(num(merged.satellites.count, 0, 0, 20));

  merged.aurora.intensity = num(merged.aurora.intensity, 1, 0, 3);
  merged.aurora.height = num(merged.aurora.height, 0.35, 0.08, 0.8);
  merged.aurora.curtain = num(merged.aurora.curtain, 1, 0, 3);

  merged.clouds.amount = num(merged.clouds.amount, 0.14, 0, 1);
  merged.clouds.opacity = num(merged.clouds.opacity, 0.5, 0, 1);
  merged.clouds.height = num(merged.clouds.height, 0.55, 0.1, 0.95);

  merged.landscape.horizon = num(merged.landscape.horizon, 0.78, 0.35, 0.95);
  merged.landscape.layers = Math.round(num(merged.landscape.layers, 3, 1, 5));
  merged.landscape.haze = num(merged.landscape.haze, 0.35, 0, 1);
  merged.landscape.detail = num(merged.landscape.detail, 1, 0, 2);
  merged.landscape.reflection = num(merged.landscape.reflection, 0.6, 0, 1.5);
  merged.landscape.ripple = num(merged.landscape.ripple, 1, 0, 3);
  merged.landscape.snow = num(merged.landscape.snow, 0, 0, 1);
  merged.landscape.foreground = num(merged.landscape.foreground, 0.5, 0, 1.5);
  if (['lac', 'ocean'].includes(merged.landscape.type)) merged.landscape.water = true;

  merged.props = normalizeProps(merged.props);

  merged.post.exposure = num(merged.post.exposure, 1, 0.1, 5);
  merged.post.contrast = num(merged.post.contrast, 1.05, 0.4, 2);
  merged.post.saturation = num(merged.post.saturation, 1, 0, 2.5);
  merged.post.temperature = num(merged.post.temperature, 0, -50, 50);
  merged.post.tint = num(merged.post.tint, 0, -50, 50);
  merged.post.bloom = num(merged.post.bloom, 0.5, 0, 2);
  merged.post.bloomThreshold = num(merged.post.bloomThreshold, 0.7, 0, 3);
  merged.post.halation = num(merged.post.halation, 0.2, 0, 2);
  merged.post.grain = num(merged.post.grain, 0.06, 0, 0.5);
  merged.post.vignette = num(merged.post.vignette, 0.35, 0, 1.5);
  merged.post.chromatic = num(merged.post.chromatic, 0.15, 0, 1.5);
  merged.post.sharpen = num(merged.post.sharpen, 0.2, 0, 1.5);
  merged.post.lift = num(merged.post.lift, 0, -0.2, 0.3);
  merged.post.gamma = num(merged.post.gamma, 1, 0.6, 1.6);

  merged.labels.scale = num(merged.labels.scale, 1, 0.4, 3);
  merged.labels.opacity = num(merged.labels.opacity, 0.75, 0, 1);
  merged.frame.width = num(merged.frame.width, 0.02, 0, 0.1);
  merged.output.quality = Math.round(num(merged.output.quality, 9, 0, 9));

  merged.presetId = preset ? preset.id : null;
  merged.presetLabel = preset ? preset.label : null;
  return merged;
}

/** Options compactes pour les métadonnées et la recette. */
function recipeOf(options) {
  const o = deepClone(options);
  delete o.aspectRatio;
  delete o.presetId;
  delete o.presetLabel;
  delete o.width;
  delete o.height;
  return o;
}

function catalog() {
  const list = (obj) => Object.entries(obj).map(([id, v]) => ({ id, label: v.label, ...v }));
  return {
    presets: PRESET_IDS.map((id) => ({
      id,
      label: PRESETS[id].label,
      description: PRESETS[id].description,
      tags: PRESETS[id].tags || [],
    })),
    palettes: list(SKY_PALETTES),
    milkyWayPalettes: list(MILKY_WAY_PALETTES),
    nebulaPalettes: list(NEBULA_PALETTES),
    auroraPalettes: list(AURORA_PALETTES),
    landscapes: list(LANDSCAPE_TYPES),
    props: list(PROP_TYPES),
    meteorShowers: Object.entries(METEOR_SHOWERS).map(([id, v]) => ({ id, ...v })),
    aspects: Object.entries(ASPECTS).map(([id, v]) => ({ id, ...v })),
    resolutions: Object.entries(RESOLUTIONS).map(([id, v]) => ({ id, ...v })),
    styles: list(STYLES),
    targets: list(TARGETS),
    defaults: deepClone(DEFAULTS),
    limits: {
      maxPixels: 12_000_000,
      maxVariations: 12,
      maxTimelapseFrames: 60,
      maxOutputWidth: 7680,
      maxOutputHeight: 7680,
    },
  };
}

/** Parse `a.b.c=12` ou `a.b.c={"x":1}` pour la CLI. */
function parseOptionAssignment(assignment) {
  const idx = String(assignment).indexOf('=');
  if (idx < 1) throw new Error(`Option invalide : ${assignment} (attendu clé=valeur).`);
  const path = assignment.slice(0, idx).trim().split('.');
  const rawValue = assignment.slice(idx + 1).trim();
  let value;
  if (rawValue === 'true') value = true;
  else if (rawValue === 'false') value = false;
  else if (rawValue === 'null') value = null;
  else if (/^-?\d+(?:\.\d+)?$/.test(rawValue)) value = Number(rawValue);
  else if (/^[\[{"]/.test(rawValue)) {
    try {
      value = JSON.parse(rawValue);
    } catch {
      value = rawValue;
    }
  } else value = rawValue;

  const out = {};
  let cursor = out;
  for (let i = 0; i < path.length - 1; i++) {
    cursor[path[i]] = {};
    cursor = cursor[path[i]];
  }
  cursor[path[path.length - 1]] = value;
  return out;
}

module.exports = {
  DEFAULTS,
  ASPECTS,
  RESOLUTIONS,
  STYLES,
  TARGETS,
  deepClone,
  deepMerge,
  normalizeOptions,
  dimensionsFor,
  resolveAspect,
  resolveSupersample,
  recipeOf,
  catalog,
  parseOptionAssignment,
  slugify,
};
