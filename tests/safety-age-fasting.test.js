// Lot 2 : âge (date de naissance) et jeûne dans la politique centrale. Règles décidées par le propriétaire (voir docs/safety-policy-provisional.md).
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('./helpers');

const NOW = new Date(2026, 9, 15, 12, 0, 0); // jeudi 15 octobre 2026
const J = JSON.stringify;
const NONE = { status: 'none', responded: true, limitations: [] };
const declared = (limitations) => ({ status: 'declared', responded: true, limitations });
const FAST = (start, days) => ({ fasts: [{ start, days }] });

function app(profile = {}, settings = {}) {
  const a = createApp({ now: NOW });
  a.profile({ startDate: '2026-08-17', safety: NONE, ...profile });
  a.settings({ equipment: ['chaise', 'charges', 'elastique'], trainingDays: [1, 2, 4, 5], ...settings });
  return a;
}
const policy = (a, ctx = { action: 'view' }) => a.run(`(() => { const p = evaluateSafetyPolicy(getProfile(), ${J(ctx)}); return JSON.parse(JSON.stringify(p)); })()`);

test('âge : groupes calculés au jour près (17 ans 364 jours = mineur, 18 ans = adulte, 65 ans = senior)', () => {
  const a = app();
  const g = (b) => a.run(`ageGroupOf(${J(b)}, '2026-10-15')`);
  assert.strictEqual(g('2008-10-16'), 'minor'); // 17 ans, 364 jours
  assert.strictEqual(g('2008-10-15'), 'adult'); // 18 ans aujourd'hui
  assert.strictEqual(g('1961-10-16'), 'adult'); // 64 ans
  assert.strictEqual(g('1961-10-15'), 'senior'); // 65 ans aujourd'hui
  assert.strictEqual(g('1952-10-16'), 'senior'); // 74 ans
  assert.strictEqual(g('1951-10-15'), 'elder'); // 75 ans aujourd'hui
  ['2026-10-16', 'abc', null, undefined, 20080101, '2008-13-40', '1800-01-01'].forEach((bad) => assert.strictEqual(g(bad), 'unknown', String(bad)));
});

test('âge : date de naissance absente = adulte (aucune restriction), jamais lue depuis le stockage pour `derived`', () => {
  const a = app();
  assert.strictEqual(policy(a).ageGroup, 'unknown');
  assert.strictEqual(policy(a).canStartTraining, true);
  assert.strictEqual(policy(a).tier, 'clear');
  // une valeur « derived » écrite dans le stockage est ignorée
  const b = app({ birthDate: '1990-01-01', derived: { ageGroup: 'minor' } });
  assert.strictEqual(policy(b).ageGroup, 'adult');
  assert.strictEqual(b.run('saveProfile(getProfile()), JSON.parse(localStorage.getItem("hfc_profile")).derived'), undefined);
});

test('mineur : aucun entraînement, récupération (échauffement et étirements) seulement, aucune progression', () => {
  const a = app({ birthDate: '2010-05-05' });
  const p = policy(a);
  assert.strictEqual(p.minorMode, true);
  assert.strictEqual(p.canStartTraining, false);
  assert.strictEqual(p.canOfferRecovery, true);
  assert.strictEqual(p.restrictedToRecovery, true);
  assert.strictEqual(p.allowFasting, false);
  assert.strictEqual(p.maxIntensity, 'low');
  assert.strictEqual(p.allowIncrease, false);
  assert.ok(p.messages.some((m) => m.id === 'minor-warmup-stretch-only' && /échauffement et d’étirement/.test(m.text)));
  assert.ok(p.pendingReview.includes('minor-warmup-stretch-only'));
  // la séance du jour est remplacée par la récupération, jamais une séance d'effort
  const w = a.run('getTodayWorkout(getProfile())');
  assert.strictEqual(w.recovery, true);
  assert.ok(w.exercises.length > 0);
  assert.ok(/échauffement et d’étirement/.test(w.safetyNote));
  const ids = w.exercises.map((e) => e.id);
  ['pompes', 'squat', 'burpees', 'mountain-climbers', 'squat-jump'].forEach((id) => assert.ok(!ids.includes(id), id));
  // exceptions décidées par le propriétaire : « genoux hauts » et « jumping jacks » dans l'échauffement
  assert.deepStrictEqual(p.intensityExceptions, ['genoux-hauts', 'jumping-jacks']);
  ['genoux-hauts', 'jumping-jacks'].forEach((id) => assert.ok(ids.includes(id), id));
  for (const action of ['start-training', 'swap', 'adjust-up', 'coach-adapt']) {
    assert.strictEqual(policy(a, { action, exerciseId: 'pompes', adaptation: { type: 'light' } }).allowed, false, action);
  }
  assert.strictEqual(policy(a, { action: 'start-recovery' }).allowed, true);
  assert.strictEqual(policy(a, { action: 'start-activity', activity: 'kegel' }).allowed, false);
  assert.strictEqual(policy(a, { action: 'start-activity', activity: 'hydration' }).allowed, true);
});

