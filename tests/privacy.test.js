// Politique de confidentialité et registre des traitements : cohérence avec le fonctionnement réel et les documents du collecteur.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ');

test('politique : page précachée, liens depuis l\'inscription, l\'à propos et les statistiques', () => {
  assert.ok(JSON.parse(read('precache-manifest.json')).resources.some((r) => r.url === 'confidentialite.html'));
  ['index.html', 'about.html', 'settings.html'].forEach((f) => assert.match(read(f), /confidentialite\.html/, f));
  assert.match(read('js/app.js'), /page === 'confidentialite\.html'/, 'consultable avant l\'inscription');
});

test('politique : durées de conservation et règles identiques à docs/analytics.md et au registre', () => {
  const page = text(read('confidentialite.html'));
  const register = read('docs/registre-des-traitements.md');
  const analytics = read('docs/analytics.md');
  ['120 jours', '25 mois', '13 mois'].forEach((term) => {
    assert.ok(page.includes(term), `politique : ${term}`);
    assert.ok(register.includes(term.replace(' ', ' ')) || register.includes(`**${term}**`) || register.includes(term), `registre : ${term}`);
  });
  assert.ok(/120 jours/.test(analytics) && /25 mois/.test(analytics) && /13 mois/.test(analytics));
  ['18 ans', 'refusé', 'adresse IP', 'cookie', 'effacer', 'date de naissance'].forEach((term) => assert.ok(new RegExp(term, 'i').test(page), `politique : ${term}`));
});

test('politique : jamais de promesse de conformité ou d\'avis professionnel, pas de coordonnées inventées', () => {
  const page = text(read('confidentialite.html'));
  assert.doesNotMatch(page, /conforme au RGPD|certifié|validé par la CNIL|approuvé par/i);
  assert.doesNotMatch(read('confidentialite.html'), /mailto:|@[a-z0-9-]+\.[a-z]{2,}/i, 'aucune adresse e-mail inventée');
  assert.match(read('confidentialite.html'), /id="controller-todo"/, 'le champ à renseigner reste visible tant qu\'il n\'est pas complété');
});

test('registre : un traitement par flux réel, points ouverts signalés, statut de brouillon', () => {
  const register = read('docs/registre-des-traitements.md');
  ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].forEach((t) => assert.match(register, new RegExp(`### ${t} `), t));
  assert.match(register, /brouillon de travail/);
  assert.match(register, /ni un avis juridique ni une attestation de conformité/);
  ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'].forEach((p) => assert.match(register, new RegExp(`\\| ${p} \\|`), p));
});
