// HomeFit Analytics (client) — parcours navigateur sur 4 résolutions avec un faux collecteur local qui enregistre tout ce qu'il reçoit :
// aucune requête sans consentement / pour un mineur / sans collecteur ; contenu exact autorisé ; ni cookie ni referrer ;
// hors ligne puis envoi ; retrait ; aucun envoi des pages sensibles ; application intacte si le collecteur est en panne.
const http = require('http');
const { test, expect } = require('@playwright/test');

const NONE = { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' };

async function startCollector({ status = 200 } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(status, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'text/plain' });
      res.end('ok');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const endpoint = `http://127.0.0.1:${server.address().port}/collect`;
  return { endpoint, requests, events: () => requests.flatMap((r) => (r.method === 'POST' ? JSON.parse(r.body).events : [])), close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}

async function seed(page, { endpoint = null, analytics = null, queue = null, env = null } = {}) {
  await page.addInitScript(({ endpoint, analytics, queue, env }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('hfc_profile', JSON.stringify({ name: 'Prénom Secret', goal: 'forme', level: 'debutant', startDate: '2026-01-01', safety: { status: 'none', responded: true, limitations: [], declined: false, answeredAt: '2026-10-01' } }));
    localStorage.setItem('hfc_settings', JSON.stringify({ theme: 'light', warmup: false, cooldown: false, restSeconds: 45, trainingDays: [1, 2, 4, 5], equipment: ['chaise', 'charges', 'elastique'] }));
    if (endpoint) sessionStorage.setItem('hfc_analytics_dev_endpoint', endpoint);
    if (env) sessionStorage.setItem('hfc_dev_env', env);
    if (analytics) localStorage.setItem('hfc_analytics', JSON.stringify(analytics));
    if (queue) localStorage.setItem('hfc_analytics_queue', JSON.stringify(queue));
    document.cookie = 'session_secret=abc123; path=/';
  }, { endpoint, analytics, queue, env });
}

const ALLOWED_KEYS = { first_open: [], daily: [], error: ['code', 'page'], perf: ['metric', 'ms'], storage_fail: ['op'], checkin_completed: ['value'] };
const BASE = ['day', 'ev', 'id', 'v'];
const OPT_IN = async (page) => {
  await page.goto('/settings.html#statistiques');
  await page.locator('#analytics-age-adult').check();
  await page.locator('label.switch:has(#analytics-switch)').click();
};

test('collecteur indisponible (adresse vide) : carte « pas disponible », interrupteur inactif, aucune requête', async ({ page }) => {
  const seen = [];
  page.on('request', (r) => { if (!r.url().includes('127.0.0.1:4173')) seen.push(r.url()); });
  await seed(page, { endpoint: 'off' });
  await page.goto('/settings.html');
  await expect(page.locator('#analytics-card h2')).toContainText('Statistiques d\'utilisation (facultatif)');
  await expect(page.locator('#analytics-card')).toContainText('Refusé par défaut');
  await expect(page.locator('#analytics-desc')).toContainText('Pas disponible');
  await expect(page.locator('#analytics-switch')).toBeDisabled();
  await expect(page.locator('#analytics-switch')).not.toBeChecked();
  for (const p of ['dashboard', 'workout', 'progress', 'settings']) await page.goto(`/${p}.html`);
  expect(seen).toEqual([]);
  expect(await page.evaluate(() => [localStorage.getItem('hfc_analytics'), localStorage.getItem('hfc_analytics_queue')])).toEqual([null, null]);
});

test('collecteur de production configuré, sans consentement : AUCUNE requête vers l\'extérieur, l\'âge est demandé d\'abord', async ({ page }) => {
  const seen = [];
  page.on('request', (r) => { if (!r.url().includes('127.0.0.1:4173')) seen.push(r.url()); });
  await seed(page, { env: 'production' }); // simule l'adresse de production : son collecteur est configuré
  for (const p of ['index', 'dashboard', 'workout', 'progress', 'library', 'kegel', 'checkin', 'settings']) await page.goto(`/${p}.html`);
  await expect(page.locator('#analytics-desc')).toContainText('question d\'âge');
  await expect(page.locator('#analytics-switch')).toBeDisabled();
  await page.locator('#analytics-age-adult').check();
  await expect(page.locator('#analytics-switch')).toBeEnabled();
  await expect(page.locator('#analytics-switch')).not.toBeChecked();
  await page.waitForTimeout(400);
  expect(seen).toEqual([]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_analytics')))).toEqual({ age: 'adult', consent: false });
  expect(await page.evaluate(() => localStorage.getItem('hfc_analytics_queue'))).toBeNull();
});

test('collecteur présent mais pas de consentement : zéro requête, zéro identifiant sur toutes les pages', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint });
  for (const p of ['index', 'dashboard', 'workout', 'progress', 'library', 'kegel', 'checkin', 'settings']) await page.goto(`/${p}.html`);
  await page.waitForTimeout(300);
  expect(collector.requests).toEqual([]);
  expect(await page.evaluate(() => [localStorage.getItem('hfc_analytics'), localStorage.getItem('hfc_analytics_queue')])).toEqual([null, null]);
  await collector.close();
});

