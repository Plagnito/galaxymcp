'use strict';

/**
 * Post-traitement : bloom, halation, aberration chromatique, netteté,
 * étalonnage, vignettage, grain, cadre et textes.
 *
 * Le pipeline travaille en lumière linéaire puis convertit en sRGB.
 */

const {
  boxBlur, sampleBilinear, addLayerUpsampled, clamp01,
} = require('./raster');
const { hexToLinear, lerp } = require('./color');
const { makeRng, hash32 } = require('./rng');
const { drawText, measureText } = require('./text');

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/* ------------------------------- bloom ----------------------------------- */

function brightPass(buf, W, H, threshold, factor) {
  const w = Math.max(8, Math.floor(W / factor));
  const h = Math.max(8, Math.floor(H / factor));
  const out = new Float32Array(w * h * 3);
  const stepX = W / w;
  const stepY = H / h;
  for (let y = 0; y < h; y++) {
    const sy = Math.min(H - 1, Math.floor((y + 0.5) * stepY));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(W - 1, Math.floor((x + 0.5) * stepX));
      const i = (sy * W + sx) * 3;
      const r = buf[i];
      const g = buf[i + 1];
      const b = buf[i + 2];
      const l = luma(r, g, b);
      const excess = l - threshold;
      if (excess <= 0) continue;
      const k = excess / Math.max(0.0001, l);
      const o = (y * w + x) * 3;
      out[o] = r * k;
      out[o + 1] = g * k;
      out[o + 2] = b * k;
    }
  }
  return { data: out, width: w, height: h };
}

function applyBloom(buf, W, H, post) {
  if (post.bloom <= 0) return;
  const factor = W * H > 3_000_000 ? 4 : 2;
  const pass = brightPass(buf, W, H, post.bloomThreshold, factor);
  const r1 = Math.max(1, Math.round(Math.min(pass.width, pass.height) * 0.012));
  const r2 = Math.max(2, Math.round(r1 * 3.2));
  let blurred = boxBlur(pass.data, pass.width, pass.height, r1);
  blurred = boxBlur(blurred, pass.width, pass.height, r2);
  addLayerUpsampled(buf, W, H, blurred, pass.width, pass.height, post.bloom * 0.55);
}

function applyHalation(buf, W, H, post) {
  if (post.halation <= 0) return;
  const factor = W * H > 3_000_000 ? 4 : 2;
  const pass = brightPass(buf, W, H, Math.max(0.25, post.bloomThreshold * 0.55), factor);
  // Teinte rouge-orangé propre à la halation argentique.
  for (let i = 0; i < pass.data.length; i += 3) {
    const l = luma(pass.data[i], pass.data[i + 1], pass.data[i + 2]);
    pass.data[i] = l * 1.0;
    pass.data[i + 1] = l * 0.34;
    pass.data[i + 2] = l * 0.16;
  }
  const r1 = Math.max(2, Math.round(Math.min(pass.width, pass.height) * 0.02));
  let blurred = boxBlur(pass.data, pass.width, pass.height, r1);
  blurred = boxBlur(blurred, pass.width, pass.height, r1 * 2);
  addLayerUpsampled(buf, W, H, blurred, pass.width, pass.height, post.halation * 0.4);
}

/* -------------------------- aberration chromatique ----------------------- */

function applyChromatic(buf, W, H, amount) {
  if (amount <= 0) return;
  const strength = amount * Math.min(W, H) * 0.004;
  const cx = W / 2;
  const cy = H / 2;
  const src = new Float32Array(buf);
  const maxR = Math.hypot(cx, cy) || 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - cx) / maxR;
      const dy = (y - cy) / maxR;
      const d = Math.hypot(dx, dy);
      if (d < 1e-6) continue;
      const off = strength * d * d;
      const r = sampleBilinear(src, W, H, x + dx * off, y + dy * off, 0);
      const b = sampleBilinear(src, W, H, x - dx * off, y - dy * off, 2);
      const i = (y * W + x) * 3;
      buf[i] = r;
      buf[i + 2] = b;
    }
  }
}

/* ------------------------------- netteté --------------------------------- */

function applySharpen(buf, W, H, amount) {
  if (amount <= 0) return;
  const radius = Math.max(1, Math.round(Math.min(W, H) / 900));
  const blurred = boxBlur(buf, W, H, radius);
  const k = amount * 0.9;
  for (let i = 0; i < buf.length; i++) {
    buf[i] += (buf[i] - blurred[i]) * k;
  }
}

/* ------------------------------- tonemap --------------------------------- */

function tonemapACES(x) {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return clamp01((x * (a * x + b)) / (x * (c * x + d) + e));
}

