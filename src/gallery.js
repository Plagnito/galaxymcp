'use strict';

/**
 * Galerie et gestion des sorties de Galaxie Studio.
 * - noms de fichiers datés et sans collision
 * - planches de contact à partir de PNG déjà rendus
 * - galerie HTML autonome (aucune ressource externe)
 * - registre des sorties avec archivage/restauration
 */

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { slugify } = require('./options');
const { decodePNG, encodePNG, readPNGSize } = require('./png');

const DEFAULT_OUTPUT_DIR = path.join(__dirname, '..', 'output');
const ACTIONS = ['list', 'archive', 'restore'];
const REGISTRY_DIR = '.galaxie-outputs';
const RECORD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function outputDirectory(requested) {
  return path.resolve(requested || process.env.GALAXIE_OUTPUT_DIR || DEFAULT_OUTPUT_DIR);
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

/** Construit un nom lisible : 2026-11-27T07-04-23-lac-voie-lactee-42.png */
function outputPath(name, { outputDir, seed, format = 'png', extension, overwrite = false } = {}) {
  const root = outputDirectory(outputDir);
  ensureDir(root);
  const label = slugify(name || 'galaxie');
  const seedPart = seed === undefined || seed === null ? '' : `-${slugify(String(seed)).slice(0, 16)}`;
  const ext = extension || (format === 'apng' ? 'png' : format);
  const base = `${stamp()}-${label}${seedPart}.${ext}`;
  let target = path.join(root, base);
  if (!overwrite) {
    let n = 2;
    while (fs.existsSync(target)) target = path.join(root, `${stamp()}-${label}${seedPart}-${n}.${ext}`), n += 1;
  }
  return target;
}

function writeOutput(buffer, name, options = {}) {
  const target = outputPath(name, options);
  fs.writeFileSync(target, buffer);
  return target;
}

/* ------------------------------- planche de contact ------------------------------- */

function fitInto(width, height, maxW, maxH) {
  const scale = Math.min(maxW / width, maxH / height, 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function resizeRGB(rgb, width, height, targetW, targetH) {
  if (width === targetW && height === targetH) return rgb;
  const out = new Uint8Array(targetW * targetH * 3);
  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * height / targetH));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(width - 1, Math.floor((x + 0.5) * width / targetW));
      const src = (sy * width + sx) * 3;
      const dst = (y * targetW + x) * 3;
      out[dst] = rgb[src];
      out[dst + 1] = rgb[src + 1];
      out[dst + 2] = rgb[src + 2];
    }
  }
  return out;
}

function hexToRGB(hex, fallback = [16, 20, 32]) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Crée une planche de contact à partir de fichiers PNG.
 * @param {string[]} files
 * @param {{columns?:number, tileWidth?:number, tileHeight?:number, gap?:number, background?:string, labels?:boolean}} [opts]
 */
function contactSheet(files, opts = {}) {
  const inputs = (Array.isArray(files) ? files : [files]).filter(Boolean).map((file) => path.resolve(file));
  if (!inputs.length) throw new Error('Aucun fichier pour la planche de contact.');
  const cols = Math.max(1, Math.round(opts.columns || Math.ceil(Math.sqrt(inputs.length))));
  const rows = Math.ceil(inputs.length / cols);
  const gap = Math.max(0, Math.min(64, opts.gap === undefined ? 12 : opts.gap));
  const labelHeight = opts.labels === false ? 0 : 26;
  const tileW = Math.max(80, Math.min(2400, opts.tileWidth || 420));
  const tileH = Math.max(60, Math.min(1800, opts.tileHeight || Math.round(tileW * 9 / 16)));
  const bg = hexToRGB(opts.background, [10, 12, 20]);
  const W = cols * tileW + (cols - 1) * gap + 2 * gap;
  const H = rows * (tileH + labelHeight) + (rows - 1) * gap + 2 * gap;
  const out = new Uint8Array(W * H * 3);
  for (let i = 0; i < out.length; i += 3) {
    out[i] = bg[0]; out[i + 1] = bg[1]; out[i + 2] = bg[2];
  }

  const entries = [];
  for (let index = 0; index < inputs.length; index += 1) {
    const file = inputs[index];
    let name = path.basename(file);
    let image;
    try {
      const buffer = fs.readFileSync(file);
      image = decodePNG(buffer);
      const stat = fs.statSync(file);
      name = name.replace(/\.png$/i, '');
      entries.push({ file, name, width: image.width, height: image.height, bytes: stat.size, seed: readSeed(buffer) });
    } catch (error) {
      entries.push({ file, name, error: error.message });
      image = null;
    }
    const cx = index % cols;
    const cy = Math.floor(index / cols);
    const ox = gap + cx * (tileW + gap);
    const oy = gap + cy * (tileH + labelHeight + gap);
    if (!image) continue;
    const fitted = fitInto(image.width, image.height, tileW, tileH);
    const px = ox + Math.floor((tileW - fitted.width) / 2);
    const py = oy + Math.floor((tileH - fitted.height) / 2);
    const scaled = resizeRGB(image.rgb, image.width, image.height, fitted.width, fitted.height);
    for (let y = 0; y < fitted.height; y++) {
      const src = y * fitted.width * 3;
      const dst = ((py + y) * W + px) * 3;
      out.set(scaled.subarray(src, src + fitted.width * 3), dst);
    }
  }

  if (labelHeight) drawLabels(out, W, H, entries, cols, gap, tileW, tileH, labelHeight);
  const png = encodePNG(W, H, out, {
    text: {
      Title: 'Galaxie Studio — planche de contact',
      Software: 'Galaxie Studio',
      Images: String(inputs.length),
      Layout: `${cols}x${rows}`,
    },
  });
  return { png, width: W, height: H, entries };
}

