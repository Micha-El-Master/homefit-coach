// Historique Readiness : stockage local (check-ins complets uniquement, 90 jours), export / import / restauration, synthèse pure
// (tendance, indicateurs, lien descriptif avec les séances). Jamais un historique médical : réponses 1 à 5 et dates seulement.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createApp, ROOT } = require('./helpers');

const NOW = new Date(2026, 9, 15, 12, 0, 0); // jeudi 15 octobre 2026
const TODAY = '2026-10-15';
const J = JSON.stringify;
const NONE = { status: 'none', responded: true, limitations: [] };
const A = (sleep, energy, soreness, stress) => ({ sleep, energy, soreness, stress });
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (n, answers = A(4, 4, 2, 2)) => ({ date: addDays('2026-09-01', n), answers });
const pure = createApp({ now: NOW });
const summarize = (history, sessions = []) => pure.run(`summarizeReadinessHistory(${J(history)}, ${J(sessions)})`);

function app(store = {}) {
  const a = createApp({ now: NOW, store });
  a.profile({ startDate: '2026-08-17', safety: NONE });
  a.settings({ trainingDays: [1, 2, 4, 5], equipment: ['chaise', 'charges', 'elastique'] });
  return a;
}
const complete = (a, answers) => Object.entries(answers).forEach(([id, v]) => a.run(`saveReadinessAnswer(${J(id)}, ${v})`));
const hist = (a) => a.run('getReadinessHistory()');
const stored = (a) => JSON.parse(a.store.hfc_readiness_history || '[]');

// ───────────── Stockage ─────────────

test('historique : un check-in COMPLET entre dans l\'historique, un check-in incomplet jamais', () => {
  const a = app();
  assert.deepStrictEqual(hist(a), []);
  complete(a, { sleep: 4, energy: 3, soreness: 2 });
  assert.deepStrictEqual(hist(a), [], 'incomplet : rien');
  assert.strictEqual(a.store.hfc_readiness_history, undefined);
  a.run("saveReadinessAnswer('stress', 2)");
  assert.deepStrictEqual(hist(a), [{ date: TODAY, answers: A(4, 3, 2, 2) }]);
  assert.deepStrictEqual(stored(a), [{ date: TODAY, answers: A(4, 3, 2, 2) }]);
});

test('historique : modifier le check-in du jour remplace l\'entrée (aucun doublon) ; « Recommencer » la retire ; « passer » n\'ajoute rien', () => {
  const a = app();
  complete(a, A(4, 4, 2, 2));
  a.run("saveReadinessAnswer('sleep', 2)");
  a.run("saveReadinessAnswer('energy', 2)");
  assert.strictEqual(hist(a).length, 1);
  assert.strictEqual(hist(a)[0].answers.sleep, 2);
  assert.strictEqual(stored(a).length, 1, 'une seule entrée enregistrée pour le jour (aucun doublon dans le stockage)');
  assert.deepStrictEqual(stored(a)[0].answers, A(2, 2, 2, 2));
  // Les jours précédents survivent aux modifications du jour
  const withPast = app();
  withPast.store.hfc_readiness_history = J([day(0), day(1)]);
  complete(withPast, A(4, 4, 2, 2));
  withPast.run("saveReadinessAnswer('sleep', 3)");
  assert.deepStrictEqual(stored(withPast).map((e) => e.date), [day(0).date, day(1).date, TODAY]);
  a.run('resetReadinessToday()');
  assert.strictEqual(a.store.hfc_readiness_history, undefined, '« Recommencer » retire le jour du stockage lui-même');
  assert.deepStrictEqual(hist(a), []);
  // Le lendemain, un check-in recommencé ne ressurgit pas comme jour passé
  const tomorrow = createApp({ now: new Date(2026, 9, 16, 12), store: a.store });
  assert.deepStrictEqual(tomorrow.run('getReadinessHistory()'), []);
  const b = app();
  b.run('skipReadinessToday()');
  assert.deepStrictEqual(hist(b), [], 'passer : aucune entrée, aucune pénalité');
  assert.strictEqual(b.store.hfc_readiness_history, undefined);
});

