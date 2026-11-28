'use strict';

/**
 * Catalogue et exécution des outils MCP de Galaxie Studio.
 * Le serveur stdio et la CLI partagent exactement ce module : une seule
 * source de vérité pour les schémas, les descriptions et le dispatch.
 */

const path = require('node:path');
const { catalog, deepClone, normalizeOptions, recipeOf, DEFAULTS } = require('./options');
const { renderImage, renderVariations, buildMetadata } = require('./render');
const { PRESETS, PRESET_IDS } = require('./presets');
const { makeRng, randomSeed } = require('./rng');
const { encodeAPNG } = require('./png');
const {
  ACTIONS,
  contactSheet,
  exportGallery,
  listOutputs,
  manageOutputs,
  outputDirectory,
  recordOutputs,
  writeOutput,
} = require('./gallery');
const {
  bortleInfo,
  exposureTips,
  parseDateInput,
  visibilityReport,
} = require('./astronomy');
const { CONSTELLATIONS, constellationCenter, getConstellation } = require('./constellations');
const { SKY_PALETTES, MILKY_WAY_PALETTES, AURORA_PALETTES, LANDSCAPE_TYPES } = require('./color');

/* --------------------------------- utilitaires --------------------------------- */

const obj = (description, extra = {}) => ({ type: 'object', description, ...extra });
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const num = (description, extra = {}) => ({ type: 'number', description, ...extra });
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const bool = (description, extra = {}) => ({ type: 'boolean', description, ...extra });
const arr = (items, description, extra = {}) => ({ type: 'array', description, items, ...extra });
// Un `type` à côté d’un `anyOf` rendrait les nombres illégaux : on déclare
// uniquement l’union pour les graines, l’anticrénelage et les constellations.
const flexible = (description, types) => ({ anyOf: types.map((type) => ({ type })), description });

const OPTION_OBJECT = obj(
  'Surcharges imbriquées : palette, sky, stars, milkyWay, camera, constellations, moon, planets, ' +
  'meteors, aurora, clouds, landscape, props, post, labels, frame, output… ' +
  'Exemple : {"milkyWay":{"intensity":1.4},"landscape":{"type":"lac"}}.',
  { additionalProperties: true, default: {} },
);

const SAVE_PROPS = {
  save: bool('Enregistrer le fichier dans output/ (ou GALAXIE_OUTPUT_DIR).', { default: true }),
  output_dir: str('Dossier de sortie. Défaut : ./output ou GALAXIE_OUTPUT_DIR.'),
  name: str('Nom lisible utilisé dans le nom de fichier.'),
  inline: bool('Joindre le PNG au résultat MCP comme contenu image (base64).', { default: false }),
};

function resultText(text, structuredContent, extraContent = []) {
  return {
    content: [{ type: 'text', text }, ...extraContent],
    structuredContent,
    isError: false,
  };
}

function errorResult(error) {
  const message = error && error.message ? error.message : String(error);
  return {
    content: [{ type: 'text', text: `Erreur Galaxie Studio : ${message}` }],
    structuredContent: { error: message },
    isError: true,
  };
}

function imageContent(buffer) {
  return { type: 'image', data: buffer.toString('base64'), mimeType: 'image/png' };
}

function integerArg(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('Un entier était attendu.');
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) throw new Error(`Valeur hors limites : ${min} à ${max}.`);
  return rounded;
}

function numberArg(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('Un nombre était attendu.');
  if (n < min || n > max) throw new Error(`Valeur hors limites : ${min} à ${max}.`);
  return n;
}

function boolArg(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1) return true;
  if (value === 'false' || value === 0) return false;
  throw new Error('Un booléen était attendu.');
}

/**
 * Les raccourcis du dessus de l'outil écrasent toujours `options`, afin qu'un
 * appel `preset` + `options` reste prévisible.
 */
function buildOptions(args = {}) {
  const out = deepClone(args.options || {});
  const shortcuts = [
    'preset', 'seed', 'resolution', 'aspect', 'width', 'height', 'date',
    'latitude', 'longitude', 'timezone', 'bortle', 'style', 'supersample',
  ];
  for (const key of shortcuts) if (args[key] !== undefined && args[key] !== null) out[key] = args[key];
  return out;
}

function savePNG(buffer, args, tool, seed, name) {
  if (!boolArg(args.save, true)) return undefined;
  const target = writeOutput(buffer, name || tool, {
    outputDir: args.output_dir,
    seed,
    format: 'png',
    extension: 'png',
  });
  const record = recordOutputs(outputDirectory(args.output_dir), tool, [target]);
  return { path: target, ...(record ? { records: record } : {}) };
}

