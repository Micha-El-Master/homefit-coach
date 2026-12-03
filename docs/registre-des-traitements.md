# Registre des activités de traitement — HomeFit Coach

**Statut : brouillon de travail**, rédigé d'après le fonctionnement réel de l'application au 2026-12-02. Ce n'est ni un avis juridique ni une attestation de conformité : à faire relire par un professionnel du droit des données avant de s'y référer officiellement. Les champs « à renseigner » ne doivent jamais être remplis par supposition.

Cadre de référence : RGPD (UE) 2016/679, art. 30 (registre), art. 13 (information), art. 32 (sécurité) ; directive ePrivacy (stockage local).
Politique destinée aux utilisateurs : page `confidentialite.html` de l'application.

## 1. Responsable du traitement

| Champ | Valeur |
|---|---|
| Responsable | **à renseigner** (personne ou structure qui édite HomeFit Coach) |
| Contact | **à renseigner** (adresse e-mail dédiée prévue ; la migration du domaine et de l'adresse n'est pas faite) |
| Délégué à la protection des données | non désigné (à confirmer avec un juriste selon la structure retenue) |
| Autorité de contrôle compétente | à déterminer selon le pays d'établissement du responsable (en France : CNIL) |

## 2. Principe d'architecture

Les données de l'utilisateur (profil, date de naissance, questionnaire de santé, séances…) sont enregistrées **uniquement dans le stockage local de son navigateur**. Le responsable n'y a aucun accès. Les traitements 1 et 2 ci-dessous sont donc documentés par transparence, mais ne donnent lieu à aucune réception de données par le responsable. Seul le traitement 3 (statistiques facultatives) envoie des données à un serveur.

## 3. Activités de traitement

### T1 — Fonctionnement de l'application (local)

| | |
|---|---|
| Finalité | Fournir les séances, le suivi, la nutrition, le jeûne communautaire, les rappels |
| Personnes concernées | Utilisateurs de l'application |
| Données | Prénom, objectif, niveau, jours et matériel, poids / taille / âge / sexe (facultatifs), séances, check-ins (90 jours), défis, réglages |
| Où | Navigateur de l'utilisateur (stockage local) ; aucun envoi |
| Destinataires | Aucun |
| Base juridique | Fourniture du service demandé par l'utilisateur (le traitement a lieu sur son appareil) |
| Conservation | Jusqu'à l'effacement par l'utilisateur (Réglages) ou la suppression des données du navigateur |
| Mesures | Aucune donnée transmise ; export / import validés ; sauvegarde locale avant effacement |

### T2 — Adaptation à l'âge et sécurité (local)

| | |
|---|---|
| Finalité | Écarter les exercices inadaptés : tranches d'âge (moins de 18 ans, 65–74 ans, 75 ans et plus), questionnaire de précautions physiques, signaux d'arrêt |
| Données | **Date de naissance** ; **données de santé déclarées** (limitations, symptômes thoraciques, avis professionnel, contexte), signaux d'arrêt en séance |
| Catégorie particulière | Oui pour les données de santé (art. 9) : voir point de vigilance P1 |
| Où | Stockage local ; **jamais** transmises, **jamais** incluses dans les statistiques |
| Destinataires | Aucun |
| Base juridique | À qualifier avec un juriste (voir P1) ; l'utilisateur renseigne volontairement, chaque réponse est facultative (« je préfère ne pas répondre ») |
| Conservation | Jusqu'à modification ou effacement par l'utilisateur ; le signal d'arrêt est effacé après usage |
| Mesures | Traitement local ; politique de sécurité testée ; blocage par prudence en cas de doute |

### T3 — Statistiques d'utilisation facultatives

| | |
|---|---|
| Finalité | Mesurer l'usage global et la stabilité technique (erreurs, vitesse) pour améliorer l'application |
| Personnes concernées | Utilisateurs **adultes** qui activent l'option (refusée par défaut) |
| Données | Identifiant d'installation aléatoire (128 bits, créé après accord) ; jour ; événement d'une liste fermée (`first_open`, `daily`, `error` avec code et page, `perf` arrondi à 100 ms, `storage_fail`, `checkin_completed`) |
| Jamais collecté | Réponses du check-in, score, santé, âge, date de naissance, prénom, position, séances, Kegel, jeûne ; adresse IP et User-Agent non stockés ; aucun cookie |
| Base juridique | Consentement (art. 6(1)(a)), explicite, retirable à tout moment |
| Destinataires | Le responsable (via le Centre de contrôle, agrégats uniquement) ; sous-traitant : Cloudflare |
| Transfert hors UE | Base D1 hébergée en « Amérique du Nord de l'Est » (indice de localisation `enam`) : **encadrement du transfert à vérifier** (point P2) |
| Conservation | Événements détaillés **120 jours** ; agrégats **environ 25 mois** ; identifiants d'installation **environ 13 mois** après la dernière activité ; purge quotidienne automatique |
| Mineurs | Aucune collecte : la date de naissance < 18 ans rend l'option indisponible et retire tout accord existant |
| Mesures | Validation stricte côté client et côté collecteur (liste blanche, champs exacts) ; limitation de débit ; CORS limité à l'origine de l'application ; production et test séparés (jamais de mélange) ; Worker privé, dépôt privé ; tests de non-stockage IP / User-Agent |
| Retrait | L'interrupteur supprime l'identifiant et la file locale ; les données déjà reçues ne sont plus rattachables à la personne (la clé est détruite) et disparaissent aux échéances ci-dessus |

