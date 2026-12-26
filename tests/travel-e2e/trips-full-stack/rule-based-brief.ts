import { expect, type Page } from '@playwright/test';
import { observeOptionPreviewResponse, observeRulesResponse } from './candidate-response';
import type { Stage } from './safe-reporter';

export const parsePath = '/api/trips/rule-based-brief/candidate';
type Phrases = {
  full: string;
  tagged: string;
  weekend: string;
  unsupported: string;
  refused: string;
  marker: string;
  needles: string[];
};

type RouteTiming = { startMs: number; endMs?: number; status?: number; failed?: boolean };
const diagnostics = new WeakMap<Page, Record<string, RouteTiming[]>>();
const measuredPaths: Record<string, string> = {
  '/api/trips/destinations': 'destinations',
  '/api/trips': 'plans',
  '/api/trips/option-preview/availability': 'optionAvailability',
  '/api/trips/rule-based-brief/availability': 'rulesAvailability',
  '/api/trips/rule-based-brief/candidate': 'parse',
  '/api/trips/option-preview': 'preview',
  '/api/trips/option-comparison/availability': 'comparisonAvailability',
  '/api/trips/option-comparison': 'comparison',
};

export function watchRuleDiscovery(page: Page) {
  const events: Record<string, RouteTiming[]> = {};
  diagnostics.set(page, events);
  const requests = new WeakMap<object, RouteTiming>();
  const start = performance.now();
  const now = () => Math.round(performance.now() - start);
  page.on('request', (r) => {
    const route = measuredPaths[new URL(r.url()).pathname];
    if (!route) return;
    events[route] ??= [];
    const list = events[route];
    if (list.length >= 20) return;
    const item = { startMs: now() };
    list.push(item);
    requests.set(r, item);
  });
  page.on('response', (r) => {
    const item = requests.get(r.request());
    if (item) Object.assign(item, { status: r.status(), endMs: now() });
  });
  page.on('requestfailed', (r) => {
    const item = requests.get(r);
    if (item) Object.assign(item, { failed: true, endMs: now() });
  });
}

export async function safeRuleDiagnostic(page: Page) {
  const isVisible = (selector: string) =>
    page
      .locator(selector)
      .isVisible()
      .catch(() => false);
  return {
    timings: diagnostics.get(page),
    titleField: await isVisible('#trip-title'),
    manualCreate: await page
      .getByRole('button', { name: 'Новый план', exact: true })
      .isVisible()
      .catch(() => false),
    signOut: await page
      .getByRole('button', { name: 'Выйти', exact: true })
      .isVisible()
      .catch(() => false),
    manualStart: await isVisible('#trip-rules-mode'),
    localInput: await isVisible('#trip-rules-text'),
    review: await isVisible('#trip-rules-review'),
    previewAction: await isVisible('#trip-option-preview'),
    oidcConfirm: await isVisible('#kc-logout'),
    oidcInfo: await isVisible('#kc-info-message'),
  };
}

export function watchRuleRequests(page: Page, texts: Phrases, localOnly: readonly string[] = []) {
  // Unlike the initial brief, these phrases must never reach even the rules endpoint.
  const protectedPhrases = localOnly.flatMap((phrase) => [
    phrase,
    encodeURIComponent(phrase),
    new URLSearchParams({ q: phrase }).toString().slice(2),
  ]);
  const counts = { parses: 0, previews: 0, saves: 0, leaks: 0 };
  page.on('request', (request) => {
    const url = new URL(request.url());
    const parse = request.method() === 'POST' && url.pathname === parsePath;
    if (parse) counts.parses++;
    if (request.method() === 'POST' && url.pathname === '/api/trips/option-preview') counts.previews++;
    if (request.method() === 'POST' && url.pathname === '/api/trips/saved-options') counts.saves++;
    const observable = [
      url.href,
      decodeURIComponent(url.href),
      ...Object.values(request.headers()),
      ...(parse ? [] : [request.postData() ?? '']),
    ].join('\n');
    const allFields = parse ? observable + '\n' + (request.postData() ?? '') : observable;
    if (texts.needles.some((s) => observable.includes(s)) || protectedPhrases.some((s) => allFields.includes(s)))
      counts.leaks++;
  });
  return counts;
}

