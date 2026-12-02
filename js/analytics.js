// HomeFit Analytics — client minimal, facultatif, sans identité.
// Règles (docs/analytics.md) :
//  - refusé par défaut : sans consentement explicite, rien n'est créé, mis en file ni envoyé ;
//  - réservé aux adultes (question d'âge) : mineur ou "ne se prononce pas" → indisponible ;
//  - liste fermée d'événements ; tout autre événement ou champ en trop est abandonné entièrement ;
//  - jamais de réponse de check-in, score, douleur, limitation, Kegel, jeûne, test de niveau, donnée médicale ;
//  - l'état (consentement, identifiant) reste sur l'appareil : jamais exporté, jamais importé ;
//  - l'application fonctionne identiquement sans Analytics, hors ligne, ou si l'envoi échoue.

// ── Environnements (docs/environments.md) ──
// Chaque adresse publique de l'application correspond à UN environnement et à SON collecteur privé (Cloudflare Worker, dépôt privé
// séparé, base séparée) : la version de test n'envoie jamais rien à la production. Une adresse inconnue (copie, nouveau domaine, aperçu)
// n'a AUCUN collecteur : Analytics y est indisponible, rien n'est envoyé. Analytics reste refusé par défaut dans tous les cas : rien
// n'est envoyé sans l'accord explicite d'un adulte (Réglages).
const APP_ENVIRONMENTS = {
  'micha-el-master.github.io': { name: 'production', endpoint: 'https://homefit-analytics.homefit-app.workers.dev/collect' },
  'homefit-staging.homefit-app.workers.dev': { name: 'staging', endpoint: 'https://homefit-analytics-staging.homefit-app.workers.dev/collect' },
};
const APP_DEV_ENV_KEY = 'hfc_dev_env'; // sessionStorage, localhost uniquement : simule « production » ou « staging » pour les tests

function appIsLocalHost() {
  try {
    const host = location.hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch (e) {
    return false;
  }
}

// Configuration de l'environnement courant : { name, endpoint } ou null (adresse inconnue, ou développement local sans simulation).
function appEnvironmentConfig() {
  try {
    if (appIsLocalHost()) {
      const forced = sessionStorage.getItem(APP_DEV_ENV_KEY);
      return Object.values(APP_ENVIRONMENTS).find((e) => e.name === forced) || null;
    }
    return APP_ENVIRONMENTS[location.hostname] || null;
  } catch (e) {
    return null;
  }
}

// Nom de l'environnement : 'production', 'staging', 'development' (localhost) ou 'unknown'.
function appEnvironment() {
  const config = appEnvironmentConfig();
  if (config) return config.name;
  return appIsLocalHost() ? 'development' : 'unknown';
}

const ANALYTICS_STATE_KEY = 'hfc_analytics';
const ANALYTICS_QUEUE_KEY = 'hfc_analytics_queue';
const ANALYTICS_DEV_ENDPOINT_KEY = 'hfc_analytics_dev_endpoint'; // sessionStorage, localhost uniquement
const ANALYTICS_SCHEMA = 1;
const ANALYTICS_QUEUE_MAX = 50;
const ANALYTICS_QUEUE_MAX_AGE_DAYS = 7;
const ANALYTICS_ERRORS_PER_DAY = 5;
const ANALYTICS_STORAGE_FAILS_PER_DAY = 3;

const ANALYTICS_ERROR_CODES = ['js_error', 'promise_rejection'];
const ANALYTICS_PERF_METRICS = ['load', 'dom_ready'];
const ANALYTICS_PAGES = ['index', 'dashboard', 'workout', 'exercise', 'library', 'progress', 'recap', 'settings', 'coach', 'challenges', 'community', 'partager', 'about'];

// Schéma strict : champs autorisés par événement et leur validateur (valeur nettoyée ou undefined = refus).
const ANALYTICS_EVENTS = {
  first_open: {},
  daily: {},
  error: {
    code: (v) => (ANALYTICS_ERROR_CODES.includes(v) ? v : undefined),
    page: (v) => (typeof v === 'string' && (ANALYTICS_PAGES.includes(v) || v === 'other') ? v : undefined),
  },
  perf: {
    metric: (v) => (ANALYTICS_PERF_METRICS.includes(v) ? v : undefined),
    ms: (v) => (Number.isFinite(v) && v >= 0 && v <= 60000 ? Math.round(v / 100) * 100 : undefined),
  },
  storage_fail: {
    op: (v) => (v === 'write' ? v : undefined),
  },
  checkin_completed: {
    value: (v) => (v === true ? true : undefined),
  },
};

function analyticsToday() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function analyticsReadRaw(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return v;
  } catch (e) {
    return fallback;
  }
}

