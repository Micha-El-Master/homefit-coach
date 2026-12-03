function guardProfile() {
  const page = location.pathname.split('/').pop();
  // Pages accessibles sans profil : l'inscription et la politique de confidentialité (consultable avant de s'inscrire).
  if (page === 'index.html' || page === '' || page === 'confidentialite.html') return;
  if (!hasProfile()) {
    location.href = 'index.html';
  }
}

const NAV_ITEMS = [
  { href: 'dashboard.html', icon: '🏠', label: 'Accueil' },
  { href: 'workout.html', icon: '🏋️', label: 'Séance' },
  { href: 'nutrition.html', icon: '🥗', label: 'Nutrition' },
  { href: 'kegel.html', icon: '🧘', label: 'Kegel' },
  { href: 'progress.html', icon: '📈', label: 'Progrès' },
];

function renderBottomNav() {
  const nav = document.getElementById('bottom-nav');
  if (!nav) return;
  nav.innerHTML = `<div class="nav-inner">${NAV_ITEMS.map(
    (i) => `<a href="${i.href}" data-nav-link><span class="nav-icon" aria-hidden="true">${i.icon}</span>${i.label}</a>`
  ).join('')}</div>`;
}

function resolveTheme(setting) {
  if (setting === 'dark' || setting === 'light') return setting;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme() {
  const settings = getSettings();
  const root = document.documentElement;
  root.setAttribute('data-theme', resolveTheme(settings.theme));
  root.style.zoom = settings.fontScale && settings.fontScale !== 1 ? String(settings.fontScale) : '';
  if (settings.reduceMotion) root.setAttribute('data-reduce-motion', '');
  else root.removeAttribute('data-reduce-motion');
}

function toggleTheme() {
  const settings = getSettings();
  settings.theme = resolveTheme(settings.theme) === 'dark' ? 'light' : 'dark';
  saveSettings(settings);
  applyTheme();
}

// En mode « automatique », on suit le réglage clair/sombre du système en direct.
if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getSettings().theme === 'auto') applyTheme();
  });
}

function initThemeToggle() {
  const btn = document.querySelector('[data-theme-toggle]');
  if (!btn) return;
  btn.addEventListener('click', toggleTheme);
}

function highlightNav() {
  const page = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('[data-nav-link]').forEach((link) => {
    const target = link.getAttribute('href');
    link.classList.toggle('active', target === page);
    if (target === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function checkDailyReminder() {
  if (!hasProfile()) return;
  const settings = getSettings();
  if (!settings.reminderEnabled) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const today = todayISO();
  if (settings.lastReminderDate === today) return;

  const now = new Date();
  const [h, m] = (settings.reminderTime || '08:00').split(':').map(Number);
  const reminderMinutes = h * 60 + m;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (nowMinutes < reminderMinutes) return;

  // Politique de sécurité : aucun rappel qui pousse à s'entraîner quand l'entraînement n'est pas autorisé. Si la politique ne
  // peut pas être évaluée (page sans le moteur de sécurité), rien n'est envoyé : une donnée inconnue n'autorise rien.
  if (typeof evaluateSafetyPolicy !== 'function' || !evaluateSafetyPolicy(getProfile(), { action: 'view' }).canStartTraining) return;

  // Rappel seulement les jours d'entraînement du plan (y compris un jour de rattrapage) sans séance faite.
  const todayPlan = getWeekPlan().days.find((d) => d.isToday);
  if (!todayPlan || todayPlan.type !== 'training' || todayPlan.done) return;

  new Notification('HomeFit Coach', {
    body: todayPlan.rescue
      ? "Jour de rattrapage : fais ta séance d'aujourd'hui pour garder ta série 🔥"
      : "N'oublie pas ta séance d'aujourd'hui 💪",
    icon: 'icons/icon-192.png',
  });
  settings.lastReminderDate = today;
  saveSettings(settings);
}

const APP_VERSION = '2.0';

function isStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
}

// Demande au navigateur de ne pas effacer les données de l'appli en cas de manque de place ou d'inactivité.
async function ensurePersistentStorage() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return false;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch (e) {
    return false;
  }
}

// Invite d'installation (Chrome/Android) : on la garde pour la proposer au bon moment.
let installPromptEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPromptEvent = e;
  document.dispatchEvent(new Event('install-available'));
});

