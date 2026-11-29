// Historique Readiness — parcours navigateur (4 résolutions) : état vide, historique construit par l'interface, synthèse, courbe, liste, effacement,
// sécurité (aucune incitation), hors ligne, export/import, thèmes, mobile. Local uniquement ; repères de produit, jamais médicaux.
const { test, expect } = require('@playwright/test');
const H = require('./helpers-sw');

const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };
const CHEST = { status: 'declared', responded: true, limitations: ['chest_symptoms'], declined: false };
const DAY = 86400000;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n) => iso(new Date(Date.now() - n * DAY));
const A = (sleep, energy, soreness, stress) => ({ sleep, energy, soreness, stress });
const hrs = ({ sleep, energy, soreness, stress }) => Math.round(30 * ((sleep - 1) / 4) + 30 * ((energy - 1) / 4) + 20 * ((5 - soreness) / 4) + 20 * ((5 - stress) / 4));
// 14 jours d'historique (du plus ancien au plus récent, hier = n°1) : 7 jours à 50, puis 7 jours à 58 → tendance +8, moyenne 54.
const LOW7 = A(3, 3, 3, 3);
const HIGH7 = A(4, 3, 3, 3);
const series = () => Array.from({ length: 14 }, (_, i) => ({ date: daysAgo(14 - i), answers: i < 7 ? LOW7 : HIGH7 }));

async function seed(page, safety, { theme = 'light', history = null, sessions = null, readiness = null } = {}) {
  await page.addInitScript(({ safety, theme, history, sessions, readiness }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Historique', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety }));
    localStorage.setItem('hfc_settings', JSON.stringify({ theme, warmup: false, trainingDays: [1, 2, 4, 5], equipment: ['chaise'] }));
    if (history) localStorage.setItem('hfc_readiness_history', JSON.stringify(history));
    if (sessions) localStorage.setItem('hfc_sessions', JSON.stringify(sessions));
    if (readiness) localStorage.setItem('hfc_readiness', JSON.stringify(readiness));
  }, { safety, theme, history, sessions, readiness });
}
const sessionOn = (date) => ({ date, title: 'Haut du corps', duration: 20, exercises: [] });
const fill = async (page, answers) => { for (const [id, v] of Object.entries(answers)) await page.locator(`.scale-options label:has(input[name="${id}"][value="${v}"])`).click(); };

test('état vide : message clair, invitation au check-in, aucune statistique inventée', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-empty')).toBeVisible();
  await expect(page.locator('#history-main')).toBeHidden();
  await expect(page.locator('#history-empty')).toContainText('Ne pas en faire n’a aucune conséquence');
  await expect(page.locator('#history-checkin-link')).toBeVisible();
});

test('synthèse : nombre, moyenne, meilleur et plus bas, tendance en hausse, courbe et liste', async ({ page }) => {
  await seed(page, NONE, { history: series() });
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-main')).toBeVisible();
  await expect(page.locator('#hs-count')).toHaveText('14');
  await expect(page.locator('#hs-average')).toHaveText(String(Math.round((7 * hrs(LOW7) + 7 * hrs(HIGH7)) / 14)));
  await expect(page.locator('#hs-range')).toContainText(`Meilleur score : ${hrs(HIGH7)}`);
  await expect(page.locator('#hs-range')).toContainText(`le plus bas : ${hrs(LOW7)}`);
  await expect(page.locator('#hs-trend')).toContainText('Tendance : en hausse');
  await expect(page.locator('#hs-trend')).toContainText(`+${hrs(HIGH7) - hrs(LOW7)} points`);
  // Courbe : un point par check-in, alternative textuelle
  await expect(page.locator('#history-chart circle.chart-dot')).toHaveCount(14);
  expect(await page.locator('#history-chart polyline').getAttribute('points')).toMatch(/^(\d+(\.\d+)?,\d+(\.\d+)? ?){14}$/);
  await expect(page.locator('#history-chart')).toHaveAttribute('role', 'img');
  await expect(page.locator('#history-chart-title')).toContainText('14 derniers check-ins');
  // Liste : plus récent en premier, score et niveau recalculés
  await expect(page.locator('#history-list li')).toHaveCount(14);
  await expect(page.locator('#history-list li').first()).toHaveAttribute('data-date', daysAgo(1));
  await expect(page.locator('#history-list li').first().locator('.history-score')).toHaveText(`${hrs(HIGH7)}/100`);
  await expect(page.locator('#history-list li').last().locator('.history-level')).toHaveText('Préparation basse');
  // Indicateurs : quatre barres
  await expect(page.locator('#history-indicators li')).toHaveCount(4);
});

