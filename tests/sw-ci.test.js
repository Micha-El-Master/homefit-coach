// Porte CI (sous-lot 0b-5) : le contrôle de cohérence et la porte médicale doivent RÉELLEMENT échouer sur chaque défaut critique.
// Chaque test copie le dépôt dans un dossier temporaire, y introduit un défaut, puis exécute les contrôles (fonctions ET ligne de commande).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT } = require('./helpers');
const tool = require('../tools/sw-manifest');
const gate = require('../tools/release-gate');

const SKIP = new Set(['node_modules', '.git', 'tests', 'docs', 'test-results', 'playwright-report', '.github', 'tools']);
function copyTree() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-ci-'));
  fs.readdirSync(ROOT, { withFileTypes: true }).forEach((entry) => {
    if (SKIP.has(entry.name)) return;
    const from = path.join(ROOT, entry.name);
    const to = path.join(tmp, entry.name);
    if (entry.isDirectory() && (entry.name === 'images' || entry.name === 'icons')) fs.symlinkSync(from, to); // lecture seule : inutile de copier
    else fs.cpSync(from, to, { recursive: true });
  });
  return tmp;
}
const edit = (root, file, fn) => { const p = path.join(root, file); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
const codes = (root) => tool.check(root).errors.map((e) => e.code);
const cli = (script, args, root) => spawnSync(process.execPath, [path.join(ROOT, 'tools', script), ...args], { env: { ...process.env, HOMEFIT_ROOT: root }, encoding: 'utf8' });

test('CI : une génération valide passe (fonction et ligne de commande)', () => {
  const root = copyTree();
  assert.deepStrictEqual(tool.check(root).errors, []);
  const run = cli('sw-manifest.js', ['--check'], root);
  assert.strictEqual(run.status, 0, run.stderr);
});

const MUTATIONS = [
  ['suppression d\'une ressource obligatoire (fichier supprimé)', (r) => fs.rmSync(path.join(r, 'js/safety-ui.js')), ['manifest-entry-without-file']],
  ['ressource obligatoire retirée du manifeste', (r) => edit(r, 'precache-manifest.json', (t) => JSON.stringify({ ...JSON.parse(t), resources: JSON.parse(t).resources.filter((x) => x.url !== 'js/safety-policy.js') })), ['resource-missing-from-manifest', 'mandatory-resource-missing', 'safety-script-missing']],
  ['empreinte incorrecte dans le manifeste', (r) => edit(r, 'precache-manifest.json', (t) => { const m = JSON.parse(t); m.resources[3].hash = 'a'.repeat(64); return JSON.stringify(m); }), ['hash-mismatch', 'generation-mismatch']],
  ['ressource modifiée sans régénérer le manifeste', (r) => edit(r, 'js/recap.js', (t) => t + '\n// modification\n'), ['hash-mismatch']],
  ['version de politique modifiée dans le code seulement', (r) => edit(r, 'js/safety-policy.js', (t) => t.replace('const SAFETY_POLICY_VERSION = 1;', 'const SAFETY_POLICY_VERSION = 2;')), ['policy-version-mismatch', 'component-version-mismatch']],
  ['version de politique incohérente dans le manifeste', (r) => edit(r, 'precache-manifest.json', (t) => t.replace('"safetyPolicyVersion": 1', '"safetyPolicyVersion": 7')), ['policy-version-mismatch', 'generation-mismatch', 'sw-policy-version-mismatch']],
  ['SAFETY_POLICY_VERSION absent', (r) => edit(r, 'js/safety-policy.js', (t) => t.replace('const SAFETY_POLICY_VERSION = 1;', '')), ['policy-version-missing']],
  ['constante de génération de sw.js périmée', (r) => edit(r, 'sw.js', (t) => t.replace(/const SW_GENERATION = '[^']*';/, "const SW_GENERATION = 'g-deadbeefdeadbeef';")), ['sw-generation-mismatch']],
  ['version de politique de sw.js incohérente', (r) => edit(r, 'sw.js', (t) => t.replace(/const SW_SAFETY_POLICY_VERSION = \d+;/, 'const SW_SAFETY_POLICY_VERSION = 9;')), ['sw-policy-version-mismatch']],
  ['seconde source de vérité réintroduite dans sw.js', (r) => edit(r, 'sw.js', (t) => t + "\nconst ASSETS = ['index.html'];\n"), ['sw-second-source-of-truth']],
  ['composant de sécurité d\'une autre version', (r) => edit(r, 'js/safety.js', (t) => t.replace('{ safety: 1 }', '{ safety: 2 }')), ['component-version-mismatch']],
  ['composant de sécurité sans enregistrement', (r) => edit(r, 'js/safety-intensity.js', (t) => t.replace(/globalThis\.__hfSafetyComponents = .*\n/, '')), ['component-version-missing']],
  ['page qui référence un script absent', (r) => edit(r, 'dashboard.html', (t) => t.replace('<script src="js/app.js"></script>', '<script src="js/fantome.js"></script><script src="js/app.js"></script>')), ['page-references-missing-file']],
  ['script ajouté et référencé mais absent du manifeste', (r) => { fs.writeFileSync(path.join(r, 'js/nouveau.js'), '// nouveau'); edit(r, 'dashboard.html', (t) => t.replace('<script src="js/app.js"></script>', '<script src="js/nouveau.js"></script><script src="js/app.js"></script>')); }, ['resource-missing-from-manifest', 'page-references-unlisted-resource']],
  ['entrée de manifeste dont le fichier a été supprimé (ressource supprimée conservée)', (r) => { fs.rmSync(path.join(r, 'js/badges.js')); edit(r, 'precache-manifest.json', (t) => t); }, ['manifest-entry-without-file']],
  ['page d\'activité sans moteur de sécurité', (r) => edit(r, 'kegel.html', (t) => t.replace('<script src="js/safety-policy.js"></script>\n', '')), ['activity-page-without-engine']],
  ['page d\'activité sans interface de sécurité', (r) => edit(r, 'workout.html', (t) => t.replace('<script src="js/safety-ui.js"></script>\n', '')), ['activity-page-without-ui']],
  ['scripts de sécurité chargés dans le désordre', (r) => edit(r, 'workout.html', (t) => t.replace('<script src="js/safety-intensity.js"></script>\n<script src="js/safety-policy.js"></script>', '<script src="js/safety-policy.js"></script>\n<script src="js/safety-intensity.js"></script>')), ['safety-scripts-order']],
  ['identifiant de génération falsifié', (r) => edit(r, 'precache-manifest.json', (t) => t.replace(/"generation": "g-[0-9a-f]+"/, '"generation": "g-0123456789abcdef"')), ['generation-mismatch', 'sw-generation-mismatch']],
  ['manifeste illisible', (r) => fs.writeFileSync(path.join(r, 'precache-manifest.json'), '{ pas du json'), ['manifest-unreadable']],
  ['manifeste absent', (r) => fs.rmSync(path.join(r, 'precache-manifest.json')), ['manifest-unreadable']],
  ['icône du manifeste web non précachée', (r) => edit(r, 'manifest.json', (t) => t.replace('icons/icon-192.png', 'icons/icon-inconnue.png')), ['hash-mismatch', 'manifest-icon-unlisted']],
];

for (const [label, mutate, expected] of MUTATIONS) {
  test(`CI : ${label} → échec`, () => {
    const root = copyTree();
    mutate(root);
    const found = codes(root);
    assert.ok(found.length > 0, 'aucun défaut détecté');
    expected.forEach((code) => assert.ok(found.includes(code), `code attendu ${code}, obtenu ${[...new Set(found)].join(', ')}`));
    const run = cli('sw-manifest.js', ['--check'], root);
    assert.strictEqual(run.status, 1, 'la ligne de commande doit échouer');
    assert.match(run.stderr, /ÉCHEC/);
  });
}

test('CI : régénérer le manifeste (npm run sw:write) corrige une ressource modifiée — et seulement elle', () => {
  const root = copyTree();
  edit(root, 'js/recap.js', (t) => t + '\n// modification\n');
  assert.ok(codes(root).includes('hash-mismatch'));
  const before = JSON.parse(fs.readFileSync(path.join(root, 'precache-manifest.json'), 'utf8'));
  const run = cli('sw-manifest.js', ['--write'], root);
  assert.strictEqual(run.status, 0, run.stderr);
  assert.deepStrictEqual(tool.check(root).errors, []);
  const after = JSON.parse(fs.readFileSync(path.join(root, 'precache-manifest.json'), 'utf8'));
  assert.notStrictEqual(after.generation, before.generation, 'une ressource modifiée change la génération');
  const changed = after.resources.filter((r, i) => r.hash !== before.resources[i].hash).map((r) => r.url);
  assert.deepStrictEqual(changed, ['js/recap.js']);
});

test('CI : un changement de version de politique cohérent partout produit une nouvelle génération valide', () => {
  const root = copyTree();
  edit(root, 'js/safety-policy.js', (t) => t.replace('const SAFETY_POLICY_VERSION = 1;', 'const SAFETY_POLICY_VERSION = 2;'));
  ['js/safety.js', 'js/safety-intensity.js', 'js/safety-ui.js'].forEach((f) => edit(root, f, (t) => t.replace(/\{ (safety|intensity|ui): 1 \}/, '{ $1: 2 }')));
  assert.ok(codes(root).includes('policy-version-mismatch'));
  cli('sw-manifest.js', ['--write'], root);
  assert.deepStrictEqual(tool.check(root).errors, []);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(root, 'precache-manifest.json'), 'utf8')).safetyPolicyVersion, 2);
});

