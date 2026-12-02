// HomeFit Readiness : calcul du score (HRS), niveaux, explication, stockage du check-in, export/import/restauration, adaptation de la séance
// et PRIORITÉ DE LA SÉCURITÉ. Pondérations et seuils = heuristiques provisoires de produit (aucune validation médicale).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createApp, ROOT } = require('./helpers');

const NOW = new Date(2026, 9, 15, 12, 0, 0); // jeudi 15 octobre 2026
const TODAY = '2026-10-15';
const J = JSON.stringify;
const NONE = { status: 'none', responded: true, limitations: [] };
const declared = (limitations, extra = {}) => ({ status: 'declared', responded: true, limitations, ...extra });
const CHEST = declared(['chest_symptoms']);
const A = (sleep, energy, soreness, stress) => ({ sleep, energy, soreness, stress });
const pure = createApp({ now: NOW });
const compute = (answers) => pure.run(`computeReadiness(${J(answers)})`);

function app(safety = NONE, extra = {}) {
  const a = createApp({ now: NOW });
  a.profile({ startDate: '2026-08-17', safety, ...extra });
  a.settings({ trainingDays: [1, 2, 4, 5], equipment: ['chaise', 'charges', 'elastique'] });
  return a;
}
const checkin = (a, answers) => Object.entries(answers).forEach(([id, v]) => a.run(`saveReadinessAnswer(${J(id)}, ${v})`));

// ───────────── Calcul du score ─────────────

test('HRS : pondérations 30 / 30 / 20 / 20 (somme 100)', () => {
  assert.deepStrictEqual(pure.run('READINESS_WEIGHTS'), { sleep: 30, energy: 30, soreness: 20, stress: 20 });
  assert.strictEqual(Object.values(pure.run('READINESS_WEIGHTS')).reduce((a, b) => a + b, 0), 100);
});

test('HRS : valeurs de référence (meilleur, pire, neutre) et arithmétique exacte', () => {
  assert.strictEqual(compute(A(5, 5, 1, 1)).score, 100);
  assert.strictEqual(compute(A(1, 1, 5, 5)).score, 0);
  assert.strictEqual(compute(A(3, 3, 3, 3)).score, 50);
  // 30*(4-1)/4 + 30*(3-1)/4 + 20*(5-3)/4 + 20*(5-3)/4 = 22,5 + 15 + 10 + 10 = 57,5 → 58
  assert.strictEqual(compute(A(4, 3, 3, 3)).score, 58);
  assert.strictEqual(compute(A(5, 4, 2, 2)).score, 83); // 30 + 22,5 + 15 + 15 = 82,5 → 83
  assert.strictEqual(compute(A(2, 2, 4, 4)).score, 25); // 7,5 + 7,5 + 5 + 5
});

test('HRS : chaque indicateur compte pour son poids (de la pire à la meilleure réponse, toutes choses égales)', () => {
  const base = { sleep: 3, energy: 3, soreness: 3, stress: 3 };
  const span = (id, worst, best) => compute({ ...base, [id]: best }).score - compute({ ...base, [id]: worst }).score;
  assert.strictEqual(span('sleep', 1, 5), 30);
  assert.strictEqual(span('energy', 1, 5), 30);
  assert.strictEqual(span('soreness', 5, 1), 20);
  assert.strictEqual(span('stress', 5, 1), 20);
});

test('HRS : sommeil et énergie élevés augmentent le score ; courbatures et stress élevés le diminuent (monotonie stricte)', () => {
  for (const id of ['sleep', 'energy']) {
    let previous = -1;
    for (let v = 1; v <= 5; v++) { const s = compute({ sleep: 3, energy: 3, soreness: 3, stress: 3, [id]: v }).score; assert.ok(s > previous, `${id}=${v}`); previous = s; }
  }
  for (const id of ['soreness', 'stress']) {
    let previous = 101;
    for (let v = 1; v <= 5; v++) { const s = compute({ sleep: 3, energy: 3, soreness: 3, stress: 3, [id]: v }).score; assert.ok(s < previous, `${id}=${v}`); previous = s; }
  }
  assert.strictEqual(pure.run("normalizeReadinessAnswer('sleep', 5)"), 1);
  assert.strictEqual(pure.run("normalizeReadinessAnswer('soreness', 5)"), 0);
  assert.strictEqual(pure.run("normalizeReadinessAnswer('stress', 1)"), 1);
});

