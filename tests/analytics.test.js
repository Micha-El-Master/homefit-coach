// HomeFit Analytics (client) : refusé par défaut, adultes seulement, liste fermée d'événements, rien de sensible,
// état local jamais exporté, retrait effectif, panne sans effet sur l'application.
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('./helpers');

const NOW = new Date(2026, 9, 15, 12, 0, 0);
const J = JSON.stringify;
const NONE = { status: 'none', responded: true, limitations: [] };

function app({ endpoint = 'http://localhost:9/collect', fetchImpl } = {}) {
  const a = createApp({ now: NOW });
  a.profile({ startDate: '2026-08-17', safety: NONE });
  const calls = [];
  a.run(`globalThis.location = { hostname: 'localhost', pathname: '/dashboard.html' };
         globalThis.sessionStorage = { getItem: () => ${J(endpoint)} };
         globalThis.crypto = { getRandomValues: (b) => { for (let i = 0; i < b.length; i++) b[i] = (i * 7 + 3) % 256; return b; } };
         globalThis.navigator = { onLine: true };`);
  a.sandbox.__calls = calls;
  a.sandbox.fetch = fetchImpl || (async (url, opts) => { calls.push({ url, opts }); return { ok: true }; });
  return { a, calls };
}
const state = (a) => JSON.parse(a.store.hfc_analytics || 'null');
const queue = (a) => JSON.parse(a.store.hfc_analytics_queue || '[]');
const optIn = (a) => { a.run("analyticsSetAge('adult')"); return a.run('analyticsGrant()'); };

test('par défaut : refusé, aucun état, aucune file, aucun envoi', async () => {
  const { a, calls } = app();
  assert.strictEqual(a.run('analyticsIsEnabled()'), false);
  assert.strictEqual(a.run("analyticsTrack('daily', {})"), false);
  a.run('analyticsInit()');
  await a.run('analyticsFlush()');
  assert.strictEqual(a.store.hfc_analytics, undefined);
  assert.strictEqual(a.store.hfc_analytics_queue, undefined);
  assert.strictEqual(calls.length, 0);
});

test('sans collecteur configuré : indisponible, même pour un adulte', () => {
  const { a } = app({ endpoint: 'off' }); // valeur de développement invalide : collecteur indisponible
  a.run("analyticsSetAge('adult')");
  assert.strictEqual(a.run('analyticsAvailable()'), false);
  assert.strictEqual(a.run('analyticsGrant()'), false);
  assert.strictEqual(a.store.hfc_analytics && state(a).consent, false);
});

// sessionStorage simulé clé par clé (la surcharge d'adresse et la simulation d'environnement sont deux clés distinctes).
const session = (a, map) => a.run(`globalThis.sessionStorage = { getItem: (k) => (${J(map)}[k] ?? null) }`);
const atHost = (a, host) => a.run(`globalThis.location = { hostname: ${J(host)}, pathname: '/dashboard.html' }`);
const PROD_HOST = 'micha-el-master.github.io';
const STAGING_HOST = 'homefit-staging.homefit-app.workers.dev';

test('environnements : production et test ont chacun leur collecteur (https, /collect, hôtes différents)', () => {
  const { a } = app();
  const envs = a.run('APP_ENVIRONMENTS');
  assert.deepStrictEqual(Object.keys(envs).sort(), [STAGING_HOST, PROD_HOST].sort());
  const prod = new URL(envs[PROD_HOST].endpoint);
  const staging = new URL(envs[STAGING_HOST].endpoint);
  assert.strictEqual(envs[PROD_HOST].name, 'production');
  assert.strictEqual(envs[STAGING_HOST].name, 'staging');
  for (const u of [prod, staging]) { assert.strictEqual(u.protocol, 'https:'); assert.strictEqual(u.pathname, '/collect'); }
  assert.strictEqual(prod.hostname, 'homefit-analytics.homefit-app.workers.dev');
  assert.strictEqual(staging.hostname, 'homefit-analytics-staging.homefit-app.workers.dev');
  assert.notStrictEqual(prod.hostname, staging.hostname, 'la version de test n\'envoie jamais à la production');
});

