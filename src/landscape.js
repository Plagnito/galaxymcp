'use strict';

/**
 * Paysages : silhouettes de terrain, eau et reflets, éléments bâtis
 * (ville, ruines, volcan, canyon) et props posés au premier plan.
 *
 * Toutes les formes sont dessinées sur le buffer linéaire déjà rempli par
 * le ciel : les reflets peuvent donc reprendre les étoiles et la Lune.
 */

const { createNoise2D, fbm, ridged, smoothstep: noiseSmooth } = require('./noise');
const { hexToLinear, lerp, clamp01, SKY_PALETTES } = require('./color');
const { makeRng, hash32 } = require('./rng');
const {
  addGlow, addSegment, strokeSegment, fillPolygon, fillCircle, fillRect, mixPixel,
  sampleBilinear,
} = require('./raster');

const mix3 = (a, b, t) => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

const DARK = [0.004, 0.006, 0.011];
const WARM = '#ffb066';
const WARM_DEEP = '#ff7a3a';
const COOL_LIGHT = '#bcd0ff';

/* --------------------------- silhouettes de terrain ---------------------- */

function drawSilhouette(buf, W, H, topAt, color, opts = {}) {
  const rim = opts.rim || 0;
  const rimColor = opts.rimColor || [0.05, 0.06, 0.1];
  const snow = opts.snow || 0;
  const snowColor = opts.snowColor || [0.09, 0.11, 0.15];
  const snowLine = opts.snowLine === undefined ? 0 : opts.snowLine;
  const shadeDepth = opts.shadeDepth === undefined ? 0.32 : opts.shadeDepth;
  const bottom = Math.min(H - 1, opts.bottom === undefined ? H - 1 : opts.bottom);
  const texture = opts.texture === undefined ? 0.35 : opts.texture;
  const tex = texture > 0 ? createNoise2D(hash32(`${opts.seed || 'land'}:silhouette`)) : null;
  const facetTex = texture > 0 ? createNoise2D(hash32(`${opts.seed || 'land'}:facet`)) : null;
  const texScale = opts.textureScale || 1;
  const striation = opts.striation === undefined ? 0.4 : opts.striation;

  for (let x = 0; x < W; x++) {
    const ty = topAt(x);
    // Pente locale de la crête : une face tournée vers la source de lumière
    // est plus claire, l’autre reste dans l’ombre — c’est ce contraste qui
    // donne du volume, davantage que la hauteur brute du relief.
    const slope = (topAt(Math.min(W - 1, x + 2)) - topAt(Math.max(0, x - 2))) * 0.25;
    const lit = clamp01(0.5 - slope * 0.32);
    const y0 = Math.max(0, Math.floor(ty));
    const cover = clamp01(1 - (ty - y0));
    const maxDepth = Math.max(1, bottom - ty);
    for (let y = y0; y <= bottom; y++) {
      const d = (y - ty) / maxDepth;
      let r = color[0] * (1 - shadeDepth * d);
      let g = color[1] * (1 - shadeDepth * d);
      let b = color[2] * (1 - shadeDepth * d);
      if (tex) {
        // Relief rocheux : masse, grain fin et facettes anguleuses. Les
        // facettes sont obtenues avec du bruit ridged et sont plus fortes
        // près de la crête, là où la roche est directement éclairée.
        // Domaine tourné : le réseau du bruit de valeur ne doit pas
        // s’aligner sur les colonnes, sinon la roche se raye verticalement.
        const rx = x * 0.934 - y * 0.358;
        const ry = x * 0.358 + y * 0.934;
        const n1 = fbm(tex, rx * 0.012 * texScale, ry * 0.018 * texScale, 3);
        const n2 = tex(rx * 0.08 * texScale, ry * 0.11 * texScale);
        const facet = ridged(facetTex, rx * 0.023 * texScale + 11, ry * 0.031 * texScale, 4, 2.1, 0.55);
        // Stratification oblique et fissures : la roche n’est pas un bruit
        // isotrope, elle se casse en bancs et en plans inclinés.
        const strata = Math.sin(y * 0.055 * texScale + n1 * 5.5 + x * 0.0015);
        const fissure = Math.pow(clamp01((facet - 0.56) * 1.8), 2);
        const shade = (1 + (n1 * 0.55 + n2 * 0.25) * texture * (0.55 + 0.45 * (1 - d)))
          * (1 + (facet - 0.52) * texture * 0.7 * (1 - d * 0.55))
          * (1 - fissure * striation * texture * 0.42)
          * (0.94 + 0.06 * strata)
          // Éclairage par la pente : seulement près de la crête, sinon chaque
          // colonne garde la teinte de son sommet et l’on voit des stries.
          * (1 + 0.24 * (lit - 0.5) * Math.exp(-(y - ty) / (H * 0.02)));
        r *= shade;
        g *= shade;
        b *= shade;
      }
      if (snow > 0 && ty < snowLine) {
        const sd = y - ty;
        if (sd < snow) {
          const a = (1 - sd / snow) * 0.85;
          r = lerp(r, snowColor[0], a);
          g = lerp(g, snowColor[1], a);
          b = lerp(b, snowColor[2], a);
        }
      }
      if (rim > 0 && y - y0 < 2) {
        // Le liseré n’éclaire que les versants exposés : une crête uniforme
        // ferait immédiatement « dessin animé ».
        const a = rim * (y === y0 ? 1 : 0.34) * (0.3 + 0.7 * lit);
        r = lerp(r, rimColor[0], a);
        g = lerp(g, rimColor[1], a);
        b = lerp(b, rimColor[2], a);
      }
      const i = (y * W + x) * 3;
      if (y === y0 && cover < 0.999) {
        // Antialiasing de la ligne de crête, indispensable en 4K.
        buf[i] = buf[i] * (1 - cover) + r * cover;
        buf[i + 1] = buf[i + 1] * (1 - cover) + g * cover;
        buf[i + 2] = buf[i + 2] * (1 - cover) + b * cover;
      } else {
        buf[i] = r;
        buf[i + 1] = g;
        buf[i + 2] = b;
      }
    }
  }
}

function ridgeProfile(kind, noise, noise2, x, W, layer, total, seedShift) {
  const u = x / W;
  const depth = total > 1 ? layer / (total - 1) : 0;
  const off = seedShift + layer * 17.3;
  let h;
  switch (kind) {
    case 'alpes': {
      const warp = fbm(noise, u * 1.6 + off, 0.8, 3) * 0.6;
      const uu = u + warp * 0.06;
      const r = ridged(noise2, uu * 2.2 + off + warp, 1.3, 6, 2.1, 0.55);
      const steep = ridged(noise2, uu * 5.1 + off + 3.9, 4.4, 4, 2.2, 0.5);
      const n = fbm(noise, uu * 4.1 + off, 3.1, 4) * 0.5 + 0.5;
      h = Math.pow(clamp01(r * 0.64 + steep * 0.19 + n * 0.17), 1.28);
      h = 0.14 + h * 1.12;
      break;
    }
    case 'montagnes': {
      // Domaine déformé à deux échelles + crêtes emboîtées : la ligne de
      // faîte alterne pics anguleux, épaules et brèches, au lieu d’une
      // courbe fractale uniformément « dentelée ».
      const warp = fbm(noise, u * 1.8 + off, 0.4, 3) * 0.9;
      const warpFine = fbm(noise2, u * 6.4 + off + 2.7, 1.9, 3) * 0.55;
      const uu = u + warp * 0.075 + warpFine * 0.022;
      const mass = fbm(noise, uu * 2.1 + off, 1.7, 5) * 0.5 + 0.5;
      const main = ridged(noise2, uu * 2.4 + off, 2.2, 5, 2.05, 0.55);
      const minor = ridged(noise2, uu * 5.8 + off + 9.3, 3.7, 4, 2.2, 0.5);
      const fine = ridged(noise, uu * 13 + off - 4.1, 6.2, 3, 2.1, 0.5);
      const breach = fbm(noise, uu * 3.1 - off, 5.5, 3) * 0.5 + 0.5;
      h = clamp01(mass * 0.4 + main * 0.34 + minor * 0.15 + fine * 0.07 - 0.03);
      h *= 0.78 + 0.22 * Math.pow(clamp01(breach * 1.35), 1.4);
      h = Math.pow(h, 1.1);
      break;
    }
    case 'collines': {
      const n = fbm(noise, u * 1.7 + off, 2.2, 4) * 0.5 + 0.5;
      const n2 = fbm(noise2, u * 3.6 + off, 5.1, 3) * 0.5 + 0.5;
      h = clamp01(n * 0.85 + n2 * 0.15);
      break;
    }
    case 'dunes': {
      const n = fbm(noise, u * 1.5 + off, 4.2, 3) * 0.5 + 0.5;
      const wave = 0.5 + 0.5 * Math.sin(u * 7.5 + off + n * 2.4);
      h = clamp01(wave * 0.55 + n * 0.45);
      break;
    }
    case 'foret': {
      const n = fbm(noise, u * 2.1 + off, 1.1, 4) * 0.5 + 0.5;
      h = 0.25 + n * 0.6;
      break;
    }
    case 'savane': {
      const n = fbm(noise, u * 1.4 + off, 6.1, 3) * 0.5 + 0.5;
      h = 0.2 + n * 0.25;
      break;
    }
    case 'desert': {
      const n = fbm(noise, u * 1.8 + off, 2.8, 4) * 0.5 + 0.5;
      const r = ridged(noise2, u * 2.5 + off, 1.4, 3);
      h = Math.floor(clamp01(n * 0.7 + r * 0.35) * 5) / 5;
      break;
    }
    case 'arctique': {
      const n = fbm(noise, u * 1.9 + off, 3.7, 3) * 0.5 + 0.5;
      h = 0.18 + n * 0.3;
      break;
    }
    default: {
      const n = fbm(noise, u * 2.3 + off, 2.4, 4) * 0.5 + 0.5;
      h = n;
    }
  }
  return h * (1 - depth * 0.22);
}

function ridgeAmplitude(kind, H, detail, layer, total) {
  const depth = total > 1 ? layer / (total - 1) : 0;
  const base = {
    alpes: 0.45,
    montagnes: 0.37,
    collines: 0.11,
    dunes: 0.085,
    foret: 0.07,
    savane: 0.045,
    desert: 0.17,
    arctique: 0.065,
  }[kind] || 0.22;
  return base * H * (0.8 + detail * 0.35) * (1 - depth * 0.25);
}

