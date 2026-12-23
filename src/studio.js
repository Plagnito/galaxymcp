'use strict';

/**
 * Studio web local : API JSON + interface statique, sans dépendance.
 * L'API appelle exactement les mêmes outils que le MCP et la CLI.
 */

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { callTool, TOOLS } = require('./tools');
const { outputDirectory } = require('./gallery');
const { createGuard, confinePath, confineArguments } = require('./studio-guard');

const WEB_DIR = path.join(__dirname, '..', 'web');
const DEFAULT_PORT = 4780;
const DEFAULT_HOST = '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const json = (res, status, body) => {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
};

function readBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('Requête trop volumineuse (2 Mo maximum).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('Corps JSON invalide.'));
      }
    });
    req.on('error', reject);
  });
}

async function api(req, res, url) {
  const route = url.pathname;
  if (route === '/api/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, name: 'Galaxie Studio', version: require('../package.json').version });
  }

  if (route === '/api/options' && req.method === 'GET') {
    const [catalogRes, optionsRes] = await Promise.all([
      callTool('list_catalog', {}),
      callTool('describe_options', {}),
    ]);
    if (catalogRes.isError || optionsRes.isError) {
      return json(res, 500, { error: 'Catalogue indisponible.' });
    }
    return json(res, 200, {
      catalog: catalogRes.structuredContent.catalog,
      options: optionsRes.structuredContent.options,
      tools: TOOLS.filter((t) => !['list_outputs', 'manage_outputs', 'list_catalog', 'describe_options'].includes(t.name)),
    });
  }

  if (route === '/api/generate' && req.method === 'POST') {
    const body = await readBody(req);
    const tool = typeof body.tool === 'string' && body.tool ? body.tool : 'generate_night';
    const args = body.arguments && typeof body.arguments === 'object' && !Array.isArray(body.arguments)
      ? body.arguments
      : {};
    const res2 = await callTool(tool, confineArguments(args, outputDirectory()));
    return json(res, res2.isError ? 400 : 200, res2);
  }

  if (route === '/api/outputs' && req.method === 'GET') {
    const args = {};
    if (url.searchParams.has('offset')) args.offset = Number(url.searchParams.get('offset'));
    if (url.searchParams.has('limit')) args.limit = Number(url.searchParams.get('limit'));
    const result = await callTool('list_outputs', args);
    return json(res, result.isError ? 400 : 200, result);
  }

  if (route === '/api/outputs' && req.method === 'POST') {
    const body = await readBody(req);
    const result = await callTool('manage_outputs', confineArguments(body, outputDirectory()));
    return json(res, result.isError ? 400 : 200, result);
  }

  return json(res, 404, { error: `Route inconnue : ${route}` });
}

function image(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  let requested;
  try {
    requested = decodeURIComponent(url.pathname.slice('/image/'.length));
  } catch {
    res.writeHead(400).end('Adresse invalide');
    return;
  }
  const target = confinePath(requested, outputDirectory());
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404).end('Image introuvable');
    return;
  }
  const stat = fs.statSync(target);
  res.writeHead(200, {
    'Content-Type': target.endsWith('.apng') ? 'image/apng' : 'image/png',
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') return res.end();
  // Un fichier disparu entre-temps ne doit pas arrêter le studio.
  fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
}

function staticFile(res, url) {
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const target = path.resolve(WEB_DIR, rel);
  if (target !== WEB_DIR && !target.startsWith(WEB_DIR + path.sep)) {
    res.writeHead(403).end('Accès refusé');
    return;
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Fichier introuvable');
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(target)] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  // Un fichier disparu entre-temps ne doit pas arrêter le studio.
  fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
}

function createServer({ host = DEFAULT_HOST, token } = {}) {
  const guard = createGuard({ host, token });
  return http.createServer((req, res) => {
    let url;
    try {
      // Base fixe : l’en-tête Host vient du client et peut lui aussi être mal formé.
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      return json(res, 400, { error: 'Adresse invalide.' });
    }
    (async () => {
      try {
        guard(req, res, url.pathname);
        if (url.pathname.startsWith('/api/')) return await api(req, res, url);
        if (url.pathname.startsWith('/image/')) return image(req, res, url);
        return staticFile(res, url);
      } catch (error) {
        if (!res.headersSent) return json(res, error.status || 500, { error: error.message });
        res.end();
      }
    })();
  });
}

async function startStudio({ port = DEFAULT_PORT, host = DEFAULT_HOST, open = false, token } = {}) {
  const server = createServer({ host, token });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const info = server.address();
  const url = `http://${host}:${info.port}/`;
  if (open) {
    const { spawn } = require('node:child_process');
    const opener = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try {
      spawn(opener, args, { detached: true, stdio: 'ignore' }).unref();
    } catch {
      // Ouvrir le navigateur reste optionnel.
    }
  }
  return {
    server,
    url,
    port: info.port,
    host,
    outputDir: outputDirectory(),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { createServer, startStudio, DEFAULT_PORT, DEFAULT_HOST, WEB_DIR };