test('l\'interrupteur n\'est proposé qu\'après la réponse « adulte » ; mineur ou sans réponse : indisponible', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint });
  await page.goto('/settings.html');
  const sw = page.locator('#analytics-switch');
  await expect(sw).toBeDisabled();
  await expect(page.locator('#analytics-desc')).toContainText('question d\'âge');
  await page.locator('#analytics-age-minor').check();
  await expect(sw).toBeDisabled();
  await expect(page.locator('#analytics-desc')).toContainText('moins de 18 ans');
  await page.locator('#analytics-age-unknown').check();
  await expect(sw).toBeDisabled();
  await page.locator('#analytics-age-adult').check();
  await expect(sw).toBeEnabled();
  await expect(sw).not.toBeChecked(); // refusé tant qu'on ne l'a pas explicitement accepté
  await page.waitForTimeout(300);
  expect(collector.requests).toEqual([]);
  await collector.close();
});

test('consentement : seuls first_open et daily partent, champs exacts, sans cookie ni referrer ni donnée personnelle', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint });
  await OPT_IN(page);
  await expect.poll(() => collector.events().length).toBeGreaterThanOrEqual(2);
  const events = collector.events();
  expect(events.map((e) => e.ev).sort()).toEqual(['daily', 'first_open']);
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_analytics')).installId);
  for (const e of events) {
    expect(Object.keys(e).sort()).toEqual([...BASE, ...ALLOWED_KEYS[e.ev]].sort());
    expect(e.id).toBe(id);
    expect(e.v).toBe(1);
  }
  for (const r of collector.requests) {
    expect(r.headers.cookie).toBeUndefined();
    expect(r.headers.referer).toBeUndefined();
    expect(r.headers.authorization).toBeUndefined();
    expect(r.headers['content-type']).toMatch(/^text\/plain/);
    expect(r.body).not.toMatch(/Prénom Secret|session_secret|abc123|chest|knees|safety|kegel|fasting|score/i);
  }
  await collector.close();
});

test('un seul « first_open » et un seul « daily » par jour malgré plusieurs pages et rechargements', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint });
  await OPT_IN(page);
  await expect.poll(() => collector.events().length).toBeGreaterThanOrEqual(2);
  for (const p of ['dashboard', 'workout', 'progress']) await page.goto(`/${p}.html`);
  await page.reload();
  await page.waitForTimeout(400);
  // Livraison « au moins une fois » : si la page change pendant un envoi, la file est renvoyée ; le collecteur dédoublonne (id, jour, événement).
  // Le client ne CRÉE donc qu'un seul « first_open » et un seul « daily » par jour : on compare les événements distincts.
  const distinct = [...new Set(collector.events().map((e) => `${e.id}|${e.day}|${e.ev}`))];
  expect(distinct.filter((k) => k.endsWith('|first_open'))).toHaveLength(1);
  expect(distinct.filter((k) => k.endsWith('|daily'))).toHaveLength(1);
  await collector.close();
});

