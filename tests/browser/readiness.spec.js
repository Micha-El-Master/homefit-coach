// HomeFit Readiness — parcours navigateur (4 résolutions) : invitation, check-in complet / incomplet / passé, modification, rechargement,
// séance adaptée, récupération prioritaire, priorité de la sécurité, hors ligne, export/import, thèmes clair et sombre, lisibilité mobile.
// Pondérations et seuils : heuristiques provisoires de produit (aucune validation médicale).
const { test, expect } = require('@playwright/test');
const H = require('./helpers-sw');

const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };
const CHEST = { status: 'declared', responded: true, limitations: ['chest_symptoms'], declined: false };
const KNEES = { status: 'declared', responded: true, limitations: ['knees'], declined: false };
const UNANSWERED = undefined;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = () => iso(new Date());
// Réponses de référence (sommeil, énergie, courbatures, stress) et score attendu, calculé ICI par la formule du produit (indépendamment du code testé).
const hrs = ({ sleep, energy, soreness, stress }) => Math.round(30 * ((sleep - 1) / 4) + 30 * ((energy - 1) / 4) + 20 * ((5 - soreness) / 4) + 20 * ((5 - stress) / 4));
const CASES = {
  good: { sleep: 5, energy: 4, soreness: 2, stress: 2 },      // 83
  moderate: { sleep: 4, energy: 4, soreness: 3, stress: 3 },  // 65
  low: { sleep: 4, energy: 3, soreness: 3, stress: 3 },       // 58
  recovery: { sleep: 2, energy: 2, soreness: 4, stress: 4 },  // 25
};

async function seed(page, safety, { theme = 'light', readiness = null, settings = {} } = {}) {
  await page.addInitScript(({ safety, theme, readiness, settings }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Readiness', goal: 'forme', level: 'debutant', startDate: '2026-01-01', ...(safety === undefined ? {} : { safety }) }));
    localStorage.setItem('hfc_settings', JSON.stringify({ theme, warmup: false, cooldown: false, restSeconds: 45, trainingDays: [1, 2, 4, 5], equipment: ['chaise', 'charges', 'elastique'], ...settings }));
    if (readiness) localStorage.setItem('hfc_readiness', JSON.stringify(readiness));
  }, { safety, theme, readiness, settings });
}
const entryOf = (answers, extra = {}) => ({ date: TODAY(), answers, skipped: false, ...extra });
const answer = async (page, id, value) => page.locator(`.scale-options label:has(input[name="${id}"][value="${value}"])`).click();
const fill = async (page, answers) => { for (const [id, value] of Object.entries(answers)) await answer(page, id, value); };
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('hfc_readiness')));
const totalSets = (page) => page.evaluate(() => today.exercises.reduce((n, e) => n + e.sets, 0));

// ───────────── Invitation, check-in complet, incomplet, passé ─────────────

test('accueil : invitation simple au check-in (facultatif), avec « Passer »', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/dashboard.html');
  const card = page.locator('#readiness-card');
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('data-state', 'none');
  await expect(card).toContainText('Check-in matinal');
  await expect(card).toContainText('facultatif');
  await expect(card.getByRole('link', { name: 'Faire mon check-in' })).toBeVisible();
  await expect(card.getByRole('button', { name: /Passer pour aujourd’hui/ })).toBeVisible();
});

test('passer le check-in : aucune pénalité, aucun reproche, séance inchangée', async ({ page, context }) => {
  const baseline = await context.newPage();
  await seed(baseline, NONE);
  await baseline.goto('/workout.html');
  const baselineSets = await totalSets(baseline);
  await seed(page, NONE);
  await page.goto('/dashboard.html');
  await page.getByRole('button', { name: /Passer pour aujourd’hui/ }).click();
  const card = page.locator('#readiness-card');
  await expect(card).toHaveAttribute('data-state', 'skipped');
  const text = await card.innerText();
  expect(text).toContain('pas de souci');
  expect(text).not.toMatch(/manqué|retard|dommage|oublié|culpab|score de 0|faible|mauvais/i);
  expect(await stored(page)).toEqual({ date: TODAY(), answers: {}, skipped: true });
  await page.reload();
  await expect(card).toHaveAttribute('data-state', 'skipped');
  await page.goto('/workout.html');
  await expect(page.locator('#readiness-banner')).toBeHidden();
  expect(await totalSets(page)).toBe(baselineSets);
});

