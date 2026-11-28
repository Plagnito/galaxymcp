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
  addGlow, addSegment, fillPolygon, fillCircle, fillRect, mixPixel,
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
        const n1 = fbm(tex, x * 0.012 * texScale, y * 0.018 * texScale, 3);
        const n2 = tex(x * 0.08 * texScale, y * 0.11 * texScale);
        const facet = ridged(facetTex, x * 0.023 * texScale + 11, y * 0.031 * texScale, 4, 2.1, 0.55);
        // Stratification oblique et fissures : la roche n’est pas un bruit
        // isotrope, elle se casse en bancs et en plans inclinés.
        const strata = Math.sin(y * 0.055 * texScale + n1 * 5.5 + x * 0.0015);
        const fissure = Math.pow(clamp01((facet - 0.56) * 1.8), 2);
        const shade = (1 + (n1 * 0.55 + n2 * 0.25) * texture * (0.55 + 0.45 * (1 - d)))
          * (1 + (facet - 0.52) * texture * 0.7 * (1 - d * 0.55))
          * (1 - fissure * striation * texture * 0.42)
          * (0.94 + 0.06 * strata)
          * (0.88 + 0.24 * lit * (1 - d * 0.5));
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
    const color = mix3(land, hazeCol, haze * (0.7 + 0.3 * moonAmt));
    drawSilhouette(buf, W, H, profile, color, {
      rim: (l === total - 1 ? 0.5 : 0.2) * (0.55 + 0.45 * exposure),
      rimColor: scale3(rimColor, 0.6 + 0.4 * moonAmt),
      snow: kind === 'alpes' && l < total - 1 ? Math.max(2, H * 0.012) : 0,
      snowColor: scale3([0.12, 0.14, 0.19], 0.35 + 0.65 * moonAmt),
      snowLine: horizonY - H * 0.08,
      bottom: Math.min(H - 1, bottom),
      shadeDepth: 0.28,
      texture: kind === 'dunes' ? 0.18 : 0.45,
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
      // Crête éclairée par la Lune.
      for (let x = 0; x < W; x += 2) {
        const ty = profile(x);
        addGlow(buf, W, H, x, ty, Math.max(1, H * 0.0025), [0.09, 0.075, 0.055], 0.5);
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
      const spread = 1.2 + (y - waterY) * 0.045;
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
    addSegment(buf, W, H, x, y, x + lean, y - h, Math.max(0.7, H * 0.0018), DARK, 0.9);
    addSegment(buf, W, H, x, y, x + lean * 0.4 - h * 0.35, y - h * 0.75, Math.max(0.6, H * 0.0014), DARK, 0.7);
    addSegment(buf, W, H, x, y, x + lean * 0.4 + h * 0.3, y - h * 0.65, Math.max(0.6, H * 0.0014), DARK, 0.7);
  }
}

/* ------------------------------- éléments -------------------------------- */

function drawCity(buf, W, H, scene, horizonY) {
  const rng = makeRng(hash32(`${scene.seed}:city`));
  const land = hexToLinear(scene.options.landscape.color);
  const base = horizonY + H * 0.03;
  const silhouette = mix3(land, [0.012, 0.014, 0.022], 0.6);
  fillRect(buf, W, H, 0, base, W, H, silhouette, 1);
  const warm = hexToLinear('#ffc070');
  const cool = hexToLinear('#9ab8ff');

  let x = -W * 0.02;
  while (x < W * 1.02) {
    const w = rng.range(W * 0.018, W * 0.055);
    const h = rng.range(H * 0.025, H * 0.17) * (rng.chance(0.12) ? 1.6 : 1);
    const top = base - h;
    fillRect(buf, W, H, x, top, x + w, base, silhouette, 1);
    // Toit / antenne.
    if (rng.chance(0.3)) {
      addSegment(buf, W, H, x + w * 0.5, top, x + w * 0.5, top - H * rng.range(0.01, 0.035), Math.max(0.6, W / 1800), silhouette, 1);
    }
    // Fenêtres allumées.
    const cols = Math.max(2, Math.floor(w / (W * 0.008)));
    const rows = Math.max(2, Math.floor(h / (H * 0.014)));
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        if (!rng.chance(0.18)) continue;
        const wx = x + ((cx + 0.5) / cols) * w;
        const wy = top + ((cy + 0.5) / rows) * h;
        const col = rng.chance(0.75) ? warm : cool;
        addGlow(buf, W, H, wx, wy, Math.max(0.7, H * 0.0018), col, rng.range(0.35, 1.1));
      }
    }
    x += w + rng.range(W * 0.002, W * 0.012);
  }
  // Halo chaud au-dessus des toits.
  for (let i = 0; i < 7; i++) {
    addGlow(buf, W, H, rng.range(0, W), base - H * 0.02, W * 0.08, warm, 0.02);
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

function drawCanyon(buf, W, H, scene, horizonY) {
  const noise = createNoise2D(hash32(`${scene.seed}:canyon`));
  const land = hexToLinear(scene.options.landscape.color);
  const rock = mix3(land, [0.05, 0.025, 0.018], 0.7);
  const base = H * 0.97;
  fillRect(buf, W, H, 0, base - H * 0.04, W, H, mix3(land, DARK, 0.5), 1);

  const wall = (side) => {
    const points = [];
    const edge = side === 'left' ? 0 : W;
    const span = W * 0.34;
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const x = side === 'left' ? t * span : W - t * span;
      const n = fbm(noise, t * 3.2 + (side === 'left' ? 0 : 5.7), 2.3, 4) * 0.5 + 0.5;
      const step = Math.floor(n * 6) / 6;
      const y = horizonY - H * (0.02 + step * 0.3);
      points.push([x, y]);
    }
    points.push([edge, base]);
    points.push([edge, horizonY + H * 0.2]);
    fillPolygon(buf, W, H, points, rock, 1);
    // Liseré de crête.
    for (let i = 1; i < 40; i++) {
      const [x, y] = points[i];
      addSegment(buf, W, H, points[i - 1][0], points[i - 1][1], x, y, Math.max(1, W / 1400), [0.08, 0.055, 0.045], 0.7);
    }
  };
  wall('left');
  wall('right');

  // Éboulis et strates au sol.
  const rng = makeRng(hash32(`${scene.seed}:canyon-rocks`));
  for (let i = 0; i < 40; i++) {
    const x = rng.range(0, W);
    const y = base - rng.range(0, H * 0.05);
    addGlow(buf, W, H, x, y, rng.range(1, H * 0.012), [0.04, 0.025, 0.02], rng.range(0.1, 0.5));
  }
  return base;
}

