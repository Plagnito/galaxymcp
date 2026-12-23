'use strict';

/**
 * Protection du studio web : qui peut l'appeler (hôte, origine, session) et où il peut lire et écrire.
 * Le MCP et la CLI ne sont pas concernés : ils agissent pour la personne qui les a lancés.
 */

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');

const MIN_TOKEN_LENGTH = 16;
const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '::1']);
/** Arguments d'outils qui désignent un fichier ou un dossier. */
const PATH_FIELDS = ['output_dir', 'files'];

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const digest = (value) => createHash('sha256').update(String(value)).digest();

function hostName(header) {
  const match = /^(?:\[([0-9a-f:.]+)\]|([^\s:/@[\]]+))(?::\d{1,5})?$/i.exec(header || '');
  return match && (match[1] || match[2]).toLowerCase();
}

function sameOrigin(origin, host) {
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) && url.host === host.toLowerCase();
  } catch {
    return false;
  }
}

function presentedToken(header) {
  const [, scheme, value] = /^(Bearer|Basic) +(\S+)$/i.exec(header || '') || [];
  if (!scheme) return undefined;
  if (scheme.toLowerCase() === 'bearer') return value;
  const pair = Buffer.from(value, 'base64').toString('utf8');
  return pair.slice(pair.indexOf(':') + 1);
}

/**
 * Sur cette machine, ouvrir la page donne la session (cookie SameSite=Strict, invisible des autres sites).
 * Ouvert au réseau, le studio exige un jeton choisi par la personne, dès la page.
 */
function createGuard({ host, token = process.env.GALAXIE_STUDIO_TOKEN } = {}) {
  const open = !LOOPBACK_NAMES.has(String(host).toLowerCase());
  if ((open && !token) || (token && token.length < MIN_TOKEN_LENGTH)) {
    throw new Error(`${open ? 'Ouvrir le studio au réseau exige un jeton. ' : ''}Définis GALAXIE_STUDIO_TOKEN avec au moins ${MIN_TOKEN_LENGTH} caractères tirés au hasard.`);
  }
  const session = randomBytes(32).toString('base64url');
  const valid = [session, token].filter(Boolean).map(digest);
  const known = (value) => value !== undefined && valid.some((expected) => timingSafeEqual(digest(value), expected));
  const cookieName = (req) => `galaxie_session_${req.socket.localPort}`;
  const cookie = (req) => (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName(req)}=`))?.slice(cookieName(req).length + 1);

  return function guard(req, res, pathname) {
    const { host: hostHeader, origin, authorization, 'sec-fetch-site': site } = req.headers;
    const isPage = pathname === '/' && ['GET', 'HEAD'].includes(req.method);
    const name = hostName(hostHeader);
    // Le contrôle de Host arrête le rebinding DNS : la page piégée garde son propre nom dans cet en-tête.
    if (!name || !(LOOPBACK_NAMES.has(name) || (open && net.isIP(name)))) throw new Refused(403, 'Hôte refusé.');
    if ((origin !== undefined && !sameOrigin(origin, hostHeader)) ||
        (site !== undefined && !['same-origin', 'none'].includes(site) && !isPage)) {
      throw new Refused(403, 'Origine refusée.');
    }
    const authenticated = known(cookie(req)) || known(presentedToken(authorization));
    const needsSession = open || pathname.startsWith('/api/') || pathname.startsWith('/image/');
    if (!authenticated && needsSession && pathname !== '/api/health') {
      if (open) res.setHeader('WWW-Authenticate', 'Basic realm="Galaxie Studio", charset="UTF-8"');
      throw new Refused(401, open ? 'Jeton requis.' : 'Session requise : ouvre d’abord la page du studio, ou envoie GALAXIE_STUDIO_TOKEN en Bearer.');
    }
    if (isPage) res.setHeader('Set-Cookie', `${cookieName(req)}=${session}; Path=/; HttpOnly; SameSite=Strict`);
  };
}

function within(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Chemin réel de ce qui existe déjà, pour qu'un lien ne fasse pas sortir du dossier. */
function realExisting(candidate) {
  for (let probe = candidate; ; probe = path.dirname(probe)) {
    try {
      return fs.realpathSync(probe);
    } catch (error) {
      const dangling = fs.lstatSync(probe, { throwIfNoEntry: false });
      if (error.code !== 'ENOENT' || dangling || path.dirname(probe) === probe) return undefined;
    }
  }
}

/** Rend le chemin absolu, ou refuse. Le contrôle du texte passe avant tout accès au disque. */
function confinePath(value, base) {
  const root = path.resolve(base);
  if (typeof value === 'string' && !value.includes('\0')) {
    fs.mkdirSync(root, { recursive: true });
    const realRoot = fs.realpathSync(root);
    const resolved = path.resolve(root, value);
    if (within(root, resolved) || within(realRoot, resolved)) {
      const real = realExisting(resolved);
      if (real && within(realRoot, real)) return resolved;
    }
  }
  throw new Refused(403, 'Depuis le studio, les chemins restent dans le dossier de sortie.');
}

function confineArguments(args, base) {
  const safe = { ...args };
  for (const field of PATH_FIELDS) {
    if (!safe[field]) continue;
    safe[field] = Array.isArray(safe[field]) && field === 'files'
      ? safe[field].map((file) => confinePath(file, base))
      : confinePath(safe[field], base);
  }
  return safe;
}

module.exports = { PATH_FIELDS, Refused, createGuard, confinePath, confineArguments };