test('HRS : le score est toujours entre 0 et 100 (les 625 combinaisons) et le niveau correspond exactement aux seuils', () => {
  const seen = new Set();
  for (let s = 1; s <= 5; s++) for (let e = 1; e <= 5; e++) for (let c = 1; c <= 5; c++) for (let t = 1; t <= 5; t++) {
    const r = compute(A(s, e, c, t));
    assert.ok(Number.isInteger(r.score) && r.score >= 0 && r.score <= 100, `${s}${e}${c}${t} : ${r.score}`);
    const expected = r.score >= 80 ? 'good' : r.score >= 60 ? 'moderate' : r.score >= 40 ? 'low' : 'recovery';
    assert.strictEqual(r.level, expected, `${s}${e}${c}${t} : score ${r.score}`);
    seen.add(r.level);
  }
  assert.deepStrictEqual([...seen].sort(), ['good', 'low', 'moderate', 'recovery']);
});

test('niveaux : frontières 80 / 60 / 40 et orientations', () => {
  const level = (score) => pure.run(`readinessLevelForScore(${score}).id`);
  assert.deepStrictEqual([100, 80, 79, 60, 59, 40, 39, 0].map(level), ['good', 'good', 'moderate', 'moderate', 'low', 'low', 'recovery', 'recovery']);
  const levels = pure.run('READINESS_LEVELS');
  assert.deepStrictEqual(levels.map((l) => l.orientation), ['Séance habituelle', 'Séance modérée', 'Séance légère', 'Récupération ou repos']);
  assert.deepStrictEqual(levels.map((l) => l.label), ['Bonne préparation', 'Préparation modérée', 'Préparation basse', 'Récupération prioritaire']);
  assert.strictEqual(pure.run('readinessLevelForScore(NaN)'), null);
  assert.strictEqual(pure.run('readinessLevelForScore(null)'), null);
});

test('HRS : déterministe et sans effet de bord (même entrée, même sortie, entrée non modifiée)', () => {
  const input = A(4, 2, 5, 1);
  const frozen = J(input);
  const results = [compute(input), compute(input), compute(JSON.parse(frozen))].map(J);
  assert.strictEqual(results[0], results[1]);
  assert.strictEqual(results[1], results[2]);
  assert.strictEqual(J(input), frozen);
});

test('check-in incomplet ou vide : aucun score, aucune réponse inventée', () => {
  const empty = compute({});
  assert.deepStrictEqual([empty.status, empty.score, empty.level, empty.answered], ['empty', null, null, 0]);
  for (const partial of [A(5, undefined, undefined, undefined), { sleep: 5, energy: 5 }, { sleep: 5, energy: 5, soreness: 1 }]) {
    const r = compute(partial);
    assert.strictEqual(r.status, 'incomplete');
    assert.strictEqual(r.score, null);
    assert.strictEqual(r.level, null);
    assert.ok(r.missing.length > 0);
    assert.ok(!r.missing.some((id) => r.answers[id] !== undefined));
    assert.deepStrictEqual(r.contributions, []);
  }
  // L'absence de réponse n'est jamais lue comme une valeur : ni 0, ni la moyenne
  assert.notStrictEqual(compute({ sleep: 5, energy: 5, soreness: 1 }).score, compute(A(5, 5, 1, 1)).score);
});

test('réponses invalides ignorées (jamais corrigées ni devinées) : 0, 6, décimaux, texte, null, NaN, objets', () => {
  for (const bad of [0, 6, 3.5, '3', null, NaN, Infinity, -1, true, {}, []]) {
    const r = compute({ sleep: 4, energy: 4, soreness: 2, stress: bad });
    assert.strictEqual(r.status, 'incomplete', J(bad));
    assert.strictEqual(r.score, null);
    assert.deepStrictEqual(r.missing, ['stress']);
  }
  assert.strictEqual(compute(null).status, 'empty');
  assert.strictEqual(compute('x').status, 'empty');
  assert.strictEqual(compute({ sleep: 5, energy: 5, soreness: 1, stress: 1, extra: 'diagnostic', fievre: 3 }).score, 100, 'champs inconnus ignorés');
  assert.deepStrictEqual(Object.keys(compute({ sleep: 5, extra: 1 }).answers), ['sleep']);
});