function drawRidgeLayers(buf, W, H, scene, kind, horizonY, bottom) {
  const o = scene.options.landscape;
  const noise = createNoise2D(hash32(`${scene.seed}:terrain-a`));
  const noise2 = createNoise2D(hash32(`${scene.seed}:terrain-b`));
  const rng = makeRng(hash32(`${scene.seed}:terrain-c`));
  const seedShift = rng.range(0, 120);
  const land = hexToLinear(o.color);
  const palette = SKY_PALETTES[scene.options.palette] || SKY_PALETTES['nuit-profonde'];
  const glow = hexToLinear(palette.glow);
  const moonAmt = scene.moon ? 0.25 + 0.75 * scene.moon.illumination : 0.12;
  const hazeCol = mix3(scale3(glow, 0.45), [0.02, 0.03, 0.055], 0.35);
  const rimColor = mix3([0.05, 0.065, 0.11], glow, 0.35);

  const total = Math.max(1, Math.min(5, o.layers));
  // Perspective atmosphérique : les crêtes lointaines prennent la couleur
  // du ciel bas. Sans elle, toutes les couches sont du même noir et seules
  // leurs arêtes se voient, comme un dessin en fil de fer.
  const skyRef = sampleSkyBand(buf, W, H, horizonY, H * 0.08);
  let skyMean = [0, 0, 0];
  for (let x = 0; x < W; x++) {
    skyMean[0] += skyRef[x * 3] / W;
    skyMean[1] += skyRef[x * 3 + 1] / W;
    skyMean[2] += skyRef[x * 3 + 2] / W;
  }
  const skyLum = 0.2126 * skyMean[0] + 0.7152 * skyMean[1] + 0.0722 * skyMean[2];
  skyMean = mix3(skyMean, [skyLum, skyLum * 1.02, skyLum * 1.12], 0.5);
  for (let l = 0; l < total; l++) {
    const depth = total > 1 ? l / (total - 1) : 0;
    const amp = ridgeAmplitude(kind, H, o.detail, l, total);
    const base = horizonY + depth * H * 0.035;
    const profile = (x) => {
      const h = ridgeProfile(kind, noise, noise2, x, W, l, total, seedShift);
      return base - h * amp;
    };
    const haze = clamp01(o.haze * (0.55 * (1 - depth) + 0.18));
    const exposure = clamp01(0.42 + moonAmt * 0.32 + haze * 0.55);
    const aerial = total > 1 ? clamp01((0.18 + 0.5 * o.haze) * Math.pow(1 - depth, 1.4) * 1.6) : 0;
    const color = mix3(mix3(land, hazeCol, haze * (0.7 + 0.3 * moonAmt)), scale3(skyMean, 0.85), aerial);
    drawSilhouette(buf, W, H, profile, color, {
      rim: (l === total - 1 ? 0.5 : 0.2) * (0.55 + 0.45 * exposure),
      rimColor: scale3(rimColor, 0.6 + 0.4 * moonAmt),
      snow: kind === 'alpes' && l < total - 1 ? Math.max(2, H * 0.012) : 0,
      snowColor: scale3([0.12, 0.14, 0.19], 0.35 + 0.65 * moonAmt),
      snowLine: horizonY - H * 0.08,
      bottom: Math.min(H - 1, bottom),
      shadeDepth: 0.28,
      texture: (kind === 'dunes' ? 0.18 : 0.45) * (1 - aerial * 0.85),
      textureScale: 1 + l * 0.15,
      seed: `${scene.seed}:ridge-${l}`,
    });
    if (l < total - 1 && o.haze > 0) {
      // Brume de vallée : faible airlight juste sous les crêtes lointaines.
      const mistAmt = o.haze * 0.1 * (0.4 + moonAmt * 0.6);
      const step = Math.max(3, Math.round(W / 360));
      for (let x = 0; x < W; x += step) {
        addGlow(buf, W, H, x, profile(x) + H * 0.008, Math.max(1, H * 0.007), hazeCol, mistAmt);
      }
    }
    if (kind === 'dunes' && l > 0) {
      // Crête éclairée : seulement sur les versants tournés vers la lumière,
      // et plus nette au sommet des dunes, jamais un trait continu.
      const crestNoise = createNoise2D(hash32(`${scene.seed}:dune-crest-${l}`));
      for (let x = 0; x < W; x += 2) {
        const ty = profile(x);
        const slope = (profile(Math.min(W - 1, x + 6)) - profile(Math.max(0, x - 6))) / 12;
        const lit = clamp01(-slope * 6 + 0.15) * (0.4 + 0.6 * clamp01(crestNoise(x / W * 9, l * 3.3) + 0.5));
        if (lit < 0.03) continue;
        addGlow(buf, W, H, x, ty + 1, Math.max(1, H * 0.002), [0.09, 0.075, 0.055], 0.32 * lit * (0.3 + 0.7 * moonAmt));
      }
    }
  }
  return (x) => {
    const l = total - 1;
    const amp = ridgeAmplitude(kind, H, o.detail, l, total);
    const base = horizonY + H * 0.035;
    const h = ridgeProfile(kind, noise, noise2, Math.round(x), W, l, total, seedShift);
    return base - h * amp;
  };
}

/* --------------------------------- eau ----------------------------------- */

function drawWater(buf, W, H, scene, waterY, shoreAt) {
  const o = scene.options.landscape;
  const n1 = createNoise2D(hash32(`${scene.seed}:water-a`));
  const n2 = createNoise2D(hash32(`${scene.seed}:water-b`));
  const moon = scene.moon;
  const refl = o.reflection;
  const ripple = o.ripple;
  const waterBase = [0.0018, 0.0035, 0.0075];
  const skyTint = [0.022, 0.032, 0.055];
  const moonX = moon ? moon.x * W : -9999;
  const moonCol = moon ? moon.color : [0.6, 0.65, 0.8];
  const span = Math.max(1, H - waterY);

  for (let y = Math.max(1, Math.floor(waterY)); y < H; y++) {
    const d = (y - waterY) / span;
    for (let x = 0; x < W; x++) {
      const shore = shoreAt ? shoreAt(x) : H;
      if (y >= shore) continue;
      const u = x / W;
      const wob = (n1(u * 6, d * 7 + 3) * 0.55 + n2(u * 19, d * 27 + 7) * 0.45)
        * (1.4 + d * 8) * ripple;
      const sy = waterY - (y - waterY) * 0.94 - 2;
      // Légère diffusion verticale : l’eau n’est jamais un miroir parfait.
      // En ville, les lumières s’étirent en longues traînées verticales.
      const spread = (1.2 + (y - waterY) * 0.045) * (o.type === 'ville' ? 5 : 1);
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let k = -1; k <= 1; k++) {
        const yy = Math.max(0, sy + k * spread);
        sr += sampleBilinear(buf, W, H, x + wob * (1 + k * 0.15), yy, 0);
        sg += sampleBilinear(buf, W, H, x + wob * (1 + k * 0.15), yy, 1);
        sb += sampleBilinear(buf, W, H, x + wob * (1 + k * 0.15), yy, 2);
      }
      sr /= 3;
      sg /= 3;
      sb /= 3;
      const dim = (0.95 + 0.55 * (1 - d)) * refl;
      const lift = (0.55 + 0.45 * (1 - d)) * (0.25 + refl * 0.35);
      let r = waterBase[0] + sr * dim + skyTint[0] * lift;
      let g = waterBase[1] + sg * dim + skyTint[1] * lift;
      let b = waterBase[2] + sb * dim + skyTint[2] * lift;

      // Ondulations : fines lignes plus claires.
      const bandN = n2(u * 30 + 11, d * 46 + 3) * 0.5 + 0.5;
      const band = Math.pow(bandN, 6) * 0.045 * (0.3 + refl);
      r += band * 0.8;
      g += band * 0.9;
      b += band * 1.1;

      // Chemin de Lune : scintillements alignés sous l’astre.
      if (moon) {
        const spreadX = (0.02 + d * 0.22) * W;
        const near = Math.exp(-Math.pow((x - moonX) / spreadX, 2));
        const sp = n2(u * 180 + 5, d * 120 + 17) * 0.5 + 0.5;
        const sparkle = Math.pow(sp, 10) * near * (1 - d * 0.3) * (0.3 + moon.illumination);
        r += moonCol[0] * sparkle * 1.5;
        g += moonCol[1] * sparkle * 1.5;
        b += moonCol[2] * sparkle * 1.5;
      }

      const i = (y * W + x) * 3;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
    }
  }

  // Ligne d’eau : écume très discrète.
  const foam = [0.045, 0.055, 0.08];
  for (let x = 0; x < W; x++) {
    const a = (n1(x * 0.012, 3.7) * 0.5 + 0.5) * 0.4;
    addGlow(buf, W, H, x, waterY + 1, Math.max(1, H * 0.0025), foam, a);
  }
}

function drawShore(buf, W, H, scene, shoreAt, groundColor) {
  const land = hexToLinear(scene.options.landscape.color);
  const color = mix3(land, groundColor || DARK, 0.25);
  drawSilhouette(buf, W, H, shoreAt, color, {
    rim: 0.35,
    rimColor: [0.05, 0.06, 0.09],
    bottom: H - 1,
    shadeDepth: 0.4,
    texture: 0.5,
    textureScale: 1.6,
    seed: `${scene.seed}:shore`,
  });
  // Petits galets et reflets au bord.
  const rng = makeRng(hash32(`${scene.seed}:pebbles`));
  for (let i = 0; i < 90; i++) {
    const x = rng.range(0, W);
    const y = shoreAt(x) + rng.range(1, H * 0.02);
    addGlow(buf, W, H, x, y, Math.max(0.8, H * 0.0016), [0.05, 0.055, 0.07], rng.range(0.1, 0.5));
  }
  // Touffes d’herbe et petits rochers sur la berge.
  for (let i = 0; i < 26; i++) {
    const x = rng.range(0, W);
    const y = shoreAt(x) + rng.range(-H * 0.004, H * 0.012);
    const h = rng.range(H * 0.006, H * 0.022);
    const lean = rng.range(-h * 0.5, h * 0.5);
    strokeSegment(buf, W, H, x, y, x + lean, y - h, Math.max(0.7, H * 0.0018), DARK, 0.9);
    strokeSegment(buf, W, H, x, y, x + lean * 0.4 - h * 0.35, y - h * 0.75, Math.max(0.6, H * 0.0014), DARK, 0.7);
    strokeSegment(buf, W, H, x, y, x + lean * 0.4 + h * 0.3, y - h * 0.65, Math.max(0.6, H * 0.0014), DARK, 0.7);
  }
}

/* ------------------------------- éléments -------------------------------- */

/**
 * Ville : trois rangées d’immeubles (la plus lointaine voilée par la brume
 * lumineuse), retraits et flèches, grilles de fenêtres allumées étage par
 * étage, façades éclairées par la rue et feux d’obstacle rouges.
 */
