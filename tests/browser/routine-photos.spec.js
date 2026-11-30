// Échauffements et étirements illustrés par de vraies photos OU par des dessins propres à l'application (4 résolutions) : fiche, séance, bibliothèque. Les images doivent se charger
// réellement (pas d'image cassée) et l'icône n'est plus utilisée pour ces exercices.
const { test, expect } = require('@playwright/test');

const PHOTO = [
  ['rotations-bras', 'Rotations des bras'],
  ['etirement-epaules', 'Étirement des épaules'],
  ['posture-enfant', 'Posture de l’enfant'],
];

async function seed(page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Photos', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety: { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' } }));
    localStorage.setItem('hfc_settings', JSON.stringify({ theme: 'light', warmup: true, cooldown: true, restSeconds: 30, prepSeconds: 0, trainingDays: [0, 1, 2, 3, 4, 5, 6], equipment: ['chaise', 'charges', 'elastique'] }));
  });
}
const loaded = (page, selector) => page.evaluate(async (sel) => {
  const imgs = [...document.querySelectorAll(sel)];
  await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
  return imgs.map((i) => i.naturalWidth);
}, selector);

for (const [id, name] of PHOTO) {
  test(`fiche « ${name} » : deux photos réelles, plus d'icône`, async ({ page }) => {
    await seed(page);
    await page.goto(`/exercise.html?id=${id}`);
    await expect(page.locator('.exo-photo img')).toHaveCount(2);
    expect((await loaded(page, '.exo-photo img')).every((w) => w >= 800)).toBe(true);
    await expect(page.locator('.exo-photo img').first()).toHaveAttribute('src', `images/exercises/${id}-0.jpg`);
    await expect(page.locator('.illustration')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test(`séance : « ${name} » affiché avec ses photos`, async ({ page }) => {
    await seed(page);
    await page.goto('/workout.html');
    await page.locator('#start-btn').click();
    await expect(page.locator('#view-work')).toBeVisible(); // la séance est réellement démarrée avant d'y insérer une étape
    await page.evaluate((exId) => {
      if (activeTimer) activeTimer.cancel();
      queue.splice(queueIndex, 0, { exercise: { id: exId, sets: 1, holdSeconds: 30 }, setIndex: 1, phase: 'warmup', phaseLabel: 'Test' });
      runStep();
    }, id);
    await expect(page.locator('#work-exercise-name')).toHaveText(name);
    await expect(page.locator('#work-illustration .exo-photo img')).toHaveCount(2);
    expect((await loaded(page, '#work-illustration img')).every((w) => w >= 800)).toBe(true);
  });
}

test('bibliothèque : miniatures réelles pour les exercices illustrés', async ({ page }) => {
  await seed(page);
  await page.goto('/library.html');
  for (const [id] of PHOTO) {
    const thumb = page.locator(`img.lib-thumb[src="images/thumbs/${id}.jpg"]`);
    await expect(thumb).toHaveCount(1);
    await thumb.scrollIntoViewIfNeeded();
    expect(await thumb.evaluate((i) => new Promise((r) => (i.complete ? r(i.naturalWidth) : (i.onload = () => r(i.naturalWidth), i.onerror = () => r(0)))))).toBeGreaterThanOrEqual(100);
  }
});

// ───────────── Dessins propres à l'application (exercices sans photo libre correspondant à la consigne) ─────────────
const DRAWN = [
  ['genoux-hauts', 'Montées de genoux'],
  ['jumping-jacks', 'Jumping Jacks'],
  ['rotations-hanches', 'Rotations des hanches'],
  ['etirement-quadriceps', 'Étirement des cuisses'],
  ['etirement-ischios', 'Étirement arrière de cuisse'],
  ['etirement-pectoraux', 'Étirement des pectoraux'],
];

for (const [id, name] of DRAWN) {
  test(`fiche « ${name} » : dessin en deux positions, texte alternatif, plus d'icône`, async ({ page }) => {
    await seed(page);
    await page.goto(`/exercise.html?id=${id}`);
    const media = page.locator('.exo-drawn');
    await expect(media).toHaveCount(1);
    await expect(media).toHaveAttribute('role', 'img');
    expect(((await media.getAttribute('aria-label')) || '').length).toBeGreaterThan(60);
    await expect(media.locator('.frame')).toHaveCount(2);
    await expect(media.locator('svg')).toHaveCount(2);
    await expect(media.locator('svg path.dr-body').first()).toBeAttached();
    await expect(page.locator('.illustration')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = await media.boundingBox();
    expect(box.width).toBeGreaterThan(150);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  });

  test(`séance : « ${name} » affiché avec son dessin`, async ({ page }) => {
    await seed(page);
    await page.goto('/workout.html');
    await page.locator('#start-btn').click();
    await expect(page.locator('#view-work')).toBeVisible();
    await page.evaluate((exId) => {
      if (activeTimer) activeTimer.cancel();
      queue.splice(queueIndex, 0, { exercise: { id: exId, sets: 1, holdSeconds: 30 }, setIndex: 1, phase: 'warmup', phaseLabel: 'Test' });
      runStep();
    }, id);
    await expect(page.locator('#work-exercise-name')).toHaveText(name);
    await expect(page.locator('#work-illustration .exo-drawn .frame')).toHaveCount(2);
  });
}

test('bibliothèque : miniatures dessinées pour les exercices sans photo, plus d\'icône pour eux', async ({ page }) => {
  await seed(page);
  await page.goto('/library.html');
  for (const [, name] of DRAWN) {
    const item = page.locator('a.exercise-item', { hasText: name }).first();
    await expect(item.locator('.lib-thumb-drawn svg')).toHaveCount(1);
    await expect(item.locator('.emoji')).toHaveCount(0);
  }
});

test('la photo reste prioritaire : un exercice photographié n\'est jamais remplacé par un dessin', async ({ page }) => {
  await seed(page);
  await page.goto('/exercise.html?id=posture-enfant');
  await expect(page.locator('.exo-photo img')).toHaveCount(2);
  await expect(page.locator('.exo-drawn')).toHaveCount(0);
});

test('mouvement réduit : les deux positions sont affichées côte à côte (sans animation)', async ({ page }) => {
  await seed(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/exercise.html?id=jumping-jacks');
  const frames = page.locator('.exo-drawn .frame');
  await expect(frames).toHaveCount(2);
  const [a, b] = await Promise.all([frames.nth(0).boundingBox(), frames.nth(1).boundingBox()]);
  expect(b.x).toBeGreaterThan(a.x + a.width - 2);
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  expect(await frames.nth(1).evaluate((f) => getComputedStyle(f).opacity)).toBe('1');
});

for (const theme of ['light', 'dark']) {
  test(`thème ${theme} : le dessin reste lisible (contraste du trait sur le fond ≥ 3:1)`, async ({ page }) => {
    await seed(page);
    await page.addInitScript((t) => { const s = JSON.parse(localStorage.getItem('hfc_settings')); s.theme = t; localStorage.setItem('hfc_settings', JSON.stringify(s)); }, theme);
    await page.goto('/exercise.html?id=etirement-quadriceps');
    await page.waitForTimeout(500); // transition de couleur du thème
    const ratio = await page.evaluate(() => {
      const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const stroke = parse(getComputedStyle(document.querySelector('.exo-drawn svg .dr-body')).stroke);
      const prop = parse(getComputedStyle(document.querySelector('.exo-drawn svg .dr-prop')).stroke);
      const bg = parse(getComputedStyle(document.querySelector('.exo-drawn')).backgroundColor);
      const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
      return { figure: cr(stroke, bg), prop: cr(prop, bg) };
    });
    expect(ratio.figure).toBeGreaterThanOrEqual(3);
    expect(ratio.prop).toBeGreaterThanOrEqual(3);
  });
}
