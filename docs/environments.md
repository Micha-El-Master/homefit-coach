# Environnements : production et test (staging)

| | Production | Test (staging) |
|---|---|---|
| Adresse | `https://micha-el-master.github.io/homefit-coach/` | `https://homefit-staging.homefit-app.workers.dev/` |
| Hébergement | GitHub Pages, publié depuis `main` | Cloudflare (site statique), publié depuis la branche `staging` |
| Collecteur Analytics | `homefit-analytics` (base D1 `homefit-analytics`) | `homefit-analytics-staging` (base D1 `homefit-analytics-staging`) |
| Repère à l'écran | aucun | bandeau « Version de test », titre préfixé `[Test]` |
| Indexation | normale | jamais indexé (`X-Robots-Tag: noindex, nofollow`) |
| Données de l'utilisateur | stockées dans son navigateur | stockées dans son navigateur, **autre adresse donc autre espace** : rien n'est partagé avec la production |

Les deux environnements exécutent exactement le même code ; seule la configuration d'environnement (`APP_ENVIRONMENTS` dans `js/analytics.js`) change.

## Règles

- **Jamais de fuite vers la production.** Chaque adresse publique a SON collecteur. Une adresse inconnue (copie, nouveau domaine, aperçu) n'a **aucun** collecteur : Analytics y est indisponible. Un poste de développement (`localhost`) n'en a aucun non plus par défaut. Testé (`tests/analytics.test.js`, `tests/browser/environment.spec.js`).
- **Analytics reste refusé par défaut** dans tous les environnements : rien n'est envoyé sans l'accord explicite d'un adulte.
- **Si l'adresse de production change** (domaine personnalisé), il faut ajouter la nouvelle adresse dans `APP_ENVIRONMENTS` **avant** de basculer, sinon Analytics devient silencieusement indisponible (sûr, mais à corriger) ; la même adresse doit être l'origine autorisée (`ALLOWED_ORIGIN`) du collecteur correspondant (dépôt privé).

## Flux de travail

1. Une modification est développée sur une branche et testée par la CI (`test`, `browser`).
2. **Essai sur téléphone :** la branche est poussée sur `staging` (`git push origin ma-branche:staging`). Cloudflare construit et publie le site de test en quelques minutes (`npm run build:site`, puis `npx wrangler deploy`).
3. Si l'essai est bon, la modification est fusionnée dans `main` par pull request (protégée : `test` et `browser` obligatoires), ce qui publie la production.

## Construire le site de test à la main

`npm run build:site` produit `dist/` avec **uniquement** les fichiers publics (manifeste de précache, Service Worker, données dynamiques) et le fichier `_headers`. Il refuse de construire si le manifeste de précache n'est pas à jour (`npm run sw:write`).

`wrangler.jsonc` sert les fichiers **sous leur nom exact** (`html_handling: "none"`) : sans cela Cloudflare redirigerait `/workout.html` vers `/workout`, que le Service Worker refuse de précacher. Vérifié avec le moteur local de Cloudflare (`wrangler dev`) : toutes les pages répondent 200 sans redirection et le Service Worker installe les 113 ressources.

## Ce que ce dispositif ne fait pas encore

- La production se publie encore directement depuis `main`, **sans** approbation séparée (la porte `production-gate` est verte depuis la validation du propriétaire du 2026-12-01 ; elle n’est pas un contrôle obligatoire de la protection de `main`). L'étape suivante prévue : publier la production seulement depuis une version étiquetée et validée (environnement « production » avec approbation obligatoire et porte `production-gate` verte, c'est-à-dire les 45 validations médicales).
- Le déploiement du site de test est déclenché par un push sur `staging`, pas automatiquement par chaque pull request.
