# Service Worker à générations atomiques (sous-lot 0b-5)

Objectif : une page ne doit **jamais** mélanger des ressources de deux versions de l'application, une mise à jour est **préparée en entier avant
d'être activée**, et une incohérence n'autorise **jamais** une activité physique (fail-closed). Aucune donnée de santé n'intervient dans ce
mécanisme (seulement des fichiers publics, des empreintes et des identifiants de génération).

## Fonctionnement

| Élément | Rôle |
|---|---|
| `precache-manifest.json` | **Source de vérité unique** de la liste des ressources précachées : `{ format, generation, safetyPolicyVersion, resources:[{url, hash(SHA-256)}] }`. Généré, jamais écrit à la main. |
| `sw.js` | Constantes `SW_GENERATION` et `SW_SAFETY_POLICY_VERSION` (réécrites par l'outil) ; plus aucune liste de ressources. |
| `tools/sw-manifest.js` | `--write` régénère le manifeste et les deux constantes ; `--check` vérifie toutes les relations (voir « Porte CI »). Node seul, aucune dépendance. |
| `tools/release-gate.js` | Porte **médicale** de production (voir ci-dessous). |
| `SAFETY_POLICY_VERSION` (`js/safety-policy.js`) | Version unique de la politique ; reprise par le manifeste, `sw.js` et l'identifiant de génération ; chaque composant de sécurité (`safety.js`, `safety-intensity.js`, `safety-ui.js`) enregistre la même version. |

**Génération** = `g-` + 16 premiers caractères du SHA-256 de (version de politique + liste `url\thash`). Elle change dès qu'un fichier précaché
ou la version de politique change ; `sw.js` change donc aussi, ce qui déclenche la détection de mise à jour par le navigateur.

### Préparation (install)
1. Le manifeste est téléchargé (`cache: 'reload'`) et **validé** : format, génération égale à celle de `sw.js`, version de politique égale, ressources
   de sécurité présentes, identifiant recalculé.
2. Chaque ressource est téléchargée (`cache: 'reload'`, redirections refusées), doit répondre **200** (de même origine) et avoir **exactement** l'empreinte
   du manifeste, puis est écrite dans un cache **propre à la génération** (`homefit-coach-<génération>`).
3. Le manifeste est écrit **en dernier** (marqueur de complétude) ; la génération n'existe pour les pages que si le marqueur et **toutes** ses ressources sont présents.
4. Au moindre échec (404, 500, erreur réseau, empreinte différente, ressource manquante) : **seul** le cache incomplet de cette génération est supprimé ;
   la génération précédente reste intacte et active. Une nouvelle tentative a lieu à la prochaine vérification de mise à jour.

### Activation
Jamais automatique (`skipWaiting` n'est appelé que sur le message `SKIP_WAITING` d'une **fenêtre**). La page affiche « Mise à jour disponible »
(`#update-banner`, dans le flux de la page, jamais en superposition) : « Recharger » (confirmation si une activité est en cours) ou « Plus tard ».
Avant le démarrage d'une séance, d'une routine Kegel ou du test de niveau, une mise à jour prête est appliquée (moment sûr) et la personne relance.
Une séance en cours n'est **jamais** interrompue en silence.

### Service
Le worker sert le document de sa génération active en ajoutant `?g=<génération>` aux balises `<script>` et `<link>` qui visent une ressource de cette
génération : chaque sous-ressource porte la génération de sa page, **sans état à retenir**, même après arrêt/relance du worker. Rien n'est jamais pris dans
une autre génération ; une ressource listée mais absente, ou du code hors génération, est **refusé** (jamais de repli réseau ni d'autre génération). Aucune réponse
réseau n'est écrite dans une génération. `communaute.json` (donnée) est réseau d'abord, mis en cache seulement si la réponse est un 200.

### Nettoyage
Une ancienne génération n'est supprimée que si ce n'est pas la génération active, qu'aucun onglet vivant ne l'a déclarée (message `HELLO` de la page, lue dans l'URL
de ses propres scripts) et qu'**aucune mise à jour n'est en préparation ou en attente**. Les anciennes installations (`homefit-coach-v19`, `-v20`…) sont supprimées à l'activation.

### Pause technique d'onglet
La page interroge le worker (`GET_STATE`) au chargement, avant toute activité physique et quand un autre onglet applique une mise à jour. Si la génération qui la sert est **incomplète**, ou si sa
version de politique diffère de celle de la page ou de la génération active, l'onglet entre en **pause technique** : l'activité en cours est arrêtée, la séance en pause est effacée,
les entrées physiques sont indisponibles, une fenêtre propose « Recharger l'application ». **Rien n'est enregistré** (ni motif, ni donnée de santé, ni verrou) : la pause n'existe qu'en
mémoire de l'onglet ; le rechargement sur une génération cohérente rétablit le fonctionnement, sans délai.
Côté moteur, `evaluateSafetyPolicy()` refuse **toute** action sauf l'affichage si les composants enregistrés ne sont pas tous de la version de politique (`components-inconsistent`).

## Procédure de livraison
1. Modifier le code.
2. `npm run sw:write` (régénère le manifeste et `sw.js`).
3. `npm test` et `npm run test:browser`.
4. La CI exécute `npm run sw:check` (travaux `test` et `production-gate`) et `npm run release:gate:production` (travail `production-gate`, à chaque événement).

GitHub Pages : le manifeste et `sw.js` sont servis avec le cache du CDN. Si `sw.js` est plus récent que le manifeste (propagation), la préparation échoue (génération différente)
et recommence plus tard : on ne mélange jamais.

## Porte CI

`npm run sw:check` échoue notamment si : une ressource du dépôt manque au manifeste, une entrée n'a plus de fichier, une empreinte est fausse (ressource modifiée sans régénération),
l'identifiant de génération ou les constantes de `sw.js` sont incohérents, `SAFETY_POLICY_VERSION` est absent ou différent (manifeste, `sw.js`, composants), un script de sécurité manque,
une page référence un fichier absent ou non précaché, les scripts de sécurité sont dans le désordre, une page qui démarre une activité n'embarque pas le moteur, `sw.js` redevient une seconde source de vérité.
Chaque défaut est couvert par un test de mutation (`tests/sw-ci.test.js`).

### Porte médicale de production
`npm run release:gate:production` **échoue tant qu'un paramètre de sécurité n'est pas validé** : voir « 5. Processus de validation médicale avant mise en production » dans `docs/safety-policy-provisional.md`
(12 paramètres, 31 classifications d'intensité, 2 classifications d'activités ; « validé » = `status`, `validatedBy` et `validatedOn`). Aucune validation médicale n'est simulée.
Le travail `production-gate` de `.github/workflows/test.yml` s'exécute à **chaque** événement (pull request, push sur `main`, lancement manuel), **sans condition `if` ni dépendance** : un contrôle « ignoré »
(skipped) compte comme réussi dans les règles de protection de GitHub et serait donc contournable. Il est **rouge tant qu'une validation médicale manque**. `npm test` en local ne passe pas par la porte de production.

### Protection de branche (état vérifié et action administrative)
État constaté le 2026-11-28 avec les outils disponibles (lecture seule) : la branche `main` est signalée **`protected: false`** ; les workflows actifs sont « Tests » (`.github/workflows/test.yml`) et
**`pages-build-deployment`**, le déploiement GitHub Pages **depuis une branche**, qui se déclenche par un push sur la branche de publication, **indépendamment** du workflow « Tests ». Conséquence : tant que `main` n'est
pas protégée, la porte ne peut **pas** empêcher un push sur `main` (donc un déploiement). Je n'ai pas pu lire la source de publication de Pages ni les « rulesets » : ces points sont à confirmer par un administrateur.

À configurer par un administrateur du dépôt (je ne modifie aucun réglage) :
1. GitHub → dépôt → **Settings → Rules → Rulesets → New branch ruleset** (ou **Settings → Branches → Add branch protection rule**) ciblant `main`.
2. Cocher **Require a pull request before merging** et **Require status checks to pass** ; ajouter les contrôles **`production-gate`**, `test` et `browser`
   (un contrôle n'est proposable qu'après sa première exécution : ouvrir une pull request vers `main` d'abord).
3. Cocher **Do not allow bypassing** (inclure les administrateurs) et **Restrict pushes** : sans cela un push direct contourne la porte.
4. Vérifier dans **Settings → Pages** que la source de publication est bien `main` (ou la branche protégée).
Résultat attendu : une pull request vers `main` ne peut pas être fusionnée tant que `production-gate` est rouge, c'est-à-dire tant que des validations médicales manquent ; `main`, donc le site publié, reste à l'état précédent.
Effet à connaître : tant que les validations manquent, **toute** fusion vers `main` est bloquée, correctifs techniques compris. Tant que ces réglages ne sont pas faits, la protection n'est **pas** active.

## Limites connues
- Un navigateur sans Service Worker (ou un premier chargement non contrôlé) n'a pas de marque `?g=` : la cohérence des composants est alors vérifiée par le moteur (`components-inconsistent`) ; le contrôle de génération est inactif.
- Une page ouverte avant ce sous-lot (ancien worker v20) n'a pas de déclaration `HELLO` : ses ressources déjà chargées ne changent pas ; ses navigations suivantes passent sur la nouvelle génération.
- La suppression d'un cache par le navigateur (éviction) rend la génération incomplète : l'onglet concerné entre en pause technique, le worker reconstruit sa génération active si possible.
