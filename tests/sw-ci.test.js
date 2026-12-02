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

// ───────────── Porte de sécurité de production (validation du propriétaire + supervision professionnelle visible) ─────────────

// Une copie où la validation commune (SAFETY_OWNER_VALIDATION, js/safety.js) est modifiée : tous les éléments qui l'utilisent suivent.
const withOwnerValidation = (mutate) => {
  const root = copyTree();
  edit(root, 'js/safety.js', mutate);
  return root;
};
const J = JSON.stringify;
const OWNER_LINES = {
  status: "  status: 'validated',\n",
  by: /  validatedBy: '[^']*',\n/,
  on: /  validatedOn: '[^']*',\n/,
  role: /  validatorRole: '[^']*',\n/,
  basis: /  validationBasis: '[^']*',\n/,
};

test('porte de sécurité : l\'état actuel — 56 éléments validés par le propriétaire d\'après les référentiels, 0 par un professionnel — n\'est pas bloqué', () => {
  assert.deepStrictEqual(gate.collectPending(ROOT), []);
  const report = gate.collectReport(ROOT);
  assert.deepStrictEqual([report.total, report.validated, report.byRole.owner, report.byRole.professional], [56, 56, 56, 0]);
  const prod = cli('release-gate.js', ['--production'], ROOT);
  assert.strictEqual(prod.status, 0, prod.stderr);
  const envProd = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'release-gate.js')], { env: { ...process.env, HOMEFIT_PRODUCTION: '1' }, encoding: 'utf8' });
  assert.strictEqual(envProd.status, 0);
});

test('porte de sécurité : le rapport dit TOUJOURS qui a validé et que la supervision professionnelle reste à faire (jamais présenté comme l\'avis d\'un professionnel)', () => {
  const dev = cli('release-gate.js', [], ROOT);
  assert.strictEqual(dev.status, 0);
  const prod = cli('release-gate.js', ['--production'], ROOT);
  [dev, prod].forEach((run) => {
    assert.match(run.stdout, /Validés : 56\/56 \(par le propriétaire : 56 ; par un professionnel : 0\)/);
    assert.match(run.stdout, /Supervision professionnelle \(non bloquante\) : santé 0 faite\(s\) \/ 56 en attente, sport 0 faite\(s\) \/ 46 en attente/);
    assert.match(run.stdout, /décision de produit appuyée sur des référentiels, pas l'avis d'un professionnel/);
  });
});

test('porte de sécurité : il manque UN champ de validation (état, qui, quand, rôle, référentiels) → tout reste en attente et la production est bloquée', () => {
  Object.entries(OWNER_LINES).forEach(([champ, line]) => {
    const root = withOwnerValidation((t) => t.replace(line, ''));
    assert.strictEqual(gate.collectPending(root).length, 56, `sans « ${champ} » : tout reste en attente`);
    const run = cli('release-gate.js', ['--production'], root);
    assert.strictEqual(run.status, 1, champ);
    assert.match(run.stderr, /PRODUCTION BLOQUÉE/);
  });
  // état « provisional »
  const provisional = withOwnerValidation((t) => t.replace("  status: 'validated',\n  validatedBy", "  status: 'provisional',\n  validatedBy"));
  assert.strictEqual(gate.collectPending(provisional).length, 56);
  // valeurs vides ou invalides
  [[/  validatedBy: '[^']*',/, "  validatedBy: '   ',"], [/  validatedOn: '[^']*',/, "  validatedOn: '1er décembre',"], [/  validatorRole: '[^']*',/, "  validatorRole: 'ministre',"], [/  validationBasis: '[^']*',/, "  validationBasis: '',"]]
    .forEach(([from, to]) => assert.strictEqual(gate.collectPending(withOwnerValidation((t) => t.replace(from, to))).length, 56, to));
});

test('porte de sécurité : un seul élément non validé suffit à bloquer (paramètre, classification ou activité)', () => {
  [['js/safety-policy.js', "  'caution-tier': {\n    rule:", "'caution-tier'"], ['js/safety-intensity.js', "  planche: { intensity: 'moderate'", 'planche'], ['js/safety-policy.js', "  kegel: {\n    physical: true,", 'kegel']].forEach(([file, anchor, label]) => {
    const root = copyTree();
    edit(root, file, (t) => {
      const at = t.indexOf(anchor);
      assert.ok(at >= 0, `ancre ${label}`);
      const marker = '...SAFETY_OWNER_VALIDATION,';
      const next = t.indexOf(marker, at);
      assert.ok(next > at, `validation de ${label}`);
      return t.slice(0, next) + marker + " status: 'provisional'," + t.slice(next + marker.length);
    });
    const pending = gate.collectPending(root);
    assert.strictEqual(pending.length, 1, `${label} : ${J(pending)}`);
    assert.strictEqual(cli('release-gate.js', ['--production'], root).status, 1, label);
  });
});

test('porte de sécurité : la supervision professionnelle est visible mais ne bloque jamais ; elle ne compte que si un professionnel est nommé et daté', () => {
  // Supervision faite (nom + date) : comptée comme faite, la porte reste ouverte.
  const done = withOwnerValidation((t) => t.replace("const SAFETY_REVIEW_PENDING = { status: 'pending', by: null, on: null };", "const SAFETY_REVIEW_PENDING = { status: 'validated', by: 'Professionnel de test, kinésithérapeute', on: '2026-02-02' };"));
  const reportDone = gate.collectReport(done);
  assert.deepStrictEqual(reportDone.supervision, { health: { pending: 0, done: 56 }, sport: { pending: 0, done: 46 } });
  assert.strictEqual(cli('release-gate.js', ['--production'], done).status, 0);
  // « validated » sans nom ou sans date : n'est pas une supervision faite (mais la production reste ouverte : non bloquant)
  [["by: null, on: null", "by: null, on: '2026-02-02'"], ["by: null, on: null", "by: 'Nom', on: null"], ["by: null, on: null", "by: '  ', on: '2026-02-02'"]].forEach(([from, to]) => {
    const root = withOwnerValidation((t) => t.replace("const SAFETY_REVIEW_PENDING = { status: 'pending', " + from + " };", "const SAFETY_REVIEW_PENDING = { status: 'validated', " + to + " };"));
    assert.deepStrictEqual(gate.collectReport(root).supervision, { health: { pending: 56, done: 0 }, sport: { pending: 46, done: 0 } }, to);
    assert.strictEqual(cli('release-gate.js', ['--production'], root).status, 0, 'supervision non bloquante');
  });
});