async function promptInstall() {
  if (!installPromptEvent) return false;
  installPromptEvent.prompt();
  const { outcome } = await installPromptEvent.userChoice;
  installPromptEvent = null;
  return outcome === 'accepted';
}

// ───────────── Mises à jour de l'application (sous-lot 0b-5) ─────────────
// Le Service Worker prépare une nouvelle génération complète SANS l'activer. La page le signale (« Mise à jour disponible ») et ne
// l'applique qu'à la demande de la personne ou avant le démarrage d'une nouvelle activité : jamais en silence pendant une séance.
// Aucune donnée de santé n'intervient ici.
const HF_UPDATE = { waiting: null, applying: false, hadController: false, paused: false };
const HF_STATE_TIMEOUT_MS = 1000; // un ancien worker (v20) ne répond pas : on attend au plus 1 s avant de s'en remettre au contrôle des composants
// Génération qui a servi cette page : le Service Worker l'ajoute (`?g=`) à l'URL de ses scripts. null = inconnue (pas de worker, page non réécrite).
const HF_PAGE_GENERATION = (() => {
  try {
    const g = new URL(document.currentScript.src).searchParams.get('g');
    return /^g-[0-9a-f]{16}$/.test(g || '') ? g : null;
  } catch (e) {
    return null;
  }
})();

function hfActivityRunning() {
  return typeof window !== 'undefined' && window.__hfActivityRunning === true;
}

function hfBanner(id, text, buttons) {
  let banner = document.getElementById(id);
  if (!banner) {
    banner = document.createElement('div');
    banner.id = id;
    banner.className = 'update-banner';
    banner.setAttribute('role', 'status');
    // Dans le flux de la page (en haut), jamais en superposition : il ne masque ni un bouton de démarrage ni la navigation.
    const shell = document.querySelector('.app-shell');
    if (shell) shell.insertBefore(banner, shell.firstChild);
    else document.body.insertBefore(banner, document.body.firstChild);
  }
  banner.textContent = '';
  const label = document.createElement('span');
  label.textContent = text;
  banner.appendChild(label);
  buttons.forEach(([caption, handler, buttonId]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = buttonId;
    button.textContent = caption;
    button.addEventListener('click', handler);
    banner.appendChild(button);
  });
  return banner;
}

function showUpdateBanner() {
  if (HF_UPDATE.paused) return;
  hfBanner('update-banner', 'Mise à jour disponible', [
    ['Recharger', () => applyUpdateNow(), 'update-reload'],
    ['Plus tard', () => { const b = document.getElementById('update-banner'); if (b) b.remove(); }, 'update-later'],
  ]);
}

function onUpdateReady(worker) {
  HF_UPDATE.waiting = worker;
  showUpdateBanner();
}

// Application explicite (bouton « Recharger »). Une séance en cours n'est jamais interrompue sans confirmation.
function applyUpdateNow() {
  if (!HF_UPDATE.waiting) { location.reload(); return; }
  if (hfActivityRunning() && typeof confirm === 'function' && !confirm('Une activité est en cours : elle sera interrompue pour recharger. Continuer ?')) return;
  HF_UPDATE.applying = true;
  HF_UPDATE.waiting.postMessage({ type: 'SKIP_WAITING' });
}

// À appeler avant de démarrer une activité physique (séance, Kegel, test) : c'est un moment sûr pour appliquer une mise à jour prête,
// et c'est ici qu'on vérifie que la génération servie est cohérente. Retourne true si le démarrage doit être abandonné.
async function applyUpdateBeforeActivity() {
  if (HF_UPDATE.paused) return true;
  if (!(await checkGenerationCoherence())) return true;
  if (HF_UPDATE.waiting && !hfActivityRunning()) {
    hfBanner('update-banner', 'Mise à jour appliquée avant ta séance : l’application se recharge.', []);
    HF_UPDATE.applying = true;
    HF_UPDATE.waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  }
  return false;
}

