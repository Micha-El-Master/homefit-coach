#!/usr/bin/env node
// Manifeste de précache et contrôle de cohérence des générations (sous-lot 0b-5).
//
// SOURCE DE VÉRITÉ UNIQUE de la liste des ressources précachées : le contenu réel du dépôt (pages, scripts, styles, icônes, images),
// parcouru ici. Le manifeste `precache-manifest.json` en est la photographie (url + empreinte SHA-256) ; `sw.js` n'a plus de liste.
// Aucun outil de build ni dépendance : Node uniquement.
//
//   node tools/sw-manifest.js --write   régénère precache-manifest.json et les deux constantes de sw.js
//   node tools/sw-manifest.js --check   vérifie TOUTES les relations (ressources, empreintes, générations, versions) ; code 1 si défaut
//
// Aucune donnée personnelle, aucun symptôme, aucune réponse de questionnaire ne passe par ce mécanisme : seulement des fichiers publics.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DEFAULT = path.join(__dirname, '..');
const MANIFEST_NAME = 'precache-manifest.json';
const MANIFEST_FORMAT = 1;
// Ressources chargées par le code de sécurité : toujours précachées, jamais optionnelles.
const MANDATORY_RESOURCES = ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js', 'js/app.js', 'js/storage.js', 'workout.html', 'dashboard.html', 'kegel.html', 'index.html', 'css/style.css', 'manifest.json'];
// Composants qui enregistrent leur version de politique à la fin de leur script (voir safetyComponentsCoherent).
const COMPONENT_FILES = { safety: 'js/safety.js', intensity: 'js/safety-intensity.js', ui: 'js/safety-ui.js' };
// Données qui évoluent sans changer le code : servies réseau d'abord, jamais dans une génération.
const DYNAMIC_RESOURCES = ['communaute.json'];
const RESOURCE_DIRS = ['js', 'css', 'icons', 'images'];
const RESOURCE_EXT = new Set(['.html', '.js', '.css', '.png', '.jpg', '.svg', '.json']);

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

function walk(dir, base, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, base, out);
    else if (RESOURCE_EXT.has(path.extname(entry.name))) out.push(path.relative(base, abs).split(path.sep).join('/'));
  });
}

// Liste des ressources précachées, déduite du dépôt : pages à la racine, manifest.json, et les dossiers js/css/icons/images.
function listResources(root = ROOT_DEFAULT) {
  const out = [];
  fs.readdirSync(root, { withFileTypes: true }).forEach((entry) => {
    if (entry.isFile() && entry.name.endsWith('.html')) out.push(entry.name);
  });
  if (fs.existsSync(path.join(root, 'manifest.json'))) out.push('manifest.json');
  RESOURCE_DIRS.forEach((dir) => { if (fs.existsSync(path.join(root, dir))) walk(path.join(root, dir), root, out); });
  return [...new Set(out)].filter((f) => !DYNAMIC_RESOURCES.includes(f)).sort();
}

function readPolicyVersion(root = ROOT_DEFAULT) {
  const source = fs.readFileSync(path.join(root, 'js', 'safety-policy.js'), 'utf8');
  const match = source.match(/^const SAFETY_POLICY_VERSION = (\d+);/m);
  return match ? Number(match[1]) : null;
}

// Identifiant de génération : empreinte de la liste (url + empreinte) ET de la version de politique de sécurité. Stable, déterministe.
function computeGeneration(resources, policyVersion) {
  const lines = resources.slice().sort((a, b) => (a.url < b.url ? -1 : 1)).map((r) => `${r.url}\t${r.hash}`);
  return 'g-' + sha256(`policy=${policyVersion}\n${lines.join('\n')}`).slice(0, 16);
}

function buildManifest(root = ROOT_DEFAULT) {
  const resources = listResources(root).map((url) => ({ url, hash: sha256(fs.readFileSync(path.join(root, url))) }));
  const safetyPolicyVersion = readPolicyVersion(root);
  return { format: MANIFEST_FORMAT, generation: computeGeneration(resources, safetyPolicyVersion), safetyPolicyVersion, resources };
}

