// HomeFit Readiness : score de préparation quotidienne (HRS) et adaptation de la séance du jour.
//
// MOTEUR PUR pour le calcul (aucun DOM, aucun stockage, aucune horloge, aucune IA, aucun réseau) : même entrée, même sortie.
// Le stockage du check-in vit dans storage.js (clé hfc_readiness, une seule journée) ; l'interface dans checkin.html et dashboard.html.
//
// HEURISTIQUES PROVISOIRES DE PRODUIT : les pondérations et les seuils ci-dessous ne sont NI des seuils médicaux, NI validés par un
// professionnel de santé ou du sport. HomeFit ne diagnostique rien, ne demande aucune donnée médicale, et le score ne dit rien de la santé.
//
// PRIORITÉ ABSOLUE À LA SÉCURITÉ : ce module ne contient AUCUNE règle de sécurité et n'en contourne aucune. L'ordre est :
//   1. sécurité (evaluateSafetyPolicy) ; 2. exercices disponibles et compatibles ; 3. Readiness ; 4. progression et préférences.
// L'adaptation passe par les mécanismes existants (applyCoachAdaptation, séance de récupération) qui interrogent la politique : un score
// élevé n'autorise jamais ce que la politique interdit, et une politique illisible ou bloquante ne laisse aucune adaptation, aucune invitation.

const READINESS_VERSION = 1;
const READINESS_INDICATORS = ['sleep', 'energy', 'soreness', 'stress'];
// Poids (en points sur 100). Somme = 100.
const READINESS_WEIGHTS = { sleep: 30, energy: 30, soreness: 20, stress: 20 };
// « positive » : une réponse plus élevée augmente le score ; « negative » : une réponse plus élevée le diminue.
const READINESS_DIRECTION = { sleep: 'positive', energy: 'positive', soreness: 'negative', stress: 'negative' };
const READINESS_SCALE_MIN = 1;
const READINESS_SCALE_MAX = 5;

// Niveaux, du plus haut au plus bas. `adaptation` : mécanisme EXISTANT utilisé pour adapter la séance
//   null (séance habituelle) | 'reduce-sets' (volume réduit) | 'light' (séance légère) | 'recovery' (séance de récupération existante).
const READINESS_LEVELS = [
  { id: 'good', min: 80, label: 'Bonne préparation', orientation: 'Séance habituelle', adaptation: null,
    meaning: 'Tu sembles en forme aujourd’hui : la séance prévue convient.' },
  { id: 'moderate', min: 60, label: 'Préparation modérée', orientation: 'Séance modérée', adaptation: 'reduce-sets',
    meaning: 'Ta condition du jour est correcte sans être au top : on allège un peu le volume.' },
  { id: 'low', min: 40, label: 'Préparation basse', orientation: 'Séance légère', adaptation: 'light',
    meaning: 'Ta condition du jour est basse : une séance légère, avec des repos plus courts, est plus adaptée.' },
  { id: 'recovery', min: 0, label: 'Récupération prioritaire', orientation: 'Récupération ou repos', adaptation: 'recovery',
    meaning: 'Ton corps semble avoir besoin de souffler : une récupération douce ou un jour de repos est le plus adapté aujourd’hui.' },
];

// Libellés de l'interface (une échelle de 1 à 5 par indicateur).
const READINESS_QUESTIONS = {
  sleep: {
    title: 'Sommeil', icon: '😴', question: 'Comment as-tu dormi cette nuit ?',
    options: ['Très mal', 'Mal', 'Moyen', 'Bien', 'Très bien'],
    factor: { help: 'ton sommeil de la nuit', weigh: 'ton sommeil de la nuit' },
  },
  energy: {
    title: 'Énergie', icon: '⚡', question: 'Quel est ton niveau d’énergie ce matin ?',
    options: ['Épuisé', 'Fatigué', 'Correct', 'En forme', 'Plein d’énergie'],
    factor: { help: 'ton énergie du moment', weigh: 'ton énergie du moment' },
  },
  soreness: {
    title: 'Courbatures', icon: '💪', question: 'Tes muscles sont-ils courbaturés ou fatigués ?',
    options: ['Aucune', 'Légères', 'Moyennes', 'Marquées', 'Très fortes'],
    factor: { help: 'des muscles peu fatigués', weigh: 'des courbatures ou une fatigue musculaire' },
  },
  stress: {
    title: 'Stress', icon: '🧠', question: 'Quel est ton niveau de stress aujourd’hui ?',
    options: ['Très détendu', 'Détendu', 'Moyen', 'Tendu', 'Très stressé'],
    factor: { help: 'un stress faible', weigh: 'un stress élevé' },
  },
};

