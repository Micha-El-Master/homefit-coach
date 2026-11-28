// Premier chargement SANS Service Worker (sous-lot 0b-5, vérifications finales) : l'absence de contrôle de génération n'est PAS une permission.
// Le moteur vérifie lui-même la présence et la cohérence des composants de sécurité ; une porte d'entrée vers une activité physique n'est
// proposée que si le moteur ET l'interface de sécurité (confirmation, signal « Douleur ou malaise ») sont chargés et de la bonne version.
const base = require('@playwright/test');
const H = require('./helpers-sw');
const { expect } = base;

const test = base.test.extend({
  site: async ({}, use) => { const site = await H.startSite(); await use(site); await site.close(); },
});
test.use({ serviceWorkers: 'block' }); // aucun Service Worker : ni précache, ni marquage ?g=, ni contrôle de génération

const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };
async function seed(page) {
  await page.addInitScript((safety) => {
    if (sessionStorage.getItem('__s')) return;
    sessionStorage.setItem('__s', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Premier chargement', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety }));
    localStorage.setItem('hfc_settings', JSON.stringify({ warmup: false, cooldown: false, restSeconds: 45, trainingDays: [0, 1, 2, 3, 4, 5, 6], equipment: ['chaise', 'charges', 'elastique'] }));
  }, NONE);
}
const PAGES = [
  ['séance', 'workout.html', '#start-btn', '#view-work'],
  ['Kegel', 'kegel.html', '#start-kegel-btn', '#view-session'],
  ['test de niveau', 'test.html', '#lt-start', '#view-test'],
];
const SAFETY_SCRIPTS = ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js', 'js/safety-ui.js'];

async function nothingStarts(page, button, view) {
  await page.locator(button).click({ force: true, timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(400);
  await expect(page.locator(view)).toBeHidden();
  for (const key of ['hfc_inprogress', 'hfc_kegel_sessions', 'hfc_sessions']) expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
}

test('premier chargement cohérent sans Service Worker : l\'application fonctionne (le contrôle de génération absent n\'empêche rien)', async ({ page, site }) => {
  await seed(page);
  await page.goto(site.url('workout.html'));
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  expect(await page.evaluate(() => HF_PAGE_GENERATION)).toBeNull(); // génération inconnue : aucun marquage
  expect(await page.evaluate(() => safetyComponentsCoherent())).toBe(true);
  await expect(page.locator('#start-btn')).toBeEnabled();
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
});

for (const script of SAFETY_SCRIPTS) {
  for (const [label, url, button, view] of PAGES) {
    test(`script de sécurité manquant (${script}) : ${label} — aucune activité ne démarre`, async ({ page, site }) => {
      site.status[script] = 404;
      await seed(page);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(site.url(url));
      await expect(page.locator(button)).toBeDisabled();
      await nothingStarts(page, button, view);
    });
  }
}

test('script de sécurité manquant : la page d\'accueil ne propose aucun lien vers une séance', async ({ page, site }) => {
  site.status['js/safety-policy.js'] = 404;
  await seed(page);
  await page.goto(site.url('dashboard.html'));
  await expect(page.locator('#today-cta')).toContainText('Indisponible');
  expect(await page.locator('#today-cta').getAttribute('href')).toBeNull();
});

// Composants d'une autre version : le moteur refuse tout ; l'interface de sécurité d'une autre version ferme aussi les portes d'entrée.
for (const [file, name] of [['js/safety.js', 'safety'], ['js/safety-intensity.js', 'intensity'], ['js/safety-ui.js', 'ui']]) {
  test(`composant de sécurité d'une autre version (${name}) : séance, Kegel et test de niveau restent fermés`, async ({ page, site }) => {
    site.override[file] = H.read(file).replace(new RegExp(`\\{ ${name}: 1 \\}`), `{ ${name}: 2 }`);
    await seed(page);
    for (const [, url, button, view] of PAGES) {
      await page.goto(site.url(url));
      await expect(page.locator(button)).toBeDisabled();
      await nothingStarts(page, button, view);
    }
    if (name !== 'ui') expect(await page.evaluate(() => evaluateSafetyPolicy(getProfile(), { action: 'start-training' }).reasons)).toContain('components-inconsistent');
  });
}

test('premier chargement : le moteur illisible (erreur de syntaxe) ne laisse aucune porte ouverte', async ({ page, site }) => {
  site.override['js/safety-policy.js'] = 'const SAFETY_POLICY_VERSION = ;'; // script servi tronqué / corrompu
  await seed(page);
  for (const [, url, button, view] of PAGES) {
    await page.goto(site.url(url));
    await expect(page.locator(button)).toBeDisabled();
    await nothingStarts(page, button, view);
  }
});