// Interroge le Service Worker sur la génération qui sert cette page. Retourne null si aucune réponse (pas de worker, ancien worker).
function hfAskGenerationState() {
  return new Promise((resolve) => {
    const controller = typeof navigator !== 'undefined' && navigator.serviceWorker ? navigator.serviceWorker.controller : null;
    if (!controller || typeof MessageChannel === 'undefined') { resolve(null); return; }
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), HF_STATE_TIMEOUT_MS);
    channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data || null); };
    controller.postMessage({ type: 'GET_STATE', generation: HF_PAGE_GENERATION }, [channel.port2]);
  });
}

// Cohérence côté page : (1) les composants de sécurité chargés sont d'une même version (le moteur refuse sinon) ; (2) si un Service Worker
// répond, sa génération est complète et sa version de politique est celle de cette page. Toute incohérence EXPLICITE interrompt l'onglet.
// Aucune réponse (pas de worker, ancien worker) n'est pas une incohérence : les composants restent vérifiés par le moteur lui-même.
async function checkGenerationCoherence() {
  if (HF_UPDATE.paused) return false;
  if (typeof safetyComponentsCoherent === 'function' && !safetyComponentsCoherent()) { enterTabPause('components'); return false; }
  const state = await hfAskGenerationState();
  if (!state) return true;
  const pageVersion = typeof SAFETY_POLICY_VERSION !== 'undefined' ? SAFETY_POLICY_VERSION : null;
  // Une page sans moteur de sécurité (ex. nutrition) ne démarre aucune activité : seule la complétude de sa génération compte.
  const coherent = state.complete === true && (pageVersion === null || (state.pinnedPolicyVersion === pageVersion && state.activePolicyVersion === pageVersion));
  if (!coherent) { enterTabPause('generation'); return false; }
  return true;
}

// Pause TECHNIQUE de l'onglet : toute activité en cours est arrêtée et effacée, aucune activité ne peut repartir tant que la page n'est pas
// rechargée sur une génération cohérente. Rien n'est enregistré (ni motif, ni donnée de santé) : l'état n'existe qu'en mémoire de l'onglet.
function enterTabPause(reason) {
  if (HF_UPDATE.paused) return;
  HF_UPDATE.paused = true;
  window.__hfTabPaused = true;
  window.__hfActivityRunning = false;
  if (typeof clearInProgress === 'function') clearInProgress(); // la séance en pause ne peut plus être reprise telle quelle
  const old = document.getElementById('update-banner');
  if (old) old.remove();
  const overlay = document.createElement('div');
  overlay.className = 'safety-overlay';
  overlay.id = 'tab-pause-overlay';
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'tab-pause-title');
  const panel = document.createElement('div');
  panel.className = 'safety-panel';
  const title = document.createElement('h2');
  title.id = 'tab-pause-title';
  title.textContent = 'Mise à jour nécessaire';
  const text = document.createElement('p');
  text.textContent = 'Par prudence, l’activité est arrêtée dans cet onglet : les composants de sécurité de l’application ne sont plus cohérents. Recharge l’application pour continuer.';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'tab-pause-reload';
  button.className = 'btn btn-primary';
  button.textContent = 'Recharger l’application';
  button.addEventListener('click', () => location.reload());
  panel.append(title, text, button);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  guardPhysicalEntries(true);
  document.dispatchEvent(new CustomEvent('hf:tab-paused', { detail: { reason } }));
  button.focus();
}

function onControllerChange() {
  if (HF_UPDATE.applying) { location.reload(); return; }
  if (!HF_UPDATE.hadController) { HF_UPDATE.hadController = true; return; } // première installation : la page est simplement prise en charge
  // Mise à jour appliquée depuis un autre onglet : on vérifie la cohérence, sans rechargement forcé.
  checkGenerationCoherence().then((ok) => {
    if (ok) hfBanner('update-banner', 'Mise à jour appliquée : recharge pour utiliser la nouvelle version.', [['Recharger', () => applyUpdateNow(), 'update-reload']]);
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  HF_UPDATE.hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((registration) => {
    if (registration.waiting && navigator.serviceWorker.controller) onUpdateReady(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) onUpdateReady(worker);
      });
    });
    registration.update().catch(() => {});
    if (navigator.serviceWorker.controller) {
      if (HF_PAGE_GENERATION) navigator.serviceWorker.controller.postMessage({ type: 'HELLO', generation: HF_PAGE_GENERATION });
      navigator.serviceWorker.controller.postMessage({ type: 'CLEANUP' });
    }
    checkGenerationCoherence();
  }).catch(() => {});
}

