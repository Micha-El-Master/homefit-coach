// Règles modifiées par le dossier de validation du 2026-12-01 : A1 (plafond « modérée » en prudence), A2 (confirmation périmée), A5 (avis professionnel :
// intensité faible), A10 (signaux urgents), A11 (ordre d'arrêt), C2 (Kegel faible), échauffement et étirements soumis au plafond.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createApp, ROOT } = require('./helpers');

const J = JSON.stringify;
const TODAY = '2026-10-15';
const NOW = new Date(2026, 9, 15, 12, 0, 0);
const DAY = (n) => { const d = new Date(2026, 9, 15 + n, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function app({ safety, ack = null, sessions = [], kegel = [], recovery = [] } = {}) {
  const a = createApp({ now: NOW });
  a.profile({ startDate: '2026-08-17', safety });
  if (safety && safety.status === 'unanswered') a.run(`(function () { const p = getProfile(); p.safety = null; saveProfile(p); })()`);
  if (ack) a.run(`acknowledgeSafetyNotice(${J(ack)})`);
  if (sessions.length) a.sessions(sessions);
  if (kegel.length) a.set('hfc_kegel_sessions', kegel.map((date) => ({ date, duration: 140 })));
  if (recovery.length) a.set('hfc_recovery', recovery.map((date) => ({ date, duration: 10 })));
  return a;
}
const UNANSWERED = undefined;
const NONE = { status: 'none', responded: true, preferNot: false, limitations: [], declined: false, answeredAt: '2026-10-01' };
const decl = (limitations, extra = {}) => ({ status: 'declared', responded: true, preferNot: false, limitations, declined: false, answeredAt: '2026-10-01', ...extra });
const needsAck = (a) => a.run('needsSafetyAcknowledgement()');
const expire = (a) => a.run(`expireStaleSafetyAcknowledgement(${J(TODAY)})`);

// ───────────── A2 : confirmation périmée ─────────────

test('A2 : la confirmation reste valable jusqu\'à 30 jours sans activité, puis est redemandée (31e jour)', () => {
  const at = (daysAgo) => { const a = app({ safety: UNANSWERED, ack: DAY(-daysAgo) }); assert.strictEqual(needsAck(a), false, `${daysAgo} j : confirmée`); return a; };
  [0, 1, 14, 29, 30].forEach((n) => { const a = at(n); assert.strictEqual(expire(a), false, `${n} j`); assert.strictEqual(needsAck(a), false, `${n} j`); });
  [31, 45, 400].forEach((n) => {
    const a = at(n);
    assert.strictEqual(expire(a), true, `${n} j : périmée`);
    assert.strictEqual(needsAck(a), true, `${n} j : redemandée`);
  });
});

test('A2 : l\'activité récente (séance, Kegel, récupération) prolonge la confirmation', () => {
  const old = DAY(-60);
  assert.strictEqual(expire(app({ safety: UNANSWERED, ack: old })), true, 'sans activité');
  [['séance', { sessions: [{ date: DAY(-3), title: 'Haut du corps', exercises: [] }] }], ['Kegel', { kegel: [DAY(-10)] }], ['récupération', { recovery: [DAY(-29)] }]].forEach(([label, extra]) => {
    const a = app({ safety: UNANSWERED, ack: old, ...extra });
    assert.strictEqual(expire(a), false, label);
    assert.strictEqual(needsAck(a), false, label);
  });
  // une activité ancienne (> 30 jours) ne prolonge rien
  assert.strictEqual(expire(app({ safety: UNANSWERED, ack: old, sessions: [{ date: DAY(-40), title: 'x', exercises: [] }] })), true);
});

test('A2 : s\'applique au refus de répondre ; ne touche ni « aucune situation » ni les situations déclarées ; idempotent', () => {
  const declined = app({ safety: { status: 'declined', responded: true, preferNot: true, limitations: [] }, ack: DAY(-50) });
  assert.strictEqual(needsAck(declined), false);
  assert.strictEqual(expire(declined), true);
  assert.strictEqual(needsAck(declined), true);
  assert.strictEqual(expire(declined), false, 'idempotent');
  assert.strictEqual(declined.run('deriveSafetyState(getProfile()).declined'), true, 'le refus reste identifiable');
  // questionnaire rempli : aucune confirmation à périmer
  const none = app({ safety: { status: 'none', responded: true, limitations: [], answeredAt: '2026-01-01' } });
  const before = none.store.hfc_profile;
  assert.strictEqual(expire(none), false);
  assert.strictEqual(none.store.hfc_profile, before);
  const declared = app({ safety: { status: 'declared', responded: true, limitations: ['knees'], answeredAt: '2026-01-01' } });
  assert.strictEqual(expire(declared), false);
  // aucun profil : sans effet, sans erreur
  assert.strictEqual(createApp({ now: NOW }).run(`expireStaleSafetyAcknowledgement(${J(TODAY)})`), false);
});

test('A2 : après expiration, la personne peut confirmer de nouveau (nouvelle date) ; une date invalide n\'ouvre rien', () => {
  const a = app({ safety: UNANSWERED, ack: DAY(-90) });
  expire(a);
  assert.strictEqual(needsAck(a), true);
  a.run(`acknowledgeSafetyNotice(${J(TODAY)})`);
  assert.strictEqual(needsAck(a), false);
  assert.strictEqual(expire(a), false);
  assert.strictEqual(a.run('deriveSafetyState(getProfile()).acknowledgedAt'), TODAY);
});

test('A2 : la réinitialisation de la progression redemande la confirmation (prudence) mais pas pour un questionnaire rempli', () => {
  const caution = app({ safety: UNANSWERED, ack: DAY(-1), sessions: [{ date: DAY(-1), title: 'x', exercises: [] }] });
  assert.strictEqual(needsAck(caution), false);
  caution.run('resetProgression()');
  assert.strictEqual(needsAck(caution), true, 'confirmation redemandée après réinitialisation');
  const answered = app({ safety: { status: 'none', responded: true, limitations: [], answeredAt: '2026-10-01' } });
  answered.run('resetProgression()');
  assert.strictEqual(needsAck(answered), false);
  assert.strictEqual(answered.run('deriveSafetyState(getProfile()).status'), 'none', 'les réponses du questionnaire ne sont jamais effacées');
});

test('A2 : le chargement de chaque page vérifie la confirmation (js/app.js) et le texte de la confirmation est inchangé', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.match(src, /expireStaleSafetyAcknowledgement\(\)/);
  const a = createApp({ now: NOW });
  assert.strictEqual(a.run('SAFETY_ACK_BUTTON_LABEL'), 'J’ai compris, continuer');
  assert.match(a.run('SAFETY_ACK_TEXT'), /^HomeFit adapte ses séances à partir des informations que tu choisis de communiquer\./);
});

// ───────────── A10 : signaux urgents ─────────────

test('A10 : vertige et essoufflement important sont des signaux urgents (arrêt immédiat) au même titre que la douleur thoracique', () => {
  const a = createApp({ now: NOW });
  const signals = a.run('SAFETY_SIGNALS');
  const urgentIds = signals.filter((s) => s.urgent).map((s) => s.id).sort();
  assert.deepStrictEqual(urgentIds, ['difficulte-respiratoire-severe', 'douleur-thoracique', 'essoufflement', 'malaise-severe', 'vertige']);
  assert.deepStrictEqual(signals.filter((s) => !s.urgent).map((s) => s.id).sort(), ['douleur', 'malaise']);
  ['douleur-thoracique', 'difficulte-respiratoire-severe', 'malaise-severe', 'vertige', 'essoufflement'].forEach((id) => {
    const stop = a.run(`computeSafetyStop(${J(id)})`);
    assert.strictEqual(stop.stop, true, id);
    assert.strictEqual(stop.urgent, true, `${id} : urgent`);
  });
  ['douleur', 'malaise'].forEach((id) => {
    const stop = a.run(`computeSafetyStop(${J(id)})`);
    assert.strictEqual(stop.stop, true, id);
    assert.strictEqual(stop.urgent, false, id);
  });
  assert.strictEqual(a.run(`computeSafetyStop('autre').stop`), false);
  // libellés inchangés
  assert.strictEqual(signals.find((s) => s.id === 'vertige').label, 'Vertige ou étourdissement');
  assert.strictEqual(signals.find((s) => s.id === 'essoufflement').label, 'Essoufflement important');
});

// ───────────── A1 / A5 : plafonds d'intensité ─────────────

test('A1 : questionnaire non renseigné, refusé ou illisible : plafond « modérée » (sans augmentation) ; questionnaire rempli sans situation : aucun plafond', () => {
  const ceiling = (safety) => createApp({ now: NOW }).run(`evaluateSafetyPolicy({ safety: ${J(safety)} }, { action: 'view' }).maxIntensity`);
  assert.strictEqual(ceiling(undefined), 'moderate');
  assert.strictEqual(ceiling({ status: 'declined', responded: true, preferNot: true, limitations: [] }), 'moderate');
  assert.strictEqual(ceiling({ status: 'inconnu' }), 'moderate', 'donnée illisible');
  assert.strictEqual(ceiling(NONE), 'high');
  assert.strictEqual(ceiling(decl(['knees'])), 'high', 'situation physique : filtre d\'exercices, pas de plafond d\'intensité');
  // le plafond n'est jamais relâché par une autre situation : avis professionnel + refus = « faible » ; thoracique = rien
  assert.strictEqual(ceiling(decl(['professional_advice'], { declined: true })), 'low');
  assert.strictEqual(ceiling(decl(['chest_symptoms'], { declined: true })), null);
});

test('A1 : sous « prudence », aucun exercice pliométrique ou à fort impact n\'est proposé (7 exercices « élevée » écartés)', () => {
  const a = createApp({ now: NOW });
  const policy = J(a.run(`evaluateSafetyPolicy(undefined, { action: 'view' })`));
  ['burpees', 'mountain-climbers', 'star-jump', 'squat-jump', 'jumping-jacks', 'genoux-hauts', 'pike-pushup'].forEach((id) => assert.strictEqual(a.run(`isExerciseIntensityAllowed(${J(id)}, ${J(JSON.parse(policy).maxIntensity)})`), false, id));
  ['squat', 'pompes', 'planche', 'respiration-profonde', 'pont-fessier'].forEach((id) => assert.strictEqual(a.run(`isExerciseIntensityAllowed(${J(id)}, ${J(JSON.parse(policy).maxIntensity)})`), true, id));
});

// ───────────── C2 : Kegel faible ─────────────

test('C2 : le Kegel est de faible intensité (accessible avec un avis professionnel), fermé si l\'entraînement est bloqué ; la consigne de respiration est affichée', () => {
  const kegel = (safety) => createApp({ now: NOW }).run(`evaluateSafetyPolicy({ safety: ${J(safety)} }, { action: 'start-activity', activity: 'kegel' }).allowed`);
  assert.strictEqual(kegel(decl(['professional_advice'])), true);
  assert.strictEqual(kegel(NONE), true);
  assert.strictEqual(kegel(decl(['chest_symptoms'])), false);
  const html = fs.readFileSync(path.join(ROOT, 'kegel.html'), 'utf8');
  assert.match(html, /Ne bloque jamais ta respiration et relâche complètement entre chaque contraction/);
});
