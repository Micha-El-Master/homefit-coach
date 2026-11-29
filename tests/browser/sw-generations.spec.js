// Générations atomiques du Service Worker, dans un VRAI navigateur (sous-lot 0b-5) : installation neuve, migration v20 → génération,
// échec puis reprise, préparation sans exposition, bandeau « Mise à jour disponible », mise à jour avant une séance, plusieurs onglets,
// pause technique d'onglet, génération incomplète, hors ligne. Aucune donnée de santé n'intervient dans le mécanisme de versionnage.
const base = require('@playwright/test');
const H = require('./helpers-sw');
const { expect } = base;
// Chaque test a son propre « serveur de production » (origine locale distincte) dont le contenu peut changer comme lors d'un déploiement.
const test = base.test.extend({
  site: async ({}, use) => { const site = await H.startSite(); await use(site); await site.close(); },
});

const DAY = 86400000;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const START_DATE = iso(new Date(Date.now() - DAY));
const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };
const MARK = '// variante de test : nouvelle génération';
const NEW_GEN = () => H.makeVariant({ edits: { 'js/recap.js': H.read('js/recap.js') + `\n${MARK}\n` } });
const POLICY_V2 = () => H.makeVariant({ policyVersion: 2, edits: { 'js/recap.js': H.read('js/recap.js') + `\n${MARK} v2\n` } });