function drawCity(buf, W, H, scene, horizonY) {
  const o = scene.options.landscape;
  const rng = makeRng(hash32(`${scene.seed}:city`));
  const land = hexToLinear(o.color);
  const base = Math.round(horizonY + H * 0.03);
  const unit = H / 900;
  const skyRef = sampleSkyBand(buf, W, H, base - H * 0.04, H * 0.1);
  let skyMean = [0, 0, 0];
  for (let x = 0; x < W; x++) {
    for (let c = 0; c < 3; c++) skyMean[c] += skyRef[x * 3 + c] / W;
  }
  const warm = hexToLinear('#ffc070');
  const white = hexToLinear('#fff0d8');
  const cool = hexToLinear('#b8d0ff');
  const sodium = hexToLinear('#ff9a40');
  const red = [1.0, 0.12, 0.06];

  if (!o.water) fillRect(buf, W, H, 0, base, W, H, mix3(land, [0.01, 0.012, 0.02], 0.6), 1);

  // Façade : plus claire en bas (lumière de la rue), liseré sur l’arête gauche.
  const facade = (x0, y0, x1, y1, col) => {
    const xa = Math.max(0, Math.floor(x0));
    const xb = Math.min(W - 1, Math.ceil(x1) - 1);
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
      const street = Math.exp(-(base - y) / (H * 0.05));
      for (let x = xa; x <= xb; x++) {
        const edge = x - xa < Math.max(1, unit) ? 1.5 : 1;
        const i = (y * W + x) * 3;
        buf[i] = (col[0] * edge) + sodium[0] * street * 0.012;
        buf[i + 1] = (col[1] * edge) + sodium[1] * street * 0.012;
        buf[i + 2] = (col[2] * edge) + sodium[2] * street * 0.012;
      }
    }
  };

  const windows = (x0, y0, x1, y1, scale, dim) => {
    const fh = Math.max(3, 9 * unit * scale);
    const cw = Math.max(3, 7 * unit * scale);
    const ww = Math.max(1, cw * 0.42);
    const wh = Math.max(1, fh * 0.48);
    const cols = Math.floor((x1 - x0 - cw * 0.5) / cw);
    const rows = Math.floor((y1 - y0 - fh * 0.8) / fh);
    if (cols < 1 || rows < 1) return;
    const ox = x0 + (x1 - x0 - cols * cw) / 2 + (cw - ww) / 2;
    // Beaucoup d’immeubles presque éteints, quelques tours de bureaux vives.
    const busy = rng.chance(0.3) ? rng.range(0.25, 0.45) : rng.range(0.02, 0.16);
    const tone = rng.chance(0.7) ? warm : rng.chance(0.6) ? white : cool;
    for (let r = 0; r < rows; r++) {
      // Étages entiers allumés ou éteints, pas un semis uniforme.
      const floorLit = rng.chance(0.08) ? 0.8 : rng.chance(0.35) ? 0.01 : busy;
      for (let c = 0; c < cols; c++) {
        const wx = ox + c * cw;
        const wy = y0 + fh * 0.6 + r * fh;
        if (rng.next() < floorLit) {
          const col = rng.chance(0.85) ? tone : warm;
          const amp = rng.range(0.35, 1.0) * dim;
          fillRect(buf, W, H, wx, wy, wx + ww, wy + wh, scale3(col, amp * 0.38), 1);
          if (scale > 0.8 && rng.chance(0.15)) addGlow(buf, W, H, wx + ww / 2, wy + wh / 2, ww * 1.4, col, 0.05 * amp);
        } else {
          // Vitre éteinte : reflète un peu le ciel.
          fillRect(buf, W, H, wx, wy, wx + ww, wy + wh, scale3(skyMean, 0.35 * dim), 0.6);
        }
      }
    }
  };

  const rows = [
    { scale: 0.55, hMax: 0.13, haze: 0.35, gap: 0.004 },
    { scale: 0.8, hMax: 0.2, haze: 0.15, gap: 0.008 },
    { scale: 1.0, hMax: 0.26, haze: 0.0, gap: 0.02 },
  ];
  for (const row of rows) {
    let x = -W * 0.03;
    const rowBase = base + (row.scale - 1) * H * 0.004;
    while (x < W * 1.03) {
      const w = W * rng.range(0.022, 0.06) * row.scale * 1.3;
      const tall = rng.chance(0.1);
      const h = H * rng.range(0.035, row.hMax) * (tall ? 1.45 : 1);
      const top = rowBase - h;
      const shade = rng.range(0.7, 1.25);
      const col = mix3(scale3(mix3(land, [0.012, 0.014, 0.024], 0.5), shade), scale3(skyMean, 0.6), row.haze);
      facade(x, top, x + w, rowBase, col);
      windows(x, top, x + w, rowBase, row.scale, 1 - row.haze * 0.6);
      // Retrait au sommet.
      if (rng.chance(0.35)) {
        const inset = w * rng.range(0.15, 0.28);
        const sh = h * rng.range(0.12, 0.3);
        facade(x + inset, top - sh, x + w - inset, top + 1, col);
        windows(x + inset, top - sh, x + w - inset, top, row.scale, 1 - row.haze * 0.6);
        if (tall || rng.chance(0.4)) {
          const sx = x + w / 2;
          const sy = top - sh - H * rng.range(0.02, 0.06) * row.scale;
          strokeSegment(buf, W, H, sx, top - sh, sx, sy, Math.max(1, 1.6 * unit * row.scale), col, 1);
          addGlow(buf, W, H, sx, sy, Math.max(1, 2.2 * unit), red, 0.9 * (1 - row.haze * 0.5));
          addGlow(buf, W, H, sx, sy, Math.max(2, 9 * unit), red, 0.06);
        }
      } else if (rng.chance(0.3)) {
        // Réservoirs et cages d’ascenseur sur le toit.
        const bw = w * rng.range(0.15, 0.3);
        const bx = x + rng.range(0.1, 0.6) * w;
        facade(bx, top - h * 0.06, bx + bw, top + 1, col);
      }
      x += w + W * rng.range(0, row.gap);
    }
  }
  // Lumière de rue qui monte entre les immeubles.
  for (let i = 0; i < 14; i++) {
    addGlow(buf, W, H, rng.range(0, W), base - H * 0.01, W * rng.range(0.04, 0.09), sodium, 0.025);
  }
  return base;
}

function drawRuins(buf, W, H, scene, horizonY) {
  const rng = makeRng(hash32(`${scene.seed}:ruins`));
  const land = hexToLinear(scene.options.landscape.color);
  const stone = mix3(land, [0.035, 0.033, 0.03], 0.7);
  const base = horizonY + H * 0.06;
  fillRect(buf, W, H, 0, base, W, H, mix3(land, DARK, 0.4), 1);

  const cx = W * 0.55;
  const u = H * 0.055;
  const cols = 6;
  const colW = u * 0.28;
  const gap = u * 0.55;
  const totalW = cols * colW + (cols - 1) * gap;
  const left = cx - totalW / 2;
  const floor = base;
  // Socle et marches.
  fillRect(buf, W, H, left - u * 0.4, floor - u * 0.12, left + totalW + u * 0.4, floor, stone, 1);
  fillRect(buf, W, H, left - u * 0.2, floor - u * 0.24, left + totalW + u * 0.2, floor - u * 0.1, scale3(stone, 0.8), 1);

  const heights = [];
  for (let i = 0; i < cols; i++) {
    const broken = rng.chance(0.3);
    const h = broken ? rng.range(u * 0.5, u * 1.7) : rng.range(u * 2.1, u * 2.5);
    heights.push(h);
    const x = left + i * (colW + gap);
    fillRect(buf, W, H, x, floor - h, x + colW, floor - u * 0.2, stone, 1);
    // Chapiteau.
    if (!broken) {
      fillRect(buf, W, H, x - colW * 0.22, floor - h - u * 0.1, x + colW * 1.22, floor - h, scale3(stone, 1.2), 1);
    }
    // Cannelures.
    for (let k = 1; k < 3; k++) {
      addSegment(buf, W, H, x + (colW * k) / 3, floor - h + u * 0.05, x + (colW * k) / 3, floor - u * 0.24, Math.max(0.5, W / 2400), scale3(stone, 0.55), 1);
    }
  }
  // Entablement partiel.
  const topAvg = floor - Math.min(...heights.filter((h) => h > u)) - u * 0.16;
  fillRect(buf, W, H, left - u * 0.3, topAvg, left + totalW * 0.62, topAvg + u * 0.22, stone, 1);
  fillRect(buf, W, H, left + totalW * 0.66, topAvg + u * 0.02, left + totalW + u * 0.3, topAvg + u * 0.2, scale3(stone, 0.9), 1);

  // Colonne tombée.
  const fx = left + totalW * 0.82;
  const fy = floor - u * 0.12;
  addSegment(buf, W, H, fx - u * 0.8, fy, fx + u * 0.5, fy - u * 0.12, colW * 1.1, stone, 1);
  addGlow(buf, W, H, cx, floor - u * 0.4, u * 0.8, [0.06, 0.055, 0.05], 0.12);
  return base;
}

/**
 * Canyon vu depuis son lit : deux falaises qui fuient vers un point de fuite
 * central, strates horizontales qui convergent, buttes lointaines dans la
 * brume et lit de rivière à sec. Les falaises sont dessinées colonne par
 * colonne (forme monotone en x), ce qui permet un ombrage par pixel.
 */
