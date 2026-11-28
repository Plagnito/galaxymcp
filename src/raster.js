'use strict';

/**
 * Primitives de rastérisation sur buffer flottant linéaire.
 * Le suréchantillonnage (SSAA) fait l’anti-aliasing : les formes sont
 * volontairement simples et rapides.
 */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function createBuffer(width, height) {
  return new Float32Array(width * height * 3);
}

function addPixel(buf, width, height, x, y, color, alpha = 1) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const i = (y * width + x) * 3;
  const a = clamp01(alpha);
  buf[i] += color[0] * a;
  buf[i + 1] += color[1] * a;
  buf[i + 2] += color[2] * a;
}

function mixPixel(buf, width, height, x, y, color, alpha = 1) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const i = (y * width + x) * 3;
  const a = clamp01(alpha);
  buf[i] = buf[i] * (1 - a) + color[0] * a;
  buf[i + 1] = buf[i + 1] * (1 - a) + color[1] * a;
  buf[i + 2] = buf[i + 2] * (1 - a) + color[2] * a;
}

/** Tache gaussienne additive (étoiles, halos, lucioles). */
function addGlow(buf, width, height, cx, cy, radius, color, intensity = 1, aspect = 1) {
  if (radius <= 0.01) return;
  const r = Math.ceil(radius * 2.4);
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(width - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(height - 1, Math.ceil(cy + r));
  const inv = 1 / (radius * radius);
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / (aspect || 1);
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = (dx * dx + dy * dy) * inv;
      if (d2 > 6) continue;
      const w = Math.exp(-d2 * 1.7) * intensity;
      const i = (y * width + x) * 3;
      buf[i] += color[0] * w;
      buf[i + 1] += color[1] * w;
      buf[i + 2] += color[2] * w;
    }
  }
}

function addSegment(buf, width, height, x0, y0, x1, y1, thickness, color, intensity = 1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const half = Math.max(0.5, thickness / 2);
  const xmin = Math.max(0, Math.floor(Math.min(x0, x1) - half - 1));
  const xmax = Math.min(width - 1, Math.ceil(Math.max(x0, x1) + half + 1));
  const ymin = Math.max(0, Math.floor(Math.min(y0, y1) - half - 1));
  const ymax = Math.min(height - 1, Math.ceil(Math.max(y0, y1) + half + 1));
  for (let y = ymin; y <= ymax; y++) {
    for (let x = xmin; x <= xmax; x++) {
      let t = len2 > 0 ? ((x - x0) * dx + (y - y0) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = x0 + t * dx;
      const py = y0 + t * dy;
      const d = Math.hypot(x - px, y - py);
      if (d > half + 1) continue;
      const a = d <= half ? 1 : 1 - (d - half);
      if (a <= 0) continue;
      const i = (y * width + x) * 3;
      buf[i] += color[0] * a * intensity;
      buf[i + 1] += color[1] * a * intensity;
      buf[i + 2] += color[2] * a * intensity;
    }
  }
}

/**
 * Trait opaque (fusion alpha, et non addition) : pour les silhouettes
 * sombres. Ajouté avec addSegment, un trait noir ne changeait rien au
 * pixel, ce qui rendait invisibles troncs, branches, mâts et pieds.
 */
function strokeSegment(buf, width, height, x0, y0, x1, y1, thickness, color, alpha = 1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const half = Math.max(0.5, thickness / 2);
  const xmin = Math.max(0, Math.floor(Math.min(x0, x1) - half - 1));
  const xmax = Math.min(width - 1, Math.ceil(Math.max(x0, x1) + half + 1));
  const ymin = Math.max(0, Math.floor(Math.min(y0, y1) - half - 1));
  const ymax = Math.min(height - 1, Math.ceil(Math.max(y0, y1) + half + 1));
  for (let y = ymin; y <= ymax; y++) {
    for (let x = xmin; x <= xmax; x++) {
      let t = len2 > 0 ? ((x - x0) * dx + (y - y0) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
      if (d > half + 1) continue;
      const a = (d <= half ? 1 : 1 - (d - half)) * alpha;
      if (a <= 0) continue;
      const i = (y * width + x) * 3;
      buf[i] = buf[i] * (1 - a) + color[0] * a;
      buf[i + 1] = buf[i + 1] * (1 - a) + color[1] * a;
      buf[i + 2] = buf[i + 2] * (1 - a) + color[2] * a;
    }
  }
}

function fillPolygon(buf, width, height, points, color, alpha = 1) {
  if (!points || points.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, py] of points) {
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));
  const n = points.length;
  const xs = [];
  for (let y = y0; y <= y1; y++) {
    xs.length = 0;
    const sy = y + 0.5;
    for (let i = 0; i < n; i++) {
      const [x1, y1p] = points[i];
      const [x2, y2p] = points[(i + 1) % n];
      if ((y1p <= sy && y2p > sy) || (y2p <= sy && y1p > sy)) {
        const t = (sy - y1p) / (y2p - y1p);
        xs.push(x1 + t * (x2 - x1));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
      const xb = Math.min(width - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = xa; x <= xb; x++) mixPixel(buf, width, height, x, y, color, alpha);
    }
  }
}

function fillCircle(buf, width, height, cx, cy, radius, color, alpha = 1) {
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) mixPixel(buf, width, height, x, y, color, alpha);
    }
  }
}

