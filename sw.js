// Service Worker à générations atomiques (sous-lot 0b-5).
//
// Une GÉNÉRATION est un ensemble cohérent de ressources (pages, scripts, styles, icônes, images) décrit par precache-manifest.json
// (url + empreinte SHA-256), identifié par SW_GENERATION et lié à la version de la politique de sécurité.
//   - préparation : toutes les ressources sont téléchargées, vérifiées (réponse 200 réussie, empreinte exacte) puis stockées dans un
//     cache PROPRE à la génération ; le manifeste est écrit en dernier (marqueur de complétude). Au moindre échec, SEUL ce cache
//     incomplet est supprimé : la génération précédente reste intacte et n'est jamais exposée aux pages en cours de préparation ;
//   - activation : jamais forcée. Le nouveau worker attend (aucun skipWaiting automatique) ; la page propose « Mise à jour disponible »
//     et n'envoie SKIP_WAITING qu'à la demande de la personne ou avant une nouvelle séance ;
//   - service : une page reste liée à la génération qui a servi son document. Le worker réécrit les balises <script> et <link> du
//     document servi en y ajoutant `?g=<génération>` : chaque sous-ressource demandée par cette page porte donc sa génération (sans état
//     à retenir, même si le worker est arrêté puis relancé). Aucune ressource n'est jamais prise dans une autre génération, et aucune
//     réponse réseau n'est écrite dans une génération ;
//   - nettoyage : une ancienne génération n'est supprimée que lorsqu'aucun client vivant n'y est épinglé et qu'aucune mise à jour n'est
//     en cours de préparation ou en attente.
// Constantes ci-dessous réécrites par `node tools/sw-manifest.js --write` (contrôlées par la CI).
const SW_GENERATION = 'g-12b7ea2fba596242';
const SW_SAFETY_POLICY_VERSION = 1;

const MANIFEST_PATH = 'precache-manifest.json';
const CACHE_PREFIX = 'homefit-coach-';
const LEGACY_CACHE_RE = /^homefit-coach-v\d+$/; // anciennes installations (v19, v20…) : nettoyées, jamais mélangées
const META_CACHE = 'hf-meta'; // épinglages client → génération (aucune donnée personnelle)
const RUNTIME_CACHE = 'hf-runtime'; // données dynamiques seules (communaute.json), réponses réussies uniquement
const DYNAMIC_PATHS = ['communaute.json'];
const MANDATORY_RESOURCES = ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js'];
const PREPARE_CONCURRENCY = 6;
const GENERATION_RE = /^g-[0-9a-f]{16}$/;

const cacheNameOf = (generation) => CACHE_PREFIX + generation;
const scopeUrl = () => self.registration.scope;
const keyOf = (relative) => new URL(relative, scopeUrl()).href;
const relativeOf = (url) => {
  const path = new URL(url, scopeUrl()).href.slice(scopeUrl().length).split('?')[0].split('#')[0];
  return path === '' ? 'index.html' : path;
};
const jsonResponse = (value) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });

// Une réponse n'entre dans un cache que si elle est RÉUSSIE (200), de même origine, sans redirection.
function isCacheable(response) {
  return !!response && response.ok === true && response.status === 200 && (response.type === 'basic' || response.type === 'default') && !response.redirected;
}

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Identifiant de génération : MÊME calcul que tools/sw-manifest.js (computeGeneration).
async function computeGeneration(resources, policyVersion) {
  const lines = resources.slice().sort((a, b) => (a.url < b.url ? -1 : 1)).map((r) => `${r.url}\t${r.hash}`);
  const encoded = new TextEncoder().encode(`policy=${policyVersion}\n${lines.join('\n')}`);
  return 'g-' + (await sha256Hex(encoded)).slice(0, 16);
}