test('mineur : les exceptions d\'échauffement disparaissent dès qu\'une autre restriction d\'intensité s\'applique', () => {
  for (const profile of [{ safety: declared(['professional_advice']) }, { safety: { status: 'unanswered', responded: false, limitations: [] } }]) {
    const a = app({ birthDate: '2010-05-05', ...profile });
    assert.deepStrictEqual(policy(a).intensityExceptions, []);
    const ids = a.run('getTodayWorkout(getProfile()).exercises.map((e) => e.id)');
    ['genoux-hauts', 'jumping-jacks'].forEach((id) => assert.ok(!ids.includes(id), id));
  }
  // précaution « genoux » : le filtre de compatibilité écarte quand même les sauts
  const knees = app({ birthDate: '2010-05-05', safety: declared(['knees']) });
  assert.ok(!knees.run('getTodayWorkout(getProfile()).exercises.map((e) => e.id)').includes('jumping-jacks'));
  // la séance d'un adulte n'est pas concernée
  assert.deepStrictEqual(policy(app({ birthDate: '1990-01-01' })).intensityExceptions, []);
  // l'exception ne vaut pas pour un swap ou une séance d'effort
  assert.strictEqual(policy(app({ birthDate: '2010-05-05' }), { action: 'swap', exerciseId: 'jumping-jacks' }).allowed, false);
});

test('mineur + symptômes thoraciques : tout reste bloqué, récupération comprise', () => {
  const a = app({ birthDate: '2010-05-05', safety: declared(['chest_symptoms']) });
  const p = policy(a);
  assert.strictEqual(p.canOfferRecovery, false);
  assert.strictEqual(p.restrictedToRecovery, false);
  assert.strictEqual(a.run('getTodayWorkout(getProfile()).exercises.length'), 0);
});

test('mineur : le jeûne n\'est ni ajouté ni pris en compte, Analytics refusé même après consentement', () => {
  const a = app({ birthDate: '2010-05-05' }, FAST('2026-10-15', 3));
  assert.deepStrictEqual(a.run('getFasts()'), []);
  assert.strictEqual(a.run("fastPhaseOn('2026-10-15')"), null);
  assert.deepStrictEqual(a.run("addFast('2026-11-01', 2)"), []);
  a.set('hfc_analytics', { age: 'adult', consent: true, installId: 'a'.repeat(32) });
  assert.strictEqual(a.run('analyticsGetState().age'), 'minor');
  assert.strictEqual(a.run('analyticsGetState().consent'), false);
});

test('senior (65 à 74 ans) : plafond « modérée », message, progression inchangée', () => {
  const a = app({ birthDate: '1956-01-01' });
  const p = policy(a);
  assert.strictEqual(p.ageGroup, 'senior');
  assert.strictEqual(p.maxIntensity, 'moderate');
  assert.strictEqual(p.canStartTraining, true);
  assert.strictEqual(p.tier, 'clear');
  assert.ok(p.messages.some((m) => m.id === 'senior-moderate-cap'));
  assert.strictEqual(p.balanceExercises, 2);
  const ids = a.run('getTodayWorkout(getProfile()).exercises.map((e) => e.id)');
  ['burpees', 'mountain-climbers', 'star-jump', 'squat-jump', 'jumping-jacks', 'genoux-hauts', 'pike-pushup'].forEach((id) => assert.ok(!ids.includes(id), id));
  // adulte de moins de 65 ans : aucun plafond
  assert.strictEqual(policy(app({ birthDate: '1990-01-01' })).maxIntensity, 'high');
});

