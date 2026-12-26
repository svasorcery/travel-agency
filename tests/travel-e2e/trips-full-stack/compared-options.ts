import { createHash } from 'node:crypto';
import { type BrowserContext, expect, type Locator, type Page } from '@playwright/test';
import type { TripOptionPreview } from '@travel/api-client';
import {
  observeOptionComparisonResponse,
  observeSavedOptionResponse,
  observeWalkRebuildResponse,
} from './candidate-response';
import { observeResponse } from './response-observation';
import {
  checkedBoundaries,
  parsePath,
  privateBrowser,
  reviewFull,
  reviewInTurns,
  watchRuleRequests,
} from './rule-based-brief';
import type { Stage } from './safe-reporter';

type Session = { page: Page; context: BrowserContext; token: string | null };
type Open = (owner?: number, beforeLogin?: (page: Page) => void) => Promise<Session>;
type Owned = { mode: string; e2eProfile?: string; id: string; webPort: number; stateDir: string };
type Item = { preview: TripOptionPreview; selection: { tripId: string; selectionToken: string } };
const comparison = '/api/trips/option-comparison';
const save = '/api/trips/saved-options';
const history = (id: string) => '/api/trips/' + id + '/saved-option';

function watchTripWrites(page: Page, port: number, posts: string[]) {
  page.context().on('request', (request) => {
    const url = new URL(request.url());
    if (
      url.origin === 'http://127.0.0.1:' + port &&
      url.pathname.startsWith('/api/trips') &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())
    ) {
      posts.push(request.method() + ' ' + url.pathname);
    }
  });
}

async function savedExpenseFields(page: Page, meals: string, transfers: string, subtotal: string) {
  await expect(page.locator('.day fieldset.block')).toHaveCount(0);
  const expenses = page.getByRole('group', { name: 'Питание и трансфер за всю поездку' });
  const mealField = expenses.getByRole('textbox', { name: 'Питание, RUB' });
  const transferField = expenses.getByRole('textbox', { name: 'Трансфер, RUB' });
  await expect(mealField).toHaveValue(meals);
  await expect(transferField).toHaveValue(transfers);
  await expect(page.locator('.estimates strong')).toHaveText(`${subtotal} RUB`);
  return { mealField, transferField };
}

async function rendered(card: Locator, preview: TripOptionPreview, catalogue: 'C' | 'D') {
  const option = preview.option;
  expect(preview.catalogueVersion).toBe(catalogue);
  if (!option) throw new Error('Compared option is absent.');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-option-flight]')).toContainText(option.flight.id);
  const times = [option.hotel.checkInAt, option.hotel.checkOutAt];
  for (const leg of [option.flight.outbound, option.flight.inbound]) {
    const row = card.locator('dd').filter({ has: card.page().locator(`time[datetime="${leg.departsAt}"]`) });
    await expect(row).toContainText(leg.fromAirport);
    await expect(row).toContainText(leg.toAirport);
    times.push(leg.departsAt, leg.arrivesAt);
  }
  for (const instant of times)
    await expect(card.locator(`time[datetime="${instant}"]`).first()).toContainText(instant.slice(11, 16));
  const hotel = card.locator('[data-option-hotel]');
  await expect(hotel).toContainText(option.hotel.name);
  await expect(hotel).toContainText(option.hotel.id);
  await expect(hotel).toContainText(option.hotel.nights === 1 ? '1 ночь' : '2 ночи');
  await expect(card.locator('[data-option-day]')).toHaveCount(option.days.length);
  for (const day of option.days) {
    const block = card.locator(`[data-option-day="${day.date}"]`);
    await expect(block).toBeVisible();
    if (day.windowStart && day.windowEnd) {
      await expect(block.locator('[data-option-window]')).toContainText(day.windowStart);
      await expect(block.locator('[data-option-window]')).toContainText(day.windowEnd);
    }
    if (day.emptyReason) await expect(block.locator(`[data-empty-reason="${day.emptyReason}"]`)).toBeVisible();
    const stops = block.locator('[data-option-stop]');
    await expect(stops).toHaveCount(day.stops.length);
    for (const [i, stop] of day.stops.entries()) {
      await expect(stops.nth(i)).toHaveAttribute('data-option-stop', stop.id);
      await expect(stops.nth(i)).toContainText(stop.title);
      await expect(stops.nth(i)).toContainText(stop.start);
      await expect(stops.nth(i)).toContainText(stop.end);
    }
  }
  const rub = (amount: string) => new Intl.NumberFormat('ru-RU').format(Number(amount)) + ' ₽';
  await expect(card.locator('[data-option-subtotal] [data-currency="RUB"]')).toContainText(
    rub(option.price.knownSubtotal),
  );
  for (const line of option.price.components) {
    const renderedLine = card.locator(`[data-price-component="${line.component}"]`);
    await expect(renderedLine).toBeVisible();
    if (line.currency === 'RUB' && line.amount !== null) await expect(renderedLine).toContainText(rub(line.amount));
  }
  await expect(card).toContainText(/питани/i);
  await expect(card).toContainText(/трансфер/i);
}

