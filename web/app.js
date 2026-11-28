'use strict';

/* Interface du studio : un formulaire généré depuis les schémas MCP. */

const state = {
  catalog: null,
  options: {},
  tools: [],
  tool: 'generate_night',
  busy: false,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const TOOL_TITLES = {
  generate_night: ['Générer une nuit', 'Composez une image complète, graine par graine.'],
  generate_variations: ['Planche de variantes', 'Plusieurs graines d’une même recette, côte à côte.'],
  create_timelapse: ['Animation APNG', 'Fait évoluer le ciel au fil du temps (Lune, saison, aurores).'],
  random_night: ['Nuit aléatoire', 'Tire un preset et des options, avec une graine reproductible.'],
  inspect_sky: ['Inspecter le ciel', 'Éphémérides, visibilité et exposition pour une date et un lieu.'],
  render_recipe: ['Rejouer une recette', 'Reproduit exactement une image à partir de sa recette JSON.'],
};

const PLACEHOLDERS = {
  preset: 'lac-voie-lactee',
  seed: '42',
  date: '2026-08-12T22:30:00',
  name: 'mon-image',
  recipe: '{"preset":"orion","seed":7}',
  options: '{"milkyWay":{"intensity":1.4}}',
  variations: '[{"seed":1},{"seed":2}]',
  theme: 'orion',
  tags: 'orion,voie-lactee',
};

const HINTS = {
  seed: 'Même graine + mêmes options = même image.',
  options: 'Surcharges imbriquées. Les raccourcis du formulaire écrasent ces clés.',
  resolution: 'preview = 960 px, hd = 1600 px, puis 2k / 4k.',
  aspect: '9:16 pour smartphone, 21:9 pour cinéma.',
  bortle: '1 = désert noir, 9 = centre-ville.',
  frames: '2 à 60 images.',
  stepMs: 'Pas de temps entre deux images, en millisecondes.',
};

function setStatus(message, kind = '') {
  const el = $('#status');
  el.textContent = message;
  el.className = `status ${kind}`;
}

let toastTimer;
function toast(message, error = false) {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast show ${error ? 'error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 4200);
}

async function getJSON(url, init) {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || (body && body.isError)) {
    throw new Error(body.error || (body.content && body.content[0] && body.content[0].text) || `HTTP ${res.status}`);
  }
  return body;
}

function schemaType(prop) {
  if (prop.anyOf) return prop.anyOf.map((x) => x.type).join('|');
  return prop.type || 'string';
}

function defaultFor(key, prop) {
  if (prop.default !== undefined) return prop.default;
  if (state.catalog && Object.prototype.hasOwnProperty.call(state.catalog.defaults, key)) {
    return state.catalog.defaults[key];
  }
  if (key === 'save' || key === 'metadata' || key === 'labels') return true;
  if (key === 'seed') return String(Math.floor(Math.random() * 900000) + 100000);
  return '';
}

function makeField(key, prop, required) {
  const wrap = document.createElement('div');
  const type = schemaType(prop);
  const isObject = type === 'object';
  const isArray = type === 'array';
  const isBool = type === 'boolean';
  const isNumber = type.includes('number') || type.includes('integer');
  const isLong = isObject || key === 'recipe' || key === 'options';

  wrap.className = `field ${isLong ? 'full' : ''} ${isBool ? 'checkbox' : ''}`;
  const label = document.createElement('label');
  label.textContent = key + (required ? ' *' : '');
  const id = `f-${key}`;
  label.htmlFor = id;

  let input;
  if (prop.enum) {
    input = document.createElement('select');
    for (const value of prop.enum) {
      const opt = document.createElement('option');
      opt.value = String(value);
      opt.textContent = String(value);
      input.appendChild(opt);
    }
  } else if (isLong) {
    input = document.createElement('textarea');
    input.rows = key === 'recipe' ? 3 : 4;
    input.spellcheck = false;
  } else if (isBool) {
    input = document.createElement('input');
    input.type = 'checkbox';
  } else {
    input = document.createElement('input');
    input.type = isNumber && !type.includes('|') ? 'number' : 'text';
    if (typeof prop.minimum === 'number') input.min = String(prop.minimum);
    if (typeof prop.maximum === 'number') input.max = String(prop.maximum);
    if (isNumber && !type.includes('|')) input.step = type.includes('integer') ? '1' : 'any';
  }
  input.id = id;
  input.dataset.key = key;
  input.dataset.type = type;

  const value = defaultFor(key, prop);
  if (isBool) input.checked = Boolean(value);
  else if (isObject || isArray) input.value = JSON.stringify(value, null, 2);
  else if (value !== undefined && value !== null) input.value = String(value);
  if (PLACEHOLDERS[key] && !input.value) input.placeholder = PLACEHOLDERS[key];

  const hint = HINTS[key] ? document.createElement('small') : null;
  if (hint) {
    hint.className = 'hint';
    hint.textContent = HINTS[key];
  }
  if (isBool) {
    wrap.appendChild(input);
    wrap.appendChild(label);
  } else {
    wrap.appendChild(label);
    wrap.appendChild(input);
  }
  if (hint) wrap.appendChild(hint);
  return wrap;
}

function buildForm() {
  const tool = state.tools.find((t) => t.name === state.tool);
  if (!tool) return;
  const [title, description] = TOOL_TITLES[state.tool] || [state.tool, tool.description];
  $('#tool-title').textContent = title;
  $('#tool-description').textContent = description;

  const form = $('#tool-form');
  form.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'form-grid';

  const props = tool.inputSchema.properties || {};
  const required = tool.inputSchema.required || [];
  for (const [key, prop] of Object.entries(props)) grid.appendChild(makeField(key, prop, required.includes(key)));

  if (state.tool === 'generate_night' && state.catalog && state.catalog.presets.length) {
    const note = document.createElement('div');
    note.className = 'preset-note';
    note.textContent = `${state.catalog.presets.length} presets · ex. ${state.catalog.presets.slice(0, 4).map((p) => p.id).join(', ')}. Détail : onglet « Fichiers » non, « catalog » via CLI.`;
    grid.appendChild(note);
  }

  const actions = document.createElement('div');
  actions.className = 'form-actions';
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'primary';
  submit.textContent = tool.name === 'inspect_sky' ? 'Analyser le ciel' : 'Lancer le rendu';
  const random = document.createElement('button');
  random.type = 'button';
  random.className = 'ghost';
  random.textContent = '🎲 Graine';
  random.addEventListener('click', () => {
    const seed = form.querySelector('[data-key="seed"]');
    if (seed) {
      seed.value = String(Math.floor(Math.random() * 900000) + 100000);
      toast(`Graine : ${seed.value}`);
    } else toast('Cet outil n’a pas de graine.', true);
  });
  actions.append(submit, random);
  grid.appendChild(actions);

  form.appendChild(grid);
  form.onsubmit = (event) => {
    event.preventDefault();
    submitForm();
  };
}

function parseField(input) {
  const type = input.dataset.type || 'string';
  if (type === 'boolean') return input.checked;
  const raw = input.value.trim();
  if (raw === '') return undefined;
  if (type === 'object') return JSON.parse(raw);
  if (type === 'array') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch { /* on retombe sur la liste séparée par des virgules */ }
    return raw.split(',').map((v) => v.trim()).filter(Boolean);
  }
  if (type === 'integer') return Number.parseInt(raw, 10);
  if (type === 'number') return Number(raw);
  return raw;
}