test('historique : persistance après rechargement et jours précédents conservés (un par jour)', () => {
  const store = {};
  for (let i = 0; i < 3; i++) {
    const a = createApp({ now: new Date(2026, 9, 10 + i, 12), store });
    a.profile({ startDate: '2026-08-17', safety: NONE });
    complete(a, A(3 + (i % 2), 3, 3, 3));
  }
  const today = createApp({ now: NOW, store });
  assert.deepStrictEqual(today.run('getReadinessHistory().map((e) => e.date)'), ['2026-10-10', '2026-10-11', '2026-10-12']);
  assert.strictEqual(today.run('getReadinessToday()'), null, 'le check-in du jour est vide : on ne reprend jamais une réponse d\'hier');
});

test('historique : un check-in complet du jour antérieur à l\'historique apparaît quand même (migration sans perte)', () => {
  const a = app();
  a.store.hfc_readiness = J({ date: TODAY, answers: A(5, 5, 1, 1), skipped: false }); // enregistré avant l'existence de l'historique
  assert.deepStrictEqual(hist(a), [{ date: TODAY, answers: A(5, 5, 1, 1) }]);
});

test('historique : 90 jours au plus (les plus récents), triés, sans doublon', () => {
  const a = app();
  const days = Array.from({ length: 100 }, (_, i) => day(i));
  a.store.hfc_readiness_history = J(days.slice(0, 90));
  for (let i = 90; i < 100; i++) a.run(`recordReadinessHistory(${J(days[i])})`);
  const list = stored(a);
  assert.strictEqual(list.length, 90);
  assert.strictEqual(list[0].date, days[10].date);
  assert.strictEqual(list[89].date, days[99].date);
  assert.deepStrictEqual(list.map((e) => e.date), [...list.map((e) => e.date)].sort());
});

test('historique : données locales corrompues ignorées sans erreur (jamais corrigées)', () => {
  const a = app();
  for (const raw of ['pas du json', '{"a":1}', J([{ date: 'x', answers: A(3, 3, 3, 3) }]), J([{ date: TODAY, answers: A(3, 3, 3, 9) }]), J([{ date: TODAY, answers: { sleep: 3 } }]),
    J([{ date: TODAY, answers: A(3, 3, 3, 3), extra: 1 }].concat([{ date: TODAY, answers: A(3, 3, 3, 3) }])), J('texte')]) {
    a.store.hfc_readiness_history = raw;
    assert.doesNotThrow(() => hist(a), raw);
    assert.deepStrictEqual(hist(a), [], raw);
  }
  assert.strictEqual(a.run('recordReadinessHistory({ date: "2026-10-15", answers: { sleep: 3 } })'), false);
  assert.strictEqual(a.run('recordReadinessHistory(null)'), false);
});

test('confidentialité : l\'historique ne contient que la date et quatre réponses 1 à 5 (ni score, ni symptôme, ni motif)', () => {
  const a = app();
  complete(a, A(1, 2, 5, 4));
  const entry = stored(a)[0];
  assert.deepStrictEqual(Object.keys(entry).sort(), ['answers', 'date']);
  assert.deepStrictEqual(Object.keys(entry.answers).sort(), ['energy', 'sleep', 'soreness', 'stress']);
  assert.ok(Object.values(entry.answers).every((v) => Number.isInteger(v) && v >= 1 && v <= 5));
  assert.doesNotMatch(a.store.hfc_readiness_history, /score|level|niveau|chest|knees|poitrine|diagnos/i);
});

// ───────────── Export, import, restauration ─────────────