async function setProfile(page, safety = NONE, extra = {}) {
  await page.evaluate(({ safety, startDate, extra }) => {
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Générations', goal: 'forme', level: 'debutant', startDate, ...(safety === undefined ? {} : { safety }) }));
    localStorage.setItem('hfc_settings', JSON.stringify({ warmup: false, cooldown: false, restSeconds: 45, trainingDays: [0, 1, 2, 3, 4, 5, 6], equipment: ['chaise', 'charges', 'elastique'], ...extra }));
  }, { safety, startDate: START_DATE, extra });
}
// Première visite : installe et active la génération courante.
async function install(page, site) {
  await page.goto(site.url('index.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await H.waitComplete(page, H.MANIFEST && { cache: H.CACHE, manifest: H.MANIFEST });
  await setProfile(page);
  await page.goto(site.url('workout.html'));
  await expect(page.locator('#start-btn')).toBeEnabled();
}
// Ressource demandée COMME LA PAGE : avec la génération qui l'a servie (marque ?g= de ses propres scripts).
const bodyOf = (page, rel) => page.evaluate((r) => fetch(r + (typeof HF_PAGE_GENERATION !== 'undefined' && HF_PAGE_GENERATION ? `?g=${HF_PAGE_GENERATION}` : '')).then((x) => x.text()), rel);

// ───────────── Installation neuve ─────────────

test('installation neuve : une seule génération complète, marqueur écrit, aucune donnée personnelle dans les caches', async ({ page, context, site }) => {
  await install(page, site);
  expect(await H.cacheNames(page)).toEqual([H.CACHE]);
  expect(await H.cacheSize(page, H.CACHE)).toBe(H.MANIFEST.resources.length + 1);
  // Le document porte sa génération : chaque script et feuille de style du précache est chargé avec ?g=<génération>
  const tags = await page.evaluate(() => [...document.querySelectorAll('script[src], link[href]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((u) => !/^https?:/.test(u)));
  expect(tags.length).toBeGreaterThan(5);
  tags.forEach((u) => expect(u).toContain(`?g=${H.GENERATION}`));
  expect(await page.evaluate(() => HF_PAGE_GENERATION)).toBe(H.GENERATION);
  const stored = await page.evaluate(async (name) => (await (await caches.open(name)).match(new URL('precache-manifest.json', location.href).href)).json(), H.CACHE);
  expect(stored.generation).toBe(H.GENERATION);
  expect(stored.safetyPolicyVersion).toBe(H.MANIFEST.safetyPolicyVersion);
  const state = await H.generationState(page);
  expect(state).toMatchObject({ activeGeneration: H.GENERATION, pinnedGeneration: H.GENERATION, complete: true, activePolicyVersion: 1, pinnedPolicyVersion: 1 });
  // Aucun symptôme ni réponse de questionnaire dans les mécanismes de versionnage
  const dump = await page.evaluate(async () => {
    const out = {};
    for (const name of await caches.keys()) if (!name.startsWith('homefit-coach-')) { out[name] = await Promise.all((await (await caches.open(name)).keys()).map(async (r) => [r.url, await (await (await caches.open(name)).match(r)).text()])); }
    return JSON.stringify(out);
  });
  expect(dump).not.toMatch(/chest|poitrine|thorac|limitations|safety|knees/i);
});

// ───────────── Migration depuis la v20 ─────────────

test('migration v20 → génération : préparée à côté, annoncée par le bandeau, appliquée sur demande ; hors ligne avant et après', async ({ page, context, site }) => {
  site.override['sw.js'] = H.OLD_SW_V20;
  await page.goto(site.url('index.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => H.cacheNames(page)).toEqual(['homefit-coach-v20']);
  await expect.poll(() => H.cacheSize(page, 'homefit-coach-v20'), { timeout: 20000 }).toBeGreaterThan(90);
  await setProfile(page);
  // Utilisation hors ligne AVANT la migration (installation v20)
  await context.setOffline(true);
  await page.goto(site.url('workout.html'));
  await expect(page.locator('#start-btn')).toBeEnabled();
  await context.setOffline(false);

  delete site.override['sw.js'];
  await H.updateCheck(page);
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  expect(await H.cacheNames(page)).toEqual(['homefit-coach-v20', H.CACHE].sort()); // v20 intacte pendant toute la préparation
  await expect(page.locator('#update-banner')).toContainText('Mise à jour disponible');
  const controllerBefore = await page.evaluate(() => navigator.serviceWorker.controller.scriptURL);
  expect(controllerBefore).toMatch(/sw\.js/);
  await page.locator('#update-reload').click();
  await expect.poll(() => H.cacheNames(page), { timeout: 20000 }).toEqual([H.CACHE]); // v20 supprimée APRÈS l'activation
  await page.waitForLoadState('load');
  await expect(page.locator('#update-banner')).toHaveCount(0);
  expect(await H.generationState(page)).toMatchObject({ activeGeneration: H.GENERATION, complete: true });
  // Utilisation hors ligne APRÈS la migration, depuis la nouvelle génération
  await context.setOffline(true);
  await page.goto(site.url('workout.html'));
  await expect(page.locator('#start-btn')).toBeEnabled();
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
});

test('échec de migration puis reprise ultérieure : l\'ancienne installation reste intacte, aucun bandeau, la nouvelle tentative réussit', async ({ page, context, site }) => {
  site.override['sw.js'] = H.OLD_SW_V20;
  await page.goto(site.url('index.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => H.cacheSize(page, 'homefit-coach-v20'), { timeout: 20000 }).toBeGreaterThan(90);
  await setProfile(page);
  delete site.override['sw.js'];
  site.status['js/recap.js'] = 500;
  await H.updateCheck(page).catch(() => {});
  await page.waitForTimeout(2500);
  expect(await H.cacheNames(page)).toEqual(['homefit-coach-v20']); // aucune génération partielle ; v20 intacte
  await expect(page.locator('#update-banner')).toHaveCount(0);
  await context.setOffline(true);
  await page.goto(site.url('workout.html')); // l'installation existante fonctionne toujours hors ligne
  await expect(page.locator('#start-btn')).toBeEnabled();
  await context.setOffline(false);
  delete site.status['js/recap.js'];
  await H.updateCheck(page);
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  await expect(page.locator('#update-banner')).toContainText('Mise à jour disponible');
});

test('redémarrage du navigateur pendant la préparation : un cache incomplet laissé en place est reconstruit proprement', async ({ page, context, site }) => {
  site.override['sw.js'] = H.OLD_SW_V20;
  await page.goto(site.url('index.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => H.cacheSize(page, 'homefit-coach-v20'), { timeout: 20000 }).toBeGreaterThan(90);
  delete site.override['sw.js'];
  // Reste d'une préparation interrompue : cache de la génération avec UNE seule ressource, sans marqueur
  await page.evaluate(async (name) => { await (await caches.open(name)).put(new URL('index.html', location.href).href, new Response('reste partiel')); }, H.CACHE);
  await H.updateCheck(page);
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  const index = await page.evaluate(async (name) => (await (await caches.open(name)).match(new URL('index.html', location.href).href)).text(), H.CACHE);
  expect(index).not.toBe('reste partiel');
  expect(index).toContain('<html');
});

// ───────────── Préparation sans exposition, bandeau, séance ─────────────

test('préparation sans exposition : pendant la préparation, les pages continuent de recevoir la génération active', async ({ page, context, site }) => {
  await install(page, site);
  const variant = NEW_GEN();
  site.deploy(variant);
  site.delay['js/storage.js'] = 1800;
  await H.updateCheck(page);
  await page.waitForTimeout(700); // préparation en cours (une ressource est retardée)
  expect(await bodyOf(page, 'js/recap.js')).not.toContain(MARK); // la nouvelle génération n'est PAS exposée
  await H.waitComplete(page, variant);
  expect(await bodyOf(page, 'js/recap.js')).not.toContain(MARK); // ni quand elle est prête : l'activation reste à décider
  expect(await H.cacheNames(page)).toEqual([H.CACHE, variant.cache].sort());
  expect((await H.generationState(page)).activeGeneration).toBe(H.GENERATION);
});

test('bandeau : « Mise à jour disponible » apparaît, « Plus tard » le masque, aucun rechargement forcé', async ({ page, context, site }) => {
  await install(page, site);
  await page.evaluate(() => { window.__marker = 'avant'; });
  const variant = NEW_GEN();
  site.deploy(variant);
  await H.updateCheck(page);
  await H.waitComplete(page, variant);
  await expect(page.locator('#update-banner')).toContainText('Mise à jour disponible');
  await expect(page.locator('#update-reload')).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => window.__marker)).toBe('avant'); // aucune actualisation brutale
  await page.locator('#update-later').click();
  await expect(page.locator('#update-banner')).toHaveCount(0);
  expect(await page.evaluate(() => window.__marker)).toBe('avant');
});

test('bandeau : « Recharger » applique la nouvelle génération ; le comportement hors ligne est cohérent ensuite', async ({ page, context, site }) => {
  await install(page, site);
  const variant = NEW_GEN();
  site.deploy(variant);
  await H.updateCheck(page);
  await H.waitComplete(page, variant);
  await context.setOffline(true); // la génération est déjà entièrement préparée : l'application peut être appliquée sans réseau
  const reloaded = page.waitForEvent('load');
  await page.locator('#update-reload').click();
  await reloaded;
  await expect.poll(async () => (await H.generationState(page).catch(() => null))?.activeGeneration, { timeout: 10000 }).toBe(variant.generation);
  expect(await bodyOf(page, 'js/recap.js')).toContain(MARK);
  expect(await H.cacheNames(page)).toEqual([variant.cache]);
  await page.goto(site.url('workout.html'));
  await expect(page.locator('#start-btn')).toBeEnabled();
});

test('séance en cours : jamais interrompue en silence ; « Recharger » demande une confirmation', async ({ page, context, site }) => {
  await install(page, site);
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
  await page.evaluate(() => { window.__marker = 'séance'; });
  const variant = NEW_GEN();
  site.deploy(variant);
  await H.updateCheck(page);
  await H.waitComplete(page, variant);
  await expect(page.locator('#update-banner')).toContainText('Mise à jour disponible');
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => window.__marker)).toBe('séance');
  await expect(page.locator('#view-work')).toBeVisible();
  // Confirmation refusée : rien ne change
  page.once('dialog', (d) => d.dismiss());
  await page.locator('#update-reload').click();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__marker)).toBe('séance');
  expect((await H.generationState(page)).activeGeneration).toBe(H.GENERATION);
  // Confirmation acceptée : la mise à jour s'applique
  page.once('dialog', (d) => d.accept());
  const reloaded = page.waitForEvent('load');
  await page.locator('#update-reload').click();
  await reloaded;
  await expect.poll(async () => (await H.generationState(page).catch(() => null))?.activeGeneration, { timeout: 15000 }).toBe(variant.generation);
});

test('avant la séance suivante : une mise à jour prête est appliquée au démarrage, avant que la séance ne commence', async ({ page, context, site }) => {
  await install(page, site);
  await page.evaluate(() => { window.__marker = 'avant'; });
  const variant = NEW_GEN();
  site.deploy(variant);
  await H.updateCheck(page);
  await H.waitComplete(page, variant);
  const reloaded = page.waitForEvent('load');
  await page.locator('#start-btn').click(); // moment sûr : aucune séance en cours
  await reloaded;
  await expect.poll(async () => (await H.generationState(page).catch(() => null))?.activeGeneration, { timeout: 15000 }).toBe(variant.generation);
  expect(await page.evaluate(() => window.__marker)).toBeUndefined(); // la page a été rechargée
  await expect(page.locator('#view-work')).toBeHidden(); // la séance n'a pas démarré : la personne relance sur la nouvelle version
  await expect(page.locator('#start-btn')).toBeEnabled();
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
});

// ───────────── Plusieurs onglets, pause technique ─────────────

test('plusieurs onglets : l\'onglet resté sur l\'ancienne génération reste cohérent ; elle n\'est supprimée qu\'après son rechargement', async ({ page, context, site }) => {
  await install(page, site);
  const tabB = await context.newPage();
  await tabB.goto(site.url('dashboard.html'));
  await tabB.evaluate(() => navigator.serviceWorker.ready);
  const variant = NEW_GEN();
  site.deploy(variant);
  await H.updateCheck(tabB);
  await H.waitComplete(tabB, variant);
  const reloadedB = tabB.waitForEvent('load'); // l'application applique la nouvelle génération puis se recharge
  await tabB.locator('#update-reload').click();
  await reloadedB;
  await expect.poll(async () => (await H.generationState(tabB).catch(() => null))?.activeGeneration, { timeout: 15000 }).toBe(variant.generation);
  // L'onglet A est toujours sur l'ancienne génération : ses ressources restent celles de l'ancienne génération
  expect(await bodyOf(page, 'js/recap.js')).not.toContain(MARK);
  expect(await bodyOf(tabB, 'js/recap.js')).toContain(MARK);
  expect(await H.cacheNames(page)).toEqual([H.CACHE, variant.cache].sort()); // l'ancienne n'est pas supprimée : l'onglet A en dépend
  const stateA = await H.generationState(page);
  expect(stateA).toMatchObject({ pinnedGeneration: H.GENERATION, activeGeneration: variant.generation, complete: true });
  await expect(page.locator('#update-banner')).toContainText('Mise à jour appliquée');
  await expect(page.locator('#tab-pause-overlay')).toHaveCount(0); // même version de politique : aucune pause
  // L'onglet A se recharge : il passe sur la nouvelle génération, l'ancienne peut enfin être nettoyée
  await page.reload();
  await expect.poll(() => H.cacheNames(page), { timeout: 15000 }).toEqual([variant.cache]);
});

test('pause d\'onglet : mise à jour incompatible (autre version de politique) détectée pendant une séance → arrêt, effacement, aucun verrou', async ({ page, context, site }) => {
  await install(page, site);
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('hfc_inprogress', JSON.stringify({ date: 'x', title: 'Séance', exercises: [{ id: 'squat' }], savedAt: Date.now() })));
  const keysBefore = await page.evaluate(() => Object.keys(localStorage).sort());
  const tabB = await context.newPage();
  await tabB.goto(site.url('dashboard.html'));
  await tabB.evaluate(() => navigator.serviceWorker.ready);
  const variant = POLICY_V2();
  site.deploy(variant);
  await H.updateCheck(tabB);
  await H.waitComplete(tabB, variant);
  await expect(page.locator('#update-banner')).toContainText('Mise à jour disponible');
  await expect(page.locator('#tab-pause-overlay')).toHaveCount(0); // préparée seulement : l'onglet A n'est pas touché
  await tabB.locator('#update-reload').click(); // un autre onglet applique la mise à jour incompatible
  await expect(page.locator('#tab-pause-overlay')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#tab-pause-overlay')).toContainText('Recharge l’application');
  // La séance en cours est effacée et ne peut pas repartir
  expect(await page.evaluate(() => localStorage.getItem('hfc_inprogress'))).toBeNull();
  expect(await page.evaluate(() => sessionHalted)).toBe(true);
  expect(await page.evaluate(() => window.__hfActivityRunning)).toBe(false);
  // Aucune donnée médicale ni verrou persistant : aucune nouvelle clé de stockage, rien dans sessionStorage
  const keysAfter = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(keysAfter).toEqual(keysBefore.filter((k) => k !== 'hfc_inprogress'));
  expect(await page.evaluate(() => sessionStorage.length)).toBeLessThanOrEqual(0);
  expect(keysAfter.join(',')).not.toMatch(/lock|pause|verrou|medical|symptom/i);
  // Le rechargement rétablit un fonctionnement normal sur une génération cohérente (aucun délai)
  await page.locator('#tab-pause-reload').click();
  await page.waitForLoadState('load');
  await expect(page.locator('#tab-pause-overlay')).toHaveCount(0);
  await expect(page.locator('#start-btn')).toBeEnabled();
  expect(await page.evaluate(() => SAFETY_POLICY_VERSION)).toBe(2);
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
});

test('pause d\'onglet : génération disparue pendant l\'usage → aucune activité ne démarre, les entrées sont indisponibles', async ({ page, context, site }) => {
  await install(page, site);
  await page.evaluate(async (name) => { await caches.delete(name); }, H.CACHE); // cache évincé : la génération n'est plus cohérente
  await page.locator('#start-btn').click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator('#tab-pause-overlay')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#view-work')).toBeHidden();
  await expect(page.locator('#start-btn')).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('hfc_inprogress'))).toBeNull();
});

test('pause d\'onglet : Kegel — la routine en cours s\'arrête et ne s\'enregistre pas', async ({ page, context, site }) => {
  await install(page, site);
  await page.goto(site.url('kegel.html'));
  await page.locator('#start-kegel-btn').click();
  await expect(page.locator('#view-session')).toBeVisible();
  const tabB = await context.newPage();
  await tabB.goto(site.url('dashboard.html'));
  await tabB.evaluate(() => navigator.serviceWorker.ready);
  const variant = POLICY_V2();
  site.deploy(variant);
  await H.updateCheck(tabB);
  await H.waitComplete(tabB, variant);
  await tabB.locator('#update-reload').click();
  await expect(page.locator('#tab-pause-overlay')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => kegelHalted)).toBe(true);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => localStorage.getItem('hfc_kegel_sessions'))).toBeNull();
});