function drawCanyon(buf, W, H, scene, horizonY) {
  const o = scene.options.landscape;
  const noise = createNoise2D(hash32(`${scene.seed}:canyon`));
  const noise2 = createNoise2D(hash32(`${scene.seed}:canyon-b`));
  const rng = makeRng(hash32(`${scene.seed}:canyon-rocks`));
  const land = hexToLinear(o.color);
  const rock = mix3(land, [0.055, 0.028, 0.02], 0.7);
  const moonAmt = scene.moon ? 0.3 + 0.7 * scene.moon.illumination : 0.15;
  const skyRef = sampleSkyBand(buf, W, H, horizonY, H * 0.1);
  const vpx = W * (0.5 + rng.range(-0.06, 0.06));
  const floorTop = horizonY + H * 0.012;

  // Buttes lointaines dans l’échancrure, voilées par la distance.
  const butte = (x) => {
    const u = x / W;
    const n = fbm(noise2, u * 5.2 + 3.1, 1.7, 3) * 0.5 + 0.5;
    const step = Math.round(n * 4) / 4;
    const rough = fbm(noise, u * 60, 3.3, 2) * H * 0.004;
    return floorTop - H * (0.012 + 0.085 * Math.pow(step, 1.4)) + rough;
  };
  for (let x = 0; x < W; x++) {
    const ty = butte(x);
    const sr = skyRef[x * 3];
    const sg = skyRef[x * 3 + 1];
    const sb = skyRef[x * 3 + 2];
    for (let y = Math.max(0, Math.floor(ty)); y <= floorTop; y++) {
      const i = (y * W + x) * 3;
      buf[i] = rock[0] * 0.55 + sr * 0.38;
      buf[i + 1] = rock[1] * 0.55 + sg * 0.38;
      buf[i + 2] = rock[2] * 0.55 + sb * 0.38;
    }
  }

  // Sol du canyon en perspective, avec un lit de rivière à sec.
  for (let y = Math.max(0, Math.floor(floorTop)); y < H; y++) {
    const dist = (y - floorTop) / Math.max(1, H - floorTop);
    const zw = 1 / (dist + 0.03);
    const haze = Math.exp(-dist * 8);
    for (let x = 0; x < W; x++) {
      const xw = (x - vpx) / W * zw;
      const bedX = 0.35 * fbm(noise, zw * 0.08 + 2.2, 0.4, 2);
      const bed = Math.exp(-Math.pow((xw - bedX) / 0.22, 2));
      const tex = fbm(noise2, xw * 2.1, zw * 0.9, 3);
      const shade = (0.75 + 0.3 * tex + 0.45 * bed) * (0.7 + 0.3 * moonAmt);
      const i = (y * W + x) * 3;
      buf[i] = rock[0] * shade * (1 - haze * 0.5) + skyRef[x * 3] * haze * 0.3;
      buf[i + 1] = rock[1] * shade * (1 - haze * 0.5) + skyRef[x * 3 + 1] * haze * 0.3;
      buf[i + 2] = rock[2] * shade * (1 - haze * 0.5) + skyRef[x * 3 + 2] * haze * 0.3;
    }
  }

  // Falaises : sommet en gradins qui descend vers le point de fuite, pied
  // qui suit la perspective, strates qui convergent.
  const wall = (side) => {
    const off = side < 0 ? 0 : 7.7;
    const inner = side < 0 ? vpx - W * rng.range(0.1, 0.16) : vpx + W * rng.range(0.1, 0.16);
    const span = side < 0 ? inner : W - inner;
    const nearTop = horizonY - H * rng.range(0.42, 0.55);
    for (let k = 0; k <= span; k++) {
      const x = side < 0 ? k : W - 1 - k;
      const d = k / Math.max(1, span); // 0 au bord de l’image, 1 au fond
      const n = fbm(noise, d * 3.4 + off, 2.3, 4) * 0.5 + 0.5;
      // Contreforts : le sommet descend par ressauts verticaux, pas en rampe.
      const q = (1 - d) * 5.5 + 1.8 * (n - 0.5);
      const stepIdx = Math.max(0, Math.floor(q));
      const qf = q - Math.floor(q);
      // Ressaut raide mais pas vertical, hauteur propre à chaque contrefort.
      const stair = Math.max(0, stepIdx + noiseSmooth(0.7, 0.97, qf));
      const own = 0.85 + 0.3 * (noise(stair * 3.7 + off, 4.4) * 0.5 + 0.5);
      const rough = fbm(noise2, (x / W) * 38 + off, 7.3, 3) * H * (0.004 + 0.012 * (1 - d));
      const rise = Math.min(1, Math.pow(stair / 5.5, 1.05)) * own;
      const buttress = 0.82 + 0.32 * ((stepIdx * 0.618) % 1);
      const top = floorTop - (floorTop - nearTop) * rise + rough;
      const foot = lerp(H + H * 0.05, floorTop, Math.pow(d, 0.85));
      const scale = lerp(1, 0.1, Math.pow(d, 0.8));
      const haze = Math.pow(d, 2.2) * 0.55;
      const sr = skyRef[x * 3];
      const sg = skyRef[x * 3 + 1];
      const sb = skyRef[x * 3 + 2];
      const y0 = Math.max(0, Math.floor(top));
      const cover = clamp01(1 - (top - y0));
      for (let y = y0; y <= Math.min(H - 1, foot); y++) {
        const sy = (y - horizonY) / (scale * H);
        const strata = Math.sin(sy * 26 + 2.5 * noise2(x / W * 3 / scale, sy * 2));
        const tex = fbm(noise2, (x / W) * 9 / scale + off, sy * 4, 3);
        const rim = Math.exp(-(y - top) / Math.max(1, H * 0.012 * scale));
        const shade = (0.8 + 0.2 * strata + 0.25 * tex + 0.6 * rim * (0.4 + moonAmt))
          * buttress * (side < 0 ? 0.9 : 1.08);
        const i = (y * W + x) * 3;
        let r = rock[0] * shade * (1 - haze) + sr * haze * 0.6;
        let g = rock[1] * shade * (1 - haze) + sg * haze * 0.6;
        let b = rock[2] * shade * (1 - haze) + sb * haze * 0.6;
        if (y === y0 && cover < 0.999) {
          r = buf[i] * (1 - cover) + r * cover;
          g = buf[i + 1] * (1 - cover) + g * cover;
          b = buf[i + 2] * (1 - cover) + b * cover;
        }
        buf[i] = r;
        buf[i + 1] = g;
        buf[i + 2] = b;
      }
    }
  };
  wall(-1);
  wall(1);

  // Éboulis au pied des falaises.
  for (let i = 0; i < 60; i++) {
    const near = rng.next();
    const y = lerp(floorTop + H * 0.01, H * 0.99, near * near);
    const x = rng.chance(0.5) ? rng.range(0, W * 0.25) : rng.range(W * 0.75, W);
    addGlow(buf, W, H, x, y, Math.max(1, H * 0.012 * (0.3 + near)), scale3(rock, 0.45), rng.range(0.3, 0.7));
  }
  return H * 0.95;
}

function drawVolcano(buf, W, H, scene, horizonY) {
  const rng = makeRng(hash32(`${scene.seed}:volcano`));
  const land = hexToLinear(scene.options.landscape.color);
  const rock = mix3(land, [0.03, 0.02, 0.018], 0.6);
  const base = H * 0.96;
  fillRect(buf, W, H, 0, base - H * 0.02, W, H, mix3(land, DARK, 0.5), 1);

  // Stratovolcan : pentes concaves (raides au sommet, étalées à la base),
  // sommet tronqué par le cratère, contreforts et relief rugueux.
  const cx = W * 0.62;
  const peakY = horizonY - H * 0.24;
  const half = W * 0.34;
  const edgeNoise = createNoise2D(hash32(`${scene.seed}:volcano-edge`));
  const footY = horizonY + H * 0.03;
  const topAt = (x) => {
    const foothill = footY - (fbm(edgeNoise, (x / W) * 3.1 + 5, 2.2, 4) * 0.5 + 0.5) * H * 0.05;
    const e = Math.abs(x - cx) / half;
    if (e >= 1) return foothill;
    const crater = Math.max(e, 0.055);
    let y = peakY + (footY - peakY) * (1 - Math.pow(1 - crater, 2.1));
    y += fbm(edgeNoise, (x / W) * 22, 7.7, 3) * H * 0.006 * (0.4 + e);
    return Math.min(y, foothill);
  };
  drawSilhouette(buf, W, H, topAt, rock, {
    rim: 0.4,
    rimColor: [0.09, 0.04, 0.025],
    texture: 0.55,
    textureScale: 1.3,
    shadeDepth: 0.35,
    seed: `${scene.seed}:volcan`,
  });

  // Cratère.
  const craterY = topAt(cx) + H * 0.004;
  addGlow(buf, W, H, cx, craterY, W * 0.06, hexToLinear(WARM_DEEP), 0.45);
  addGlow(buf, W, H, cx, craterY, W * 0.13, hexToLinear('#ff4a20'), 0.16);
  addGlow(buf, W, H, cx, craterY - H * 0.02, W * 0.16, [0.25, 0.08, 0.03], 0.08);

  // Coulées de lave.
  for (let i = 0; i < 3; i++) {
    // Chaque coulée part du cratère et colle à la surface du flanc.
    let x = cx + rng.range(-W * 0.015, W * 0.015);
    let y = topAt(x) + H * 0.003;
    const drift = rng.range(-0.6, 0.6);
    for (let k = 0; k < 16; k++) {
      const t = k / 15;
      const nx = x + drift * W * 0.006 + rng.range(-W * 0.003, W * 0.003);
      const ny = Math.max(y + H * 0.011, topAt(nx) + H * 0.004);
      addSegment(buf, W, H, x, y, nx, ny, Math.max(0.8, W * 0.0035 * (1 - t * 0.6)), hexToLinear('#ff6a2a'), 0.55 * (1 - t * 0.5));
      addGlow(buf, W, H, nx, ny, W * 0.006, hexToLinear('#ff8a40'), 0.25 * (1 - t));
      x = nx;
      y = ny;
    }
  }
  // Fumée.
  const smoke = [0.03, 0.028, 0.03];
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    addGlow(buf, W, H, cx + Math.sin(t * 5) * W * 0.03, craterY - H * (0.03 + t * 0.14), W * (0.02 + t * 0.05), smoke, 0.05 * (1 - t * 0.7));
  }
  return base;
}

/**
 * Moyenne du ciel juste au-dessus de l’horizon, colonne par colonne :
 * c’est ce que reflètent la glace, la neige mouillée ou un sol lisse.
 */
function sampleSkyBand(buf, W, H, y1, span) {
  const out = new Float32Array(W * 3);
  const y0 = Math.max(0, Math.floor(y1 - span));
  const yEnd = Math.max(y0 + 1, Math.min(H, Math.floor(y1)));
  for (let x = 0; x < W; x++) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let y = y0; y < yEnd; y++) {
      const i = (y * W + x) * 3;
      r += buf[i];
      g += buf[i + 1];
      b += buf[i + 2];
    }
    const n = yEnd - y0;
    out[x * 3] = r / n;
    out[x * 3 + 1] = g / n;
    out[x * 3 + 2] = b / n;
  }
  // Flou horizontal : un reflet diffus, pas un miroir.
  const blurred = new Float32Array(W * 3);
  const R = Math.max(2, Math.round(W / 60));
  for (let x = 0; x < W; x++) {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let k = Math.max(0, x - R); k <= Math.min(W - 1, x + R); k += 2) {
      r += out[k * 3];
      g += out[k * 3 + 1];
      b += out[k * 3 + 2];
      n++;
    }
    blurred[x * 3] = r / n;
    blurred[x * 3 + 1] = g / n;
    blurred[x * 3 + 2] = b / n;
  }
  return blurred;
}

