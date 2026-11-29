# Politique de sécurité de HomeFit : paramètres provisoires à valider

**Statut : aucune règle de ce document n'est validée par un professionnel de santé ou du sport.**
Ce sont des garde-fous *provisoires de produit*, décidés par le fondateur pour éviter qu'une personne reçoive un entraînement
que la politique ne peut pas justifier. Ils ne constituent ni une recommandation médicale, ni un diagnostic, ni une garantie.

HomeFit ne diagnostique rien, ne déduit jamais qu'une personne est médicalement apte, n'invente aucun délai de reprise, aucune
limite de fréquence cardiaque ni de volume médicale, et n'affiche aucun numéro d'urgence (formulation : « services d'urgence
locaux »). Aucune IA ne prend de décision de sécurité.

Où vit la politique :

- `js/safety-policy.js` : les décisions (fonction pure `evaluateSafetyPolicy(profil, contexte)`), les paramètres provisoires
  (`SAFETY_POLICY_PARAMETERS`) et les messages (`SAFETY_POLICY_MESSAGES`) ;
- `js/safety-intensity.js` : la classification d'intensité des exercices (données seules) ;
- `js/safety.js` : le filtre d'exercices (`enforceSafeExercises`), dernier garde-fou au niveau des exercices ;
- `js/safety-ui.js` : l'affichage seul (messages, confirmation avant la première séance).

Chaque résultat de `evaluateSafetyPolicy` liste dans `pendingValidation` les paramètres provisoires qui ont influencé la décision.
Les tests (`tests/safety-policy.test.js`) échouent si un paramètre cité n'est pas déclaré, et si ce document n'est plus synchronisé
avec le code.

## 1. Règles appliquées (provisoires)

| Situation de l'utilisateur | Niveau | Effet |
|---|---|---|
| Questionnaire jamais renseigné, ou refus de répondre | `caution` | Confirmation de compréhension avant la première séance ; aucune augmentation (niveau, progression, phase 2, « trop facile », ressenti « facile », série ou finisher en plus, défis à charge croissante) |
| « Aucune de ces situations » | `clear` | Moteur sportif historique, inchangé |
| Situations physiques (genoux, dos, épaules, équilibre, mobilité) | `restricted` | Filtre d'exercices existant, restrictions cumulatives, aucune augmentation |
| Avis professionnel recommandé | `restricted` | Idem, et aucune haute intensité (plafond `moderate` ; tout exercice non classé compte comme haute intensité) |
| Symptômes thoraciques déclarés (quel que soit le contexte, y compris `evaluated`) | `blocked` | Aucun entraînement, aucune reprise, aucune récupération proposée, aucun défi d'effort, aucune adaptation |
| Plusieurs situations | le plus restrictif | Les restrictions s'additionnent ; aucune ne peut en annuler une autre |
| Signal urgent en séance | (action) | Arrêt immédiat, effacement immédiat de la séance en pause, aucune reprise, aucun détail médical conservé |

Une donnée absente, inconnue ou mal formée n'est jamais lue comme « aucune situation » et n'autorise jamais rien implicitement.

### Activités annexes (classées selon leur nature réelle)