// ───────────── Porte médicale de production ─────────────

test('porte médicale : l\'état actuel (12 paramètres, 31 classifications, 2 activités en attente) BLOQUE la production', () => {
  const pending = gate.collectPending(ROOT);
  assert.deepStrictEqual(gate.summarize(pending), { parameters: 12, intensities: 31, activities: 2 });
  const prod = cli('release-gate.js', ['--production'], ROOT);
  assert.strictEqual(prod.status, 1);
  assert.match(prod.stderr, /PRODUCTION BLOQUÉE/);
  const envProd = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'release-gate.js')], { env: { ...process.env, HOMEFIT_PRODUCTION: '1' }, encoding: 'utf8' });
  assert.strictEqual(envProd.status, 1);
});

test('porte médicale : en développement le rapport ne bloque pas, mais annonce que la production resterait bloquée', () => {
  const dev = cli('release-gate.js', [], ROOT);
  assert.strictEqual(dev.status, 0);
  assert.match(dev.stdout, /production resterait BLOQUÉE/);
});

test('porte médicale : basculer seulement le statut ne suffit pas — « validé » exige qui a validé et quand', () => {
  const root = copyTree();
  fs.mkdirSync(path.join(root, 'js'), { recursive: true });
  ['js/safety-policy.js', 'js/safety-intensity.js'].forEach((f) => edit(root, f, (t) => t.replace(/status: 'provisional'/g, "status: 'validated'")));
  assert.strictEqual(gate.collectPending(root).length, 12 + 31 + 2, 'statut seul : tout reste en attente');
  assert.strictEqual(cli('release-gate.js', ['--production'], root).status, 1);
  // Qui mais pas quand
  ['js/safety-policy.js', 'js/safety-intensity.js'].forEach((f) => edit(root, f, (t) => t.replace(/status: 'validated'/g, "status: 'validated', validatedBy: 'Relecteur'")));
  assert.strictEqual(gate.collectPending(root).length, 45);
});

