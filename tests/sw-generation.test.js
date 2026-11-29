// Service Worker à générations atomiques (sous-lot 0b-5) : le VRAI sw.js est exécuté dans un banc d'essai (API Cache en mémoire,
// réseau contrôlable). Aucune recherche de chaînes dans le code : on observe les caches et les réponses.
const test = require('node:test');
const assert = require('node:assert');
const { SCOPE, makeSite, makeCaches, makeNetwork, createWorker } = require('./helpers-sw');

const cacheOf = (site) => `homefit-coach-${site.generation}`;
const A = makeSite({ tag: 'a' });
const B = makeSite({ tag: 'b' });
const entries = (w, site) => w.caches.stores.get(cacheOf(site));
const text = async (r) => (r ? r.text() : null);

// ───────────── A. Manifeste ─────────────

test('manifeste : une génération valide s\'installe, toutes ses ressources et son marqueur sont dans SON cache', async () => {
  const w = createWorker(A);
  await w.install();
  assert.deepStrictEqual(w.cacheNames(), [cacheOf(A)]);
  assert.strictEqual(entries(w, A).size, A.manifest.resources.length + 1, 'ressources + manifeste (marqueur)');
  assert.strictEqual(w.state.skipWaiting, 0, 'aucune activation forcée');
});

test('manifeste : refusé s\'il appartient à une autre génération, si sa version de politique diffère, s\'il est altéré ou s\'il manque une ressource de sécurité', async () => {
  const cases = {
    'autre génération': (m) => ({ ...m, generation: 'g-ffffffffffffffff' }),
    'version de politique': (m) => ({ ...m, safetyPolicyVersion: 2 }),
    'empreinte d\'une ressource altérée': (m) => ({ ...m, resources: m.resources.map((r, i) => (i === 0 ? { ...r, hash: '1'.repeat(64) } : r)) }),
    'ressource de sécurité absente': (m) => ({ ...m, resources: m.resources.filter((r) => r.url !== 'js/safety-policy.js') }),
    'entrée sans empreinte': (m) => ({ ...m, resources: m.resources.map((r, i) => (i === 0 ? { url: r.url } : r)) }),
    'chemin absolu': (m) => ({ ...m, resources: [...m.resources, { url: '/etc/passwd', hash: '2'.repeat(64) }] }),
    'doublon': (m) => ({ ...m, resources: [...m.resources, m.resources[0]] }),
    'format inconnu': (m) => ({ ...m, format: 99 }),
  };
  for (const [label, mutate] of Object.entries(cases)) {
    const w = createWorker(A);
    w.net.site = { ...A, manifest: mutate(A.manifest) };
    await assert.rejects(w.install(), undefined, label);
    assert.deepStrictEqual(w.cacheNames(), [], `${label} : aucun cache créé`);
  }
});

test('manifeste : une ressource modifiée sans mise à jour de son empreinte fait échouer la préparation (aucun mélange)', async () => {
  const w = createWorker(A);
  w.net.overrides['js/app.js'] = { status: 200, body: '// app modifié sans régénérer le manifeste' };
  await assert.rejects(w.install(), /empreinte incorrecte/);
  assert.deepStrictEqual(w.cacheNames(), []);
});

// ───────────── B. Récupération ─────────────

test('récupération : HTTP 200 valide mis en cache ; 404, 500, redirection, réponse opaque et erreur réseau jamais', async () => {
  const w = createWorker(A);
  await w.install();
  assert.strictEqual(entries(w, A).size, A.manifest.resources.length + 1);
  const failures = {
    '404': { status: 404 }, '500': { status: 500 }, '503': { status: 503 },
    'redirection': { status: 200, body: A.files['js/safety-ui.js'], redirected: true }, // contenu exact : seule la redirection est en cause
    'opaque': { status: 200, body: A.files['js/safety-ui.js'], type: 'opaque' },
  };
  for (const [label, override] of Object.entries(failures)) {
    const x = createWorker(A);
    x.net.overrides['js/safety-ui.js'] = override;
    await assert.rejects(x.install(), undefined, label);
    assert.deepStrictEqual(x.cacheNames(), [], `${label} : rien n'entre dans le cache`);
  }
  const offline = createWorker(A);
  offline.net.fail['css/style.css'] = true;
  await assert.rejects(offline.install());
  assert.deepStrictEqual(offline.cacheNames(), [], 'erreur réseau : génération non validée');
  const noManifest = createWorker(A);
  noManifest.net.overrides['precache-manifest.json'] = { status: 404 };
  await assert.rejects(noManifest.install(), /manifeste indisponible/);
});