| Activité | Nature | Effet de la politique |
|---|---|---|
| Hydratation (suivi et défi d'eau) | non physique | jamais restreinte, même si l'entraînement est bloqué |
| Kegel (routine et défi de 21 jours) | **activité physique** | mêmes garde-fous qu'une séance : fermée si l'entraînement est bloqué, confirmation de compréhension requise sous « caution », fermée si le plafond d'intensité est « moderate » (intensité non classée donc traitée comme haute) |
| Rappels de séance et agenda de séances | incitation à s'entraîner | aucun rappel et aucun agenda quand l'entraînement n'est pas autorisé |
| Test de niveau | activité physique | mêmes garde-fous qu'une séance, réévalués à chaque étape |
| Conseil du coach, bilan de la semaine | incitation à s'entraîner | aucun conseil de reprise, de rattrapage ou d'objectif quand l'entraînement n'est pas autorisé |
| Nutrition (menus, courses), bibliothèque d'exercices, communauté, partage | non physiques (information) | hors politique |
| Jeûne communautaire | non physique, mais question médicale distincte | la participation reste possible ; **aucune règle propre au jeûne n'existe dans le moteur** : la récupération proposée un jour de jeûne passe par la même politique qu'une séance (fermée si l'entraînement est bloqué), et les textes de veille, de reprise, le calendrier et l'agenda du jeûne n'annoncent aucune séance ni récupération quand l'entraînement n'est pas autorisé ; sa compatibilité avec une situation déclarée reste à valider |
| Défis (enregistrement) | selon l'activité du défi | `logChallenge()` réévalue la politique elle-même (appel direct inclus) : un défi physique refusé n'enregistre rien, l'hydratation continue ; politique illisible ou absente = rien n'est enregistré |
| Signal « Douleur ou malaise » | sécurité | un seul dispositif (`openSafetySignalDialog`, signaux de `safety.js`) pour la séance et la routine Kegel : arrêt immédiat, rien d'écrit durablement, aucune reprise après un arrêt, réévaluation avant toute reprise ou nouvelle activité |

Pour un utilisateur dont l'entraînement est bloqué, aucune séance « manquée » n'est affichée (⏸️ à la place de ❌ et 🔁) et un défi
suspendu n'est ni une réussite ni un échec.

**Série (règle de produit provisoire, aucune valeur médicale).** Les jours où l'entraînement est interdit sont mémorisés (dates seules, jamais le motif) dans `hfc_safety_suspension`. Un jour suspendu sans séance n'est ni une séance ni un jour manqué (pas de dette, pas de rattrapage) ; une semaine non atteinte qui contient un jour suspendu est neutre : elle ne casse pas la série et n'y ajoute rien (aucune séance fictive, aucune récompense). Une semaine réellement réussie compte normalement. Sans donnée de suspension, la série est calculée exactement comme avant. Limite : cette mémoire n'est pas incluse dans l'export des données.

**Moteur absent ou en erreur (fail-closed).** Si `evaluateSafetyPolicy` n'est pas chargé ou lève une erreur, aucune activité physique n'est autorisée : séances, récupération, adaptations, hausses de charge, nouveau programme, défis (démarrage, enregistrement, archivage), agenda, rappels et textes d'incitation sont refusés ou neutres, et les portes d'entrée (`data-physical-entry`) sont affichées comme indisponibles.

### Sujets reportés (hors périmètre du 0b-3, aucune règle médicale inventée)

1. Validation médicale des 12 paramètres provisoires et des 31 classifications d'intensité.
2. Validation médicale du classement des activités annexes (Kegel, hydratation) et de la compatibilité du jeûne communautaire.
3. Versionnement atomique et protection contre le mélange de versions du Service Worker : sous-lot 0b-5.
4. Un agenda (.ics) déjà téléchargé avant une suspension ne peut pas être révoqué.
5. Les jours de suspension où l'application n'a jamais été ouverte ne sont pas mémorisés.
6. La mémoire de suspension est limitée à 800 jours (les plus anciens sont écartés).

## 2. Paramètres à valider

Questions à soumettre au professionnel (repères M1 à M9 du dossier de validation) :

| Paramètre | Règle provisoire | Qui valide | Question |
|---|---|---|---|
| `caution-tier` | Questionnaire non renseigné ou refusé : niveau « caution », confirmation avant toute séance, aucune augmentation | produit + médical | M9 |
| `acknowledgement-content` | Texte et déclenchement de la confirmation « J'ai compris, continuer » | médical | M9 |
| `restricted-progression` | Situations physiques : aucune augmentation de charge, niveau plafonné à la séance de base | sport + médical | M6 |
| `volume-cap` | Plafond de volume = séance de base (facteur 1,0) dès que le niveau n'est pas « clear » | sport + médical | M6 |
| `professional-advice-limits` | Avis professionnel : aucune haute intensité ; les consignes exactes du professionnel ne sont pas connues | médical | M4 |
| `intensity-classification` | Classification d'intensité des exercices : aucune n'est validée | sport + médical | M5 |
| `chest-blocks-training` | Symptômes thoraciques déclarés : aucun entraînement, aucune reprise | médical | M1 |
| `chest-context-policy` | Contexte « evaluated » : n'est pas une autorisation de reprendre | médical | M1/M3 |
| `recovery-after-chest` | Aucune séance de récupération proposée en cas de symptômes thoraciques | médical | M2 |
| `urgent-signal-handling` | Signal urgent : arrêt immédiat, effacement, aucune reprise | médical | M7 |
| `messages-wording` | Formulation des messages affichés | médical | M7/M8 |
| `activity-classification` | Activités annexes classées selon leur nature réelle : l'hydratation n'est pas une activité physique (jamais restreinte) ; le Kegel en est une (même interdiction qu'une séance, confirmation requise, intensité non classée donc traitée comme haute) | sport + médical | M2/M5 |

## 3. Classification d'intensité (registre `js/safety-intensity.js`)

Toutes les classifications sont `provisional`. Elles ne sont attribuées que sur preuve existante dans le code ; sinon `unknown`,
traité comme haute intensité dès qu'une restriction s'applique.

- **`low`** (appartient aux routines douces existantes) : `respiration-profonde`, `chat-vache`, `rotations-hanches`,
  `rotations-bras`, `etirement-quadriceps`, `etirement-ischios`, `etirement-pectoraux`, `etirement-epaules`, `posture-enfant`.
- **`high`** (catégorie « Cardio » du catalogue) : `burpees`, `mountain-climbers`, `star-jump`, `squat-jump`, `jumping-jacks`.
- **`moderate`** : aucun exercice (aucune donnée existante ne l'atteste).
- **`unknown`** (à classer) : `genoux-hauts`, `pompes`, `pike-pushup`, `dips-chaise`, `extension-triceps`, `elevations-laterales`,
  `squat`, `fentes`, `pont-fessier`, `mollets`, `crunch`, `superman`, `rowing-serviette`, `curl-biceps`, `tirage-elastique`,
  `gainage-dorsal`, `planche`.

Conséquence à connaître : avec ces classifications, une personne ayant déclaré un avis professionnel ne reçoit que les mouvements
doux. Classer davantage d'exercices permettrait de proposer plus, mais seulement après validation.

## 4. Comment valider un paramètre

1. Le professionnel valide (ou corrige) la règle ; la décision est consignée par écrit (dossier de validation, repères M1 à M9).
2. Dans `js/safety-policy.js` (ou `js/safety-intensity.js`), passer `status` à `'validated'` **et** renseigner `validatedBy` (qui a validé : nom et qualité) **et** `validatedOn` (date `AAAA-MM-JJ`).
3. Adapter la règle si elle change, et les tests correspondants ; mettre à jour ce document.
4. Tant qu'un élément n'a pas ces trois champs, il reste « en attente » : il est listé dans `pendingValidation` des décisions et **bloque la production** (voir §5).

Aucune validation ne doit être inscrite sans pièce écrite correspondante. Ne jamais changer `status` seul : la porte de production le refuse (§5).

## 5. Processus de validation médicale avant mise en production

La production est **bloquée** tant que des éléments sont en attente. Ce que la porte (`npm run release:gate:production`, travail CI `production-gate`) examine :

| Registre (code) | Éléments en attente aujourd'hui | À faire examiner | Qui |
|---|---|---|---|
| `SAFETY_POLICY_PARAMETERS` (`js/safety-policy.js`) | **12 paramètres** : `caution-tier`, `acknowledgement-content`, `restricted-progression`, `volume-cap`, `professional-advice-limits`, `intensity-classification`, `chest-blocks-training`, `chest-context-policy`, `recovery-after-chest`, `urgent-signal-handling`, `messages-wording`, `activity-classification` (règle exacte et question M1 à M9 : tableau du §2) | la règle provisoire, sa formulation, l'effet sur l'utilisateur | médical, sport + médical, ou produit + médical selon la colonne « Qui valide » du §2 |
| `SAFETY_INTENSITY_REGISTRY` (`js/safety-intensity.js`) | **31 classifications d'intensité** (9 « low », 5 « high », 17 « unknown » : liste complète au §3) | la classification de chaque exercice ; les « unknown » doivent être classés ou confirmés comme traités « high » | sport + médical |
| `SAFETY_ACTIVITIES` (`js/safety-policy.js`) | **2 classifications d'activités annexes** : `hydration` (non physique) et `kegel` (physique, intensité non classée) | la nature physique ou non, et l'intensité, de chaque activité | sport + médical |

**Informations de validation attendues pour chaque élément :** `status: 'validated'`, `validatedBy` (texte non vide), `validatedOn` (date `AAAA-MM-JJ`).
**Ce que vérifie la porte :** pour chaque élément des trois registres, ces trois champs. Un élément `provisional`, un `validated` sans `validatedBy`, ou sans date valide, reste en attente et la porte sort en **code 1** (production bloquée). En mode développement (`npm run release:gate`) elle liste les validations en attente et sort en code 0 : le développement n'est pas bloqué, la mise en production l'est.
**Ce que ce document et le code ne font pas :** déclarer une validation, modifier une règle, un seuil ou une classification. Ce sont des garde-fous provisoires de produit ; aucune validation médicale n'a eu lieu.

Recommandation (inchangée) : bloquer toute mise en production grand public tant que des éléments `provisional` subsistent.