test('export : l\'historique est exporté ; import sur appareil neuf ; ancienne sauvegarde sans historique compatible', () => {
  const source = app();
  const days = [day(0), day(1), day(2)];
  source.store.hfc_readiness_history = J(days);
  assert.deepStrictEqual(source.run('collectExportData().readinessHistory'), days);
  const json = J(source.run('collectExportData()'));
  const target = createApp({ now: NOW });
  target.run(`importData(${J(json)})`);
  assert.deepStrictEqual(hist(target), days);
  const old = JSON.parse(json);
  delete old.readinessHistory;
  const t2 = app();
  t2.store.hfc_readiness_history = J([day(5)]);
  t2.run(`importData(${J(J(old))})`);
  assert.deepStrictEqual(hist(t2), [day(5)], 'une sauvegarde sans historique n\'efface pas celui de l\'appareil');
});

test('import : fusion par union des jours ; à date égale l\'appareil l\'emporte ; l\'ordre des imports ne change pas le résultat', () => {
  const dev = [day(0, A(1, 1, 5, 5)), day(1)];
  const inc = [day(1, A(5, 5, 1, 1)), day(2)];
  const a = app();
  a.store.hfc_readiness_history = J(dev);
  const payload = { ...JSON.parse(J(app().run('collectExportData()'))), readinessHistory: inc };
  a.run(`importData(${J(J(payload))})`);
  assert.deepStrictEqual(hist(a).map((e) => e.date), [day(0).date, day(1).date, day(2).date]);
  assert.deepStrictEqual(hist(a)[1].answers, day(1).answers, 'même jour : l\'entrée de l\'appareil est conservée');
  assert.deepStrictEqual(hist(a)[0].answers, A(1, 1, 5, 5));
  const merge = (x, y) => pure.run(`mergeReadinessHistories(${J(x)}, ${J(y)})`);
  assert.deepStrictEqual(merge([day(0), day(3)], [day(1)]).map((e) => e.date), merge([day(1)], [day(0), day(3)]).map((e) => e.date));
  assert.deepStrictEqual(merge(merge(dev, inc), inc), merge(dev, inc), 'idempotent');
  assert.strictEqual(merge(Array.from({ length: 90 }, (_, i) => day(i)), Array.from({ length: 30 }, (_, i) => day(100 + i))).length, 90, 'plafond de 90 jours');
});

test('import : historique manipulé ou malformé refusé avant toute écriture', () => {
  const base = JSON.parse(J(app().run('collectExportData()')));
  const bad = [
    'texte', 12, {}, [{ date: TODAY }], [{ date: 'hier', answers: A(3, 3, 3, 3) }], [{ date: TODAY, answers: { sleep: 3, energy: 3, soreness: 3 } }],
    [{ date: TODAY, answers: A(3, 3, 3, 9) }], [{ date: TODAY, answers: { ...A(3, 3, 3, 3), fievre: 2 } }], [{ date: TODAY, answers: A(3, 3, 3, 3) }, { date: TODAY, answers: A(2, 2, 2, 2) }],
    [{ date: '2999-01-01', answers: A(3, 3, 3, 3) }], Array.from({ length: 91 }, (_, i) => day(i)), [null], [[]], [{ date: TODAY, answers: [] }],
  ];
  for (const readinessHistory of bad) {
    const target = app();
    complete(target, A(2, 2, 2, 2));
    const before = J(target.store);
    assert.throws(() => target.run(`importData(${J(J({ ...base, readinessHistory }))})`), /Historique Readiness invalide/, J(readinessHistory).slice(0, 60));
    assert.strictEqual(J(target.store), before, 'aucune écriture');
  }
});

test('restauration locale : l\'historique de la copie et celui de l\'appareil sont réunis, rien n\'est perdu', () => {
  const a = app();
  a.store.hfc_readiness_history = J([day(0), day(1)]);
  a.run('createLocalBackup("test")');
  a.store.hfc_readiness_history = J([day(1), day(2), day(3)]);
  a.run('restoreLocalBackup()');
  assert.deepStrictEqual(hist(a).map((e) => e.date), [0, 1, 2, 3].map((n) => day(n).date));
});