test('tendance : pas assez de check-ins = aucune tendance inventée ; baisse et stabilité reconnues', async ({ page }) => {
  await seed(page, NONE, { history: series().slice(-4) });
  await page.goto('/checkin-history.html');
  await expect(page.locator('#hs-trend')).toContainText('Pas encore assez de check-ins pour dégager une tendance');
  await page.evaluate(() => localStorage.setItem('hfc_readiness_history', JSON.stringify(Array.from({ length: 14 }, (_, i) => ({ date: new Date(Date.now() - (14 - i) * 86400000).toISOString().slice(0, 10), answers: i < 7 ? { sleep: 4, energy: 3, soreness: 3, stress: 3 } : { sleep: 3, energy: 3, soreness: 3, stress: 3 } })))));
  await page.reload();
  await expect(page.locator('#hs-trend')).toContainText('Tendance : en baisse');
  await page.evaluate(() => localStorage.setItem('hfc_readiness_history', JSON.stringify(Array.from({ length: 14 }, (_, i) => ({ date: new Date(Date.now() - (14 - i) * 86400000).toISOString().slice(0, 10), answers: { sleep: 3, energy: 3, soreness: 3, stress: 3 } })))));
  await page.reload();
  await expect(page.locator('#hs-trend')).toContainText('Tendance : stable');
});

test('lien avec les séances : descriptif, seulement avec assez de jours, jamais présenté comme une cause', async ({ page }) => {
  const history = series();
  const sessions = history.slice(0, 4).map((e) => sessionOn(e.date)); // 4 jours avec séance (jours à 50)
  await seed(page, NONE, { history, sessions });
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-link-card')).toBeVisible();
  await expect(page.locator('#hs-link')).toContainText(`(4 jours), ton score moyen était de ${hrs(LOW7)}`);
  await expect(page.locator('#history-link-card')).toContainText('ne dit pas que l’un cause l’autre');
  await expect(page.locator('#history-list li[data-date="' + history[0].date + '"] .history-session')).toHaveText('✅ séance');
  await seed(page, NONE, { history, sessions: sessions.slice(0, 2) });
  await page.evaluate(() => localStorage.setItem('hfc_sessions', JSON.stringify([])));
  await page.reload();
  await expect(page.locator('#history-link-card')).toBeHidden(); // aucune séance : pas de comparaison
});

test('construit par l\'interface : check-in complet → une entrée ; modification → toujours une ; « Recommencer » → retirée ; incomplet/passé → rien', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin.html');
  await fill(page, { sleep: 4, energy: 3 });
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-empty')).toBeVisible(); // incomplet : aucune entrée
  await page.goto('/checkin.html');
  await fill(page, { soreness: 3, stress: 3 });
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-list li')).toHaveCount(1);
  await expect(page.locator('#history-list li .history-score')).toHaveText(`${hrs(A(4, 3, 3, 3))}/100`);
  await page.goto('/checkin.html');
  await fill(page, { sleep: 5 }); // modification
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-list li')).toHaveCount(1);
  await expect(page.locator('#history-list li .history-score')).toHaveText(`${hrs(A(5, 3, 3, 3))}/100`);
  await page.goto('/checkin.html');
  await page.getByRole('button', { name: 'Recommencer' }).click();
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-empty')).toBeVisible();
  // Passer : aucune entrée
  await page.goto('/checkin.html');
  await page.getByRole('button', { name: /Passer pour aujourd’hui/ }).click();
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-empty')).toBeVisible();
});

test('effacement : confirmation demandée, annulation sans effet, acceptation supprime et le confirme', async ({ page }) => {
  await seed(page, NONE, { history: series() });
  await page.goto('/checkin-history.html');
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Effacer mon historique Readiness' }).click();
  await expect(page.locator('#history-list li')).toHaveCount(14);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Effacer mon historique Readiness' }).click();
  await expect(page.locator('#history-empty')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('hfc_readiness_history'))).toBeNull();
});

test('accès : lien depuis la page de check-in et depuis la carte de l\'accueil (seulement s\'il existe un historique)', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin.html');
  await expect(page.locator('#checkin-history-link')).toBeVisible();
  await page.goto('/dashboard.html');
  await expect(page.locator('.readiness-history-link')).toHaveCount(0);
  await page.evaluate((h) => localStorage.setItem('hfc_readiness_history', JSON.stringify(h)), series());
  await page.reload();
  await expect(page.locator('.readiness-history-link')).toBeVisible();
  await page.locator('.readiness-history-link').click();
  await expect(page).toHaveURL(/checkin-history\.html$/);
});

