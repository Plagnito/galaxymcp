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
    for (const [target, host] of [['//', '127.0.0.1'], ['http://[', '127.0.0.1'], ['/image/%E0%A4%A', '127.0.0.1']]) {
      assert.match(await rawRequest(port, [`GET ${target} HTTP/1.1`, `Host: ${host}`]), /^HTTP\/1\.1 400 /, target);
    }
    assert.match(await rawRequest(port, ['GET / HTTP/1.1', 'Host: [']), /^HTTP\/1\.1 [24]\d\d /, 'Host mal formé');
    assert.match(await rawRequest(port, ['GET /api/health HTTP/1.1', 'Host: 127.0.0.1']), /^HTTP\/1\.1 200 /);
  } finally {
    child.kill();
  }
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
