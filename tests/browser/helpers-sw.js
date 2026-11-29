// Aides communes aux tests navigateur du Service Worker (sous-lot 0b-5).
const fs = require('fs');
const path = require('path');
const http = require('http');
const { expect } = require('@playwright/test');
const tool = require('../../tools/sw-manifest');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MANIFEST = JSON.parse(read('precache-manifest.json'));
const SW_SOURCE = read('sw.js');
const GENERATION = MANIFEST.generation;
const CACHE = `homefit-coach-${GENERATION}`;
const OLD_SW_V20 = read('tests/fixtures/sw-v20.js');
const SAFETY_SCRIPTS = ['js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js'];

// Une SECONDE génération réelle : mêmes fichiers, avec des modifications (contenu) et, si demandé, une autre version de politique.
// Retourne tout ce qu'il faut pour la servir (sw.js, manifeste, fichiers modifiés) avec des empreintes et un identifiant corrects.
function makeVariant({ edits = {}, policyVersion = null } = {}) {
  const files = { ...edits };
  if (policyVersion !== null) {
    const v = policyVersion;
    files['js/safety-policy.js'] = (files['js/safety-policy.js'] ?? read('js/safety-policy.js')).replace(/^const SAFETY_POLICY_VERSION = \d+;/m, `const SAFETY_POLICY_VERSION = ${v};`);
    [['js/safety.js', 'safety'], ['js/safety-intensity.js', 'intensity'], ['js/safety-ui.js', 'ui']].forEach(([f, name]) => {
      files[f] = (files[f] ?? read(f)).replace(new RegExp(`\\{ ${name}: \\d+ \\}`), `{ ${name}: ${v} }`);
    });
  }
  const resources = MANIFEST.resources.map((r) => ({ url: r.url, hash: files[r.url] !== undefined ? tool.sha256(Buffer.from(files[r.url])) : r.hash }));
  const version = policyVersion !== null ? policyVersion : MANIFEST.safetyPolicyVersion;
  const manifest = { format: 1, generation: tool.computeGeneration(resources, version), safetyPolicyVersion: version, resources };
  const sw = SW_SOURCE
    .replace(/^const SW_GENERATION = '[^']*';/m, `const SW_GENERATION = '${manifest.generation}';`)
    .replace(/^const SW_SAFETY_POLICY_VERSION = \d+;/m, `const SW_SAFETY_POLICY_VERSION = ${version};`);
  return { files, manifest, sw, generation: manifest.generation, cache: `homefit-coach-${manifest.generation}`, policyVersion: version };
}

const TYPES = { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
// Petit serveur de test : sert le dépôt tel quel (ou une VARIANTE : sw.js, manifeste et fichiers modifiés) sur sa propre origine locale.
// `site.deploy(variant)` change ce que « le serveur de production » publie, exactement comme un déploiement ; `site.deploy(null)` revient à l'état du dépôt.
// `site.delay[url] = ms` retarde une ressource ; `site.status[url] = 500` la fait échouer ; `site.override[url] = texte` en sert un autre contenu.
async function startSite() {
  const state = { variant: null, delay: {}, status: {}, override: {} };
  const server = http.createServer(async (req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    if (state.delay[rel]) await new Promise((r) => setTimeout(r, state.delay[rel]));
    const send = (status, body, type) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (state.status[rel]) return send(state.status[rel], 'erreur', 'text/plain');
    const type = TYPES[path.extname(rel)] || 'application/octet-stream';
    if (state.override[rel] !== undefined) return send(200, state.override[rel], type);
    const v = state.variant;
    if (v && rel === 'sw.js') return send(200, v.sw, type);
    if (v && rel === 'precache-manifest.json') return send(200, JSON.stringify(v.manifest), type);
    if (v && v.files[rel] !== undefined) return send(200, v.files[rel], type);
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, 'introuvable', 'text/plain');
    return send(200, fs.readFileSync(file), type);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, url: (rel = '') => `${origin}/${rel}`, state, delay: state.delay, status: state.status, override: state.override, deploy: (variant) => { state.variant = variant; }, // Navigateur et worker gardent des connexions « keep-alive » (et des réponses retardées) ouvertes : `server.close()` seul attend leur fin et
  // dépasse le délai du test sur une machine lente (CI). On referme donc toutes les connexions de force.
  close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }) };
}

// Pendant un rechargement de la page l'évaluation échoue : on retourne null (les attentes `expect.poll` réessaient).
const cacheNames = (page) => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith('homefit-coach-')).sort()).catch(() => null);
const cacheSize = (page, name) => page.evaluate(async (n) => ((await caches.has(n)) ? (await (await caches.open(n)).keys()).length : -1), name);
const updateCheck = (page) => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
async function waitComplete(page, variantOrManifest, timeout = 30000) {
  const name = variantOrManifest.cache || CACHE;
  const expected = (variantOrManifest.manifest || MANIFEST).resources.length + 1;
  await expect.poll(() => cacheSize(page, name), { timeout }).toBe(expected);
}
// État de génération vu par la page (elle indique la génération qui l'a servie) ; null si aucune réponse en 2 s (page en cours de rechargement, worker remplacé).
const generationState = (page) => page.evaluate(() => new Promise((resolve) => {
  const controller = navigator.serviceWorker.controller;
  if (!controller) { resolve(null); return; }
  const channel = new MessageChannel();
  const timer = setTimeout(() => resolve(null), 2000);
  channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
  controller.postMessage({ type: 'GET_STATE', generation: typeof HF_PAGE_GENERATION !== 'undefined' ? HF_PAGE_GENERATION : null }, [channel.port2]);
}));

module.exports = { ROOT, MANIFEST, GENERATION, CACHE, OLD_SW_V20, SAFETY_SCRIPTS, makeVariant, startSite, cacheNames, cacheSize, updateCheck, waitComplete, generationState, read };
