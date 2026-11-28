#!/usr/bin/env node
'use strict';

/** Prévisualisation rapide : une image par preset, en vignettes. */

const path = require('node:path');
const fs = require('node:fs');
const { callTool } = require('../src/tools');

const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const columns = Math.max(1, Math.min(6, Number.parseInt(getArg('columns', '3'), 10) || 3));
const size = Math.max(160, Math.min(960, Number.parseInt(getArg('size', '480'), 10) || 480));
const themes = args.filter((v) => !v.startsWith('--') && !/^\d+$/.test(v));
const seed = Number.parseInt(getArg('seed', '42'), 10) || 42;

const savedPath = (result) => {
  if (result.isError) throw new Error(result.content[0].text);
  const saved = result.structuredContent.saved;
  if (!saved) return null;
  return (saved.files && saved.files[0] && saved.files[0].path) || saved.path || null;
};

(async () => {
  const catalogResult = await callTool('list_catalog', { section: 'presets' });
  if (catalogResult.isError) throw new Error(catalogResult.content[0].text);
  const presets = catalogResult.structuredContent.presets || [];
  const selected = themes.length
    ? presets.filter((p) => themes.some((t) => p.id.includes(t) || p.label.toLowerCase().includes(t.toLowerCase())))
    : presets;

  if (!selected.length) {
    process.stderr.write('Aucun preset ne correspond aux filtres.\n');
    process.exitCode = 1;
    return;
  }

  const width = size;
  const height = Math.round((size * 9) / 16);
  const files = [];
  for (const preset of selected) {
    const result = await callTool('generate_night', {
      preset: preset.id,
      seed,
      resolution: 'custom',
      width,
      height,
      name: `apercu-${preset.id}`,
      overwrite: true,
    });
    const file = savedPath(result);
    if (file) files.push(file);
    process.stdout.write(`✓ ${preset.id}\n`);
  }

  const sheet = await callTool('create_contact_sheet', {
    files,
    columns,
    tileWidth: Math.min(420, width),
    labels: true,
    name: 'apercu-presets',
    overwrite: true,
  });
  const sheetPath = savedPath(sheet);
  process.stdout.write(`\nPlanche : ${sheetPath || 'non enregistrée'}\n`);
  process.stdout.write(`Dossier : ${path.resolve(__dirname, '..', 'output')}\n`);
  if (sheetPath && fs.existsSync(sheetPath)) process.stdout.write(`${sheetPath}\n`);
})().catch((error) => {
  process.stderr.write(`Erreur aperçu : ${error.message}\n`);
  process.exitCode = 1;
});
