#!/usr/bin/env node
'use strict';

/** Vérifications rapides, sans fichier écrit dans output/. */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { catalog, deepMerge, normalizeOptions, parseOptionAssignment, recipeOf } = require('../src/options');
const { renderImage, renderVariations } = require('../src/render');
const { decodePNG, readPNGSize } = require('../src/png');
const { TOOLS, callTool } = require('../src/tools');
const { handleRequest } = require('../src/index');

const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const hasChunk = (buffer, type) => buffer.indexOf(Buffer.from(type, 'ascii')) >= 0;

const checks = [];
function check(name, fn) {
  checks.push({ name, fn });
}

check('catalogue et limites', () => {
  const data = catalog();
  assert.equal(data.presets.length >= 20, true);
  assert.equal(data.limits.maxVariations, 12);
  assert.equal(data.limits.maxPixels, 12_000_000);
  const parsed = [
    'milkyWay.intensity=1.4',
    'stars.colors=[1,0.6,0.3]',
    'moon.enabled=false',
  ].reduce((acc, assignment) => deepMerge(acc, parseOptionAssignment(assignment)), {});
  assert.equal(parsed.milkyWay.intensity, 1.4);
  assert.deepEqual(parsed.stars.colors, [1, 0.6, 0.3]);
  assert.equal(parsed.moon.enabled, false);
});

check('normalisation et recette', () => {
  const raw = { preset: 'lac-voie-lactee', seed: 42, resolution: 'preview', aspect: '16:9' };
  const a = normalizeOptions(raw);
  assert.deepEqual(raw, { preset: 'lac-voie-lactee', seed: 42, resolution: 'preview', aspect: '16:9' });
  assert.equal(a.seed, 42);
  assert.equal(a.width, 960);
  assert.equal(a.height, 540);
  const recipe = recipeOf(a);
  assert.equal(recipe.width, undefined);
  assert.equal(recipe.aspectRatio, undefined);
  assert.equal(recipe.seed, 42);
});

check('rendu PNG et déterminisme', () => {
  const input = { preset: 'orion', seed: 123, resolution: 'custom', width: 320, height: 180 };
  const a = renderImage(input, { metadata: false });
  const b = renderImage(input, { metadata: false });
  assert.equal(a.width, 320);
  assert.equal(a.height, 180);
  assert.deepEqual(readPNGSize(a.png), { width: 320, height: 180 });
  assert.equal(sha(a.png), sha(b.png));
  const decoded = decodePNG(a.png);
  assert.equal(decoded.rgb.length, 320 * 180 * 3);
  assert.equal(decoded.rgb.some((v) => v > 0), true);
});

check('métadonnées reproductibles', () => {
  const a = renderImage({ preset: 'orion', seed: 77, resolution: 'preview' }, { metadata: true });
  assert.equal(a.png.includes(Buffer.from('Recipe')), true);
  const recipe = JSON.parse(a.meta.Recipe);
  assert.equal(recipe.seed, 77);
  assert.equal(a.meta.Seed, '77');
});

check('variantes et APNG', () => {
  const sheet = renderVariations(
    [{ preset: 'orion', seed: 1 }, { preset: 'orion', seed: 2 }, { preset: 'orion', seed: 3 }],
    3,
    { columns: 3, gap: 4 },
  );
  assert.equal(readPNGSize(sheet.png).width > 0, true);
  assert.equal(sheet.tiles.length, 3);

  const a = renderImage({ preset: 'nuit-boreale', seed: 9, resolution: 'custom', width: 160, height: 90 });
  const b = renderImage({ preset: 'nuit-boreale', seed: 9, resolution: 'custom', width: 160, height: 90 });
  const { encodeAPNG } = require('../src/png');
  const animation = encodeAPNG(a.width, a.height, [
    { rgb: a.rgb, delayMs: 100 },
    { rgb: b.rgb, delayMs: 100 },
  ], { loops: 0 });
  assert.equal(hasChunk(animation, 'acTL'), true);
  assert.equal(hasChunk(animation, 'fcTL'), true);
});

check('outils MCP', async () => {
  assert.equal(TOOLS.length, 12);
  const catalogRes = await callTool('list_catalog', { section: 'limits' });
  assert.equal(catalogRes.isError, false);
  const optionsRes = await callTool('describe_options', { path: 'milkyWay' });
  assert.equal(optionsRes.isError, false);
  const sky = await callTool('inspect_sky', { date: '2026-08-12', latitude: 44.5, longitude: 6.5 });
  assert.equal(sky.isError, false);
  assert.equal(typeof sky.structuredContent.date, 'string');
  assert.equal(typeof sky.structuredContent.twilight, 'string');
  assert.ok(sky.structuredContent.moon);
  const night = await callTool('generate_night', { preset: 'orion', seed: 5, resolution: 'preview', save: false });
  assert.equal(night.isError, false);
  assert.equal(night.structuredContent.width, 960);
  const bad = await callTool('describe_options', { path: 'optionQuiNExistePas' });
  assert.equal(bad.isError, true);
  const unknownTool = await callTool('outil_inexistant', {});
  assert.equal(unknownTool.isError, true);
});

