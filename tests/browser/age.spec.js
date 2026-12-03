// Lot 2 — parcours navigateur : date de naissance (inscription, réglages), page « Pour ton âge » (moins de 18 ans), jeûne.
const { test, expect } = require('@playwright/test');

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const yearsAgo = (n, extraDays = 0) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); d.setDate(d.getDate() + extraDays); return iso(d); };
const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };

async function seed(page, profile = {}, settings = {}) {
  await page.addInitScript(({ profile, settings, startDate }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Âge', goal: 'forme', level: 'debutant', startDate, safety: { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' }, ...profile }));
    localStorage.setItem('hfc_settings', JSON.stringify({ warmup: false, cooldown: false, restSeconds: 45, trainingDays: [0, 1, 2, 3, 4, 5, 6], equipment: ['chaise', 'charges', 'elastique'], ...settings }));
  }, { profile, settings, startDate: yearsAgo(0, -1) });
}
const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test('inscription : la date de naissance est demandée, mais un mineur peut s\'inscrire', async ({ page }) => {
  await page.goto('index.html');
  await page.fill('#name', 'Léa');
  await page.locator('#goal-options [data-value="forme"]').click();
  await page.locator('#level-options [data-value="debutant"]').click();
  // sans date : message, pas d'enregistrement
  await page.click('#onboarding-form button[type=submit]');
  await expect(page.locator('#form-error')).toContainText('date de naissance');
  expect(await page.evaluate(() => localStorage.getItem('hfc_profile'))).toBeNull();
  // date future : refusée
  await page.fill('#birthdate', iso(new Date(Date.now() + 5 * 86400000)));
  await page.click('#onboarding-form button[type=submit]');
  await expect(page.locator('#form-error')).toBeVisible();
  // mineur : inscription acceptée, page dédiée
  await page.fill('#birthdate', yearsAgo(15));
  await page.click('#onboarding-form button[type=submit]');
  await page.waitForURL(/dashboard\.html|mineurs\.html|test\.html/);
  const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_profile')));
  expect(profile.birthDate).toBe(yearsAgo(15));
  expect(profile.derived).toBeUndefined();
});

test('mineur : le tableau de bord mène à la page « Pour ton âge » ; seule la récupération est proposée', async ({ page }) => {
  await seed(page, { birthDate: yearsAgo(16) });
  await page.goto('dashboard.html');
  await page.waitForURL(/mineurs\.html/);
  await expect(page.locator('#minor-card')).toContainText('échauffement');
  await expect(page.locator('#minor-card')).toContainText('étirement');
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.click('#minor-cta');
  await page.waitForURL(/workout\.html/);
  await expect(page.locator('#session-picker')).toBeHidden();
  const ids = await page.evaluate(() => today.exercises.map((e) => e.id));
  expect(ids.length).toBeGreaterThan(0);
  expect(ids).not.toContain('pompes');
  expect(ids).toContain('jumping-jacks');
  expect(ids).toContain('genoux-hauts');
  expect(ids).not.toContain('burpees');
  await expect(page.locator('#start-btn')).toBeEnabled();
});

test('mineur : jeûne et défis physiques indisponibles', async ({ page }) => {
  await seed(page, { birthDate: yearsAgo(16) }, { fasts: [{ start: iso(new Date()), days: 3 }] });
  await page.goto('jeune.html');
  await expect(page.locator('#fast-minor')).toBeVisible();
  await expect(page.locator('#fast-add')).toBeHidden();
  expect(await page.evaluate(() => getFasts().length)).toBe(0);
});

test('adulte de 18 ans pile : tableau de bord normal ; la page mineurs renvoie à l\'accueil', async ({ page }) => {
  await seed(page, { birthDate: yearsAgo(18) });
  await page.goto('dashboard.html');
  await expect(page.locator('#today-title')).toBeVisible();
  expect(page.url()).toContain('dashboard.html');
  await page.goto('mineurs.html');
  await page.waitForURL(/dashboard\.html/);
});

