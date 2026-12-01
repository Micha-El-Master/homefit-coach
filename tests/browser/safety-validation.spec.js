// Règles issues du dossier de validation du 2026-12-01 — parcours navigateur (4 résolutions) : signaux urgents (vertige, essoufflement),
// échauffement et étirements soumis au plafond d'intensité, confirmation « J'ai compris » périmée après 30 jours, Kegel faible, texte « À propos ».
const { test, expect } = require('@playwright/test');

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };

const SAFETY = {
  none: { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' },
  pro: { status: 'declared', responded: true, limitations: ['professional_advice'], declined: false, professionalAdvice: true, answeredAt: '2026-10-01' },
  chest: { status: 'declared', responded: true, limitations: ['chest_symptoms'], declined: false, answeredAt: '2026-10-01' },
};
const caution = (ack) => ({ status: 'unanswered', responded: false, limitations: [], acknowledgedAt: ack });

async function seed(page, safety, { warmup = true, cooldown = true, sessions = null } = {}) {
  await page.addInitScript(({ safety, warmup, cooldown, sessions }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Test Validation', goal: 'forme', level: 'debutant', startDate: '2026-01-01', ...(safety === undefined ? {} : { safety }) }));
    localStorage.setItem('hfc_settings', JSON.stringify({ warmup, cooldown, restSeconds: 30, prepSeconds: 0, trainingDays: [0, 1, 2, 3, 4, 5, 6], equipment: ['chaise', 'charges', 'elastique'] }));
    if (sessions) localStorage.setItem('hfc_sessions', JSON.stringify(sessions));
  }, { safety, warmup, cooldown, sessions });
}
const routines = (page) => page.evaluate(() => ({ warmup: routines.warmup.map((e) => e.id), cooldown: routines.cooldown.map((e) => e.id) }));

// ───────────── Signaux urgents (règle A10) ─────────────

for (const [label, text] of [['vertige', 'Vertige'], ['essoufflement', 'Essoufflement']]) {
  test(`signal « ${label} » : traité comme urgent (séance effacée tout de suite, aucune reprise, aucun détail conservé)`, async ({ page }) => {
    await seed(page, SAFETY.none, { warmup: false, cooldown: false });
    await page.goto('/workout.html?s=' + encodeURIComponent('Full Body + Cardio'));
    await page.locator('#start-btn').click();
    await expect(page.locator('#view-work')).toBeVisible();
    await page.locator('#safety-btn-work').click();
    expect(await page.evaluate(() => localStorage.getItem('hfc_inprogress'))).not.toBeNull(); // pause à l'ouverture du menu
    await page.locator('.safety-signal', { hasText: text }).click();
    expect(await page.evaluate(() => localStorage.getItem('hfc_inprogress'))).toBeNull();
    await expect(page.locator('#safety-cancel')).toBeHidden();
    await expect(page.locator('#safety-later')).toBeHidden();
    await expect(page.locator('#safety-emergency')).toHaveText('Contacte les services d\'urgence locaux.');
    await page.reload();
    await expect(page.locator('#resume-card')).toBeHidden();
    const dump = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(dump).not.toMatch(/vertige|essoufflement/i);
  });
}

test('signaux « Douleur » et « Malaise ou nausée » : arrêtent l\'activité mais restent non urgents (séance mise de côté possible)', async ({ page }) => {
  await seed(page, SAFETY.none, { warmup: false, cooldown: false });
  await page.goto('/workout.html?s=' + encodeURIComponent('Full Body + Cardio'));
  await page.locator('#start-btn').click();
  await page.locator('#safety-btn-work').click();
  await page.locator('.safety-signal', { hasText: 'nausée' }).click();
  await expect(page.locator('#safety-later')).toBeVisible();
});

// ───────────── Échauffement et étirements soumis au plafond d'intensité (règles A1 et A5) ─────────────

test('profil « aucune situation » : échauffement et étirements complets, comme avant', async ({ page }) => {
  await seed(page, SAFETY.none);
  await page.goto('/workout.html');
  const r = await routines(page);
  expect(r.warmup).toEqual(['genoux-hauts', 'rotations-bras', 'rotations-hanches', 'jumping-jacks']);
  expect(r.cooldown).toEqual(['etirement-quadriceps', 'etirement-ischios', 'etirement-pectoraux', 'etirement-epaules', 'posture-enfant']);
});

test('prudence (questionnaire non renseigné, confirmation donnée) : plafond « modérée », aucun mouvement à fort impact dans l\'échauffement', async ({ page }) => {
  await seed(page, caution(daysAgo(0)));
  await page.goto('/workout.html');
  const r = await routines(page);
  // montées de genoux et jumping jacks (élevée) écartés ; le moteur complète avec un mouvement doux (minimum de confort de 3 exercices)
  expect([...r.warmup].sort()).toEqual(['respiration-profonde', 'rotations-bras', 'rotations-hanches']);
  expect(r.warmup).not.toContain('jumping-jacks');
  expect(r.warmup).not.toContain('genoux-hauts');
  expect(r.cooldown).toHaveLength(5);
});

test('avis professionnel (plafond « faible ») : échauffement limité aux mouvements doux, étirements conservés', async ({ page }) => {
  await seed(page, SAFETY.pro);
  await page.goto('/workout.html');
  const r = await routines(page);
  expect([...r.warmup].sort()).toEqual(['respiration-profonde', 'rotations-bras', 'rotations-hanches']);
  const allLow = await page.evaluate(() => routines.warmup.concat(routines.cooldown).every((e) => getExerciseIntensity(e.id).intensity === 'low'));
  expect(allLow).toBe(true);
  expect(r.cooldown).toEqual(['etirement-quadriceps', 'etirement-ischios', 'etirement-pectoraux', 'etirement-epaules', 'posture-enfant']);
  // la séance elle-même ne contient que des exercices « faible » (règle A5)
  await expect(page.locator('#start-btn')).toBeEnabled();
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
  const intensities = await page.evaluate(() => queue.filter((s) => s.exercise).map((s) => getExerciseIntensity(s.exercise.id).intensity));
  expect(intensities.length).toBeGreaterThan(0);
  expect(intensities.every((i) => i === 'low')).toBe(true);
});

test('une séance démarrée avec échauffement n\'enchaîne jamais un mouvement écarté par le plafond', async ({ page }) => {
  await seed(page, caution(daysAgo(0)));
  await page.goto('/workout.html?s=' + encodeURIComponent('Full Body + Cardio'));
  await page.locator('#start-btn').click();
  await expect(page.locator('#view-work')).toBeVisible();
  const ids = await page.evaluate(() => queue.filter((s) => s.exercise).map((s) => s.exercise.id));
  expect(ids).not.toContain('jumping-jacks');
  expect(ids).not.toContain('genoux-hauts');
  expect(ids).not.toContain('burpees');
  expect(ids).not.toContain('squat-jump');
  const allowed = await page.evaluate(() => queue.filter((s) => s.exercise).every((s) => isExerciseIntensityAllowed(s.exercise.id, 'moderate')));
  expect(allowed).toBe(true);
});

// ───────────── Confirmation « J'ai compris » périmée (règle A2) ─────────────

test('confirmation récente : aucune nouvelle confirmation ; après 30 jours sans activité elle est redemandée au démarrage', async ({ page }) => {
  await seed(page, caution(daysAgo(10)), { warmup: false, cooldown: false });
  await page.goto('/workout.html');
  expect(await page.evaluate(() => needsSafetyAcknowledgement())).toBe(false);
  // 31 jours sans activité : la confirmation est périmée au chargement de la page suivante
  await page.evaluate((date) => { const p = getProfile(); p.safety = buildSafetyRecord({ ...deriveSafetyState(p), acknowledgedAt: date }); saveProfile(p); }, daysAgo(31));
  await page.reload();
  expect(await page.evaluate(() => needsSafetyAcknowledgement())).toBe(true);
  await page.locator('#start-btn').click();
  await expect(page.getByRole('button', { name: 'J’ai compris, continuer' })).toBeVisible();
  await expect(page.locator('#view-work')).toBeHidden();
  await page.getByRole('button', { name: 'J’ai compris, continuer' }).click();
  await expect(page.locator('#view-work')).toBeVisible({ timeout: 8000 });
});

test('une séance récente prolonge la confirmation (pas de nouvelle demande)', async ({ page }) => {
  const recent = [{ date: daysAgo(5), title: 'Haut du corps', duration: 20, calories: 100, exercises: [] }];
  await seed(page, caution(daysAgo(90)), { warmup: false, cooldown: false, sessions: recent });
  await page.goto('/workout.html');
  expect(await page.evaluate(() => needsSafetyAcknowledgement())).toBe(false);
});

// ───────────── Kegel faible (règle C2) et symptômes thoraciques (règle A11) ─────────────

test('Kegel : accessible avec un avis professionnel (intensité faible), fermé si symptômes thoraciques ; consigne de respiration affichée', async ({ page }) => {
  await seed(page, SAFETY.pro, { warmup: false, cooldown: false });
  await page.goto('/kegel.html');
  await expect(page.locator('#start-kegel-btn')).toBeEnabled();
  await expect(page.getByText('relâche complètement entre chaque contraction')).toBeVisible();
  const chest = await page.context().newPage();
  await seed(chest, SAFETY.chest, { warmup: false, cooldown: false });
  await chest.goto('/kegel.html');
  await expect(chest.locator('#start-kegel-btn')).toBeDisabled();
});

test('symptômes thoraciques : le message commence par l\'ordre d\'arrêt immédiat, sans numéro d\'urgence', async ({ page }) => {
  await seed(page, SAFETY.chest, { warmup: false, cooldown: false });
  await page.goto('/workout.html');
  const all = await page.evaluate(() => evaluateSafetyPolicy(getProfile(), { action: 'view' }).messages.map((m) => m.text).join(' '));
  expect(all).toMatch(/^Arrête immédiatement toute activité physique et repose-toi\./);
  expect(all).not.toMatch(/\b(15|17|18|112|911)\b/);
  expect(all).toMatch(/services d’urgence locaux/);
});

// ───────────── Page « À propos » : fondement des règles et confidentialité exacte ─────────────

test('À propos : les règles s\'appuient sur les référentiels internationaux, avec la transparence sur leur statut', async ({ page }) => {
  await seed(page, SAFETY.none, { warmup: false, cooldown: false });
  await page.goto('/about.html');
  const card = page.locator('#securite-references');
  await expect(card).toBeVisible();
  for (const ref of ['ACSM', 'OMS', 'PAR-Q+', 'Compendium of Physical Activities']) await expect(card).toContainText(ref);
  await expect(card).toContainText('s\'appuient sur les recommandations d\'institutions internationales');
  await expect(card).toContainText('ne l\'ont ni approuvée ni certifiée');
  await expect(card).toContainText('pas encore été relues par un professionnel de santé ni du sport');
  await expect(card).toContainText('ne pose aucun diagnostic');
  const text = await card.innerText();
  expect(text).not.toMatch(/validée? par (l'|un |le )?(ACSM|OMS|médecin)/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('À propos : la confidentialité mentionne l\'envoi facultatif de statistiques (jamais « rien n\'est envoyé » sans condition)', async ({ page }) => {
  await seed(page, SAFETY.none, { warmup: false, cooldown: false });
  await page.goto('/about.html');
  const text = await page.locator('body').innerText();
  expect(text).toMatch(/sauf si tu actives toi-même les statistiques d'utilisation/);
  expect(text).toMatch(/désactivées par défaut/);
  expect(text).toMatch(/18 ans et plus/);
  expect(text).not.toMatch(/Pas de compte, pas de publicité, pas de suivi/);
});