test('récupération : une ressource manquante annule toute la préparation et supprime uniquement le cache incomplet', async () => {
  const caches = makeCaches();
  const first = createWorker(A, { caches });
  await first.install();
  await first.activate();
  const second = createWorker(B, { caches, network: first.net });
  second.net.site = B;
  second.net.overrides['js/safety-policy.js'] = { status: 404 };
  await assert.rejects(second.install());
  assert.deepStrictEqual(second.cacheNames().filter((n) => n.startsWith('homefit-coach-')), [cacheOf(A)], 'génération précédente intacte, génération B absente');
  assert.strictEqual(entries(first, A).size, A.manifest.resources.length + 1);
});

// ───────────── C. Atomicité ─────────────

test('atomicité : une génération partielle (erreur en milieu de préparation) n\'est jamais exposée ni activée', async () => {
  const caches = makeCaches();
  const first = createWorker(A, { caches });
  await first.install();
  await first.activate();
  const net = first.net;
  net.site = B;
  const second = createWorker(B, { caches, network: net });
  let count = 0;
  const realFetch = net.fetch;
  net.fetch = async (input) => { if (++count === 5) throw new TypeError('coupure réseau en pleine préparation'); return realFetch(input); };
  second.sandbox.fetch = net.fetch;
  await assert.rejects(second.install());
  assert.ok(!(await caches.has(cacheOf(B))), 'aucun reste de génération B');
  // L'ancienne génération sert toujours les pages
  const page = await first.fetch('workout.html', { mode: 'navigate' });
  assert.match(await text(page.response), /workout a/);
});

test('atomicité : une génération complète peut être activée ; le worker reste en attente (aucun skipWaiting automatique)', async () => {
  const w = createWorker(A);
  await w.install();
  assert.strictEqual(w.state.skipWaiting, 0);
  await w.activate();
  assert.strictEqual(w.state.claim, 1, 'première installation : prise en charge des pages ouvertes');
  const r = await w.fetch('index.html', { mode: 'navigate' });
  assert.match(await text(r.response), /index a/);
});

test('atomicité : SKIP_WAITING n\'est accepté que d\'une fenêtre', async () => {
  const w = createWorker(A);
  await w.install();
  await w.message({ type: 'SKIP_WAITING' }, { type: 'worker', id: 'w' });
  assert.strictEqual(w.state.skipWaiting, 0);
  await w.message({ type: 'SKIP_WAITING' }, { type: 'window', id: 'c1' });
  assert.strictEqual(w.state.skipWaiting, 1);
});

test('atomicité : aucune réponse réseau n\'est jamais écrite dans une génération (ressources non listées, pages inconnues)', async () => {
  const w = createWorker(A);
  await w.install();
  await w.activate();
  const before = entries(w, A).size;
  w.net.site = { ...A, files: { ...A.files, 'inconnu.txt': 'hors précache', 'images/nouvelle.png': 'png' } };
  await w.fetch('inconnu.txt');
  await w.fetch('images/nouvelle.png');
  assert.strictEqual(entries(w, A).size, before);
  assert.deepStrictEqual(w.cacheNames().filter((n) => n.startsWith('homefit-coach-')), [cacheOf(A)]);
});