test('moteur pur : aucun DOM, stockage, réseau, horloge ni IA dans le calcul', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/readiness.js'), 'utf8');
  const code = src.slice(0, src.indexOf('// Plan du jour à partir du check-in'));
  assert.doesNotMatch(code, /document\.|window\.|localStorage|sessionStorage|fetch\(|XMLHttpRequest|Date\b|Math\.random|navigator|deepseek|openai|anthropic/i);
});

// ───────────── Explication ─────────────

test('explication : facteurs qui pèsent et qui aident, avec leur contribution en points', () => {
  const ex = pure.run(`explainReadiness(computeReadiness(${J(A(1, 4, 5, 2))}))`);
  assert.strictEqual(ex.score, compute(A(1, 4, 5, 2)).score);
  assert.deepStrictEqual(ex.factors.map((f) => f.id), ['sleep', 'energy', 'soreness', 'stress']);
  const byId = Object.fromEntries(ex.factors.map((f) => [f.id, f]));
  assert.strictEqual(byId.sleep.impact, 'weigh');
  assert.strictEqual(byId.soreness.impact, 'weigh');
  assert.strictEqual(byId.energy.impact, 'help');
  assert.strictEqual(byId.stress.impact, 'help');
  assert.deepStrictEqual(ex.weighing.map((f) => f.id), ['sleep', 'soreness'], 'classés par poids de la perte');
  assert.match(ex.summary, /Ce qui pèse le plus : ton sommeil de la nuit et des courbatures/);
  assert.match(ex.summary, /Ce qui t’aide : un stress faible et ton énergie du moment/);
  assert.match(byId.sleep.text, /Sommeil : très mal \(1\/5\) → 0 points sur 30/);
  assert.strictEqual(ex.factors.reduce((sum, f) => sum + f.points, 0), ex.score, 'les points affichés somment au score (valeurs entières de cet exemple)');
});

test('explication : indicateurs tous moyens = aucun facteur marquant ; check-in incomplet = pas d\'explication', () => {
  assert.match(pure.run(`explainReadiness(computeReadiness(${J(A(3, 3, 3, 3))})).summary`), /dans la moyenne/);
  assert.strictEqual(pure.run(`explainReadiness(computeReadiness(${J({ sleep: 5 })}))`), null);
  assert.strictEqual(pure.run('explainReadiness(null)'), null);
});

test('interface : chaque question a 5 libellés, aucune question médicale ni de diagnostic', () => {
  const q = pure.run('READINESS_QUESTIONS');
  assert.deepStrictEqual(Object.keys(q), ['sleep', 'energy', 'soreness', 'stress']);
  Object.values(q).forEach((entry) => assert.strictEqual(entry.options.length, 5));
  assert.doesNotMatch(J(q), /douleur|symptôme|maladie|médic|diagnostic|poitrine|cœur|tension|fièvre|blessure|traitement/i);
});

// ───────────── Stockage du check-in ─────────────

test('stockage : réponse enregistrée, modifiée, conservée après rechargement (même stockage, nouvelle instance)', () => {
  const a = app();
  assert.strictEqual(a.run('getReadinessToday()'), null);
  a.run("saveReadinessAnswer('sleep', 4)");
  a.run("saveReadinessAnswer('energy', 2)");
  assert.deepStrictEqual(a.run('getReadinessToday()'), { date: TODAY, answers: { sleep: 4, energy: 2 }, skipped: false });
  a.run("saveReadinessAnswer('sleep', 2)"); // modification
  assert.strictEqual(a.run('getReadinessToday().answers.sleep'), 2);
  const reloaded = createApp({ now: NOW, store: a.store }); // rechargement : nouvelle instance, même stockage
  assert.deepStrictEqual(reloaded.run('getReadinessToday().answers'), { sleep: 2, energy: 2 });
  assert.strictEqual(Object.keys(JSON.parse(a.store.hfc_readiness)).sort().join(), 'answers,date,skipped');
});

test('stockage : seules des réponses 1 à 5 sont acceptées ; rien d\'autre n\'est jamais écrit', () => {
  const a = app();
  for (const bad of [0, 6, 2.5, '3', null, NaN]) assert.strictEqual(a.run(`saveReadinessAnswer('sleep', ${J(bad)})`), null);
  assert.strictEqual(a.run("saveReadinessAnswer('fievre', 3)"), null);
  assert.strictEqual(a.run("saveReadinessAnswer('__proto__', 3)"), null);
  assert.strictEqual(a.store.hfc_readiness, undefined, 'rien n\'a été écrit');
});