test('import atomique : un échec d\'écriture de l\'historique annule tout', () => {
  const source = app();
  source.store.hfc_readiness_history = J([day(0)]);
  const json = J(source.run('collectExportData()'));
  const target = createApp({ now: NOW });
  target.profile({ name: 'Cible', startDate: '2026-08-17', safety: NONE });
  const before = target.store.hfc_profile;
  target.run(`globalThis.__set = localStorage.setItem; globalThis.__once = false; localStorage.setItem = (k, v) => { if (k === 'hfc_readiness_history' && !__once) { __once = true; throw new Error('quota'); } return __set.call(localStorage, k, v); };`);
  assert.throws(() => target.run(`importData(${J(json)})`));
  assert.strictEqual(target.store.hfc_profile, before);
  assert.strictEqual(target.store.hfc_readiness_history, undefined);
});

test('réinitialisation, effacement et « effacer mon historique » : l\'historique est bien supprimé', () => {
  const a = app();
  a.store.hfc_readiness_history = J([day(0)]);
  a.run('clearReadinessHistory()');
  assert.strictEqual(a.store.hfc_readiness_history, undefined);
  a.store.hfc_readiness_history = J([day(0)]);
  a.run('resetProgression()');
  assert.strictEqual(a.store.hfc_readiness_history, undefined);
  a.store.hfc_readiness_history = J([day(0)]);
  a.run('eraseAllData()');
  assert.strictEqual(a.store.hfc_readiness_history, undefined);
});

// ───────────── Synthèse : tendance, indicateurs, séances ─────────────

const withScores = (answerList) => answerList.map((answers, i) => day(i, answers));
const HIGH = A(5, 5, 1, 1); // 100
const MID = A(3, 3, 3, 3); // 50
const LOW = A(1, 1, 5, 5); // 0

test('synthèse : comptes, moyenne, meilleur et plus bas, entrées triées avec score et niveau recalculés', () => {
  const s = summarize([day(2, LOW), day(0, HIGH), day(1, MID)]);
  assert.deepStrictEqual([s.count, s.average, s.best, s.worst], [3, 50, 100, 0]);
  assert.deepStrictEqual(s.entries.map((e) => [e.date, e.score, e.level]), [[day(0).date, 100, 'good'], [day(1).date, 50, 'low'], [day(2).date, 0, 'recovery']]);
  const empty = summarize([]);
  assert.deepStrictEqual([empty.count, empty.average, empty.best, empty.worst, empty.indicators, empty.sessionLink], [0, null, null, null, null, null]);
  assert.strictEqual(empty.trend.status, 'insufficient');
});

test('synthèse : tendance en hausse / en baisse / stable / insuffisante (seuil ±5 points, au moins 3 check-ins dans chaque groupe)', () => {
  const series = (previous, recent) => summarize(withScores([...Array(7).fill(previous), ...Array(7).fill(recent)])).trend;
  const up = series(A(3, 3, 3, 3), A(4, 3, 3, 3));    // 50 → 58 : +8
  assert.deepStrictEqual([up.status, up.delta, up.previousAverage, up.recentAverage], ['up', 8, 50, 58]);
  assert.strictEqual(series(A(4, 3, 3, 3), A(3, 3, 3, 3)).status, 'down');
  assert.strictEqual(series(A(3, 3, 3, 3), A(3, 3, 3, 3)).status, 'stable');
  // Frontières : delta exactement +5 → hausse ; +4 → stable (poids 30 : une réponse = 7,5 points → on construit 5 et 4 par mélange)
  const mix = (n) => [...Array(7).fill(MID), ...Array(7 - n).fill(MID), ...Array(n).fill(A(4, 3, 3, 3))]; // n jours à 58 (+8) sur 7
  assert.strictEqual(summarize(withScores(mix(0))).trend.status, 'stable');
  assert.strictEqual(summarize(withScores(mix(4))).trend.status, 'up'); // moyenne 54,6 → +5
  assert.strictEqual(summarize(withScores(mix(3))).trend.status, 'stable'); // +3
  // Insuffisant
  assert.strictEqual(summarize(withScores(Array(5).fill(MID))).trend.status, 'insufficient');
  assert.strictEqual(summarize(withScores([...Array(2).fill(MID), ...Array(7).fill(HIGH)])).trend.status, 'insufficient', 'groupe précédent trop petit');
  assert.strictEqual(series(MID, MID).delta, 0);
});