test('sécurité : politique bloquante — l\'historique se consulte sans aucune incitation à s\'entraîner ni invitation au check-in', async ({ page }) => {
  await seed(page, CHEST, { history: series() });
  await page.goto('/checkin-history.html');
  await expect(page.locator('#history-main')).toBeVisible();
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/Commencer l.entraînement|Faire mon check-in|Voir ma séance|garder ta série|Récupération douce/i);
  await expect(page.locator('#history-checkin-link')).toBeHidden();
  await page.goto('/dashboard.html');
  await expect(page.locator('#readiness-card')).toBeHidden();
  const empty = await page.context().newPage();
  await seed(empty, CHEST);
  await empty.goto('/checkin-history.html');
  await expect(empty.locator('#history-checkin-link')).toBeHidden(); // pas d'invitation au check-in quand l'entraînement est suspendu
});

test('export / import : l\'historique voyage avec la sauvegarde et se réunit à celui de l\'appareil', async ({ page, context }) => {
  await seed(page, NONE, { history: series() });
  await page.goto('/dashboard.html');
  const exported = await page.evaluate(() => JSON.stringify(collectExportData()));
  expect(JSON.parse(exported).readinessHistory).toHaveLength(14);
  const other = await context.newPage();
  await other.addInitScript(() => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.clear(); localStorage.setItem('hfc_readiness_history', JSON.stringify([{ date: '2026-09-01', answers: { sleep: 1, energy: 1, soreness: 5, stress: 5 } }])); } });
  await other.goto('/settings.html');
  await other.evaluate((json) => importData(json), exported);
  await other.goto('/checkin-history.html');
  await expect(other.locator('#hs-count')).toHaveText('15'); // 14 importés + 1 de l'appareil
});

test('hors ligne : la page d\'historique est précachée et fonctionne sans connexion', async ({ page, context }) => {
  await page.goto('/index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  expect(H.MANIFEST.resources.map((r) => r.url)).toContain('checkin-history.html');
  await page.evaluate(({ safety, history }) => {
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Hors ligne', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety }));
    localStorage.setItem('hfc_settings', JSON.stringify({ trainingDays: [1, 2, 4, 5], equipment: ['chaise'] }));
    localStorage.setItem('hfc_readiness_history', JSON.stringify(history));
  }, { safety: NONE, history: series() });
  await context.setOffline(true);
  await page.goto('/checkin-history.html');
  await expect(page.locator('#hs-count')).toHaveText('14');
  await expect(page.locator('#history-chart circle.chart-dot')).toHaveCount(14);
  await context.setOffline(false);
});

const luminance = (rgb) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); };
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
async function colors(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const parse = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    let bg = [0, 0, 0, 0]; let node = el;
    while (node) { const c = parse(getComputedStyle(node).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0.99)) { bg = c; break; } node = node.parentElement; }
    return { fg: parse(getComputedStyle(el).color).slice(0, 3), bg: bg.slice(0, 3) };
  });
}

for (const theme of ['light', 'dark']) {
  test(`thème ${theme} : textes de l'historique lisibles (contraste ≥ 4,5) et courbe visible`, async ({ page }) => {
    await seed(page, NONE, { theme, history: series(), sessions: series().slice(0, 4).map((e) => sessionOn(e.date)) });
    await page.goto('/checkin-history.html');
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme);
    await page.waitForTimeout(500); // transition de 0,2 s du changement de thème
    for (const selector of ['#hs-trend', '#hs-range', '#history-list .history-date', '#history-list .history-score', '#history-list .history-level', '#history-chart-title', '#hs-link', '#history-clear']) {
      const { fg, bg } = await colors(page, selector);
      expect(contrast(fg, bg), `${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
    const stroke = await page.locator('#history-chart polyline').evaluate((el) => getComputedStyle(el).stroke);
    const surface = (await colors(page, '#history-chart')).bg;
    expect(contrast((stroke.match(/[\d.]+/g) || []).map(Number).slice(0, 3), surface), `${theme} courbe`).toBeGreaterThanOrEqual(3);
  });
}

test('mobile : aucun débordement horizontal, boutons confortables, liste lisible', async ({ page }) => {
  await seed(page, NONE, { history: series() });
  await page.goto('/checkin-history.html');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.locator('#history-chart').evaluate((el) => el.getBoundingClientRect().width <= window.innerWidth)).toBe(true);
  expect(await page.locator('#history-clear').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
  for (const rect of await page.locator('#history-list li').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right <= window.innerWidth))) expect(rect).toBe(true);
});