test('adresse publique de production : environnement « production » et son collecteur', () => {
  const { a } = app();
  atHost(a, PROD_HOST); session(a, {});
  assert.strictEqual(a.run('appEnvironment()'), 'production');
  assert.strictEqual(new URL(a.run('analyticsEndpoint()')).hostname, 'homefit-analytics.homefit-app.workers.dev');
});

test('adresse de test : environnement « staging » et SON collecteur, jamais celui de la production', () => {
  const { a } = app();
  atHost(a, STAGING_HOST); session(a, {});
  assert.strictEqual(a.run('appEnvironment()'), 'staging');
  assert.strictEqual(new URL(a.run('analyticsEndpoint()')).hostname, 'homefit-analytics-staging.homefit-app.workers.dev');
});

test('adresse inconnue (copie, nouveau domaine, aperçu) : aucun collecteur, Analytics indisponible même pour un adulte', () => {
  for (const host of ['example.com', 'evil.example', 'micha-el-master.github.io.evil.example', 'preview-123.homefit-staging.homefit-app.workers.dev', '']) {
    const { a } = app();
    atHost(a, host); session(a, {});
    assert.strictEqual(a.run('appEnvironment()'), 'unknown', host);
    assert.strictEqual(a.run('analyticsEndpoint()'), '', host);
    a.run("analyticsSetAge('adult')");
    assert.strictEqual(a.run('analyticsAvailable()'), false, host);
    assert.strictEqual(a.run('analyticsGrant()'), false, host);
  }
});

test('développement local : aucun collecteur par défaut ; la simulation d\'environnement ne marche QUE sur localhost', () => {
  const { a } = app();
  atHost(a, 'localhost'); session(a, {});
  assert.strictEqual(a.run('appEnvironment()'), 'development');
  assert.strictEqual(a.run('analyticsEndpoint()'), '', 'jamais le collecteur réel depuis un poste de développement');
  session(a, { hfc_dev_env: 'staging' });
  assert.strictEqual(a.run('appEnvironment()'), 'staging');
  assert.strictEqual(new URL(a.run('analyticsEndpoint()')).hostname, 'homefit-analytics-staging.homefit-app.workers.dev');
  session(a, { hfc_dev_env: 'production' });
  assert.strictEqual(a.run('appEnvironment()'), 'production');
  // En ligne, la simulation est ignorée : une adresse inconnue reste inconnue, la production reste la production.
  atHost(a, 'example.com'); session(a, { hfc_dev_env: 'production', hfc_analytics_dev_endpoint: 'https://evil.example/collect' });
  assert.strictEqual(a.run('appEnvironment()'), 'unknown');
  assert.strictEqual(a.run('analyticsEndpoint()'), '');
  atHost(a, STAGING_HOST); session(a, { hfc_dev_env: 'production', hfc_analytics_dev_endpoint: 'https://evil.example/collect' });
  assert.strictEqual(a.run('appEnvironment()'), 'staging');
  assert.strictEqual(new URL(a.run('analyticsEndpoint()')).hostname, 'homefit-analytics-staging.homefit-app.workers.dev');
});

test('en production la surcharge de développement est IGNORÉE (seul l\'hôte configuré est utilisable)', () => {
  const { a } = app({ endpoint: 'https://evil.example/collect' });
  a.run("globalThis.location = { hostname: 'micha-el-master.github.io', pathname: '/homefit-coach/dashboard.html' }");
  assert.strictEqual(new URL(a.run('analyticsEndpoint()')).hostname, 'homefit-analytics.homefit-app.workers.dev');
  a.run("analyticsSetAge('adult')");
  assert.strictEqual(a.run('analyticsIsEnabled()'), false, 'toujours refusé par défaut');
});

