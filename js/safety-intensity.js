// Registre central de l'intensité des exercices (sous-lot 0b-2, validé par le propriétaire le 2026-12-01).
//
// DONNÉES SEULES, conçues pour être relues et supervisées séparément par un professionnel du sport et par un professionnel de santé.
// Chaque classification porte :
//   - sa VALIDATION DU PROPRIÉTAIRE (status, validatedBy, validatedOn, validatorRole « owner », validationBasis) : décision de produit
//     interne appuyée sur les référentiels internationaux ; ce n'est PAS l'avis d'un professionnel ;
//   - sa base (basis) : équivalent métabolique (MET) du Compendium of Physical Activities 2024 d'après le dossier de validation ;
//   - sa SUPERVISION PROFESSIONNELLE (professionalReview : santé et sport), « pending » tant qu'aucun professionnel ne l'a signée.
// Seuils (ACSM, Compendium) : faible < 3,0 METs ; modérée 3,0 à 5,9 METs ; élevée ≥ 6,0 METs.
//   low : faible ; moderate : modérée ; high : élevée ; unknown : non classé (traité comme « high » dès qu'une restriction s'applique,
//   voir isExerciseIntensityAllowed). Tout exercice ajouté au catalogue doit recevoir une classification ici avant d'être proposé.
// Décision : « confirmed » = classification d'origine confirmée ; « classified » = nouvelle classification issue du dossier de validation.

const SAFETY_INTENSITY_LEVELS = ['low', 'moderate', 'high', 'unknown'];

const SAFETY_INTENSITY_BASIS_NONE = 'Aucune donnée : non classé, traité comme haute intensité.';