function tonemapFilmic(x) {
  // Courbe de Hable, normalisée.
  const hable = (v) => {
    const A = 0.15;
    const B = 0.50;
    const C = 0.10;
    const D = 0.20;
    const E = 0.02;
    const F = 0.30;
    return ((v * (A * v + C * B) + D * E) / (v * (A * v + B) + D * F)) - E / F;
  };
  const white = hable(11.2);
  return clamp01(hable(x * 2.0) / white);
}

function tonemapReinhard(x) {
  return clamp01(x / (1 + x));
}

function tonemapAuto(x) {
  // Reinhard étendu avec épaule douce.
  return clamp01(1 - Math.exp(-x * 1.15));
}

function srgbEncode(v) {
  const x = v <= 0 ? 0 : v >= 1 ? 1 : v;
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/* ------------------------------ étalonnage -------------------------------- */

function gradeValue(v, post) {
  let d = v;
  // Contraste en espace perceptuel (gamma 2,2), autour d’un gris moyen.
  // Appliqué en lumière linéaire autour de 0,5, il ramenait à zéro tout ce
  // qui est sous 0,5 − 0,5/contraste (0,024 pour 1,05) : c’est-à-dire
  // presque tout un ciel nocturne, les halos d’étoiles et les reliefs.
  if (post.contrast !== 1) {
    const p = Math.pow(Math.max(0, d), 1 / 2.2);
    d = Math.pow(Math.max(0, (p - 0.45) * post.contrast + 0.45), 2.2);
  }
  // Gamma de sortie.
  if (post.gamma !== 1) d = Math.pow(Math.max(0, d), 1 / post.gamma);
  // Noirs relevés (lift) : lift > 0 débouche, lift < 0 approfondit.
  if (post.lift !== 0) {
    d = post.lift >= 0
      ? post.lift + d * (1 - post.lift)
      : d * (1 + post.lift);
  }
  return clamp01(d);
}

/**
 * Convertit le buffer linéaire en RVB 8 bits.
 * @returns {Uint8Array}
 */
function toSRGB(buf, W, H, post, seed = 1) {
  const out = new Uint8Array(W * H * 3);
  const exposure = post.exposure;
  const temp = post.temperature / 100;
  const tint = post.tint / 100;
  // Gains simples : la température pousse vers l’orange ou le bleu.
  const gainR = 1 + temp * 0.28 + tint * 0.05;
  const gainG = 1 - Math.abs(temp) * 0.04 + tint * 0.12;
  const gainB = 1 - temp * 0.28 + tint * 0.05;

  const rng = makeRng(hash32(`${seed}:grain`));
  const grain = post.grain;
  const vignette = post.vignette;
  const saturation = post.saturation;
  const cx = W / 2;
  const cy = H / 2;
  const invMax = 1 / Math.hypot(cx, cy);

  const tone = post.tonemap === 'reinhard' ? tonemapReinhard
    : post.tonemap === 'filmique' ? tonemapFilmic
      : post.tonemap === 'auto' ? tonemapAuto
        : tonemapACES;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      let r = buf[i] * exposure * gainR;
      let g = buf[i + 1] * exposure * gainG;
      let b = buf[i + 2] * exposure * gainB;

      r = tone(Math.max(0, r));
      g = tone(Math.max(0, g));
      b = tone(Math.max(0, b));

      r = gradeValue(r, post);
      g = gradeValue(g, post);
      b = gradeValue(b, post);

      // Saturation en espace d’affichage.
      if (saturation !== 1) {
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = clamp01(l + (r - l) * saturation);
        g = clamp01(l + (g - l) * saturation);
        b = clamp01(l + (b - l) * saturation);
      }

      // Vignettage optique.
      if (vignette > 0) {
        const dx = (x - cx) * invMax;
        const dy = (y - cy) * invMax;
        const d = Math.hypot(dx, dy);
        const v = 1 - vignette * 0.55 * Math.pow(d, 2.4);
        r *= v;
        g *= v;
        b *= v;
      }

      let er = srgbEncode(clamp01(r));
      let eg = srgbEncode(clamp01(g));
      let eb = srgbEncode(clamp01(b));

      // Grain en espace d’affichage, comme sur un capteur : ajouté en lumière
      // linéaire, l’encodage sRGB l’amplifiait dans les noirs jusqu’à noyer
      // les étoiles sous une neige colorée.
      if (grain > 0) {
        const n = (rng.next() + rng.next() + rng.next() - 1.5) * 0.9;
        const lum = 0.2126 * er + 0.7152 * eg + 0.0722 * eb;
        const mod = grain * 0.55 * (0.3 + 1.2 * Math.sqrt(lum) * (1 - lum * 0.6));
        er += n * mod;
        eg += n * mod;
        eb += n * mod;
      }

      out[i] = Math.round(clamp01(er) * 255);
      out[i + 1] = Math.round(clamp01(eg) * 255);
      out[i + 2] = Math.round(clamp01(eb) * 255);
    }
  }
  return out;
}