const rebuildPath = comparison + '/rebuild';
const placesRequest = 'Хочу дешевле, но обязательно оставь Арку Главного штаба и Певческий мост';

async function checkDecemberReturn(page: Page) {
  await page.locator('#trip-event-open').click();
  await expect(page.locator('#trip-event-date')).toHaveValue('2026-12-17');
  await page.locator('#trip-event-end').fill('12:00');
  await page.locator('#trip-event-start').fill('11:00');
  await page.locator('#trip-walk-submit').click();
  const evening = page.locator('[data-event-option="1"]');
  await expect(evening).toContainText('Аничков мост');
  await expect(evening).toContainText('10:16–10:36');
  await expect(evening).toContainText('Возвращение к 10:52');
  await expect(evening).not.toContainText('Возвращение к 11:20');
  await expect(page.locator('#trip-option-save')).toHaveCount(0);
  await page.locator('[data-event-view="1"]').click();
  await expect(page.locator('#walk-comparison')).toBeFocused();
  await expect(page.locator('#walk-comparison')).toBeInViewport();
  await page.locator('#trip-walk-cancel').click();
}

async function verifyWalkRebuild(page: Page, brief: unknown, early: Item, late: Item) {
  const request = page.locator('#trip-refinement');
  await request.fill(placesRequest);
  await request.press('Enter');
  const pin = (id: string) => page.locator(`[data-walk-place="${id}"] [data-pin]`);
  const staff = 'spb-general-staff',
    bridge = 'spb-pevchesky-bridge',
    green = 'spb-green-bridge';
  await expect(pin(staff)).toHaveAttribute('aria-pressed', 'true');
  await expect(pin(bridge)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-walk-target="1"]')).toHaveAttribute('aria-pressed', 'true');
  const calculate = () =>
    observeWalkRebuildResponse<{ outcome: string; reasons: string[]; items: Item[] }>(page, () =>
      page.locator('#trip-walk-submit').click(),
    );
  await pin(green).click();
  const conflict = await calculate();
  expect(conflict.response.headers()['cache-control']).toContain('no-store');
  expect(conflict.body).toEqual({ outcome: 'noMatch', reasons: ['noWalks'], items: [] });
  await expect(page.locator('#trip-walk-message')).toContainText('не больше 2');
  await expect(page.locator('#trip-option-save, #trip-walk-accept')).toHaveCount(0);
  await expect(pin(staff)).toHaveAttribute('aria-pressed', 'true');
  await page.locator(`[data-walk-place="${green}"] [data-exclude]`).click();
  const rebuilt = await calculate();
  expect(rebuilt.response.headers()['cache-control']).toContain('no-store');
  expect(rebuilt.response.request().postDataJSON()).toEqual({
    brief,
    walk: {
      flightId: 'RT6',
      hotelId: 'H4',
      pinned: [staff, bridge],
      excluded: [green],
      walkDates: ['2026-11-01'],
    },
  });
  expect(rebuilt.body.items).toHaveLength(1);
  const item = rebuilt.body.items[0];
  const option = item.preview.option;
  if (!option || !item.selection) throw new Error('No savable rebuilt journey');
  expect(option.flight).toEqual(late.preview.option?.flight);
  expect(option.hotel).toEqual(late.preview.option?.hotel);
  expect(option.price).toEqual(late.preview.option?.price);
  expect(option.days[0].stops).toHaveLength(0);
  expect(option.days[1].stops.map((s) => s.id).sort()).toEqual([staff, bridge]);
  expect(option.days[1].stops.some((s) => s.id === green)).toBe(false);
  for (const previous of [early, late]) {
    expect(item.selection.selectionToken === previous.selection.selectionToken).toBe(false);
    expect(item.selection.tripId === previous.selection.tripId).toBe(false);
    expect(JSON.stringify(option) === JSON.stringify(previous.preview.option)).toBe(false);
  }
  await expect(page.locator('[data-walk-compare]')).toContainText('Без прогулки');
  await expect(page.locator('#walk-heading')).toBeFocused();
  await expect(page.locator('#walk-heading')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-walk-compare] .lost')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#trip-option-save')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('app-trip-walk-rebuild details summary').click();
  await rendered(page.locator('#trip-rebuilt'), item.preview, 'C');
  await page.locator('#trip-walk-accept').press('Enter');
  await expect(page.locator('#trip-option-save')).toBeEnabled();
  await page.locator('#trip-walk-edit').click();
  await pin(green).click();
  await expect(page.locator('#trip-option-save')).toHaveCount(0);
  await page.getByRole('button', { name: 'Вернуться к принятой программе' }).click();
  await expect(page.locator('#trip-option-save')).toBeEnabled();
  await expect(page.locator('app-trip-walk-rebuild .checks')).toContainText('Исключено · Зелёный мост');
  return item;
}

