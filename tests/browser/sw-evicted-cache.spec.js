// Régression « site en ligne sans style » : si le navigateur évince le cache du Service Worker (téléphone, stockage plein, données effacées),
// la page doit rester ENTIÈREMENT fonctionnelle (style, navigation, code) via le réseau, puis le cache doit se reconstruire.
const base = require('@playwright/test');
const H = require('./helpers-sw');
const { expect } = base;
const test = base.test.extend({
  site: async ({}, use) => { const site = await H.startSite(); await use(site); await site.close(); },
});
const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };
const styled = (page) => page.evaluate(() => ({
  font: getComputedStyle(document.body).fontFamily,
  bg: getComputedStyle(document.body).backgroundColor,
  nav: !!document.querySelector('.bottom-nav'),
  navItems: document.querySelectorAll('.bottom-nav a').length,
}));
const wipeCaches = (page) => page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });

test('cache évincé : la page garde son style et son code, puis le cache est reconstruit', async ({ page, site }) => {
  await page.addInitScript((safety) => {
    if (sessionStorage.getItem('__s')) return;
    sessionStorage.setItem('__s', '1');
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety }));
  }, NONE);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(site.url('dashboard.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  await page.reload();
  const normal = await styled(page);
  expect(normal.font).toContain('apple-system');
  expect(normal.nav).toBe(true);

  await wipeCaches(page);
  await page.reload();
  const evicted = await styled(page);
  expect(evicted).toEqual(normal); // même rendu : feuille de style ET code chargés
  expect(errors).toEqual([]);

  // Réparation : le cache de la génération est reconstruit pour les chargements suivants.
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  await page.reload();
  expect(await styled(page)).toEqual(normal);
});

test('cache évincé : navigation vers d\'autres pages et séance toujours possibles', async ({ page, site }) => {
  await page.addInitScript((safety) => {
    if (sessionStorage.getItem('__s')) return;
    sessionStorage.setItem('__s', '1');
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety }));
  }, NONE);
  await page.goto(site.url('index.html'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  await wipeCaches(page);
  for (const p of ['dashboard', 'workout', 'progress', 'settings']) {
    await page.goto(site.url(`${p}.html`));
    expect((await styled(page)).font).toContain('apple-system');
  }
  await page.goto(site.url('workout.html'));
  await expect(page.locator('#start-btn')).toBeVisible();
});