/* --------------------------------- cadre ---------------------------------- */

function drawFrame(rgb, W, H, frame) {
  if (!frame || !frame.enabled || frame.width <= 0) return;
  const [r, g, b] = hexToLinear(frame.color).map((v) => Math.round(srgbEncode(clamp01(v)) * 255));
  const t = Math.max(1, Math.round(frame.width * Math.min(W, H)));
  const put = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    rgb[i] = r;
    rgb[i + 1] = g;
    rgb[i + 2] = b;
  };
  for (let y = 0; y < t; y++) {
    for (let x = 0; x < W; x++) {
      put(x, y);
      put(x, H - 1 - y);
    }
  }
  for (let x = 0; x < t; x++) {
    for (let y = 0; y < H; y++) {
      put(x, y);
      put(W - 1 - x, y);
    }
  }
}

/* --------------------------------- textes --------------------------------- */

function labelAnchor(position, W, H, marginX, marginY, blockW, blockH) {
  switch (position) {
    case 'bas-droite':
      return { x: W - marginX - blockW, y: H - marginY - blockH };
    case 'haut-gauche':
      return { x: marginX, y: marginY };
    case 'haut-droite':
      return { x: W - marginX - blockW, y: marginY };
    case 'centre':
      return { x: (W - blockW) / 2, y: (H - blockH) / 2 };
    case 'bas-gauche':
    default:
      return { x: marginX, y: H - marginY - blockH };
  }
}

function drawLabels(rgb, W, H, labels) {
  if (!labels) return;
  const title = labels.title ? String(labels.title) : '';
  const subtitle = labels.subtitle ? String(labels.subtitle) : '';
  const signature = labels.signature ? String(labels.signature) : '';
  if (!title && !subtitle && !signature) return;

  const color = hexToLinear(labels.color || '#dfe8ff')
    .map((v) => Math.round(srgbEncode(clamp01(v)) * 255));
  const base = Math.max(1, Math.round(Math.min(W, H) / 260 * labels.scale));
  const titleScale = base * 2;
  const subScale = base;
  const sigScale = Math.max(1, Math.round(base * 0.85));
  const gap = base * 2.2;
  const marginX = Math.round(Math.min(W, H) * 0.045);
  const marginY = Math.round(Math.min(W, H) * 0.045);
  const spacing = 1;

  const titleH = title ? measureText(title, titleScale, spacing).height : 0;
  const subH = subtitle ? measureText(subtitle, subScale, spacing).height : 0;
  const sigH = signature ? measureText(signature, sigScale, spacing).height : 0;
  const blockH = titleH + (titleH && subH ? gap * 0.6 : 0) + subH + (sigH ? gap : 0) + sigH;
  const blockW = Math.max(
    title ? measureText(title, titleScale, spacing).width : 0,
    subtitle ? measureText(subtitle, subScale, spacing).width : 0,
    signature ? measureText(signature, sigScale, spacing).width : 0,
  );
  const anchor = labelAnchor(labels.position, W, H, marginX, marginY, blockW, blockH);
  const alpha = labels.opacity;

  let y = anchor.y;
  if (title) {
    drawText(rgb, W, H, title, anchor.x, y, {
      scale: titleScale, spacing, color, alpha, shadow: 0.55,
    });
    y += titleH + (subH ? gap * 0.6 : 0);
  }
  if (subtitle) {
    drawText(rgb, W, H, subtitle, anchor.x, y, {
      scale: subScale, spacing, color, alpha: alpha * 0.72, shadow: 0.5,
    });
    y += subH;
  }
  if (signature) {
    y += gap;
    drawText(rgb, W, H, signature, anchor.x, y, {
      scale: sigScale, spacing, color, alpha: alpha * 0.55, shadow: 0.45,
    });
  }
}

/* ------------------------------- pipeline --------------------------------- */

/**
 * Applique le post-traitement au buffer linéaire (avant réduction SSAA).
 * Le grain, le vignettage et l’étalonnage final se font après réduction,
 * dans toSRGB().
 */
function postProcess(buf, W, H, post, seed) {
  applyBloom(buf, W, H, post);
  applyHalation(buf, W, H, post);
  applyChromatic(buf, W, H, post.chromatic);
  applySharpen(buf, W, H, post.sharpen);
  return buf;
}

module.exports = {
  postProcess,
  toSRGB,
  drawFrame,
  drawLabels,
  applyBloom,
  applyHalation,
  applyChromatic,
  applySharpen,
  brightPass,
  tonemapACES,
  tonemapFilmic,
  tonemapReinhard,
  srgbEncode,
  luma,
};