// Réponses valides : entiers de 1 à 5 uniquement. Tout le reste est ignoré (jamais une réponse inventée ou devinée).
function sanitizeReadinessAnswers(raw) {
  const answers = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return answers;
  READINESS_INDICATORS.forEach((id) => {
    const v = Object.prototype.hasOwnProperty.call(raw, id) ? raw[id] : undefined;
    if (Number.isInteger(v) && v >= READINESS_SCALE_MIN && v <= READINESS_SCALE_MAX) answers[id] = v;
  });
  return answers;
}

// Normalisation 0..1 : 1 = favorable. Sommeil et énergie : plus c'est haut, mieux c'est ; courbatures et stress : l'inverse.
function normalizeReadinessAnswer(id, value) {
  if (!READINESS_INDICATORS.includes(id) || !Number.isInteger(value) || value < READINESS_SCALE_MIN || value > READINESS_SCALE_MAX) return null;
  const span = READINESS_SCALE_MAX - READINESS_SCALE_MIN;
  return READINESS_DIRECTION[id] === 'positive' ? (value - READINESS_SCALE_MIN) / span : (READINESS_SCALE_MAX - value) / span;
}

function readinessLevelForScore(score) {
  if (!Number.isFinite(score)) return null;
  return READINESS_LEVELS.find((level) => score >= level.min) || READINESS_LEVELS[READINESS_LEVELS.length - 1];
}

// Calcul du score. Un check-in incomplet ne produit JAMAIS de score (aucune réponse manquante n'est complétée).
//   status : 'empty' (aucune réponse) | 'incomplete' (certaines réponses) | 'complete' (les quatre)
function computeReadiness(rawAnswers) {
  const answers = sanitizeReadinessAnswers(rawAnswers);
  const answered = READINESS_INDICATORS.filter((id) => answers[id] !== undefined);
  const missing = READINESS_INDICATORS.filter((id) => answers[id] === undefined);
  const status = answered.length === 0 ? 'empty' : missing.length ? 'incomplete' : 'complete';
  const result = { version: READINESS_VERSION, status, answers, answered: answered.length, missing, score: null, level: null, contributions: [] };
  if (status !== 'complete') return result;
  result.contributions = READINESS_INDICATORS.map((id) => {
    const normalized = normalizeReadinessAnswer(id, answers[id]);
    const weight = READINESS_WEIGHTS[id];
    return { id, value: answers[id], weight, normalized, points: weight * normalized, maxPoints: weight, loss: weight * (1 - normalized) };
  });
  result.score = Math.round(result.contributions.reduce((sum, c) => sum + c.points, 0));
  result.level = readinessLevelForScore(result.score).id;
  return result;
}

// Explication compréhensible : facteurs qui pèsent, facteurs qui aident, phrase de synthèse. Déterministe, sans IA.
function explainReadiness(result) {
  if (!result || result.status !== 'complete') return null;
  const level = READINESS_LEVELS.find((l) => l.id === result.level);
  const factors = result.contributions.map((c) => {
    const impact = c.normalized >= 0.75 ? 'help' : c.normalized <= 0.25 ? 'weigh' : 'neutral';
    const q = READINESS_QUESTIONS[c.id];
    return {
      id: c.id, title: q.title, icon: q.icon, value: c.value, answer: q.options[c.value - 1], impact,
      points: Math.round(c.points), maxPoints: c.maxPoints, loss: c.loss,
      text: `${q.title} : ${q.options[c.value - 1].toLowerCase()} (${c.value}/5) → ${Math.round(c.points)} points sur ${c.maxPoints}`,
    };
  });
  const weighing = factors.filter((f) => f.impact === 'weigh').sort((a, b) => b.loss - a.loss);
  const helping = factors.filter((f) => f.impact === 'help').sort((a, b) => a.loss - b.loss);
  const names = (list, kind) => list.map((f) => READINESS_QUESTIONS[f.id].factor[kind]).join(' et ');
  const parts = [];
  if (weighing.length) parts.push(`Ce qui pèse le plus : ${names(weighing, 'weigh')}.`);
  if (helping.length) parts.push(`Ce qui t’aide : ${names(helping, 'help')}.`);
  if (!parts.length) parts.push('Tes quatre indicateurs sont dans la moyenne : aucun ne ressort particulièrement.');
  return { score: result.score, level: level.id, label: level.label, orientation: level.orientation, meaning: level.meaning, factors, weighing, helping, summary: parts.join(' ') };
}