test('senior + avis professionnel : le plafond le plus bas l\'emporte', () => {
  assert.strictEqual(policy(app({ birthDate: '1956-01-01', safety: declared(['professional_advice']) })).maxIntensity, 'low');
});

test('jeûne : plus de 24 h = intensité faible pendant le jeûne ; 1 jour = inchangé', () => {
  const during = policy(app({}, FAST('2026-10-14', 3)));
  assert.strictEqual(during.maxIntensity, 'low');
  assert.ok(during.messages.some((m) => m.id === 'fast-low-intensity'));
  assert.strictEqual(policy(app({}, FAST('2026-10-15', 1))).maxIntensity, 'high');
  assert.strictEqual(policy(app({}, FAST('2026-10-16', 3))).maxIntensity, 'high'); // veille : pas de plafond
});

test('jeûne de 4 à 14 jours : « faible » les 2 premiers jours de reprise ; jeûne de 3 jours : pas de palier', () => {
  // jour `d` (1, 2, 3…) de la reprise, aujourd'hui = 2026-10-15 : le jeûne a commencé `days + d - 1` jours plus tôt
  const refeed = (days, d) => {
    const start = new Date(2026, 9, 15 - days - (d - 1), 12);
    const iso = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    const a = app({}, FAST(iso, days));
    assert.strictEqual(a.run("fastPhaseOn('2026-10-15') && fastPhaseOn('2026-10-15').phase"), d <= Math.max(2, Math.ceil(days / 2)) ? 'refeed' : null);
    return policy(a);
  };
  assert.strictEqual(refeed(4, 1).maxIntensity, 'low');
  assert.strictEqual(refeed(4, 2).maxIntensity, 'low');
  assert.strictEqual(refeed(4, 3).maxIntensity, 'high'); // plus en reprise
  assert.strictEqual(refeed(10, 2).maxIntensity, 'low');
  assert.strictEqual(refeed(10, 3).maxIntensity, 'high'); // reprise jour 3 sur 5 : le palier de 48 h est passé
  assert.strictEqual(refeed(14, 2).maxIntensity, 'low');
  assert.strictEqual(refeed(3, 1).maxIntensity, 'high'); // jeûne de 3 jours : pas de palier
  assert.strictEqual(refeed(2, 1).maxIntensity, 'high');
});

test('jeûne de plus de 3 jours : message de suivi médical (veille, jeûne, reprise) ; 3 jours ou moins : aucun', () => {
  assert.ok(policy(app({}, FAST('2026-10-14', 4))).messages.some((m) => m.id === 'fast-medical-follow-up'));
  assert.ok(policy(app({}, FAST('2026-10-16', 4))).messages.some((m) => m.id === 'fast-medical-follow-up')); // veille
  assert.ok(!policy(app({}, FAST('2026-10-14', 3))).messages.some((m) => m.id === 'fast-medical-follow-up'));
});

test('jeûne + avis professionnel : aucun effort, seule la récupération douce reste possible', () => {
  const a = app({ safety: declared(['professional_advice']) }, FAST('2026-10-14', 3));
  const p = policy(a);
  assert.strictEqual(p.canStartTraining, false);
  assert.strictEqual(p.canOfferRecovery, true);
  assert.strictEqual(p.restrictedToRecovery, true);
  assert.ok(p.messages.some((m) => m.id === 'fast-no-effort'));
  assert.strictEqual(a.run('getTodayWorkout(getProfile()).recovery'), true);
  // hors jeûne, la même personne s'entraîne (plafond faible)
  assert.strictEqual(policy(app({ safety: declared(['professional_advice']) })).canStartTraining, true);
});

test('jeûne + symptômes thoraciques : rien, récupération comprise (inchangé)', () => {
  const p = policy(app({ safety: declared(['chest_symptoms']) }, FAST('2026-10-14', 3)));
  assert.strictEqual(p.canStartTraining, false);
  assert.strictEqual(p.canOfferRecovery, false);
  assert.ok(!p.messages.some((m) => m.id === 'fast-no-effort'));
});