check('protocole JSON-RPC', async () => {
  const init = await handleRequest({
    jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' },
  });
  assert.equal(init.result.protocolVersion, '2024-11-05');
  const list = await handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(list.result.tools.length, 12);
  const call = await handleRequest({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'list_catalog', arguments: { section: 'resolutions' } },
  });
  assert.equal(call.result.isError, false);
  const unknown = await handleRequest({ jsonrpc: '2.0', id: 4, method: 'nope' });
  assert.equal(unknown.error.code, -32601);
});

/* --------------------------------- studio web --------------------------------- */

/** Requête écrite à la main : fetch refuserait ces cibles et ces en-têtes. Rend la réponse brute. */
function rawRequest(port, lines) {
  return new Promise((resolve) => {
    let answer = '';
    const socket = require('node:net').connect(port, '127.0.0.1', () => socket.write(`${lines.join('\r\n')}\r\nConnection: close\r\n\r\n`));
    socket.on('data', (chunk) => { answer += chunk; });
    socket.on('error', () => {});
    socket.on('close', () => resolve(answer));
  });
}

check('studio : une URL mal formée reçoit 400 et le serveur répond encore', async () => {
  // Dans un processus à part : la panne arrête tout le processus.
  const { spawn } = require('node:child_process');
  const child = spawn(process.execPath, ['-e',
    "require('./src/studio').startStudio({ port: 0 }).then((s) => console.log('port ' + s.port))"],
  { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const port = await new Promise((resolve, reject) => {
      child.stdout.on('data', (chunk) => resolve(Number(/port (\d+)/.exec(chunk)[1])));
      child.once('close', () => reject(new Error('studio non démarré')));
    });
    for (const [target, host] of [['//', '127.0.0.1'], ['http://[', '127.0.0.1']]) {
      assert.match(await rawRequest(port, [`GET ${target} HTTP/1.1`, `Host: ${host}`]), /^HTTP\/1\.1 400 /, target);
    }
    assert.match(await rawRequest(port, ['GET / HTTP/1.1', 'Host: [']), /^HTTP\/1\.1 [24]\d\d /, 'Host mal formé');
    assert.match(await rawRequest(port, ['GET /api/health HTTP/1.1', 'Host: 127.0.0.1']), /^HTTP\/1\.1 200 /);
  } finally {
    child.kill();
  }
});

/** Lance le studio sur un dossier jetable et donne une fonction d'appel qui rend { status, headers, body }. */
async function withStudio(options, run) {
  const http = require('node:http');
  const { startStudio } = require('../src/studio');
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'galaxie-studio-')));
  const output = path.join(base, 'output');
  fs.mkdirSync(output);
  const before = process.env.GALAXIE_OUTPUT_DIR;
  process.env.GALAXIE_OUTPUT_DIR = output;
  let studio;
  try {
    studio = await startStudio({ port: 0, ...options });
    const call = (target, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: studio.port, path: target, method, agent: false, headers }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
    await run({ call, base, output, port: studio.port, studio });
  } finally {
    if (studio) await studio.close();
    if (before === undefined) delete process.env.GALAXIE_OUTPUT_DIR; else process.env.GALAXIE_OUTPUT_DIR = before;
    fs.rmSync(base, { recursive: true, force: true });
  }
}

/** Ce que fait le navigateur en ouvrant la page : il garde le cookie de session. */
const openPage = async (call) => ({ Cookie: String((await call('/')).headers['set-cookie']).split(';')[0] });
const TINY = { resolution: 'custom', width: 64, height: 64, supersample: 1, seed: 1 };

