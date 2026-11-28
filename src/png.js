'use strict';

/**
 * Encodeur PNG/APNG et décodeur PNG minimalistes (zéro dépendance).
 * - Encodage RVB 8 bits, filtre Paeth, compression zlib.
 * - Décodage des PNG RVB/RVBA 8 bits non entrelacés (nos rendus et la
 *   plupart des images web).
 */

const zlib = require('node:zlib');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Filtre une image RVB (Paeth sur chaque ligne) et renvoie les octets bruts. */
function filterRows(rgb, width, height) {
  const bpp = 3;
  const stride = width * bpp;
  const out = Buffer.alloc((stride + 1) * height);
  let prev = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    out[pos++] = 4; // Paeth
    for (let x = 0; x < stride; x++) {
      const raw = rgb[rowStart + x];
      const left = x >= bpp ? rgb[rowStart + x - bpp] : 0;
      const up = prev[x];
      const upLeft = x >= bpp ? prev[x - bpp] : 0;
      out[pos++] = (raw - paeth(left, up, upLeft)) & 0xff;
    }
    prev = rgb.subarray(rowStart, rowStart + stride);
  }
  return out;
}

function textChunks(meta) {
  const chunks = [];
  if (!meta || typeof meta !== 'object') return chunks;
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined || value === null) continue;
    const k = String(key).slice(0, 79);
    const v = String(value);
    chunks.push(chunk('tEXt', Buffer.from(`${k}\0${v}`, 'latin1')));
  }
  return chunks;
}

/**
 * Encode une image RVB en PNG.
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rgb
 * @param {{text?: Record<string,string>, level?: number}} [opts]
 */
function encodePNG(width, height, rgb, opts = {}) {
  if (!width || !height) throw new Error('Dimensions PNG invalides.');
  const expected = width * height * 3;
  if (rgb.length !== expected) {
    throw new Error(`Buffer RVB invalide : ${rgb.length} octets pour ${expected} attendus.`);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = filterRows(rgb, width, height);
  const level = opts.level === undefined ? 7 : Math.max(0, Math.min(9, opts.level));
  const compressed = zlib.deflateSync(raw, { level });

  const parts = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...textChunks(opts.text),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ];
  return Buffer.concat(parts);
}

/**
 * Encode une animation APNG à partir de frames RVB de même taille.
 * @param {number} width
 * @param {number} height
 * @param {Array<{rgb: Uint8Array, delayMs?: number}>} frames
 * @param {{text?: Record<string,string>, level?: number, loops?: number}} [opts]
 */
function encodeAPNG(width, height, frames, opts = {}) {
  if (!Array.isArray(frames) || frames.length === 0) throw new Error('Aucune frame APNG.');
  const level = opts.level === undefined ? 6 : Math.max(0, Math.min(9, opts.level));

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const actl = Buffer.alloc(8);
  actl.writeUInt32BE(frames.length, 0);
  actl.writeUInt32BE(opts.loops === undefined ? 0 : opts.loops, 4);

  const parts = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...textChunks(opts.text),
    chunk('acTL', actl),
  ];

  let sequence = 0;
  frames.forEach((frame, index) => {
    if (frame.rgb.length !== width * height * 3) {
      throw new Error(`Frame ${index} invalide : ${frame.rgb.length} octets.`);
    }
    const delayMs = Math.max(10, Math.round(frame.delayMs || 80));
    const fctl = Buffer.alloc(26);
    fctl.writeUInt32BE(sequence++, 0);
    fctl.writeUInt32BE(width, 4);
    fctl.writeUInt32BE(height, 8);
    fctl.writeUInt32BE(0, 12);
    fctl.writeUInt32BE(0, 16);
    fctl.writeUInt16BE(delayMs, 20);
    fctl.writeUInt16BE(1000, 22);
    fctl[24] = 0; // dispose_op
    fctl[25] = 0; // blend_op
    parts.push(chunk('fcTL', fctl));

    const compressed = zlib.deflateSync(filterRows(frame.rgb, width, height), { level });
    if (index === 0) {
      parts.push(chunk('IDAT', compressed));
    } else {
      const fdat = Buffer.alloc(4 + compressed.length);
      fdat.writeUInt32BE(sequence++, 0);
      compressed.copy(fdat, 4);
      parts.push(chunk('fdAT', fdat));
    }
  });

  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

/* -------------------------------- décodage -------------------------------- */

function readChunks(buffer) {
  if (buffer.length < 8 || buffer.readUInt32BE(0) !== 0x89504e47) {
    throw new Error('Ce fichier n’est pas un PNG.');
  }
  const chunks = [];
  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    chunks.push({ type, data });
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  return chunks;
}

function unfilter(data, width, height, bpp) {
  const stride = width * bpp;
  const out = Buffer.alloc(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = data[pos++];
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const raw = data[pos++];
      const left = x >= bpp ? out[row + x - bpp] : 0;
      const up = y > 0 ? out[row - stride + x] : 0;
      const upLeft = x >= bpp && y > 0 ? out[row - stride + x - bpp] : 0;
      let value;
      switch (filter) {
        case 0: value = raw; break;
        case 1: value = raw + left; break;
        case 2: value = raw + up; break;
        case 3: value = raw + ((left + up) >> 1); break;
        case 4: value = raw + paeth(left, up, upLeft); break;
        default: throw new Error(`Filtre PNG inconnu : ${filter}.`);
      }
      out[row + x] = value & 0xff;
    }
  }
  return out;
}

/**
 * Décode un PNG 8 bits RVB/RVBA non entrelacé.
 * @returns {{width:number,height:number,rgb:Uint8Array,alpha:Uint8Array|null}}
 */
function decodePNG(buffer) {
  const chunks = readChunks(buffer);
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  if (!ihdr) throw new Error('PNG sans en-tête IHDR.');
  const width = ihdr.data.readUInt32BE(0);
  const height = ihdr.data.readUInt32BE(4);
  const bitDepth = ihdr.data[8];
  const colorType = ihdr.data[9];
  const interlace = ihdr.data[12];
  if (bitDepth !== 8) throw new Error(`Profondeur PNG non gérée : ${bitDepth}.`);
  if (interlace !== 0) throw new Error('PNG entrelacé non géré.');
  if (colorType !== 2 && colorType !== 6) throw new Error(`Type de couleur PNG non géré : ${colorType}.`);

  const idat = Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data));
  const raw = zlib.inflateSync(idat);
  const bpp = colorType === 6 ? 4 : 3;
  const pixels = unfilter(raw, width, height, bpp);

  const rgb = new Uint8Array(width * height * 3);
  let alpha = null;
  if (bpp === 4) alpha = new Uint8Array(width * height);
  for (let i = 0, j = 0, k = 0; i < width * height; i++, j += bpp, k += 3) {
    rgb[k] = pixels[j];
    rgb[k + 1] = pixels[j + 1];
    rgb[k + 2] = pixels[j + 2];
    if (bpp === 4) alpha[i] = pixels[j + 3];
  }
  return { width, height, rgb, alpha };
}

function readPNGSize(buffer) {
  if (buffer.length < 24) throw new Error('PNG tronqué.');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

module.exports = { encodePNG, encodeAPNG, decodePNG, readPNGSize, crc32 };