function drawArctic(buf, W, H, scene, horizonY) {
  const o = scene.options.landscape;
  const noise = createNoise2D(hash32(`${scene.seed}:arctic`));
  const noise2 = createNoise2D(hash32(`${scene.seed}:arctic-b`));
  const rng = makeRng(hash32(`${scene.seed}:icebergs`));
  const land = hexToLinear(o.color);
  const iceY = Math.round(horizonY + H * 0.02);
  const moonAmt = scene.moon ? 0.3 + 0.7 * scene.moon.illumination : 0.2;
  const palette = SKY_PALETTES[scene.options.palette] || SKY_PALETTES['nuit-profonde'];
  const glow = hexToLinear(palette.glow);
  const skyRef = sampleSkyBand(buf, W, H, iceY, H * 0.16);

  // Chaîne lointaine, basse, voilée et enneigée.
  const far = (x) => iceY + H * 0.004
    - ridgeProfile('montagnes', noise, noise2, x, W, 0, 1, 31.7) * H * 0.13;
  const farColor = mix3(scale3(land, 0.8), mix3(scale3(glow, 0.6), [0.035, 0.05, 0.08], 0.5), 0.8);
  drawSilhouette(buf, W, H, far, farColor, {
    bottom: iceY,
    rim: 0.35,
    rimColor: scale3([0.1, 0.13, 0.18], 0.4 + 0.6 * moonAmt),
    snow: Math.max(2, H * 0.01),
    snowColor: scale3([0.08, 0.1, 0.14], 0.4 + 0.6 * moonAmt),
    snowLine: iceY,
    texture: 0.25,
    seed: `${scene.seed}:arctic-far`,
  });

  // Banquise : reflet diffus du ciel (fort à l’horizon, faible à nos pieds)
  // et congères dont la texture se resserre avec la distance.
  const ice = scale3([0.03, 0.045, 0.07], 0.55 + 0.45 * moonAmt);
  for (let y = iceY; y < H; y++) {
    const dist = (y - iceY) / Math.max(1, H - iceY);
    const zw = 1 / (dist + 0.035);
    const fres = 0.08 + 0.6 * Math.exp(-dist * 3.4);
    const lightFall = 0.8 + 0.35 * dist;
    for (let x = 0; x < W; x++) {
      const xw = (x / W - 0.5) * zw;
      const tex = fbm(noise, xw * 1.3 + 4.2, zw * 0.55, 4);
      const streak = ridged(noise2, xw * 0.5 + zw * 0.12, zw * 2.6, 3);
      const shade = (0.86 + 0.3 * tex + 0.14 * (streak - 0.5)) * lightFall;
      const i = (y * W + x) * 3;
      buf[i] = ice[0] * shade * (1 - fres) + skyRef[x * 3] * fres;
      buf[i + 1] = ice[1] * shade * (1 - fres) + skyRef[x * 3 + 1] * fres;
      buf[i + 2] = ice[2] * shade * (1 - fres) + skyRef[x * 3 + 2] * fres;
    }
  }

  // Icebergs : tabulaires ou en aiguilles, contours irréguliers, du plus
  // lointain au plus proche. Une face éclairée par la Lune, l’autre dans l’ombre.
  const bergs = [];
  const count = Math.floor(rng.range(4, 8));
  for (let k = 0; k < count; k++) bergs.push({ depth: rng.next(), x: rng.range(0.03, 0.97) * W, k });
  bergs.sort((p, q) => p.depth - q.depth);
  const shadow = scale3([0.025, 0.035, 0.055], 0.5 + 0.5 * moonAmt);
  const litColor = scale3([0.09, 0.12, 0.17], 0.35 + 0.65 * moonAmt);
  for (const g of bergs) {
    const s = 0.4 + g.depth * 1.1;
    const by = iceY + H * (0.004 + g.depth * g.depth * 0.11);
    const tabular = rng.chance(0.45);
    const w = W * rng.range(0.025, 0.065) * s;
    const h = H * rng.range(0.03, 0.07) * s * (tabular ? 0.6 : 1);
    const peakT = rng.range(0.35, 0.65);
    const top = [];
    const N = 22;
    let peak = 0;
    for (let j = 0; j <= N; j++) {
      const t = j / N;
      let env;
      if (tabular) env = noiseSmooth(0, 0.14, t) * (1 - noiseSmooth(0.84, 1, t));
      else {
        // Plusieurs pointes et épaules, pas une pyramide.
        const main = t < peakT ? Math.pow(t / peakT, 0.8) : Math.pow((1 - t) / (1 - peakT), 0.9);
        const second = Math.exp(-Math.pow((t - (peakT < 0.5 ? 0.75 : 0.25)) / 0.11, 2)) * 0.6;
        env = Math.min(1, Math.max(main * (0.75 + 0.25 * Math.sin(t * 9 + g.k)), second));
      }
      const jag = 1 + 0.22 * noise(t * 6 + g.k * 3.1, g.k * 1.7) + 0.12 * noise2(t * 19, g.k * 2.3);
      const py = by - h * env * jag;
      top.push([g.x - w + 2 * w * t, py]);
      if (py < top[peak][1]) peak = j;
    }
    fillPolygon(buf, W, H, [...top, [g.x + w, by], [g.x - w, by]], shadow, 1);
    const lit = top.slice(peak);
    lit.push([g.x + w, by], [top[peak][0] + w * 0.12, by]);
    fillPolygon(buf, W, H, lit, litColor, 0.7);
    for (let j = 1; j <= N; j++) {
      addSegment(buf, W, H, top[j - 1][0], top[j - 1][1], top[j][0], top[j][1],
        Math.max(0.6, W / 2400), litColor, j > peak ? 0.55 : 0.2);
    }
  }
  return iceY;
}

/**
 * Branche tortueuse et récursive (angle en radians, π/2 = vers le haut).
 * Chaque branche est faite de quelques tronçons légèrement déviés, puis se
 * divise en deux ou trois branches plus fines.
 */
function drawBranch(buf, W, H, x, y, ang, len, wid, depth, rng, color, spread) {
  let cx = x;
  let cy = y;
  let a = ang;
  const segs = 3;
  for (let s = 0; s < segs; s++) {
    a += rng.range(-0.2, 0.2);
    // Les branches retombent un peu sous leur poids.
    a -= Math.cos(a) * 0.04;
    const nx = cx + Math.cos(a) * (len / segs);
    const ny = cy - Math.sin(a) * (len / segs);
    strokeSegment(buf, W, H, cx, cy, nx, ny, Math.max(0.8, wid * (1 - (s / segs) * 0.3)), color, 1);
    cx = nx;
    cy = ny;
  }
  if (depth <= 0 || wid < 0.9) return { x: cx, y: cy };
  const kids = rng.chance(0.35) ? 3 : 2;
  for (let k = 0; k < kids; k++) {
    const da = (k / (kids - 1) - 0.5) * spread * 2 + rng.range(-0.18, 0.18);
    drawBranch(buf, W, H, cx, cy, a + da, len * rng.range(0.62, 0.8), wid * 0.64, depth - 1, rng, color, spread);
  }
  return { x: cx, y: cy };
}

/** Arbre mort du désert : tronc noueux, branches nues qui s’écartent. */
function drawDeadTree(buf, W, H, x, y, u, rng, color) {
  const lean = rng.range(-0.12, 0.12);
  drawBranch(buf, W, H, x, y, Math.PI / 2 + lean, u * 1.05, u * 0.16, 5, rng, color, 0.55);
  // Racines apparentes au pied.
  for (let k = 0; k < 3; k++) {
    const side = k - 1;
    strokeSegment(buf, W, H, x, y - u * 0.05, x + side * u * rng.range(0.2, 0.35), y + u * 0.02, Math.max(1, u * 0.05), color, 1);
  }
}

/** Acacia : quelques maîtresses branches et une couronne plate et effilochée. */
function drawAcaciaTree(buf, W, H, x, y, u, rng, color) {
  const crownY = y - u * rng.range(1.5, 1.9);
  const crownW = u * rng.range(1.3, 1.8);
  const trunkTop = y - u * 0.55;
  strokeSegment(buf, W, H, x, y, x + u * 0.04, trunkTop, Math.max(1.2, u * 0.13), color, 1);
  const limbs = 3 + Math.floor(rng.range(0, 3));
  for (let k = 0; k < limbs; k++) {
    const tx = x + (k / (limbs - 1) - 0.5) * crownW * 1.2 + rng.range(-u * 0.1, u * 0.1);
    const ty = crownY + u * rng.range(0.02, 0.12);
    const mx = lerp(x, tx, 0.45) + rng.range(-u * 0.08, u * 0.08);
    const my = lerp(trunkTop, ty, 0.5);
    strokeSegment(buf, W, H, x + u * 0.03, trunkTop, mx, my, Math.max(1, u * 0.08), color, 1);
    strokeSegment(buf, W, H, mx, my, tx, ty, Math.max(0.8, u * 0.05), color, 1);
  }
  // Couronne : une multitude de petites touffes sur une ellipse aplatie,
  // dessus presque plat, dessous déchiqueté.
  const tufts = 70;
  for (let k = 0; k < tufts; k++) {
    const t = rng.range(-1, 1);
    const edge = 1 - t * t;
    const tx = x + t * crownW;
    const ty = crownY + rng.range(-0.06, 0.22) * u * (0.4 + edge);
    fillCircle(buf, W, H, tx, ty, u * rng.range(0.07, 0.16) * (0.5 + 0.6 * edge), color, 1);
  }
}

function drawSavane(buf, W, H, scene, horizonY) {
  const noise = createNoise2D(hash32(`${scene.seed}:savane`));
  const rng = makeRng(hash32(`${scene.seed}:acacias`));
  const land = hexToLinear(scene.options.landscape.color);
  const groundY = horizonY + H * 0.025;
  const ground = mix3(land, [0.02, 0.015, 0.012], 0.45);
  for (let x = 0; x < W; x++) {
    const ty = groundY + (fbm(noise, (x / W) * 3.1, 0.7, 3) * 0.5 + 0.5) * H * 0.008;
    fillRect(buf, W, H, x, ty, x + 1, H, ground, 1);
  }
  const drawAcacia = (x, baseY, s) => drawAcaciaTree(buf, W, H, x, baseY, H * 0.045 * s, rng, DARK);
  for (let i = 0; i < 5; i++) {
    drawAcacia(rng.range(W * 0.08, W * 0.92), groundY + rng.range(H * 0.01, H * 0.06), rng.range(0.6, 1.2));
  }
  return groundY + H * 0.04;
}

function drawDesert(buf, W, H, scene, horizonY) {
  const rng = makeRng(hash32(`${scene.seed}:desert`));
  const land = hexToLinear(scene.options.landscape.color);
  const groundY = horizonY + H * 0.02;
  fillRect(buf, W, H, 0, groundY, W, H, mix3(land, [0.025, 0.017, 0.012], 0.5), 1);
  // Rochers et mesas.
  for (let i = 0; i < 9; i++) {
    const x = rng.range(0, W);
    const w = rng.range(W * 0.02, W * 0.09);
    const h = rng.range(H * 0.01, H * 0.05);
    const y = rng.range(groundY + H * 0.02, H * 0.96);
    const pts = [
      [x - w, y],
      [x - w * 0.6, y - h * 0.8],
      [x + w * 0.2, y - h],
      [x + w, y],
    ];
    fillPolygon(buf, W, H, pts, mix3(land, [0.035, 0.025, 0.02], 0.5), 1);
    addSegment(buf, W, H, x - w * 0.6, y - h * 0.8, x + w * 0.2, y - h, Math.max(0.7, W / 2200), [0.07, 0.05, 0.04], 0.4);
  }
  return groundY + H * 0.03;
}

/**
 * Épicéa : étages de branches tombantes qui se chevauchent, plus larges en
 * bas, pointe fine. Avec de la neige, le dessus de chaque étage est blanchi.
 */
function drawSpruce(buf, W, H, x, baseY, h, w, color, rng, snowCol) {
  strokeSegment(buf, W, H, x, baseY, x, baseY - h * 0.14, Math.max(1, w * 0.12), color, 1);
  const tiers = Math.max(4, Math.min(16, Math.round(h / Math.max(2, w * 0.34))));
  const bottom = baseY - h * 0.07;
  const span = h * 0.88;
  for (let k = 0; k < tiers; k++) {
    const t = k / tiers;
    const ty = bottom - span * t;
    const tw = w * Math.pow(1 - t, 0.95) * rng.range(0.8, 1.15);
    const th = (span / tiers) * 1.9;
    const droop = th * 0.28;
    const lw = tw * rng.range(0.82, 1.12);
    const rw = tw * rng.range(0.82, 1.12);
    fillPolygon(buf, W, H, [
      [x - lw, ty + droop], [x - lw * 0.55, ty - th * 0.15], [x, ty - th],
      [x + rw * 0.55, ty - th * 0.15], [x + rw, ty + droop], [x, ty + droop * 0.25],
    ], color, 1);
    // Touffes d’aiguilles au bout des branches : bord déchiqueté.
    if (w > 3) {
      fillPolygon(buf, W, H, [[x - lw, ty + droop], [x - lw * 1.12, ty + droop * 1.5], [x - lw * 0.8, ty + droop * 0.7]], color, 1);
      fillPolygon(buf, W, H, [[x + rw, ty + droop], [x + rw * 1.12, ty + droop * 1.5], [x + rw * 0.8, ty + droop * 0.7]], color, 1);
    }
    if (snowCol) {
      fillPolygon(buf, W, H, [
        [x - lw * 0.88, ty + droop * 0.55], [x, ty - th * 0.82], [x + rw * 0.88, ty + droop * 0.55], [x, ty - th * 0.45],
      ], snowCol, 0.5);
    }
  }
  strokeSegment(buf, W, H, x, bottom - span, x, baseY - h, Math.max(0.8, w * 0.06), color, 1);
}

