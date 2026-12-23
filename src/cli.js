#!/usr/bin/env node
'use strict';

/**
 * CLI de Galaxie Studio. Elle appelle exactement les mêmes outils que le
 * serveur MCP : aucune logique de rendu n'est dupliquée ici.
 *
 *   galaxie night lac-voie-lactee --seed 42 milkyWay.intensity=1.3
 *   galaxie variations 6 --preset nuit-boreale --columns 3
 *   galaxie studio --port 4780
 */

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { TOOLS, callTool } = require('./tools');
const { deepMerge, parseOptionAssignment } = require('./options');

const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const TOOL_NAMES = TOOLS.map((t) => t.name);

const USAGE = [
  `Galaxie Studio v${PKG.version} — nuits étoilées procédurales, zéro dépendance`,
  '',
  'Commandes :',
  '  night [preset]            Génère une nuit (generate_night).',
  '  variations [count]        Planche de variantes (generate_variations).',
  '  timelapse [frames]        Animation APNG (create_timelapse).',
  '  random [theme]            Nuit tirée au hasard, reproductible (random_night).',
  '  sky [date]                Éphémérides et exposition (inspect_sky).',
  '  recipe <json|fichier>     Rejoue une recette complète (render_recipe).',
  '  contact <fichiers...>     Planche de contact (create_contact_sheet).',
  '  outputs [offset] [limit]  Liste les fichiers générés (list_outputs).',
  '  manage <action> [id]      list|archive|restore (manage_outputs).',
  '  gallery [nom]             Galerie HTML autonome (export_gallery_html).',
  '  presets                   Liste les 26 presets.',
  '  catalog [section]         Catalogue complet ou une section.',
  '  options [préfixe]         Documente les options et leurs valeurs.',
  '  tools                     Liste les outils MCP et leurs paramètres.',
  '  studio [--port N]         Lance l’atelier web local.',
  '         [--host 0.0.0.0]   L’ouvre au réseau ; exige GALAXIE_STUDIO_TOKEN.',
  '  help                      Cette aide.',
  '',
  'Options générales :',
  '  --seed V, --preset V, --resolution V, --aspect V, --date V',
  '  --lat N, --lon N, --tz N, --bortle N, --style V, --supersample V',
  '  --width N, --height N, --format png|apng, --name V, --out dossier',
  '  --count N, --columns N, --gap N, --frames N, --step-ms N, --delay-ms N, --loops N',
  '  --file-ids a,b, --offset N, --limit N, --action V, --file-id V',
  '  --theme V, --tags a,b, --title V, --metadata, --no-metadata, --labels, --no-labels',
  '  --save, --no-save, --overwrite, --inline, --json',
  '',
  'Surcharges d’options : toute positionnelle « clé=valeur » est convertie en',
  '  arbre d’options. Exemples : milkyWay.intensity=1.4  landscape.type=lac',
  '  post.bloom=0.8  moon.enabled=false  stars.colors=[1,0.6,0.3]',
  '  Les clés connues de l’outil (seed, preset, resolution…) écrasent les',
  '  mêmes clés dans --options / options.*.',
  '',
  'Exemples :',
  '  node src/cli.js night lac-voie-lactee --seed 42 --res preview',
  '  node src/cli.js night orion --seed 7 aspect=9:16 stars.density=1.5 --json',
  '  node src/cli.js variations 6 --preset aurore-boreale --columns 3 --seed 9',
  '  node src/cli.js timelapse 12 --preset nuit-boreale --delay-ms 160',
  '  node src/cli.js sky 2026-08-12 --lat 44.5 --lon 6.5 --constellations orion',
  '  node src/cli.js random orion --seed 123',
  '  node src/cli.js studio --port 4780',
].join('\n');

const FLAGS = {
  seed: { key: 'seed' },
  preset: { key: 'preset' },
  res: { key: 'resolution' },
  resolution: { key: 'resolution' },
  aspect: { key: 'aspect' },
  width: { key: 'width', number: true },
  height: { key: 'height', number: true },
  date: { key: 'date' },
  lat: { key: 'latitude', number: true },
  lon: { key: 'longitude', number: true },
  tz: { key: 'timezone', number: true },
  bortle: { key: 'bortle', number: true },
  style: { key: 'style' },
  supersample: { key: 'supersample' },
  format: { key: 'format' },
  name: { key: 'name' },
  out: { key: 'output_dir' },
  count: { key: 'count', number: true },
  columns: { key: 'columns', number: true },
  gap: { key: 'gap', number: true },
  'step-ms': { key: 'stepMs', number: true },
  'delay-ms': { key: 'delayMs', number: true },
  loops: { key: 'loops', number: true },
  'file-ids': { key: 'file_ids', list: true },
  offset: { key: 'offset', number: true },
  limit: { key: 'limit', number: true },
  action: { key: 'action' },
  'file-id': { key: 'file_id' },
  theme: { key: 'theme' },
  tags: { key: 'tags', list: true },
  title: { key: 'title' },
  constellations: { key: 'constellations', list: true },
  'focal-length': { key: 'focalLength', number: true },
  'crop-factor': { key: 'cropFactor', number: true },
  aperture: { key: 'aperture', number: true },
  iso: { key: 'iso', number: true },
  metadata: { key: 'metadata', bool: true },
  labels: { key: 'labels', bool: true },
  save: { key: 'save', bool: true },
  overwrite: { key: 'overwrite', bool: true },
  inline: { key: 'inline', bool: true },
  'include-html': { key: 'include_html', bool: true },
  json: { key: 'json', bool: true, cli: true },
  port: { key: 'port', number: true, cli: true },
  host: { key: 'host', cli: true },
};