// Libellé affiché pour l'adaptation d'un niveau (sert aussi de trace dans l'objet d'adaptation du coach).
function readinessAdaptationFor(levelId, score) {
  const level = READINESS_LEVELS.find((l) => l.id === levelId);
  if (!level || !level.adaptation) return null;
  const tag = `Préparation du jour : ${score}/100`;
  if (level.adaptation === 'reduce-sets') return { type: 'reduce-sets', source: 'readiness', label: `${tag} — séance modérée (une série en moins par exercice)` };
  if (level.adaptation === 'light') return { type: 'light', source: 'readiness', label: `${tag} — séance légère (une série en moins, repos plus courts)` };
  return { type: 'recovery', source: 'readiness', label: `${tag} — récupération prioritaire` };
}

// Plan du jour à partir du check-in enregistré (storage.js). `available` : la politique de sécurité autorise-t-elle l'entraînement ?
// Politique bloquante OU illisible : aucune adaptation, aucune recommandation de séance (le score peut exister, il n'ouvre RIEN).
function getReadinessPlan(entry = typeof getReadinessToday === 'function' ? getReadinessToday() : null) {
  const result = computeReadiness(entry ? entry.answers : {});
  const available = typeof isTrainingAuthorizedNow === 'function' && isTrainingAuthorizedNow();
  const skipped = !!(entry && entry.skipped) && result.status !== 'complete';
  const explanation = explainReadiness(result);
  const adaptation = available && result.status === 'complete' ? readinessAdaptationFor(result.level, result.score) : null;
  return {
    status: result.status, skipped, result, explanation, available,
    blockedBySafety: !available,
    adaptation: adaptation && adaptation.type !== 'recovery' ? adaptation : null, // volume réduit / séance légère
    recovery: !!(adaptation && adaptation.type === 'recovery'), // séance de récupération existante proposée par défaut
    trace: adaptation, // pourquoi la séance est adaptée (null si aucune adaptation)
  };
}

// Séance proposée par défaut : la récupération (mécanisme existant) quand le score l'indique, sauf choix explicite ou jour de jeûne.
// Retourne le titre à passer à getTodayWorkout, ou `fallbackTitle` (comportement normal du moteur existant).
function chooseReadinessTitle(plan, { chosenTitle = null, fastTitle = null, overridden = false } = {}) {
  if (chosenTitle) return chosenTitle;
  if (fastTitle) return fastTitle;
  if (plan && plan.recovery && !overridden) return RECOVERY_TITLE;
  return null;
}

// Adaptation du volume : réutilise applyCoachAdaptation (qui interroge la politique et repasse le garde-fou d'exercices).
// Rien n'est appliqué sans check-in complet, pour une récupération, ou si la personne a choisi la séance habituelle.
function applyReadinessAdaptation(exercises, plan, profile, restSeconds, { overridden = false, isRecovery = false } = {}) {
  const none = { exercises, restSeconds, applied: false, adaptation: null, guard: null };
  if (!plan || !plan.adaptation || overridden || isRecovery) return none;
  const adapted = applyCoachAdaptation(exercises, plan.adaptation, profile, restSeconds);
  if (adapted.denied) return { ...none, exercises: adapted.exercises, guard: adapted.guard, denied: true };
  return { exercises: adapted.exercises, restSeconds: adapted.restSeconds, applied: true, adaptation: plan.adaptation, guard: adapted.guard };
}