// ───────────── Échec d'une ressource de sécurité ─────────────

test('ressource de sécurité invalide : la préparation échoue, l\'ancienne génération reste active, aucun bandeau', async ({ page, context, site }) => {
  await install(page, site);
  const variant = NEW_GEN();
  site.deploy(variant);
  site.override['js/safety-policy.js'] = 'const SAFETY_POLICY_VERSION = 1; /* contenu altéré */';
  await H.updateCheck(page).catch(() => {});
  await page.waitForTimeout(2500);
  expect(await H.cacheNames(page)).toEqual([H.CACHE]);
  await expect(page.locator('#update-banner')).toHaveCount(0);
  expect((await H.generationState(page)).activeGeneration).toBe(H.GENERATION);
});

// ───────────── Composants de sécurité incohérents côté page ─────────────

test('version de sécurité incohérente côté page : le moteur refuse tout, aucune séance ne démarre', async ({ page, context, site }) => {
  // Le serveur publie un safety.js d'une autre version de politique que le reste (déploiement incohérent) ; le Service Worker refuserait
  // cette génération (empreinte), et le moteur refuse de toute façon d'autoriser quoi que ce soit.
  site.override['js/safety.js'] = H.read('js/safety.js').replace('{ safety: 1 }', '{ safety: 2 }');
  await page.addInitScript((safety) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'T', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety }));
    localStorage.setItem('hfc_settings', JSON.stringify({ trainingDays: [0, 1, 2, 3, 4, 5, 6], equipment: ['chaise'] })); }, NONE);
  await page.goto(site.url('workout.html'));
  await expect(page.locator('#start-btn')).toBeDisabled();
  const reasons = await page.evaluate(() => evaluateSafetyPolicy(getProfile(), { action: 'start-training' }).reasons);
  expect(reasons).toContain('components-inconsistent');
  await page.goto(site.url('kegel.html'));
  await expect(page.locator('#start-kegel-btn')).toBeDisabled();
  await expect(page.locator('#view-session')).toBeHidden();
});

