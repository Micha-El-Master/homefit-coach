# Politique de sécurité de HomeFit : règles, fondement et supervision professionnelle

**Fondement.** Les règles de sécurité de HomeFit s'appuient sur les recommandations d'institutions internationales de médecine du
sport et de santé publique : le **Collège américain de médecine du sport (ACSM)**, l'**Organisation mondiale de la santé (OMS, 2020)**,
le questionnaire de dépistage **PAR-Q+ / ePARmed-X+ (2025)** et le **Compendium of Physical Activities (2024)** pour l'intensité des
exercices. Elles ont été arrêtées par le propriétaire de l'application (décision de produit du **2026-12-01**), 56 éléments sur 56, d'après le
dossier de validation correspondant.

**Ce que cela signifie, et ne signifie pas.** Les règles *s'appuient sur* ces références ; les institutions citées n'ont ni validé, ni
approuvé, ni certifié l'application. Cette politique **n'a pas encore été relue par un professionnel de santé ni du sport** : cette
supervision est prévue, ses champs existent dans le code (`professionalReview`) et sont en attente. L'application fonctionne normalement
pendant ce temps. Rien ici n'est une recommandation médicale individuelle, un diagnostic ou une garantie.

HomeFit ne diagnostique rien, ne déduit jamais qu'une personne est médicalement apte, n'invente aucun délai de reprise, aucune
limite de fréquence cardiaque ni de volume médicale, et n'affiche aucun numéro d'urgence (formulation : « services d'urgence
locaux »). Aucune IA ne prend de décision de sécurité.

Où vit la politique :

- `js/safety-policy.js` : les décisions (fonction pure `evaluateSafetyPolicy(profil, contexte)`), les paramètres
  (`SAFETY_POLICY_PARAMETERS`) et les messages (`SAFETY_POLICY_MESSAGES`) ;
- `js/safety-intensity.js` : la classification d'intensité des exercices (données seules) ;
- `js/safety.js` : le filtre d'exercices (`enforceSafeExercises`), les signaux « Douleur ou malaise » et les champs de validation communs ;
- `js/safety-ui.js` : l'affichage seul (messages, confirmation avant la première séance).

