#!/usr/bin/env node
'use strict';

/**
 * Galaxie Studio — serveur MCP stdio (JSON-RPC 2.0, une ligne = un message).
 *
 * Rien n'est écrit sur stdout en dehors des réponses JSON-RPC : les journaux
 * et les éventuelles erreurs de démarrage vont sur stderr.
 *
 * handleRequest() est pure du point de vue du transport : elle renvoie le
 * message à écrire. Cela permet de tester le protocole sans lancer le serveur.
 */

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { TOOLS, callTool } = require('./tools');

const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

const SUPPORTED_PROTOCOLS = ['2024-11-05', '2025-03-26', '2025-06-18'];
const PROTOCOL_FALLBACK = '2025-06-18';
const LEGACY_TOOLS = TOOLS.map(({ outputSchema, ...tool }) => tool);
let negotiatedProtocol = PROTOCOL_FALLBACK;

const INSTRUCTIONS = [
  'Galaxie Studio génère des nuits étoilées procédurales reproductibles, sans dépendance ni appel réseau.',
  'Pour une image, appelle generate_night avec un preset et une seed. Ajoute options pour régler finement la Voie lactée, les aurores, la Lune, les planètes, les météores, les constellations, le paysage et le post-traitement.',
  'Les surcharges du dessus (seed, preset, resolution, aspect, date, latitude, bortle…) écrasent les mêmes clés dans options.',
  'Même seed + mêmes options = même image. La recette complète est écrite dans les métadonnées PNG et renvoyée dans structuredContent.recipe.',
  'list_catalog et describe_options donnent les identifiants et la documentation de chaque option. Utilise-les avant d’inventer une valeur.',
  'inspect_sky calcule les éphémérides réelles : crépuscules, Lune, planètes, visibilité de la Voie lactée et exposition conseillée.',
  'generate_variations rend plusieurs variantes dans une planche ; create_timelapse produit une animation APNG ; create_contact_sheet assemble des PNG existants.',
  'Exporte une galerie HTML autonome avec export_gallery_html. Les fichiers créés sont enregistrés dans output/ (ou GALAXIE_OUTPUT_DIR) et retrouvés avec list_outputs.',
  'manage_outputs liste, archive ou restaure une sortie uniquement à la demande explicite de l’utilisateur.',
  'Une image peut être jointe au résultat avec inline: true ; sinon seul le chemin du fichier est renvoyé.',
].join(' ');

const log = (...parts) => process.stderr.write(`[galaxymcp] ${parts.join(' ')}\n`);
const send = (object) => process.stdout.write(`${JSON.stringify(object)}\n`);

function resultMessage(id, result) {
  if (id === undefined || id === null) return null; // une notification n'attend pas de réponse
  return { jsonrpc: '2.0', id, result };
}

function errorMessage(id, code, message) {
  if (id === undefined || id === null) {
    log(`erreur sans destinataire : ${code} ${message}`);
    return null;
  }
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function initializeResult(params) {
  const requested = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
  const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : PROTOCOL_FALLBACK;
  return {
    protocolVersion,
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: 'galaxymcp', version: PKG.version },
    instructions: INSTRUCTIONS,
  };
}

/** @returns {Promise<object|null>} réponse JSON-RPC, ou null pour une notification. */
async function handleRequest(message) {
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;

  switch (method) {
    case 'initialize': {
      const result = initializeResult(params);
      negotiatedProtocol = result.protocolVersion;
      return resultMessage(id, result);
    }

    case 'notifications/initialized':
    case 'notifications/cancelled':
    case 'initialized':
      return null;

    case 'ping':
      return resultMessage(id, {});

    case 'tools/list':
      return resultMessage(id, { tools: negotiatedProtocol === PROTOCOL_FALLBACK ? TOOLS : LEGACY_TOOLS });

    case 'tools/call': {
      const name = params && params.name;
      const args = (params && params.arguments) || {};
      const result = await callTool(name, args);
      if (negotiatedProtocol !== PROTOCOL_FALLBACK && result.structuredContent !== undefined) {
        result.content.push({ type: 'text', text: JSON.stringify(result.structuredContent) });
      }
      return resultMessage(id, result);
    }

    case 'logging/setLevel':
      return resultMessage(id, {});

    case 'resources/list':
      return resultMessage(id, { resources: [] });

    case 'prompts/list':
      return resultMessage(id, { prompts: [] });

    case 'completion/complete':
      return resultMessage(id, { completion: { values: [], hasMore: false } });

    case 'shutdown':
      return resultMessage(id, {});

    default:
      if (isNotification) return null;
      return errorMessage(id, -32601, `Méthode inconnue : ${method}`);
  }
}

function main() {
  log(`v${PKG.version} — ${TOOLS.length} outils, en attente sur stdin/stdout`);

  // File de promesses : les rendus peuvent être longs, les réponses doivent
  // rester dans l'ordre d'arrivée des requêtes — y compris les erreurs de parse.
  let queue = Promise.resolve();

  const enqueue = (task) => {
    const run = async () => {
      try {
        const response = await task();
        if (response) send(response);
      } catch (error) {
        log(`erreur interne : ${error.message}`);
        const response = errorMessage(null, -32603, `Erreur interne : ${error.message}`);
        if (response) send(response);
      }
    };
    queue = queue.then(run, run);
  };

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
    terminal: false,
  });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      enqueue(() => errorMessage(null, -32700, `JSON invalide sur stdin : ${trimmed.slice(0, 80)}`));
      return;
    }

    if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      const id = message && typeof message === 'object' ? message.id : null;
      enqueue(() => errorMessage(id, -32600, 'Requête invalide : jsonrpc="2.0", method et id sont requis.'));
      return;
    }

    enqueue(async () => {
      try {
        return await handleRequest(message);
      } catch (error) {
        log(`erreur interne (${message.method}) : ${error.message}`);
        return errorMessage(message.id, -32603, `Erreur interne : ${error.message}`);
      }
    });
  });

  rl.on('close', () => {
    log('stdin fermé, vidage de la file puis arrêt.');
    // Un client peut envoyer ses requêtes puis fermer stdin immédiatement :
    // on attend la fin des rendus en cours avant de quitter.
    queue.then(() => process.exit(0), () => process.exit(1));
  });

  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

if (require.main === module) main();

module.exports = { handleRequest, initializeResult, INSTRUCTIONS, SUPPORTED_PROTOCOLS };
