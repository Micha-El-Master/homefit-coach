// Préparation avant un exercice minuté (4 résolutions) : compte à rebours « Prépare-toi » avant les maintiens, échauffements, étirements
// et récupération ; réglage (aucune / 3 / 5 / 10 s / manuelle) ; « Commencer maintenant » ; annonce vocale pendant la préparation ;
// pause et reprise ; mise en page. Rien n'est compté pendant la préparation.
const { test, expect } = require('@playwright/test');

const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };
const clock = (t) => t.replace(/^0/, '');

async function seed(page, settings = {}) {
  await page.addInitScript(({ settings }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Prépa', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety: { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' } }));
    localStorage.setItem('hfc_settings', JSON.stringify({ theme: 'light', warmup: true, cooldown: true, restSeconds: 30, trainingDays: [0, 1, 2, 3, 4, 5, 6], equipment: ['chaise', 'charges', 'elastique'], ...settings }));
  }, { settings });
}
const timerText = (page) => page.locator('#work-timer').innerText();
const seconds = async (page) => { const [m, s] = (await timerText(page)).split(':').map(Number); return m * 60 + s; };
async function startWorkout(page) {
  await page.goto('/workout.html');
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
}

test('par défaut : 5 secondes de préparation avant l\'échauffement, puis le minuteur démarre', async ({ page }) => {
  await seed(page);
  await startWorkout(page);
  await expect(page.locator('#work-set-label')).toContainText('Échauffement 1/');
  await expect(page.locator('#work-phase-caption')).toContainText('Préparation');
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  await expect(page.locator('#work-start-btn')).toBeVisible();
  await expect(page.locator('#work-target')).toContainText('Prépare-toi');
  expect(await seconds(page)).toBeLessThanOrEqual(5);
  expect(await seconds(page)).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(1500);
  expect(await seconds(page)).toBeLessThanOrEqual(4); // la préparation décompte, le minuteur de 30 s n'a pas commencé
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position', { timeout: 8000 });
  await expect(page.locator('#work-timer')).not.toHaveClass(/is-prep/);
  await expect(page.locator('#work-start-btn')).toBeHidden();
  const s = await seconds(page);
  expect(s).toBeGreaterThanOrEqual(27);
  expect(s).toBeLessThanOrEqual(30);
});

test('« Commencer maintenant » : saute la préparation, le minuteur démarre tout de suite', async ({ page }) => {
  await seed(page, { prepSeconds: 10 });
  await startWorkout(page);
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  await page.locator('#work-start-btn').click();
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position');
  await expect(page.locator('#work-start-btn')).toBeHidden();
  expect(await seconds(page)).toBeGreaterThanOrEqual(28);
});

test('préparation désactivée (0) : le minuteur démarre directement, comme avant', async ({ page }) => {
  await seed(page, { prepSeconds: 0 });
  await startWorkout(page);
  await expect(page.locator('#work-timer')).not.toHaveClass(/is-prep/);
  await expect(page.locator('#work-start-btn')).toBeHidden();
  expect(await seconds(page)).toBeGreaterThanOrEqual(28);
  await page.waitForTimeout(1300);
  expect(await seconds(page)).toBeLessThanOrEqual(29);
});

test('mode manuel : le minuteur attend « Je suis en position »', async ({ page }) => {
  await seed(page, { prepSeconds: 'manual' });
  await startWorkout(page);
  await expect(page.locator('#work-start-btn')).toContainText('Je suis en position');
  await expect(page.locator('#work-phase-caption')).toContainText('attend ton signal');
  await page.waitForTimeout(1500);
  expect(await seconds(page)).toBe(30); // rien ne s'écoule tant que la personne n'a pas donné son signal
  await page.locator('#work-start-btn').click();
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position');
  await page.waitForTimeout(1300);
  expect(await seconds(page)).toBeLessThanOrEqual(29);
});

test('étirements et récupération : même préparation que les échauffements', async ({ page }) => {
  await seed(page, { prepSeconds: 3 });
  await startWorkout(page);
  await page.evaluate(() => { activeTimer.cancel(); queueIndex = queue.findIndex((s) => s.phase === 'cooldown'); runStep(); });
  await expect(page.locator('#work-set-label')).toContainText('Étirements 1/');
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  await expect(page.locator('#work-phase-caption')).toContainText('Préparation');
  expect(await seconds(page)).toBeLessThanOrEqual(3);
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position', { timeout: 6000 });
});

// Insère une étape de maintien d'une vraie séance (planche : exercice tenu 30 s) à la position courante, comme si le plan du jour la contenait.
async function gotoPlank(page) {
  await page.evaluate(() => {
    if (activeTimer) activeTimer.cancel();
    exerciseTally.planche = 0;
    setLog.planche = [];
    queue.splice(queueIndex, 0, { exercise: { id: 'planche', sets: 3, holdSeconds: 30 }, setIndex: 1 });
    runStep();
  });
}

test('maintien dans la séance (planche) : préparation avant le minuteur', async ({ page }) => {
  await seed(page, { prepSeconds: 3, warmup: false, cooldown: false });
  await startWorkout(page);
  await gotoPlank(page);
  await expect(page.locator('#work-exercise-name')).toContainText('Planche');
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  await expect(page.locator('#work-target')).toContainText('Prépare-toi, puis 30 secondes');
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position', { timeout: 6000 });
  await expect(page.locator('#work-target')).toContainText('Maintiens 30 secondes');
  expect(await seconds(page)).toBeGreaterThanOrEqual(27);
});

