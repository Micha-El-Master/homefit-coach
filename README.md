# HomeFit Coach

Application web (HTML / CSS / JavaScript, sans serveur) pour suivre un programme de remise en forme de 12 semaines à la maison : séances guidées avec minuteur, fiches d'exercices, suivi de progression, série hebdomadaire, nutrition et routine Kegel. Installable comme application mobile (PWA). Les données restent dans le navigateur (LocalStorage).

## Fonctionnalités

- Programme de 12 semaines avec progression (semaines allégées), variantes selon l'objectif et le matériel disponible ; à la fin : phase 2, mode entretien ou nouveau cycle
- Jours d'entraînement au choix, rattrapage automatique des séances manquées, série hebdomadaire
- Séance guidée : minuteurs, répétitions réelles, échauffement et étirements, coach vocal, reprise après pause
- Séance de récupération (jours de repos), défis personnels (pompes, gainage, squats, Kegel, hydratation)
- Bibliothèque d'exercices avec photos, bilan de la semaine, coach à règles (10 situations, conseil selon tes données)
- Nutrition : besoins, menus sur 7 jours (classique, végétarien, sans lactose), eau, liste de courses ; routine Kegel
- Rappels via un fichier agenda (.ics), transfert des données entre appareils (code ou fichier), rappel de sauvegarde
- Communauté WhatsApp : lien de cohorte (`?cohorte=AAAA-MM-JJ`), annonces via `communaute.json`, défis synchronisés, cartes « Statut WhatsApp » (image 9:16 : bilan, séance, succès, progression ; 3 thèmes, prénom et photo de fond en option)
- Jeûne communautaire (3 jours par mois, en général mer.-ven.) : calendrier du mois, jeûnes annoncés via `communaute.json` (`fasts`) ou ajoutés à la main, séances remplacées par de la récupération douce, reprise progressive (60 % du volume puis +10 % par jour, sur environ la moitié de la durée du jeûne, au moins 2 jours), séances dispensées sans pénaliser la série
- Test de niveau de départ (niveau 1 à 10) : 3 épreuves courtes et sous-maximales (8 squats, 5 pompes sur les genoux, 20 s de gainage au plus), chacune peut être arrêtée ou ignorée ; le niveau règle le volume des séances et la courbe des 12 semaines
- Précautions de sécurité : limitations déclarées (genoux, dos, épaules, équilibre, mobilité, symptômes thoraciques, avis professionnel), avertissements dans les séances, bouton « Douleur ou malaise » pendant la séance (met en pause, arrête la séance, et renvoie vers une aide médicale pour les signes d'alerte ; rien n'est enregistré), exercices incompatibles remplacés par une alternative, séance complétée par des mouvements doux (jamais vide ; au moins 3 exercices lorsque c'est possible, sinon un message invite à demander l'avis d'un professionnel)
- Protection des données : import validé avec aperçu et limites de taille, copie de sécurité locale avant tout remplacement, restauration de cette copie, réinitialisation de la progression avec retour arrière en cas d'échec
- Hors-ligne (PWA), thème automatique, taille de texte réglable, animations réductibles, page À propos

## Lancer en local

```bash
node serve.js   # puis ouvrir http://localhost:4173
```

## Crédits

- Photos d'exercices : [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (licence Unlicense, domaine public).
- Illustrations des échauffements et étirements sans photo libre correspondante (montées de genoux, jumping jacks, rotations des hanches, étirements des cuisses, de l'arrière de la cuisse et des pectoraux) : dessins originaux de l'application, en deux positions (`DRAWN_EXERCISES` dans `js/illustrations.js`).
- Photos des burpees : Taco Fleur, [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:Burpee), licence [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr), redimensionnées.

## Tests

```bash
npm test              # alias complet des tests unitaires actuels
npm run test:unit     # logique métier : plan de semaine, série, progression, matériel, transfert, agenda
npm run test:browser  # parcours navigateur sur les résolutions 320, 375, 390 et 430 px
npm run test:baseline # tests unitaires puis tests navigateur
```

Les tests tournent aussi à chaque `push` via GitHub Actions.

## Tests navigateur reproductibles

Les tests Playwright utilisent le serveur local intégré et vérifient :

- le parcours sans profil ;
- la création d’un profil ;
- les pages essentielles avec profil ;
- l’absence d’erreurs JavaScript ;
- la largeur des écrans mobiles.

Première installation :

```bash
npm install
npx playwright install chromium
npm run test:browser
```

La matrice couvre les largeurs suivantes :

- 320 px — petit téléphone
- 375 px — téléphone courant
- 390 px — téléphone moderne
- 430 px — grand téléphone

## Livraison et Service Worker (génération atomique)

Après toute modification d'une page, d'un script, d'un style, d'une icône ou d'une image : `npm run sw:write` (régénère `precache-manifest.json` et les constantes de `sw.js`), puis `npm test` et `npm run test:browser`.
La CI vérifie la cohérence (`npm run sw:check`) et bloque la production tant que des validations médicales sont en attente (`npm run release:gate:production`). Détails : `docs/service-worker-generations.md`.

## Readiness (check-in matinal)

Check-in facultatif de quatre indicateurs (sommeil, énergie, courbatures, stress) → score HRS 0 à 100 → séance du jour adaptée via les mécanismes existants, toujours sous la priorité de la politique de sécurité. Détails et statut provisoire des pondérations : `docs/readiness.md`.

## Statistiques d'utilisation (facultatif)

Client Analytics minimal, **refusé par défaut** : aucun envoi sans l'accord explicite d'un adulte (Réglages). Collecteur privé (Cloudflare Worker + D1, dépôt séparé). Détails et contrat : [docs/analytics.md](docs/analytics.md).

## Préparation avant un exercice minuté

Avant tout exercice sous minuteur (maintiens, **échauffements**, **étirements**, récupération), l'écran de séance laisse le temps de se mettre en position : compte à rebours « Préparation » de **5 secondes par défaut** (bips à 3, 2, 1 puis « Go » et vibration), bouton « Commencer maintenant », annonce vocale pendant la préparation. Réglable dans Réglages → Entraînement : aucune, 3, 5, 10 secondes ou **manuelle** (le minuteur attend « Je suis en position »). Rien n'est compté pendant la préparation ; la pause « Douleur ou malaise » l'arrête comme le reste, et une séance rechargée reprend la préparation ou le maintien là où elle était. Kegel et le test de niveau ne sont pas concernés.

## Environnements

Production (GitHub Pages) et test (Cloudflare, bandeau « Version de test », collecteur séparé) : [docs/environments.md](docs/environments.md). `npm run build:site` construit le site de test (`dist/`).