test('check-in complet : réponses → score HRS, niveau, facteurs, orientation et accès direct à la séance', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin.html');
  await expect(page.locator('#checkin-result')).toBeHidden();
  await fill(page, CASES.moderate);
  const result = page.locator('#checkin-result');
  await expect(result).toBeVisible();
  await expect(page.locator('#hrs-score')).toContainText(String(hrs(CASES.moderate)));
  await expect(page.locator('#hrs-level')).toHaveText('Préparation modérée');
  await expect(page.locator('#hrs-orientation')).toContainText('séance modérée');
  await expect(page.locator('#hrs-factors li')).toHaveCount(4); // l'utilisateur voit ce qui compose son score, pas seulement un nombre
  await expect(page.locator('#hrs-factors')).toContainText('Sommeil : bien (4/5)');
  await expect(page.locator('#hrs-summary')).not.toBeEmpty();
  await expect(page.locator('#checkin-session-cta')).toContainText('séance adaptée');
  expect(await stored(page)).toEqual({ date: TODAY(), answers: CASES.moderate, skipped: false });
  // Accès direct à la séance adaptée
  await page.locator('#checkin-session-cta').click();
  await expect(page).toHaveURL(/workout\.html$/);
  await expect(page.locator('#readiness-banner')).toBeVisible();
});

test('check-in incomplet : aucun score artificiel, aucune réponse inventée, état « à terminer » sur l\'accueil', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin.html');
  await fill(page, { sleep: 5, energy: 5 });
  await expect(page.locator('#checkin-result')).toBeHidden();
  await expect(page.locator('#checkin-progress')).toContainText('2/4');
  await expect(page.locator('#checkin-progress')).toContainText('Rien n’est supposé à ta place');
  expect(await stored(page)).toEqual({ date: TODAY(), answers: { sleep: 5, energy: 5 }, skipped: false });
  await page.goto('/dashboard.html');
  const card = page.locator('#readiness-card');
  await expect(card).toHaveAttribute('data-state', 'incomplete');
  await expect(card).toContainText('2 réponses');
  await expect(card).not.toContainText(/\/ 100/);
  expect(await page.evaluate(() => getReadinessPlan().adaptation)).toBeNull();
  await page.goto('/workout.html');
  await expect(page.locator('#readiness-banner')).toBeHidden(); // séance normale du moteur
});

test('modification, nouvel essai et rechargement : le check-in du jour reste modifiable et persiste', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin.html');
  await fill(page, CASES.low);
  await expect(page.locator('#hrs-level')).toHaveText('Préparation basse');
  await page.reload();
  await expect(page.locator('#hrs-level')).toHaveText('Préparation basse'); // persistance après rechargement
  await expect(page.locator('input[name="sleep"][value="4"]')).toBeChecked();
  await answer(page, 'sleep', 5); // modification : 58 → 66
  await expect(page.locator('#hrs-score')).toContainText(String(hrs({ ...CASES.low, sleep: 5 })));
  await expect(page.locator('#hrs-level')).toHaveText('Préparation modérée');
  await page.getByRole('button', { name: 'Recommencer' }).click();
  await expect(page.locator('#checkin-result')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('hfc_readiness'))).toBeNull();
  await fill(page, CASES.good); // refait dans la journée
  await expect(page.locator('#hrs-level')).toHaveText('Bonne préparation');
  await page.goto('/dashboard.html');
  await expect(page.locator('#readiness-card')).toHaveAttribute('data-state', 'done');
  await expect(page.locator('#readiness-card .hrs-score')).toContainText(String(hrs(CASES.good)));
});

test('« Passer » depuis la page de check-in : retour à l\'accueil, aucun score', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin.html');
  await page.getByRole('button', { name: /Passer pour aujourd’hui/ }).click();
  await expect(page).toHaveURL(/dashboard\.html$/);
  await expect(page.locator('#readiness-card')).toHaveAttribute('data-state', 'skipped');
});

// ───────────── Adaptation de la séance ─────────────