test('porte de sécurité : une validation du propriétaire n\'est jamais comptée comme celle d\'un professionnel', () => {
  const report = gate.collectReport(ROOT);
  assert.strictEqual(report.byRole.professional, 0);
  // Un élément « professional » n'existe que si le rôle est déclaré tel quel dans le code (copie de test).
  const pro = withOwnerValidation((t) => t.replace(OWNER_LINES.role, "  validatorRole: 'professional',\n"));
  assert.deepStrictEqual(gate.collectReport(pro).byRole, { owner: 0, professional: 56 });
});

test('porte de sécurité : le dépôt ne contient aucune supervision professionnelle simulée et chaque validation est celle du propriétaire, avec ses référentiels', () => {
  const registries = gate.loadRegistries(ROOT);
  Object.entries(registries).forEach(([category, entries]) => Object.entries(entries).forEach(([id, e]) => {
    assert.strictEqual(e.validatorRole, 'owner', `${category}:${id}`);
    assert.match(e.validatedBy, /Roosedael Obesca, propriétaire et fondateur/, `${category}:${id}`);
    assert.doesNotMatch(e.validatedBy, /docteur|dr\b|médecin|kinésithérapeute|professeur/i, `${category}:${id} : aucun titre de professionnel`);
    ['ACSM', 'OMS', 'PAR-Q+', 'Compendium'].forEach((ref) => assert.ok(e.validationBasis.includes(ref), `${category}:${id} : ${ref}`));
    Object.values(e.professionalReview || {}).forEach((r) => assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), { status: 'pending', by: null, on: null }, `${category}:${id}`));
    assert.ok(e.professionalReview && Object.keys(e.professionalReview).length >= 1, `${category}:${id} : champ de supervision présent`);
  }));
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

test('porte de production : exécutée comme la CI (npm run …), elle RÉUSSIT sur le dépôt validé et ÉCHOUE sur une copie dont une validation manque', () => {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const run = (cwd, script) => spawnSync(npm, ['run', '--silent', script], { cwd, encoding: 'utf8', env: { ...process.env, HOMEFIT_ROOT: '' } });
  const real = run(ROOT, 'release:gate:production');
  assert.strictEqual(real.status, 0, real.stderr);
  assert.match(real.stdout, /par le propriétaire : 56 ; par un professionnel : 0/);
  assert.strictEqual(run(ROOT, 'sw:check').status, 0);
  assert.strictEqual(run(ROOT, 'release:gate').status, 0, 'mode développement : ne bloque pas');
  const root = withOwnerValidation((t) => t.replace(OWNER_LINES.on, ''));
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
  ['release-gate.js', 'sw-manifest.js'].forEach((f) => fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(root, 'tools', f)));
  const blocked = run(root, 'release:gate:production');
  assert.strictEqual(blocked.status, 1, 'il manque la date de validation : la porte reste fermée — sur une copie de test uniquement');
  assert.match(blocked.stderr, /PRODUCTION BLOQUÉE/);
});

// ───────────── Documentation du processus de validation médicale ─────────────

test('documentation : la porte et le processus nomment les 18 paramètres, les 36 classifications et les 2 activités, les champs de validation et de supervision', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'safety-policy-provisional.md'), 'utf8');
  const registries = gate.loadRegistries(ROOT);
  const missing = [];
  Object.entries(registries).forEach(([category, entries]) => Object.keys(entries).forEach((id) => { if (!doc.includes(`\`${id}\``)) missing.push(`${category}:${id}`); }));
  assert.deepStrictEqual(missing, [], 'chaque élément figure dans la documentation');
  ['validatedBy', 'validatedOn', 'validatorRole', 'validationBasis', 'professionalReview', "status: 'validated'", 'npm run release:gate:production', 'production-gate',
    '18 paramètres', '36 classifications', '2 classifications', '56 éléments'].forEach((term) => assert.ok(doc.includes(term), term));
  assert.match(doc, /Aucune supervision professionnelle ne doit être inscrite sans pièce écrite/);
  assert.match(doc, /\(code 1\)/);
  assert.match(doc, /par le propriétaire : 56 ; par un professionnel : 0/);
  assert.match(doc, /supervision ne bloque pas la production/);
  const swDoc = fs.readFileSync(path.join(ROOT, 'docs', 'service-worker-generations.md'), 'utf8');
  ['production-gate', 'Require status checks', 'Do not allow bypassing', 'pages-build-deployment'].forEach((term) => assert.ok(swDoc.includes(term), term));
});

test('documentation : le code ne déclare aucune validation par un professionnel ni aucune supervision faite (rien n\'est inventé)', () => {
  const registries = gate.loadRegistries(ROOT);
  Object.values(registries).forEach((entries) => Object.values(entries).forEach((e) => {
    assert.strictEqual(e.status, 'validated');
    assert.strictEqual(e.validatorRole, 'owner');
    Object.values(e.professionalReview).forEach((r) => assert.strictEqual(r.status, 'pending'));
  }));
});