test('synthèse : moyennes par indicateur sur les 14 derniers check-ins et indicateur le moins favorable', () => {
  const s = summarize(withScores([...Array(20).fill(A(5, 5, 1, 1)), ...Array(14).fill(A(2, 4, 4, 2))]));
  assert.strictEqual(s.indicators.windowSize, 14);
  assert.deepStrictEqual([s.indicators.sleep.average, s.indicators.energy.average, s.indicators.soreness.average, s.indicators.stress.average], [2, 4, 4, 2]);
  assert.strictEqual(s.indicators.weakest, 'sleep', 'favorable le plus bas : sommeil (0,25) à égalité avec courbatures (0,25) — l\'ordre fixe départage');
  assert.strictEqual(summarize(withScores(Array(5).fill(MID))).indicators.weakest, null, 'aucun indicateur sous 0,5 : rien à signaler');
  assert.strictEqual(summarize(withScores(Array(5).fill(HIGH))).indicators.weakest, null);
});

test('synthèse : lien descriptif avec les séances seulement avec au moins 3 jours AVEC et 3 jours SANS séance', () => {
  const history = withScores([...Array(4).fill(HIGH), ...Array(4).fill(MID)]);
  const sessionDates = history.slice(0, 4).map((e) => e.date);
  const link = summarize(history, sessionDates).sessionLink;
  assert.deepStrictEqual(link, { withSession: { days: 4, average: 100 }, withoutSession: { days: 4, average: 50 } });
  assert.strictEqual(summarize(history, sessionDates.slice(0, 2)).sessionLink, null, 'pas assez de jours avec séance');
  assert.strictEqual(summarize(history, history.map((e) => e.date)).sessionLink, null, 'aucun jour sans séance');
  assert.strictEqual(summarize(history, []).sessionLink, null);
});

test('synthèse : déterministe, sans effet de bord ; entrées invalides ignorées', () => {
  const history = withScores([HIGH, MID, LOW]);
  const frozen = J(history);
  assert.strictEqual(J(summarize(history)), J(summarize(JSON.parse(frozen))));
  assert.strictEqual(J(history), frozen);
  assert.strictEqual(summarize([{ date: 'x', answers: { sleep: 9 } }, null, 'texte']).count, 0);
  assert.strictEqual(pure.run('summarizeReadinessHistory(null, null).count'), 0);
});

test('moteur pur : la synthèse ne touche ni DOM, ni stockage, ni réseau, ni horloge ; la page n\'envoie rien', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/readiness.js'), 'utf8');
  const code = src.slice(src.indexOf('// ───────────── Historique : synthèse pure'));
  assert.doesNotMatch(code, /document\.|window\.|localStorage|sessionStorage|fetch\(|XMLHttpRequest|Date\b|Math\.random|navigator/);
  const page = fs.readFileSync(path.join(ROOT, 'checkin-history.html'), 'utf8');
  assert.doesNotMatch(page, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|https?:\/\/(?!www\.w3\.org)/);
  assert.doesNotMatch(page, /diagnostic médical|maladie|traitement/i);
});

test('précache : la page d\'historique est dans le manifeste et chargée avec le moteur', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'precache-manifest.json'), 'utf8'));
  assert.ok(manifest.resources.some((r) => r.url === 'checkin-history.html'));
  assert.deepStrictEqual(require('../tools/sw-manifest').check(ROOT).errors, []);
});
