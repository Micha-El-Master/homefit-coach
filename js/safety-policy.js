// Moteur central de politique de sécurité (sous-lot 0b-2) — RÉFÉRENCE UNIQUE des décisions de sécurité.
//
// Pur et déterministe : ni DOM, ni réseau, ni stockage, ni horloge, ni IA. Il lit seulement le profil reçu
// (via deriveSafetyState) et le registre d'intensité (safety-intensity.js). Il est recalculé à CHAQUE action sensible :
// ne jamais conserver une ancienne décision.
//
// FONDEMENT ET TRANSPARENCE : les règles ci-dessous s'appuient sur les recommandations d'institutions internationales de médecine du sport et
// de santé publique (ACSM, OMS 2020, PAR-Q+ / ePARmed-X+ 2025, Compendium of Physical Activities 2024) ; la base de chaque règle est
// consignée dans `validationBasis`. Elles ont été arrêtées par le propriétaire de l'application (décision de produit du 2026-12-01).
// Elles n'ont PAS encore été relues par un professionnel de santé ni du sport : cette supervision est prévue et ses champs existent
// (`professionalReview`), en attente. Ce ne sont ni des recommandations médicales individuelles, ni un diagnostic, ni une certification.
// Rien ici ne diagnostique, ne déduit qu'une personne est médicalement apte, ne fixe un délai de reprise, une fréquence cardiaque, une
// limite de volume médicale ni un numéro d'urgence.

const SAFETY_POLICY_VERSION = 1;

// Cohérence des composants de sécurité (sous-lot 0b-5). Chaque script de sécurité enregistre, À SA FIN, la version de politique pour
// laquelle il a été écrit (voir safety.js, safety-intensity.js, safety-ui.js). Le moteur refuse tout (fail-closed) si un composant
// obligatoire manque ou appartient à une autre version : on ne peut pas confirmer qu'ils forment un ensemble cohérent, donc aucune
// activité physique n'est autorisée. Aucune règle médicale ici : c'est une vérification d'intégrité technique.
const SAFETY_REQUIRED_COMPONENTS = ['safety', 'intensity'];
function safetyComponentsCoherent() {
  const registry = typeof globalThis !== 'undefined' ? globalThis.__hfSafetyComponents : undefined;
  if (registry === null || typeof registry !== 'object') return false;
  return SAFETY_REQUIRED_COMPONENTS.every((name) => registry[name] === SAFETY_POLICY_VERSION);
}

const SAFETY_POLICY_ACTIONS = [
  'view',
  'start-training',
  'start-recovery',
  'resume',
  'adjust-up',
  'start-challenge',
  'start-cycle',
  'coach-adapt',
  'swap',
  'start-activity', // activité annexe hors séance (Kegel, hydratation…), classée par SAFETY_ACTIVITIES
];

// Niveaux, du moins au plus restrictif.
const SAFETY_POLICY_TIERS = ['clear', 'caution', 'restricted', 'blocked'];
const SAFETY_PHYSICAL_LIMITATIONS = ['knees', 'back', 'shoulders', 'balance', 'mobility'];
const SAFETY_MINOR_WARMUP_EXCEPTIONS = ['genoux-hauts', 'jumping-jacks'];
const SAFETY_CYCLE_MODES = ['standard', 'maintenance', 'phase2'];
// Adaptations du coach connues : ce sont toutes des réductions ou des substitutions (jamais une augmentation).
const SAFETY_KNOWN_ADAPTATIONS = ['reduce-sets', 'light', 'shorter-rest', 'no-equipment', 'mini', 'comeback', 'swap-categories'];