// Validation complète d'un manifeste : forme, génération du worker, version de politique, ressources de sécurité, identifiant recalculé.
async function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || manifest.format !== 1 || !Array.isArray(manifest.resources) || !manifest.resources.length) throw new Error('manifeste invalide');
  if (manifest.generation !== SW_GENERATION) throw new Error('le manifeste appartient à une autre génération');
  if (manifest.safetyPolicyVersion !== SW_SAFETY_POLICY_VERSION) throw new Error('version de politique de sécurité incohérente');
  const seen = new Set();
  manifest.resources.forEach((r) => {
    if (!r || typeof r.url !== 'string' || !/^[0-9a-f]{64}$/.test(r.hash || '') || /^\/|\.\.|^[a-z]+:|\?/.test(r.url) || seen.has(r.url)) throw new Error('entrée de manifeste invalide');
    seen.add(r.url);
  });
  MANDATORY_RESOURCES.forEach((url) => { if (!seen.has(url)) throw new Error(`ressource de sécurité absente du manifeste : ${url}`); });
  if ((await computeGeneration(manifest.resources, manifest.safetyPolicyVersion)) !== manifest.generation) throw new Error('empreinte de génération incohérente');
  return manifest;
}

async function fetchManifest() {
  const response = await fetch(new Request(keyOf(MANIFEST_PATH), { cache: 'reload', redirect: 'error' }));
  if (!isCacheable(response)) throw new Error(`manifeste indisponible (HTTP ${response && response.status})`);
  return validateManifest(await response.json());
}

// Télécharge UNE ressource : réponse réussie obligatoire, empreinte exacte obligatoire. Aucune erreur n'est ignorée.
async function fetchVerified(entry) {
  const response = await fetch(new Request(keyOf(entry.url), { cache: 'reload', redirect: 'error' }));
  if (!isCacheable(response)) throw new Error(`${entry.url} : réponse non réussie (HTTP ${response && response.status})`);
  const body = await response.arrayBuffer();
  if ((await sha256Hex(body)) !== entry.hash) throw new Error(`${entry.url} : empreinte incorrecte (ressource d'une autre génération ?)`);
  return new Response(body, { status: 200, statusText: 'OK', headers: { 'content-type': response.headers.get('content-type') || 'application/octet-stream' } });
}

async function runPool(items, limit, task) {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await task(item);
    }
  });
  await Promise.all(workers);
}

// Lit le manifeste enregistré dans le cache d'une génération (marqueur de complétude) ; null si absent ou illisible.
async function readStoredManifest(generation) {
  try {
    if (!(await caches.has(cacheNameOf(generation)))) return null;
    const cache = await caches.open(cacheNameOf(generation));
    const response = await cache.match(keyOf(MANIFEST_PATH));
    return response ? await response.json() : null;
  } catch (e) {
    return null;
  }
}

// Une génération est complète si son marqueur existe, correspond à son nom, et si TOUTES ses ressources sont présentes.
async function isGenerationComplete(generation) {
  const manifest = await readStoredManifest(generation);
  if (!manifest || manifest.generation !== generation || !Array.isArray(manifest.resources)) return false;
  const cache = await caches.open(cacheNameOf(generation));
  for (const entry of manifest.resources) {
    if (!(await cache.match(keyOf(entry.url)))) return false;
  }
  return true;
}

// Préparation atomique. Retourne le manifeste ; en cas d'échec : supprime SEULEMENT le cache incomplet de cette génération et relance l'erreur.
// Une seule préparation à la fois : l'installation, l'activation et la réparation automatique ne se marchent plus dessus
// (sinon l'une supprimait le cache partiel que l'autre était en train de remplir).
let preparing = null;
function prepareGeneration() {
  if (!preparing) preparing = prepareGenerationOnce().finally(() => { preparing = null; });
  return preparing;
}