test('porte médicale : quand TOUT est réellement validé (qui + quand), la porte s\'ouvre — mécanisme testé sur une copie, jamais sur le dépôt', () => {
  const root = copyTree();
  ['js/safety-policy.js', 'js/safety-intensity.js'].forEach((f) => edit(root, f, (t) => t.replace(/status: 'provisional'/g, "status: 'validated', validatedBy: 'Relecteur de test', validatedOn: '2026-01-01'")));
  assert.deepStrictEqual(gate.collectPending(root), []);
  assert.strictEqual(cli('release-gate.js', ['--production'], root).status, 0);
  // Un seul paramètre redevenu provisoire suffit à bloquer
  edit(root, 'js/safety-policy.js', (t) => t.replace("status: 'validated', validatedBy: 'Relecteur de test', validatedOn: '2026-01-01', needs", "status: 'provisional', needs"));
  assert.ok(gate.collectPending(root).length >= 1);
  assert.strictEqual(cli('release-gate.js', ['--production'], root).status, 1);
});

test('porte médicale : le dépôt lui-même ne contient aucune validation simulée (rien n\'est « validated »)', () => {
  const registries = gate.loadRegistries(ROOT);
  Object.values(registries).forEach((entries) => Object.values(entries).forEach((e) => assert.notStrictEqual(e.status, 'validated')));
});

const WORKFLOW = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
const jobBlock = (name) => { const m = WORKFLOW.match(new RegExp(`^  ${name}:\\n((?:    .*\\n|\\s*\\n)*)`, 'm')); return m ? m[1] : null; };

