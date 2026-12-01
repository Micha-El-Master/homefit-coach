// Construction du site de test (dist/) : seuls les fichiers publics y entrent, avec les empreintes du manifeste ; une version incohérente
// n'est jamais construite ; la configuration Cloudflare sert les fichiers sous leur nom exact.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { buildSite, HEADERS } = require('../tools/build-site.js');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'precache-manifest.json'), 'utf8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hfc-build-'));
const walk = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))]));
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('le site construit contient exactement les ressources du manifeste, le Service Worker et les données dynamiques, avec les bonnes empreintes', () => {
  const out = tmp();
  const result = buildSite({ out });
  const files = walk(out).sort();
  const expected = [...manifest.resources.map((r) => r.url), 'sw.js', 'precache-manifest.json', 'communaute.json', '_headers'].sort();
  assert.deepStrictEqual(files, expected);
  assert.strictEqual(result.files, expected.length - 1);
  for (const r of manifest.resources) assert.strictEqual(sha(path.join(out, r.url)), r.hash, r.url);
  fs.rmSync(out, { recursive: true, force: true });
});

test('rien d\'interne n\'est publié : ni tests, ni outils, ni documentation, ni dépendances, ni configuration', () => {
  const out = tmp();
  buildSite({ out });
  const files = walk(out);
  for (const f of files) {
    assert.ok(!/^(tests|tools|docs|node_modules|test-results|\.github|\.git)\//.test(f), f);
    assert.ok(!['package.json', 'package-lock.json', 'wrangler.jsonc', 'serve.js', 'playwright.config.js', 'README.md'].includes(f), f);
  }
  fs.rmSync(out, { recursive: true, force: true });
});

test('en-têtes : jamais indexé par les moteurs de recherche, Service Worker et manifeste toujours revalidés', () => {
  const out = tmp();
  buildSite({ out });
  const headers = fs.readFileSync(path.join(out, '_headers'), 'utf8');
  assert.strictEqual(headers, HEADERS);
  assert.match(headers, /X-Robots-Tag: noindex, nofollow/);
  assert.match(headers, /\/sw\.js\n\s+Cache-Control: no-cache/);
  assert.match(headers, /\/precache-manifest\.json\n\s+Cache-Control: no-cache/);
  fs.rmSync(out, { recursive: true, force: true });
});

test('une ressource modifiée sans régénérer le manifeste : construction refusée (jamais de version incohérente)', () => {
  const root = tmp();
  for (const f of [...manifest.resources.map((r) => r.url), 'sw.js', 'precache-manifest.json', 'communaute.json']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  }
  fs.appendFileSync(path.join(root, 'css/style.css'), '\n/* modifié */\n');
  assert.throws(() => buildSite({ root, out: tmp() }), /css\/style\.css.*empreinte différente/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('un fichier public manquant : construction refusée', () => {
  const root = tmp();
  for (const f of [...manifest.resources.map((r) => r.url), 'sw.js', 'precache-manifest.json']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  }
  assert.throws(() => buildSite({ root, out: tmp() }), /manquant : communaute\.json/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('configuration Cloudflare : fichiers servis sous leur nom exact (sans redirection), pas d\'URL d\'aperçu, dossier dist', () => {
  const text = fs.readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const cfg = JSON.parse(text);
  assert.strictEqual(cfg.name, 'homefit-staging');
  assert.strictEqual(cfg.assets.directory, './dist');
  assert.strictEqual(cfg.assets.html_handling, 'none');
  assert.strictEqual(cfg.assets.not_found_handling, 'none');
  assert.strictEqual(cfg.preview_urls, false);
  assert.ok(!('main' in cfg), 'site statique : aucun code serveur');
  assert.ok(!('d1_databases' in cfg) && !('vars' in cfg), 'le site de test ne porte ni base ni secret');
});