function fillRect(buf, width, height, x0, y0, x1, y1, color, alpha = 1) {
  const xa = Math.max(0, Math.floor(x0));
  const xb = Math.min(width - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0));
  const yb = Math.min(height - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) mixPixel(buf, width, height, x, y, color, alpha);
  }
}

/** Flou séparable rectangulaire (rapide, suffisant pour le bloom). */
function boxBlur(src, width, height, radius) {
  const r = Math.max(1, Math.round(radius));
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const norm = 1 / (2 * r + 1);
  for (let y = 0; y < height; y++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      const row = y * width * 3 + c;
      for (let x = -r; x <= r; x++) {
        const xx = Math.min(width - 1, Math.max(0, x));
        sum += src[row + xx * 3];
      }
      for (let x = 0; x < width; x++) {
        tmp[row + x * 3] = sum * norm;
        const xOut = Math.min(width - 1, Math.max(0, x - r));
        const xIn = Math.min(width - 1, Math.max(0, x + r + 1));
        sum += src[row + xIn * 3] - src[row + xOut * 3];
      }
    }
  }
  for (let x = 0; x < width; x++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) {
        const yy = Math.min(height - 1, Math.max(0, y));
        sum += tmp[(yy * width + x) * 3 + c];
      }
      for (let y = 0; y < height; y++) {
        out[(y * width + x) * 3 + c] = sum * norm;
        const yOut = Math.min(height - 1, Math.max(0, y - r));
        const yIn = Math.min(height - 1, Math.max(0, y + r + 1));
        sum += tmp[(yIn * width + x) * 3 + c] - tmp[(yOut * width + x) * 3 + c];
      }
    }
  }
  return out;
}

function sampleBilinear(buf, width, height, x, y, channel = 0, stride = 3) {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(y)));
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const i00 = (y0 * width + x0) * stride + channel;
  const i10 = (y0 * width + x1) * stride + channel;
  const i01 = (y1 * width + x0) * stride + channel;
  const i11 = (y1 * width + x1) * stride + channel;
  return (
    buf[i00] * (1 - fx) * (1 - fy) +
    buf[i10] * fx * (1 - fy) +
    buf[i01] * (1 - fx) * fy +
    buf[i11] * fx * fy
  );
}

function sampleBilinearRGB(buf, width, height, x, y) {
  return [
    sampleBilinear(buf, width, height, x, y, 0),
    sampleBilinear(buf, width, height, x, y, 1),
    sampleBilinear(buf, width, height, x, y, 2),
  ];
}

/** Ajoute une couche basse résolution par interpolation bilinéaire. */
function addLayerUpsampled(dst, width, height, layer, lw, lh, intensity = 1) {
  const sx = lw / width;
  const sy = lh / height;
  for (let y = 0; y < height; y++) {
    const ly = (y + 0.5) * sy - 0.5;
    for (let x = 0; x < width; x++) {
      const lx = (x + 0.5) * sx - 0.5;
      const i = (y * width + x) * 3;
      dst[i] += sampleBilinear(layer, lw, lh, lx, ly, 0) * intensity;
      dst[i + 1] += sampleBilinear(layer, lw, lh, lx, ly, 1) * intensity;
      dst[i + 2] += sampleBilinear(layer, lw, lh, lx, ly, 2) * intensity;
    }
  }
}

/** Composition alpha d’une couche basse résolution sur le buffer. */
function compositeLayerUpsampled(dst, width, height, layer, lw, lh, alpha = 1) {
  const sx = lw / width;
  const sy = lh / height;
  for (let y = 0; y < height; y++) {
    const ly = (y + 0.5) * sy - 0.5;
    for (let x = 0; x < width; x++) {
      const lx = (x + 0.5) * sx - 0.5;
      const i = (y * width + x) * 3;
      const a = sampleBilinear(layer, lw, lh, lx, ly, 3, 4) * alpha;
      if (a <= 0) continue;
      dst[i] = dst[i] * (1 - a) + sampleBilinear(layer, lw, lh, lx, ly, 0, 4) * a;
      dst[i + 1] = dst[i + 1] * (1 - a) + sampleBilinear(layer, lw, lh, lx, ly, 1, 4) * a;
      dst[i + 2] = dst[i + 2] * (1 - a) + sampleBilinear(layer, lw, lh, lx, ly, 2, 4) * a;
    }
  }
}

/** Réduction box filter (SSAA -> sortie). */
function downsample(src, width, height, factor) {
  if (factor <= 1) return src;
  const outW = Math.floor(width / factor);
  const outH = Math.floor(height / factor);
  const out = new Float32Array(outW * outH * 3);
  const norm = 1 / (factor * factor);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < factor; dy++) {
        const sy = y * factor + dy;
        for (let dx = 0; dx < factor; dx++) {
          const sx = x * factor + dx;
          const i = (sy * width + sx) * 3;
          r += src[i];
          g += src[i + 1];
          b += src[i + 2];
        }
      }
      const o = (y * outW + x) * 3;
      out[o] = r * norm;
      out[o + 1] = g * norm;
      out[o + 2] = b * norm;
    }
  }
  return out;
}

module.exports = {
  createBuffer,
  addPixel,
  mixPixel,
  addGlow,
  addSegment,
  fillPolygon,
  strokeSegment,
  fillCircle,
  fillRect,
  boxBlur,
  sampleBilinear,
  sampleBilinearRGB,
  addLayerUpsampled,
  compositeLayerUpsampled,
  downsample,
  clamp01,
};