async function submitForm() {
  if (state.busy) return;
  const args = {};
  try {
    $$('#tool-form [data-key]').forEach((input) => {
      const value = parseField(input);
      if (value !== undefined) args[input.dataset.key] = value;
    });
  } catch (error) {
    toast(`Champ JSON invalide : ${error.message}`, true);
    return;
  }

  state.busy = true;
  const button = $('#tool-form .primary');
  button.disabled = true;
  button.textContent = 'Rendu en cours…';
  const started = Date.now();
  try {
    const body = await getJSON('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: state.tool, arguments: args }),
    });
    $('#elapsed').textContent = `${((Date.now() - started) / 1000).toFixed(1)} s`;
    showResult(body);
    toast('Rendu terminé.');
    if (state.tool !== 'inspect_sky') loadOutputs();
  } catch (error) {
    toast(error.message, true);
    $('#result-subtitle').textContent = error.message;
  } finally {
    state.busy = false;
    button.disabled = false;
    button.textContent = state.tool === 'inspect_sky' ? 'Analyser le ciel' : 'Lancer le rendu';
  }
}

function fileName(filePath) {
  if (!filePath) return null;
  return String(filePath).split(/[\\/]/).pop();
}

function outputImageSrc(file, outputDir) {
  const source = file.state === 'archived' && file.archive_path ? file.archive_path : file.path;
  if (!source) return '';
  const absolute = String(source);
  const relative = outputDir && absolute.startsWith(outputDir)
    ? absolute.slice(outputDir.length).replace(/^[\\/]+/, '').replace(/\\/g, '/')
    : fileName(absolute);
  return '/image/' + relative.split('/').map(encodeURIComponent).join('/');
}

