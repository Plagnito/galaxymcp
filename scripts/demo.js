#!/usr/bin/env node
'use strict';

/** Démo : quelques images, une planche, une animation et une galerie HTML. */

const path = require('node:path');
const { callTool } = require('../src/tools');

const PRESETS = [
  ['lac-voie-lactee', 'Reflet lac'],
  ['orion', 'Orion'],
  ['nuit-boreale', 'Aurore'],
  ['perseides', 'Météores'],
];

const savedPaths = (result) => {
  if (result.isError) throw new Error(result.content[0].text);
  const saved = result.structuredContent.saved;
  if (!saved) return [];
  return (saved.files || []).map((f) => f.path || f).filter(Boolean);
};

(async () => {
  const started = Date.now();
  const files = [];

  for (const [preset, label] of PRESETS) {
    const result = await callTool('generate_night', {
      preset,
      seed: 2026,
      resolution: 'preview',
      name: `demo-${preset}`,
      overwrite: true,
    });
    files.push(...savedPaths(result));
    process.stdout.write(`✓ ${label} : ${result.content[0].text.split('\n')[0]}\n`);
  }

  const variations = await callTool('generate_variations', {
    preset: 'nuit-boreale',
    seed: 77,
    count: 6,
    columns: 3,
    name: 'demo-variations',
    overwrite: true,
  });
  files.push(...savedPaths(variations));
  process.stdout.write(`✓ Variantes : ${variations.content[0].text.split('\n')[0]}\n`);

  const timelapse = await callTool('create_timelapse', {
    preset: 'orion',
    seed: 5,
    resolution: 'custom',
    width: 640,
    height: 360,
    frames: 8,
    stepMs: 3600000,
    delayMs: 140,
    date: '2026-08-12T21:00:00',
    name: 'demo-timelapse',
    overwrite: true,
  });
  files.push(...savedPaths(timelapse));
  process.stdout.write(`✓ Animation : ${timelapse.content[0].text.split('\n')[0]}\n`);

  const sheet = await callTool('create_contact_sheet', {
    files: files.filter((f) => /\.png$/i.test(f) && !f.includes('variations')).slice(0, 4),
    columns: 2,
    tileWidth: 420,
    labels: true,
    name: 'demo-planche',
    overwrite: true,
  });
  const sheetFiles = savedPaths(sheet);
  files.push(...sheetFiles);
  process.stdout.write(`✓ Planche de contact : ${sheetFiles[0] || 'non enregistrée'}\n`);

  const gallery = await callTool('export_gallery_html', {
    files,
    title: 'Galaxie Studio — démo',
    name: 'demo-galerie',
    overwrite: true,
  });
  if (gallery.isError) throw new Error(gallery.content[0].text);
  const htmlPath = gallery.structuredContent.path || gallery.structuredContent.file;
  process.stdout.write(`✓ Galerie : ${htmlPath || gallery.content[0].text}\n`);
  process.stdout.write(`\nTerminé en ${((Date.now() - started) / 1000).toFixed(1)} s.\n`);
  process.stdout.write(`Dossier : ${path.resolve(__dirname, '..', 'output')}\n`);
})().catch((error) => {
  process.stderr.write(`Erreur démo : ${error.message}\n`);
  process.exitCode = 1;
});
