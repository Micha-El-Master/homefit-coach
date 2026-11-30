// Préparation avant un exercice minuté : réglage (0 / 3 / 5 / 10 secondes ou « manual »), valeur par défaut 5 s,
// refus des valeurs inconnues, export / import. Le comportement à l'écran est testé dans tests/browser/prep.spec.js.
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('./helpers');

const NOW = new Date(2026, 9, 15, 12, 0, 0);
const J = JSON.stringify;
function app(settings) {
  const a = createApp({ now: NOW });
  a.profile();
  if (settings !== undefined) a.settings(settings);
  return a;
}

test('par défaut : 5 secondes de préparation (aucun réglage enregistré, ou réglages anciens sans cette clé)', () => {
  assert.strictEqual(createApp({ now: NOW }).run('getPrepSeconds()'), 5);
  assert.strictEqual(app({ restSeconds: 60 }).run('getPrepSeconds()'), 5);
  assert.strictEqual(app({ restSeconds: 60 }).run('getSettings().prepSeconds'), 5);
});

test('valeurs autorisées : 0, 3, 5, 10 et « manual »', () => {
  for (const v of [0, 3, 5, 10, 'manual']) assert.strictEqual(app({ prepSeconds: v }).run('getPrepSeconds()'), v, String(v));
});

test('valeur inconnue ou falsifiée : retombe sur 5 secondes (jamais un minuteur absurde)', () => {
  for (const v of [-1, 1, 7, 60, 3.5, '5', 'auto', null, true, [], {}, 1e9, Number.NaN]) {
    assert.strictEqual(app({ prepSeconds: v }).run('getPrepSeconds()'), 5, J(v));
  }
});

test('enregistrement et relecture du réglage', () => {
  const a = app({});
  a.run("saveSettings({ ...getSettings(), prepSeconds: 'manual' })");
  assert.strictEqual(a.run('getPrepSeconds()'), 'manual');
  a.run('saveSettings({ ...getSettings(), prepSeconds: 0 })');
  assert.strictEqual(a.run('getPrepSeconds()'), 0);
});

test('export puis import : le réglage est conservé', () => {
  for (const v of [0, 3, 10, 'manual']) {
    const source = app({ prepSeconds: v, trainingDays: [1, 2, 4, 5] });
    const json = J(source.run('collectExportData()'));
    const target = createApp({ now: NOW });
    target.run(`importData(${J(json)})`);
    assert.strictEqual(target.run('getPrepSeconds()'), v, String(v));
  }
});

test('import : une durée de préparation invalide est refusée sans rien écraser', () => {
  const source = app({ prepSeconds: 5, trainingDays: [1, 2, 4, 5] });
  const data = source.run('collectExportData()');
  for (const bad of [7, -3, 'jamais', null, 99999, [], {}]) {
    const target = app({ prepSeconds: 10 });
    const before = J(target.store);
    const tampered = { ...data, settings: { ...data.settings, prepSeconds: bad } };
    assert.throws(() => target.run(`importData(${J(J(tampered))})`), /préparation invalide/i, J(bad));
    assert.strictEqual(J(target.store), before, `rien n'est écrasé : ${J(bad)}`);
  }
});