test('export / import : la date de naissance est validée, `derived` n\'est jamais exporté ni importé', () => {
  const a = app({ birthDate: '1990-01-01' });
  const data = a.run('JSON.parse(JSON.stringify(collectExportData()))');
  assert.strictEqual(data.profile.birthDate, '1990-01-01');
  assert.strictEqual(data.profile.derived, undefined);
  for (const bad of ['2026-12-31', 'abc', 19900101, '2026-02-30']) {
    const r = a.run(`(() => { try { validateImportData(${J({ ...data, profile: { ...data.profile, birthDate: bad } })}); return 'ok'; } catch (e) { return e.message; } })()`);
    assert.strictEqual(r, 'Date de naissance invalide', String(bad));
  }
  const kept = a.run(`validateImportData(${J({ ...data, profile: { ...data.profile, derived: { ageGroup: 'minor' } } })}).profile.derived`);
  assert.strictEqual(kept, undefined);
});

const BALANCE = ['transfert-poids', 'appui-une-jambe', 'assis-debout-lent', 'marche-talon-pointe', 'leve-genou-appui'];
const idsOf = (a) => a.run('getTodayWorkout(getProfile()).exercises.map((e) => e.id)');

test('75 ans et plus : plafond « faible », 3 exercices d\'équilibre ; 65 à 74 ans : 2 ; adulte : aucun', () => {
  const elder = app({ birthDate: '1948-01-01' });
  const p = policy(elder);
  assert.strictEqual(p.ageGroup, 'elder');
  assert.strictEqual(p.maxIntensity, 'low');
  assert.strictEqual(p.balanceExercises, 3);
  assert.ok(p.messages.some((m) => m.id === 'elder-low-cap'));
  assert.deepStrictEqual(idsOf(elder).filter((id) => BALANCE.includes(id)), BALANCE.slice(0, 3));
  const w = elder.run('getTodayWorkout(getProfile())');
  assert.ok(/3 exercices d'équilibre/.test(w.safetyNote) && /appui/.test(w.safetyNote));
  w.exercises.forEach((e) => assert.ok(['low'].includes(elder.run(`getExerciseIntensity(${J(e.id)}).intensity`)), e.id));
  const senior = app({ birthDate: '1956-01-01' });
  assert.deepStrictEqual(idsOf(senior).filter((id) => BALANCE.includes(id)), BALANCE.slice(0, 2));
  assert.deepStrictEqual(idsOf(app({ birthDate: '1990-01-01' })).filter((id) => BALANCE.includes(id)), []);
  assert.deepStrictEqual(idsOf(app({})).filter((id) => BALANCE.includes(id)), []);
});

test('équilibre : précaution « équilibre » ou « genoux » filtre ; avis professionnel et jeûne : seulement le « faible » ; jamais dans la récupération', () => {
  const noBalance = app({ birthDate: '1956-01-01', safety: declared(['balance']) });
  assert.deepStrictEqual(idsOf(noBalance).filter((id) => BALANCE.includes(id)), []);
  const knees = idsOf(app({ birthDate: '1956-01-01', safety: declared(['knees']) }));
  ['assis-debout-lent', 'leve-genou-appui'].forEach((id) => assert.ok(!knees.includes(id), id));
  assert.ok(knees.includes('transfert-poids'));
  const rec = app({ birthDate: '1948-01-01' }).run('getRecoveryWorkout(getProfile()).exercises.map((e) => e.id)');
  assert.deepStrictEqual(rec.filter((id) => BALANCE.includes(id)), []);
  // une séance de mineur ou en blocage ne reçoit jamais d'équilibre
  assert.deepStrictEqual(idsOf(app({ birthDate: '2010-05-05' })).filter((id) => BALANCE.includes(id)), []);
  assert.strictEqual(app({ birthDate: '1948-01-01', safety: declared(['chest_symptoms']) }).run('getTodayWorkout(getProfile()).exercises.length'), 0);
});

test('équilibre : chaque exercice est au catalogue, classé « faible », dessiné, et rappelle l\'appui', () => {
  const a = app({});
  BALANCE.forEach((id) => {
    const ex = a.run(`EXERCISES[${J(id)}]`);
    assert.strictEqual(ex.category, 'Équilibre', id);
    assert.strictEqual(a.run(`getExerciseIntensity(${J(id)}).intensity`), 'low', id);
    assert.ok(a.run(`Object.prototype.hasOwnProperty.call(DRAWN_EXERCISES, ${J(id)})`), `${id} dessiné`);
    assert.ok(/chaise|mur/.test(ex.steps.join(' ') + ex.description), `${id} : appui rappelé`);
  });
});