async function prepareGenerationOnce() {
  const manifest = await fetchManifest();
  if (await isGenerationComplete(manifest.generation)) return manifest; // déjà prête (réinstallation idempotente)
  await caches.delete(cacheNameOf(manifest.generation)); // reste incomplet d'une préparation interrompue (notre propre cache uniquement)
  const cache = await caches.open(cacheNameOf(manifest.generation));
  try {
    await runPool(manifest.resources, PREPARE_CONCURRENCY, async (entry) => { await cache.put(keyOf(entry.url), await fetchVerified(entry)); });
    await cache.put(keyOf(MANIFEST_PATH), jsonResponse(manifest)); // marqueur écrit EN DERNIER
    if (!(await isGenerationComplete(manifest.generation))) throw new Error('génération incomplète après écriture');
  } catch (error) {
    await caches.delete(cacheNameOf(manifest.generation));
    throw error;
  }
  return manifest;
}

// ── Générations en usage : chaque page déclare (message HELLO) la génération qui l'a servie ──
let pins = null;
async function loadPins() {
  if (pins) return pins;
  pins = new Map();
  try {
    const cache = await caches.open(META_CACHE);
    const response = await cache.match(keyOf('__pins'));
    if (response) Object.entries(await response.json()).forEach(([id, generation]) => { if (GENERATION_RE.test(generation)) pins.set(id, generation); });
  } catch (e) { /* déclarations perdues : les pages se redéclarent au chargement suivant */ }
  return pins;
}
async function savePins() {
  try {
    const cache = await caches.open(META_CACHE);
    await cache.put(keyOf('__pins'), jsonResponse(Object.fromEntries(pins)));
  } catch (e) { /* meilleur effort */ }
}
async function declare(clientId, generation) {
  if (!clientId || !GENERATION_RE.test(generation || '')) return;
  (await loadPins()).set(clientId, generation);
  await savePins();
}

// Générations encore utilisées par un client vivant.
async function generationsInUse() {
  const map = await loadPins();
  const live = new Set((await self.clients.matchAll({ includeUncontrolled: true })).map((c) => c.id));
  let changed = false;
  [...map.keys()].forEach((id) => { if (!live.has(id)) { map.delete(id); changed = true; } });
  if (changed) await savePins();
  return new Set(map.values());
}

// Nettoyage : jamais la génération active, jamais une génération déclarée par un client vivant, jamais pendant qu'une mise à jour
// est en préparation ou en attente (son cache ne doit pas être supprimé).
async function cleanup() {
  if (self.registration.installing || self.registration.waiting) return [];
  const keep = new Set([cacheNameOf(SW_GENERATION)]);
  (await generationsInUse()).forEach((generation) => keep.add(cacheNameOf(generation)));
  const removed = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(CACHE_PREFIX) || keep.has(name)) continue;
    await caches.delete(name);
    removed.push(name);
  }
  return removed;
}

self.addEventListener('install', (event) => {
  // PAS de skipWaiting : une nouvelle génération n'est activée qu'à la demande explicite de la page (message SKIP_WAITING).
  event.waitUntil(prepareGeneration());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const hadPrevious = (await caches.keys()).some((name) => name.startsWith(CACHE_PREFIX) && name !== cacheNameOf(SW_GENERATION));
    // Ce worker sert sa génération : si elle est incomplète (cache évincé), on tente de la reconstruire ; sinon les pages passent par
    // le réseau (jamais un mélange de générations).
    if (!(await isGenerationComplete(SW_GENERATION))) {
      try { await prepareGeneration(); } catch (e) { /* servi par le réseau tant que la génération n'est pas prête */ }
    }
    if (!hadPrevious) await self.clients.claim(); // première installation seulement
    await cleanup();
  })());
});

// Document HTML d'une génération : les balises <script> et <link> vers des ressources de CETTE génération reçoivent `?g=<génération>`.
function tagDocument(html, manifest) {
  const urls = new Set(manifest.resources.map((r) => r.url));
  return html.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")([^"?#:]+)(")/g, (match, open, url, close) => (urls.has(url) ? `${open}${url}?g=${manifest.generation}${close}` : match));
}

// Réparation : reconstruit en arrière-plan la génération de ce worker quand son cache a disparu (une seule tentative à la fois).
let repairing = null;
function repairGeneration() {
  if (!repairing) repairing = prepareGeneration().catch(() => null).finally(() => { repairing = null; });
  return repairing;
}

