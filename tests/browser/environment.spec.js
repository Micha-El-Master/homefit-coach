// Environnements (4 résolutions) : le bandeau « Version de test » n'apparaît QUE sur l'environnement de test ; jamais en production
// ni en développement. Le site de test n'envoie rien à la production, même avec le consentement.
const { test, expect } = require('@playwright/test');

async function seed(page, env) {
  await page.addInitScript(({ env }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Env', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety: { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' } }));
    localStorage.setItem('hfc_settings', JSON.stringify({ theme: 'light', warmup: false, cooldown: false, restSeconds: 30, trainingDays: [0, 1, 2, 3, 4, 5, 6] }));
    if (env) sessionStorage.setItem('hfc_dev_env', env);
  }, { env });
}
const PAGES = ['dashboard', 'workout', 'library', 'settings', 'progress', 'checkin'];

test('environnement de test : bandeau « Version de test » sur chaque page, titre préfixé, sans casser la mise en page', async ({ page }) => {
  await seed(page, 'staging');
  for (const p of PAGES) {
    await page.goto(`/${p}.html`);
    const banner = page.locator('#env-banner');
    await expect(banner).toHaveCount(1);
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Version de test');
    await expect(banner).toHaveAttribute('role', 'note');
    expect(await page.title()).toMatch(/^\[Test\] /);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = await banner.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
    expect(box.height).toBeLessThan(60);
  }
});

test('le bandeau reste visible en défilant (collant en haut)', async ({ page }) => {
  await seed(page, 'staging');
  await page.goto('/library.html');
  await page.evaluate(() => window.scrollTo(0, 800));
  await page.waitForTimeout(200);
  const box = await page.locator('#env-banner').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeLessThan(5);
});

test('production et développement : aucun bandeau, titre inchangé', async ({ page }) => {
  for (const env of ['production', null]) {
    const fresh = await page.context().newPage();
    await seed(fresh, env);
    await fresh.goto('/dashboard.html');
    await expect(fresh.locator('#env-banner')).toHaveCount(0);
    expect(await fresh.title()).not.toMatch(/^\[Test\]/);
    await fresh.close();
  }
});

test('environnement de test : le bandeau n\'est affiché qu\'une fois (pas de doublon au rechargement)', async ({ page }) => {
  await seed(page, 'staging');
  await page.goto('/dashboard.html');
  await page.reload();
  await expect(page.locator('#env-banner')).toHaveCount(1);
  expect((await page.title()).match(/\[Test\]/g)).toHaveLength(1);
});

test('environnement de test : sans consentement, aucune requête vers l\'extérieur, et la carte Analytics propose le choix', async ({ page }) => {
  const seen = [];
  page.on('request', (r) => { if (!r.url().includes('127.0.0.1:4173')) seen.push(r.url()); });
  await seed(page, 'staging');
  for (const p of ['dashboard', 'workout', 'settings']) await page.goto(`/${p}.html`);
  await expect(page.locator('#analytics-desc')).toContainText('question d\'âge');
  await page.waitForTimeout(300);
  expect(seen).toEqual([]);
});