function drawVolcano(buf, W, H, scene, horizonY) {
  const rng = makeRng(hash32(`${scene.seed}:volcano`));
  const land = hexToLinear(scene.options.landscape.color);
  const rock = mix3(land, [0.03, 0.02, 0.018], 0.6);
  const base = H * 0.96;
  fillRect(buf, W, H, 0, base - H * 0.02, W, H, mix3(land, DARK, 0.5), 1);

  const cx = W * 0.62;
  const peakY = horizonY - H * 0.2;
  const half = W * 0.24;
  const points = [];
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = cx - half + t * half * 2;
    const edge = Math.abs(t - 0.5) * 2;
    const n = fbm(createNoise2D(hash32(`${scene.seed}:volcano-edge`)), t * 4.2, 1.2, 3) * 0.5 + 0.5;
    const y = peakY + Math.pow(edge, 0.85) * (base - peakY) - (1 - edge) * H * 0.015 + n * H * 0.008;
    points.push([x, y]);
  }
  points.push([cx + half, base]);
  points.push([cx - half, base]);
  fillPolygon(buf, W, H, points, rock, 1);

  // Cratère.
  const craterY = peakY + H * 0.012;
  addGlow(buf, W, H, cx, craterY, W * 0.06, hexToLinear(WARM_DEEP), 0.45);
  addGlow(buf, W, H, cx, craterY, W * 0.13, hexToLinear('#ff4a20'), 0.16);
  addGlow(buf, W, H, cx, craterY - H * 0.02, W * 0.16, [0.25, 0.08, 0.03], 0.08);

  // Coulées de lave.
  for (let i = 0; i < 3; i++) {
    let x = cx + rng.range(-W * 0.03, W * 0.03);
    let y = craterY;
    const drift = rng.range(-1, 1);
    for (let k = 0; k < 16; k++) {
      const t = k / 15;
      const nx = x + drift * W * 0.012 + rng.range(-W * 0.004, W * 0.004);
      const ny = y + H * 0.012;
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

function drawArctic(buf, W, H, scene, horizonY) {
  const noise = createNoise2D(hash32(`${scene.seed}:arctic`));
  const rng = makeRng(hash32(`${scene.seed}:icebergs`));
  const land = hexToLinear(scene.options.landscape.color);
  const iceY = horizonY + H * 0.02;
  const ice = mix3(land, [0.06, 0.09, 0.13], 0.5);
  fillRect(buf, W, H, 0, iceY, W, H, ice, 1);

  const moonAmt = scene.moon ? 0.3 + 0.7 * scene.moon.illumination : 0.2;
  for (let i = 0; i < 7; i++) {
    const x = rng.range(W * 0.05, W * 0.95);
    const w = rng.range(W * 0.03, W * 0.12);
    const h = rng.range(H * 0.03, H * 0.12);
    const pts = [
      [x - w, iceY + H * 0.005],
      [x - w * 0.45, iceY - h * 0.7],
      [x - w * 0.1, iceY - h],
      [x + w * 0.35, iceY - h * 0.55],
      [x + w, iceY + H * 0.005],
    ];
    fillPolygon(buf, W, H, pts, mix3(ice, [0.02, 0.03, 0.05], 0.4), 1);
    // Face éclairée.
    const lit = [
      [x - w * 0.1, iceY - h],
      [x + w * 0.35, iceY - h * 0.55],
      [x + w * 0.15, iceY - h * 0.15],
      [x - w * 0.02, iceY - h * 0.3],
    ];
    fillPolygon(buf, W, H, lit, scale3([0.1, 0.13, 0.18], 0.3 + 0.7 * moonAmt), 0.55);
    addGlow(buf, W, H, x, iceY - h * 0.8, w * 0.2, [0.12, 0.16, 0.22], 0.05 * moonAmt);
  }
  // Fissures dans la banquise.
  for (let i = 0; i < 14; i++) {
    const x = rng.range(0, W);
    const y = rng.range(iceY + H * 0.01, H * 0.98);
    addSegment(buf, W, H, x, y, x + rng.range(-W * 0.08, W * 0.08), y + rng.range(-H * 0.004, H * 0.004), Math.max(0.5, W / 2600), [0.015, 0.02, 0.03], 0.5);
  }
  return iceY;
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
  const drawAcacia = (x, baseY, s) => {
    const u = H * 0.05 * s;
    addSegment(buf, W, H, x, baseY, x + u * 0.05, baseY - u * 1.15, Math.max(1, u * 0.1), DARK, 1);
    addSegment(buf, W, H, x + u * 0.03, baseY - u * 0.75, x - u * 0.32, baseY - u * 0.95, Math.max(0.7, u * 0.06), DARK, 1);
    addSegment(buf, W, H, x + u * 0.04, baseY - u * 0.9, x + u * 0.38, baseY - u * 1.05, Math.max(0.7, u * 0.06), DARK, 1);
    fillCircle(buf, W, H, x + u * 0.04, baseY - u * 1.18, u * 0.42, DARK, 1);
    fillCircle(buf, W, H, x - u * 0.3, baseY - u * 1.0, u * 0.28, DARK, 1);
    fillCircle(buf, W, H, x + u * 0.4, baseY - u * 1.06, u * 0.3, DARK, 1);
  };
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

function drawForest(buf, W, H, scene, horizonY) {
  const noise = createNoise2D(hash32(`${scene.seed}:forest`));
  const rng = makeRng(hash32(`${scene.seed}:trees`));
  const land = hexToLinear(scene.options.landscape.color);
  const groundY = horizonY + H * 0.03;
  const baseTop = (x) => groundY + (fbm(noise, (x / W) * 2.6, 1.7, 3) * 0.5 + 0.5) * H * 0.018;
  fillRect(buf, W, H, 0, groundY, W, H, mix3(land, DARK, 0.5), 1);
  const tree = (x, baseY, h, spread) => {
    const layers = 3;
    for (let l = 0; l < layers; l++) {
      const t = l / layers;
      const w = spread * (1 - t * 0.55);
      const yy = baseY - h * t;
      fillPolygon(buf, W, H, [
        [x - w, yy],
        [x, yy - h * 0.55],
        [x + w, yy],
      ], DARK, 1);
    }
  };
  for (let i = 0; i < 160; i++) {
    const x = rng.range(-W * 0.02, W * 1.02);
    const baseY = baseTop(x) + rng.range(-H * 0.006, H * 0.02);
    const h = rng.range(H * 0.015, H * 0.055) * (0.7 + 0.6 * rng.next());
    tree(x, baseY, h, h * 0.34);
  }
  // Grands sapins au premier plan.
  for (let i = 0; i < 6; i++) {
    const x = rng.chance(0.5) ? rng.range(0, W * 0.18) : rng.range(W * 0.82, W);
    tree(x, H * rng.range(0.94, 1.0), H * rng.range(0.16, 0.3), H * 0.05);
  }
  return H * 0.95;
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
        fillPolygon(buf, W, H, [[x - w, y], [x, y - h], [x + w, y]], dark, 1);
        fillPolygon(buf, W, H, [[x - w, y], [x - w * 0.55, y], [x, y - h * 0.78]], scale3(dark, 1.8), 1);
        addGlow(buf, W, H, x, y - h * 0.25, u * 0.42, warm, 0.5);
        addGlow(buf, W, H, x, y - h * 0.22, u * 0.95, warmDeep, 0.1);
        addSegment(buf, W, H, x - w, y, x, y - h, Math.max(0.6, u * 0.02), [0.1, 0.11, 0.16], 0.8);
        addSegment(buf, W, H, x, y - h, x + w, y, Math.max(0.6, u * 0.02), [0.1, 0.11, 0.16], 0.6);
        addSegment(buf, W, H, x, y - h, x, y - h - u * 0.08, Math.max(0.5, u * 0.012), [0.09, 0.1, 0.14], 0.7);
        break;
      }
      case 'feu': {
        const s = u * 0.45;
        addSegment(buf, W, H, x - s * 0.7, y, x + s * 0.7, y - s * 0.15, Math.max(1, u * 0.04), dark, 1);
        addSegment(buf, W, H, x - s * 0.6, y - s * 0.12, x + s * 0.75, y, Math.max(1, u * 0.04), dark, 1);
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
        addSegment(buf, W, H, x, y - u * 0.55, x - u * 0.38, y, Math.max(1, u * 0.035), dark, 1);
        addSegment(buf, W, H, x, y - u * 0.55, x + u * 0.36, y, Math.max(1, u * 0.035), dark, 1);
        addSegment(buf, W, H, x, y - u * 0.55, x + u * 0.04, y - u * 0.1, Math.max(1, u * 0.03), dark, 1);
        addSegment(buf, W, H, x - u * 0.1, y - u * 0.62, x + u * 0.72, y - u * 1.15, Math.max(2, u * 0.09), dark, 1);
        addSegment(buf, W, H, x + u * 0.72, y - u * 1.15, x + u * 0.8, y - u * 1.21, Math.max(1, u * 0.05), [0.08, 0.09, 0.12], 1);
        // Astronome.
        fillCircle(buf, W, H, x - u * 0.62, y - u * 0.95, u * 0.11, dark, 1);
        fillPolygon(buf, W, H, [[x - u * 0.75, y], [x - u * 0.68, y - u * 0.85], [x - u * 0.52, y - u * 0.85], [x - u * 0.46, y]], dark, 1);
        addGlow(buf, W, H, x - u * 0.3, y - u * 0.8, u * 0.3, cool, 0.05);
        break;
      }
      case 'arbre': {
        const h = u * 2.2;
        addSegment(buf, W, H, x, y, x, y - h * 0.55, Math.max(1.5, u * 0.09), dark, 1);
        addSegment(buf, W, H, x, y - h * 0.4, x - u * 0.45, y - h * 0.68, Math.max(1, u * 0.05), dark, 1);
        addSegment(buf, W, H, x, y - h * 0.48, x + u * 0.42, y - h * 0.72, Math.max(1, u * 0.05), dark, 1);
        addSegment(buf, W, H, x, y - h * 0.62, x - u * 0.28, y - h * 0.88, Math.max(0.8, u * 0.04), dark, 1);
        addSegment(buf, W, H, x, y - h * 0.68, x + u * 0.3, y - h * 0.95, Math.max(0.8, u * 0.04), dark, 1);
        const blobs = [[0, -0.9, 0.5], [-0.4, -0.75, 0.32], [0.42, -0.8, 0.34], [-0.2, -1.02, 0.28], [0.22, -1.05, 0.26]];
        for (const [bx, by, br] of blobs) fillCircle(buf, W, H, x + bx * u, y + by * h, br * u, dark, 1);
        break;
      }
      case 'sapins': {
        const count = 5;
        for (let i = 0; i < count; i++) {
          const tx = x + (i - (count - 1) / 2) * u * 0.42 + rng.range(-u * 0.1, u * 0.1);
          const th = u * rng.range(1.3, 2.4);
          const ty = y + rng.range(-u * 0.05, u * 0.05);
          for (let l = 0; l < 3; l++) {
            const t = l / 3;
            const w = u * 0.34 * (1 - t * 0.55);
            fillPolygon(buf, W, H, [[tx - w, ty - th * t], [tx, ty - th * (t + 0.45)], [tx + w, ty - th * t]], dark, 1);
          }
          addSegment(buf, W, H, tx, ty, tx, ty - th * 0.2, Math.max(1, u * 0.05), dark, 1);
        }
        break;
      }
      case 'cabane': {
        const w = u * 0.9;
        const h = u * 0.75;
        fillRect(buf, W, H, x - w, y - h, x + w, y, dark, 1);
        fillPolygon(buf, W, H, [[x - w * 1.15, y - h], [x, y - h - u * 0.7], [x + w * 1.15, y - h]], dark, 1);
        fillRect(buf, W, H, x + w * 0.45, y - h - u * 0.5, x + w * 0.62, y - h - u * 0.05, dark, 1);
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
        addSegment(buf, W, H, x, y, x, y - h, Math.max(1.5, u * 0.07), dark, 1);
        fillRect(buf, W, H, x - u * 0.12, y - h - u * 0.12, x + u * 0.12, y - h + u * 0.05, dark, 1);
        const hubY = y - h;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + 0.4;
          addSegment(buf, W, H, x, hubY, x + Math.cos(a) * u * 1.25, hubY + Math.sin(a) * u * 1.25, Math.max(1, u * 0.045), dark, 1);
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
        addSegment(buf, W, H, x + w * 0.35 + tw / 2, y - h - u * 2.2, x + w * 0.35 + tw / 2, y - h - u * 2.45, Math.max(0.8, u * 0.03), dark, 1);
        addSegment(buf, W, H, x + w * 0.35 + tw / 2 - u * 0.1, y - h - u * 2.33, x + w * 0.35 + tw / 2 + u * 0.1, y - h - u * 2.33, Math.max(0.8, u * 0.03), dark, 1);
        addGlow(buf, W, H, x, y - h * 0.4, u * 0.5, warm, 0.15);
        break;
      }
      case 'bateau': {
        const w = u * 0.9;
        fillPolygon(buf, W, H, [[x - w, y], [x - w * 0.55, y + u * 0.16], [x + w * 0.55, y + u * 0.16], [x + w, y]], dark, 1);
        addSegment(buf, W, H, x, y, x, y - u * 1.6, Math.max(1, u * 0.04), dark, 1);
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
          addSegment(buf, W, H, ax, y - ay, x + side * tw * 1.9, y - ay, tw * 0.8, dark, 1);
          addSegment(buf, W, H, x + side * tw * 1.9, y - ay, x + side * tw * 1.9, y - ay - up, tw * 0.8, dark, 1);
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
        addSegment(buf, W, H, x - u * 0.03, y, x - u * 0.08, y - h * 0.25, Math.max(1, u * 0.03), dark, 1);
        addSegment(buf, W, H, x + u * 0.03, y, x + u * 0.1, y - h * 0.25, Math.max(1, u * 0.03), dark, 1);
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