test('séance modérée : une série en moins, banderole explicative avec le score ; « séance habituelle » rétablit le moteur', async ({ page, context }) => {
  const baseline = await context.newPage();
  await seed(baseline, NONE);
  await baseline.goto('/workout.html');
  const normalSets = await totalSets(baseline);
  await seed(page, NONE, { readiness: entryOf(CASES.moderate) });
  await page.goto('/dashboard.html');
  await expect(page.locator('#readiness-card')).toHaveAttribute('data-state', 'adapted');
  await expect(page.locator('#readiness-card')).toContainText('Séance adaptée à ta forme');
  await page.getByRole('link', { name: /Voir ma séance adaptée/ }).click();
  await expect(page.locator('#readiness-banner')).toBeVisible();
  await expect(page.locator('#readiness-banner')).toContainText(`Préparation du jour : ${hrs(CASES.moderate)}/100`);
  await expect(page.locator('#readiness-banner')).toContainText('séance modérée');
  expect(await totalSets(page)).toBeLessThan(normalSets);
  await page.getByRole('button', { name: 'Faire la séance habituelle' }).click();
  await expect(page.locator('#readiness-banner')).toBeHidden();
  expect(await totalSets(page)).toBe(normalSets);
  await page.reload(); // le choix « habituelle » vaut pour la journée
  await expect(page.locator('#readiness-banner')).toBeHidden();
});

test('séance légère : volume réduit et repos plus courts (30 s au plus), traçable', async ({ page, context }) => {
  const baseline = await context.newPage();
  await seed(baseline, NONE, { settings: { restSeconds: 60 } });
  await baseline.goto('/workout.html');
  const normalSets = await totalSets(baseline);
  await seed(page, NONE, { readiness: entryOf(CASES.low), settings: { restSeconds: 60 } });
  await page.goto('/workout.html');
  await expect(page.locator('#readiness-banner')).toContainText('séance légère');
  expect(await totalSets(page)).toBeLessThan(normalSets);
  expect(await page.evaluate(() => REST_SECONDS)).toBeLessThanOrEqual(30);
});

test('bonne préparation : la séance habituelle est conservée, rien n\'est modifié ni augmenté', async ({ page, context }) => {
  const baseline = await context.newPage();
  await seed(baseline, NONE);
  await baseline.goto('/workout.html');
  const normal = await baseline.evaluate(() => JSON.stringify(today.exercises));
  await seed(page, NONE, { readiness: entryOf(CASES.good) });
  await page.goto('/dashboard.html');
  await expect(page.locator('#readiness-card')).toHaveAttribute('data-state', 'done');
  await page.goto('/workout.html');
  await expect(page.locator('#readiness-banner')).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify(today.exercises))).toBe(normal);
});

test('récupération prioritaire : la séance de récupération est proposée par défaut, repos possible, séance habituelle au choix', async ({ page }) => {
  await seed(page, NONE, { readiness: entryOf(CASES.recovery) });
  await page.goto('/dashboard.html');
  const card = page.locator('#readiness-card');
  await expect(card).toHaveAttribute('data-state', 'recovery');
  await expect(card).toContainText('Récupération prioritaire');
  await page.getByRole('link', { name: /Voir la récupération du jour/ }).click();
  await expect(page).toHaveURL(/workout\.html$/);
  await expect(page.locator('#readiness-banner')).toBeVisible();
  expect(await page.evaluate(() => today.recovery)).toBe(true);
  await expect(page.locator('#readiness-banner')).toContainText('Récupération prioritaire');
  await expect(page.locator('#readiness-banner')).toContainText('jour de repos');
  await page.getByRole('button', { name: 'Faire la séance habituelle' }).click();
  await expect(page.locator('#readiness-banner')).toBeHidden();
  expect(await page.evaluate(() => today.recovery)).toBeFalsy();
  // Un choix explicite de séance dans l'URL est toujours respecté
  await page.evaluate(() => sessionStorage.removeItem('readinessOverride'));
  await page.goto('/workout.html?s=' + encodeURIComponent('Jambes + Abdos'));
  expect(await page.evaluate(() => today.title)).toBe('Jambes + Abdos');
});

test('adaptation du coach : elle l\'emporte sur Readiness (un seul mécanisme d\'adaptation actif à la fois)', async ({ page }) => {
  await seed(page, NONE, { readiness: entryOf(CASES.moderate) });
  await page.addInitScript(() => sessionStorage.setItem('coachAdaptation', JSON.stringify({ type: 'light', label: 'Séance légère (coach)' })));
  await page.goto('/workout.html');
  await expect(page.locator('#coach-banner')).toBeVisible();
  await expect(page.locator('#readiness-banner')).toBeHidden();
});