check('studio : un autre site ne peut ni lire ni piloter', () => withStudio({}, async ({ call, port, output }) => {
  const session = await openPage(call);
  const generate = (headers) => call('/api/generate', { method: 'POST', headers: { ...session, ...headers }, body: { tool: 'list_catalog', arguments: {} } });
  for (const headers of [
    { Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: 'http://127.0.0.1:1' },
    { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` }, { Host: '127.0.0.1.evil.example' },
    { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' },
  ]) {
    const reply = await generate(headers);
    assert.equal(reply.status, 403, JSON.stringify(headers));
    assert.equal(reply.headers['access-control-allow-origin'], undefined);
  }
  assert.equal((await call('/', { headers: { Host: 'evil.example' } })).status, 403);
  assert.equal((await generate({ Cookie: '' })).status, 401, 'sans session');
  assert.equal((await call('/api/outputs', {})).status, 401, 'lecture sans session');

  const own = await generate({ Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin' });
  assert.equal(own.status, 200, own.body.toString().slice(0, 200));
  assert.equal(own.headers['access-control-allow-origin'], undefined);
  assert.equal((await generate({ Host: `localhost:${port}`, Origin: `http://localhost:${port}` })).status, 200);
  assert.equal((await call('/', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 200, 'un lien vers la page');
  assert.match(String((await call('/')).headers['set-cookie']), /HttpOnly.*SameSite=Strict/);

  fs.writeFileSync(path.join(output, 'a.png'), 'x');
  assert.equal((await call('/image/a.png')).status, 401);
  assert.equal((await call('/image/a.png', { headers: session })).status, 200);
  assert.equal((await call('/image/%E0%A4%A', { headers: session })).status, 400);
}));

check('studio : les chemins reçus restent dans le dossier de sortie', () => withStudio({}, async ({ call, base, output }) => {
  const session = await openPage(call);
  const outside = path.join(base, 'ailleurs');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.png'), 'secret');
  const link = path.join(output, 'lien');
  fs.symlinkSync(outside, link, 'junction');
  const run = async (tool, args) => {
    const reply = await call('/api/generate', { method: 'POST', headers: session, body: { tool, arguments: args } });
    return { status: reply.status, body: JSON.parse(reply.body) };
  };
  for (const folder of [outside, '../ailleurs', link, path.join(link, 'neuf'), [outside], '\\\\serveur.invalid\\partage']) {
    assert.equal((await run('generate_night', { ...TINY, output_dir: folder })).status, 403, String(folder));
  }
  for (const files of [[path.join(outside, 'secret.png')], [[path.join(outside, 'secret.png')]], path.join(outside, 'secret.png'), ['lien/secret.png']]) {
    assert.equal((await run('create_contact_sheet', { files })).status, 403, JSON.stringify(files));
    assert.equal((await run('export_gallery_html', { files })).status, 403, JSON.stringify(files));
  }
  const manage = await call('/api/outputs', { method: 'POST', headers: session, body: { action: 'list', output_dir: outside } });
  assert.equal(manage.status, 403);
  assert.deepEqual(fs.readdirSync(outside), ['secret.png']);
  assert.equal((await call('/image/lien/secret.png', { headers: session })).status, 403);

  for (const args of [TINY, { ...TINY, output_dir: output }, { ...TINY, output_dir: path.join(output, 'nuits') }]) {
    const made = await run('generate_night', args);
    assert.equal(made.status, 200, JSON.stringify(made.body).slice(0, 200));
    assert.ok(fs.existsSync(made.body.structuredContent.saved.path));
  }
}));

check('studio : tout champ de fichier des outils est confiné', () => {
  const { PATH_FIELDS } = require('../src/studio-guard');
  const names = new Set(TOOLS.flatMap((tool) => Object.entries(tool.inputSchema.properties)
    .filter(([name, schema]) => /file|dir|path/i.test(name) || /chemin|dossier|fichier/i.test(JSON.stringify(schema))).map(([name]) => name)));
  // Ces champs parlent de fichiers sans en désigner un par son chemin.
  for (const name of ['file_id', 'file_ids', 'path', 'name', 'format', 'save', 'overwrite', 'include_html', 'limit', 'offset', 'action']) names.delete(name);
  assert.deepEqual([...names].sort(), [...PATH_FIELDS].sort());
});

check('studio : ouvrir au réseau exige un jeton', async () => {
  const { startStudio } = require('../src/studio');
  for (const token of [undefined, 'trop-court']) {
    await assert.rejects(async () => {
      const studio = await startStudio({ port: 0, host: '0.0.0.0', token });
      await studio.close();
    }, /GALAXIE_STUDIO_TOKEN/);
  }
  const token = 'jeton-de-test-0123456789';
  await withStudio({ host: '0.0.0.0', token }, async ({ call }) => {
    const page = await call('/');
    assert.equal(page.status, 401);
    assert.equal(page.headers['set-cookie'], undefined, 'la page ne donne pas de session sans jeton');
    assert.match(page.headers['www-authenticate'], /^Basic /);
    const basic = { Authorization: `Basic ${Buffer.from(`studio:${token}`).toString('base64')}` };
    assert.equal((await call('/', { headers: basic })).status, 200);
    assert.equal((await call('/api/outputs', { headers: { Authorization: `Bearer ${token}` } })).status, 200);
    assert.equal((await call('/api/outputs', { headers: { Authorization: `Bearer ${token}x` } })).status, 401);
  });
});

(async () => {
  let failed = 0;
  for (const { name, fn } of checks) {
    const started = Date.now();
    try {
      await fn();
      process.stdout.write(`✓ ${name} (${Date.now() - started} ms)\n`);
    } catch (error) {
      failed += 1;
      process.stderr.write(`✗ ${name}\n  ${error.stack || error.message}\n`);
    }
  }
  process.stdout.write(`\n${checks.length - failed}/${checks.length} vérifications réussies.\n`);
  if (failed) process.exitCode = 1;
})();