export async function privateBrowser(page: Page, texts: Phrases, cleared = false) {
  const storage = await page.context().storageState({ indexedDB: true });
  const document = await page.request.get('/trips');
  expect(document.ok()).toBe(true);
  const surfaces = [
    JSON.stringify(storage),
    await document.text(),
    page.url(),
    await page.evaluate(() => JSON.stringify(sessionStorage)),
  ];
  if (cleared)
    surfaces.push(
      await page.locator('body').innerText(),
      ...(await page
        .locator('textarea, #trip-refinement')
        .evaluateAll((els) => els.map((el) => (el as HTMLTextAreaElement | HTMLInputElement).value))),
    );
  expect(surfaces.some((s) => texts.needles.some((n) => s.includes(n)))).toBe(false);
}

export async function enterRules(page: Page) {
  await page.locator('#trip-rules-mode').click();
  await expect(page.locator('#trip-rules-text')).toBeVisible();
}

export async function completeLogout(page: Page, oidcPort: number) {
  const app = new URL(page.url()).origin;
  const identity = 'http://127.0.0.1:' + oidcPort;
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  // Keycloak asks for explicit logout when the client has already discarded its in-memory ID token.
  await page.waitForURL((u) => u.origin === identity && u.pathname === '/realms/travel/protocol/openid-connect/logout');
  const confirm = page.locator('#kc-logout-confirm #kc-logout');
  await expect(confirm).toBeVisible();
  const url = new URL(page.url());
  expect(url.searchParams.get('post_logout_redirect_uri') === app + '/trips').toBe(true);
  const [submitted] = await Promise.all([
    page.waitForResponse(
      (r) =>
        new URL(r.url()).origin === identity && r.request().method() === 'POST' && r.request().isNavigationRequest(),
    ),
    confirm.click(),
  ]);
  expect([200, 302, 303]).toContain(submitted.status());
  if (submitted.status() === 200 && new URL(page.url()).origin === identity) {
    const back = page.locator('#kc-info-message a').first();
    await expect(back).toBeVisible();
    expect((await back.getAttribute('href')) === app + '/trips').toBe(true);
    await back.click();
  }
  await page.waitForURL((u) => u.origin === app && u.pathname === '/trips' && !u.search && !u.hash);
  await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeVisible();
}

export async function parsePhrase(
  page: Page,
  phrase: string,
  texts: Phrases,
  counts: ReturnType<typeof watchRuleRequests>,
) {
  const before = { ...counts };
  await page.locator('#trip-rules-text').fill(phrase);
  expect(counts.parses).toBe(before.parses);
  const { response: observed, body } = await observeRulesResponse<unknown>(page, () =>
    page.locator('#trip-rules-parse').click(),
  );
  expect(observed.status()).toBe(200);
  expect(observed.headers()['cache-control']).toContain('no-store');
  expect(observed.request().postDataJSON().text === phrase).toBe(true);
  expect(texts.needles.some((n) => JSON.stringify(observed.request().postDataJSON().requestId).includes(n))).toBe(
    false,
  );
  const raw = JSON.stringify(body);
  expect(texts.needles.some((s) => raw.includes(s))).toBe(false);
  await expect(page.locator('#trip-rules-text')).toHaveValue('');
  await expect(page.locator('#trip-rules-review')).toBeVisible();
  expect([counts.parses, counts.previews, counts.saves, counts.leaks]).toEqual([
    before.parses + 1,
    before.previews,
    before.saves,
    0,
  ]);
}