function drawForest(buf, W, H, scene, horizonY) {
  const o = scene.options.landscape;
  const noise = createNoise2D(hash32(`${scene.seed}:forest`));
  const rng = makeRng(hash32(`${scene.seed}:trees`));
  const land = hexToLinear(o.color);
  const groundY = Math.round(horizonY + H * 0.03);
  const moonAmt = scene.moon ? 0.3 + 0.7 * scene.moon.illumination : 0.2;
  const skyRef = sampleSkyBand(buf, W, H, groundY, H * 0.12);
  let skyMean = [0, 0, 0];
  for (let x = 0; x < W; x++) {
    for (let c = 0; c < 3; c++) skyMean[c] += skyRef[x * 3 + c] / W;
  }
  const snow = o.snow;

  // Sol : neige qui renvoie la lumière du ciel, ou sous-bois sombre.
  for (let y = groundY; y < H; y++) {
    const dist = (y - groundY) / Math.max(1, H - groundY);
    const zw = 1 / (dist + 0.04);
    for (let x = 0; x < W; x++) {
      const tex = fbm(noise, (x / W - 0.5) * zw * 1.4, zw * 0.5, 3);
      const i = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const snowLit = skyRef[x * 3 + c] * (0.55 + 0.35 * (1 - dist)) + [0.02, 0.025, 0.04][c] * moonAmt;
        const dirt = land[c] * 0.8 + skyRef[x * 3 + c] * 0.06 * (1 - dist);
        buf[i + c] = lerp(dirt, snowLit, snow) * (0.9 + 0.15 * tex);
      }
    }
  }

  const rowTop = (x, shift) => groundY + shift + (fbm(noise, (x / W) * 2.6 + shift, 1.7, 3) * 0.5 + 0.5) * H * 0.012;
  const rows = [
    { n: 230, hMin: 0.012, hMax: 0.035, haze: 0.5, shift: -H * 0.004 },
    { n: 110, hMin: 0.025, hMax: 0.065, haze: 0.22, shift: H * 0.01 },
    { n: 26, hMin: 0.06, hMax: 0.13, haze: 0.0, shift: H * 0.03 },
  ];
  const dark = mix3(land, DARK, 0.5);
  for (const row of rows) {
    const col = mix3(dark, scale3(skyMean, 0.75), row.haze);
    const snowCol = snow > 0 ? scale3(mix3(skyMean, [0.05, 0.06, 0.09], 0.5), (1.1 + moonAmt) * (1 - row.haze * 0.4)) : null;
    const items = [];
    for (let k = 0; k < row.n; k++) {
      const x = rng.range(-W * 0.02, W * 1.02);
      items.push({ x, y: rowTop(x, row.shift) + rng.range(-H * 0.004, H * 0.008), h: H * rng.range(row.hMin, row.hMax) });
    }
    items.sort((p, q) => p.y - q.y);
    for (const t of items) drawSpruce(buf, W, H, t.x, t.y, t.h, t.h * rng.range(0.2, 0.28), col, rng, snowCol);
  }
  // Grands épicéas au premier plan, sur les bords : ils encadrent le ciel.
  const snowNear = snow > 0 ? scale3(mix3(skyMean, [0.05, 0.06, 0.09], 0.5), 1.1 + moonAmt) : null;
  for (let k = 0; k < 6; k++) {
    const x = rng.chance(0.5) ? rng.range(-W * 0.02, W * 0.16) : rng.range(W * 0.84, W * 1.02);
    const h = H * rng.range(0.2, 0.36);
    drawSpruce(buf, W, H, x, H * rng.range(0.96, 1.02), h, h * rng.range(0.2, 0.26), dark, rng, snowNear);
  }
  return H * 0.95;
}

/**
 * Premier plan éclairé par le ciel : sur une vraie pose longue, le sol
 * proche n'est jamais un aplat noir. Il reçoit la lumière du ciel (et de la
 * Lune), montre sa matière en perspective (herbe et roche, ou sable ridé
 * par le vent), porte des rochers dont le sommet accroche la lumière, et
 * des brins d'herbe se découpent tout au bord de l'image.
 * La crête reste en silhouette : l'éclairage monte progressivement.
 */
function drawForeground(buf, W, H, scene, topAt, material) {
  const o = scene.options.landscape;
  const light = o.foreground;
  if (!(light > 0)) return;
  const noise = createNoise2D(hash32(`${scene.seed}:sol-a`));
  const noise2 = createNoise2D(hash32(`${scene.seed}:sol-b`));
  const rng = makeRng(hash32(`${scene.seed}:sol-c`));
  const tops = new Float32Array(W);
  let minTop = H;
  for (let x = 0; x < W; x++) {
    tops[x] = Math.max(0, Math.min(H - 1, topAt(x)));
    if (tops[x] < minTop) minTop = tops[x];
  }
  // Lumière reçue : moyenne du ciel visible au-dessus du relief, plus la Lune.
  const sky = sampleSkyBand(buf, W, H, minTop - H * 0.02, H * 0.35);
  const skyMean = [0, 0, 0];
  for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) skyMean[c] += sky[x * 3 + c] / W;
  const moon = scene.moon;
  const moonAmt = moon ? (0.2 + 0.8 * moon.illumination) : 0;
  const moonCol = moon ? moon.color : [0, 0, 0];
  const gl = [0, 1, 2].map((c) => (skyMean[c] * 2.6 + moonCol[c] * 0.05 * moonAmt) * light);

  const sand = material === 'sable';
  const grassAlb = [0.3, 0.34, 0.26];
  const rockAlb = [0.46, 0.46, 0.48];
  const sandAlb = hexToLinear('#b8916c').map((v) => v * 0.85);

  for (let x = 0; x < W; x++) {
    const ty = tops[x];
    const span = Math.max(1, H - ty);
    for (let y = Math.max(0, Math.floor(ty)); y < H; y++) {
      const t0 = (y - ty) / span;
      const a = noiseSmooth(0, 0.08, t0);
      if (a <= 0) continue;
      // Profondeur calculée sur la ligne de l’image, pas relative à la crête :
      // sinon la texture épouse le relief en bandes, comme des courbes de niveau.
      const td = (y - minTop) / Math.max(1, H - minTop);
      const zw = 1 / (td * 0.92 + 0.08);
      const xw = (x / W - 0.5) * zw;
      // Niveau de détail : au loin la texture devient plus fine qu’un pixel et
      // se replie en bandes ; on la fond progressivement dans sa moyenne.
      const lod = 1 / (1 + Math.pow(zw / 3.5, 2));
      let alb;
      let shade;
      if (sand) {
        // Rides de vent : crêtes serrées, un versant éclairé, l'autre à l'ombre.
        // Rides qui ondulent, se divisent et changent d’orientation.
        const warp = fbm(noise, xw * 0.5, zw * 0.2, 3);
        const bend = fbm(noise2, xw * 1.3 + 2, zw * 0.5, 2);
        const ripple = Math.sin(zw * 38 + xw * (5 + 9 * bend) + warp * 14)
          * (0.55 + 0.45 * noiseSmooth(-0.3, 0.3, fbm(noise, xw * 2.2 + 9, zw * 0.8, 2)));
        const lit = 0.45 + (noiseSmooth(-0.2, 0.9, ripple) - 0.45) * lod;
        const swell = fbm(noise2, xw * 0.35 + 7, zw * 0.12, 3) * (0.3 + 0.7 * lod);
        alb = sandAlb;
        shade = (0.72 + 0.32 * lit * (0.4 + 0.6 * t0) + 0.4 * swell) * (0.7 + 0.45 * t0);
      } else {
        const patch = fbm(noise, xw * 1.5, zw * 0.5, 4) * (0.35 + 0.65 * lod);
        const rockMask = noiseSmooth(0.1, 0.32, fbm(noise2, xw * 0.75 + 3, zw * 0.28, 3)) * (0.3 + 0.7 * lod);
        const grain = noise2(xw * 16 + 1.7, zw * 5.5) * lod;
        alb = mix3(grassAlb, rockAlb, rockMask);
        shade = (0.7 + 0.6 * (patch + 0.5)) * (0.85 + 0.2 * grain) * (0.65 + 0.5 * t0);
      }
      const i = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = gl[c] * alb[c] * shade;
        buf[i + c] = buf[i + c] * (1 - a) + v * a;
      }
    }
  }

  if (!sand) {
    // Rochers : plus gros et plus nombreux près de nous.
    const rocks = [];
    const count = 16 + Math.floor(rng.range(0, 12));
    for (let k = 0; k < count; k++) {
      const t = Math.pow(rng.next(), 0.55);
      const x = rng.range(-0.02, 1.02) * W;
      const ty = tops[Math.max(0, Math.min(W - 1, Math.round(x)))];
      if (t < 0.12) continue;
      rocks.push({ x, y: ty + t * (H - ty), r: H * (0.004 + 0.075 * t * t) * rng.range(0.6, 1.3), k });
    }
    rocks.sort((p, q) => p.y - q.y);
    for (const rk of rocks) {
      const pts = [];
      const cap = [];
      const N = 16;
      for (let j = 0; j < N; j++) {
        const ang = (j / N) * Math.PI * 2;
        const rad = rk.r * (1 + 0.22 * noise(Math.cos(ang) * 1.3 + rk.k * 3.1, Math.sin(ang) * 1.3));
        const px = rk.x + Math.cos(ang) * rad * 1.25;
        let py = rk.y + Math.sin(ang) * rad * 0.7;
        py = Math.min(py, rk.y + rk.r * 0.18);
        pts.push([px, py]);
        if (Math.sin(ang) < 0.05) cap.push([rk.x + Math.cos(ang) * rad * 1.1, rk.y + Math.sin(ang) * rad * 0.62 - rk.r * 0.05]);
      }
      // Ombre de contact, corps à l'ombre, puis sommet éclairé par le ciel.
      fillPolygon(buf, W, H, pts.map(([px, py]) => [px + rk.r * 0.15, py + rk.r * 0.12]), [0, 0, 0], 0.45);
      fillPolygon(buf, W, H, pts, scale3(mix3(gl, [0, 0, 0], 0), 0.12), 1);
      // Modelé : couches de plus en plus petites et claires vers le haut, comme
      // une pierre arrondie éclairée par le ciel au-dessus d’elle.
      if (cap.length > 2) {
        for (let layer = 0; layer < 4; layer++) {
          const f = 1 - layer * 0.2;
          const lift = layer * rk.r * 0.08;
          const poly = cap.map(([px, py]) => [rk.x + (px - rk.x) * f, rk.y - lift + (py - rk.y) * f]);
          fillPolygon(buf, W, H, poly, scale3(gl, rockAlb[1] * (0.45 + layer * 0.35)), 0.85);
        }
      }
    }
    // Brins d'herbe en silhouette au bord de l'image, pointes à peine éclairées.
    const blades = Math.round(W / 2.2);
    const dark = scale3(gl, 0.05);
    const tip = scale3(gl, 0.35);
    for (let k = 0; k < blades; k++) {
      const x = rng.range(-0.01, 1.01) * W;
      const by = H * rng.range(0.955, 1.01);
      const h = H * rng.range(0.012, 0.055) * (0.6 + 0.4 * (noise(x / W * 9, 4.4) + 0.5));
      const lean = rng.range(-0.45, 0.45) * h;
      const mx = x + lean * 0.35;
      const my = by - h * 0.55;
      const w0 = Math.max(0.7, H * 0.0016);
      strokeSegment(buf, W, H, x, by, mx, my, w0, dark, 1);
      strokeSegment(buf, W, H, mx, my, x + lean, by - h, w0 * 0.7, tip, 0.8);
    }
  }
}