test('pause d\'onglet : une SEULE ressource disparue de la génération (marqueur intact) suffit à bloquer le démarrage', async ({ page, context, site }) => {
  await install(page, site);
  await page.evaluate(async (name) => { await (await caches.open(name)).delete(new URL('js/recap.js', location.href).href); }, H.CACHE);
  expect(await H.generationState(page)).toMatchObject({ complete: false, pinnedPolicyVersion: 1 });
  await page.locator('#start-btn').click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator('#tab-pause-overlay')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#view-work')).toBeHidden();
});

test('pause d\'onglet : une séance en pause enregistrée est effacée même sur une page sans séance (accueil)', async ({ page, context, site }) => {
  await install(page, site);
  await page.goto(site.url('dashboard.html'));
  await page.evaluate(() => localStorage.setItem('hfc_inprogress', JSON.stringify({ date: 'x', title: 'Séance', exercises: [{ id: 'squat' }], savedAt: Date.now() })));
  const tabB = await context.newPage();
  await tabB.goto(site.url('index.html'));
  await tabB.evaluate(() => navigator.serviceWorker.ready);
  const variant = POLICY_V2();
  site.deploy(variant);
  await H.updateCheck(tabB);
  await H.waitComplete(tabB, variant);
  const reloadedB = tabB.waitForEvent('load');
  await tabB.locator('#update-reload').click();
  await reloadedB;
  await expect(page.locator('#tab-pause-overlay')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => localStorage.getItem('hfc_inprogress'))).toBeNull();
});

