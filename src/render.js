'use strict';

/**
 * Chef d’orchestre du rendu : construit la scène, peint le ciel puis le
 * paysage, applique le post-traitement et encode le PNG.
 */

const { normalizeOptions, recipeOf } = require('./options');
const {
  buildScene, renderBackground, drawStars, drawConstellations, drawMoon,
  drawPlanets, drawGiant, drawMeteors, drawSatellites,
} = require('./sky');
const { renderLandscape } = require('./landscape');
const {
  createBuffer, downsample, addLayerUpsampled, compositeLayerUpsampled,
} = require('./raster');
const { postProcess, toSRGB, drawFrame, drawLabels } = require('./post');
const { encodePNG, encodeAPNG } = require('./png');
const { loadMap, MAP_CREDIT } = require('./milkyway');

/** Ajustements globaux selon le style demandé. */
function applyStyle(options) {
  const style = options.style;
  const p = options.post;
  switch (style) {
    case 'minimal':
      options.stars.density *= 0.55;
      options.stars.spikes *= 0.3;
      options.milkyWay.intensity *= 0.85;
      options.clouds.amount *= 0.5;
      p.vignette *= 0.5;
      p.grain = Math.min(p.grain, 0.02);
      p.bloom *= 0.7;
      break;
    case 'peinture':
      options.stars.density *= 0.9;
      options.stars.spikes *= 0.35;
      options.milkyWay.intensity *= 1.15;
      p.saturation = Math.min(2, p.saturation * 1.12);
      p.grain = Math.max(p.grain, 0.09);
      p.sharpen *= 0.5;
      p.bloom *= 1.2;
      break;
    case 'affiche':
      options.stars.density *= 0.8;
      options.stars.spikes *= 0.15;
      options.stars.colors *= 0.4;
      options.clouds.amount *= 0.3;
      options.landscape.detail *= 0.8;
      p.contrast = Math.min(2, p.contrast * 1.18);
      p.saturation = Math.min(2.5, p.saturation * 1.25);
      p.grain = Math.min(p.grain, 0.015);
      p.bloom *= 0.55;
      break;
    case 'science-fiction':
      options.milkyWay.nebula = Math.min(2, options.milkyWay.nebula * 1.5);
      options.milkyWay.intensity *= 1.1;
      p.saturation = Math.min(2.5, p.saturation * 1.15);
      p.chromatic = Math.max(p.chromatic, 0.3);
      p.bloom *= 1.25;
      break;
    case 'argentique':
      p.grain = Math.max(p.grain, 0.16);
      p.halation = Math.max(p.halation, 0.4);
      p.saturation *= 0.92;
      p.temperature += 6;
      p.contrast *= 1.04;
      break;
    case 'aquarelle':
      options.stars.density *= 0.75;
      options.stars.spikes = 0;
      options.milkyWay.intensity *= 1.2;
      p.sharpen = 0;
      p.saturation = Math.min(2.5, p.saturation * 1.18);
      p.bloom *= 1.4;
      p.grain = Math.max(p.grain, 0.07);
      break;
    default:
      break;
  }
  return options;
}

function backgroundSize(width, height) {
  // Le fond doit être rendu à la résolution finale : un ciel upscalé garde
  // toujours un aspect « texture floue », même avec un grain ajouté après.
  return { bw: width, bh: height };
}

/**
 * Rend une image.
 * @param {object} input options partielles
 * @param {{format?: 'png'|'apng', metadata?: boolean}} [opts]
 */