test('stockage : « passer » ne produit ni score ni pénalité ; faire le check-in ensuite est possible', () => {
  const a = app();
  const baseline = { workout: J(a.run('getTodayWorkout(getProfile())')), streak: a.run('getStreak()'), plan: J(a.run('getWeekPlan()')) };
  a.run('skipReadinessToday()');
  assert.deepStrictEqual(a.run('getReadinessToday()'), { date: TODAY, answers: {}, skipped: true });
  const plan = a.run('getReadinessPlan()');
  assert.deepStrictEqual([plan.status, plan.skipped, plan.result.score, plan.adaptation, plan.recovery, plan.trace], ['empty', true, null, null, false, null]);
  assert.deepStrictEqual({ workout: J(a.run('getTodayWorkout(getProfile())')), streak: a.run('getStreak()'), plan: J(a.run('getWeekPlan()')) }, baseline, 'séance, série et plan strictement inchangés');
  a.run("saveReadinessAnswer('sleep', 5)"); // la personne change d'avis : le drapeau « passé » disparaît
  assert.strictEqual(a.run('getReadinessToday().skipped'), false);
});

test('stockage : un seul jour conservé (un check-in d\'un autre jour est supprimé, jamais un historique)', () => {
  const store = {};
  const yesterday = createApp({ now: new Date(2026, 9, 14, 12), store });
  yesterday.profile({ startDate: '2026-08-17' });
  ['sleep', 'energy', 'soreness', 'stress'].forEach((id) => yesterday.run(`saveReadinessAnswer(${J(id)}, 2)`));
  assert.ok(store.hfc_readiness);
  const today = createApp({ now: NOW, store });
  assert.strictEqual(today.run('getReadinessToday()'), null, 'le check-in d\'hier ne s\'applique pas à aujourd\'hui');
  assert.strictEqual(store.hfc_readiness, undefined, 'et il n\'est pas conservé');
  assert.strictEqual(today.run('getReadinessPlan().adaptation'), null);
});

test('stockage : « recommencer » efface le check-in du jour ; données corrompues ignorées sans erreur', () => {
  const a = app();
  checkin(a, A(1, 1, 5, 5));
  a.run('resetReadinessToday()');
  assert.strictEqual(a.run('getReadinessToday()'), null);
  for (const raw of ['pas du json', '{"date":"x"}', '{"date":"2026-10-15","answers":{"sleep":9}}', '{"date":"2026-10-15","answers":{"fievre":3}}', '[]', '"texte"', '{"date":"2026-10-15","answers":[],"skipped":"oui"}']) {
    a.store.hfc_readiness = raw;
    assert.doesNotThrow(() => a.run('getReadinessToday()'), raw);
    assert.strictEqual(a.run('getReadinessToday()'), null, raw);
  }
});

// ───────────── Export, import, restauration ─────────────

test('export : le check-in du jour est exporté (réponses 1 à 5 seulement) ; sans check-in le champ est vide', () => {
  const a = app();
  assert.strictEqual(a.run('collectExportData().readiness'), null);
  checkin(a, A(4, 3, 2, 1));
  assert.deepStrictEqual(a.run('collectExportData().readiness'), { date: TODAY, answers: A(4, 3, 2, 1), skipped: false });
  assert.doesNotMatch(J(a.run('collectExportData().readiness')), /chest|knees|poitrine|symptom/i);
});

test('import : un check-in valide est restauré sur un appareil neuf ; une ancienne sauvegarde sans check-in reste compatible', () => {
  const source = app();
  checkin(source, A(5, 4, 2, 2));
  const json = J(source.run('collectExportData()'));
  const target = createApp({ now: NOW });
  target.run(`importData(${J(json)})`);
  assert.deepStrictEqual(target.run('getReadinessToday().answers'), A(5, 4, 2, 2));
  assert.strictEqual(target.run('getReadinessPlan().result.score'), 83);
  // Ancienne sauvegarde : champ absent
  const old = JSON.parse(json);
  delete old.readiness;
  const t2 = app();
  checkin(t2, A(1, 1, 5, 5));
  t2.run(`importData(${J(J(old))})`);
  assert.deepStrictEqual(t2.run('getReadinessToday().answers'), A(1, 1, 5, 5), 'le check-in de l\'appareil n\'est pas effacé par une sauvegarde sans cette donnée');
});

