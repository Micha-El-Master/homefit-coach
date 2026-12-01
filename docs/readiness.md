# HomeFit Readiness : check-in matinal et score de préparation (HRS)

Fonctionnalité **facultative** qui aide à répondre à : « dans quel état suis-je aujourd'hui, et quelle séance est la plus adaptée ? ».
Tout est **local** (aucun serveur, aucun compte, aucune IA) et fonctionne **hors ligne**.

> **Statut : pondérations et seuils provisoires.** Ce sont des heuristiques de produit, **pas des seuils médicaux** et **non validés** par un professionnel de santé ou du sport.
> HomeFit ne diagnostique rien : le score ne dit rien de la santé. Il n'a aucun effet sur les 12 paramètres, les 31 classifications d'intensité et les 2 classifications d'activités
> validées par le propriétaire d’après les référentiels internationaux, avec une supervision professionnelle encore en attente (voir `docs/safety-policy-provisional.md`).

## Parcours
1. L'accueil affiche une carte **Check-in matinal** (invitation, « Faire mon check-in » ou « Passer pour aujourd'hui »).
2. `checkin.html` : quatre questions, échelle de 1 à 5, enregistrées **à chaque réponse** (modifiables, refaisables, « Recommencer »).
3. Dès les quatre réponses : score **HRS 0 à 100**, niveau, explication, orientation et accès à la séance.
4. `workout.html` applique l'adaptation du jour (bandeau explicatif + « Faire la séance habituelle »).

États de la carte (`data-state`) : `none` (invitation), `skipped` (passé, ton neutre), `incomplete` (à terminer), `done` (bonne préparation), `adapted` (séance modérée ou légère), `recovery` (récupération prioritaire).
La carte et le check-in **n'existent pas** quand la politique de sécurité n'autorise pas l'entraînement (ou ne peut pas être évaluée) : aucune séance à adapter, aucune incitation.

## Calcul du score (`js/readiness.js`, moteur pur)
Chaque réponse (1 à 5) est normalisée entre 0 (défavorable) et 1 (favorable) :

| Indicateur | Poids | Sens | Normalisation |
|---|---:|---|---|
| Sommeil | 30 | plus haut = mieux | `(v − 1) / 4` |
| Énergie | 30 | plus haut = mieux | `(v − 1) / 4` |
| Courbatures | 20 | plus haut = moins bien | `(5 − v) / 4` |
| Stress | 20 | plus haut = moins bien | `(5 − v) / 4` |

`HRS = round( Σ poids × normalisé )`, donc toujours un entier de 0 à 100. Déterministe, testable, indépendant de l'interface.
**Un check-in incomplet ne produit aucun score** (état `incomplete`) : aucune réponse manquante n'est inventée ni moyennée. Une réponse hors échelle (0, 6, décimal, texte…) est ignorée, jamais corrigée.

| Score | Niveau | Orientation | Adaptation (mécanisme existant) |
|---|---|---|---|
| 80 à 100 | Bonne préparation | Séance habituelle | aucune : séance du moteur inchangée |
| 60 à 79 | Préparation modérée | Séance modérée | `reduce-sets` : une série en moins par exercice (jamais moins de 1) |
| 40 à 59 | Préparation basse | Séance légère | `light` : une série en moins et repos de 30 s au plus |
| 0 à 39 | Récupération prioritaire | Récupération ou repos | séance de récupération existante proposée par défaut (ou repos) |

L'explication (`explainReadiness`) liste, pour chaque indicateur, la réponse et ses points (« Sommeil : bien (4/5) → 23 points sur 30 »), puis ce qui pèse (réponses défavorables) et ce qui aide.