test('atomicité : un script non référencé par la génération est refusé (jamais pris sur le réseau, donc jamais mélangé)', async () => {
  const w = createWorker(A);
  await w.install();
  await w.activate();
  w.net.site = { ...A, files: { ...A.files, 'js/nouveau.js': '// nouveau' } };
  const r = await w.fetch('js/nouveau.js', { clientId: 'c1' });
  assert.strictEqual(r.response.type, 'error');
  assert.ok(!w.net.requests.includes('js/nouveau.js'), 'aucune requête réseau pour du code hors génération');
});

test('atomicité : une ressource listée mais absente du cache (corruption) n\'est jamais remplacée par une autre génération ni par le réseau', async () => {
  const w = createWorker(A);
  await w.install();
  await w.activate();
  await entries(w, A).delete(`${SCOPE}js/app.js`);
  const r = await w.fetch('js/app.js', { clientId: 'c1' });
  assert.strictEqual(r.response.type, 'error');
});

test('atomicité : aucun mélange — le document porte sa génération (?g=), ses sous-ressources viennent de CETTE génération', async () => {
  const caches = makeCaches();
  const net = makeNetwork(() => A);
  const wa = createWorker(A, { caches, network: net, clients: ['tabA'] });
  await wa.install();
  await wa.activate();
  const docA = await text((await wa.fetch('workout.html', { mode: 'navigate' })).response);
  assert.match(docA, new RegExp(`<script src="js/safety\\.js\\?g=${A.generation}"></script>`));
  // La génération B est préparée puis activée (autre worker, mêmes caches) pendant que l'onglet A est ouvert
  net.site = B;
  const wb = createWorker(B, { caches, network: net, clients: ['tabA', 'tabB'] });
  await wb.install();
  assert.ok(await caches.has(cacheOf(A)) && await caches.has(cacheOf(B)), 'deux générations coexistent');
  await wb.message({ type: 'HELLO', generation: A.generation }, { type: 'window', id: 'tabA' }); // l'onglet A déclare sa génération
  await wb.activate();
  assert.ok(await caches.has(cacheOf(A)), "la génération A n'est pas supprimée : l'onglet A en dépend");
  // L'onglet A continue de recevoir A (ses URL portent ?g=A) ; un nouvel onglet reçoit B ; jamais l'inverse
  assert.match(await text((await wb.fetch(`js/app.js?g=${A.generation}`)).response), /app a/);
  assert.match(await text((await wb.fetch(`js/safety.js?g=${A.generation}`)).response), /safety a v1/);
  const docB = await text((await wb.fetch('workout.html', { mode: 'navigate' })).response);
  assert.match(docB, /workout b/);
  assert.match(docB, new RegExp(`js/safety\\.js\\?g=${B.generation}`));
  assert.match(await text((await wb.fetch(`js/app.js?g=${B.generation}`)).response), /app b/);
  assert.match(await text((await wb.fetch('js/app.js')).response), /app b/, 'sans marque : génération active');
});

test('document : seules les balises vers des ressources de la génération sont marquées (externes, inconnues et ancres inchangées)', async () => {
  const w = createWorker(A);
  await w.install();
  await w.activate();
  const doc = await text((await w.fetch('index.html', { mode: 'navigate' })).response);
  assert.match(doc, new RegExp(`src="js/app\\.js\\?g=${A.generation}"`));
  assert.match(doc, new RegExp(`href="css/style\\.css\\?g=${A.generation}"`));
  assert.match(doc, /src="https:\/\/cdn\.test\/x\.js"/, 'script externe inchangé');
  assert.match(doc, /src="js\/inconnu\.js"/, 'ressource hors génération inchangée (et refusée à la demande)');
  const unknown = await w.fetch('js/inconnu.js');
  assert.strictEqual(unknown.response.type, 'error');
});

test('génération demandée : une génération absente ou falsifiée ne sert jamais le code (ni par repli sur une autre génération)', async () => {
  const w = createWorker(A);
  await w.install();
  await w.activate();
  for (const g of ['g-0000000000000000', 'g-pasunegeneration', '../g-x', `${A.generation}x`]) {
    const r = await w.fetch(`js/app.js?g=${g}`);
    if (/^g-[0-9a-f]{16}$/.test(g)) assert.strictEqual(r.response.type, 'error', `${g} : génération inconnue refusée`);
    else assert.match(await text(r.response), /app a/, `${g} : valeur invalide ignorée, génération active`);
  }
});