// ───────────── La sécurité garde la priorité ─────────────

test('politique bloquante : un score parfait n\'ouvre rien (accueil, check-in, séance, récupération)', async ({ page }) => {
  await seed(page, CHEST, { readiness: entryOf(CASES.good) });
  await page.goto('/dashboard.html');
  await expect(page.locator('#readiness-card')).toBeHidden();
  await expect(page.locator('#today-cta')).toBeHidden();
  await page.goto('/checkin.html');
  await expect(page.locator('#checkin-blocked')).toBeVisible();
  await expect(page.locator('#checkin-main')).toBeHidden();
  await expect(page.locator('#checkin-form .readiness-q')).toHaveCount(0);
  await page.goto('/workout.html');
  await expect(page.locator('#start-btn')).toBeDisabled();
  await expect(page.locator('#readiness-banner')).toBeHidden();
  expect(await page.evaluate(() => today.exercises.length)).toBe(0);
  const plan = await page.evaluate(() => { const p = getReadinessPlan(); return { score: p.result.score, adaptation: p.adaptation, recovery: p.recovery, available: p.available }; });
  expect(plan).toEqual({ score: hrs(CASES.good), adaptation: null, recovery: false, available: false });
  await page.goto('/workout.html?s=' + encodeURIComponent('Récupération'));
  await expect(page.locator('#start-btn')).toBeDisabled();
});

test('politique bloquante + récupération prioritaire : aucune récupération n\'est proposée', async ({ page }) => {
  await seed(page, CHEST, { readiness: entryOf(CASES.recovery) });
  await page.goto('/workout.html');
  await expect(page.locator('#start-btn')).toBeDisabled();
  expect(await page.evaluate(() => today.exercises.length)).toBe(0);
  expect(await page.evaluate(() => getReadinessPlan().recovery)).toBe(false);
});

test('restrictions existantes (genoux) : la séance adaptée n\'inclut aucun exercice incompatible', async ({ page }) => {
  await seed(page, KNEES, { readiness: entryOf(CASES.low) });
  await page.goto('/workout.html');
  await expect(page.locator('#readiness-banner')).toBeVisible();
  const incompatible = await page.evaluate(() => today.exercises.map((e) => e.id).filter((id) => !evaluateExerciseCompatibility(id, getProfile()).compatible));
  expect(incompatible).toEqual([]);
  await expect(page.locator('#exercise-list .exercise-item').first()).toBeVisible();
});

test('questionnaire non renseigné : la confirmation de compréhension reste demandée avant la séance, Readiness ou non', async ({ page }) => {
  await seed(page, UNANSWERED, { readiness: entryOf(CASES.moderate) });
  await page.goto('/workout.html');
  await page.locator('#start-btn').click();
  await expect(page.locator('#ack-overlay')).toBeVisible();
  await expect(page.locator('#view-work')).toBeHidden();
});

test('sans moteur de sécurité (script bloqué) : aucune carte, aucune adaptation, check-in non proposé', async ({ page }) => {
  await page.route('**/js/safety-policy.js', (r) => r.abort());
  await seed(page, NONE, { readiness: entryOf(CASES.good) });
  await page.goto('/checkin.html');
  expect(await page.evaluate(() => typeof evaluateSafetyPolicy)).toBe('undefined');
  expect(await page.evaluate(() => getReadinessPlan().adaptation)).toBeNull();
  await expect(page.locator('#checkin-session-cta')).toHaveCount(1); // existe dans le DOM mais...
  await expect(page.locator('#checkin-session-cta')).toBeHidden();   // ...jamais proposé : la page n'a pas pu confirmer la sécurité
});

// ───────────── Données : export, import, hors ligne ─────────────

test('export / import : le check-in du jour voyage avec la sauvegarde (réponses 1 à 5 seulement)', async ({ page, context }) => {
  await seed(page, NONE, { readiness: entryOf(CASES.moderate) });
  await page.goto('/dashboard.html');
  const exported = await page.evaluate(() => JSON.stringify(collectExportData()));
  expect(JSON.parse(exported).readiness).toEqual(entryOf(CASES.moderate));
  const other = await context.newPage();
  await other.addInitScript(() => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.clear(); } });
  await other.goto('/settings.html');
  await other.evaluate((json) => importData(json), exported);
  await other.goto('/dashboard.html');
  await expect(other.locator('#readiness-card')).toHaveAttribute('data-state', 'adapted');
  await expect(other.locator('#readiness-card .hrs-score')).toContainText(String(hrs(CASES.moderate)));
});