const COMMANDS = {
  night: 'generate_night',
  variations: 'generate_variations',
  timelapse: 'create_timelapse',
  random: 'random_night',
  sky: 'inspect_sky',
  recipe: 'render_recipe',
  contact: 'create_contact_sheet',
  outputs: 'list_outputs',
  manage: 'manage_outputs',
  gallery: 'export_gallery_html',
  catalog: 'list_catalog',
  options: 'describe_options',
};

const autoValue = (raw) => {
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  return raw;
};

function parseFlags(argv) {
  const args = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const raw = token.slice(2);
    const eq = raw.indexOf('=');
    const key = eq >= 0 ? raw.slice(0, eq) : raw;
    let inlineValue = eq >= 0 ? raw.slice(eq + 1) : undefined;

    if (key.startsWith('no-')) {
      const positive = FLAGS[key.slice(3)];
      if (positive && positive.bool) {
        args[positive.key] = false;
        continue;
      }
    }
    const spec = FLAGS[key];
    if (!spec) throw new Error(`Option inconnue : --${key}. Lance « galaxie help ».`);

    if (spec.bool) {
      if (inlineValue !== undefined) {
        if (!['true', 'false'].includes(inlineValue)) throw new Error(`--${key} attend true ou false.`);
        args[spec.key] = inlineValue === 'true';
      } else args[spec.key] = true;
      continue;
    }

    if (inlineValue === undefined) {
      inlineValue = argv[i + 1];
      if (inlineValue === undefined || inlineValue.startsWith('--')) {
        throw new Error(`Option --${key} attend une valeur.`);
      }
      i += 1;
    }
    if (spec.number) {
      const n = Number(inlineValue);
      if (!Number.isFinite(n)) throw new Error(`--${key} attend un nombre, reçu « ${inlineValue} ».`);
      args[spec.key] = n;
    } else if (spec.list) {
      args[spec.key] = inlineValue.split(',').map((v) => v.trim()).filter(Boolean);
    } else args[spec.key] = autoValue(inlineValue);
  }
  return { args, positionals };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function applyAssignments(toolName, args, positionals) {
  const schema = TOOLS.find((t) => t.name === toolName);
  const props = schema && schema.inputSchema && schema.inputSchema.properties ? schema.inputSchema.properties : {};
  const rest = [];
  for (const token of positionals) {
    if (typeof token !== 'string' || !token.includes('=')) {
      rest.push(token);
      continue;
    }
    const parsed = parseOptionAssignment(token);
    for (const [key, value] of Object.entries(parsed)) {
      if (key === 'options' && isPlainObject(value)) {
        args.options = deepMerge(args.options || {}, value);
      } else if (Object.prototype.hasOwnProperty.call(props, key)) {
        args[key] = value;
      } else {
        args.options = deepMerge(args.options || {}, { [key]: value });
      }
    }
  }
  return rest;
}