const SAFETY_INTENSITY_REGISTRY = {
  'respiration-profonde': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~1,3–1,5 METs (codes 07011 / 02101) : repos actif ventilatoire.', professionalReview: SAFETY_REVIEW_BOTH },
  'chat-vache': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,0–2,3 METs (code 02101) : mobilisation rachidienne douce sans charge.', professionalReview: SAFETY_REVIEW_BOTH },
  'rotations-hanches': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,3 METs (code 02101) : mobilité articulaire lente à faible coût énergétique.', professionalReview: SAFETY_REVIEW_BOTH },
  'rotations-bras': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,0–2,3 METs (code 02101) : échauffement scapulaire léger.', professionalReview: SAFETY_REVIEW_BOTH },
  'etirement-quadriceps': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,3 METs (code 02101) : étirement statique doux.', professionalReview: SAFETY_REVIEW_BOTH },
  'etirement-ischios': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,3 METs (code 02101) : étirement statique doux sans contrainte cardio-respiratoire.', professionalReview: SAFETY_REVIEW_BOTH },
  'etirement-pectoraux': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,0–2,3 METs (code 02101) : ouverture thoracique douce.', professionalReview: SAFETY_REVIEW_BOTH },
  'etirement-epaules': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,0–2,3 METs (code 02101) : étirement statique léger.', professionalReview: SAFETY_REVIEW_BOTH },
  'posture-enfant': { intensity: 'low', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '~2,0 METs (code 02101) : posture de récupération passive.', professionalReview: SAFETY_REVIEW_BOTH },
  burpees: { intensity: 'high', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '8,0–11,0 METs (codes 02020 / 02214) : pliométrie globale très intense.', professionalReview: SAFETY_REVIEW_BOTH },
  'mountain-climbers': { intensity: 'high', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '8,0–11,0 METs (code 02214) : cardio-gainage dynamique vigoureux.', professionalReview: SAFETY_REVIEW_BOTH },
  'star-jump': { intensity: 'high', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '8,0–10,0 METs (code 02020) : sauts explosifs à fort impact.', professionalReview: SAFETY_REVIEW_BOTH },
  'squat-jump': { intensity: 'high', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '8,0–11,0 METs (code 02214) : pliométrie des membres inférieurs (≥ 6 METs).', professionalReview: SAFETY_REVIEW_BOTH },
  'jumping-jacks': { intensity: 'high', decision: 'confirmed', ...SAFETY_OWNER_VALIDATION, basis: '7,5–8,0 METs (code 02020) : cardio avec sauts continus.', professionalReview: SAFETY_REVIEW_BOTH },
  'genoux-hauts': { intensity: 'high', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '7,0–8,0 METs (code 02020, course sur place) : fréquence cardiaque élevée.', professionalReview: SAFETY_REVIEW_BOTH },
  'appui-une-jambe': { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,0–2,5 METs (estimation d’après le Compendium 2024, activités d’équilibre et de mobilité légère) : appui statique, sans impact.', professionalReview: SAFETY_REVIEW_BOTH },
  'marche-talon-pointe': { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,0–2,5 METs (estimation, marche très lente) : déplacement lent sans impact.', professionalReview: SAFETY_REVIEW_BOTH },
  'transfert-poids': { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,0 METs (estimation, mobilité légère) : déplacement du poids sans levée de pied.', professionalReview: SAFETY_REVIEW_BOTH },
  'leve-genou-appui': { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,0–2,5 METs (estimation) : levée de genou lente en appui, sans impact.', professionalReview: SAFETY_REVIEW_BOTH },
  'assis-debout-lent': { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,5 METs (estimation, répétitions lentes depuis une chaise) : effort léger, à confirmer par la supervision professionnelle.', professionalReview: SAFETY_REVIEW_BOTH },
  pompes: { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,8–5,0 METs (codes 02022 / 02057) : callisthénie modérée au poids du corps.', professionalReview: SAFETY_REVIEW_BOTH },
  'pike-pushup': { intensity: 'high', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~6,0–7,5 METs (code 02020) : inversion et charge élevée sur les épaules.', professionalReview: SAFETY_REVIEW_BOTH },
  'dips-chaise': { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,8–5,0 METs (code 02022) : renforcement ciblé triceps et épaules.', professionalReview: SAFETY_REVIEW_BOTH },
  'extension-triceps': { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,5 METs (code 02054) : renforcement analytique léger à modéré.', professionalReview: SAFETY_REVIEW_BOTH },
  'elevations-laterales': { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,8–3,0 METs (code 02054, charges légères) : faible masse musculaire engagée.', professionalReview: SAFETY_REVIEW_BOTH },
  squat: { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '5,0 METs (code 02057, sans saut) : mouvement polyarticulaire au poids du corps.', professionalReview: SAFETY_REVIEW_BOTH },
  fentes: { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,8–5,0 METs (codes 02022 / 02057) : effort modéré des membres inférieurs.', professionalReview: SAFETY_REVIEW_BOTH },
  'pont-fessier': { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,8 METs (code 02024) : exercice au sol à faible demande cardiaque.', professionalReview: SAFETY_REVIEW_BOTH },
  mollets: { intensity: 'low', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '~2,5–2,8 METs (code 02024) : élévations sur pointe de pieds à faible coût métabolique.', professionalReview: SAFETY_REVIEW_BOTH },
  crunch: { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '2,8–3,8 METs (codes 02024 / 02022) : classé modéré par prudence (manœuvre de Valsalva possible).', professionalReview: SAFETY_REVIEW_BOTH },
  superman: { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,5 METs (code 02030) : gainage lombaire au sol d’intensité modérée.', professionalReview: SAFETY_REVIEW_BOTH },
  'rowing-serviette': { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,5–5,0 METs (code 02054) : tirage avec serviette ou charge légère.', professionalReview: SAFETY_REVIEW_BOTH },
  'curl-biceps': { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,5 METs (code 02054) : renforcement analytique des fléchisseurs du coude.', professionalReview: SAFETY_REVIEW_BOTH },
  'tirage-elastique': { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,5 METs (code 02054) : travail scapulaire contre résistance élastique.', professionalReview: SAFETY_REVIEW_BOTH },
  'gainage-dorsal': { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '3,5 METs (code 02030) : maintien isométrique de la chaîne postérieure.', professionalReview: SAFETY_REVIEW_BOTH },
  planche: { intensity: 'moderate', decision: 'classified', ...SAFETY_OWNER_VALIDATION, basis: '2,8–3,8 METs (code 02024) : contraction isométrique soutenue augmentant la postcharge.', professionalReview: SAFETY_REVIEW_BOTH },
};

// Rang d'intensité : « unknown » vaut « high » (jamais une autorisation implicite).
const SAFETY_INTENSITY_RANK = { low: 1, moderate: 2, high: 3, unknown: 3 };

// Classification d'un exercice. Tout identifiant absent du registre est « unknown », en statut provisoire.
function getExerciseIntensity(exerciseId) {
  const entry = typeof exerciseId === 'string' && Object.prototype.hasOwnProperty.call(SAFETY_INTENSITY_REGISTRY, exerciseId)
    ? SAFETY_INTENSITY_REGISTRY[exerciseId]
    : null;
  if (!entry || !SAFETY_INTENSITY_LEVELS.includes(entry.intensity)) {
    return { intensity: 'unknown', status: 'provisional', basis: SAFETY_INTENSITY_BASIS_NONE, registered: !!entry };
  }
  return { intensity: entry.intensity, status: entry.status === 'validated' ? 'validated' : 'provisional', basis: entry.basis, registered: true };
}

// maxIntensity : 'low' | 'moderate' | 'high' | null (null = rien n'est autorisé).
// « unknown » est considéré « high » : n'est autorisé que lorsque le plafond est « high ».
// Un plafond ou un niveau inconnu n'est jamais une autorisation implicite.
function isIntensityLevelAllowed(level, maxIntensity) {
  if (maxIntensity === null || maxIntensity === undefined) return false;
  const ceiling = SAFETY_INTENSITY_RANK[maxIntensity];
  const rank = SAFETY_INTENSITY_RANK[level];
  if (ceiling === undefined || rank === undefined) return false;
  return rank <= ceiling;
}

function isExerciseIntensityAllowed(exerciseId, maxIntensity) {
  return isIntensityLevelAllowed(getExerciseIntensity(exerciseId).intensity, maxIntensity);
}

// Même décision, avec les exceptions nominatives de la politique (`policy.intensityExceptions`, ex. échauffement des mineurs).
function isExerciseAllowedByPolicy(exerciseId, policy) {
  if (!policy) return true;
  if (Array.isArray(policy.intensityExceptions) && policy.intensityExceptions.includes(exerciseId)) return true;
  return isExerciseIntensityAllowed(exerciseId, policy.maxIntensity);
}

// Exercices dont la classification n'est pas validée (aucun aujourd'hui) : pour la documentation et les tests.
function listProvisionalIntensities() {
  return Object.keys(SAFETY_INTENSITY_REGISTRY).filter((id) => getExerciseIntensity(id).status !== 'validated');
}

// Enregistrement du composant pour le contrôle de cohérence (voir safetyComponentsCoherent dans safety-policy.js).
globalThis.__hfSafetyComponents = Object.assign(globalThis.__hfSafetyComponents || {}, { intensity: 1 });