test('mise à jour prête : jamais appliquée par le démarrage d\'une activité quand une activité est déjà en cours', async ({ page, context, site }) => {
  await install(page, site);
  await page.evaluate(() => { window.__marker = 'séance'; });
  const variant = NEW_GEN();
  site.deploy(variant);
  await H.updateCheck(page);
  await H.waitComplete(page, variant);
  await expect(page.locator('#update-banner')).toContainText('Mise à jour disponible');
  const blocked = await page.evaluate(async () => { window.__hfActivityRunning = true; return applyUpdateBeforeActivity(); });
  expect(blocked).toBe(false); // on ne bloque pas une activité en cours...
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__marker)).toBe('séance'); // ...et on ne recharge pas
  expect((await H.generationState(page)).activeGeneration).toBe(H.GENERATION);
});

// ───────────── Anciens onglets (installation v20) ─────────────

// Un onglet ouvert alors que l'ancien worker v20 contrôlait la page : pas de marquage ?g=, pas de déclaration de génération.
async function legacyTab(page, context, site) {
  site.override['sw.js'] = H.OLD_SW_V20;
  await page.goto(site.url('index.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => H.cacheSize(page, 'homefit-coach-v20'), { timeout: 20000 }).toBeGreaterThan(90);
  await setProfile(page);
  await page.goto(site.url('workout.html'));
  await expect(page.locator('#start-btn')).toBeEnabled();
  expect(await page.evaluate(() => HF_PAGE_GENERATION)).toBeNull(); // page de l'ancienne installation : génération inconnue
  // L'ancien worker reste « déployé » jusqu'au déploiement simulé (applyInOtherTab) : aucune vérification de mise à jour en cours ne peut le remplacer plus tôt.
}
async function applyInOtherTab(context, site, variant) {
  delete site.override['sw.js']; // le nouveau déploiement remplace l'ancien worker v20
  const tabB = await context.newPage();
  await tabB.goto(site.url('dashboard.html'));
  await tabB.evaluate(() => navigator.serviceWorker.ready);
  if (variant) site.deploy(variant);
  await H.updateCheck(tabB);
  await H.waitComplete(tabB, variant || { cache: H.CACHE, manifest: H.MANIFEST });
  const reloaded = tabB.waitForEvent('load');
  await tabB.locator('#update-reload').click();
  await reloaded;
  return tabB;
}

test('ancien onglet v20 : ses ressources déjà chargées ne changent pas, aucune pause à tort, la navigation suivante rejoint la nouvelle génération sans mélange', async ({ page, context, site }) => {
  await legacyTab(page, context, site);
  await page.evaluate(() => { window.__marker = 'ancien onglet'; });
  const loadedScripts = await page.evaluate(() => [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')));
  expect(loadedScripts.some((s) => s.includes('?g='))).toBe(false); // l'ancien onglet n'a pas de marquage
  const tabB = await applyInOtherTab(context, site, null);
  await expect.poll(async () => (await H.generationState(tabB).catch(() => null))?.activeGeneration, { timeout: 15000 }).toBe(H.GENERATION);
  // Onglet A : intact, cohérent (mêmes composants, même version de politique), ni rechargé ni mis en pause
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__marker)).toBe('ancien onglet');
  expect(await page.evaluate(() => [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')))).toEqual(loadedScripts);
  expect(await page.evaluate(() => safetyComponentsCoherent())).toBe(true);
  await expect(page.locator('#tab-pause-overlay')).toHaveCount(0);
  await expect(page.locator('#start-btn')).toBeEnabled();
  // La navigation suivante rejoint la nouvelle génération : TOUS les scripts et styles du document portent la même génération
  await page.goto(site.url('dashboard.html'));
  const tags = await page.evaluate(() => [...document.querySelectorAll('script[src], link[href]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((u) => !/^https?:/.test(u)));
  const generations = new Set(tags.map((u) => (u.match(/\?g=(g-[0-9a-f]{16})/) || [])[1]));
  expect([...generations]).toEqual([H.GENERATION]);
  expect(await page.evaluate(() => HF_PAGE_GENERATION)).toBe(H.GENERATION);
  expect(await H.cacheNames(page)).toEqual([H.CACHE]); // l'ancienne installation v20 est supprimée après l'activation
});

test('ancien onglet v20 en pleine séance : une mise à jour de politique incompatible arrête l\'activité et efface la séance', async ({ page, context, site }) => {
  await legacyTab(page, context, site);
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible({ timeout: 15000 }); // un ancien worker ne répond pas à GET_STATE : attente bornée avant démarrage
  await page.evaluate(() => localStorage.setItem('hfc_inprogress', JSON.stringify({ date: 'x', title: 'Séance', exercises: [{ id: 'squat' }], savedAt: Date.now() })));
  await applyInOtherTab(context, site, POLICY_V2());
  await expect(page.locator('#tab-pause-overlay')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => localStorage.getItem('hfc_inprogress'))).toBeNull();
  expect(await page.evaluate(() => sessionHalted)).toBe(true);
  await expect(page.locator('#start-btn')).toBeDisabled();
});

test('onglet v20 avant migration : la génération n\'est pas vérifiable par le worker, mais les composants le sont — un composant incohérent ferme tout', async ({ page, context, site }) => {
  site.override['sw.js'] = H.OLD_SW_V20;
  site.override['js/safety-intensity.js'] = H.read('js/safety-intensity.js').replace('{ intensity: 1 }', '{ intensity: 2 }');
  await page.goto(site.url('index.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await setProfile(page);
  await page.goto(site.url('workout.html'));
  expect(await H.generationState(page).catch(() => null)).toBeNull(); // l'ancien worker ne répond pas à GET_STATE
  await expect(page.locator('#start-btn')).toBeDisabled();
  expect(await page.evaluate(() => evaluateSafetyPolicy(getProfile(), { action: 'start-training' }).reasons)).toContain('components-inconsistent');
});