// ───────────── Historique : synthèse pure (aucun stockage, aucune horloge) ─────────────
// Repères de PRODUIT, pas des constats médicaux. Pas de diagnostic, pas de conclusion causale : le lien avec les séances est seulement descriptif.
const READINESS_TREND_THRESHOLD = 5; // écart de moyenne (en points) entre les 7 derniers check-ins et les 7 précédents
const READINESS_TREND_MIN_ENTRIES = 3; // minimum de check-ins dans CHAQUE groupe pour parler de tendance
const READINESS_SESSION_LINK_MIN_DAYS = 3; // minimum de jours avec ET sans séance pour comparer

function readinessAverage(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

// history : [{ date, answers }] (check-ins complets) ; sessionDates : dates ISO où une séance a été faite.
function summarizeReadinessHistory(history, sessionDates = []) {
  const entries = (Array.isArray(history) ? history : [])
    .filter((e) => e !== null && typeof e === 'object' && !Array.isArray(e) && typeof e.date === 'string')
    .map((e) => ({ date: e.date, ...computeReadiness(e.answers) }))
    .filter((e) => e.status === 'complete')
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((e) => ({ date: e.date, score: e.score, level: e.level, answers: e.answers }));
  const sessions = new Set(Array.isArray(sessionDates) ? sessionDates : []);
  const scores = entries.map((e) => e.score);
  const summary = { count: entries.length, entries, average: null, best: null, worst: null, trend: { status: 'insufficient', delta: null, recentAverage: null, previousAverage: null }, indicators: null, sessionLink: null };
  if (!entries.length) return summary;
  summary.average = Math.round(readinessAverage(scores));
  summary.best = Math.max(...scores);
  summary.worst = Math.min(...scores);

  const last = entries.slice(-7);
  const previous = entries.slice(-14, -7);
  if (last.length >= READINESS_TREND_MIN_ENTRIES && previous.length >= READINESS_TREND_MIN_ENTRIES) {
    const recentAverage = readinessAverage(last.map((e) => e.score));
    const previousAverage = readinessAverage(previous.map((e) => e.score));
    const delta = Math.round(recentAverage - previousAverage);
    summary.trend = { status: delta >= READINESS_TREND_THRESHOLD ? 'up' : delta <= -READINESS_TREND_THRESHOLD ? 'down' : 'stable', delta, recentAverage: Math.round(recentAverage), previousAverage: Math.round(previousAverage) };
  }

  // Moyennes par indicateur sur les 14 derniers check-ins (réponses 1 à 5, une décimale) et indicateur le moins favorable.
  const recentEntries = entries.slice(-14);
  const indicators = {};
  READINESS_INDICATORS.forEach((id) => {
    const average = readinessAverage(recentEntries.map((e) => e.answers[id]));
    indicators[id] = { average: Math.round(average * 10) / 10, favorable: readinessAverage(recentEntries.map((e) => normalizeReadinessAnswer(id, e.answers[id]))) };
  });
  const weakest = READINESS_INDICATORS.slice().sort((a, b) => indicators[a].favorable - indicators[b].favorable)[0];
  summary.indicators = { ...indicators, weakest: indicators[weakest].favorable < 0.5 ? weakest : null, windowSize: recentEntries.length };

  // Lien descriptif avec les séances : moyenne des scores les jours AVEC et SANS séance (seulement si assez de jours dans chaque groupe).
  const withSession = entries.filter((e) => sessions.has(e.date));
  const withoutSession = entries.filter((e) => !sessions.has(e.date));
  if (withSession.length >= READINESS_SESSION_LINK_MIN_DAYS && withoutSession.length >= READINESS_SESSION_LINK_MIN_DAYS) {
    summary.sessionLink = {
      withSession: { days: withSession.length, average: Math.round(readinessAverage(withSession.map((e) => e.score))) },
      withoutSession: { days: withoutSession.length, average: Math.round(readinessAverage(withoutSession.map((e) => e.score))) },
    };
  }
  return summary;
}