function drawMist(buf, W, H, scene, horizonY, strength) {
  if (strength <= 0) return;
  const n = createNoise2D(hash32(`${scene.seed}:mist`));
  const color = hexToLinear('#7a8aa8');
  const y0 = Math.max(0, Math.floor(horizonY - H * 0.05));
  const y1 = Math.min(H - 1, Math.ceil(horizonY + H * 0.05));
  for (let y = y0; y <= y1; y++) {
    const t = (y - horizonY) / (H * 0.06);
    const band = Math.exp(-t * t) * strength;
    for (let x = 0; x < W; x++) {
      const a = band * (0.25 + 0.75 * (fbm(n, (x / W) * 6, y * 0.02, 3) * 0.5 + 0.5));
      if (a < 0.002) continue;
      const i = (y * W + x) * 3;
      buf[i] += color[0] * a * 0.18;
      buf[i + 1] += color[1] * a * 0.18;
      buf[i + 2] += color[2] * a * 0.18;
    }
  }
}

/* --------------------------------- props --------------------------------- */

function drawProps(buf, W, H, scene, groundAt, waterY) {
  const { options } = scene;
  if (!options.props.length) return;
  const rng = makeRng(hash32(`${scene.seed}:props`));
  const dark = DARK;
  const warm = hexToLinear(WARM);
  const warmDeep = hexToLinear(WARM_DEEP);
  const cool = hexToLinear(COOL_LIGHT);

  for (const p of options.props) {
    const x = p.x * W;
    let y;
    if (p.y !== null && p.y !== undefined) y = p.y * H;
    else if (p.type === 'bateau') y = waterY + H * 0.1;
    else if (p.type === 'phare' && options.landscape.water) y = waterY + H * 0.015;
    else if (p.type === 'lucioles') y = H * 0.7;
    else y = groundAt(p.x);
    const u = (H / 900) * 52 * p.scale;

    switch (p.type) {
      case 'tente': {
        const w = u * 1.15;
        const h = u * 1.1;
        // Tente éclairée de l’intérieur : la toile diffuse une lumière chaude,
        // plus vive au centre, et l’ouverture laisse voir la lampe.
        fillPolygon(buf, W, H, [[x - w, y], [x, y - h], [x + w, y]], scale3(warmDeep, 0.1), 1);
        fillPolygon(buf, W, H, [[x - w * 0.62, y], [x, y - h * 0.82], [x + w * 0.62, y]], scale3(warm, 0.13), 1);
        fillPolygon(buf, W, H, [[x - w * 0.16, y], [x, y - h * 0.45], [x + w * 0.16, y]], scale3(warm, 0.55), 1);
        addGlow(buf, W, H, x, y - h * 0.25, u * 0.42, warm, 0.5);
        addGlow(buf, W, H, x, y - h * 0.22, u * 0.95, warmDeep, 0.1);
        addSegment(buf, W, H, x - w, y, x, y - h, Math.max(0.6, u * 0.02), [0.1, 0.11, 0.16], 0.8);
        addSegment(buf, W, H, x, y - h, x + w, y, Math.max(0.6, u * 0.02), [0.1, 0.11, 0.16], 0.6);
        addSegment(buf, W, H, x, y - h, x, y - h - u * 0.08, Math.max(0.5, u * 0.012), [0.09, 0.1, 0.14], 0.7);
        break;
      }
      case 'feu': {
        const s = u * 0.45;
        strokeSegment(buf, W, H, x - s * 0.7, y, x + s * 0.7, y - s * 0.15, Math.max(1, u * 0.04), dark, 1);
        strokeSegment(buf, W, H, x - s * 0.6, y - s * 0.12, x + s * 0.75, y, Math.max(1, u * 0.04), dark, 1);
        addGlow(buf, W, H, x, y - s * 0.25, s * 0.8, warmDeep, 0.55);
        addGlow(buf, W, H, x, y - s * 0.5, s * 0.32, warm, 0.8);
        addGlow(buf, W, H, x, y - s * 0.9, s * 0.18, [1.0, 0.8, 0.4], 0.6);
        for (let i = 0; i < 9; i++) {
          addGlow(buf, W, H, x + rng.range(-s, s) * 0.8, y - s * rng.range(0.7, 2.2), Math.max(0.6, u * 0.012), warm, rng.range(0.1, 0.4));
        }
        addGlow(buf, W, H, x, y, s * 2.2, warmDeep, 0.08);
        break;
      }
      case 'telescope': {
        const leg = u * 0.95;
        strokeSegment(buf, W, H, x, y - u * 0.55, x - u * 0.38, y, Math.max(1, u * 0.035), dark, 1);
        strokeSegment(buf, W, H, x, y - u * 0.55, x + u * 0.36, y, Math.max(1, u * 0.035), dark, 1);
        strokeSegment(buf, W, H, x, y - u * 0.55, x + u * 0.04, y - u * 0.1, Math.max(1, u * 0.03), dark, 1);
        strokeSegment(buf, W, H, x - u * 0.1, y - u * 0.62, x + u * 0.72, y - u * 1.15, Math.max(2, u * 0.09), dark, 1);
        addSegment(buf, W, H, x + u * 0.72, y - u * 1.15, x + u * 0.8, y - u * 1.21, Math.max(1, u * 0.05), [0.08, 0.09, 0.12], 1);
        // Astronome.
        fillCircle(buf, W, H, x - u * 0.62, y - u * 0.95, u * 0.11, dark, 1);
        fillPolygon(buf, W, H, [[x - u * 0.75, y], [x - u * 0.68, y - u * 0.85], [x - u * 0.52, y - u * 0.85], [x - u * 0.46, y]], dark, 1);
        addGlow(buf, W, H, x - u * 0.3, y - u * 0.8, u * 0.3, cool, 0.05);
        break;
      }
      case 'arbre': {
        drawDeadTree(buf, W, H, x, y, u, rng, dark);
        break;
      }
      case 'sapins': {
        const count = 5;
        for (let i = 0; i < count; i++) {
          const tx = x + (i - (count - 1) / 2) * u * 0.42 + rng.range(-u * 0.1, u * 0.1);
          const th = u * rng.range(1.3, 2.4);
          const ty = y + rng.range(-u * 0.05, u * 0.05);
          drawSpruce(buf, W, H, tx, ty, th, th * 0.24, dark, rng, null);
        }
        break;
      }
      case 'cabane': {
        const w = u * 0.9;
        const h = u * 0.75;
        fillRect(buf, W, H, x - w, y - h, x + w, y, dark, 1);
        fillPolygon(buf, W, H, [[x - w * 1.15, y - h], [x, y - h - u * 0.7], [x + w * 1.15, y - h]], dark, 1);
        fillRect(buf, W, H, x + w * 0.45, y - h - u * 0.5, x + w * 0.62, y - h - u * 0.05, dark, 1);
        if (options.landscape.snow > 0) {
          // Neige sur le toit : elle accroche la lumière du ciel.
          const snowRoof = scale3([0.07, 0.085, 0.12], 0.6 + 0.6 * options.landscape.snow);
          fillPolygon(buf, W, H, [
            [x - w * 1.2, y - h + u * 0.02], [x, y - h - u * 0.74], [x + w * 1.2, y - h + u * 0.02],
            [x + w * 1.05, y - h - u * 0.06], [x, y - h - u * 0.6], [x - w * 1.05, y - h - u * 0.06],
          ], snowRoof, 1);
        }
        // Planches éclairées par la fenêtre.
        addGlow(buf, W, H, x - w * 0.35, y - h * 0.5, u * 0.9, scale3(warmDeep, 0.5), 0.05);
        // Fenêtre et porte.
        const wx = x - w * 0.35;
        const wy = y - h * 0.62;
        fillRect(buf, W, H, wx - u * 0.14, wy, wx + u * 0.14, wy + u * 0.22, warm, 1);
        addGlow(buf, W, H, wx, wy + u * 0.11, u * 0.5, warm, 0.35);
        addGlow(buf, W, H, x, y - h * 0.4, u * 0.8, warmDeep, 0.06);
        fillRect(buf, W, H, x + w * 0.18, y - h * 0.52, x + w * 0.42, y, scale3(dark, 1.4), 1);
        break;
      }
      case 'phare': {
        // Socle rocheux.
        if (options.landscape.water) {
          fillPolygon(buf, W, H, [[x - u * 0.9, y], [x - u * 0.5, y - u * 0.18], [x + u * 0.35, y - u * 0.22], [x + u * 0.95, y]], dark, 1);
        }
        const h = u * 3.1;
        fillPolygon(buf, W, H, [
          [x - u * 0.3, y], [x - u * 0.16, y - h], [x + u * 0.16, y - h], [x + u * 0.3, y],
        ], dark, 1);
        fillRect(buf, W, H, x - u * 0.24, y - h - u * 0.1, x + u * 0.24, y - h, scale3(dark, 1.6), 1);
        fillRect(buf, W, H, x - u * 0.18, y - h - u * 0.34, x + u * 0.18, y - h - u * 0.1, dark, 1);
        fillRect(buf, W, H, x - u * 0.14, y - h - u * 0.3, x + u * 0.14, y - h - u * 0.14, warm, 1);
        addGlow(buf, W, H, x, y - h - u * 0.22, u * 0.55, warm, 0.9);
        addGlow(buf, W, H, x, y - h - u * 0.22, u * 2.2, warmDeep, 0.18);
        // Faisceau.
        for (let side = -1; side <= 1; side += 2) {
          for (let k = 0; k < 10; k++) {
            const t = k / 9;
            const bx = x + side * (u * 0.2 + t * W * 0.22);
            const by = y - h - u * 0.22 + t * H * 0.01;
            addGlow(buf, W, H, bx, by, u * (0.05 + t * 0.22), warm, 0.035 * (1 - t * 0.8));
          }
        }
        break;
      }
      case 'moulin': {
        const h = u * 2.4;
        strokeSegment(buf, W, H, x, y, x, y - h, Math.max(1.5, u * 0.07), dark, 1);
        fillRect(buf, W, H, x - u * 0.12, y - h - u * 0.12, x + u * 0.12, y - h + u * 0.05, dark, 1);
        const hubY = y - h;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + 0.4;
          strokeSegment(buf, W, H, x, hubY, x + Math.cos(a) * u * 1.25, hubY + Math.sin(a) * u * 1.25, Math.max(1, u * 0.045), dark, 1);
        }
        addGlow(buf, W, H, x, hubY, u * 0.08, [1.0, 0.15, 0.1], 0.8);
        break;
      }
      case 'eglise': {
        const w = u * 0.9;
        const h = u * 0.85;
        fillRect(buf, W, H, x - w, y - h, x + w, y, dark, 1);
        fillPolygon(buf, W, H, [[x - w * 1.1, y - h], [x, y - h - u * 0.5], [x + w * 1.1, y - h]], dark, 1);
        const tw = u * 0.32;
        fillRect(buf, W, H, x + w * 0.35, y - h - u * 1.5, x + w * 0.35 + tw, y - h * 0.6, dark, 1);
        fillPolygon(buf, W, H, [[x + w * 0.35 - u * 0.08, y - h - u * 1.5], [x + w * 0.35 + tw / 2, y - h - u * 2.2], [x + w * 0.35 + tw + u * 0.08, y - h - u * 1.5]], dark, 1);
        strokeSegment(buf, W, H, x + w * 0.35 + tw / 2, y - h - u * 2.2, x + w * 0.35 + tw / 2, y - h - u * 2.45, Math.max(0.8, u * 0.03), dark, 1);
        strokeSegment(buf, W, H, x + w * 0.35 + tw / 2 - u * 0.1, y - h - u * 2.33, x + w * 0.35 + tw / 2 + u * 0.1, y - h - u * 2.33, Math.max(0.8, u * 0.03), dark, 1);
        addGlow(buf, W, H, x, y - h * 0.4, u * 0.5, warm, 0.15);
        break;
      }
      case 'bateau': {
        const w = u * 0.9;
        fillPolygon(buf, W, H, [[x - w, y], [x - w * 0.55, y + u * 0.16], [x + w * 0.55, y + u * 0.16], [x + w, y]], dark, 1);
        strokeSegment(buf, W, H, x, y, x, y - u * 1.6, Math.max(1, u * 0.04), dark, 1);
        fillPolygon(buf, W, H, [[x + u * 0.03, y - u * 1.5], [x + u * 0.03, y - u * 0.25], [x + w * 0.65, y - u * 0.25]], scale3(dark, 1.6), 1);
        addGlow(buf, W, H, x, y - u * 0.3, u * 0.2, warm, 0.5);
        addGlow(buf, W, H, x, y + u * 0.05, u * 0.6, warmDeep, 0.08);
        break;
      }
      case 'cactus': {
        const h = u * 1.7;
        const tw = u * 0.18;
        fillRect(buf, W, H, x - tw / 2, y - h, x + tw / 2, y, dark, 1);
        fillCircle(buf, W, H, x, y - h, tw / 2, dark, 1);
        const arm = (side, ay, len, up) => {
          const ax = x + side * tw * 0.5;
          strokeSegment(buf, W, H, ax, y - ay, x + side * tw * 1.9, y - ay, tw * 0.8, dark, 1);
          strokeSegment(buf, W, H, x + side * tw * 1.9, y - ay, x + side * tw * 1.9, y - ay - up, tw * 0.8, dark, 1);
          fillCircle(buf, W, H, x + side * tw * 1.9, y - ay - up, tw * 0.4, dark, 1);
        };
        arm(-1, h * 0.45, tw * 0.9, h * 0.28);
        arm(1, h * 0.62, tw * 0.8, h * 0.2);
        break;
      }
      case 'menhirs': {
        const count = 4;
        for (let i = 0; i < count; i++) {
          const mx = x + (i - (count - 1) / 2) * u * 0.65;
          const h = u * rng.range(1.1, 2.2);
          const w = u * rng.range(0.16, 0.28);
          const lean = rng.range(-0.12, 0.12) * u;
          fillPolygon(buf, W, H, [[mx - w, y], [mx - w * 0.75 + lean, y - h], [mx + w * 0.8 + lean, y - h], [mx + w, y]], dark, 1);
          addSegment(buf, W, H, mx - w * 0.75 + lean, y - h, mx + w * 0.8 + lean, y - h, Math.max(0.7, u * 0.02), [0.09, 0.09, 0.12], 0.6);
        }
        break;
      }
      case 'personnage': {
        const h = u * 0.95;
        fillCircle(buf, W, H, x, y - h, u * 0.1, dark, 1);
        fillPolygon(buf, W, H, [[x - u * 0.13, y], [x - u * 0.11, y - h * 0.9], [x + u * 0.11, y - h * 0.9], [x + u * 0.13, y]], dark, 1);
        strokeSegment(buf, W, H, x - u * 0.03, y, x - u * 0.08, y - h * 0.25, Math.max(1, u * 0.03), dark, 1);
        strokeSegment(buf, W, H, x + u * 0.03, y, x + u * 0.1, y - h * 0.25, Math.max(1, u * 0.03), dark, 1);
        break;
      }
      case 'observatoire': {
        const w = u * 0.75;
        const h = u * 0.6;
        fillRect(buf, W, H, x - w, y - h, x + w, y, dark, 1);
        const r = w * 1.05;
        const pts = [];
        for (let i = 0; i <= 20; i++) {
          const a = Math.PI + (i / 20) * Math.PI;
          pts.push([x + Math.cos(a) * r, y - h + Math.sin(a) * r]);
        }
        fillPolygon(buf, W, H, pts, dark, 1);
        addSegment(buf, W, H, x, y - h - r, x, y - h - r * 0.3, Math.max(1.2, u * 0.04), [0.02, 0.025, 0.04], 1);
        fillRect(buf, W, H, x - u * 0.1, y - h * 0.55, x + u * 0.1, y, warm, 1);
        addGlow(buf, W, H, x, y - h * 0.3, u * 0.45, warm, 0.3);
        break;
      }
      case 'lucioles': {
        const count = 46;
        for (let i = 0; i < count; i++) {
          const lx = x + rng.range(-W * 0.22, W * 0.22);
          const ly = y + rng.range(-H * 0.18, H * 0.18);
          const pulse = 0.4 + 0.6 * Math.abs(Math.sin(rng.range(0, 6.28)));
          const col = rng.chance(0.7) ? [0.75, 1.0, 0.35] : [1.0, 0.95, 0.4];
          addGlow(buf, W, H, lx, ly, Math.max(0.7, u * 0.014), col, 0.5 * pulse);
          addGlow(buf, W, H, lx, ly, Math.max(1.5, u * 0.05), col, 0.08 * pulse);
        }
        break;
      }
      default:
        break;
    }
  }
}