export async function reviewFull(
  page: Page,
  texts: Phrases,
  counts: ReturnType<typeof watchRuleRequests>,
  tagged: boolean,
) {
  const initial = counts.previews;
  await enterRules(page);
  await parsePhrase(page, tagged ? texts.tagged : texts.full, texts, counts);
  await privateBrowser(page, texts);
  await expect(page.locator('#trip-option-preview')).toBeDisabled();
  await page.locator('#trip-rules-use-all').click();
  // The untagged single-preview flow previously confirmed one adult for the weekend.
  if (!tagged) {
    await expect(page.locator('#trip-rules-confirm')).toBeDisabled();
    await page.locator('[data-rule-row="adults"] [data-choice="phrase"]').click();
  }
  await page.locator('#trip-rules-confirm').click();
  await expect(page.locator('#trip-option-preview')).toBeEnabled();
  await privateBrowser(page, texts, true);
  expect(counts.previews).toBe(initial);
}

export async function reviewInTurns(
  page: Page,
  texts: Phrases & Record<'wish' | 'departure' | 'period' | 'partyConflict' | 'single' | 'correction', string>,
  counts: ReturnType<typeof watchRuleRequests>,
) {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterRules(page);
  const question = page.locator('#trip-rules-question');
  const compare = page.locator('#trip-option-compare');
  const confirm = page.locator('#trip-rules-confirm');
  const turn = async (text: string) => {
    await parsePhrase(page, text, texts, counts);
    await expect(compare).toBeDisabled();
    await expect(page.locator('#trip-option-preview')).toBeDisabled();
  };
  await turn(texts.refused);
  await expect(confirm).toBeDisabled();
  await page.locator('#trip-rules-reset').click();
  await expect(page.locator('#trip-rules-review')).toHaveCount(0);
  await privateBrowser(page, texts, true);
  await turn(texts.wish);
  await expect(question).toContainText('Откуда');
  await turn(texts.departure);
  await expect(question).toContainText('Когда');
  await page.locator('[data-rule-row="originId"] [data-choice="phrase"]').click();
  await page.locator('#trip-rules-transfer').click();
  await turn(texts.period);
  await expect(question).toContainText('выходные');
  const conflict = page.locator('#trip-condition-conflict');
  await expect(conflict).toContainText(/среда.*пятница/);
  await expect(confirm).toBeDisabled();
  await page.locator('#trip-rules-use-all').click();
  await expect(page.locator('[data-rule-row="dates"] [aria-pressed=true]')).toHaveCount(0);
  await expect(confirm).toBeDisabled();
  await expect(compare).toBeDisabled();
  await page.locator('#trip-condition-revise').click();
  await expect(conflict).toHaveCount(0);
  const weekend = page.locator('#trip-rules-weekend');
  await expect(weekend).toContainText(/31 октября.*1 ноября.*2026/);
  await expect(page.locator('#trip-start')).toHaveValue('');
  await weekend.click();
  await expect(page.locator('#trip-start')).toHaveValue('');
  await expect(page.locator('#trip-rules-edit-startDate')).toHaveValue('2026-10-31');
  await expect(page.locator('#trip-rules-edit-endDate')).toHaveValue('2026-11-01');
  await expect(question).toContainText('Сколько взрослых');
  await turn(texts.partyConflict);
  await expect(question).toContainText('Сколько взрослых');
  await expect(confirm).toBeDisabled();
  await turn(texts.single);
  await expect(page.locator('[data-rule-row="adults"]')).toContainText('Распознано · 1');
  await turn(texts.correction);
  await expect(page.locator('[data-rule-row="adults"]')).toContainText('Распознано · 2');
  await expect(page.locator('[data-rule-row="originId"]')).toContainText('Москва (из фразы)');
  await privateBrowser(page, texts);
  const fits = await page
    .locator('app-trips-rules-review')
    .evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth);
  expect(fits).toBe(true);
  await page.locator('#trip-rules-use-all').click();
  await expect(confirm).toBeEnabled();
  await expect(compare).toBeDisabled();
  await confirm.click();
  await expect(compare).toBeEnabled();
  await expect(compare).toBeFocused();
  await expect(page.locator('.prompt .conditions')).toContainText('на выходные');
  await expect(page.locator('#trip-start')).toHaveValue('2026-10-31');
  await expect(page.locator('#trip-end')).toHaveValue('2026-11-01');
  await privateBrowser(page, texts, true);
  expect(counts).toEqual({ parses: 7, previews: 0, saves: 0, leaks: 0 });
}

