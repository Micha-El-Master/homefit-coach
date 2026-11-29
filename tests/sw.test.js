// Cohérence statique du précache (sous-lot 0b-5) : le manifeste est la source de vérité unique ; sw.js n'a plus de liste de ressources.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');
const tool = require('../tools/sw-manifest');

const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'precache-manifest.json'), 'utf8'));
const urls = manifest.resources.map((r) => r.url);
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const pageScripts = (file) => [...fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);

test('précache : le contrôle de cohérence complet passe sur le dépôt (manifeste à jour : npm run sw:write sinon)', () => {
  assert.deepStrictEqual(tool.check(ROOT).errors, []);
});

test('précache : sw.js n\'a aucune liste de ressources (une seule source de vérité : le manifeste)', () => {
  assert.doesNotMatch(sw, /const ASSETS\b/);
  assert.match(sw, /const SW_GENERATION = 'g-[0-9a-f]{16}';/);
});

test('précache : chaque fichier listé existe et chaque page, script, style et icône du dépôt est listé', () => {
  assert.deepStrictEqual(urls.filter((f) => !fs.existsSync(path.join(ROOT, f))), []);
  assert.deepStrictEqual(pages.filter((f) => !urls.includes(f)), []);
  assert.deepStrictEqual(fs.readdirSync(path.join(ROOT, 'js')).map((f) => 'js/' + f).filter((f) => !urls.includes(f)), []);
  assert.ok(urls.includes('css/style.css'));
  ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'manifest.json'].forEach((f) => assert.ok(urls.includes(f), f));
  assert.ok(!urls.includes('sw.js') && !urls.includes('precache-manifest.json') && !urls.includes('communaute.json'), 'ni le worker, ni le manifeste, ni les données dynamiques');
});

test('précache : les scripts de sécurité sont obligatoires et précachés', () => {
  ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js'].forEach((file) => assert.ok(urls.includes(file), `${file} absent du précache`));
  tool.MANDATORY_RESOURCES.forEach((file) => assert.ok(urls.includes(file), file));
});

test('précache : tout script référencé par une page est précaché (aucune page ne dépend d\'un script absent hors ligne)', () => {
  const missing = [];
  pages.forEach((page) => pageScripts(page).forEach((src) => { if (!urls.includes(src)) missing.push(`${page} -> ${src}`); }));
  assert.deepStrictEqual(missing, []);
});

test('précache : les scripts de sécurité sont chargés dans l\'ordre réel (safety, intensité, politique, interface) sur chaque page', () => {
  const order = tool.SAFETY_LOAD_ORDER;
  let checked = 0;
  pages.forEach((page) => {
    const scripts = pageScripts(page);
    const present = order.filter((file) => scripts.includes(file));
    if (present.length < 2) return;
    const positions = present.map((file) => scripts.indexOf(file));
    assert.deepStrictEqual(positions, [...positions].sort((a, b) => a - b), `${page} : ordre de chargement`);
    if (scripts.includes('js/safety-ui.js')) assert.ok(scripts.includes('js/safety-policy.js'), `${page} : interface sans politique`);
    checked++;
  });
  assert.ok(checked >= 5, `pages vérifiées : ${checked}`);
});

test('versions : SAFETY_POLICY_VERSION est unique et identique dans le moteur, le manifeste, sw.js et les composants', () => {
  const policy = fs.readFileSync(path.join(ROOT, 'js/safety-policy.js'), 'utf8');
  assert.strictEqual((policy.match(/^const SAFETY_POLICY_VERSION = \d+;/gm) || []).length, 1, 'une seule déclaration');
  const version = tool.readPolicyVersion(ROOT);
  assert.ok(Number.isInteger(version));
  assert.strictEqual(manifest.safetyPolicyVersion, version);
  assert.strictEqual(tool.readSwConstants(sw).safetyPolicyVersion, version);
  assert.strictEqual(tool.readSwConstants(sw).generation, manifest.generation);
  ['js/safety.js', 'js/safety-intensity.js', 'js/safety-ui.js'].forEach((file) => {
    assert.match(fs.readFileSync(path.join(ROOT, file), 'utf8'), new RegExp(`__hfSafetyComponents[^;]*\\{ (safety|intensity|ui): ${version} \\}`), `${file} enregistre la version ${version}`);
  });
});

test('génération : l\'identifiant est déterministe, dépend des empreintes ET de la version de politique', () => {
  const g = tool.computeGeneration(manifest.resources, manifest.safetyPolicyVersion);
  assert.strictEqual(g, manifest.generation);
  assert.strictEqual(tool.computeGeneration(manifest.resources.slice().reverse(), manifest.safetyPolicyVersion), g, 'indépendant de l\'ordre');
  assert.notStrictEqual(tool.computeGeneration(manifest.resources, manifest.safetyPolicyVersion + 1), g);
  const changed = manifest.resources.map((r, i) => (i === 0 ? { ...r, hash: '0'.repeat(64) } : r));
  assert.notStrictEqual(tool.computeGeneration(changed, manifest.safetyPolicyVersion), g);
});

test('manifeste : aucune donnée personnelle ni de santé (url + empreinte seulement)', () => {
  assert.deepStrictEqual(Object.keys(manifest).sort(), ['format', 'generation', 'resources', 'safetyPolicyVersion']);
  manifest.resources.forEach((r) => assert.deepStrictEqual(Object.keys(r).sort(), ['hash', 'url']));
});