function showResult(res, args) {
  if (res.isError) {
    process.stderr.write(`${res.content[0].text}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`${res.content[0].text}\n`);
  if (args.json) process.stdout.write(`${JSON.stringify(res.structuredContent, null, 2)}\n`);
}

function showCatalog(res, args, section) {
  if (res.isError) return showResult(res, args);
  const data = res.structuredContent;
  if (args.json || section) {
    process.stdout.write(`${JSON.stringify(args.json ? data : data[section], null, 2)}\n`);
    return;
  }
  process.stdout.write(`${res.content[0].text}\n`);
  for (const [key, value] of Object.entries(data.catalog)) {
    const size = Array.isArray(value) ? value.length : Object.keys(value).length;
    process.stdout.write(`  ${key.padEnd(18)} ${size}\n`);
  }
  process.stdout.write(`\nPresets : ${data.catalog.presets.map((p) => p.id).join(', ')}\n`);
  process.stdout.write('Détail : galaxie catalog <section> ou galaxie catalog --json\n');
}

function showOptions(res, args) {
  if (res.isError) return showResult(res, args);
  const data = res.structuredContent;
  process.stdout.write(`${res.content[0].text}\n`);
  if (args.json) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    return;
  }
  for (const [key, entry] of Object.entries(data.options)) {
    const allowed = entry.enum ? ` ∈ ${entry.enum.join('|')}` : '';
    process.stdout.write(`  ${key.padEnd(26)} ${String(entry.type).padEnd(7)} = ${JSON.stringify(entry.default)}${allowed}\n`);
  }
}

function showTools() {
  for (const tool of TOOLS) {
    process.stdout.write(`\n${tool.name}\n  ${tool.description}\n`);
    const props = tool.inputSchema.properties || {};
    const required = tool.inputSchema.required || [];
    for (const [key, value] of Object.entries(props)) {
      const type = value.anyOf ? value.anyOf.map((x) => x.type).join('|') : value.type;
      const suffix = value.enum ? ` ∈ ${value.enum.join('|')}` : '';
      process.stdout.write(`    ${key}${required.includes(key) ? '*' : ''} : ${type}${suffix}\n`);
    }
  }
  process.stdout.write(`\n${TOOLS.length} outils disponibles via MCP et CLI.\n`);
}

function readRecipe(raw) {
  if (fs.existsSync(raw)) return fs.readFileSync(raw, 'utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`Recette invalide : « ${raw} » n’est ni un fichier ni du JSON.`);
  }
}

async function runCommand(command, args, rest) {
  if (command === 'help' || command === '--help' || command === '-h') {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (command === 'tools') return showTools();

  if (command === 'studio') {
    const { startStudio } = require('./studio');
    const info = await startStudio({ port: args.port, host: args.host });
    process.stdout.write(`Galaxie Studio : ${info.url}\nEntrée pour arrêter le serveur.\n`);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const stop = async () => {
      rl.close();
      await info.close();
      process.exit(0);
    };
    rl.on('line', stop);
    rl.on('SIGINT', stop);
    return;
  }

  if (command === 'presets') {
    const res = await callTool('list_catalog', { section: 'presets' });
    if (res.isError) return showResult(res, args);
    for (const p of res.structuredContent.presets) {
      process.stdout.write(`${p.id.padEnd(22)} ${p.label} — ${p.description}\n`);
    }
    if (args.json) process.stdout.write(`${JSON.stringify(res.structuredContent, null, 2)}\n`);
    return;
  }

  const tool = COMMANDS[command];
  if (!tool) throw new Error(`Commande inconnue : ${command}. Lance « galaxie help ».`);
  const restForTool = applyAssignments(tool, args, rest);

  switch (command) {
    case 'night':
      if (restForTool[0]) args.preset = restForTool[0];
      return showResult(await callTool(tool, args), args);
    case 'random':
      if (restForTool[0]) args.theme = restForTool[0];
      return showResult(await callTool(tool, args), args);
    case 'variations':
      if (restForTool[0] !== undefined) args.count = Number(restForTool[0]);
      return showResult(await callTool(tool, args), args);
    case 'timelapse':
      if (restForTool[0] !== undefined) args.frames = Number(restForTool[0]);
      return showResult(await callTool(tool, args), args);
    case 'sky':
      if (restForTool[0]) args.date = restForTool[0];
      return showResult(await callTool(tool, args), args);
    case 'recipe':
      if (!restForTool[0]) throw new Error('recipe attend une recette JSON ou un fichier.');
      args.recipe = readRecipe(restForTool[0]);
      return showResult(await callTool(tool, args), args);
    case 'contact':
      if (!restForTool.length) throw new Error('contact attend au moins un fichier PNG.');
      args.files = restForTool;
      return showResult(await callTool(tool, args), args);
    case 'outputs':
      if (restForTool[0] !== undefined) args.offset = Number(restForTool[0]);
      if (restForTool[1] !== undefined) args.limit = Number(restForTool[1]);
      return showResult(await callTool(tool, args), args);
    case 'manage':
      if (!restForTool[0]) throw new Error('manage attend une action : list, archive ou restore.');
      args.action = restForTool[0];
      if (restForTool[1]) args.file_id = restForTool[1];
      return showResult(await callTool(tool, args), args);
    case 'gallery':
      if (restForTool[0]) args.name = restForTool[0];
      return showResult(await callTool(tool, args), args);
    case 'catalog':
      return showCatalog(await callTool(tool, restForTool[0] ? { section: restForTool[0] } : {}), args, restForTool[0]);
    case 'options':
      return showOptions(await callTool(tool, restForTool[0] ? { path: restForTool[0] } : {}), args);
    default:
      throw new Error(`Commande non implémentée : ${command}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0] || 'help';
  const { args, positionals } = parseFlags(argv.slice(1));
  await runCommand(command, args, positionals);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`Erreur Galaxie Studio : ${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { USAGE, parseFlags, applyAssignments, runCommand, TOOL_NAMES };