test('adresse non sûre refusée (http distant, schéma exotique)', () => {
  for (const bad of ['http://example.com/c', 'javascript:alert(1)', 'ftp://x/y', 'pas une url']) {
    const { a } = app({ endpoint: bad });
    a.run("analyticsSetAge('adult')");
    assert.strictEqual(a.run('analyticsEndpoint()'), '', bad);
    assert.strictEqual(a.run('analyticsGrant()'), false, bad);
  }
});

test('mineur ou âge non précisé : jamais de consentement possible', () => {
  for (const age of ['minor', 'unknown']) {
    const { a } = app();
    a.run(`analyticsSetAge(${J(age)})`);
    assert.strictEqual(a.run('analyticsAvailable()'), false);
    assert.strictEqual(a.run('analyticsGrant()'), false);
    assert.strictEqual(state(a).consent, false);
    assert.strictEqual(state(a).installId, undefined);
  }
});

test('âge sans réponse ou invalide : refusé', () => {
  const { a } = app();
  assert.strictEqual(a.run("analyticsSetAge('maybe')"), false);
  assert.strictEqual(a.run('analyticsGrant()'), false);
});

test('devenir mineur après consentement : retrait immédiat (identifiant et file supprimés)', () => {
  const { a } = app();
  assert.strictEqual(optIn(a), true);
  assert.ok(queue(a).length > 0);
  a.run("analyticsSetAge('minor')");
  assert.strictEqual(a.store.hfc_analytics_queue, undefined);
  assert.deepStrictEqual(state(a), { age: 'minor', consent: false });
  assert.strictEqual(a.run('analyticsIsEnabled()'), false);
});

test('consentement : identifiant pseudonyme créé seulement maintenant, first_open + daily en file', () => {
  const { a } = app();
  assert.strictEqual(optIn(a), true);
  const s = state(a);
  assert.match(s.installId, /^[0-9a-f]{32}$/);
  assert.deepStrictEqual(queue(a).map((e) => e.ev), ['first_open', 'daily']);
  a.run('analyticsInit()'); // pas de doublon le même jour
  assert.deepStrictEqual(queue(a).map((e) => e.ev), ['first_open', 'daily']);
});

test('retrait : identifiant, file et compteurs supprimés, plus aucun envoi', async () => {
  const { a, calls } = app();
  optIn(a);
  a.run('analyticsWithdraw()');
  assert.strictEqual(a.store.hfc_analytics_queue, undefined);
  assert.deepStrictEqual(state(a), { age: 'adult', consent: false });
  assert.strictEqual(a.run("analyticsTrack('daily', {})"), false);
  await a.run('analyticsFlush()');
  assert.strictEqual(calls.length, 0);
});

test('liste fermée : événement inconnu, champ en trop, champ invalide → abandonnés entièrement', () => {
  const { a } = app();
  optIn(a);
  a.run('analyticsFlush = async () => false');
  const before = queue(a).length;
  const bad = [
    ["'checkin_answers'", '{}'], ["'readiness_score'", '{ score: 80 }'], ["'kegel_done'", '{}'], ["'fasting'", '{}'],
    ["'daily'", '{ extra: 1 }'], ["'error'", "{ code: 'js_error', page: 'dashboard', message: 'boom' }"],
    ["'error'", "{ code: 'Erreur: douleur', page: 'dashboard' }"], ["'error'", "{ code: 'js_error', page: 'kegel' }"],
    ["'error'", "{ code: 'js_error' }"], ["'perf'", "{ metric: 'load', ms: -1 }"], ["'perf'", "{ metric: 'load', ms: 'x' }"],
    ["'storage_fail'", "{ op: 'hfc_safety_suspension' }"], ["'checkin_completed'", '{ value: 4 }'], ["'checkin_completed'", '{ value: true, score: 83 }'],
    ["'checkin_completed'", '{}'], ["'__proto__'", '{}'], ["'toString'", '{}'], ['42', '{}'], ['null', '{}'],
  ];
  for (const [name, fields] of bad) assert.strictEqual(a.run(`analyticsTrack(${name}, ${fields})`), false, `${name} ${fields}`);
  assert.strictEqual(queue(a).length, before);
});