// Activités annexes, classées selon leur NATURE RÉELLE (et non selon leur présentation dans l'application) :
//   physical:false : aucune activité physique (suivi de l'hydratation) : jamais restreinte par la politique ;
//   physical:true  : activité physique : elle ne contourne jamais une interdiction d'entraînement, demande la confirmation
//                    de compréhension comme une séance, et respecte le plafond d'intensité (« unknown » compte comme « high »).
// Classements validés par le propriétaire d'après les référentiels (supervision professionnelle en attente).
const SAFETY_ACTIVITIES = {
  hydration: {
    physical: false,
    decision: 'confirmed',
    ...SAFETY_OWNER_VALIDATION,
    basis: 'Suivi de la consommation d’eau : mesure comportementale passive sans dépense énergétique (< 1,5 MET, Compendium 2024) : aucune activité physique.',
    professionalReview: SAFETY_REVIEW_BOTH,
  },
  kegel: {
    physical: true,
    intensity: 'low',
    decision: 'modified',
    ...SAFETY_OWNER_VALIDATION,
    basis: 'Routine guidée de contractions des muscles du plancher pelvien : ~1,5–1,8 METs, sans contrainte cardio-respiratoire (MedlinePlus NIH ; Cleveland Clinic ; Compendium 2024). Classée intensité faible ; mêmes garde-fous qu’une séance (fermée si l’entraînement est bloqué, confirmation requise sous « caution »). Consigne : respiration fluide et relâchement complet entre les contractions.',
    professionalReview: SAFETY_REVIEW_BOTH,
  },
};

// Textes de la confirmation avant la première séance. Ce n'est ni une autorisation médicale, ni une dispense de
// responsabilité, ni une garantie de sécurité.
const SAFETY_ACK_TEXT = 'HomeFit adapte ses séances à partir des informations que tu choisis de communiquer. Si tu ne renseignes pas tes précautions, l’application ne peut pas vérifier que les exercices te conviennent. Tu peux compléter ton questionnaire dans les réglages à tout moment.';
const SAFETY_ACK_BUTTON_LABEL = 'J’ai compris, continuer';

