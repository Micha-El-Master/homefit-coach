# HomeFit Analytics — client (application) et contrat du collecteur

Statut : **client et collecteur en place**. Chaque environnement (`APP_ENVIRONMENTS` dans `js/analytics.js` ; voir [environments.md](environments.md)) a son collecteur privé
(Cloudflare Worker + D1, dépôt privé séparé) : production et test sont séparés, une adresse inconnue n'en a aucun. Analytics reste **refusé par défaut** : sans l'accord explicite d'un adulte (Réglages), rien n'est créé,
mis en file ni envoyé. Sans collecteur pour l'adresse courante, Analytics y est « Pas disponible pour le moment ».

## Règles appliquées par le client

| Règle | Application |
|---|---|
| Refusé par défaut | Aucun état, aucune file, aucune requête sans consentement explicite (interrupteur dans Réglages → « Statistiques d'utilisation (facultatif) »). |
| Adultes seulement | Question d'âge : « 18 ans ou plus » / « moins de 18 ans » / « je préfère ne pas répondre ». Seul « 18 ans ou plus » permet de consentir ; les deux autres réponses rendent Analytics indisponible et **retirent** tout consentement existant (identifiant et file supprimés). |
| Identifiant pseudonyme | 128 bits aléatoires, créé **seulement après** consentement, supprimé au retrait. Jamais exporté ni importé (l'état Analytics vit hors des données exportées : un transfert de sauvegarde ne copie pas l'identifiant). |
| Liste fermée d'événements | `first_open`, `daily`, `error` (`code` ∈ `js_error`/`promise_rejection`, `page` ∈ liste de pages non sensibles ou `other`), `perf` (`metric`, `ms` arrondi à 100 ms, ≤ 1/jour), `storage_fail` (`op: "write"`, ≤ 3/jour, jamais le nom de la clé), `checkin_completed` (`value: true`, 1/jour). Tout événement inconnu, champ en trop ou invalide est **abandonné entièrement**. |
| Jamais envoyé | Réponses du check-in, score, limitations/douleurs/sécurité, Kegel, jeûne, test de niveau, données médicales, nom, position, messages d'erreur, URL, pile d'appels. Les modules de sécurité, Readiness, Kegel, jeûne et test n'appellent jamais Analytics (vérifié par test). Les pages sensibles ne sont jamais nommées (`other`). |
| Envoi | `POST` `text/plain` (requête « simple », sans pré-vol CORS), `credentials: omit`, `referrerPolicy: no-referrer`, `cache: no-store`. Un envoi à la fois ; file locale bornée (50 événements, 7 jours) ; reprise au retour du réseau ; échec silencieux. |
| Sans effet sur l'app | Hors ligne, collecteur en panne (500) ou injoignable : l'application fonctionne à l'identique, aucune erreur visible. |
| Retrait | L'interrupteur supprime l'identifiant, la file et les compteurs. |

Adresse du collecteur : `https://…` uniquement (ou `http://localhost`/`127.0.0.1`, utilisé par les tests ; la surcharge de développement n'est lue
que lorsque l'application elle-même tourne sur localhost).

## Contrat d'ingestion pour le futur dépôt privé (Cloudflare Worker + D1)

Le collecteur et le Centre de contrôle vivent dans un **dépôt privé distinct** (jamais dans ce dépôt public).

- `POST /collect`, corps JSON `{ "v": 1, "events": [ ... ] }`, 1 à 50 événements, corps ≤ 8 Ko. Réponse `204` (ou `200`) ; CORS `Access-Control-Allow-Origin` limité à l'origine de l'application.
- Chaque événement : `{ v:1, id:/^[0-9a-f]{32}$/, ev, day:"YYYY-MM-DD", ...champs }`. Validation **stricte et identique à `ANALYTICS_EVENTS`** : liste blanche d'événements, champs exacts, énumérations, `ms` ∈ [0 ; 60000]. Un événement invalide est rejeté (ne jamais « réparer »). `day` ∈ [aujourd'hui − 8 j ; aujourd'hui + 1 j].
- Livraison « au moins une fois » : le client ne vide sa file qu'après une réponse positive ; si la page change pendant un envoi, des événements peuvent être renvoyés. Le dédoublonnage côté collecteur est donc **obligatoire**.
- Dédoublonnage : `(id, ev, day)` unique pour `first_open`, `daily`, `perf`, `checkin_completed` ; limites par jour et par `id` pour `error` (5) et `storage_fail` (3). Limitation de débit par `id`.
- **Adresse IP et User-Agent : ne jamais les stocker, ne jamais les journaliser, ne jamais les transmettre** (le client n'envoie rien de plus que le corps ; le collecteur doit désactiver les journaux de requêtes détaillés, n'utiliser l'IP que pour la limitation de débit en mémoire/jeton éphémère, puis l'oublier).
- Aucun cookie, aucun en-tête d'identification ; pas de géolocalisation.
- Conservation : événements bruts **120 jours** ; agrégats **25 mois** ; identifiants d'installation **13 mois** ; purge quotidienne automatique.
- Aucun mineur : le client n'envoie rien pour les moins de 18 ans ; le collecteur ne doit pas chercher à les identifier.
- Centre de contrôle : derrière Cloudflare Access, export CSV d'agrégats seulement (jamais de liste d'identifiants).

## Tests

`tests/analytics.test.js` (unitaire, 20) et `tests/browser/analytics.spec.js` (14 × 4 résolutions, avec un faux collecteur local qui enregistre
tout ce qu'il reçoit : zéro requête sans consentement / mineur / sans collecteur, contenu exact, ni cookie ni referrer, hors ligne, retrait, panne).