function analyticsWriteRaw(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

function analyticsRemoveRaw(key) {
  try { localStorage.removeItem(key); } catch (e) { /* rien à faire */ }
}

// La date de naissance du profil prévaut sur la déclaration d'âge : moins de 18 ans = jamais d'Analytics (ni consentement conservé).
function analyticsBirthIsMinor() {
  try {
    return typeof getProfile === 'function' && (getProfile() || {}).derived.ageGroup === 'minor';
  } catch (e) {
    return false;
  }
}

// État sain ou état par défaut (refusé, âge inconnu). Toute valeur inattendue retombe sur "refusé".
function analyticsGetState() {
  const raw = analyticsReadRaw(ANALYTICS_STATE_KEY, null);
  const state = { age: null, consent: false, installId: null, grantedOn: null, firstOpenSent: false, lastDaily: null, lastPerf: null, lastCheckin: null, counters: { day: null, error: 0, storage_fail: 0 } };
  if (analyticsBirthIsMinor()) { state.age = 'minor'; return state; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state;
  if (raw.age === 'adult' || raw.age === 'minor' || raw.age === 'unknown') state.age = raw.age;
  if (raw.consent === true && state.age === 'adult' && typeof raw.installId === 'string' && /^[0-9a-f]{32}$/.test(raw.installId)) {
    state.consent = true;
    state.installId = raw.installId;
    state.grantedOn = typeof raw.grantedOn === 'string' ? raw.grantedOn : null;
    state.firstOpenSent = raw.firstOpenSent === true;
    state.lastDaily = typeof raw.lastDaily === 'string' ? raw.lastDaily : null;
    state.lastPerf = typeof raw.lastPerf === 'string' ? raw.lastPerf : null;
    state.lastCheckin = typeof raw.lastCheckin === 'string' ? raw.lastCheckin : null;
    if (raw.counters && typeof raw.counters === 'object' && typeof raw.counters.day === 'string') {
      state.counters = {
        day: raw.counters.day,
        error: Number.isInteger(raw.counters.error) ? raw.counters.error : 0,
        storage_fail: Number.isInteger(raw.counters.storage_fail) ? raw.counters.storage_fail : 0,
      };
    }
  }
  return state;
}

function analyticsSaveState(state) {
  return analyticsWriteRaw(ANALYTICS_STATE_KEY, state);
}

function analyticsEndpoint() {
  const valid = (u) => {
    if (typeof u !== 'string' || !u) return '';
    try {
      const url = new URL(u);
      if (url.protocol === 'https:') return url.href;
      if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return url.href;
    } catch (e) { /* adresse invalide */ }
    return '';
  };
  // Surcharge de développement/test : UNIQUEMENT quand l'application elle-même tourne sur localhost (jamais en ligne).
  // Une valeur présente mais invalide (ex. « off ») rend Analytics indisponible ; sinon elle remplace l'adresse de l'environnement.
  try {
    if (appIsLocalHost()) {
      const dev = sessionStorage.getItem(ANALYTICS_DEV_ENDPOINT_KEY);
      if (dev) return valid(dev);
    }
  } catch (e) { /* indisponible */ }
  const config = appEnvironmentConfig();
  return config ? valid(config.endpoint) : '';
}

// Analytics n'est proposé que si un collecteur existe ET que l'utilisateur s'est déclaré adulte.
function analyticsAvailable() {
  return analyticsEndpoint() !== '' && analyticsGetState().age === 'adult';
}

function analyticsIsEnabled() {
  return analyticsAvailable() && analyticsGetState().consent === true;
}

function analyticsNewId() {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else return null; // pas d'aléa de qualité : pas d'identifiant, donc pas d'Analytics
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Retrait : supprime identifiant, file et compteurs. Conserve seulement la réponse d'âge.
function analyticsWithdraw() {
  const state = analyticsGetState();
  analyticsRemoveRaw(ANALYTICS_QUEUE_KEY);
  if (state.age) analyticsWriteRaw(ANALYTICS_STATE_KEY, { age: state.age, consent: false });
  else analyticsRemoveRaw(ANALYTICS_STATE_KEY);
}

// Réponse à la question d'âge. Mineur ou non précisé : tout consentement existant est retiré.
function analyticsSetAge(age) {
  if (age !== 'adult' && age !== 'minor' && age !== 'unknown') return false;
  const state = analyticsGetState();
  if (age !== 'adult') {
    analyticsRemoveRaw(ANALYTICS_QUEUE_KEY);
    return analyticsWriteRaw(ANALYTICS_STATE_KEY, { age, consent: false });
  }
  // Adulte : le consentement reste inchangé (refusé tant qu'il n'a pas été donné explicitement).
  if (state.age === 'adult') return true;
  return analyticsWriteRaw(ANALYTICS_STATE_KEY, { age: 'adult', consent: false });
}

// Consentement explicite. Refusé si Analytics n'est pas disponible (pas de collecteur, ou pas adulte).
function analyticsGrant() {
  if (!analyticsAvailable()) return false;
  const id = analyticsNewId();
  if (!id) return false;
  const state = { age: 'adult', consent: true, installId: id, grantedOn: analyticsToday(), firstOpenSent: false, lastDaily: null, lastPerf: null, counters: { day: analyticsToday(), error: 0, storage_fail: 0 } };
  if (!analyticsSaveState(state)) return false;
  analyticsInit();
  return true;
}

// Construit l'événement autorisé ou null. Un champ inconnu, manquant ou invalide fait abandonner tout l'événement.
function analyticsBuildEvent(name, fields, state) {
  if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(ANALYTICS_EVENTS, name)) return null;
  const schema = ANALYTICS_EVENTS[name];
  const given = fields && typeof fields === 'object' && !Array.isArray(fields) ? fields : {};
  const event = { v: ANALYTICS_SCHEMA, id: state.installId, ev: name, day: analyticsToday() };
  for (const key of Object.keys(given)) {
    if (!Object.prototype.hasOwnProperty.call(schema, key)) return null;
  }
  for (const key of Object.keys(schema)) {
    const value = schema[key](given[key]);
    if (value === undefined) return null;
    event[key] = value;
  }
  return event;
}

function analyticsReadQueue() {
  const q = analyticsReadRaw(ANALYTICS_QUEUE_KEY, []);
  return Array.isArray(q) ? q.filter((e) => e && typeof e === 'object' && typeof e.ev === 'string') : [];
}

function analyticsPruneQueue(queue) {
  const limit = new Date();
  limit.setDate(limit.getDate() - ANALYTICS_QUEUE_MAX_AGE_DAYS);
  const p = (n) => String(n).padStart(2, '0');
  const cutoff = `${limit.getFullYear()}-${p(limit.getMonth() + 1)}-${p(limit.getDate())}`;
  return queue.filter((e) => typeof e.day === 'string' && e.day >= cutoff).slice(-ANALYTICS_QUEUE_MAX);
}

// Point d'entrée unique. Sans consentement actif : ne fait strictement rien.
function analyticsTrack(name, fields) {
  try {
    if (!analyticsIsEnabled()) return false;
    const state = analyticsGetState();
    if (!state.consent) return false;
    const event = analyticsBuildEvent(name, fields, state);
    if (!event) return false;
    const queue = analyticsPruneQueue(analyticsReadQueue());
    queue.push(event);
    analyticsWriteRaw(ANALYTICS_QUEUE_KEY, analyticsPruneQueue(queue));
    return true;
  } catch (e) {
    return false;
  }
}

function analyticsCountedToday(state, kind, limit) {
  const today = analyticsToday();
  if (state.counters.day !== today) state.counters = { day: today, error: 0, storage_fail: 0 };
  if (state.counters[kind] >= limit) return false;
  state.counters[kind] += 1;
  return true;
}

function analyticsPageName() {
  try {
    const base = location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';
    return ANALYTICS_PAGES.includes(base) ? base : 'other'; // pages sensibles (kegel, test, check-in…) : jamais nommées
  } catch (e) {
    return 'other';
  }
}

function analyticsReportError(code) {
  try {
    if (!analyticsIsEnabled()) return;
    const state = analyticsGetState();
    if (!analyticsCountedToday(state, 'error', ANALYTICS_ERRORS_PER_DAY)) return;
    analyticsSaveState(state);
    analyticsTrack('error', { code, page: analyticsPageName() });
  } catch (e) { /* jamais d'effet sur l'application */ }
}

// Appelé par storage.js quand une écriture locale échoue : seulement "write", jamais le nom de la clé.
function analyticsStorageFail() {
  try {
    if (!analyticsIsEnabled()) return;
    const state = analyticsGetState();
    if (!analyticsCountedToday(state, 'storage_fail', ANALYTICS_STORAGE_FAILS_PER_DAY)) return;
    analyticsSaveState(state);
    analyticsTrack('storage_fail', { op: 'write' });
  } catch (e) { /* jamais d'effet sur l'application */ }
}

// Envoi groupé. N'envoie que ce qui est en file, sans cookie, sans referrer, sans identité autre que l'id pseudonyme.
let analyticsFlushing = false;

async function analyticsFlush() {
  if (analyticsFlushing) return false; // un seul envoi à la fois : pas de doublons
  analyticsFlushing = true;
  try {
    if (!analyticsIsEnabled()) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (typeof fetch !== 'function') return false;
    const queue = analyticsPruneQueue(analyticsReadQueue());
    if (!queue.length) return true;
    const response = await fetch(analyticsEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, // requête "simple" : pas de pré-vol CORS
      body: JSON.stringify({ v: ANALYTICS_SCHEMA, events: queue }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      keepalive: queue.length <= 10,
    });
    if (!response.ok) return false;
    const sent = new Set(queue);
    const current = analyticsReadQueue().filter((e) => !queue.some((s) => JSON.stringify(s) === JSON.stringify(e)));
    if (analyticsIsEnabled()) analyticsWriteRaw(ANALYTICS_QUEUE_KEY, current);
    return sent.size > 0;
  } catch (e) {
    return false; // hors ligne ou collecteur indisponible : la file est conservée, rien n'est cassé
  } finally {
    analyticsFlushing = false;
  }
}

let analyticsListenersInstalled = false;

function analyticsInit() {
  try {
    if (!analyticsIsEnabled()) {
      // Pas de consentement ou pas disponible : on s'assure qu'il ne reste aucune file orpheline.
      if (analyticsReadRaw(ANALYTICS_QUEUE_KEY, null) !== null) analyticsRemoveRaw(ANALYTICS_QUEUE_KEY);
      return;
    }
    const state = analyticsGetState();
    const today = analyticsToday();
    let changed = false;
    if (!state.firstOpenSent) {
      if (analyticsTrack('first_open', {})) { state.firstOpenSent = true; changed = true; }
    }
    if (state.lastDaily !== today) {
      if (analyticsTrack('daily', {})) { state.lastDaily = today; changed = true; }
    }
    if (changed) analyticsSaveState(state);
    if (!analyticsListenersInstalled && typeof window !== 'undefined') {
      analyticsListenersInstalled = true;
      window.addEventListener('error', () => analyticsReportError('js_error'));
      window.addEventListener('unhandledrejection', () => analyticsReportError('promise_rejection'));
      window.addEventListener('load', () => setTimeout(analyticsReportPerf, 0));
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') analyticsFlush(); });
      window.addEventListener('online', () => analyticsFlush());
    }
    analyticsFlush();
  } catch (e) { /* Analytics ne doit jamais gêner l'application */ }
}

function analyticsReportPerf() {
  try {
    if (!analyticsIsEnabled()) return;
    const state = analyticsGetState();
    const today = analyticsToday();
    if (state.lastPerf === today) return;
    const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (!nav || !(nav.loadEventEnd > 0)) return;
    const ok = analyticsTrack('perf', { metric: 'load', ms: nav.loadEventEnd });
    if (ok) {
      state.lastPerf = today;
      analyticsSaveState(state);
    }
  } catch (e) { /* ignoré */ }
}

// Le check-in du jour vient d'être terminé : uniquement le fait (vrai), une fois par jour. Jamais les réponses ni le score.
function analyticsCheckinCompleted() {
  try {
    if (!analyticsIsEnabled()) return false;
    const state = analyticsGetState();
    const today = analyticsToday();
    if (state.lastCheckin === today) return false;
    if (!analyticsTrack('checkin_completed', { value: true })) return false;
    state.lastCheckin = today;
    analyticsSaveState(state);
    return true;
  } catch (e) {
    return false;
  }
}