test('événements autorisés : forme exacte, durées arrondies à 100 ms, aucune autre donnée', () => {
  const { a } = app();
  optIn(a);
  const id = state(a).installId;
  a.run("analyticsTrack('error', { code: 'js_error', page: 'dashboard' })");
  a.run("analyticsTrack('perf', { metric: 'load', ms: 1234 })");
  a.run("analyticsTrack('storage_fail', { op: 'write' })");
  a.run("analyticsTrack('checkin_completed', { value: true })");
  const evs = queue(a).slice(2);
  const base = { v: 1, id, day: '2026-10-15' };
  assert.deepStrictEqual(evs, [
    { ...base, ev: 'error', code: 'js_error', page: 'dashboard' },
    { ...base, ev: 'perf', metric: 'load', ms: 1200 },
    { ...base, ev: 'storage_fail', op: 'write' },
    { ...base, ev: 'checkin_completed', value: true },
  ]);
});

test('check-in terminé : une seule fois par jour, jamais de réponse ni de score', () => {
  const { a } = app();
  optIn(a);
  assert.strictEqual(a.run('analyticsCheckinCompleted()'), true);
  assert.strictEqual(a.run('analyticsCheckinCompleted()'), false);
  const ev = queue(a).filter((e) => e.ev === 'checkin_completed');
  assert.deepStrictEqual(Object.keys(ev[0]).sort(), ['day', 'ev', 'id', 'v', 'value']);
});

test('page sensible jamais nommée', () => {
  const { a } = app();
  for (const p of ['kegel', 'test', 'checkin', 'checkin-history', 'nutrition', 'jeune']) {
    a.run(`globalThis.location = { hostname: 'localhost', pathname: '/${p}.html' }`);
    assert.strictEqual(a.run('analyticsPageName()'), 'other', p);
  }
  a.run("globalThis.location = { hostname: 'localhost', pathname: '/workout.html' }");
  assert.strictEqual(a.run('analyticsPageName()'), 'workout');
});

test('erreurs : limitées par jour', () => {
  const { a } = app();
  optIn(a);
  for (let i = 0; i < 20; i++) a.run("analyticsReportError('js_error')");
  assert.strictEqual(queue(a).filter((e) => e.ev === 'error').length, 5);
  for (let i = 0; i < 20; i++) a.run('analyticsStorageFail()');
  assert.strictEqual(queue(a).filter((e) => e.ev === 'storage_fail').length, 3);
});

test('échec d\'écriture local signalé sans nom de clé (et sans consentement : rien)', () => {
  const off = app();
  off.a.store.__failWrites = true;
  assert.strictEqual(off.a.run("writeJSON('hfc_profile', {})"), false);
  assert.strictEqual(off.a.store.hfc_analytics_queue, undefined);
  const { a } = app();
  optIn(a);
  const realSet = a.sandbox.localStorage.setItem;
  a.sandbox.localStorage.setItem = (k, v) => { if (k === 'hfc_safety_suspension') throw new Error('quota'); return realSet(k, v); };
  assert.strictEqual(a.run("writeJSON('hfc_safety_suspension', {})"), false);
  a.sandbox.localStorage.setItem = realSet;
  const ev = queue(a).find((e) => e.ev === 'storage_fail');
  assert.deepStrictEqual(ev, { v: 1, id: state(a).installId, ev: 'storage_fail', day: '2026-10-15', op: 'write' });
});