test('exercice en répétitions : aucune préparation ni minuteur', async ({ page }) => {
  await seed(page, { prepSeconds: 5, warmup: false, cooldown: false });
  await startWorkout(page);
  const hasReps = await page.evaluate(() => queue.some((s) => s.exercise && !s.exercise.holdSeconds));
  test.skip(!hasReps, 'la séance du jour ne contient que des maintiens');
  await page.evaluate(() => { activeTimer && activeTimer.cancel(); queueIndex = queue.findIndex((s) => s.exercise && !s.exercise.holdSeconds); runStep(); });
  await expect(page.locator('#work-timer')).toBeHidden();
  await expect(page.locator('#work-start-btn')).toBeHidden();
  await expect(page.locator('#work-phase-caption')).toBeHidden();
  await expect(page.locator('#work-done-btn')).toBeVisible();
});

test('rien n\'est compté pendant la préparation (aucune série enregistrée avant la fin du maintien)', async ({ page }) => {
  await seed(page, { prepSeconds: 5, warmup: false, cooldown: false });
  await startWorkout(page);
  await gotoPlank(page);
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => [exerciseTally.planche, setLog.planche])).toEqual([0, []]);
  expect(await page.evaluate(() => localStorage.getItem('hfc_sessions'))).toBeNull();
});

test('annonce vocale pendant la préparation (« Prépare-toi ») puis « Go » au démarrage', async ({ page }) => {
  await seed(page, { prepSeconds: 3, voice: true });
  await page.addInitScript(() => { window.__said = []; });
  await page.goto('/workout.html');
  await page.evaluate(() => { window.speak = (t) => window.__said.push(t); });
  await page.locator('#start-btn').click();
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  expect(await page.evaluate(() => window.__said[0])).toMatch(/^Prépare-toi\. .+ 30 secondes\.$/);
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position', { timeout: 6000 });
  expect(await page.evaluate(() => window.__said)).toContain('Go');
});

test('douleur ou malaise pendant la préparation : le compte à rebours s\'arrête, reprise possible', async ({ page }) => {
  await seed(page, { prepSeconds: 10 });
  await startWorkout(page);
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  await page.locator('#safety-btn-work').click();
  const frozen = await seconds(page);
  await page.waitForTimeout(1600);
  expect(await seconds(page)).toBe(frozen);
  await page.getByRole('button', { name: 'Tout va bien, reprendre' }).click();
  await page.waitForTimeout(1500);
  expect(await seconds(page)).toBeLessThan(frozen);
});

test('séance rechargée pendant la préparation : la préparation reprend (pas de maintien déjà commencé)', async ({ page }) => {
  await seed(page, { prepSeconds: 10 });
  await startWorkout(page);
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  await page.waitForTimeout(1200);
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_inprogress')).timerState);
  expect(state.type).toBe('prep');
  await page.reload();
  await page.locator('#resume-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  expect(await seconds(page)).toBeLessThanOrEqual(10);
});

test('maintien déjà commencé puis rechargement : la reprise continue le maintien, sans nouvelle préparation', async ({ page }) => {
  await seed(page, { prepSeconds: 3 });
  await startWorkout(page);
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position', { timeout: 8000 });
  await page.waitForTimeout(1500);
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_inprogress')).timerState);
  expect(state.type).toBe('hold');
  await page.reload();
  await page.locator('#resume-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
  await expect(page.locator('#work-timer')).not.toHaveClass(/is-prep/);
  await expect(page.locator('#work-start-btn')).toBeHidden();
  await expect(page.locator('#work-phase-caption')).toContainText('Tiens la position');
  expect(await seconds(page)).toBeLessThanOrEqual(29);
});

test('repos : indice « installe-toi » et prochain exercice affichés', async ({ page }) => {
  await seed(page, { warmup: false, cooldown: false });
  await startWorkout(page);
  const hasRest = await page.evaluate(() => queue.some((s) => s.rest));
  test.skip(!hasRest, 'pas de repos dans la séance du jour');
  await page.evaluate(() => { activeTimer && activeTimer.cancel(); queueIndex = queue.findIndex((s) => s.rest); runStep(); });
  await expect(page.locator('#view-rest')).toBeVisible();
  await expect(page.locator('#rest-prep-hint')).toContainText('Installe-toi');
  await expect(page.locator('#rest-next-name')).not.toBeEmpty();
});

test('réglages : le choix de préparation est proposé, 5 s par défaut, et enregistré', async ({ page }) => {
  await seed(page);
  await page.goto('/settings.html');
  const select = page.locator('#prep-seconds');
  await expect(select).toHaveValue('5');
  await expect(select.locator('option')).toHaveText(['Aucune', '3 s', '5 s', '10 s', 'Manuelle']);
  await select.selectOption('manual');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_settings')).prepSeconds)).toBe('manual');
  await select.selectOption('10');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_settings')).prepSeconds)).toBe(10);
  await page.reload();
  await expect(page.locator('#prep-seconds')).toHaveValue('10');
});

test('mise en page : écran de préparation sans défilement horizontal, bouton visible et assez grand', async ({ page }) => {
  await seed(page);
  await startWorkout(page);
  await expect(page.locator('#work-timer')).toHaveClass(/is-prep/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await page.locator('#work-start-btn').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator('#work-timer')).toBeInViewport();
});