test('retrait : identifiant et file supprimés, plus aucune requête', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint });
  await OPT_IN(page);
  await expect.poll(() => collector.events().length).toBeGreaterThanOrEqual(2);
  await page.locator('label.switch:has(#analytics-switch)').click();
  expect(await page.evaluate(() => [JSON.parse(localStorage.getItem('hfc_analytics')), localStorage.getItem('hfc_analytics_queue')])).toEqual([{ age: 'adult', consent: false }, null]);
  const count = collector.requests.length;
  for (const p of ['dashboard', 'workout', 'settings']) await page.goto(`/${p}.html`);
  await page.waitForTimeout(400);
  expect(collector.requests.length).toBe(count);
  await collector.close();
});

test('déclarer « moins de 18 ans » après consentement retire tout immédiatement', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint });
  await OPT_IN(page);
  await expect.poll(() => collector.events().length).toBeGreaterThanOrEqual(2);
  await page.locator('#analytics-age-minor').check();
  await expect(page.locator('#analytics-switch')).toBeDisabled();
  await expect(page.locator('#analytics-switch')).not.toBeChecked();
  expect(await page.evaluate(() => [JSON.parse(localStorage.getItem('hfc_analytics')), localStorage.getItem('hfc_analytics_queue')])).toEqual([{ age: 'minor', consent: false }, null]);
  const count = collector.requests.length;
  await page.goto('/dashboard.html');
  await page.waitForTimeout(300);
  expect(collector.requests.length).toBe(count);
  await collector.close();
});

test('hors ligne : événements gardés en file, envoyés au retour du réseau, application utilisable', async ({ page, context }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint, analytics: { age: 'adult', consent: true, installId: 'ab'.repeat(16), grantedOn: '2026-10-01', firstOpenSent: true, lastDaily: new Date().toISOString().slice(0, 10) } });
  await page.goto('/settings.html'); // enregistre le Service Worker et met en cache
  await page.waitForTimeout(500);
  await context.setOffline(true);
  await page.evaluate(() => { localStorage.setItem('hfc_analytics', JSON.stringify({ age: 'adult', consent: true, installId: 'ab'.repeat(16), grantedOn: '2026-10-01', firstOpenSent: true, lastDaily: '2000-01-01' })); localStorage.removeItem('hfc_analytics_queue'); });
  collector.requests.length = 0;
  await page.evaluate(() => { analyticsInit(); });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_analytics_queue')).map((e) => e.ev))).toEqual(['daily']);
  expect(collector.requests).toEqual([]);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => collector.events().map((e) => e.ev)).toEqual(['daily']);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('hfc_analytics_queue'))).toBe('[]'); // la file est vidée après la réponse
  await collector.close();
});

test('collecteur en panne (500) : l\'application fonctionne, la file est conservée', async ({ page }) => {
  const collector = await startCollector({ status: 500 });
  await seed(page, { endpoint: collector.endpoint, analytics: { age: 'adult', consent: true, installId: 'cd'.repeat(16), grantedOn: '2026-10-01', firstOpenSent: false, lastDaily: null } });
  await page.goto('/dashboard.html');
  await expect(page.locator('#readiness-card')).toBeVisible();
  await expect.poll(() => collector.requests.length).toBeGreaterThan(0);
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('hfc_analytics_queue')))).length).toBeGreaterThan(0);
  await page.goto('/workout.html');
  await expect(page.locator('body')).not.toContainText('Erreur');
  await collector.close();
});