function levelLabel(level) {
  const profile = typeof getProfile === 'function' ? getProfile() : null;
  if (profile && profile.levelScore && profile.level === level) return `Niveau ${profile.levelScore}/10`;
  return { debutant: 'Débutant', intermediaire: 'Intermédiaire', avance: 'Avancé' }[level] || level;
}

function goalLabel(goal) {
  return {
    muscle: 'Prendre du muscle',
    perte: 'Perdre du poids',
    forme: 'Améliorer ma condition physique',
  }[goal] || goal;
}

applyTheme();

// Fail-closed visible : une porte d'entrée vers une activité physique n'est proposée comme active que si les composants de sécurité qu'elle
// exige sont CHARGÉS et de la bonne version : le moteur (toute page) et, pour une activité (data-physical-entry="activity"), l'interface
// de sécurité (confirmation avant séance et signal « Douleur ou malaise », sans lesquels une activité ne doit pas démarrer).
// C'est seulement une vérification de présence et de version : aucune règle de sécurité n'est dupliquée ici.
// Ne pas confondre avec le contrôle de génération du Service Worker : sans lui (premier chargement), ces vérifications restent actives.
function safetyUiReady() {
  const registry = typeof globalThis !== 'undefined' ? globalThis.__hfSafetyComponents : undefined;
  return typeof requestSafetyAcknowledgement === 'function' && typeof openSafetySignalDialog === 'function'
    && !!registry && typeof SAFETY_POLICY_VERSION !== 'undefined' && registry.ui === SAFETY_POLICY_VERSION;
}

function guardPhysicalEntries(force = false) {
  // Le moteur doit être chargé ET reconnaître ses composants (safety.js, safety-intensity.js) comme un ensemble cohérent : sinon, même s'il
  // est présent, la page peut être dans un état inutilisable (script manquant) et ne doit pas afficher de porte d'entrée active.
  const engine = typeof evaluateSafetyPolicy === 'function' && typeof safetyComponentsCoherent === 'function' && safetyComponentsCoherent();
  document.querySelectorAll('[data-physical-entry]').forEach((el) => {
    const needsUi = el.getAttribute('data-physical-entry') === 'activity';
    if (!force && engine && (!needsUi || safetyUiReady())) return;
    if (el.tagName === 'BUTTON' || el.tagName === 'A') {
      el.disabled = true;
      el.setAttribute('aria-disabled', 'true');
      el.removeAttribute('href');
      el.style.pointerEvents = 'none';
      el.style.opacity = '0.6';
      el.textContent = force ? 'Indisponible : recharge l’application' : 'Indisponible : protection de sécurité non chargée';
    } else {
      el.hidden = true;
    }
  });
}

// Bandeau « version de test » : l'environnement de test ne doit jamais être pris pour l'application réelle.
function renderEnvironmentBanner() {
  if (typeof appEnvironment !== 'function' || appEnvironment() !== 'staging' || document.getElementById('env-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'env-banner';
  banner.className = 'env-banner';
  banner.setAttribute('role', 'note');
  banner.textContent = 'Version de test : ne pas utiliser pour tes vraies données';
  document.body.insertBefore(banner, document.body.firstChild);
  document.title = `[Test] ${document.title}`;
}

document.addEventListener('DOMContentLoaded', () => {
  renderEnvironmentBanner();
  guardPhysicalEntries();
  applyTheme();
  renderBottomNav();
  guardProfile();
  highlightNav();
  initThemeToggle();
  registerServiceWorker();
  try { if (typeof expireStaleSafetyAcknowledgement === 'function') expireStaleSafetyAcknowledgement(); } catch (e) { /* règle A2 : jamais d'erreur visible */ } // confirmation périmée (> 30 jours sans activité)
  syncSafetySuspension();
  checkDailyReminder();
  if (typeof analyticsInit === 'function') analyticsInit();
  if (hasProfile()) ensurePersistentStorage();
});