test("nettoyage : jamais la génération active, jamais une génération déclarée par un onglet vivant ; supprimée quand plus aucun onglet ne l'utilise", async () => {
  const caches = makeCaches();
  const net = makeNetwork(() => A);
  const wa = createWorker(A, { caches, network: net, clients: ['tabA'] });
  await wa.install();
  await wa.activate();
  await wa.message({ type: 'HELLO', generation: A.generation }, { type: 'window', id: 'tabA' });
  net.site = B;
  const wb = createWorker(B, { caches, network: net, clients: ['tabA'] });
  await wb.install();
  await wb.activate();
  assert.deepStrictEqual((await caches.keys()).filter((n) => n.startsWith('homefit-coach-')).sort(), [cacheOf(A), cacheOf(B)].sort());
  // L'onglet A est fermé : le nettoyage supprime A, jamais B
  wb.clients.length = 0;
  await wb.message({ type: 'CLEANUP' });
  assert.deepStrictEqual((await caches.keys()).filter((n) => n.startsWith('homefit-coach-')), [cacheOf(B)]);
});

test('nettoyage : jamais pendant qu\'une mise à jour est en préparation ou en attente (son cache ne doit pas être supprimé)', async () => {
  const caches = makeCaches();
  const net = makeNetwork(() => A);
  const wa = createWorker(A, { caches, network: net, installing: true });
  await wa.install();
  await caches.open('homefit-coach-g-futur'); // cache d'une génération en cours de préparation par un autre worker
  await wa.message({ type: 'CLEANUP' });
  assert.ok(await caches.has('homefit-coach-g-futur'));
  const waiting = createWorker(A, { caches, network: net, waiting: true });
  await waiting.message({ type: 'CLEANUP' });
  assert.ok(await caches.has('homefit-coach-g-futur'));
});

test('nettoyage : les anciennes installations (v19, v20…) sont supprimées à l\'activation, sans toucher à la génération active', async () => {
  const caches = makeCaches();
  await caches.open('homefit-coach-v20');
  await caches.open('homefit-coach-v19');
  const w = createWorker(A, { caches });
  await w.install();
  await w.activate();
  assert.deepStrictEqual((await caches.keys()).filter((n) => n.startsWith('homefit-coach-')), [cacheOf(A)]);
  assert.strictEqual(w.state.claim, 0, 'il existait une installation précédente : pas de prise en charge forcée des pages');
});

test('reprise : une préparation interrompue (cache incomplet laissé par un redémarrage) est refaite proprement', async () => {
  const caches = makeCaches();
  const leftover = await caches.open(cacheOf(A));
  await leftover.put(`${SCOPE}index.html`, new Response('reste partiel', { status: 200 }));
  await leftover.put(`${SCOPE}js/ancien-script-supprime.js`, new Response('ressource supprimée à conserver ?', { status: 200 }));
  const w = createWorker(A, { caches });
  await w.install();
  assert.strictEqual(entries(w, A).size, A.manifest.resources.length + 1, 'aucune ressource supprimée n\'est conservée dans la génération');
  assert.ok(![...entries(w, A).keys()].some((k) => k.includes('ancien-script-supprime')));
  assert.match(await text(await (await caches.open(cacheOf(A))).match(`${SCOPE}index.html`)), /index a/);
  // Réinstallation d'une génération déjà complète : idempotente, aucun nouveau téléchargement
  const before = w.net.requests.length;
  await w.install();
  assert.strictEqual(w.net.requests.length - before, 1, 'seul le manifeste est relu');
});