## Adaptation de la séance : un seul moteur
- Aucun second moteur de décision, aucun nouvel exercice : `applyReadinessAdaptation` appelle **`applyCoachAdaptation`** (mêmes garde-fous : politique `coach-adapt`, filtre d'exercices) et la récupération est la séance de récupération existante.
- Sans check-in complet (absent, incomplet, passé) : **comportement normal du moteur**, sans pénalité ni dégradation.
- L'adaptation est **traçable** : `plan.trace` (score, raison) et le bandeau de `workout.html`. « Faire la séance habituelle » la désactive pour la journée.
- Un choix explicite (séance choisie dans l'URL, adaptation du coach, jour de jeûne) l'emporte sur Readiness ; une récupération n'est jamais réduite davantage.

## Priorité de la sécurité
Ordre : 1. sécurité (`evaluateSafetyPolicy`) ; 2. exercices disponibles et compatibles ; 3. Readiness ; 4. progression et préférences.
`readiness.js` ne contient **aucune règle de sécurité** (un test le vérifie) : il interroge `isTrainingAuthorizedNow()`. Politique bloquante, moteur absent ou en erreur, composants incohérents :
`plan.available = false`, aucune adaptation, aucune récupération proposée, carte et check-in masqués, séance fermée, **quel que soit le score**.
Les restrictions existantes (genoux, dos, épaules, avis professionnel, symptômes thoraciques, plafond d'intensité) s'appliquent à la séance adaptée.

## Données (`hfc_readiness`, `hfc_readiness_history`)
Check-in du jour : `{ date, answers:{ sleep, energy, soreness, stress }, skipped }`, réponses = entiers 1 à 5 **uniquement**. Pas de donnée médicale, pas de symptôme, jamais envoyé. L'historique des check-ins complets est décrit plus bas.
Un check-in d'un autre jour est supprimé à la lecture. Exporté (`readiness`, `null` s'il n'y en a pas), restauré à l'import ou à la restauration locale : **la journée la plus récente l'emporte, et à date égale le check-in de l'appareil est conservé**.
Import strict : tout autre forme est refusée (« Check-in matinal invalide ») avant toute écriture. Effacé par « réinitialiser la progression » et « tout effacer ».

## Historique (`checkin-history.html`)
Chaque check-in **complet** ajoute le jour à un historique **local** (`hfc_readiness_history`) : `{ date, answers }` uniquement (quatre réponses de 1 à 5). Le score et le niveau sont **recalculés à l'affichage**, jamais stockés.
Un check-in incomplet ou passé n'ajoute rien ; modifier le check-in du jour remplace l'entrée (pas de doublon) ; « Recommencer » la retire. **90 jours au plus** (les plus récents).
La page affiche : nombre de check-ins, score moyen, meilleur et plus bas, **tendance** (moyenne des 7 derniers check-ins contre les 7 précédents : hausse ou baisse à partir de 5 points, au moins 3 check-ins dans chaque groupe, sinon « pas encore assez de check-ins »),
courbe SVG avec alternative textuelle, moyennes par indicateur sur les 14 derniers check-ins (et l'indicateur qui pèse le plus s'il est nettement défavorable), liste datée, et une **comparaison descriptive** avec les séances (moyennes des jours avec et sans séance, seulement avec au moins 3 jours dans chaque groupe, jamais présentée comme une cause).
« Effacer mon historique Readiness » (avec confirmation) supprime l'historique de l'appareil.
Export : champ `readinessHistory` ; import et restauration : **union des jours, l'appareil l'emporte à date égale**, 90 jours au plus, liste strictement validée (sinon « Historique Readiness invalide », aucune écriture). Rien n'est envoyé nulle part ; l'historique n'a aucune valeur médicale.
La page d'historique reste consultable quand l'entraînement est suspendu, sans aucune incitation ni invitation au check-in.

## Provisoire / à valider
- Pondérations 30/30/20/20, seuils 80/60/40, correspondance niveau → adaptation : décisions de produit, à réviser avec des retours d'usage et, si besoin, un avis qualifié.
- Seuil de tendance (5 points), fenêtres (7 et 14 check-ins) et minimums (3 check-ins ; 3 jours avec et sans séance) : repères de produit, non médicaux.
- Rien de ce document n'est une validation médicale.