test('import : données manipulées ou malformées refusées avant toute écriture', () => {
  const base = JSON.parse(J(app().run('collectExportData()')));
  const bad = [
    { date: TODAY, answers: { sleep: 9, energy: 1, soreness: 1, stress: 1 } }, { date: TODAY, answers: { sleep: 3, fievre: 4 } }, { date: 'hier', answers: {} },
    { date: TODAY, answers: { sleep: '3' } }, { date: TODAY, answers: [] }, 'texte', 12, [], { date: '2999-01-01', answers: {} },
    { date: TODAY, answers: {}, skipped: 'oui' }, { answers: { sleep: 3 } }, { date: TODAY, answers: { sleep: 3.5 } },
  ];
  for (const readiness of bad) {
    const target = app();
    checkin(target, A(2, 2, 2, 2));
    const before = J(target.store);
    assert.throws(() => target.run(`importData(${J(J({ ...base, readiness }))})`), /Check-in matinal invalide/, J(readiness));
    assert.strictEqual(J(target.store), before, `${J(readiness)} : aucune écriture`);
  }
});

test('import et restauration : la journée la plus récente l\'emporte ; à date égale, le check-in de l\'appareil est conservé', () => {
  const source = app();
  checkin(source, A(5, 5, 1, 1));
  const json = J(source.run('collectExportData()'));
  // Même jour : l'appareil garde sa modification locale
  const same = app();
  checkin(same, A(1, 1, 5, 5));
  same.run(`importData(${J(json)})`);
  assert.deepStrictEqual(same.run('getReadinessToday().answers'), A(1, 1, 5, 5));
  // Restauration locale : même règle
  const restore = app();
  checkin(restore, A(3, 3, 3, 3));
  restore.run('createLocalBackup("test")');
  checkin(restore, A(4, 4, 2, 2));
  restore.run('restoreLocalBackup()');
  assert.deepStrictEqual(restore.run('getReadinessToday().answers'), A(4, 4, 2, 2));
  assert.strictEqual(restore.run('mergeReadinessEntries(null, { date: "2026-10-15", answers: {}, skipped: true }).skipped'), true);
  assert.strictEqual(restore.run('mergeReadinessEntries({ date: "2026-10-14", answers: {} , skipped: false }, { date: "2026-10-15", answers: {}, skipped: true }).date'), '2026-10-15');
  assert.strictEqual(restore.run('mergeReadinessEntries({ date: "2026-10-15", answers: {}, skipped: false }, { date: "2026-10-14", answers: {}, skipped: true }).date'), '2026-10-15');
});

test('import atomique : un échec d\'écriture du check-in annule tout', () => {
  const source = app();
  checkin(source, A(5, 5, 1, 1));
  const json = J(source.run('collectExportData()'));
  const target = createApp({ now: NOW });
  target.profile({ name: 'Cible', startDate: '2026-08-17', safety: NONE });
  const before = target.store.hfc_profile;
  target.run(`globalThis.__set = localStorage.setItem; globalThis.__once = false; localStorage.setItem = (k, v) => { if (k === 'hfc_readiness' && !__once) { __once = true; throw new Error('quota'); } return __set.call(localStorage, k, v); };`);
  assert.throws(() => target.run(`importData(${J(json)})`));
  assert.strictEqual(target.store.hfc_profile, before, 'profil inchangé');
  assert.strictEqual(target.store.hfc_readiness, undefined);
});

test('réinitialisation de la progression et effacement des données : le check-in est effacé', () => {
  const a = app();
  checkin(a, A(5, 5, 1, 1));
  a.run('resetProgression()');
  assert.strictEqual(a.store.hfc_readiness, undefined);
  checkin(a, A(5, 5, 1, 1));
  a.run('eraseAllData()');
  assert.strictEqual(a.store.hfc_readiness, undefined);
});

test('hors ligne : aucun appel réseau dans le moteur, le stockage ni la page de check-in', () => {
  for (const file of ['js/readiness.js', 'checkin.html']) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\/(?!www\.w3\.org)/, file);
  }
  const storage = fs.readFileSync(path.join(ROOT, 'js/storage.js'), 'utf8');
  const block = storage.slice(storage.indexOf('// ───────────── Check-in matinal'), storage.indexOf('function collectExportData'));
  assert.doesNotMatch(block, /fetch\(|XMLHttpRequest|sendBeacon/);
});