test('collecteur injoignable : aucune erreur visible, navigation normale', async ({ page }) => {
  await seed(page, { endpoint: 'http://127.0.0.1:9/collect', analytics: { age: 'adult', consent: true, installId: 'ef'.repeat(16), grantedOn: '2026-10-01', firstOpenSent: false, lastDaily: null } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/dashboard.html');
  await page.goto('/progress.html');
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
});

test('check-in terminé : seul le fait « terminé » (booléen) part, jamais les réponses ni le score ; une fois par jour', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint, analytics: { age: 'adult', consent: true, installId: '12'.repeat(16), grantedOn: '2026-10-01', firstOpenSent: true, lastDaily: new Date().toISOString().slice(0, 10) } });
  await page.goto('/checkin.html');
  for (const [id, v] of [['sleep', 2], ['energy', 3], ['soreness', 4], ['stress', 5]]) await page.locator(`.scale-options label:has(input[name="${id}"][value="${v}"])`).click();
  await expect(page.locator('#hrs-score')).toBeVisible();
  await page.evaluate(() => analyticsFlush());
  await expect.poll(() => collector.events().filter((e) => e.ev === 'checkin_completed').length).toBe(1);
  const ev = collector.events().find((e) => e.ev === 'checkin_completed');
  expect(Object.keys(ev).sort()).toEqual([...BASE, 'value'].sort());
  expect(ev.value).toBe(true);
  for (const r of collector.requests) expect(r.body).not.toMatch(/sleep|energy|soreness|stress|hrs|score|"answers"/i);
  await page.getByRole('button', { name: /Recommencer/ }).click().catch(() => {});
  for (const [id, v] of [['sleep', 5], ['energy', 5], ['soreness', 1], ['stress', 1]]) await page.locator(`.scale-options label:has(input[name="${id}"][value="${v}"])`).click();
  await page.evaluate(() => analyticsFlush());
  await page.waitForTimeout(300);
  expect(collector.events().filter((e) => e.ev === 'checkin_completed')).toHaveLength(1);
  await collector.close();
});

test('pages sensibles : aucune page nommée, une erreur y est signalée sous « other » seulement', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint, analytics: { age: 'adult', consent: true, installId: '34'.repeat(16), grantedOn: '2026-10-01', firstOpenSent: true, lastDaily: new Date().toISOString().slice(0, 10) } });
  for (const p of ['kegel', 'test', 'nutrition', 'jeune']) {
    await page.goto(`/${p}.html`);
    await page.evaluate(() => analyticsReportError('js_error'));
  }
  await page.evaluate(() => analyticsFlush());
  await expect.poll(() => collector.events().filter((e) => e.ev === 'error').length).toBeGreaterThan(0);
  for (const e of collector.events().filter((e) => e.ev === 'error')) expect(e.page).toBe('other');
  await collector.close();
});

test('l\'identifiant n\'apparaît ni dans l\'export ni dans la sauvegarde locale', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint, analytics: { age: 'adult', consent: true, installId: '56'.repeat(16), grantedOn: '2026-10-01', firstOpenSent: true, lastDaily: new Date().toISOString().slice(0, 10) } });
  await page.goto('/settings.html');
  const exported = await page.evaluate(() => JSON.stringify(collectExportData()));
  expect(exported).not.toContain('56'.repeat(16));
  expect(exported).not.toMatch(/analytics/i);
  await collector.close();
});

test('carte lisible : pas de défilement horizontal, cibles tactiles ≥ 24 px, étiquettes accessibles', async ({ page }) => {
  const collector = await startCollector();
  await seed(page, { endpoint: collector.endpoint });
  await page.goto('/settings.html#statistiques');
  await expect(page.locator('#analytics-card')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const card = await page.locator('#analytics-card').boundingBox();
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(page.viewportSize().width);
  for (const sel of ['#analytics-age-adult', '#analytics-age-minor', '#analytics-age-unknown']) {
    const box = await page.locator(`label:has(${sel})`).boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(24);
  }
  await expect(page.getByRole('checkbox', { name: /Partager des statistiques anonymes/ })).toBeAttached();
  await expect(page.getByRole('group', { name: 'Ton âge' })).toBeVisible();
  await collector.close();
});