// Paramètres de la politique, validés par le propriétaire (décision `decision` : confirmed = confirmée, modified = modifiée).
// `needs` : qui doit superviser ensuite. `professionalReview` : supervision professionnelle (santé / sport), en attente.
// `question` : repère du questionnaire de validation (M1 à M9).
const SAFETY_POLICY_PARAMETERS = {
  'caution-tier': {
    rule: 'Questionnaire non renseigné ou refusé : niveau « caution », confirmation avant toute séance, aucune augmentation, et intensité maximale « moderate » (aucun exercice pliométrique ni à fort impact).',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'produit + médical', question: 'M9', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'acknowledgement-content': {
    rule: 'Texte et déclenchement de la confirmation « J’ai compris, continuer » : texte inchangé, redemandée à la réinitialisation de la progression et après plus de 30 jours sans activité.',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'M9', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'restricted-progression': {
    rule: 'Situations physiques déclarées : filtre d’exercices existant, aucune augmentation de charge, niveau plafonné à la séance de base.',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'M6', professionalReview: SAFETY_REVIEW_BOTH,
  },
  'volume-cap': {
    rule: 'Plafond de volume = séance de base (facteur 1,0) dès que le niveau n’est pas « clear ».',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'M6', professionalReview: SAFETY_REVIEW_BOTH,
  },
  'professional-advice-limits': {
    rule: 'Avis professionnel : aucune intensité supérieure à « low » (moins de 3 METs ; « unknown » traité comme « high »). Les consignes exactes du professionnel ne sont pas connues.',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'M4', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'intensity-classification': {
    rule: 'Classification d’intensité des exercices (registre safety-intensity.js) : fondée sur les METs du Compendium 2024 (faible < 3,0 ; modérée 3,0 à 5,9 ; élevée ≥ 6,0).',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'M5', professionalReview: SAFETY_REVIEW_BOTH,
  },
  'chest-blocks-training': {
    rule: 'Symptômes thoraciques déclarés (nouveaux, inexpliqués, non précisés ou évalués) : aucun entraînement, aucune reprise.',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'M1', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'chest-context-policy': {
    rule: 'Contexte « evaluated » : n’est PAS une autorisation de reprendre ; le blocage reste en place tant que la personne n’a pas mis à jour son questionnaire après un accord médical.',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'M1/M3', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'recovery-after-chest': {
    rule: 'Aucune séance de récupération proposée en cas de symptômes thoraciques déclarés.',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'M2', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'urgent-signal-handling': {
    rule: 'Signal urgent en séance (douleur dans la poitrine, grande difficulté à respirer, malaise sévère, vertige ou étourdissement, essoufflement important) : arrêt immédiat, effacement de la séance en pause, aucune reprise, aucun détail médical conservé.',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'M7', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'messages-wording': {
    rule: 'Formulation des messages affichés à l’utilisateur ; le message sur les symptômes thoraciques commence par l’ordre d’arrêt immédiat.',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'M7/M8', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'minor-warmup-stretch-only': {
    rule: 'Moins de 18 ans (selon la naissance saisie) : seuls l’échauffement (dont « genoux hauts » et « jumping jacks », exceptions nominatives si aucune autre restriction d’intensité) et les étirements sont proposés ; aucune séance, aucun défi, aucun jeûne, aucun envoi de statistiques, le temps que des recherches soient menées. Naissance non renseignée : traitée comme adulte (invitation à la renseigner).',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'lot 2 (âge)', professionalReview: SAFETY_REVIEW_BOTH,
  },
  'senior-moderate-cap': {
    rule: 'De 65 à 74 ans : aucune intensité supérieure à « moderate » (moins de 6 METs).',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'lot 2 (âge)', professionalReview: SAFETY_REVIEW_BOTH,
  },
  'elder-low-cap': {
    rule: 'À partir de 75 ans : aucune intensité supérieure à « low » (moins de 3 METs).',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'lot 2 (âge)', professionalReview: SAFETY_REVIEW_BOTH,
  },
  'age-balance-block': {
    rule: 'Exercices d’équilibre (appui sur une jambe, marche talon-pointe, transfert de poids, lever de genou en appui, assis-debout lent), toujours avec un appui : 2 par séance de 65 à 74 ans, 3 par séance dès 75 ans, écartés si la précaution « équilibre » est déclarée ; jamais dans la récupération.',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'lot 2 (âge)', professionalReview: SAFETY_REVIEW_BOTH,
  },
  'fasting-effort-limits': {
    rule: 'Jeûne de plus de 24 h (2 jours ou plus) : intensité « low » pendant le jeûne ; pour un jeûne de 4 à 14 jours : « low » aussi les 2 premiers jours de reprise (avant la remontée de 60 % à 90 %) ; avis professionnel ou symptômes thoraciques : aucun effort pendant le jeûne (récupération douce seulement, ou rien en cas de symptômes thoraciques).',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'dossier : jeûne', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'fasting-medical-follow-up': {
    rule: 'Jeûne de plus de 3 jours : message recommandant un suivi médical.',
    decision: 'confirmed', ...SAFETY_OWNER_VALIDATION,
    needs: 'médical', question: 'dossier : jeûne', professionalReview: SAFETY_REVIEW_HEALTH,
  },
  'activity-classification': {
    rule: 'Activités annexes : l’hydratation n’est pas une activité physique (jamais restreinte) ; le Kegel en est une, d’intensité « low » (même interdiction qu’une séance, confirmation requise).',
    decision: 'modified', ...SAFETY_OWNER_VALIDATION,
    needs: 'sport + médical', question: 'M2/M5', professionalReview: SAFETY_REVIEW_BOTH,
  },
};

// Messages affichés. Prudents, sans diagnostic, sans numéro d'urgence (« services d'urgence locaux »).
const SAFETY_POLICY_MESSAGES = {
  'acknowledgement-required': { severity: 'caution', text: SAFETY_ACK_TEXT },
  'caution-unanswered': {
    severity: 'caution',
    text: 'Ton questionnaire de sécurité n’est pas renseigné : HomeFit ne peut pas vérifier que les exercices te conviennent. Ta progression est limitée. Tu peux le compléter dans les réglages.',
  },
  'caution-declined': {
    severity: 'caution',
    text: 'Tu as choisi de ne pas répondre au questionnaire de sécurité : HomeFit ne peut pas vérifier que les exercices te conviennent. Ta progression est limitée. Tu peux le compléter dans les réglages.',
  },
  'components-inconsistent': {
    severity: 'warning',
    text: 'Les composants de sécurité de l’application ne sont pas cohérents (mise à jour incomplète ou en cours). Par prudence, aucune activité n’est proposée : recharge l’application.',
  },
  'data-ambiguous': {
    severity: 'caution',
    text: 'Certaines informations de ton questionnaire n’ont pas pu être lues : par prudence, elles ne sont pas considérées comme « aucune situation ».',
  },
  'physical-restricted': {
    severity: 'caution',
    text: 'Les exercices qui ne correspondent pas à tes précautions sont écartés, et ta progression est limitée.',
  },
  'professional-advice-restricted': {
    severity: 'warning',
    text: 'Un professionnel t’a conseillé de limiter certains efforts. HomeFit ne connaît pas ses consignes exactes : respecte-les. Par prudence, seuls les exercices classés comme peu intenses sont proposés, et ta progression est limitée.',
  },
  'chest-blocked': {
    severity: 'warning',
    text: 'Arrête immédiatement toute activité physique et repose-toi. Tu as indiqué des symptômes thoraciques ou une difficulté respiratoire inhabituelle. Par prudence, HomeFit ne propose aucun entraînement pour le moment. Demande une évaluation à un professionnel de santé avant de reprendre une activité physique. Si les symptômes sont graves ou persistent, contacte les services d’urgence locaux.',
  },
  'minor-warmup-stretch-only': {
    severity: 'caution',
    text: 'À l’heure actuelle, seuls les exercices d’échauffement et d’étirement sont proposés pour ton âge, le temps que nous menions les recherches nécessaires pour te proposer d’autres exercices adaptés.',
  },
  'senior-moderate-cap': {
    severity: 'caution',
    text: 'À partir de 65 ans, HomeFit ne propose que des exercices peu intenses ou d’intensité modérée.',
  },
  'elder-low-cap': {
    severity: 'caution',
    text: 'À partir de 75 ans, HomeFit ne propose que des exercices peu intenses, avec des exercices d’équilibre à faire près d’un appui (chaise stable ou mur).',
  },
  'age-balance-block': {
    severity: 'caution',
    text: 'Des exercices d’équilibre sont ajoutés à ta séance : fais-les toujours près d’un appui (chaise stable ou mur).',
  },
  'fast-low-intensity': {
    severity: 'caution',
    text: 'Pendant et juste après un jeûne prolongé, HomeFit ne propose que des exercices peu intenses. Arrête-toi et bois si tu as un vertige, des palpitations ou des nausées.',
  },
  'fast-no-effort': {
    severity: 'warning',
    text: 'Pendant un jeûne, aucun effort n’est proposé avec les précautions que tu as indiquées : seule la récupération douce reste possible.',
  },
  'fast-medical-follow-up': {
    severity: 'caution',
    text: 'Un jeûne de plus de 3 jours mérite un suivi médical : parles-en à un professionnel de santé avant et pendant le jeûne.',
  },
  'chest-evaluated-unvalidated': {
    severity: 'warning',
    text: 'Tu as indiqué que tes symptômes thoraciques ont été évalués. HomeFit ne peut pas vérifier ce que ton professionnel de santé t’autorise : suis ses consignes. Par prudence, aucun entraînement n’est proposé pour le moment.',
  },
};

// Plafond d'intensité : on ne garde que le plus bas des deux (null = rien n'est autorisé et le reste null).
function safetyCapIntensity(current, ceiling) {
  if (current === null || current === undefined) return null;
  const rank = { low: 1, moderate: 2, high: 3, unknown: 3 };
  return (rank[ceiling] || 0) < (rank[current] || 0) ? ceiling : current;
}

// Un élément est validé (par le propriétaire ou un professionnel) s'il porte l'état, le validateur, la date et le rôle.
function safetyEntryValidated(entry) {
  return !!entry && entry.status === 'validated' && typeof entry.validatedBy === 'string' && entry.validatedBy.trim() !== ''
    && typeof entry.validatedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.validatedOn);
}
// Supervision professionnelle encore attendue (santé et/ou sport) pour un élément.
function safetyReviewPending(entry) {
  const review = entry && entry.professionalReview;
  if (!review || typeof review !== 'object') return false;
  return Object.values(review).some((r) => !r || r.status !== 'validated' || !r.by || !r.on);
}

function safetyTierRank(tier) {
  const index = SAFETY_POLICY_TIERS.indexOf(tier);
  return index === -1 ? SAFETY_POLICY_TIERS.length - 1 : index; // niveau inconnu : le plus restrictif
}

// Évalue la politique pour un profil et une action. Retourne toujours un objet complet ; `allowed` vaut false par défaut
// pour toute action ou donnée inconnue (jamais une autorisation implicite).
function evaluateSafetyPolicy(profile, context) {
  const ctx = context !== null && typeof context === 'object' && !Array.isArray(context) ? context : {};
  const action = SAFETY_POLICY_ACTIONS.includes(ctx.action) ? ctx.action : null;
  const state = deriveSafetyState(profile);

  const reasons = [];
  const pendingValidation = [];
  const pendingReview = [];
  const messages = [];
  // pendingValidation : paramètres qui ont influencé la décision et dont la validation manque (aucun aujourd'hui).
  // pendingReview : paramètres qui ont influencé la décision et dont la supervision professionnelle est encore attendue.
  const addPending = (id) => {
    const parameter = SAFETY_POLICY_PARAMETERS[id];
    if (!safetyEntryValidated(parameter) && !pendingValidation.includes(id)) pendingValidation.push(id);
    if (safetyReviewPending(parameter) && !pendingReview.includes(id)) pendingReview.push(id);
  };
  const messageStatus = () => (safetyEntryValidated(SAFETY_POLICY_PARAMETERS['messages-wording']) ? 'validated' : 'provisional');
  const addMessage = (id) => {
    if (messages.some((m) => m.id === id)) return;
    messages.push({ id, severity: SAFETY_POLICY_MESSAGES[id].severity, text: SAFETY_POLICY_MESSAGES[id].text, status: messageStatus() });
  };

  let tier = 'clear';
  const raise = (next) => { if (safetyTierRank(next) > safetyTierRank(tier)) tier = next; };
  let maxIntensity = 'high';
  let canStartTraining = true;
  let canOfferRecovery = true;

  // 0 — composants de sécurité incohérents ou manquants : rien n'est autorisé (sauf l'affichage), quel que soit le profil.
  const componentsOk = safetyComponentsCoherent();
  if (!componentsOk) {
    reasons.push('components-inconsistent');
    raise('blocked');
    canStartTraining = false;
    canOfferRecovery = false;
    maxIntensity = null;
    addMessage('components-inconsistent');
  }

  // A / B — questionnaire non renseigné ou refusé : même politique prudente ; le refus reste identifiable.
  if (state.status === 'unanswered') {
    reasons.push('questionnaire-unanswered');
    raise('caution');
    maxIntensity = safetyCapIntensity(maxIntensity, 'moderate');
    addMessage('caution-unanswered');
    addPending('caution-tier');
  }
  if (state.declined) {
    reasons.push('questionnaire-declined');
    raise('caution');
    maxIntensity = safetyCapIntensity(maxIntensity, 'moderate');
    addMessage('caution-declined');
    addPending('caution-tier');
  }
  if (state.ambiguous) {
    reasons.push('data-ambiguous');
    raise('caution');
    maxIntensity = safetyCapIntensity(maxIntensity, 'moderate');
    addMessage('data-ambiguous');
    addPending('caution-tier');
  }

  // D — situations physiques : « restricted » ; le filtre d'exercices existant s'applique, les restrictions s'additionnent.
  if (state.limitations.some((id) => SAFETY_PHYSICAL_LIMITATIONS.includes(id))) {
    reasons.push('physical-limitations');
    raise('restricted');
    addMessage('physical-restricted');
    addPending('restricted-progression');
  }

  // F — avis professionnel : intensité faible seulement (moins de 3 METs) ; tout exercice non classé compte comme haute intensité.
  if (state.professionalAdvice) {
    reasons.push('professional-advice');
    raise('restricted');
    maxIntensity = safetyCapIntensity(maxIntensity, 'low');
    addMessage('professional-advice-restricted');
    addPending('professional-advice-limits');
    addPending('intensity-classification');
  }

  // G — âge et jeûne : informations dérivées par la couche de stockage (`profile.derived`), jamais lues depuis une horloge ici.
  const derived = profile !== null && typeof profile === 'object' && profile.derived !== null && typeof profile.derived === 'object' ? profile.derived : {};
  const ageGroup = ['minor', 'adult', 'senior', 'elder'].includes(derived.ageGroup) ? derived.ageGroup : 'unknown';
  const minorMode = ageGroup === 'minor';
  // Exceptions nominatives au plafond d'intensité : échauffement des mineurs (« genoux hauts », « jumping jacks »), seulement si aucune
  // autre restriction d'intensité ne s'applique (questionnaire renseigné, pas d'avis professionnel).
  const intensityExceptions = [];
  if (minorMode) {
    if (maxIntensity === 'high') intensityExceptions.push(...SAFETY_MINOR_WARMUP_EXCEPTIONS);
    reasons.push('minor-warmup-stretch-only');
    raise('restricted');
    canStartTraining = false;
    maxIntensity = safetyCapIntensity(maxIntensity, 'low');
    addMessage('minor-warmup-stretch-only');
    addPending('minor-warmup-stretch-only');
  } else if (ageGroup === 'senior') {
    reasons.push('senior-moderate-cap');
    maxIntensity = safetyCapIntensity(maxIntensity, 'moderate');
    addMessage('senior-moderate-cap');
    addMessage('age-balance-block');
    addPending('senior-moderate-cap');
  } else if (ageGroup === 'elder') {
    reasons.push('elder-low-cap');
    maxIntensity = safetyCapIntensity(maxIntensity, 'low');
    addMessage('elder-low-cap');
    addPending('elder-low-cap');
  }
  // Exercices d'équilibre : nombre par séance selon l'âge (ajoutés par le générateur de séances, jamais dans la récupération).
  const balanceExercises = ageGroup === 'elder' ? 3 : ageGroup === 'senior' ? 2 : 0;
  if (balanceExercises > 0) {
    reasons.push('age-balance-block');
    addPending('age-balance-block');
  }
  const fast = derived.fast !== null && typeof derived.fast === 'object' ? derived.fast : null;
  const fastDays = fast && Number.isInteger(fast.days) ? fast.days : 0;
  const fastPhase = fast && ['prep', 'fast', 'refeed'].includes(fast.phase) ? fast.phase : null;
  if (fastPhase && fastDays > 3) {
    reasons.push('fast-medical-follow-up');
    addMessage('fast-medical-follow-up');
    addPending('fasting-medical-follow-up');
  }
  const fastLow = (fastPhase === 'fast' && fastDays >= 2)
    || (fastPhase === 'refeed' && fastDays >= 4 && fastDays <= 14 && Number.isInteger(fast.day) && fast.day <= 2);
  if (fastLow) {
    reasons.push('fast-low-intensity');
    maxIntensity = safetyCapIntensity(maxIntensity, 'low');
    addMessage('fast-low-intensity');
    addPending('fasting-effort-limits');
  }
  if (fastPhase === 'fast' && state.professionalAdvice && !state.chestSymptoms) {
    reasons.push('fast-no-effort');
    canStartTraining = false;
    addMessage('fast-no-effort');
    addPending('fasting-effort-limits');
  }

  // E — symptômes thoraciques : « blocked » quel que soit le contexte (« evaluated » n'est pas une autorisation).
  if (state.chestSymptoms) {
    reasons.push(state.chestContext === 'evaluated' ? 'chest-symptoms-evaluated-unvalidated' : 'chest-symptoms-unevaluated');
    raise('blocked');
    canStartTraining = false;
    canOfferRecovery = false;
    maxIntensity = null;
    addMessage(state.chestContext === 'evaluated' ? 'chest-evaluated-unvalidated' : 'chest-blocked');
    addPending('chest-blocks-training');
    addPending('recovery-after-chest');
    if (state.chestContext === 'evaluated') addPending('chest-context-policy');
  }

  // Progression : seule la situation « clear » (questionnaire rempli, aucune situation) conserve le moteur historique.
  const unrestricted = tier === 'clear';
  const allowIncrease = unrestricted;
  const allowPhase2 = unrestricted;
  const allowAdjustUp = unrestricted;
  const allowChallenges = unrestricted;
  const volumeCap = unrestricted ? null : 1;
  if (!unrestricted) addPending('volume-cap');

  // Confirmation de compréhension : questionnaire non renseigné ou refusé (même avec des situations déclarées).
  const requiresAcknowledgement = (state.status === 'unanswered' || state.declined) && !state.acknowledgedAt;
  if (requiresAcknowledgement) {
    addMessage('acknowledgement-required');
    addPending('acknowledgement-content');
  }
  if (messages.length) addPending('messages-wording');

  // Un exercice est autorisé s'il est compatible avec les précautions ET dans le plafond d'intensité.
  const exerciseDenial = (id) => {
    // Un exercice absent des données de sécurité n'est jamais autorisé (une donnée inconnue n'est pas une autorisation implicite).
    if (typeof id !== 'string' || !id || !Object.prototype.hasOwnProperty.call(SAFETY_EXERCISE_DATA, id)) return 'exercise-unknown';
    if (!evaluateExerciseCompatibility(id, profile).compatible) return `exercise-incompatible:${id}`;
    if (!intensityExceptions.includes(id) && !isExerciseIntensityAllowed(id, maxIntensity)) return `exercise-intensity:${id}`;
    return null;
  };

  // Une activité annexe suit sa nature réelle : non physique = jamais restreinte ; physique = mêmes garde-fous qu'une séance.
  const activityDenials = (activityId) => {
    const activity = typeof activityId === 'string' && Object.prototype.hasOwnProperty.call(SAFETY_ACTIVITIES, activityId) ? SAFETY_ACTIVITIES[activityId] : null;
    if (!activity) return ['activity-unknown'];
    addPending('activity-classification');
    if (!activity.physical) return [];
    const codes = [];
    if (!canStartTraining) codes.push('tier-blocked');
    if (requiresAcknowledgement) codes.push('acknowledgement-required');
    if (!isIntensityLevelAllowed(activity.intensity, maxIntensity)) codes.push(`activity-intensity:${activityId}`);
    return codes;
  };

  // ── Décision pour l'action demandée ──
  const denied = [];
  const deny = (code) => { if (!denied.includes(code)) denied.push(code); };
  if (action === null) {
    deny('unknown-action');
  } else if (action === 'start-training') {
    if (!canStartTraining) deny('tier-blocked');
    if (requiresAcknowledgement) deny('acknowledgement-required');
  } else if (action === 'start-recovery') {
    if (!canOfferRecovery) deny('recovery-not-offered');
    if (requiresAcknowledgement) deny('acknowledgement-required');
  } else if (action === 'resume') {
    // Une séance enregistrée est RÉÉVALUÉE avec le profil actuel : son contenu doit être connu et rester autorisé.
    const recovery = ctx.recovery === true;
    if (recovery ? !canOfferRecovery : !canStartTraining) deny(recovery ? 'recovery-not-offered' : 'tier-blocked');
    if (requiresAcknowledgement) deny('acknowledgement-required');
    if (!Array.isArray(ctx.exercises) || ctx.exercises.length === 0) deny('resume-content-unknown');
    else ctx.exercises.forEach((exercise) => { const code = exerciseDenial(exercise && exercise.id); if (code) deny(code); });
  } else if (action === 'adjust-up') {
    if (!allowAdjustUp) deny('increase-not-allowed');
  } else if (action === 'start-challenge') {
    const challenge = ctx.challenge;
    const hasActivity = challenge !== null && typeof challenge === 'object' && challenge.activity !== undefined;
    if (challenge === null || typeof challenge !== 'object' || !Array.isArray(challenge.exerciseIds) || typeof challenge.progressive !== 'boolean'
        || (challenge.exerciseIds.length === 0 && !hasActivity)) {
      deny('challenge-unknown'); // un défi sans exercice doit déclarer sa nature (activité) : jamais une autorisation implicite
    } else {
      if (challenge.exerciseIds.length > 0) {
        // Défi qui prescrit de l'effort : mêmes garde-fous qu'une séance.
        if (!canStartTraining) deny('tier-blocked');
        if (requiresAcknowledgement) deny('acknowledgement-required');
        challenge.exerciseIds.forEach((id) => { const code = exerciseDenial(id); if (code) deny(code); });
      }
      if (hasActivity) activityDenials(challenge.activity).forEach(deny);
      if (challenge.progressive && !allowChallenges) deny('progressive-challenge-not-allowed');
    }
  } else if (action === 'start-cycle') {
    if (!SAFETY_CYCLE_MODES.includes(ctx.mode)) deny('cycle-mode-unknown');
    else if (ctx.mode === 'phase2' && !allowPhase2) deny('phase2-not-allowed');
  } else if (action === 'coach-adapt') {
    const type = ctx.adaptation && ctx.adaptation.type;
    if (!SAFETY_KNOWN_ADAPTATIONS.includes(type)) deny('adaptation-unknown');
    if (!canStartTraining) deny('tier-blocked');
  } else if (action === 'swap') {
    if (!canStartTraining) deny('tier-blocked');
    const code = exerciseDenial(ctx.exerciseId);
    if (code) deny(code);
  } else if (action === 'start-activity') {
    activityDenials(ctx.activity).forEach(deny);
  } // 'view' : toujours autorisée (affichage des messages et des pages)
  if (!componentsOk && action !== 'view') deny('components-inconsistent');

  return {
    version: SAFETY_POLICY_VERSION,
    action,
    tier,
    state: {
      status: state.status,
      declined: state.declined,
      limitations: state.limitations.slice(),
      chestContext: state.chestContext,
      ambiguous: state.ambiguous,
    },
    allowed: denied.length === 0,
    canStartTraining,
    canOfferRecovery,
    requiresAcknowledgement,
    maxIntensity,
    intensityExceptions,
    balanceExercises,
    allowIncrease,
    allowPhase2,
    allowAdjustUp,
    allowChallenges,
    volumeCap,
    ageGroup,
    minorMode,
    allowFasting: !minorMode,
    restrictedToRecovery: !canStartTraining && canOfferRecovery,
    reasons: reasons.concat(denied.map((code) => `denied:${code}`)),
    messages,
    pendingValidation,
    pendingReview,
  };
}

// Paramètres non validés (pour la documentation et les tests) : aucun aujourd'hui.
function listProvisionalSafetyParameters() {
  return Object.keys(SAFETY_POLICY_PARAMETERS).filter((id) => !safetyEntryValidated(SAFETY_POLICY_PARAMETERS[id]));
}

// Paramètres dont la supervision professionnelle (santé / sport) est encore attendue : visible, sans bloquer la production.
function listPendingProfessionalReview() {
  return Object.keys(SAFETY_POLICY_PARAMETERS).filter((id) => safetyReviewPending(SAFETY_POLICY_PARAMETERS[id]));
}