/** Petits caractères 5x7 pour légender les vignettes (pas de dépendance). */
const GLYPHS = {
  ' ': '0000000000000000000000000',
  '0': '011101000110011010011011101110',
  '1': '001000110000100001000100111110',
  '2': '011101000100010001000100111110',
  '3': '111100000100010000010100111110',
  '4': '000100011001010100101111110100',
  '5': '111111000011110000010100111110',
  '6': '001110010000111100010100111110',
  '7': '111110000010001000010001000100',
  '8': '011101000101110100010100111110',
  '9': '011101000101111000010010111100',
  '-': '000000000000111110000000000000',
  '_': '000000000000000000000000111110',
  '.': '000000000000000000000110011000',
  ':': '000000110011000000001100110000',
  'x': '000000000010101001110100101010',
  A: '011101000110001111111000110001',
  B: '111101000111110100011000111110',
  C: '011101000100000100001000011101',
  D: '111101000110001100011000111110',
  E: '111111000011110100001000111111',
  F: '111111000011110100001000100000',
  G: '011101000100000101111000011110',
  H: '100011000111111100011000100011',
  I: '111110010000100001000010011111',
  J: '001110000100001000011000011100',
  K: '100011001010100110000100010001',
  L: '100000100000100000100000111111',
  M: '100011101111101101100100100011',
  N: '100011100111101101101100100011',
  O: '011101000110001100011000011101',
  P: '111111000111111000010000100000',
  Q: '011101000110001101011010011101',
  R: '111111000111111001010100100011',
  S: '011111000001111000010000111110',
  T: '111110010000100001000010000100',
  U: '100011000110001100011000011101',
  V: '100011000110001100011010101100',
  W: '100011000110001101011101111100',
  X: '100011000101010001110010001000',
  Y: '100011000101010001110000100000',
  Z: '111110000100010001000100011111',
};

function drawLabel(buf, W, H, text, x, y, color, scale = 1) {
  const chars = String(text).toUpperCase().split('');
  for (let ci = 0; ci < chars.length; ci++) {
    const glyph = GLYPHS[chars[ci]] || GLYPHS[' '];
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy * 5 + gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = x + (ci * 6 + gx) * scale + sx;
            const py = y + gy * scale + sy;
            if (px < 0 || py < 0 || px >= W || py >= H) continue;
            const i = (py * W + px) * 3;
            buf[i] = color[0]; buf[i + 1] = color[1]; buf[i + 2] = color[2];
          }
        }
      }
    }
  }
}

function drawLabels(out, W, H, entries, cols, gap, tileW, tileH, labelHeight) {
  const color = [190, 205, 235];
  const scale = Math.max(1, Math.floor(labelHeight / 8));
  entries.forEach((entry, index) => {
    const ox = gap + (index % cols) * (tileW + gap);
    const oy = gap + Math.floor(index / cols) * (tileH + labelHeight + gap) + tileH + 3;
    let text = entry.name;
    if (entry.error) text = `ERREUR ${text}`;
    else if (entry.seed !== undefined) text = `${text} #${entry.seed}`.slice(0, Math.floor(tileW / (6 * scale)));
    drawLabel(out, W, H, text, ox + 2, oy, color, scale);
  });
}

function readSeed(buffer) {
  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (type === 'IEND') break;
    if (type === 'tEXt') {
      const text = buffer.toString('latin1', offset + 8, offset + 8 + length);
      const [key, value] = text.split('\0');
      if (key === 'Seed') return value;
    }
    offset += 12 + length;
  }
  return undefined;
}

/* --------------------------------- galerie HTML --------------------------------- */