async function respondFromGeneration(request) {
  const relative = relativeOf(request.url);
  const isNavigation = request.mode === 'navigate';
  const requested = new URL(request.url).searchParams.get('g');
  // Une page porte la génération qui l'a servie : ses sous-ressources viennent de CETTE génération, jamais d'une autre.
  const generation = !isNavigation && requested && GENERATION_RE.test(requested) ? requested : SW_GENERATION;

  const manifest = await readStoredManifest(generation);
  if (!manifest) {
    // Génération absente ou incomplète (cache évincé par le navigateur, par exemple).
    // - Page, ou sous-ressource SANS étiquette `?g=` : la page est venue du réseau (non étiquetée), donc ses ressources viennent aussi du
    //   réseau (même déploiement) : le site reste entièrement fonctionnel, jamais une page sans style ni sans code.
    // - Sous-ressource ÉTIQUETÉE d'une génération absente : la page a été servie par cette génération qui a disparu ; on refuse plutôt
    //   que de mélanger avec le code d'un autre déploiement.
    if (isNavigation || !requested) {
      return fetch(request);
    }
    return /\.(js|css|html)$/.test(relative) ? Response.error() : fetch(request);
  }
  const listed = manifest.resources.some((r) => r.url === relative);
  if (!listed) {
    // Code non référencé par la génération : refusé (aucun mélange possible) ; le reste (hors précache) passe par le réseau.
    return /\.(js|css)$/.test(relative) ? Response.error() : fetch(request);
  }
  const cache = await caches.open(cacheNameOf(generation));
  const cached = await cache.match(keyOf(relative));
  if (!cached) return Response.error(); // ressource listée mais absente : génération corrompue, jamais de repli vers une autre génération
  if (isNavigation && relative.endsWith('.html')) {
    return new Response(tagDocument(await cached.text(), manifest), { status: 200, statusText: 'OK', headers: cached.headers });
  }
  return cached;
}

async function respondDynamic(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response)) (await caches.open(RUNTIME_CACHE)).put(request, response.clone());
    return response;
  } catch (e) {
    const cached = await (await caches.open(RUNTIME_CACHE)).match(request, { ignoreSearch: true });
    return cached || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(scopeUrl())) return;
  const relative = relativeOf(request.url);
  if (relative === 'sw.js' || relative === MANIFEST_PATH) return; // mises à jour : toujours réseau, jamais le cache
  if (DYNAMIC_PATHS.includes(relative)) {
    event.respondWith(respondDynamic(request));
    return;
  }
  event.respondWith(respondFromGeneration(request));
  if (request.mode === 'navigate') {
    event.waitUntil((async () => {
      if (!(await readStoredManifest(SW_GENERATION))) await repairGeneration(); // cache évincé : reconstruit pour les prochains chargements
      await cleanup();
    })());
  }
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const source = event.source;
  if (data.type === 'SKIP_WAITING') {
    if (source && source.type === 'window') self.skipWaiting(); // la page l'envoie sur demande explicite ou avant une séance
    return;
  }
  if (data.type === 'HELLO') {
    if (source && source.type === 'window') event.waitUntil(declare(source.id, data.generation));
    return;
  }
  if (data.type === 'GET_STATE' && event.ports && event.ports[0]) {
    event.waitUntil((async () => {
      // La page indique la génération qui l'a servie (lue dans l'URL de ses propres scripts) ; sinon on suppose la génération active.
      const page = GENERATION_RE.test(data.generation || '') ? data.generation : SW_GENERATION;
      if (source && source.type === 'window') await declare(source.id, page);
      const stored = await readStoredManifest(page);
      event.ports[0].postMessage({
        activeGeneration: SW_GENERATION,
        activePolicyVersion: SW_SAFETY_POLICY_VERSION,
        pinnedGeneration: page,
        pinnedPolicyVersion: stored ? stored.safetyPolicyVersion : null,
        complete: await isGenerationComplete(page),
      });
    })());
    return;
  }
  if (data.type === 'CLEANUP') event.waitUntil(cleanup());
});