Chaque résultat de `evaluateSafetyPolicy` liste dans `pendingValidation` les paramètres influents dont la validation manque (aucun aujourd'hui)
et dans `pendingReview` ceux dont la supervision professionnelle est encore attendue. Les tests (`tests/safety-policy.test.js`) échouent si
un paramètre cité n'est pas déclaré, et si ce document n'est plus synchronisé avec le code.

## 1. Règles appliquées

| Situation de l'utilisateur | Niveau | Effet |
|---|---|---|
| Questionnaire jamais renseigné, ou refus de répondre | `caution` | Confirmation de compréhension avant la première séance ; aucune augmentation (niveau, progression, phase 2, « trop facile », ressenti « facile », série ou finisher en plus, défis à charge croissante) ; **intensité maximale « modérée »** : aucun exercice pliométrique ni à fort impact (échauffement et étirements compris) |
| « Aucune de ces situations » | `clear` | Moteur sportif historique, inchangé |
| Situations physiques (genoux, dos, épaules, équilibre, mobilité) | `restricted` | Filtre d'exercices existant, restrictions cumulatives, aucune augmentation |
| Avis professionnel recommandé | `restricted` | Idem, et **intensité maximale « faible »** (moins de 3 METs) : tout exercice non classé compte comme haute intensité |
| Symptômes thoraciques déclarés (quel que soit le contexte, y compris `evaluated`) | `blocked` | Aucun entraînement, aucune reprise, aucune récupération proposée, aucun défi d'effort, aucune adaptation |
| Plusieurs situations | le plus restrictif | Les restrictions s'additionnent ; aucune ne peut en annuler une autre |
| Signal urgent en séance | (action) | Arrêt immédiat, effacement immédiat de la séance en pause, aucune reprise, aucun détail médical conservé |

Une donnée absente, inconnue ou mal formée n'est jamais lue comme « aucune situation » et n'autorise jamais rien implicitement.

**Confirmation de compréhension (règle A2).** Le texte est inchangé. Elle est redemandée à la réinitialisation de la progression et après plus de
30 jours sans activité (séance, Kegel ou récupération ; à défaut, depuis la date de la confirmation). La date étant connue du stockage et
non du moteur (pur), c'est `expireStaleSafetyAcknowledgement()` (`js/storage.js`) qui efface la confirmation périmée au chargement de chaque page.

**Signaux urgents (règle A10).** Cinq signaux déclenchent l'arrêt immédiat sans reprise : douleur dans la poitrine, grande difficulté à respirer,
malaise sévère, **vertige ou étourdissement** et **essoufflement important**. « Douleur » et « Malaise ou nausée » arrêtent aussi l'activité,
sans être classés urgents.

**Messages (règle A11).** Le message sur les symptômes thoraciques commence par l'ordre d'arrêt immédiat (« Arrête immédiatement toute activité
physique et repose-toi. »), avant la recommandation de consulter un professionnel de santé.

### Activités annexes (classées selon leur nature réelle)

| Activité | Nature | Effet de la politique |
|---|---|---|
| Hydratation (suivi et défi d'eau) | non physique (< 1,5 MET) | jamais restreinte, même si l'entraînement est bloqué |
| Kegel (routine et défi de 21 jours) | **activité physique, intensité `low`** (~1,5–1,8 METs) | mêmes garde-fous qu'une séance : fermée si l'entraînement est bloqué, confirmation de compréhension requise sous « caution » ; accessible sous les plafonds « faible » et « modérée » ; consigne : respiration fluide et relâchement complet entre les contractions |
| Rappels de séance et agenda de séances | incitation à s'entraîner | aucun rappel et aucun agenda quand l'entraînement n'est pas autorisé |
| Test de niveau | activité physique | mêmes garde-fous qu'une séance, réévalués à chaque étape |
| Conseil du coach, bilan de la semaine | incitation à s'entraîner | aucun conseil de reprise, de rattrapage ou d'objectif quand l'entraînement n'est pas autorisé |
| Nutrition (menus, courses), bibliothèque d'exercices, communauté, partage | non physiques (information) | hors politique |
| Jeûne communautaire | non physique, mais question médicale distincte | la participation reste possible ; **aucune règle propre au jeûne n'existe dans le moteur** : la récupération proposée un jour de jeûne passe par la même politique qu'une séance (fermée si l'entraînement est bloqué), et les textes de veille, de reprise, le calendrier et l'agenda du jeûne n'annoncent aucune séance ni récupération quand l'entraînement n'est pas autorisé |
| Défis (enregistrement) | selon l'activité du défi | `logChallenge()` réévalue la politique elle-même (appel direct inclus) : un défi physique refusé n'enregistre rien, l'hydratation continue ; politique illisible ou absente = rien n'est enregistré |
| Signal « Douleur ou malaise » | sécurité | un seul dispositif (`openSafetySignalDialog`, signaux de `safety.js`) pour la séance et la routine Kegel : arrêt immédiat, rien d'écrit durablement, aucune reprise après un arrêt, réévaluation avant toute reprise ou nouvelle activité |

Pour un utilisateur dont l'entraînement est bloqué, aucune séance « manquée » n'est affichée (⏸️ à la place de ❌ et 🔁) et un défi
suspendu n'est ni une réussite ni un échec.

**Série (règle de produit).** Les jours où l'entraînement est interdit sont mémorisés (dates seules, jamais le motif) dans `hfc_safety_suspension`. Un jour suspendu sans séance n'est ni une séance ni un jour manqué (pas de dette, pas de rattrapage) ; une semaine non atteinte qui contient un jour suspendu est neutre : elle ne casse pas la série et n'y ajoute rien (aucune séance fictive, aucune récompense). Une semaine réellement réussie compte normalement. Sans donnée de suspension, la série est calculée exactement comme avant. Limite : cette mémoire n'est pas incluse dans l'export des données.

**Moteur absent ou en erreur (fail-closed).** Si `evaluateSafetyPolicy` n'est pas chargé ou lève une erreur, aucune activité physique n'est autorisée : séances, récupération, adaptations, hausses de charge, nouveau programme, défis (démarrage, enregistrement, archivage), agenda, rappels et textes d'incitation sont refusés ou neutres, et les portes d'entrée (`data-physical-entry`) sont affichées comme indisponibles.

### Sujets non traités par cette politique

1. Supervision par un professionnel de santé et par un professionnel du sport des 56 éléments (champs `professionalReview`, en attente).
2. Compatibilité du jeûne communautaire avec les situations déclarées, limite d'âge et règles pour les personnes de 65 ans et plus (dispositions complémentaires du dossier de validation, non implémentées).
3. Un agenda (.ics) déjà téléchargé avant une suspension ne peut pas être révoqué.
4. Les jours de suspension où l'application n'a jamais été ouverte ne sont pas mémorisés.
5. La mémoire de suspension est limitée à 800 jours (les plus anciens sont écartés).

## 2. Les 18 règles de la politique

Chaque règle porte sa décision du dossier du 2026-12-01 (`confirmed` = confirmée, `modified` = modifiée), son fondement (`validationBasis`)
et la supervision professionnelle attendue (colonne « Supervision attendue »).

| Paramètre | Décision | Règle | Supervision attendue | Repère |
|---|---|---|---|---|
| `caution-tier` | modifiée | Questionnaire non renseigné ou refusé : niveau « caution », confirmation avant toute séance, aucune augmentation, intensité maximale « modérée » | santé | M9 |
| `acknowledgement-content` | modifiée | Texte inchangé de la confirmation « J'ai compris, continuer », redemandée à la réinitialisation et après plus de 30 jours sans activité | santé | M9 |
| `restricted-progression` | confirmée | Situations physiques : aucune augmentation de charge, niveau plafonné à la séance de base | sport + santé | M6 |
| `volume-cap` | confirmée | Plafond de volume = séance de base (facteur 1,0) dès que le niveau n'est pas « clear » | sport + santé | M6 |
| `professional-advice-limits` | confirmée | Avis professionnel : aucune intensité supérieure à « faible » (moins de 3 METs) | santé | M4 |
| `intensity-classification` | confirmée | Classification d'intensité des exercices, fondée sur les METs du Compendium 2024 (voir §3) | sport + santé | M5 |
| `chest-blocks-training` | confirmée | Symptômes thoraciques déclarés : aucun entraînement, aucune reprise | santé | M1 |
| `chest-context-policy` | confirmée | Contexte « déjà évalués » : n'autorise pas la reprise tant que le questionnaire n'est pas mis à jour après un accord médical | santé | M1/M3 |
| `recovery-after-chest` | confirmée | Aucune séance de récupération proposée en cas de symptômes thoraciques | santé | M2 |
| `urgent-signal-handling` | modifiée | Signal urgent : arrêt immédiat, effacement, aucune reprise ; vertige et essoufflement important rangés parmi les signaux urgents | santé | M7 |
| `messages-wording` | modifiée | Formulation des messages ; ordre d'arrêt immédiat en tête du message sur les symptômes thoraciques | santé | M7/M8 |
| `activity-classification` | modifiée | Hydratation non physique (jamais restreinte) ; Kegel physique, d'intensité « faible » | sport + santé | M2/M5 |
| `minor-warmup-stretch-only` | modifiée | Moins de 18 ans (selon la naissance saisie) : seuls échauffement (dont « genoux hauts » et « jumping jacks », exceptions nominatives) et étirements ; ni séance, ni défi, ni jeûne, ni statistiques. Naissance non renseignée : traitée comme adulte | sport + santé | lot 2 (âge) |
| `senior-moderate-cap` | modifiée | De 65 à 74 ans : intensité « modérée » au plus | sport + santé | lot 2 (âge) |
| `elder-low-cap` | modifiée | À partir de 75 ans : intensité « faible » au plus | sport + santé | lot 2 (âge) |
| `age-balance-block` | modifiée | Exercices d'équilibre (toujours près d'un appui) : 2 par séance de 65 à 74 ans, 3 dès 75 ans ; écartés si la précaution « équilibre » est déclarée ; jamais dans la récupération | sport + santé | lot 2 (âge) |
| `fasting-effort-limits` | confirmée | Jeûne > 24 h : intensité « faible » ; jeûne de 4 à 14 jours : « faible » aussi les 2 premiers jours de reprise ; avis professionnel : aucun effort pendant le jeûne | santé | dossier : jeûne |
| `fasting-medical-follow-up` | confirmée | Jeûne > 3 jours : message recommandant un suivi médical | santé | dossier : jeûne |

## 3. Classification d'intensité (registre `js/safety-intensity.js`)

Seuils (ACSM, Compendium of Physical Activities 2024) : **faible** < 3,0 METs ; **modérée** 3,0 à 5,9 METs ; **élevée** ≥ 6,0 METs. Chaque exercice
porte, dans le registre, sa plage de METs et son raisonnement. Un exercice absent du registre (`unknown`) est traité comme haute intensité dès qu'une
restriction s'applique : tout exercice ajouté au catalogue doit être classé avant d'être proposé (un test le vérifie).

- **`low`** (17) : `appui-une-jambe`, `marche-talon-pointe`, `transfert-poids`, `leve-genou-appui`, `assis-debout-lent` (équilibre, ajoutés au lot 2, METs estimés), `respiration-profonde`, `chat-vache`, `rotations-hanches`, `rotations-bras`, `etirement-quadriceps`, `etirement-ischios`,
  `etirement-pectoraux`, `etirement-epaules`, `posture-enfant`, `elevations-laterales`, `pont-fessier`, `mollets`.
- **`moderate`** (12) : `pompes`, `dips-chaise`, `extension-triceps`, `squat`, `fentes`, `crunch`, `planche`, `superman`, `rowing-serviette`,
  `curl-biceps`, `tirage-elastique`, `gainage-dorsal`.
- **`high`** (7) : `burpees`, `mountain-climbers`, `star-jump`, `squat-jump`, `jumping-jacks`, `genoux-hauts`, `pike-pushup`.
- **`unknown`** : aucun exercice du catalogue.

Conséquences à connaître : sous « caution » (plafond modérée), les 7 exercices « élevée » sont écartés ou remplacés par une alternative déjà documentée ;
avec un avis professionnel (plafond faible), seuls les 17 exercices « faible » sont proposés, échauffement et étirements compris.

## 4. Fondement, validation et supervision professionnelle

Deux niveaux distincts, tous deux consignés dans le code :

1. **Validation du propriétaire (faite, bloquante si absente).** Chaque paramètre, chaque classification et chaque classement d'activité porte
   `status: 'validated'`, `validatedBy` (qui), `validatedOn` (quand : `2026-12-01`), `validatorRole: 'owner'` et `validationBasis` (les
   référentiels : ACSM, OMS, PAR-Q+ / ePARmed-X+, Compendium 2024). C'est une décision de produit interne appuyée sur ces références ; elle n'est
   jamais présentée comme l'avis d'un professionnel.
2. **Supervision professionnelle (à venir, visible, non bloquante).** `professionalReview` réserve, pour chaque élément, la place d'un professionnel
   de **santé** et/ou du **sport** selon la colonne « Supervision attendue ». Un professionnel y inscrit `status: 'validated'`, `by` (nom, qualité,
   numéro d'inscription professionnel) et `on` (date), puis le rôle de l'élément passe à `validatorRole: 'professional'` s'il le valide seul.
   **Aucune supervision professionnelle ne doit être inscrite sans pièce écrite du professionnel.** Tant qu'elle manque, l'élément reste « en attente
   de supervision » : le rapport l'affiche toujours, la production n'est pas bloquée.

Pour corriger ou confirmer une règle après supervision : adapter la règle et ses tests dans `js/safety-policy.js` ou `js/safety-intensity.js`, renseigner
la supervision, mettre à jour ce document. La modification d'une règle de sécurité passe toujours par une pull request testée.

## 5. Porte de production

`npm run release:gate:production` (travail CI `production-gate`) **échoue (code 1)** si un élément des trois registres ne porte pas
`status: 'validated'`, `validatedBy`, `validatedOn` (date `AAAA-MM-JJ`), `validatorRole` (`owner` ou `professional`) et `validationBasis`. Elle
ne valide rien elle-même et ne simule aucune validation.

| Registre (code) | Éléments | Validés par |
|---|---|---|
| `SAFETY_POLICY_PARAMETERS` (`js/safety-policy.js`) | **18 paramètres** (§2) | le propriétaire : 18 |
| `SAFETY_INTENSITY_REGISTRY` (`js/safety-intensity.js`) | **36 classifications** d'intensité (§3) | le propriétaire : 36 |
| `SAFETY_ACTIVITIES` (`js/safety-policy.js`) | **2 classifications** d'activités annexes (`hydration`, `kegel`) | le propriétaire : 2 |

**56 éléments** au total. À chaque exécution, le rapport dit **qui** a validé (propriétaire ou professionnel) et combien de supervisions
professionnelles (santé, sport) restent en attente, par exemple :

```
Validés : 56/56 (par le propriétaire : 56 ; par un professionnel : 0).
Supervision professionnelle (non bloquante) : santé 0 faite(s) / 56 en attente, sport 0 faite(s) / 46 en attente.
```

La supervision ne bloque pas la production : l'application fonctionne normalement pendant que les professionnels relisent. Ce qui bloque, c'est
une validation manquante ou incomplète (un seul champ manquant suffit).
