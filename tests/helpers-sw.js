// Banc d'essai du Service Worker (sans navigateur) : exécute le VRAI sw.js dans un contexte isolé avec une implémentation mémoire de
// l'API Cache, un « réseau » contrôlable (statuts, erreurs, contenus) et des événements simulés. Sert aux tests d'atomicité.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');
const tool = require('../tools/sw-manifest');

const ROOT = path.join(__dirname, '..');
const SW_SOURCE = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const SCOPE = 'https://app.test/base/';
const ORIGIN = 'https://app.test';
const MANDATORY = ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js'];

// Petit site synthétique : assez de ressources pour tester les relations, avec les quatre scripts de sécurité obligatoires.
function makeSite({ tag = 'a', policyVersion = 1, extra = {}, omit = [] } = {}) {
  const files = {
    'index.html': `<html>index ${tag}<script src="js/app.js"></script><link rel="stylesheet" href="css/style.css"><script src="https://cdn.test/x.js"></script><script src="js/inconnu.js"></script></html>`,
    'workout.html': `<html>workout ${tag}<script src="js/safety.js"></script></html>`,
    'js/app.js': `// app ${tag}`,
    'js/safety.js': `// safety ${tag} v${policyVersion}`,
    'js/safety-intensity.js': `// intensity ${tag} v${policyVersion}`,
    'js/safety-policy.js': `const SAFETY_POLICY_VERSION = ${policyVersion}; // ${tag}`,
    'js/safety-ui.js': `// ui ${tag} v${policyVersion}`,
    'css/style.css': `body { color: #${tag === 'a' ? '111' : '222'}; }`,
    ...extra,
  };
  omit.forEach((url) => delete files[url]);
  const resources = Object.keys(files).sort().map((url) => ({ url, hash: tool.sha256(Buffer.from(files[url])) }));
  const manifest = { format: 1, generation: tool.computeGeneration(resources, policyVersion), safetyPolicyVersion: policyVersion, resources };
  const swSource = SW_SOURCE
    .replace(/^const SW_GENERATION = '[^']*';/m, `const SW_GENERATION = '${manifest.generation}';`)
    .replace(/^const SW_SAFETY_POLICY_VERSION = \d+;/m, `const SW_SAFETY_POLICY_VERSION = ${policyVersion};`);
  return { files, manifest, swSource, generation: manifest.generation, policyVersion };
}

// Implémentation mémoire de l'API Cache.
function makeCaches() {
  const stores = new Map();
  const makeCache = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);
    const keyOf = (request, ignoreSearch) => {
      const url = typeof request === 'string' ? request : request.url;
      return ignoreSearch ? url.split('?')[0] : url;
    };
    return {
      async put(request, response) {
        map.set(keyOf(request), response.clone());
      },
      async match(request, options = {}) {
        const key = keyOf(request, options.ignoreSearch);
        for (const [k, v] of map) if ((options.ignoreSearch ? k.split('?')[0] : k) === key) return v.clone();
        return undefined;
      },
      async keys() { return [...map.keys()].map((url) => ({ url })); },
      async delete(request) { return map.delete(keyOf(request)); },
    };
  };
  return {
    stores,
    async open(name) { return makeCache(name); },
    async has(name) { return stores.has(name); },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(request) { for (const map of stores.values()) { const r = map.get(typeof request === 'string' ? request : request.url); if (r) return r.clone(); } return undefined; },
  };
}

// Réseau contrôlable : `site` (fichiers servis), `overrides[url] = { status, body, redirected, type }` ou `fail[url] = true` (erreur réseau).
function makeNetwork(getSite) {
  const net = { overrides: {}, fail: {}, offline: false, requests: [], site: null };
  net.fetch = async (input) => {
    const request = typeof input === 'string' ? new Request(input) : input;
    const rel = request.url.slice(SCOPE.length).split('?')[0];
    net.requests.push(rel);
    if (net.offline || net.fail[rel]) throw new TypeError('réseau indisponible');
    const site = net.site || getSite();
    const override = net.overrides[rel];
    if (override) {
      const response = new Response(override.status === 404 || override.status === 500 ? 'erreur' : (override.body ?? ''), { status: override.status ?? 200, headers: { 'content-type': 'text/plain' } });
      if (override.redirected) Object.defineProperty(response, 'redirected', { value: true });
      if (override.type) Object.defineProperty(response, 'type', { value: override.type });
      return response;
    }
    if (rel === 'precache-manifest.json') return new Response(JSON.stringify(site.manifest), { status: 200, headers: { 'content-type': 'application/json' } });
    if (rel in site.files) {
      const response = new Response(site.files[rel], { status: 200, headers: { 'content-type': rel.endsWith('.js') ? 'text/javascript' : 'text/html' } });
      Object.defineProperty(response, 'type', { value: 'basic' });
      return response;
    }
    return new Response('introuvable', { status: 404 });
  };
  return net;
}

// Un Service Worker exécuté : `sw.install()`, `sw.activate()`, `sw.fetch(url, opts)`, `sw.message(data, source)`.
// `shared` (caches + réseau) permet de simuler plusieurs générations successives sur le même stockage navigateur.
function createWorker(site, { caches = makeCaches(), network = null, clients = [], installing = false, waiting = false } = {}) {
  const net = network || makeNetwork(() => site);
  const handlers = {};
  const state = { skipWaiting: 0, claim: 0 };
  const self = {
    registration: { scope: SCOPE, installing: installing ? {} : null, waiting: waiting ? {} : null },
    location: { origin: ORIGIN },
    clients: { matchAll: async () => clients.map((id) => ({ id })), claim: async () => { state.claim++; } },
    skipWaiting: () => { state.skipWaiting++; },
    addEventListener: (type, handler) => { handlers[type] = handler; },
  };
  const sandbox = { self, caches, fetch: net.fetch, crypto: webcrypto, Request, Response, Headers, TextEncoder, URL, console };
  vm.createContext(sandbox);
  vm.runInContext(site.swSource, sandbox, { filename: 'sw.js' });
  const run = (type, extra = {}) => {
    let promise = Promise.resolve();
    const event = { waitUntil: (p) => { promise = Promise.all([promise, p]); }, ...extra };
    handlers[type](event);
    return { event, done: () => promise };
  };
  return {
    caches, net, state, self, sandbox, site,
    clients,
    install: async () => { await run('install').done(); },
    activate: async () => { await run('activate').done(); },
    // Retourne { response, handled } ; handled=false si le worker laisse passer la requête (comportement par défaut du navigateur).
    async fetch(relative, { mode = 'no-cors', clientId = '', resultingClientId = '', method = 'GET' } = {}) {
      const request = new Request(SCOPE + relative, { method });
      Object.defineProperty(request, 'mode', { value: mode });
      let responded = null;
      const { done } = run('fetch', { request, clientId, resultingClientId, respondWith: (p) => { responded = p; } });
      await done();
      return { handled: responded !== null, response: responded ? await responded : null };
    },
    async message(data, source = { type: 'window', id: 'c1' }) {
      let reply = null;
      const channel = { postMessage: (m) => { reply = m; } };
      const { done } = run('message', { data, source, ports: [channel] });
      await done();
      return reply;
    },
    cacheNames: () => [...caches.stores.keys()],
  };
}

module.exports = { SCOPE, ORIGIN, MANDATORY, makeSite, makeCaches, makeNetwork, createWorker };
