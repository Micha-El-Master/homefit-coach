// Version de politique et cohérence des composants de sécurité (sous-lot 0b-5) : si les composants ne forment pas un ensemble cohérent,
// aucune activité physique n'est autorisée (fail-closed). Aucune règle médicale : vérification d'intégrité technique.
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('./helpers');

const NOW = new Date(2026, 9, 15, 12, 0, 0);
const NONE = { status: 'none', responded: true, limitations: [] };
const ACTIONS = ['start-training', 'start-recovery', 'resume', 'adjust-up', 'start-challenge', 'start-cycle', 'coach-adapt', 'swap', 'start-activity'];
const CONTEXT = {
  'start-training': {}, 'start-recovery': {}, resume: { exercises: [{ id: 'squat' }] }, 'adjust-up': {},
  'start-challenge': { challenge: { exerciseIds: ['pompes'], progressive: true } }, 'start-cycle': { mode: 'standard' },
  'coach-adapt': { adaptation: { type: 'light' } }, swap: { exerciseId: 'squat' }, 'start-activity': { activity: 'hydration' },
};

function app(mutate = '') {
  const a = createApp({ now: NOW });
  a.profile({ startDate: '2026-08-17', safety: NONE });
  a.settings({ trainingDays: [1, 2, 4, 5], equipment: ['chaise', 'charges', 'elastique'] });
  if (mutate) a.run(mutate);
  return a;
}
const decide = (a, action) => a.run(`evaluateSafetyPolicy(getProfile(), ${JSON.stringify({ action, ...CONTEXT[action] })})`);

test('cohérence : composants d\'une même version = comportement normal inchangé', () => {
  const a = app();
  assert.strictEqual(a.run('safetyComponentsCoherent()'), true);
  assert.deepStrictEqual(a.run('globalThis.__hfSafetyComponents'), { safety: 1, intensity: 1 });
  assert.strictEqual(decide(a, 'start-training').allowed, true);
  assert.ok(a.run('getTodayWorkout(getProfile()).exercises.length') > 0);
  assert.ok(!decide(a, 'start-training').reasons.includes('components-inconsistent'));
});

const BREAKS = {
  'composant « safety » d\'une autre version': "globalThis.__hfSafetyComponents.safety = 2;",
  'composant « intensity » d\'une autre version': "globalThis.__hfSafetyComponents.intensity = 0;",
  'composant « safety » absent': "delete globalThis.__hfSafetyComponents.safety;",
  'composant « intensity » absent': "delete globalThis.__hfSafetyComponents.intensity;",
  'registre absent': "delete globalThis.__hfSafetyComponents;",
  'registre invalide': "globalThis.__hfSafetyComponents = 'x';",
  'version en chaîne': "globalThis.__hfSafetyComponents.safety = '1';",
};

for (const [label, mutation] of Object.entries(BREAKS)) {
  test(`cohérence : ${label} — aucune action n'est autorisée, y compris l'hydratation ; l'affichage reste possible`, () => {
    const a = app(mutation);
    assert.strictEqual(a.run('safetyComponentsCoherent()'), false);
    ACTIONS.forEach((action) => {
      const decision = decide(a, action);
      assert.strictEqual(decision.allowed, false, action);
      assert.ok(decision.reasons.includes('denied:components-inconsistent'), action);
      assert.strictEqual(decision.canStartTraining, false);
      assert.strictEqual(decision.canOfferRecovery, false);
      assert.strictEqual(decision.maxIntensity, null);
      assert.strictEqual(decision.allowIncrease, false);
    });
    const view = a.run("evaluateSafetyPolicy(getProfile(), { action: 'view' })");
    assert.strictEqual(view.allowed, true, 'affichage possible : le message explicatif peut être montré');
    assert.strictEqual(view.canStartTraining, false);
    assert.ok(view.messages.some((m) => m.id === 'components-inconsistent'));
  });
}

test('cohérence : séances, récupération, défis, hausses de charge et agenda sont fermés quand les composants sont incohérents', () => {
  const a = app(BREAKS['composant « safety » d\'une autre version']);
  assert.strictEqual(a.run('getTodayWorkout(getProfile()).exercises.length'), 0);
  assert.strictEqual(a.run('getRecoveryWorkout(getProfile()).exercises.length'), 0);
  assert.strictEqual(a.run("startChallenge('eau14')"), false);
  assert.throws(() => a.run("startNextCycle('standard')"));
  assert.strictEqual(a.run("changeAdjustment('pompes', 1)"), 0);
  assert.strictEqual(a.run('isTrainingAuthorizedNow()'), false);
  a.run('globalThis.__dl = []; globalThis.downloadBlob = (b, n) => __dl.push(n);');
  assert.strictEqual(a.run('downloadICS()'), false);
  assert.deepStrictEqual(a.run('__dl'), []);
  a.set('hfc_challenges', { active: { gainage30: { startDate: '2026-10-14', log: {} } }, history: [] });
  assert.strictEqual(a.run("logChallenge('gainage30', 20)"), false);
});

test('cohérence : le message explique la situation sans diagnostic ni numéro d\'urgence', () => {
  const a = app(BREAKS['registre absent']);
  const text = a.run("evaluateSafetyPolicy(getProfile(), { action: 'view' }).messages.find((m) => m.id === 'components-inconsistent').text");
  assert.match(text, /recharge l’application/);
  assert.doesNotMatch(text, /\b(15|17|18|112|911)\b|diagnostic|maladie/i);
});

test('version : SAFETY_POLICY_VERSION est exposée par chaque résultat de décision et unique dans le code', () => {
  const a = app();
  assert.strictEqual(a.run('SAFETY_POLICY_VERSION'), 1);
  assert.strictEqual(decide(a, 'start-training').version, 1);
});

test('cohérence : la décision en profil bloqué (symptômes thoraciques) n\'est pas modifiée par un ensemble cohérent', () => {
  const a = app();
  a.run(`saveSafetyProfile(getProfile(), ${JSON.stringify({ status: 'declared', responded: true, limitations: ['chest_symptoms'] })})`);
  const d = decide(a, 'start-training');
  assert.strictEqual(d.canStartTraining, false);
  assert.ok(!d.reasons.includes('components-inconsistent'));
  assert.strictEqual(d.tier, 'blocked');
});