export async function verifyComparedOptions(state: Owned, mark: (stage: Stage) => void, open: Open) {
  // eslint-disable-next-line @nx/enforce-module-boundaries -- Only the launcher has the owned container identities.
  const stack = await import('../../../tools/trips/local-stack.mjs');
  const { savedOptionFixture, switchSavedVerification, ruleBoundaryFacts, ruleFixtureText, captureDatabaseSnapshot } =
    stack;
  const december = state.e2eProfile === 'compare-spb-december-2026';
  const catalogue = december ? 'D' : 'C';
  const morning = 'Утренний прилёт, ' + (december ? '07:35' : '09:00');
  const evening = 'Вечерний прилёт, ' + (december ? '21:35' : '20:00');
  const texts = ruleFixtureText(state.id, state.e2eProfile);
  const saturday = 'Хочу дешевле, но сохрани прогулку в субботу';
  const sunday = 'Хочу дешевле, но сохрани прогулку в воскресенье';
  const privateValues: string[] = december ? [] : [saturday, sunday, placesRequest];
  const tripFacts: string[] = [];
  const boundary = async () => checkedBoundaries(await ruleBoundaryFacts(state, [...privateValues, ...tripFacts]));
  const checkPrivateStorage = async (session: Session) => {
    const storage =
      JSON.stringify(await session.context.storageState({ indexedDB: true })) +
      (await session.page.evaluate(() => JSON.stringify(sessionStorage)));
    expect([...privateValues, ...tripFacts, ...texts.needles].some((value) => storage.includes(value))).toBe(false);
  };
  let database = await savedOptionFixture(state);
  const counts = async (id?: string) => database.command('saved-facts', id);
  const auth = (s: Session) => ({ Authorization: 'Bearer ' + s.token });
  const activePosts: string[] = [];
  const owner = await open(0, (p) => watchTripWrites(p, state.webPort, activePosts));
  const page = owner.page;
  const requests = watchRuleRequests(page, texts, privateValues);
  if (december) await reviewFull(page, texts, requests, true);
  else await reviewInTurns(page, texts, requests);
  const parses = december ? 1 : 7;
  const parsePosts = Array<string>(parses).fill('POST ' + parsePath);
  const before = await boundary();
  expect(before.observer).toMatchObject({ parses, comparisons: 0, previews: 0, saves: 0 });
  expect(activePosts).toEqual([...parsePosts]);
  mark('compare-cards');
  await page.setViewportSize({ width: 390, height: 844 });
  const narrowViewport = page.viewportSize()?.width;
  const captured = await observeOptionComparisonResponse<{ outcome: string; reasons: string[]; items: Item[] }>(
    page,
    () => page.getByRole('button', { name: 'Сравнить варианты', exact: true }).click(),
  );
  expect(captured.response.headers()['cache-control']).toContain('no-store');
  const brief = captured.response.request().postDataJSON().brief;
  if (!december)
    expect(captured.response.request().postDataJSON()).toEqual({
      brief: {
        originId: 'moscow',
        destinationId: 'saint-petersburg',
        startDate: '2026-10-31',
        endDate: '2026-11-01',
        adults: 2,
        interests: ['architecture'],
        pace: 'relaxed',
        currency: 'RUB',
        totalBudget: null,
      },
    });
  expect(captured.body.outcome).toBe('options');
  expect(captured.body.reasons).toEqual([]);
  expect(captured.body.items).toHaveLength(2);
  const [early, late] = captured.body.items;
  expect(early.preview.option?.flight.outbound.arrivesAt.slice(11, 16)).toBe(december ? '07:35' : '09:00');
  expect(late.preview.option?.flight.outbound.arrivesAt.slice(11, 16)).toBe(december ? '21:35' : '20:00');
  expect(early.preview.option?.price.knownSubtotal).toBe(december ? '32532.00' : '24000.00');
  expect(late.preview.option?.price.knownSubtotal).toBe(december ? '33732.00' : '18000.00');
  if (december) {
    expect(brief).toMatchObject({ startDate: '2026-12-15', endDate: '2026-12-17', adults: 2 });
    for (const item of [early, late]) {
      expect(item.preview).toMatchObject({
        datasetVersion: '2',
        datasetHash: '90687ca80b09bad874399c680d1a913e681156c40e83ccd2dc10806351fa15f9',
        dataUrl: '/trips-data/saint-petersburg-outdoor/2/saint-petersburg-v2.manifest.json',
      });
    }
    const manifest = await owner.context.request.get(early.preview.dataUrl);
    expect(manifest.ok()).toBe(true);
    expect(
      createHash('sha256')
        .update(await manifest.body())
        .digest('hex'),
    ).toBe('222a6b48126efee5cd354c56763fb0523e967f53b75d8ac2c25c080240f6f089');
    expect(late.preview.option?.hotel.checkInAt.slice(11, 16)).toBe('23:05');
    expect(early.preview.option?.days.map((day) => [day.windowStart, day.windowEnd])).toEqual([
      ['14:53', '17:05'],
      ['10:45', '17:16'],
      ['10:16', '11:35'],
    ]);
    expect(early.preview.option).toMatchObject({ hotelToWalkMinutes: 53, walkToHotelMinutes: 55 });
    await expect(page.locator('#trip-option-example')).toContainText('Снимок цен и расписаний');
  } else {
    await expect(page.locator('.prompt .conditions')).toContainText('на выходные');
    expect(early.preview.option?.flight.id).toBe('RT5');
    expect(late.preview.option?.flight.id).toBe('RT6');
    for (const { preview } of [early, late]) {
      expect(preview.option?.hotel).toMatchObject({ id: 'H4', nights: 1, adults: 2 });
      expect(preview.option?.days.map((day) => day.date)).toEqual(['2026-10-31', '2026-11-01']);
      expect(preview.option?.flight.inbound.departsAt.slice(0, 16)).toBe('2026-11-01T18:00');
      expect(preview.option?.days[1].stops.length).toBeGreaterThan(0);
    }
  }
  expect(early.preview.option?.days[0].stops.length).toBeGreaterThan(0);
  expect(late.preview.option?.days[0].stops).toHaveLength(0);
  expect(late.preview.option?.days[1].stops.length).toBeGreaterThan(0);
  for (const item of [early, late]) {
    expect(typeof item.selection?.selectionToken === 'string' && item.selection.selectionToken.length > 0).toBe(true);
    privateValues.push(item.selection.selectionToken);
    const option = item.preview.option;
    if (!option) throw new Error('Compared option is absent.');
    tripFacts.push(
      option.flight.outbound.arrivesAt,
      option.hotel.name,
      ...option.days.flatMap((day) => day.stops.map((stop) => stop.title)),
    );
  }
  expect(early.selection.tripId !== late.selection.tripId).toBe(true);
  expect(early.selection.selectionToken !== late.selection.selectionToken).toBe(true);
  await rendered(page.getByRole('article', { name: morning, exact: true }), early.preview, catalogue);
  await rendered(page.getByRole('article', { name: evening, exact: true }), late.preview, catalogue);
  await expect(page.locator('.difference')).toContainText(december ? /1\s?200\s*₽/ : /6\s?000\s*₽/);
  const compactSummaries = page.locator('.mobile-comparison-summaries');
  const cardSummaries = page.locator('.cards .card-comparison-summary');
  await expect(compactSummaries).toBeVisible();
  await expect(compactSummaries.getByRole('heading')).toHaveText([morning, evening]);
  await expect(compactSummaries.locator('dl')).toContainText([
    december ? /32\s532\s₽.*Первая точка в 14:53/s : /24\s000\s₽.*Первая точка в 14:20/s,
    december ? /33\s732\s₽.*Прогулки в плане нет/s : /18\s000\s₽.*Прогулки в плане нет/s,
  ]);
  expect(
    await compactSummaries.evaluate(
      (element) =>
        element.getBoundingClientRect().bottom <=
        (element.parentElement?.querySelector('.cards')?.getBoundingClientRect().top ?? -1),
    ),
  ).toBe(true);
  await expect(cardSummaries.first()).toBeHidden();
  await expect(cardSummaries.last()).toBeHidden();
  if (december) {
    const expenses = page.locator('[data-comparison-expenses]');
    await expenses.getByText('Учесть питание и трансфер', { exact: true }).click();
    const morningExpenses = expenses.getByRole('group', { name: morning, exact: true });
    const eveningExpenses = expenses.getByRole('group', { name: evening, exact: true });
    await morningExpenses.getByRole('textbox', { name: 'Питание, RUB', exact: true }).fill('5 000');
    await morningExpenses.getByRole('textbox', { name: 'Трансфер, RUB', exact: true }).fill('1 000,50');
    await eveningExpenses.getByRole('textbox', { name: 'Питание, RUB', exact: true }).fill('4 500');
    await expect(expenses.locator('[data-expense-difference]')).toHaveCount(0);
    await eveningExpenses.getByRole('textbox', { name: 'Трансфер, RUB', exact: true }).fill('0');
    await expect(morningExpenses.locator('[data-expense-total]')).toHaveText(/Оценка поездки\s+38\s532,50\s₽/);
    await expect(eveningExpenses.locator('[data-expense-total]')).toHaveText(/Оценка поездки\s+38\s232\s₽/);
    await expect(expenses.locator('[data-expense-difference]')).toContainText(/дешевле на 300,50\s₽/);
  }
  mark('compare-keyboard-save');
  const earlyControl = page.getByRole('radio', { name: morning, exact: true });
  const lateControl = page.getByRole('radio', { name: evening, exact: true });
  for (const [label, control] of [
    [morning, earlyControl],
    [evening, lateControl],
  ] as const) {
    const card = page.getByRole('article', { name: label, exact: true });
    const headingId = await card.getByRole('heading', { name: label, exact: true }).getAttribute('id');
    if (!headingId) throw new Error('Compared card has no named heading.');
    await expect(control).toHaveAttribute('aria-labelledby', headingId);
    await expect(card).toHaveAttribute('aria-labelledby', headingId);
    expect(
      await card.evaluate(
        (el) =>
          el.getBoundingClientRect().right <= document.documentElement.clientWidth &&
          el.getBoundingClientRect().left >= 0 &&
          el.scrollWidth <= el.clientWidth + 1,
      ),
    ).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true,
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(compactSummaries).toBeHidden();
  await expect(cardSummaries.first()).toBeVisible();
  await expect(cardSummaries.last()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const saveButton = page.getByRole('button', { name: 'Сохранить поездку', exact: true });
  await expect(saveButton).toHaveCount(1);
  await expect(saveButton).toBeDisabled();
  await earlyControl.focus();
  await earlyControl.press('Space');
  await expect(earlyControl).toBeChecked();
  await earlyControl.press('ArrowDown');
  await expect(lateControl).toBeFocused();
  await expect(lateControl).toBeChecked();
  await expect(earlyControl).not.toBeChecked();
  if (!december) {
    // Refine this exact comparison after checking ordinary keyboard navigation.
    await lateControl.press('ArrowUp');
    await expect(earlyControl).toBeChecked();
    const request = page.getByRole('textbox', { name: 'Что изменить в поездке?' });
    const answer = page.locator('#trip-refinement-answer');
    await page.locator('#trip-title').fill('Архитектура Петербурга');
    await request.fill(saturday);
    await request.press('Shift+Enter');
    await expect(request).toHaveValue(saturday);
    await expect(earlyControl).toBeChecked();
    await expect(saveButton).toBeDisabled();
    expect(activePosts).toEqual([...parsePosts, 'POST ' + comparison]);
    await request.press('Enter');
    await expect(request).toHaveValue('');
    await expect(answer).toContainText(/6\s?000\s*₽/);
    await expect(answer).toContainText('в субботу');
    await expect(answer).toContainText('20:00');
    await expect(earlyControl).toBeChecked();
    await expect(lateControl).toBeDisabled();
    await expect(page.locator('#trip-refinement-choose')).toHaveCount(0);
    await page.locator('#trip-refinement-keep').click();
    await expect(earlyControl).toBeChecked();
    await expect(saveButton).toBeEnabled();
    await page.locator('[data-release-walk]').click();
    await request.fill(sunday);
    await page.locator('#trip-refinement-check').click();
    await expect(request).toHaveValue('');
    await expect(answer).toContainText(/6\s?000\s*₽/);
    await expect(answer).toContainText('в воскресенье');
    await expect(answer).toContainText('в субботу');
    await expect(earlyControl).toBeChecked();
    await expect(lateControl).not.toBeChecked();
    await expect(page.locator('.prompt .conditions')).toContainText('на выходные');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const choose = page.locator('#trip-refinement-choose');
    await expect(choose).toBeEnabled();
    await request.fill(saturday);
    await expect(choose).toHaveCount(0);
    await expect(lateControl).toBeDisabled();
    await expect(saveButton).toBeDisabled();
    await page.locator('#trip-refinement-cancel').click();
    await expect(request).toHaveValue('');
    await expect(earlyControl).toBeChecked();
    await expect(answer).toContainText('в воскресенье');
    await choose.press('Enter');
    await expect(lateControl).toBeChecked();
    await expect(earlyControl).not.toBeChecked();
    await expect(saveButton).toBeEnabled();
  }
  expect(activePosts).toEqual([...parsePosts, 'POST ' + comparison]);
  expect(requests.leaks).toBe(0);
  if (december) {
    await checkDecemberReturn(page);
    await expect(lateControl).toBeChecked();
  } else await earlyControl.check();
  const chosen = december ? late : await verifyWalkRebuild(page, brief, early, late);
  if (!december) privateValues.push(chosen.selection.selectionToken);
  const expectedPosts = [...parsePosts, 'POST ' + comparison, 'POST ' + rebuildPath, 'POST ' + rebuildPath];
  expect(activePosts).toEqual(expectedPosts);
  const compared = await boundary();
  expect(compared.observer).toMatchObject({
    comparisons: before.observer.comparisons + 1,
    rebuilds: 2,
    parses,
    previews: 0,
    saves: 0,
  });
  expect(await counts()).toMatchObject({ plans: 0, snapshots: 0, receipts: 0 });
  const hidden = { ...texts, needles: [...texts.needles, ...privateValues] };
  await privateBrowser(page, hidden, true);
  await checkPrivateStorage(owner);
  const id = chosen.selection.tripId;
  const saved = await observeResponse(
    page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === save),
    () => saveButton.press('Enter'),
  );
  expect(saved.status()).toBe(201);
  expect((await saved.json()).tripId === id).toBe(true);
  expect(saved.headers()['location'] === '/api/trips/' + id).toBe(true);
  const body = saved.request().postDataJSON();
  expect(body.selectionToken === chosen.selection.selectionToken).toBe(true);
  expect(
    Object.keys(body).every((k) => k === 'selectionToken' || k === 'title' || (december && k === 'expenseEstimates')),
  ).toBe(true);
  if (december) expect(body.expenseEstimates).toEqual({ meals: '4500.00', transfers: '0.00' });
  await expect(page.locator('#trip-saved-option')).toBeVisible();
  expect(activePosts).toEqual([...expectedPosts, 'POST ' + save]);
  expect(requests.leaks).toBe(0);
  await checkPrivateStorage(owner);
  const stored = await counts(id);
  expect(stored).toMatchObject({
    plans: 1,
    snapshots: 1,
    receipts: 1,
    matchingPlans: 1,
    matchingSnapshots: 1,
    matchingReceipts: 1,
    revision: 1,
  });
  expect(await counts(early.selection.tripId)).toMatchObject({
    matchingPlans: 0,
    matchingSnapshots: 0,
    matchingReceipts: 0,
  });
  const originalPlan = await captureDatabaseSnapshot(state, id);
  const afterSave = await boundary();
  expect(afterSave.observer).toMatchObject({ comparisons: 1, parses, previews: 0, saves: 1 });
  await owner.context.close();
  mark('complete-service-restart');
  const restart = await switchSavedVerification(state, 'history');
  expect(restart).toMatchObject({ allExited: true, hostRecreated: true, volumePreserved: true, effective: 'history' });
  database = await savedOptionFixture(state);
  expect(database.mode).toBe('history');
  const coldPosts: string[] = [];
  mark('compare-cold-control');
  const cold = await open(0, (p) => watchTripWrites(p, state.webPort, coldPosts));
  const initial = await boundary();
  expect(initial.observer).toMatchObject({ comparisons: 0, parses: 0, previews: 0, saves: 0, reads: 0 });
  expect(coldPosts).toEqual([]);
  for (const path of [comparison, '/api/trips/option-preview', '/api/trips/rule-based-brief'])
    expect((await cold.context.request.get(path + '/availability', { headers: auth(cold) })).status()).toBe(404);
  // A deliberately rejected request proves both cold counters work before measuring the read.
  const control = await cold.page.evaluate(
    async (endpoint) => (await fetch(endpoint, { method: 'POST' })).status,
    comparison,
  );
  expect(control).toBe(404);
  const startRead = await boundary();
  expect(startRead.observer.comparisons).toBe(initial.observer.comparisons + 1);
  expect(coldPosts).toEqual(['POST ' + comparison]);
  const browserBaseline = coldPosts.length;
  mark('compare-cold-reopen');
  const listEntry = cold.page.locator(`aside a[href="/trips/${id}"]`);
  const read = await observeSavedOptionResponse<{ savedOption: { version: number; brief: unknown; preview: unknown } }>(
    cold.page,
    id,
    () => listEntry.click(),
  );
  expect(read.response.status()).toBe(200);
  expect(read.response.headers()['cache-control']).toContain('no-store');
  const { savedOption } = read.body;
  expect(savedOption).toMatchObject({ version: 1, brief });
  expect(savedOption.preview).toEqual(chosen.preview);
  await rendered(cold.page.locator('#trip-saved-option'), chosen.preview, catalogue);
  const restoredExpenses = december ? await savedExpenseFields(cold.page, '4500.00', '0.00', '4500.00') : null;
  const endRead = await boundary();
  expect(endRead.observer).toMatchObject({
    comparisons: startRead.observer.comparisons,
    parses: 0,
    previews: 0,
    saves: 0,
    reads: startRead.observer.reads + 1,
  });
  const coldBrowserWrites = coldPosts.length - browserBaseline;
  expect(coldBrowserWrites).toBe(0);
  const historicalRequests = (await database.observations()).filter((request) => request.kind === 'historical');
  expect(historicalRequests).toEqual([{ kind: 'historical', status: 200, http: 0, previews: 0, packages: 0 }]);
  expect(await captureDatabaseSnapshot(state, id)).toEqual(originalPlan);
  expect(await counts(id)).toEqual(stored);
  await privateBrowser(cold.page, hidden, true);
  await checkPrivateStorage(cold);
  if (restoredExpenses) {
    mark('compare-budget-edit');
    const workspace = `/api/trips/${id}/workspace-v2`;
    await restoredExpenses.mealField.fill('4 750,25');
    await restoredExpenses.transferField.fill('650,00');
    const updated = await observeResponse(
      cold.page.waitForResponse(
        (response) => response.request().method() === 'PUT' && new URL(response.url()).pathname === workspace,
      ),
      () => cold.page.getByRole('button', { name: 'Сохранить', exact: true }).click(),
    );
    expect(updated.status()).toBe(200);
    expect(updated.headers()['etag']).toBe('"2"');
    await expect(cold.page.locator('#trip-status')).toContainText('План сохранён.');
    await cold.context.close();
    mark('compare-budget-reopen');
    const reopenedOwner = await open(0, (p) => watchTripWrites(p, state.webPort, coldPosts));
    const reopened = await observeSavedOptionResponse<{ savedOption: unknown }>(reopenedOwner.page, id, () =>
      reopenedOwner.page.locator(`aside a[href="/trips/${id}"]`).click(),
    );
    expect(reopened.response.status()).toBe(200);
    expect(reopened.body.savedOption).toEqual(savedOption);
    await savedExpenseFields(reopenedOwner.page, '4750.25', '650.00', '5400.25');
    expect(coldPosts).toEqual([`POST ${comparison}`, `PUT ${workspace}`]);
    expect(await counts(id)).toEqual({ ...stored, revision: 2 });
    await checkPrivateStorage(reopenedOwner);
  }
  mark('foreign-owner-refusals');
  const foreign = await open(1);
  const rejected = await foreign.context.request.get(history(id), { headers: auth(foreign) });
  expect(rejected.status()).toBe(404);
  const final = await boundary();
  expect(final.observer).toMatchObject({
    comparisons: startRead.observer.comparisons,
    previews: 0,
    saves: 0,
    parses: 0,
  });
  const result = {
    schemaVersion: 1,
    profile: state.e2eProfile,
    ...(!december && {
      catalogue: 'C',
      weekendRetained: true,
      travelDates: [brief.startDate, brief.endDate],
      subtotals: captured.body.items.map((item) => item.preview.option?.price.knownSubtotal),
      chosenArrival: chosen.preview.option?.flight.outbound.arrivesAt.slice(11, 16),
      conflictPreserved: true,
      rebuiltStopsMatched: true,
    }),
    ...(december && {
      catalogue: 'D',
      mapVersion: '2',
      travelDates: ['2026-12-15', '2026-12-17'],
      subtotals: ['32532.00', '33732.00'],
      chosenArrival: '21:35',
      expensesRestoredAndEdited: true,
      decemberReturnMatched: true,
    }),
    explicitRebuilds: activePosts.filter((p) => p === 'POST ' + rebuildPath).length,
    stackId: state.id,
    status: 'passed',
    cardsMatched: captured.body.items.length,
    narrowViewport,
    chosenSnapshotMatched: true,
    keysAndPlanPreserved: true,
    keyboardSelection: true,
    selectedTokenSent: true,
    saves: afterSave.observer.saves,
    browserComparisons: activePosts.filter((p) => p === 'POST ' + comparison).length,
    hostComparisons: compared.observer.comparisons - before.observer.comparisons,
    coldControlStatus: control,
    coldBrowserControl: browserBaseline,
    coldHostControl: startRead.observer.comparisons - initial.observer.comparisons,
    coldBrowserWrites,
    coldHostComparisons: endRead.observer.comparisons - startRead.observer.comparisons,
    historyReads: endRead.observer.reads - startRead.observer.reads,
    historicalPreviews: historicalRequests[0].previews,
    historicalPackageReads: historicalRequests[0].packages,
    foreignStatus: rejected.status(),
    allExited: restart.allExited,
    hostRecreated: restart.hostRecreated,
    volumePreserved: restart.volumePreserved,
    finalPlans: final.plans,
    finalSnapshots: stored.snapshots,
    finalReceipts: final.receipts,
    boundaries: [before, compared, afterSave, initial, startRead, endRead, final],
  };
  expect(
    [...hidden.needles, ...tripFacts, early.selection.tripId, id].some((n) => JSON.stringify(result).includes(n)),
  ).toBe(false);
  return result;
}