test('hors ligne : le check-in (page précachée) fonctionne sans connexion et persiste', async ({ page, context }) => {
  await page.goto('/index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await H.waitComplete(page, { cache: H.CACHE, manifest: H.MANIFEST });
  expect(H.MANIFEST.resources.map((r) => r.url)).toEqual(expect.arrayContaining(['checkin.html', 'js/readiness.js']));
  await page.evaluate((safety) => {
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Hors ligne', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety }));
    localStorage.setItem('hfc_settings', JSON.stringify({ warmup: false, trainingDays: [1, 2, 4, 5], equipment: ['chaise'] }));
  }, NONE);
  await context.setOffline(true);
  await page.goto('/checkin.html'); // jamais visitée en ligne : servie par le précache
  await fill(page, CASES.low);
  await expect(page.locator('#hrs-level')).toHaveText('Préparation basse');
  await page.reload();
  await expect(page.locator('#hrs-level')).toHaveText('Préparation basse');
  await page.goto('/dashboard.html');
  await expect(page.locator('#readiness-card')).toHaveAttribute('data-state', 'adapted');
  await page.goto('/workout.html');
  await expect(page.locator('#readiness-banner')).toBeVisible();
  await context.setOffline(false);
});

// ───────────── Interface : thèmes, lisibilité mobile ─────────────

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
  test(`thème ${theme} : textes et boutons de la carte et du check-in lisibles (contraste ≥ 4,5)`, async ({ page }) => {
    await seed(page, NONE, { theme, readiness: entryOf(CASES.moderate) });
    await page.goto('/dashboard.html');
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme);
    await page.waitForTimeout(500); // le corps de page fait une transition de 0,2 s au changement de thème : on mesure les couleurs finales
    for (const selector of ['#readiness-card .hrs-level', '#readiness-card p', '#readiness-card .btn-primary', '#readiness-card .btn-secondary', '#readiness-card .hrs-score']) {
      const { fg, bg } = await colors(page, selector);
      expect(contrast(fg, bg), `${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.goto('/checkin.html');
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme);
    await expect(page.locator('#checkin-result')).toBeVisible();
    await page.waitForTimeout(500);
    for (const selector of ['.readiness-q legend', '.scale-options span', '.scale-options input:checked + span', '#hrs-level', '#hrs-factors li span']) {
      const { fg, bg } = await colors(page, selector);
      expect(contrast(fg, bg), `${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test('mobile : aucun débordement horizontal, cibles tactiles confortables, parcours complet au pouce', async ({ page }) => {
  await seed(page, NONE);
  for (const url of ['/dashboard.html', '/checkin.html']) {
    await page.goto(url);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), url).toBe(true);
  }
  await page.goto('/checkin.html');
  const boxes = await page.locator('.scale-options span').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  expect(boxes.length).toBe(20);
  boxes.forEach(([w, h]) => { expect(h).toBeGreaterThanOrEqual(44); expect(w).toBeGreaterThanOrEqual(44); });
  await fill(page, CASES.good);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto('/dashboard.html');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const sel of ['#readiness-card .btn', '#readiness-card a.btn']) {
    for (const box of await page.locator(sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(40);
  }
});

test('accessibilité : questions groupées (fieldset/legend), réponses annoncées, clavier opérant', async ({ page }) => {
  await seed(page, NONE);
  await page.goto('/checkin.html');
  await expect(page.locator('fieldset.readiness-q')).toHaveCount(4);
  await expect(page.locator('fieldset.readiness-q legend')).toHaveCount(4);
  await expect(page.locator('input[name="sleep"][value="5"]')).toHaveAttribute('aria-label', 'Sommeil : Très bien (5 sur 5)');
  await page.locator('input[name="sleep"][value="1"]').focus();
  await page.keyboard.press('ArrowRight'); // radios : navigation au clavier
  await expect(page.locator('input[name="sleep"][value="2"]')).toBeChecked();
  await expect(page.locator('#caption-sleep')).toHaveText('Mal (2/5)');
});