test('un jour avant les 18 ans : mineur', async ({ page }) => {
  await seed(page, { birthDate: yearsAgo(18, 1) });
  await page.goto('dashboard.html');
  await page.waitForURL(/mineurs\.html/);
});

test('profil sans date de naissance : adulte, invitation à la renseigner ; réglages : saisie puis passage mineur', async ({ page }) => {
  await seed(page, {});
  await page.goto('dashboard.html');
  await expect(page.locator('#birth-prompt')).toBeVisible();
  await expect(page.locator('#today-title')).toBeVisible();
  await page.goto('settings.html');
  await expect(page.locator('#birthdate-input')).toHaveValue('');
  await page.fill('#birthdate-input', yearsAgo(40));
  await expect(page.locator('#birth-desc')).toContainText('Enregistrée');
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_profile')))).birthDate).toBe(yearsAgo(40));
  await page.goto('dashboard.html');
  await expect(page.locator('#birth-prompt')).toBeHidden();
  await page.goto('settings.html');
  await page.fill('#birthdate-input', yearsAgo(12));
  await page.waitForURL(/mineurs\.html/);
});

test('senior : séance sans exercice de haute intensité, message d\'âge affiché', async ({ page }) => {
  await seed(page, { birthDate: yearsAgo(70) });
  await page.goto('dashboard.html');
  await expect(page.locator('#safety-policy-messages')).toContainText('65 ans');
  await page.goto('workout.html');
  const ids = await page.evaluate(() => today.exercises.map((e) => e.id));
  ['burpees', 'mountain-climbers', 'star-jump', 'squat-jump', 'jumping-jacks', 'genoux-hauts', 'pike-pushup'].forEach((id) => expect(ids).not.toContain(id));
});

test('jeûne de 3 jours + avis professionnel : récupération douce seulement, sans séance d\'effort', async ({ page }) => {
  await seed(page, { safety: { status: 'declared', responded: true, limitations: ['professional_advice'], declined: false, professionalAdvice: true } }, { fasts: [{ start: iso(new Date()), days: 3 }] });
  await page.goto('dashboard.html');
  await expect(page.locator('#today-title')).toContainText('Jeûne');
  await page.goto('workout.html');
  expect(await page.evaluate(() => today.recovery)).toBe(true);
  await expect(page.locator('#start-btn')).toBeEnabled();
});

test('75 ans et plus : exercices d\'équilibre dessinés, avec rappel de l\'appui, et séance peu intense', async ({ page }) => {
  await seed(page, { birthDate: yearsAgo(80) });
  await page.goto('workout.html');
  const ids = await page.evaluate(() => today.exercises.map((e) => e.id));
  expect(ids.filter((id) => ['transfert-poids', 'appui-une-jambe', 'assis-debout-lent'].includes(id))).toHaveLength(3);
  await expect(page.locator('body')).toContainText('près d\'un appui');
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.goto('exercise.html?id=appui-une-jambe');
  await expect(page.locator('.exo-drawn svg')).toHaveCount(2);
  await expect(page.locator('body')).toContainText('chaise');
  expect(await noHorizontalScroll(page)).toBe(true);
});


test('politique de confidentialité : lisible avant l\'inscription (sans profil), sans débordement, retour vers l\'inscription', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await page.goto('confidentialite.html');
  await expect(page.locator('h1')).toContainText('Politique de confidentialité');
  expect(page.url()).toContain('confidentialite.html');
  await expect(page.locator('.back-link')).toHaveAttribute('href', 'index.html');
  await expect(page.locator('#bottom-nav')).toBeHidden();
  await expect(page.locator('#statistiques')).toContainText('120 jours');
  expect(await noHorizontalScroll(page)).toBe(true);
  // depuis l'inscription
  await page.goto('index.html');
  await page.getByRole('link', { name: 'Confidentialité' }).click();
  await expect(page).toHaveURL(/confidentialite\.html/);
});