/* ------------------------------- rendu global ----------------------------- */

function renderLandscape(buf, W, H, scene) {
  const o = scene.options.landscape;
  const type = o.type;
  if (type === 'none') {
    drawProps(buf, W, H, scene, () => H * 0.94, H * 0.7);
    return { horizonY: H * 0.78, waterY: null, groundAt: () => H * 0.94 };
  }

  const horizonY = Math.round(o.horizon * H);
  const water = Boolean(o.water);
  const waterY = water ? horizonY : null;
  const noise = createNoise2D(hash32(`${scene.seed}:shoreline`));
  const shoreBase = H * (0.91 + 0.008 * Math.sin(hash32(`${scene.seed}:shore`) % 7));
  const shoreAt = (x) => shoreBase + (fbm(noise, (x / W) * 4.2, 2.3, 3) * 0.5 + 0.5) * H * 0.016;

  let groundAt = () => H * 0.95;

  if (type === 'ville') {
    const base = drawCity(buf, W, H, scene, horizonY);
    groundAt = () => base;
    if (water) {
      // Quai : la ville se reflète dans l’eau, en traînées verticales.
      drawWater(buf, W, H, scene, base, null);
      groundAt = () => base + H * 0.1;
    }
  } else if (type === 'ruines') {
    const base = drawRuins(buf, W, H, scene, horizonY);
    groundAt = () => base;
  } else if (type === 'canyon') {
    const base = drawCanyon(buf, W, H, scene, horizonY);
    groundAt = () => base;
  } else if (type === 'volcan') {
    const base = drawVolcano(buf, W, H, scene, horizonY);
    groundAt = () => base;
  } else if (type === 'arctique') {
    const iceY = drawArctic(buf, W, H, scene, horizonY);
    groundAt = () => iceY + H * 0.04;
  } else if (type === 'savane') {
    const base = drawSavane(buf, W, H, scene, horizonY);
    groundAt = () => base;
  } else if (type === 'desert') {
    const base = drawDesert(buf, W, H, scene, horizonY);
    groundAt = () => base;
  } else if (type === 'foret') {
    const base = drawForest(buf, W, H, scene, horizonY);
    groundAt = () => base;
  } else {
    // Types à base de crêtes : montagnes, alpes, collines, dunes, lac, océan.
    const kind = type === 'lac' ? 'montagnes'
      : type === 'ocean' ? 'collines'
        : type;
    const ridgeBottom = water ? waterY : H - 1;
    const ridgeGround = drawRidgeLayers(buf, W, H, scene, kind, horizonY, ridgeBottom);
    if (water) {
      drawWater(buf, W, H, scene, waterY, type === 'lac' ? shoreAt : null);
      if (type === 'lac') {
        drawShore(buf, W, H, scene, shoreAt, DARK);
        drawForeground(buf, W, H, scene, shoreAt, 'herbe');
        groundAt = (nx) => shoreAt(nx * W);
      } else {
        groundAt = () => waterY + H * 0.16;
      }
    } else {
      groundAt = () => H * 0.95;
    }
    // Un peu de brume au pied des reliefs.
    drawMist(buf, W, H, scene, horizonY, type === 'lac' || type === 'foret' ? o.haze * 0.5 : o.haze * 0.2);
    if (type === 'ocean') {
      // Écume et houle au premier plan.
      const rng = makeRng(hash32(`${scene.seed}:waves`));
      for (let i = 0; i < 120; i++) {
        const x = rng.range(0, W);
        const y = rng.range(waterY + H * 0.04, H * 0.99);
        addGlow(buf, W, H, x, y, Math.max(0.8, H * 0.002), [0.05, 0.065, 0.09], rng.range(0.1, 0.45));
      }
    }
    if (type !== 'lac' && type !== 'ocean') {
      groundAt = ridgeGround;
      drawForeground(buf, W, H, scene, ridgeGround, kind === 'dunes' ? 'sable' : 'herbe');
    }
  }

  drawProps(buf, W, H, scene, groundAt, waterY === null ? horizonY : waterY);
  return { horizonY, waterY, groundAt };
}

module.exports = {
  renderLandscape,
  drawSilhouette,
  drawWater,
  drawProps,
};