// ───────────── Plan et adaptation de la séance ─────────────

const PLAN_CASES = [
  ['bonne préparation', A(5, 4, 2, 2), 'good', null, false],
  ['préparation modérée', A(4, 4, 3, 3), 'moderate', 'reduce-sets', false],
  ['préparation basse', A(4, 3, 3, 3), 'low', 'light', false],
  ['récupération prioritaire', A(2, 2, 4, 4), 'recovery', null, true],
];

for (const [label, answers, level, adaptation, recovery] of PLAN_CASES) {
  test(`plan : ${label} → niveau ${level}, adaptation ${adaptation || 'aucune'}${recovery ? ', récupération proposée' : ''}`, () => {
    const a = app();
    checkin(a, answers);
    const plan = a.run('getReadinessPlan()');
    assert.strictEqual(plan.result.level, level);
    assert.strictEqual(plan.available, true);
    assert.strictEqual(plan.adaptation ? plan.adaptation.type : null, adaptation);
    assert.strictEqual(plan.recovery, recovery);
    assert.match(plan.explanation.summary, /\S/);
    if (adaptation) assert.match(plan.adaptation.label, new RegExp(`Préparation du jour : ${plan.result.score}/100`), 'adaptation traçable : score et raison');
    assert.strictEqual(plan.trace === null, level === 'good');
  });
}

test('adaptation : modérée = une série en moins par exercice (jamais moins de 1) ; légère = idem + repos ≤ 30 s ; mécanisme existant', () => {
  const base = app();
  const normal = base.run('getTodayWorkout(getProfile())');
  const total = (w) => w.exercises.reduce((n, e) => n + e.sets, 0);
  const moderate = app();
  checkin(moderate, A(4, 4, 3, 3));
  const plan = moderate.run('getReadinessPlan()');
  const out = moderate.run(`applyReadinessAdaptation(getTodayWorkout(getProfile()).exercises, getReadinessPlan(), getProfile(), 60)`);
  assert.strictEqual(out.applied, true);
  assert.strictEqual(out.restSeconds, 60);
  assert.strictEqual(out.exercises.length, normal.exercises.length);
  out.exercises.forEach((e, i) => assert.strictEqual(e.sets, Math.max(1, normal.exercises[i].sets - 1)));
  assert.ok(total({ exercises: out.exercises }) < total(normal));
  // Même résultat que l'adaptation du coach correspondante (aucun second moteur)
  const viaCoach = moderate.run(`applyCoachAdaptation(getTodayWorkout(getProfile()).exercises, ${J({ type: 'reduce-sets' })}, getProfile(), 60)`);
  assert.deepStrictEqual(out.exercises, viaCoach.exercises);
  assert.ok(plan.adaptation);

  const light = app();
  checkin(light, A(4, 3, 3, 3));
  const lightOut = light.run(`applyReadinessAdaptation(getTodayWorkout(getProfile()).exercises, getReadinessPlan(), getProfile(), 60)`);
  assert.strictEqual(lightOut.applied, true);
  assert.strictEqual(lightOut.restSeconds, 30);
  lightOut.exercises.forEach((e, i) => assert.strictEqual(e.sets, Math.max(1, normal.exercises[i].sets - 1)));
});

test('adaptation : bonne préparation = séance strictement identique à celle du moteur (aucune augmentation, aucune modification)', () => {
  const baseline = app().run('getTodayWorkout(getProfile())');
  const good = app();
  checkin(good, A(5, 5, 1, 1));
  const out = good.run('applyReadinessAdaptation(getTodayWorkout(getProfile()).exercises, getReadinessPlan(), getProfile(), 60)');
  assert.strictEqual(out.applied, false);
  assert.deepStrictEqual(out.exercises, baseline.exercises);
  assert.strictEqual(out.restSeconds, 60);
  assert.deepStrictEqual(good.run('getTodayWorkout(getProfile())'), baseline);
  assert.strictEqual(good.run('getReadinessPlan().adaptation'), null);
});