export async function verifyClarifications(
  page: Page,
  texts: Phrases,
  counts: ReturnType<typeof watchRuleRequests>,
  mark: (stage: Stage) => void,
) {
  mark('rule-weekend');
  await enterRules(page);
  await parsePhrase(page, texts.weekend, texts, counts);
  const select = page.locator('#trip-option-preview');
  const confirm = page.locator('#trip-rules-confirm');
  await expect(select).toBeDisabled();
  await expect(confirm).toBeDisabled();
  await page.locator('#trip-rules-use-all').click();
  const choice = (row: string, action: string) => page.locator(`[data-rule-row="${row}"] [data-choice="${action}"]`);
  await choice('originId', 'correct').click();
  await page.locator('#trip-rules-edit-originId').selectOption('moscow');
  await choice('dates', 'correct').click();
  await page.locator('#trip-rules-edit-startDate').fill('2026-10-28');
  await page.locator('#trip-rules-edit-endDate').fill('2026-10-30');
  await choice('adults', 'form').click();
  await expect(confirm).toBeDisabled();
  await expect(page.locator('#trip-condition-conflict')).toContainText(/среда.*пятница/);
  await page.locator('#trip-condition-release').click();
  await confirm.click();
  await expect(select).toBeEnabled();
  expect(counts.previews).toBe(0);
  const picked = await observeOptionPreviewResponse<{ preview: { outcome: string } }>(page, () => select.click());
  expect(picked.response.status()).toBe(200);
  expect(picked.body.preview.outcome).toBe('option');
  expect(counts.previews).toBe(1);
  await page.locator('#trip-rules-manual').click();
  mark('rule-unsupported');
  await enterRules(page);
  await parsePhrase(page, texts.unsupported, texts, counts);
  await expect(page.locator('[data-rule-row="destinationId"]')).toContainText('Казань');
  await expect(select).toBeDisabled();
  await expect(confirm).toBeDisabled();
  await page.locator('#trip-rules-manual').click();
  expect(counts.previews).toBe(1);
}

// Send a malformed version to the real Host, check that the error body is safe and
// the UI remains editable. The transport is observed in the page's browser context.
export async function verifyRefused(page: Page, token: string | null, texts: Phrases) {
  const failed = await page.evaluate(
    async ({ token, text, path }) => {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ requestId: crypto.randomUUID(), rulesVersion: 0, text }),
      });
      return { status: res.status, cache: res.headers.get('cache-control'), body: await res.text() };
    },
    { token, text: texts.refused, path: parsePath },
  );
  expect(failed.status).toBe(400);
  expect(failed.cache).toContain('no-store');
  expect(texts.needles.some((n) => failed.body.includes(n))).toBe(false);
}

type Boundary = {
  observer: {
    busControl: boolean;
    controlHttp: number;
    controlTrace: boolean;
    modelBus: number;
    queueLeaks: number;
    traceLeaks: number;
    outboundHttp: number;
    parses: number;
    previews: number;
    comparisons: number;
    rebuilds: number;
    saves: number;
    reads: number;
  };
  ledgerPresent: boolean;
  ledgerWrites: number;
  commercialRecords: number;
  plans: number;
  receipts: number;
  logLeaks: number;
};

export function checkedBoundaries(b: Boundary) {
  expect(b.observer).toMatchObject({
    busControl: true,
    controlHttp: 1,
    controlTrace: true,
    modelBus: 0,
    queueLeaks: 0,
    traceLeaks: 0,
    outboundHttp: 0,
  });
  expect([b.ledgerWrites, b.commercialRecords, b.logLeaks]).toEqual([0, 0, 0]);
  // No AI process runs in this profile. With zero real dispatches, HTTP calls and ledger
  // entries, the scenario cannot contain an admission, token usage or charge.
  return { ...b, modelUsage: { inputTokens: 0, outputTokens: 0, reservations: 0, charges: 0, usd: 0 } };
}