function escapeHTML(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Galerie autonome : les images sont référencées en relatif, sans JS externe.
 */
function exportGalleryHTML(files, opts = {}) {
  const list = (Array.isArray(files) ? files : [files]).filter(Boolean).map((file) => path.resolve(file));
  if (!list.length) throw new Error('Aucune image à exporter.');
  const items = list.map((file) => {
    let width;
    let height;
    let seed;
    try {
      const buffer = fs.readFileSync(file);
      const size = readPNGSize(buffer);
      width = size.width; height = size.height; seed = readSeed(buffer);
    } catch { /* fichier absent ou illisible : on affiche quand même le nom */ }
    return { file, name: path.basename(file), width, height, seed };
  });
  const title = opts.title || 'Galaxie Studio — galerie';
  const cards = items.map((item) => `
    <figure>
      <a href="${escapeHTML(path.basename(item.file))}" target="_blank" rel="noopener">
        <img src="${escapeHTML(path.basename(item.file))}" alt="${escapeHTML(item.name)}" loading="lazy">
      </a>
      <figcaption>${escapeHTML(item.name)}${item.width ? `<br><small>${item.width}×${item.height}${item.seed ? ` · seed ${escapeHTML(item.seed)}` : ''}</small>` : ''}</figcaption>
    </figure>`).join('\n');
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHTML(title)}</title>
<style>
:root { color-scheme: dark; }
body { margin: 0; padding: 2rem; background: #070912; color: #e6ecff; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
header { max-width: 1200px; margin: 0 auto 2rem; }
h1 { margin: 0 0 .35rem; font-weight: 600; letter-spacing: .02em; }
p { margin: 0; color: #9aa8cd; }
.gallery { max-width: 1200px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1rem; }
figure { margin: 0; background: #101524; border: 1px solid #1e2740; border-radius: 12px; overflow: hidden; }
img { width: 100%; height: auto; display: block; background: #05060c; }
figcaption { padding: .65rem .8rem; font-size: .85rem; overflow-wrap: anywhere; }
small { color: #8a97b8; }
</style>
</head>
<body>
<header><h1>${escapeHTML(title)}</h1><p>${items.length} image${items.length > 1 ? 's' : ''} — générées par Galaxie Studio.</p></header>
<main class="gallery">${cards}
</main>
</body>
</html>
`;
  return html;
}

function exportGallery(files, opts = {}) {
  const html = exportGalleryHTML(files, opts);
  const target = writeOutput(Buffer.from(html, 'utf8'), opts.name || 'galerie', {
    outputDir: opts.outputDir, extension: 'html', overwrite: opts.overwrite,
  });
  return { path: target, html, count: files.length };
}

/* -------------------------------- registre des sorties -------------------------------- */

function lstat(file) {
  try { return fs.lstatSync(file, { bigint: true }); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

function inside(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) throw new Error('Chemin de sortie invalide.');
  const resolved = path.resolve(root, relative);
  const back = path.relative(root, resolved);
  if (!back || back === '..' || back.startsWith(`..${path.sep}`) || path.isAbsolute(back)) throw new Error('Fichier hors du dossier de sortie.');
  return resolved;
}

function storeFor(outputDir, create = false) {
  const root = fs.realpathSync(ensureDir(outputDir));
  const base = path.join(root, REGISTRY_DIR);
  if (create) ensureDir(base);
  if (!lstat(base)) return undefined;
  const archive = path.join(base, 'archive');
  if (create) ensureDir(archive);
  return { root, base, archive: lstat(archive)?.isDirectory() ? archive : undefined };
}

function fingerprint(file) {
  const stat = lstat(file);
  if (!stat) return undefined;
  if (!stat.isFile() || path.relative(file, fs.realpathSync(file))) return null;
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}`;
}

/** Enregistre les fichiers produits par un outil pour manage_outputs. */
function recordOutputs(outputDir, tool, files) {
  const store = storeFor(outputDir, true);
  const seen = new Set();
  const entries = [];
  for (const file of files.filter(Boolean)) {
    const absolute = path.resolve(file);
    const relative = path.relative(store.root, absolute);
    if (seen.has(relative)) continue;
    seen.add(relative);
    const fp = fingerprint(inside(store.root, relative));
    if (fp) entries.push({ relative, fingerprint: fp });
  }
  if (!entries.length) return undefined;
  const id = randomUUID();
  const record = { tool, created_at: new Date().toISOString(), entries };
  const temporary = path.join(store.base, `${id}.tmp`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(record), { flag: 'wx' });
    fs.renameSync(temporary, path.join(store.base, `${id}.json`));
  } finally {
    if (lstat(temporary)) fs.unlinkSync(temporary);
  }
  return {
    output_dir: store.root,
    files: entries.map((entry, index) => ({ file_id: `${id}:${index}`, path: inside(store.root, entry.relative) })),
  };
}

function readRecord(store, id) {
  const file = path.join(store.base, `${id}.json`);
  if (!lstat(file)?.isFile()) throw new Error('Sortie inconnue dans ce dossier.');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function locate(store, id, entry) {
  const original = inside(store.root, entry.relative);
  if (typeof entry.fingerprint !== 'string') throw new Error('Enregistrement de sortie invalide.');
  const archived = store.archive && inside(store.archive, id.replace(':', '-') + path.extname(original));
  return {
    original,
    archived,
    active: fingerprint(original) === entry.fingerprint,
    saved: Boolean(archived) && fingerprint(archived) === entry.fingerprint,
  };
}

function listOutputs(outputDir, { offset = 0, limit = 30 } = {}) {
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('offset doit être positif ou nul et limit compris entre 1 et 100.');
  }
  const store = storeFor(outputDir);
  const files = [];
  for (const name of store ? fs.readdirSync(store.base) : []) {
    if (!name.endsWith('.json') || !RECORD_ID.test(name.slice(0, -5))) continue;
    const recordId = name.slice(0, -5);
    const record = readRecord(store, recordId);
    for (const [index, entry] of record.entries.entries()) {
      const fileId = `${recordId}:${index}`;
      try {
        const { original, archived, active, saved } = locate(store, fileId, entry);
        if (!active && !saved) continue;
        files.push({
          file_id: fileId, path: original, state: active ? 'active' : 'archived',
          tool: record.tool, created_at: record.created_at,
          ...(saved && !active ? { archive_path: archived } : {}),
        });
      } catch { /* enregistrement illisible : ignoré */ }
    }
  }
  files.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.file_id.localeCompare(b.file_id));
  const page = files.slice(offset, offset + limit);
  return { output_dir: store ? store.root : path.resolve(outputDir), files: page, total: files.length,
    next_offset: offset + page.length < files.length ? offset + page.length : null };
}

function ensureParent(root, destination) {
  let current = root;
  const relative = path.relative(root, path.dirname(destination));
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (!lstat(current)) ensureDir(current);
  }
  if (path.relative(current, fs.realpathSync(current))) throw new Error('Le dossier de destination a été redirigé.');
}

function moveToFreePath(source, destination) {
  const handle = fs.openSync(destination, 'wx');
  fs.closeSync(handle);
  const reservation = fingerprint(destination);
  try {
    fs.renameSync(source, destination);
  } finally {
    if (fingerprint(destination) === reservation) fs.unlinkSync(destination);
  }
}

function manageOutputs(outputDir, args) {
  const { action, file_id: fileId } = args;
  if (!ACTIONS.includes(action)) throw new Error('action attend list, archive ou restore.');
  const root = path.resolve(outputDir);
  const store = storeFor(root);
  if (action === 'list') return listOutputs(root, args);
  const [recordId, index, rest] = typeof fileId === 'string' ? fileId.split(':') : [];
  if (!store || !RECORD_ID.test(recordId ?? '') || !/^\d+$/.test(index ?? '') || rest !== undefined) {
    throw new Error('Utilise un file_id renvoyé par list_outputs ou manage_outputs dans le même dossier.');
  }
  const entry = readRecord(store, recordId).entries[Number(index)];
  if (!entry) throw new Error('Sortie inconnue dans ce dossier.');
  const canonicalId = `${recordId}:${Number(index)}`;
  const lock = path.join(store.base, `${canonicalId.replace(':', '-')}.lock`);
  try {
    fs.mkdirSync(lock);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Une opération est déjà en cours pour cette sortie.');
    throw error;
  }
  try {
    const { original, archived, active, saved } = locate(store, canonicalId, entry);
    const restoring = action === 'restore';
    const source = restoring ? archived : original;
    const destination = restoring ? original : archived;
    const ready = restoring ? saved : active;
    const already = restoring ? active : saved;
    if (ready && !already) {
      if (!destination) throw new Error('Dossier d’archivage absent.');
      ensureParent(store.root, destination);
      if (fingerprint(source) !== entry.fingerprint) throw new Error('Le fichier a changé pendant le déplacement.');
      moveToFreePath(source, destination);
    } else if (!already) {
      throw new Error('La sortie a été déplacée, remplacée ou modifiée.');
    }
    return { file_id: canonicalId, path: original, state: restoring ? 'active' : 'archived',
      output_dir: store.root, ...(!restoring ? { archive_path: archived } : {}) };
  } finally {
    fs.rmdirSync(lock);
  }
}

module.exports = {
  DEFAULT_OUTPUT_DIR,
  ACTIONS,
  outputDirectory,
  outputPath,
  writeOutput,
  contactSheet,
  exportGalleryHTML,
  exportGallery,
  recordOutputs,
  listOutputs,
  manageOutputs,
};