test('adaptation : récupération prioritaire → séance de récupération par défaut ; choix explicite, jour de jeûne ou séance habituelle l\'emportent', () => {
  const a = app();
  checkin(a, A(2, 2, 4, 4));
  const title = (opts) => a.run(`chooseReadinessTitle(getReadinessPlan(), ${J(opts)})`);
  assert.strictEqual(title({}), 'Récupération');
  assert.strictEqual(title({ chosenTitle: 'Haut du corps' }), 'Haut du corps', 'le choix explicite de la personne est respecté');
  assert.strictEqual(title({ fastTitle: 'Récupération' }), 'Récupération');
  assert.strictEqual(title({ overridden: true }), null, '« séance habituelle » : comportement normal du moteur');
  assert.strictEqual(a.run("getTodayWorkout(getProfile(), chooseReadinessTitle(getReadinessPlan(), {})).recovery"), true);
  // La récupération n'est pas réduite une seconde fois
  const out = a.run(`applyReadinessAdaptation(getTodayWorkout(getProfile(), 'Récupération').exercises, getReadinessPlan(), getProfile(), 10, { isRecovery: true })`);
  assert.strictEqual(out.applied, false);
});

test('adaptation : sans check-in (ou incomplet, ou passé) → comportement normal du moteur, sans pénalité ni dégradation', () => {
  const baseline = app().run('getTodayWorkout(getProfile())');
  for (const prepare of [() => {}, (a) => checkin(a, { sleep: 1, energy: 1 }), (a) => a.run('skipReadinessToday()')]) {
    const a = app();
    prepare(a);
    const plan = a.run('getReadinessPlan()');
    assert.strictEqual(plan.result.score, null);
    assert.strictEqual(plan.adaptation, null);
    assert.strictEqual(plan.recovery, false);
    assert.strictEqual(a.run('chooseReadinessTitle(getReadinessPlan(), {})'), null);
    assert.deepStrictEqual(a.run('getTodayWorkout(getProfile())'), baseline);
    const out = a.run('applyReadinessAdaptation(getTodayWorkout(getProfile()).exercises, getReadinessPlan(), getProfile(), 60)');
    assert.deepStrictEqual([out.applied, out.restSeconds], [false, 60]);
  }
});

// ───────────── La sécurité garde la priorité ─────────────

test('sécurité : politique bloquante (symptômes thoraciques) — un score parfait n\'ouvre RIEN', () => {
  for (const safety of [CHEST, declared(['chest_symptoms'], { chestContext: 'evaluated' }), declared(['chest_symptoms', 'knees'], { declined: true, acknowledgedAt: '2026-10-01' })]) {
    const a = app(safety);
    checkin(a, A(5, 5, 1, 1)); // score 100
    const plan = a.run('getReadinessPlan()');
    assert.strictEqual(plan.result.score, 100);
    assert.strictEqual(plan.available, false);
    assert.strictEqual(plan.blockedBySafety, true);
    assert.deepStrictEqual([plan.adaptation, plan.recovery, plan.trace], [null, false, null]);
    assert.strictEqual(a.run('getTodayWorkout(getProfile()).exercises.length'), 0);
    assert.strictEqual(a.run('getRecoveryWorkout(getProfile()).exercises.length'), 0);
    assert.strictEqual(a.run('chooseReadinessTitle(getReadinessPlan(), {})'), null);
    assert.strictEqual(a.run("getTodayWorkout(getProfile(), 'Récupération').exercises.length"), 0, 'même la récupération reste fermée');
    assert.strictEqual(a.run("evaluateSafetyPolicy(getProfile(), { action: 'start-training' }).allowed"), false);
  }
});

test('sécurité : récupération prioritaire + politique bloquante = aucune récupération proposée (la sécurité d\'abord)', () => {
  const a = app(CHEST);
  checkin(a, A(1, 1, 5, 5));
  const plan = a.run('getReadinessPlan()');
  assert.strictEqual(plan.recovery, false);
  assert.strictEqual(plan.adaptation, null);
  assert.strictEqual(a.run("getTodayWorkout(getProfile(), chooseReadinessTitle(getReadinessPlan(), {})).exercises.length"), 0);
});

test('sécurité : moteur absent, en erreur ou composants incohérents → aucune adaptation, aucune recommandation (fail-closed)', () => {
  const breaks = ['globalThis.evaluateSafetyPolicy = undefined;', "globalThis.evaluateSafetyPolicy = () => { throw new Error('boom'); };", 'globalThis.__hfSafetyComponents.safety = 2;', 'delete globalThis.__hfSafetyComponents;'];
  for (const mutation of breaks) {
    const a = app();
    checkin(a, A(1, 1, 5, 5));
    a.run(mutation);
    const plan = a.run('getReadinessPlan()');
    assert.strictEqual(plan.available, false, mutation);
    assert.deepStrictEqual([plan.adaptation, plan.recovery], [null, false], mutation);
  }
});