test('reprise : après un échec de migration, une nouvelle tentative réussit sans résidu', async () => {
  const caches = makeCaches();
  const net = makeNetwork(() => A);
  const w1 = createWorker(A, { caches, network: net });
  await w1.install();
  await w1.activate();
  net.site = B;
  net.overrides['js/app.js'] = { status: 500 };
  const w2 = createWorker(B, { caches, network: net });
  await assert.rejects(w2.install());
  assert.ok(!(await caches.has(cacheOf(B))));
  delete net.overrides['js/app.js'];
  const w3 = createWorker(B, { caches, network: net });
  await w3.install();
  assert.ok(await caches.has(cacheOf(B)));
  assert.ok(await caches.has(cacheOf(A)), 'A intacte pendant tout le processus');
});

test('génération incomplète au moment de l\'activation (cache évincé) : page non étiquetée servie par le réseau (jamais sans code), ressource étiquetée refusée', async () => {
  const caches = makeCaches();
  const w = createWorker(A, { caches });
  await w.install();
  await caches.delete(cacheOf(A)); // évincé par le navigateur
  w.net.fail['js/app.js'] = true; // et impossible à reconstruire
  await w.activate();
  assert.ok(!(await caches.has(cacheOf(A))), 'pas de génération partielle');
  // Page venue du réseau (non étiquetée) : ses ressources viennent aussi du réseau (même déploiement), sinon le site s'affiche sans style ni code.
  delete w.net.fail['js/app.js'];
  const code = await w.fetch('js/app.js', { clientId: 'c1' });
  assert.strictEqual(await text(code.response), A.files['js/app.js'], 'code servi par le réseau');
  const css = await w.fetch('css/style.css', { clientId: 'c1' });
  assert.strictEqual(await text(css.response), A.files['css/style.css'], 'feuille de style servie par le réseau');
  // Ressource ÉTIQUETÉE d'une génération disparue : jamais mélangée avec un autre déploiement.
  const tagged = await w.fetch(`js/app.js?g=${A.generation}`, { clientId: 'c1' });
  assert.strictEqual(tagged.response.type, 'error', 'code étiqueté jamais servi hors génération');
});

// ───────────── Données dynamiques ─────────────

test('données dynamiques : communaute.json est réseau d\'abord, mis en cache seulement si réussi, jamais dans une génération', async () => {
  const w = createWorker(A);
  await w.install();
  await w.activate();
  w.net.site = { ...A, files: { ...A.files, 'communaute.json': '{"v":1}' } };
  const ok = await w.fetch('communaute.json');
  assert.strictEqual(await text(ok.response), '{"v":1}');
  w.net.fail['communaute.json'] = true;
  assert.strictEqual(await text((await w.fetch('communaute.json')).response), '{"v":1}', 'hors ligne : dernière réponse réussie');
  assert.ok(!entries(w, A) || ![...entries(w, A).keys()].some((k) => k.endsWith('communaute.json')));
  delete w.net.fail['communaute.json'];
  w.net.overrides['communaute.json'] = { status: 500 };
  await w.fetch('communaute.json');
  w.net.fail['communaute.json'] = true;
  delete w.net.overrides['communaute.json'];
  assert.strictEqual(await text((await w.fetch('communaute.json')).response), '{"v":1}', 'une réponse 500 n\'a pas écrasé la bonne');
});

test('fetch : sw.js et le manifeste ne passent jamais par le cache ; les requêtes non-GET et externes sont ignorées', async () => {
  const w = createWorker(A);
  await w.install();
  await w.activate();
  assert.strictEqual((await w.fetch('sw.js')).handled, false);
  assert.strictEqual((await w.fetch('precache-manifest.json')).handled, false);
  assert.strictEqual((await w.fetch('index.html', { method: 'POST' })).handled, false);
});

// ───────────── État de génération (cohérence côté page) ─────────────

test('état : la page peut vérifier la complétude et la version de politique de la génération qui la sert', async () => {
  const caches = makeCaches();
  const w = createWorker(A, { caches, clients: ['c1'] });
  await w.install();
  await w.activate();
  const state = await w.message({ type: 'GET_STATE', generation: A.generation }, { type: 'window', id: 'c1' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state)), { activeGeneration: A.generation, activePolicyVersion: 1, pinnedGeneration: A.generation, pinnedPolicyVersion: 1, complete: true });
  await caches.delete(cacheOf(A));
  const broken = await w.message({ type: 'GET_STATE', generation: A.generation }, { type: 'window', id: 'c1' });
  assert.strictEqual(broken.complete, false, 'génération disparue : incohérence détectée');
});