### T4 — Hébergement et diffusion du site

| | |
|---|---|
| Finalité | Servir l'application (production : GitHub Pages ; test : Cloudflare) |
| Données | Journaux techniques du réseau d'hébergement (adresse IP, par exemple) tenus par l'hébergeur, hors contrôle du responsable |
| Destinataires | GitHub (production), Cloudflare (test) en tant qu'hébergeurs |
| Base juridique | Intérêt légitime de diffusion du service (à confirmer) |
| Conservation | Selon les politiques de l'hébergeur (**à documenter**, point P3) |

### T5 — Centre de contrôle (administration)

| | |
|---|---|
| Finalité | Consulter les agrégats anonymes et exporter des totaux (CSV) |
| Personnes concernées | Le ou les administrateurs (leur adresse e-mail transite par Cloudflare Access) |
| Données | Agrégats : jour, événement, nombre, installations. Jamais d'identifiant d'installation ni de liste d'installations |
| Mesures | Cloudflare Access (politique restreinte) + vérification du jeton dans le Worker (fail-closed) ; lecture seule ; CSP stricte ; neutralisation des formules CSV |
| Conservation | Aucune donnée d'administration conservée par l'application |

### T6 — Partage vers WhatsApp (à l'initiative de l'utilisateur)

L'application prépare un message modifiable et ouvre WhatsApp ; rien n'est envoyé sans l'action de l'utilisateur et le responsable ne reçoit rien. Dans un groupe, le numéro de l'utilisateur est visible des membres (information donnée dans l'application). Pas de traitement par le responsable.

### T7 — Annonces de la communauté

Lecture d'un fichier public (`communaute.json`) sans envoi de donnée personnelle.

## 4. Sous-traitants et destinataires

| Acteur | Rôle | Données | À vérifier |
|---|---|---|---|
| Cloudflare, Inc. | Collecteur (Workers, D1, limitation de débit), site de test, Access | T3, T5 ; test : journaux d'hébergement | Accord de traitement (DPA) accepté ; mécanisme de transfert hors UE |
| GitHub, Inc. (Microsoft) | Hébergement du site de production (Pages), dépôts | T4 | Conditions et journaux d'accès |

## 5. Analyse d'impact (AIPD) — évaluation préalable

Données de santé déclarées traitées **localement uniquement**, aucun profilage, aucun envoi : le risque pour les personnes est limité par l'architecture. Statistiques facultatives, pseudonymes, sans donnée de santé ni d'âge, adultes seulement. Une AIPD ne paraît pas nécessaire **a priori**, à confirmer avec un juriste, surtout si une version avec compte ou synchronisation voit le jour (ce qui changerait l'analyse).

## 6. Droits des personnes — comment ils sont exercés

| Droit | Moyen |
|---|---|
| Accès / portabilité | Réglages → export (fichier ou code de transfert) |
| Rectification | Réglages (profil, date de naissance, précautions) |
| Effacement | Réglages → effacer toutes mes données (appareil) ; retrait du consentement statistiques (supprime l'identifiant) |
| Retrait du consentement | Réglages → Statistiques d'utilisation |
| Opposition / réclamation | Contact du responsable ; autorité de contrôle |

Limite connue : le responsable ne peut pas retrouver les données d'une personne dans le collecteur (pseudonymes, aucune information d'identité). Après retrait, les données restantes ne sont plus rattachables et expirent.

## 7. Violation de données — procédure à formaliser

Les données personnelles identifiantes ne sont pas centralisées. En cas d'incident sur le collecteur (accès non autorisé, fuite des agrégats ou des identifiants pseudonymes) : couper l'accès, évaluer les données touchées, **notifier l'autorité sous 72 h si un risque pour les personnes existe**, informer les personnes si le risque est élevé. Procédure détaillée et contact : **à rédiger**.

## 8. Points ouverts à traiter

| # | Point | Action |
|---|---|---|
| P1 | Données de santé déclarées localement : base juridique exacte et rôle du responsable (traite-t-il ces données alors qu'il n'y accède pas ?) | Avis d'un juriste |
| P2 | Transfert vers Cloudflare (stockage D1 hors UE) | Vérifier DPA et mécanisme de transfert ; envisager une base en Europe (`weur`/`eeur`) |
| P3 | Durées de conservation des journaux des hébergeurs | Documenter d'après leurs politiques |
| P4 | Identité du responsable, adresse de contact dédiée | À renseigner (migration domaine et e-mail non faite) ; compléter `confidentialite.html` |
| P5 | Centre de contrôle : création de l'application Cloudflare Access et renseignement de `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` | Voir `docs/control-center.md` du dépôt privé |
| P6 | Mineurs : la date de naissance est une déclaration, non vérifiée | Documenter la limite ; aucune vérification d'âge n'est faite |
| P7 | Relecture juridique de ce registre et de la politique | Avant diffusion large |

## 9. Mise à jour

Revoir ce registre à chaque nouvelle donnée collectée, nouveau sous-traitant, changement de domaine ou d'hébergeur, ou nouveau traitement (compte, synchronisation, paiement). Historique : 2026-12-02 — première version.