test('workflow CI : le travail production-gate existe, s\'exécute à chaque événement, sans condition ni dépendance contournable', () => {
  const gateJob = jobBlock('production-gate');
  assert.ok(gateJob, 'travail production-gate introuvable');
  assert.match(WORKFLOW, /^on:\n  push:\n    branches: \[main\]\n  pull_request:\n  workflow_dispatch:/m, 'pull request, push sur main, lancement manuel');
  assert.doesNotMatch(gateJob, /^\s+if:/m, 'une condition peut « ignorer » le contrôle (skipped = réussi pour GitHub)');
  assert.doesNotMatch(gateJob, /needs:/, 'pas de dépendance : un amont en échec ne doit pas « ignorer » la porte');
  assert.doesNotMatch(WORKFLOW, /continue-on-error/, 'aucun échec n\'est toléré');
  assert.doesNotMatch(gateJob, /\|\|\s*(true|:)|set \+e/, 'l\'échec ne peut pas être masqué');
  assert.match(gateJob, /- run: npm run sw:check\n\s+- run: npm run release:gate:production\s*$/);
});

test('workflow CI : les travaux test et browser exécutent les contrôles, le rapport médical (développement) ne bloque pas', () => {
  assert.match(jobBlock('test'), /npm run sw:check/);
  assert.match(jobBlock('test'), /npm run release:gate\n/);
  assert.match(jobBlock('test'), /npm test/);
  assert.match(jobBlock('browser'), /npm run test:browser/);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.scripts['release:gate:production'], 'node tools/release-gate.js --production');
  assert.strictEqual(pkg.scripts['release:gate'], 'node tools/release-gate.js');
  assert.strictEqual(pkg.scripts['sw:check'], 'node tools/sw-manifest.js --check');
  assert.ok(!/release:gate:production/.test(pkg.scripts.test + pkg.scripts['test:unit']), 'les tests locaux ne passent pas par la porte de production');
});

test('porte de production : exécutée comme la CI (npm run …), elle ÉCHOUE tant que des validations manquent et RÉUSSIT quand tout est validé (copie)', () => {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const run = (cwd, script) => spawnSync(npm, ['run', '--silent', script], { cwd, encoding: 'utf8', env: { ...process.env, HOMEFIT_ROOT: '' } });
  const real = run(ROOT, 'release:gate:production');
  assert.strictEqual(real.status, 1, 'production bloquée sur le dépôt réel');
  assert.match(real.stderr, /PRODUCTION BLOQUÉE/);
  assert.strictEqual(run(ROOT, 'sw:check').status, 0);
  assert.strictEqual(run(ROOT, 'release:gate').status, 0, 'mode développement : ne bloque pas');
  const root = copyTree();
  ['js/safety-policy.js', 'js/safety-intensity.js'].forEach((f) => edit(root, f, (t) => t.replace(/status: 'provisional'/g, "status: 'validated', validatedBy: 'Relecteur de test', validatedOn: '2026-01-01'")));
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
  ['release-gate.js', 'sw-manifest.js'].forEach((f) => fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(root, 'tools', f)));
  assert.strictEqual(run(root, 'release:gate:production').status, 0, 'tout validé (qui + quand) : la porte s\'ouvre — sur une copie de test uniquement');
});

// ───────────── Documentation du processus de validation médicale ─────────────

test('documentation : le processus de validation future nomme les 12 paramètres, les 31 classifications et les 2 activités, et les champs de validation', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'safety-policy-provisional.md'), 'utf8');
  const pending = gate.collectPending(ROOT);
  assert.strictEqual(pending.length, 45);
  const missing = pending.filter((p) => !doc.includes(`\`${p.id}\``)).map((p) => `${p.category}:${p.id}`);
  assert.deepStrictEqual(missing, [], 'chaque élément en attente figure dans la documentation');
  ['validatedBy', 'validatedOn', "status: 'validated'", 'npm run release:gate:production', 'production-gate', '12 paramètres', '31 classifications', '2 classifications'].forEach((term) => assert.ok(doc.includes(term), term));
  assert.match(doc, /Aucune validation ne doit être inscrite sans pièce écrite/);
  assert.match(doc, /code 1/);
  const swDoc = fs.readFileSync(path.join(ROOT, 'docs', 'service-worker-generations.md'), 'utf8');
  ['protected: false', 'production-gate', 'Require status checks', 'Do not allow bypassing', 'pages-build-deployment'].forEach((term) => assert.ok(swDoc.includes(term), term));
  assert.match(swDoc, /protection n'est \*\*pas\*\* active|n'est \*\*pas\*\* active/);
});

test('documentation : rien n\'est déclaré validé dans le code (aucune validation médicale inventée)', () => {
  const registries = gate.loadRegistries(ROOT);
  Object.values(registries).forEach((entries) => Object.values(entries).forEach((e) => { assert.strictEqual(e.status, 'provisional'); assert.ok(!('validatedBy' in e) && !('validatedOn' in e)); }));
});