test('état : un onglet épinglé à une génération de politique v1 voit une politique active v2 (mise à jour incompatible détectable)', async () => {
  const caches = makeCaches();
  const net = makeNetwork(() => A);
  const wa = createWorker(A, { caches, network: net, clients: ['tabA'] });
  await wa.install();
  await wa.activate();
  await wa.message({ type: 'HELLO', generation: A.generation }, { type: 'window', id: 'tabA' });
  const V2 = makeSite({ tag: 'c', policyVersion: 2 });
  net.site = V2;
  const wc = createWorker(V2, { caches, network: net, clients: ['tabA'] });
  await wc.install();
  await wc.activate();
  const state = await wc.message({ type: 'GET_STATE', generation: A.generation }, { type: 'window', id: 'tabA' });
  assert.strictEqual(state.pinnedPolicyVersion, 1);
  assert.strictEqual(state.activePolicyVersion, 2);
  assert.strictEqual(state.complete, true);
});

test('état : une page dont la génération a disparu (jamais déclarée, nettoyée) est détectée comme incohérente — fail-closed', async () => {
  const caches = makeCaches();
  const net = makeNetwork(() => A);
  const wa = createWorker(A, { caches, network: net, clients: ['tabA'] });
  await wa.install();
  await wa.activate();
  const V2 = makeSite({ tag: 'c', policyVersion: 2 });
  net.site = V2;
  const wc = createWorker(V2, { caches, network: net, clients: ['tabA'] });
  await wc.install();
  await wc.activate(); // la page n'avait rien déclaré : sa génération est nettoyée
  const state = await wc.message({ type: 'GET_STATE', generation: A.generation }, { type: 'window', id: 'tabA' });
  assert.strictEqual(state.complete, false);
});

test('manifeste : un manifeste VALIDE mais d\'une autre génération (ex. servi par un cache du CDN) est refusé', async () => {
  const w = createWorker(A);
  w.net.site = B; // le serveur publie déjà la génération B (manifeste ET fichiers cohérents) alors que ce worker est celui de A
  await assert.rejects(w.install(), /manifeste appartient à une autre génération/);
  assert.deepStrictEqual(w.cacheNames(), [], 'aucune génération B construite par un worker A');
});

test('manifeste : une génération sans l\'un des scripts de sécurité est refusée, même si son identifiant est cohérent', async () => {
  for (const omitted of ['js/safety-policy.js', 'js/safety-ui.js', 'js/safety.js', 'js/safety-intensity.js']) {
    const incomplete = makeSite({ tag: 'z', omit: [omitted] });
    const w = createWorker(incomplete);
    await assert.rejects(w.install(), /ressource de sécurité absente/, omitted);
    assert.deepStrictEqual(w.cacheNames(), [], omitted);
  }
});

test('complétude : une ressource retirée d\'une génération « marquée » la rend incomplète ; une réinstallation la répare', async () => {
  const caches = makeCaches();
  const w = createWorker(A, { caches, clients: ['c1'] });
  await w.install();
  await w.activate();
  await entries(w, A).delete(`${SCOPE}js/safety-ui.js`);
  const state = await w.message({ type: 'GET_STATE', generation: A.generation }, { type: 'window', id: 'c1' });
  assert.strictEqual(state.complete, false, 'une seule ressource manquante suffit');
  const before = w.net.requests.length;
  await w.install(); // la génération n'est pas « déjà prête » : elle est reconstruite
  assert.ok(w.net.requests.length - before > 1, 'les ressources sont re-téléchargées');
  assert.strictEqual(entries(w, A).size, A.manifest.resources.length + 1);
  assert.strictEqual((await w.message({ type: 'GET_STATE', generation: A.generation }, { type: 'window', id: 'c1' })).complete, true);
});