function savedInfo(saved) {
  if (!saved) return null;
  return {
    path: saved.path,
    output_dir: saved.records ? saved.records.output_dir : undefined,
    files: saved.records ? saved.records.files : [{ path: saved.path }],
  };
}

function stringifyRecipe(value) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { throw new Error('Recette JSON invalide.'); }
  }
  if (value && typeof value === 'object') return deepClone(value);
  throw new Error('recipe doit être un objet ou une chaîne JSON.');
}

function resolveFileIds(fileIds, outputDir) {
  if (!Array.isArray(fileIds) || !fileIds.length) return [];
  const known = new Map(listOutputs(outputDir, { limit: 100 }).files.map((f) => [f.file_id, f]));
  return fileIds.map((id) => {
    const found = known.get(String(id));
    if (!found) throw new Error(`file_id inconnu : ${id}`);
    return found.path;
  });
}

/* ------------------------------ catalogue d'outils ------------------------------ */

const TOOLS = [
  {
    name: 'generate_night',
    description: 'Génère une image de nuit étoilée. Presets, Voie lactée, aurores, Lune, planètes, météores, constellation, paysage et post-traitement sont entièrement configurables. Rendu déterministe par seed.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: str('Preset artistique (ex. lac-voie-lactee, nuit-boreale, perseides). Tolère accents et casse.'),
        seed: flexible('Graine reproductible (nombre ou texte).', ['string', 'number']),
        resolution: str('preview, hd, 2k, 4k ou custom.', { enum: ['preview', 'hd', '2k', '4k', 'custom'] }),
        aspect: str('Format : 16:9, 9:16, 1:1, 4:5, 3:2, 2:3, 21:9, 2:1, 5:4, 4:3.'),
        width: int('Largeur exacte (nécessite resolution=custom ou écrase la largeur calculée).', { minimum: 64, maximum: 7680 }),
        height: int('Hauteur exacte.', { minimum: 64, maximum: 7680 }),
        date: str('Date/heure d’observation ISO. Définit Lune, planètes et saison.'),
        latitude: num('Latitude d’observation.', { minimum: -89.9, maximum: 89.9 }),
        longitude: num('Longitude d’observation.', { minimum: -180, maximum: 180 }),
        timezone: num('Décalage UTC en heures.', { minimum: -12, maximum: 14 }),
        bortle: int('Qualité du ciel, échelle de Bortle 1 à 9.', { minimum: 1, maximum: 9 }),
        style: str('Style de rendu.', { enum: ['photo', 'peinture', 'affiche', 'minimal', 'science-fiction', 'argentique', 'aquarelle'] }),
        supersample: flexible('Anticrénelage : auto, 1, 2 ou 3.', ['string', 'number']),
        options: OPTION_OBJECT,
        format: str('Format du fichier.', { enum: ['png', 'apng'], default: 'png' }),
        metadata: bool('Écrire les métadonnées PNG (graine, preset et recette JSON).', { default: true }),
        ...SAVE_PROPS,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'generate_variations',
    description: 'Rend plusieurs variantes côte à côte dans une seule planche PNG. Pratique pour comparer des grains, des palettes ou des paysages. Jusqu’à 12 variantes.',
    inputSchema: {
      type: 'object',
      properties: {
        ...buildCommonProps('La base commune à toutes les variantes.'),
        count: int('Nombre de variantes quand `variations` est absent (2 à 12).', { minimum: 1, maximum: 12, default: 4 }),
        variations: arr(OPTION_OBJECT, 'Liste explicite de surcharges, une par variante (12 maximum).', { maxItems: 12 }),
        columns: int('Colonnes de la planche. Défaut : racine carrée du nombre de variantes.', { minimum: 1, maximum: 12 }),
        gap: int('Espacement en pixels entre vignettes.', { minimum: 0, maximum: 64, default: 8 }),
        ...SAVE_PROPS,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_timelapse',
    description: 'Crée une animation APNG : la nuit avance par pas de temps, la Lune et les étoiles bougent, la graine reste fixe pour éviter le scintillement aléatoire.',
    inputSchema: {
      type: 'object',
      properties: {
        ...buildCommonProps('Options de la première image.'),
        frames: int('Nombre d’images (2 à 60).', { minimum: 2, maximum: 60, default: 12 }),
        stepMs: int('Pas de temps entre deux images, en millisecondes (défaut : 1 heure).'),
        delayMs: int('Durée d’affichage de chaque image.', { minimum: 10, maximum: 60000, default: 120 }),
        loops: int('Nombre de boucles APNG, 0 = infinie.', { minimum: 0, maximum: 1000, default: 0 }),
        metadata: bool('Écrire les métadonnées PNG.', { default: true }),
        ...SAVE_PROPS,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_contact_sheet',
    description: 'Assemble des PNG déjà générés en une planche de contact légendée (nom et seed).',
    inputSchema: {
      type: 'object',
      properties: {
        files: arr(str('Chemin absolu ou relatif d’un PNG.'), 'Fichiers PNG à assembler.'),
        file_ids: arr(str('Identifiant renvoyé par list_outputs.'), 'Alternative aux chemins, dans le même dossier de sortie.'),
        output_dir: str('Dossier contenant les fichiers et/ou les identifiants.'),
        columns: int('Nombre de colonnes.', { minimum: 1, maximum: 20 }),
        tileWidth: int('Largeur max d’une vignette.', { minimum: 80, maximum: 2400, default: 420 }),
        tileHeight: int('Hauteur max d’une vignette.', { minimum: 60, maximum: 1800 }),
        gap: int('Espacement entre vignettes.', { minimum: 0, maximum: 64, default: 12 }),
        background: str('Couleur de fond hexadécimale.', { default: '#0a0c14' }),
        labels: bool('Afficher les légendes.', { default: true }),
        name: str('Nom du fichier de la planche.'),
        save: bool('Enregistrer la planche.', { default: true }),
        inline: bool('Joindre la planche au résultat MCP.', { default: false }),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_catalog',
    description: 'Liste les presets, palettes, paysages, accessoires, formats, résolutions, styles, cibles astronomiques, valeurs par défaut et limites. Optionnellement une seule section.',
    inputSchema: {
      type: 'object',
      properties: {
        section: str('Section à renvoyer (voir les sections du catalogue). Sans valeur, tout est renvoyé.'),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'random_night',
    description: 'Tire une nuit au hasard de manière reproductible : preset, palette, paysage, Lune, météores et aurores.',
    inputSchema: {
      type: 'object',
      properties: {
        seed: flexible('Graine du tirage et du rendu.', ['string', 'number']),
        theme: str('Mot-clé pour orienter le tirage (lac, aurore, désert, orion…).'),
        tags: arr(str('Tag de preset, par exemple "classique" ou "montagnes".'), 'Filtre de presets.'),
        resolution: str('Résolution de sortie.', { enum: ['preview', 'hd', '2k', '4k', 'custom'] }),
        aspect: str('Format de sortie.'),
        options: OPTION_OBJECT,
        ...SAVE_PROPS,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'inspect_sky',
    description: 'Calcule les éphémérides réelles pour une date et un lieu : crépuscules, nuit astronomique, phase et position de la Lune, planètes, cœur de la Voie lactée, constellations, Bortle et exposition conseillée.',
    inputSchema: {
      type: 'object',
      properties: {
        date: str('Date/heure ISO, ou date locale AAAA-MM-JJ. Défaut : maintenant.'),
        latitude: num('Latitude.', { default: 44.5, minimum: -89.9, maximum: 89.9 }),
        longitude: num('Longitude.', { default: 6.5, minimum: -180, maximum: 180 }),
        timezone: num('Décalage UTC en heures.', { default: 1, minimum: -12, maximum: 14 }),
        constellations: {
          anyOf: [arr(str('Identifiant ou nom de constellation.')), str('Liste séparée par des virgules.')],
          description: 'Constellations à vérifier.',
        },
        bortle: int('Échelle de Bortle.', { minimum: 1, maximum: 9 }),
        focalLength: num('Focale en mm pour la règle d’exposition.', { default: 24 }),
        cropFactor: num('Facteur de crop.', { default: 1 }),
        aperture: num('Ouverture pour les conseils d’exposition.', { default: 2.8 }),
        iso: int('ISO pour les conseils d’exposition.', { default: 3200 }),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'render_recipe',
    description: 'Rejoue une recette complète, notamment la chaîne `Recipe` stockée dans les métadonnées d’un PNG Galaxie Studio.',
    inputSchema: {
      type: 'object',
      properties: {
        recipe: { ...OPTION_OBJECT, description: 'Objet de recette ou chaîne JSON extraite des métadonnées.' },
        seed: flexible('Remplace la graine de la recette.', ['string', 'number']),
        resolution: str('Remplace la résolution.', { enum: ['preview', 'hd', '2k', '4k', 'custom'] }),
        aspect: str('Remplace le format.'),
        format: str('Format de sortie.', { enum: ['png', 'apng'] }),
        metadata: bool('Écrire les métadonnées.', { default: true }),
        ...SAVE_PROPS,
      },
      required: ['recipe'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_outputs',
    description: 'Liste les images générées avec leurs file_id, leur état (actif/archivé), l’outil d’origine et la date.',
    inputSchema: {
      type: 'object',
      properties: {
        output_dir: str('Dossier de sortie à interroger.'),
        offset: int('Premier résultat.', { minimum: 0, default: 0 }),
        limit: int('Nombre maximum de résultats (1 à 100).', { minimum: 1, maximum: 100, default: 30 }),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'manage_outputs',
    description: 'Liste, archive ou restaure une sortie à partir de son file_id. Les fichiers archivés restent dans .galaxie-outputs/archive.',
    inputSchema: {
      type: 'object',
      properties: {
        action: str('Action à effectuer.', { enum: ACTIONS }),
        file_id: str('Identifiant renvoyé par list_outputs. Inutile pour action=list.'),
        output_dir: str('Dossier de sortie.'),
        offset: int('Premier résultat pour action=list.', { minimum: 0, default: 0 }),
        limit: int('Nombre maximum pour action=list.', { minimum: 1, maximum: 100, default: 30 }),
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'export_gallery_html',
    description: 'Crée une galerie HTML autonome, sans JavaScript ni ressource externe, à partir des images du dossier de sortie.',
    inputSchema: {
      type: 'object',
      properties: {
        files: arr(str('Chemin d’un PNG.'), 'Fichiers à inclure. Par défaut : toutes les sorties actives.'),
        file_ids: arr(str('file_id renvoyé par list_outputs.'), 'Sélection par identifiants.'),
        output_dir: str('Dossier contenant les images et la galerie.'),
        title: str('Titre de la page.'),
        name: str('Nom du fichier HTML.', { default: 'galerie' }),
        overwrite: bool('Remplacer une galerie du même nom.', { default: false }),
        include_html: bool('Renvoyer le HTML dans structuredContent.', { default: false }),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'describe_options',
    description: 'Explique les options disponibles, leur type, leur valeur par défaut et les valeurs autorisées. Filtrer par préfixe, par exemple "milkyWay" ou "post.bloom".',
    inputSchema: {
      type: 'object',
      properties: {
        path: str('Préfixe ou chemin exact d’option (facultatif).'),
      },
      additionalProperties: false,
    },
  },
];

/** Propriétés communes partagées par les outils de génération multiple. */
function buildCommonProps(description = 'Options de base.') {
  return {
    preset: str(`Preset appliqué à ${description}`),
    seed: flexible('Graine reproductible.', ['string', 'number']),
    resolution: str('Résolution.', { enum: ['preview', 'hd', '2k', '4k', 'custom'] }),
    aspect: str('Format.'),
    width: int('Largeur exacte.', { minimum: 64, maximum: 7680 }),
    height: int('Hauteur exacte.', { minimum: 64, maximum: 7680 }),
    date: str('Date/heure d’observation ISO.'),
    latitude: num('Latitude.', { minimum: -89.9, maximum: 89.9 }),
    longitude: num('Longitude.', { minimum: -180, maximum: 180 }),
    timezone: num('Décalage UTC en heures.', { minimum: -12, maximum: 14 }),
    bortle: int('Échelle de Bortle 1 à 9.', { minimum: 1, maximum: 9 }),
    style: str('Style de rendu.'),
    options: OPTION_OBJECT,
  };
}

/* --------------------------------- implémentations --------------------------------- */

function runGenerateNight(args) {
  const input = buildOptions(args);
  const metadata = boolArg(args.metadata, true);
  const format = args.format || (input.output && input.output.format) || 'png';
  const rendered = renderImage(input, { metadata, format });
  const saved = savePNG(rendered.png, args, 'generate_night', rendered.options.seed,
    args.name || `${rendered.options.presetId || 'nuit'}-${rendered.options.seed}`);
  const text = [
    `Nuit générée : ${rendered.width}×${rendered.height}, graine ${rendered.options.seed}, preset ${rendered.options.presetId || 'personnalisé'}.`,
    saved ? `Fichier : ${saved.path}` : 'Fichier non enregistré (save=false).',
  ].join('\n');
  const extra = boolArg(args.inline, false) ? [imageContent(rendered.png)] : [];
  return resultText(text, {
    width: rendered.width,
    height: rendered.height,
    seed: rendered.options.seed,
    preset: rendered.options.presetId,
    format: rendered.format,
    recipe: recipeOf(rendered.options),
    metadata: rendered.meta,
    saved: savedInfo(saved),
  }, extra);
}

function runGenerateVariations(args) {
  const base = buildOptions(args);
  const normalized = normalizeOptions(base);
  const max = catalog().limits.maxVariations;
  let list;
  if (args.variations !== undefined) {
    if (!Array.isArray(args.variations) || !args.variations.length) throw new Error('variations doit être une liste non vide.');
    if (args.variations.length > max) throw new Error(`${max} variantes maximum.`);
    list = args.variations.map((entry) => ({ ...base, ...(entry || {}) }));
  } else {
    const count = integerArg(args.count, 4, 1, max);
    const origin = normalized.seed;
    list = Array.from({ length: count }, (_, i) => ({
      ...base,
      seed: typeof origin === 'number' ? origin + i : `${origin}-${i + 1}`,
    }));
  }
  const columns = integerArg(args.columns, Math.ceil(Math.sqrt(list.length)), 1, list.length);
  const gap = integerArg(args.gap, 8, 0, 64);
  const rendered = renderVariations(list, list.length, { columns, gap });
  const saved = savePNG(rendered.png, args, 'generate_variations', normalized.seed,
    args.name || `variations-${list.length}-${normalized.seed}`);
  const text = `${list.length} variantes (${rendered.width}×${rendered.height}), ${columns} colonnes.\n` +
    (saved ? `Fichier : ${saved.path}` : 'Fichier non enregistré (save=false).');
  const extra = boolArg(args.inline, false) ? [imageContent(rendered.png)] : [];
  return resultText(text, {
    count: rendered.tiles.length,
    width: rendered.width,
    height: rendered.height,
    columns,
    gap,
    tiles: rendered.tiles,
    seeds: rendered.tiles.map((tile) => tile.seed),
    saved: savedInfo(saved),
  }, extra);
}

function runCreateTimelapse(args) {
  const base = buildOptions(args);
  const frames = integerArg(args.frames, 12, 2, catalog().limits.maxTimelapseFrames);
  const stepMs = numberArg(args.stepMs, 3600000, -31536000000, 31536000000);
  const delayMs = integerArg(args.delayMs, 120, 10, 60000);
  const loops = integerArg(args.loops, 0, 0, 1000);
  const metadata = boolArg(args.metadata, true);
  const start = parseDateInput(base.date || args.date, base.timezone).getTime();
  const fixed = normalizeOptions(base);
  const renderedFrames = [];
  let first;
  for (let i = 0; i < frames; i += 1) {
    const frame = renderImage({ ...base, date: new Date(start + i * stepMs), seed: fixed.seed },
      { metadata, format: 'png' });
    if (!first) first = frame;
    renderedFrames.push({ rgb: frame.rgb, delayMs });
  }
  const textChunks = metadata
    ? { ...buildMetadata(first.options, first.scene), Frames: String(frames), FrameDelayMs: String(delayMs), StepMs: String(stepMs) }
    : undefined;
  const png = encodeAPNG(first.width, first.height, renderedFrames, {
    text: textChunks,
    loops,
    level: first.options.output.quality,
  });
  const saved = savePNG(png, args, 'create_timelapse', fixed.seed,
    args.name || `timelapse-${frames}-${fixed.seed}`);
  const text = `Animation APNG : ${frames} images de ${first.width}×${first.height}, pas de ${stepMs} ms.\n` +
    (saved ? `Fichier : ${saved.path}` : 'Fichier non enregistré (save=false).');
  const extra = boolArg(args.inline, false) ? [imageContent(png)] : [];
  return resultText(text, {
    frames,
    width: first.width,
    height: first.height,
    delayMs,
    stepMs,
    loops,
    seed: fixed.seed,
    saved: savedInfo(saved),
  }, extra);
}

function runCreateContactSheet(args) {
  const outputDir = outputDirectory(args.output_dir);
  const files = Array.isArray(args.files) && args.files.length
    ? args.files.map((file) => path.resolve(String(file)))
    : resolveFileIds(args.file_ids, outputDir);
  if (!files.length) throw new Error('Fournis files ou file_ids.');
  const sheet = contactSheet(files, {
    columns: args.columns,
    tileWidth: args.tileWidth,
    tileHeight: args.tileHeight,
    gap: args.gap,
    background: args.background,
    labels: boolArg(args.labels, true),
  });
  const saved = savePNG(sheet.png, args, 'create_contact_sheet', undefined,
    args.name || 'planche-de-contact');
  const text = `Planche de contact : ${files.length} images, ${sheet.width}×${sheet.height}.\n` +
    (saved ? `Fichier : ${saved.path}` : 'Fichier non enregistré (save=false).');
  const extra = boolArg(args.inline, false) ? [imageContent(sheet.png)] : [];
  return resultText(text, {
    width: sheet.width,
    height: sheet.height,
    count: sheet.entries.length,
    entries: sheet.entries.map(({ file, name, error, seed }) => ({ file, name, seed, ...(error ? { error } : {}) })),
    saved: savedInfo(saved),
  }, extra);
}

function runListCatalog(args) {
  const data = catalog();
  const sections = Object.keys(data);
  if (args.section !== undefined) {
    if (!sections.includes(args.section)) {
      throw new Error(`Section inconnue : ${args.section}. Sections : ${sections.join(', ')}.`);
    }
    return resultText(
      `Catalogue — ${args.section}.`,
      { section: args.section, [args.section]: data[args.section] },
    );
  }
  return resultText(
    `Catalogue complet : ${sections.length} sections, ${data.presets.length} presets.`,
    { sections, catalog: data },
  );
}

function runRandomNight(args) {
  const seed = args.seed === undefined || args.seed === null ? randomSeed() : args.seed;
  const rng = makeRng(seed);
  const tags = Array.isArray(args.tags) ? args.tags.map((t) => String(t).toLowerCase()) : [];
  const theme = String(args.theme || '').toLowerCase();
  let pool = PRESET_IDS.slice();
  if (tags.length) pool = pool.filter((id) => (PRESETS[id].tags || []).some((tag) => tags.includes(tag.toLowerCase())));
  if (theme) {
    const themed = pool.filter((id) => {
      const p = PRESETS[id];
      return `${id} ${p.label} ${p.description} ${(p.tags || []).join(' ')}`.toLowerCase().includes(theme);
    });
    if (themed.length) pool = themed;
  }
  if (!pool.length) throw new Error('Aucun preset ne correspond à ces critères.');
  const preset = rng.pick(pool);
  const palette = rng.pick(Object.keys(SKY_PALETTES));
  const landscape = rng.pick(Object.keys(LANDSCAPE_TYPES));
  const milkyPalette = rng.pick(Object.keys(MILKY_WAY_PALETTES));
  const extras = {
    palette,
    milkyWay: { palette: milkyPalette, intensity: Math.round(rng.range(0.6, 1.5) * 100) / 100 },
    landscape: { type: landscape },
    stars: { density: Math.round(rng.range(0.7, 1.5) * 100) / 100 },
    moon: { enabled: rng.chance(0.45), phase: rng.pick(['auto', 'nouvelle', 'croissant', 'pleine']) },
    meteors: { count: rng.int(0, 8), shower: rng.pick(['auto', 'perseides', 'geminides', 'leonides', 'orionides']) },
    aurora: { enabled: rng.chance(0.25), intensity: Math.round(rng.range(0.5, 1.4) * 100) / 100 },
  };
  const input = {
    ...extras,
    ...buildOptions(args),
    seed,
    preset,
  };
  const rendered = renderImage(input, { metadata: true });
  const saved = savePNG(rendered.png, args, 'random_night', rendered.options.seed,
    args.name || `hasard-${rendered.options.presetId}-${rendered.options.seed}`);
  const text = `Nuit aléatoire : ${rendered.options.presetId} (graine ${rendered.options.seed}).\n` +
    (saved ? `Fichier : ${saved.path}` : 'Fichier non enregistré (save=false).');
  const extra = boolArg(args.inline, false) ? [imageContent(rendered.png)] : [];
  return resultText(text, {
    preset: rendered.options.presetId,
    seed: rendered.options.seed,
    width: rendered.width,
    height: rendered.height,
    roll: { palette, landscape, milkyPalette, meteors: extras.meteors.count, aurora: extras.aurora.enabled },
    recipe: recipeOf(rendered.options),
    saved: savedInfo(saved),
  }, extra);
}

function runInspectSky(args) {
  const latitude = numberArg(args.latitude, 44.5, -89.9, 89.9);
  const longitude = numberArg(args.longitude, 6.5, -180, 180);
  const timezone = numberArg(args.timezone, 1, -12, 14);
  const date = parseDateInput(args.date, timezone);
  let constellations = [];
  if (typeof args.constellations === 'string') {
    constellations = args.constellations.split(',').map((s) => s.trim()).filter(Boolean);
  } else if (Array.isArray(args.constellations)) {
    constellations = args.constellations.map((c) => String(c).trim()).filter(Boolean);
  }
  const selected = constellations.map((id) => {
    const found = getConstellation(id) || CONSTELLATIONS.find((c) => c.name.toLowerCase() === id.toLowerCase());
    if (!found) throw new Error(`Constellation inconnue : ${id}`);
    return { name: found.name, ra: constellationRA(found), dec: constellationDec(found) };
  });
  const report = visibilityReport(date, latitude, longitude, timezone, selected);
  const bortle = args.bortle === undefined ? undefined : bortleInfo(args.bortle);
  const exposure = exposureTips(args.focalLength, args.cropFactor, args.aperture, args.iso);
  const text = `${report.date} — ${report.twilight}. Lune ${report.moon.name} (${Math.round(report.moon.illumination * 100)} %), ` +
    `cœur de la Voie lactée ${report.milkyWayCore.visible ? 'visible' : 'sous l’horizon'}.`;
  return resultText(text, {
    ...report,
    ...(bortle ? { bortle } : {}),
    exposure,
    constellationsAvailable: CONSTELLATIONS.map(({ id, name }) => ({ id, name })),
  });
}

function constellationRA(c) {
  if (typeof c.ra === 'number') return c.ra;
  return constellationCenter(c).ra;
}

function constellationDec(c) {
  if (typeof c.dec === 'number') return c.dec;
  return constellationCenter(c).dec;
}

function runRenderRecipe(args) {
  const recipe = stringifyRecipe(args.recipe);
  const input = recipe;
  if (args.seed !== undefined && args.seed !== null) input.seed = args.seed;
  if (args.resolution !== undefined) input.resolution = args.resolution;
  if (args.aspect !== undefined) input.aspect = args.aspect;
  const format = args.format || input.output?.format || 'png';
  const rendered = renderImage(input, { metadata: boolArg(args.metadata, true), format });
  const saved = savePNG(rendered.png, args, 'render_recipe', rendered.options.seed,
    args.name || `recette-${rendered.options.seed}`);
  const text = `Recette rejouée : ${rendered.width}×${rendered.height}, graine ${rendered.options.seed}.\n` +
    (saved ? `Fichier : ${saved.path}` : 'Fichier non enregistré (save=false).');
  const extra = boolArg(args.inline, false) ? [imageContent(rendered.png)] : [];
  return resultText(text, {
    width: rendered.width,
    height: rendered.height,
    seed: rendered.options.seed,
    preset: rendered.options.presetId,
    recipe: recipeOf(rendered.options),
    saved: savedInfo(saved),
  }, extra);
}

function runListOutputs(args) {
  const result = listOutputs(outputDirectory(args.output_dir), {
    offset: integerArg(args.offset, 0, 0, 1000000),
    limit: integerArg(args.limit, 30, 1, 100),
  });
  const text = `${result.total} sortie(s), ${result.files.length} affichée(s) dans ${result.output_dir}.`;
  return resultText(text, result);
}

function runManageOutputs(args) {
  const outputDir = outputDirectory(args.output_dir);
  const payload = {
    action: args.action,
    file_id: args.file_id,
    offset: args.offset,
    limit: args.limit,
  };
  if (args.action === 'list') {
    payload.offset = integerArg(args.offset, 0, 0, 1000000);
    payload.limit = integerArg(args.limit, 30, 1, 100);
  }
  const result = manageOutputs(outputDir, payload);
  return resultText(`${args.action} terminé.`, result);
}

function runExportGallery(args) {
  const outputDir = outputDirectory(args.output_dir);
  let files = Array.isArray(args.files) && args.files.length
    ? args.files.map((f) => path.resolve(String(f)))
    : resolveFileIds(args.file_ids, outputDir);
  if (!files.length) {
    files = listOutputs(outputDir, { limit: 100 }).files
      .filter((f) => f.state === 'active')
      .map((f) => f.path);
  }
  if (!files.length) throw new Error('Aucune image active à exporter.');
  const result = exportGallery(files, {
    outputDir,
    name: args.name || 'galerie',
    title: args.title,
    overwrite: boolArg(args.overwrite, false),
  });
  const structured = { path: result.path, count: result.count, output_dir: outputDir };
  if (boolArg(args.include_html, false)) structured.html = result.html;
  return resultText(`Galerie HTML : ${result.count} image(s), ${result.path}`, structured);
}

const OPTION_NOTES = {
  preset: 'Preset de composition ; toutes ses options restent surchargeables.',
  seed: 'Même graine + mêmes options = même image, sur toute plateforme.',
  resolution: 'preview (960 px), hd (1600), 2k, 4k ou custom avec width/height.',
  aspect: 'Ratio de l’image ; 9:16 pour smartphone, 21:9 pour cinéma.',
  width: 'Largeur en pixels ; > 12 mégapixels, le rendu est refusé.',
  height: 'Hauteur en pixels.',
  supersample: 'Rendu interne à 2× ou 3× puis réduction : plus net mais plus lent.',
  date: 'Date d’observation ISO : pilote Lune, planètes et saison.',
  latitude: 'Latitude en degrés (-89,9 à 89,9).',
  longitude: 'Longitude en degrés (-180 à 180).',
  timezone: 'Décalage UTC en heures.',
  bortle: 'Pollution lumineuse : 1 = désert noir, 9 = centre-ville.',
  style: 'photo, peinture, affiche, minimal, science-fiction, argentique, aquarelle.',
  palette: 'Palette du ciel.',
  sky: 'Dégradé, airglow, pollution lumineuse et lueur d’horizon.',
  stars: 'Densité, éclat, couleur, spikes, magnitude limite et halo.',
  milkyWay: 'Intensité, palette, largeur, noyau, poussière, orientation et nébuleuses.',
  camera: 'Visée : cible astronomique ou RA/Dec, champ (fov), rotation, projection.',
  constellations: 'Tracé des figures, étiquettes, couleur et halo.',
  moon: 'Lune : phase, taille, position, earthshine, halo et couleur.',
  planets: 'Planètes réelles et éventuelle géante stylisée (avec anneaux).',
  meteors: 'Pluie, nombre, angle et intensité des météores.',
  satellites: 'Traînées de satellites.',
  aurora: 'Aurores : intensité, palette, hauteur et rideaux.',
  clouds: 'Nuages : quantité, opacité, hauteur et couleur.',
  landscape: 'Type de paysage, horizon, couches, brume, eau et reflets.',
  props: 'Accessoires : tente, sapins, cabane, observatoire, ruines, phare…',
  post: 'Exposition, contraste, temperature, bloom, halation, grain, vignette, tonemap.',
  labels: 'Titre, sous-titre, signature, couleur et position.',
  frame: 'Cadre : épaisseur relative et couleur.',
  output: 'Format PNG/APNG et niveau de compression.',
  metadata: 'Écrit la recette complète dans les métadonnées PNG.',
};

function flattenDefaults(value, prefix = '', out = {}) {
  if (Array.isArray(value)) {
    out[prefix] = { type: 'array', default: deepClone(value) };
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const next = prefix ? `${prefix}.${key}` : key;
      if (child && typeof child === 'object') flattenDefaults(child, next, out);
      else out[next] = { type: child === null ? 'null' : typeof child, default: child };
    }
    return out;
  }
  out[prefix] = { type: value === null ? 'null' : typeof value, default: value };
  return out;
}

function runDescribeOptions(args) {
  const data = catalog();
  const all = flattenDefaults(DEFAULTS);
  const enums = {
    palette: Object.keys(SKY_PALETTES),
    resolution: data.resolutions.map((v) => v.id),
    aspect: data.aspects.map((v) => v.id),
    style: data.styles.map((v) => v.id),
    'milkyWay.palette': Object.keys(MILKY_WAY_PALETTES),
    'milkyWay.align': ['horizontale', 'verticale', 'diagonale', 'aucune'],
    'aurora.palette': Object.keys(AURORA_PALETTES),
    'landscape.type': data.landscapes.map((v) => v.id),
    'post.tonemap': ['reinhard', 'aces', 'filmique'],
    'labels.position': ['bas-gauche', 'bas-droite', 'haut-gauche', 'haut-droite', 'centre'],
    'output.format': ['png', 'apng'],
    'camera.projection': ['gnomonique', 'stereographique'],
    'camera.target': data.targets.map((v) => v.id),
    'meteors.shower': data.meteorShowers.map((v) => v.id),
    'supersample': ['auto', 1, 2, 3],
  };
  for (const [key, entry] of Object.entries(all)) if (enums[key]) entry.enum = enums[key];
  const filter = typeof args.path === 'string' ? args.path.trim() : '';
  const selected = Object.entries(all).filter(([key]) => !filter || key === filter || key.startsWith(`${filter}.`) || filter.startsWith(`${key}.`));
  if (!selected.length) throw new Error(`Option inconnue : ${filter}`);
  const options = {};
  for (const [key, value] of selected) {
    const noteKey = filter ? key.split('.')[0] : (key.includes('.') ? key.split('.')[0] : key);
    options[key] = { ...value, ...(OPTION_NOTES[noteKey] ? { description: OPTION_NOTES[noteKey] } : {}) };
  }
  return resultText(
    filter ? `${selected.length} option(s) pour « ${filter} ».`
      : `${selected.length} options documentées. Utilise path pour filtrer, ex. "milkyWay.intensity".`,
    { filter: filter || null, count: selected.length, options, catalogSections: Object.keys(data) },
  );
}

const IMPLEMENTATIONS = {
  generate_night: runGenerateNight,
  generate_variations: runGenerateVariations,
  create_timelapse: runCreateTimelapse,
  create_contact_sheet: runCreateContactSheet,
  list_catalog: runListCatalog,
  random_night: runRandomNight,
  inspect_sky: runInspectSky,
  render_recipe: runRenderRecipe,
  list_outputs: runListOutputs,
  manage_outputs: runManageOutputs,
  export_gallery_html: runExportGallery,
  describe_options: runDescribeOptions,
};

for (const tool of TOOLS) {
  if (!IMPLEMENTATIONS[tool.name]) throw new Error(`Outil sans implémentation : ${tool.name}`);
}

async function callTool(name, args = {}) {
  const run = IMPLEMENTATIONS[name];
  if (!run) return errorResult(new Error(`Outil inconnu : ${name}`));
  try {
    return await run(args && typeof args === 'object' ? args : {});
  } catch (error) {
    return errorResult(error);
  }
}

module.exports = { TOOLS, callTool, resultText, errorResult };