test('envoi : sans cookie, sans referrer, sans mise en cache, seulement la file ; file vidée après succès', async () => {
  const { a, calls } = app();
  optIn(a);
  await new Promise((r) => setTimeout(r, 20));
  calls.length = 0;
  const sentQueue = queue(a);
  assert.strictEqual(await a.run('analyticsFlush()'), true);
  assert.strictEqual(calls.length, 1);
  const { url, opts } = calls[0];
  assert.strictEqual(url, 'http://localhost:9/collect');
  assert.strictEqual(opts.method, 'POST');
  assert.strictEqual(opts.credentials, 'omit');
  assert.strictEqual(opts.referrerPolicy, 'no-referrer');
  assert.strictEqual(opts.cache, 'no-store');
  assert.deepStrictEqual(Object.keys(opts.headers), ['Content-Type']);
  assert.deepStrictEqual(JSON.parse(opts.body), { v: 1, events: sentQueue });
  assert.deepStrictEqual(queue(a), []);
});

test('collecteur en panne ou hors ligne : file conservée, aucune exception, application intacte', async () => {
  const down = app({ fetchImpl: async () => { throw new Error('réseau'); } });
  optIn(down.a);
  const n = queue(down.a).length;
  assert.strictEqual(await down.a.run('analyticsFlush()'), false);
  assert.strictEqual(queue(down.a).length, n);
  const err = app({ fetchImpl: async () => ({ ok: false }) });
  optIn(err.a);
  assert.strictEqual(await err.a.run('analyticsFlush()'), false);
  const off = app();
  optIn(off.a);
  off.a.run('globalThis.navigator = { onLine: false }');
  off.calls.length = 0;
  assert.strictEqual(await off.a.run('analyticsFlush()'), false);
  assert.strictEqual(off.calls.length, 0);
});

test('file bornée (50) et purgée au-delà de 7 jours', () => {
  const { a } = app();
  optIn(a);
  const old = { v: 1, id: 'x', ev: 'daily', day: '2026-10-01' };
  a.store.hfc_analytics_queue = J([old, ...Array.from({ length: 80 }, () => ({ v: 1, id: 'x', ev: 'daily', day: '2026-10-15' }))]);
  a.run("analyticsTrack('error', { code: 'js_error', page: 'other' })");
  const q = queue(a);
  assert.ok(q.length <= 50);
  assert.ok(!q.some((e) => e.day === '2026-10-01'));
});

test('état corrompu ou falsifié : retombe sur « refusé »', () => {
  const { a } = app();
  for (const bad of ['{', '[]', J({ age: 'adult', consent: true }), J({ age: 'minor', consent: true, installId: 'a'.repeat(32) }), J({ age: 'adult', consent: 'yes', installId: 'a'.repeat(32) }), J({ age: 'adult', consent: true, installId: '../etc' })]) {
    a.store.hfc_analytics = bad;
    assert.strictEqual(a.run('analyticsGetState().consent'), false, bad);
    assert.strictEqual(a.run('analyticsIsEnabled()'), false, bad);
  }
});

test('l\'état Analytics n\'est jamais exporté ni importé (pas de transfert d\'identifiant)', () => {
  const { a } = app();
  optIn(a);
  const exported = a.run('JSON.stringify(collectExportData())');
  assert.ok(!exported.includes('hfc_analytics'));
  assert.ok(!exported.includes(state(a).installId));
  assert.ok(!/analytics|installId/i.test(exported));
});

test('Analytics ne touche jamais la sécurité : aucun appel depuis les modules sensibles', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const sensitive = ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js', 'js/readiness.js', 'js/timer.js', 'js/workouts.js', 'js/exercises.js', 'kegel.html', 'test.html', 'nutrition.html', 'jeune.html', 'checkin-history.html'];
  for (const f of sensitive) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/analytics(Track|CheckinCompleted|ReportError)/.test(src), `${f} ne doit pas appeler Analytics`);
  }
  // Le seul appel hors du module est le fait « check-in terminé » (booléen).
  const checkin = fs.readFileSync(path.join(root, 'checkin.html'), 'utf8');
  assert.deepStrictEqual([...checkin.matchAll(/analytics\w+/g)].map((m) => m[0]).filter((v, i, arr) => arr.indexOf(v) === i), ['analyticsCheckinCompleted']);
});