test('sécurité : restrictions existantes toujours appliquées dans la séance adaptée (genoux, dos, épaules, avis professionnel)', () => {
  for (const limitations of [['knees'], ['back'], ['shoulders'], ['professional_advice'], ['knees', 'back', 'shoulders', 'balance', 'mobility']]) {
    for (const answers of [A(4, 4, 3, 3), A(4, 3, 3, 3)]) {
      const a = app(declared(limitations));
      checkin(a, answers);
      const today = a.run('getTodayWorkout(getProfile())');
      const out = a.run('applyReadinessAdaptation(getTodayWorkout(getProfile()).exercises, getReadinessPlan(), getProfile(), 60)');
      const ids = out.exercises.map((e) => e.id);
      // Aucun exercice incompatible, aucun exercice hors plafond d'intensité
      const incompatible = ids.filter((id) => !a.run(`evaluateExerciseCompatibility(${J(id)}, getProfile()).compatible`));
      assert.deepStrictEqual(incompatible, [], `${limitations} / ${J(answers)}`);
      const policy = a.run("evaluateSafetyPolicy(getProfile(), { action: 'start-training' })");
      ids.forEach((id) => assert.ok(a.run(`isExerciseIntensityAllowed(${J(id)}, ${J(policy.maxIntensity)})`), `${id} : plafond d'intensité`));
      // Aucun exercice ajouté par Readiness : sous-ensemble de la séance du moteur
      ids.forEach((id) => assert.ok(today.exercises.some((e) => e.id === id), `${id} n'est pas dans la séance du moteur`));
      // Jamais plus de séries que la séance du moteur
      out.exercises.forEach((e) => assert.ok(e.sets <= today.exercises.find((x) => x.id === e.id).sets));
    }
  }
});

test('sécurité : Readiness ne contient aucune règle de sécurité dupliquée et n\'écrit dans aucun registre de sécurité', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/readiness.js'), 'utf8');
  assert.doesNotMatch(src, /chest_symptoms|knees|professional_advice|limitations|SAFETY_POLICY_PARAMETERS|SAFETY_INTENSITY_REGISTRY|SAFETY_ACTIVITIES|maxIntensity|exercise-incompatible/);
  assert.match(src, /applyCoachAdaptation\(/, 'réutilise l\'adaptation existante');
  assert.match(src, /isTrainingAuthorizedNow\(\)/, 'interroge la politique de sécurité');
  // Readiness ne modifie aucune validation : le registre reste celui du dossier du 2026-12-01 (49 validés par le propriétaire, 0 par un professionnel)
  const gate = require('../tools/release-gate');
  const report = gate.collectReport(ROOT);
  assert.deepStrictEqual([report.total, report.validated, report.byRole.owner, report.byRole.professional], [49, 49, 49, 0]);
});

test('adaptation et séance : un check-in n\'ajoute aucune séance, aucun badge, aucune progression et ne change pas la série', () => {
  const a = app();
  const before = { sessions: a.run('getSessionLog().length'), progress: a.run('getProgramProgress().sessionsCompleted'), streak: a.run('getStreak()'), plan: J(a.run('getWeekPlan()')), adjust: a.run('getAdjustments()') };
  checkin(a, A(1, 1, 5, 5));
  a.run('skipReadinessToday()');
  assert.deepStrictEqual({ sessions: a.run('getSessionLog().length'), progress: a.run('getProgramProgress().sessionsCompleted'), streak: a.run('getStreak()'), plan: J(a.run('getWeekPlan()')), adjust: a.run('getAdjustments()') }, before);
});

test('précache : Readiness est dans le manifeste (page et moteur) et les pages concernées le chargent', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'precache-manifest.json'), 'utf8'));
  const urls = manifest.resources.map((r) => r.url);
  ['js/readiness.js', 'checkin.html'].forEach((f) => assert.ok(urls.includes(f), f));
  for (const page of ['checkin.html', 'dashboard.html', 'workout.html']) assert.match(fs.readFileSync(path.join(ROOT, page), 'utf8'), /<script src="js\/readiness\.js"><\/script>/, page);
  assert.deepStrictEqual(require('../tools/sw-manifest').check(ROOT).errors, []);
});