function showResult(body) {
  const data = body.structuredContent || {};
  const text = body.content && body.content[0] ? body.content[0].text : '';
  const saved = data.saved || null;
  const file = saved && (saved.path || (saved.files && saved.files[0] && saved.files[0].path));
  const name = fileName(file);
  const preview = $('#preview');
  const actions = $('#result-actions');
  const json = $('#result-json');

  $('#result-subtitle').textContent = text.replace(/\n/g, ' · ');
  preview.className = 'preview';
  preview.innerHTML = '';
  actions.hidden = true;
  actions.innerHTML = '';
  json.hidden = true;

  if (name && /\.(png|apng)$/i.test(name)) {
    const img = document.createElement('img');
    img.alt = 'Aperçu du rendu';
    img.src = `/image/${encodeURIComponent(name)}?t=${Date.now()}`;
    preview.appendChild(img);
    const link = document.createElement('a');
    link.className = 'ghost';
    link.href = img.src;
    link.download = name;
    link.textContent = '⬇ Télécharger';
    actions.appendChild(link);
    actions.hidden = false;
  } else {
    preview.classList.add('empty');
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const icon = document.createElement('div');
    icon.className = 'empty-icon';
    icon.textContent = data.report ? '🔭' : '✧';
    const p = document.createElement('p');
    p.textContent = data.report ? 'Rapport d’observation prêt.' : 'Rendu terminé.';
    empty.append(icon, p);
    preview.appendChild(empty);
  }

  if (Object.keys(data).length) {
    json.textContent = JSON.stringify(data, null, 2);
    json.hidden = false;
  }
}

function switchTool(tool, isOutputs = false) {
  state.tool = tool;
  $$('.tab').forEach((tab) => {
    const active = isOutputs ? tab.dataset.tab === 'outputs' : tab.dataset.tool === tool;
    tab.classList.toggle('active', active);
  });
  $('#outputs-panel').hidden = !isOutputs;
  $('#form-panel').hidden = isOutputs;
  $('#result-panel').hidden = isOutputs;
  if (!isOutputs) buildForm();
  else loadOutputs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadOutputs() {
  const list = $('#outputs-list');
  list.textContent = 'Chargement…';
  try {
    const body = await getJSON('/api/outputs?offset=0&limit=60');
    const files = body.structuredContent.files || [];
    const outputDir = body.structuredContent.output_dir;
    if (!files.length) {
      list.innerHTML = '<p style="color:var(--muted)">Aucun fichier. Lancez un rendu pour commencer.</p>';
      return;
    }
    list.innerHTML = '';
    for (const file of files) {
      const name = fileName(file.path);
      const row = document.createElement('div');
      row.className = `output-row ${file.state === 'archived' ? 'archived' : ''}`;
      const img = document.createElement('img');
      img.src = outputImageSrc(file, outputDir);
      img.alt = '';
      const meta = document.createElement('div');
      meta.className = 'meta';
      const strong = document.createElement('strong');
      strong.textContent = name;
      const span = document.createElement('span');
      const state = file.state === 'archived' ? 'archivé' : 'actif';
      span.textContent = `${file.tool || 'image'} · ${state} · ${file.file_id}`;
      meta.append(strong, span);
      const actions = document.createElement('div');
      actions.className = 'actions';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'ghost small';
      toggle.textContent = file.state === 'archived' ? 'Restaurer' : 'Archiver';
      toggle.addEventListener('click', async () => {
        try {
          await getJSON('/api/outputs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: file.state === 'archived' ? 'restore' : 'archive',
              file_id: file.file_id,
              output_dir: outputDir,
            }),
          });
          toast(file.state === 'archived' ? 'Fichier restauré.' : 'Fichier archivé.');
          loadOutputs();
        } catch (error) { toast(error.message, true); }
      });
      const open = document.createElement('a');
      open.className = 'ghost small';
      open.href = outputImageSrc(file, outputDir);
      open.target = '_blank';
      open.textContent = 'Ouvrir';
      actions.append(toggle, open);
      row.append(img, meta, actions);
      list.appendChild(row);
    }
  } catch (error) {
    list.textContent = error.message;
  }
}

async function init() {
  document.documentElement.dataset.ready = '1';
  if (localStorage.getItem('galaxie-theme') === 'light') document.body.classList.add('light');
  $('#theme-toggle').addEventListener('click', () => {
    document.body.classList.toggle('light');
    localStorage.setItem('galaxie-theme', document.body.classList.contains('light') ? 'light' : 'dark');
  });

  $$('.tab').forEach((tab) => tab.addEventListener('click', () => {
    switchTool(tab.dataset.tool, tab.dataset.tab === 'outputs');
  }));
  $('#reset-form').addEventListener('click', () => {
    buildForm();
    $('#result-subtitle').textContent = 'Formulaire réinitialisé.';
  });
  $('#refresh-outputs').addEventListener('click', loadOutputs);

  try {
    const data = await getJSON('/api/options');
    state.catalog = data.catalog;
    state.options = data.options;
    state.tools = data.tools;
    setStatus(`${state.tools.length} outils · ${data.catalog.presets.length} presets`, 'ok');
    buildForm();
  } catch (error) {
    setStatus('API indisponible', 'error');
    toast(error.message, true);
  }
}

init().catch((error) => toast(error.message, true));
