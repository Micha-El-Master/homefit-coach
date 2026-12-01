#!/usr/bin/env node
// Construit `dist/` : UNIQUEMENT les fichiers publics de l'application (ceux du manifeste de précache, le Service Worker, le manifeste et
// les données communautaires), prêts à être servis tels quels par l'environnement de test (Cloudflare, voir docs/environments.md).
// Rien d'autre n'y entre (ni tests, ni outils, ni documentation, ni node_modules). Refuse de construire si le manifeste de précache n'est pas
// à jour (empreintes différentes : `npm run sw:write` n'a pas été lancé) : on ne publie jamais une version incohérente.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const EXTRA = ['sw.js', 'precache-manifest.json', 'communaute.json']; // hors précache : mises à jour et données dynamiques

// En-têtes de l'environnement de test : jamais indexé par les moteurs de recherche ; Service Worker et manifeste toujours revalidés.
const HEADERS = `/*
  X-Robots-Tag: noindex, nofollow
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
/sw.js
  Cache-Control: no-cache
/precache-manifest.json
  Cache-Control: no-cache
`;

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function buildSite({ root = ROOT, out = path.join(ROOT, 'dist') } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'precache-manifest.json'), 'utf8'));
  if (!manifest || !Array.isArray(manifest.resources) || !manifest.resources.length) throw new Error('precache-manifest.json invalide');
  fs.rmSync(out, { recursive: true, force: true });
  const copied = [];
  const copy = (relative) => {
    const source = path.join(root, relative);
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error(`fichier public manquant : ${relative}`);
    const target = path.join(out, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    copied.push(relative);
    return fs.readFileSync(target);
  };
  for (const entry of manifest.resources) {
    const body = copy(entry.url);
    if (sha256(body) !== entry.hash) throw new Error(`${entry.url} : empreinte différente du manifeste (lancer « npm run sw:write »)`);
  }
  EXTRA.forEach(copy);
  fs.writeFileSync(path.join(out, '_headers'), HEADERS);
  return { generation: manifest.generation, files: copied.length, out };
}

module.exports = { buildSite, HEADERS, EXTRA };

if (require.main === module) {
  try {
    const r = buildSite();
    console.log(`Site construit : ${r.files} fichiers dans dist/ (génération ${r.generation}).`);
  } catch (e) {
    console.error(`Construction refusée : ${e.message}`);
    process.exit(1);
  }
}