const SW_GENERATION_RE = /^const SW_GENERATION = '([^']*)';/m;
const SW_POLICY_RE = /^const SW_SAFETY_POLICY_VERSION = (\d+);/m;

function readSwConstants(swSource) {
  const g = swSource.match(SW_GENERATION_RE);
  const p = swSource.match(SW_POLICY_RE);
  return { generation: g ? g[1] : null, safetyPolicyVersion: p ? Number(p[1]) : null };
}

function write(root = ROOT_DEFAULT) {
  const manifest = buildManifest(root);
  fs.writeFileSync(path.join(root, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n');
  const swPath = path.join(root, 'sw.js');
  let sw = fs.readFileSync(swPath, 'utf8');
  sw = sw.replace(SW_GENERATION_RE, `const SW_GENERATION = '${manifest.generation}';`).replace(SW_POLICY_RE, `const SW_SAFETY_POLICY_VERSION = ${manifest.safetyPolicyVersion};`);
  fs.writeFileSync(swPath, sw);
  return manifest;
}

// Références de ressources dans une page : scripts, feuilles de style, icônes, manifeste (chemins relatifs uniquement).
function pageReferences(html) {
  const refs = [];
  [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].forEach((m) => refs.push(m[1]));
  [...html.matchAll(/<link[^>]*\shref="([^"]+)"/g)].forEach((m) => refs.push(m[1]));
  return refs.filter((r) => !/^(https?:)?\/\//.test(r) && !r.startsWith('data:') && !r.startsWith('#')).map((r) => r.split('?')[0].split('#')[0]);
}

const SAFETY_LOAD_ORDER = ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js'];

// Contrôle de cohérence : retourne { errors: [{ code, detail }] }. Chaque défaut critique a un code stable (testé).
function check(root = ROOT_DEFAULT) {
  const errors = [];
  const fail = (code, detail) => errors.push({ code, detail });
  const manifestPath = path.join(root, MANIFEST_NAME);
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    fail('manifest-unreadable', e.message);
    return { errors };
  }
  if (manifest.format !== MANIFEST_FORMAT || !Array.isArray(manifest.resources) || !manifest.resources.length || typeof manifest.generation !== 'string') {
    fail('manifest-malformed', 'format, ressources ou génération invalides');
    return { errors };
  }

  const listed = new Map();
  manifest.resources.forEach((r) => {
    if (!r || typeof r.url !== 'string' || !/^[0-9a-f]{64}$/.test(r.hash || '') || /^\/|\.\.|^[a-z]+:|\?/.test(r.url)) fail('manifest-entry-invalid', JSON.stringify(r));
    else if (listed.has(r.url)) fail('manifest-duplicate', r.url);
    else listed.set(r.url, r.hash);
  });

  // Ressources du dépôt absentes du manifeste, entrées sans fichier, empreintes erronées.
  const onDisk = listResources(root);
  onDisk.forEach((url) => { if (!listed.has(url)) fail('resource-missing-from-manifest', url); });
  listed.forEach((hash, url) => {
    const file = path.join(root, url);
    if (!fs.existsSync(file)) fail('manifest-entry-without-file', url);
    else if (sha256(fs.readFileSync(file)) !== hash) fail('hash-mismatch', url);
  });
  MANDATORY_RESOURCES.forEach((url) => { if (!listed.has(url)) fail('mandatory-resource-missing', url); });
  SAFETY_LOAD_ORDER.forEach((url) => { if (!listed.has(url)) fail('safety-script-missing', url); });

  // Génération : recalculée à partir des ressources du manifeste et de la version de politique.
  const policyVersion = readPolicyVersion(root);
  if (!Number.isInteger(policyVersion)) fail('policy-version-missing', 'SAFETY_POLICY_VERSION introuvable dans js/safety-policy.js');
  if (manifest.safetyPolicyVersion !== policyVersion) fail('policy-version-mismatch', `manifeste ${manifest.safetyPolicyVersion} / code ${policyVersion}`);
  if (computeGeneration(manifest.resources, manifest.safetyPolicyVersion) !== manifest.generation) fail('generation-mismatch', manifest.generation);

  // sw.js : constantes de génération et de politique identiques au manifeste.
  let swSource = '';
  try { swSource = fs.readFileSync(path.join(root, 'sw.js'), 'utf8'); } catch (e) { fail('sw-missing', e.message); }
  const sw = readSwConstants(swSource);
  if (sw.generation !== manifest.generation) fail('sw-generation-mismatch', `sw.js ${sw.generation} / manifeste ${manifest.generation}`);
  if (sw.safetyPolicyVersion !== manifest.safetyPolicyVersion) fail('sw-policy-version-mismatch', `sw.js ${sw.safetyPolicyVersion} / manifeste ${manifest.safetyPolicyVersion}`);
  if (/\bconst ASSETS\b/.test(swSource)) fail('sw-second-source-of-truth', 'sw.js ne doit plus contenir de liste de ressources');

  // Composants : chacun enregistre la même version de politique.
  Object.entries(COMPONENT_FILES).forEach(([name, file]) => {
    try {
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      const m = source.match(new RegExp(`__hfSafetyComponents[^;]*\\{\\s*${name}:\\s*(\\d+)\\s*\\}`));
      if (!m) fail('component-version-missing', `${file} n'enregistre pas sa version`);
      else if (Number(m[1]) !== policyVersion) fail('component-version-mismatch', `${file} : ${m[1]} / politique ${policyVersion}`);
    } catch (e) { fail('component-unreadable', file); }
  });

  // Pages : toute ressource référencée existe et est précachée ; ordre des scripts de sécurité ; moteur présent là où une activité démarre.
  fs.readdirSync(root).filter((f) => f.endsWith('.html')).forEach((page) => {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    pageReferences(html).forEach((ref) => {
      if (!fs.existsSync(path.join(root, ref))) fail('page-references-missing-file', `${page} -> ${ref}`);
      else if (!listed.has(ref)) fail('page-references-unlisted-resource', `${page} -> ${ref}`);
    });
    const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
    const positions = SAFETY_LOAD_ORDER.filter((s) => scripts.includes(s)).map((s) => scripts.indexOf(s));
    if (positions.some((p, i) => i > 0 && p < positions[i - 1])) fail('safety-scripts-order', page);
    if (scripts.includes('js/safety-ui.js') && !scripts.includes('js/safety-policy.js')) fail('safety-ui-without-policy', page);
    if (/data-physical-entry|evaluateSafetyPolicy\s*\(/.test(html) && !scripts.includes('js/safety-policy.js')) fail('activity-page-without-engine', page);
    if (/data-physical-entry="activity"/.test(html) && !scripts.includes('js/safety-ui.js')) fail('activity-page-without-ui', page);
  });
  // Les icônes déclarées dans manifest.json existent et sont précachées.
  try {
    const web = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
    (web.icons || []).forEach((icon) => { if (!listed.has(icon.src)) fail('manifest-icon-unlisted', icon.src); });
  } catch (e) { fail('web-manifest-unreadable', e.message); }
  return { errors };
}

module.exports = { ROOT_DEFAULT, MANIFEST_NAME, MANDATORY_RESOURCES, SAFETY_LOAD_ORDER, DYNAMIC_RESOURCES, sha256, listResources, computeGeneration, buildManifest, readPolicyVersion, readSwConstants, write, check, pageReferences };

if (require.main === module) {
  const root = process.env.HOMEFIT_ROOT || ROOT_DEFAULT;
  if (process.argv.includes('--write')) {
    const m = write(root);
    console.log(`Manifeste écrit : génération ${m.generation}, ${m.resources.length} ressources, politique v${m.safetyPolicyVersion}.`);
  } else {
    const { errors } = check(root);
    if (errors.length) {
      console.error('ÉCHEC du contrôle de cohérence du précache :');
      errors.forEach((e) => console.error(`  - [${e.code}] ${e.detail}`));
      console.error('Régénère avec : npm run sw:write');
      process.exit(1);
    }
    console.log('Précache cohérent : manifeste, empreintes, génération, versions et références de pages vérifiés.');
  }
}