function renderImage(input = {}, opts = {}) {
  const options = applyStyle(normalizeOptions(input));
  const W = options.width;
  const H = options.height;
  const ss = Math.max(1, Math.min(3, options.supersample || 1));
  const iw = W * ss;
  const ih = H * ss;

  const scene = buildScene(options, { width: iw, height: ih });
  const buf = createBuffer(iw, ih);

  const { bw, bh } = backgroundSize(iw, ih);
  const bg = renderBackground(scene, bw, bh);
  addLayerUpsampled(buf, iw, ih, bg, bw, bh, 1);

  drawStars(buf, iw, ih, scene);
  // Les nuages sont composés ici, APRÈS les étoiles : ils occultent ainsi
  // réellement le champ stellaire au lieu d’être noyés sous les points.
  if (scene.cloudLayer) {
    const cl = scene.cloudLayer;
    compositeLayerUpsampled(buf, iw, ih, cl.data, cl.width, cl.height, 1);
  }
  drawConstellations(buf, iw, ih, scene);
  drawMoon(buf, iw, ih, scene);
  drawPlanets(buf, iw, ih, scene);
  drawGiant(buf, iw, ih, scene);
  drawMeteors(buf, iw, ih, scene);
  drawSatellites(buf, iw, ih, scene);

  const land = renderLandscape(buf, iw, ih, scene);
  scene.landscapeInfo = land;

  postProcess(buf, iw, ih, options.post, options.seed);
  const small = ss > 1 ? downsample(buf, iw, ih, ss) : buf;
  const rgb = toSRGB(small, W, H, options.post, options.seed);

  drawLabels(rgb, W, H, options.labels);
  drawFrame(rgb, W, H, options.frame);

  const meta = opts.metadata === false ? {} : buildMetadata(options, scene);
  const format = opts.format || options.output.format || 'png';
  const png = format === 'apng'
    ? encodeAPNG(W, H, [{ rgb, delayMs: 100 }], { text: meta })
    : encodePNG(W, H, rgb, { text: meta });

  return {
    png,
    rgb,
    width: W,
    height: H,
    options,
    scene,
    meta,
    format,
  };
}

function buildMetadata(options, scene) {
  const recipe = recipeOf(options);
  const meta = {
    Title: options.labels.title || `Galaxie Studio — ${options.presetLabel || 'nuit étoilée'}`,
    Software: 'Galaxie Studio',
    Comment: 'Image générée par Galaxie Studio (galaxymcp).',
    Seed: String(options.seed),
    Preset: options.presetId || 'personnalise',
    Aspect: options.aspect,
    Resolution: `${options.width}x${options.height}`,
    Date: scene.date.toISOString(),
    Latitude: String(options.latitude),
    Longitude: String(options.longitude),
    Bortle: String(options.bortle),
    Recipe: JSON.stringify(recipe),
  };
  // Licence CC BY 4.0 : le crédit accompagne toute image qui utilise la carte.
  if (options.milkyWay.enabled && options.milkyWay.map && loadMap()) {
    meta.Copyright = MAP_CREDIT;
    meta.Credit = 'ESO/S. Brunier - https://www.eso.org/public/images/eso0932a/';
  }
  return meta;
}

/** Rend une planche de variations en une seule image PNG. */
function renderVariations(baseOptions, count, opts = {}) {
  const { encodePNG: encode } = require('./png');
  const tiles = [];
  const variations = [];
  const list = Array.isArray(baseOptions) ? baseOptions : null;
  const n = list ? list.length : Math.max(1, Math.min(12, count || 4));
  for (let i = 0; i < n; i++) {
    const input = list ? list[i] : { ...baseOptions, seed: undefined };
    const res = renderImage(input, { metadata: false });
    tiles.push(res);
    variations.push({
      seed: res.options.seed,
      preset: res.options.presetId,
      width: res.width,
      height: res.height,
    });
  }
  const cols = opts.columns || Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const gap = opts.gap === undefined ? 8 : opts.gap;
  const tileW = tiles[0].width;
  const tileH = tiles[0].height;
  const W = cols * tileW + (cols - 1) * gap;
  const H = rows * tileH + (rows - 1) * gap;
  const out = new Uint8Array(W * H * 3).fill(0);
  tiles.forEach((tile, i) => {
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    const ox = cx * (tileW + gap);
    const oy = cy * (tileH + gap);
    for (let y = 0; y < tileH; y++) {
      const src = y * tileW * 3;
      const dst = ((oy + y) * W + ox) * 3;
      out.set(tile.rgb.subarray(src, src + tileW * 3), dst);
    }
  });
  const png = encode(W, H, out, {
    text: {
      Title: 'Galaxie Studio — variations',
      Software: 'Galaxie Studio',
      Variations: JSON.stringify(variations),
    },
  });
  return { png, width: W, height: H, tiles: variations };
}

module.exports = {
  renderImage,
  renderVariations,
  applyStyle,
  buildMetadata,
};
