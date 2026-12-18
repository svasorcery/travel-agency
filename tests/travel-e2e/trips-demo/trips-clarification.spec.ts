import { expect, test } from '@playwright/test';
import { isolated } from './trips-fixture';

test('local rules errors keep the manual form and never dispatch a preview or a save', async ({ page }) => {
  const fixture = await isolated(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') requests.push(new URL(request.url()).pathname);
  });
  const profile = {
    profileId: 'spb-option',
    dataMode: 'fictional',
    asOfUtc: '2026-10-27T12:00:00Z',
    startDate: '2026-10-28',
    endDate: '2026-10-30',
  };
  const path = '/api/trips/rule-based-brief/candidate';
  const headers = { 'Cache-Control': 'no-store' };
  await page.route('**/api/trips/brief-extraction-capability', (route) =>
    route.fulfill({ status: 404, json: {}, headers }),
  );
  await page.route('**/api/trips/option-preview/availability', (route) => route.fulfill({ json: profile, headers }));
  await page.route('**/api/trips/option-comparison/availability', (route) =>
    route.fulfill({ json: { ...profile, profileId: 'compare-spb-options', catalogueVersion: 'C' }, headers }),
  );
  await page.route('**/api/trips/rule-based-brief/availability', (route) =>
    route.fulfill({ json: { mode: 'rules', rulesVersion: 1, profileId: 'spb-option' }, headers }),
  );
  await page.route('**' + path, (route) =>
    route.fulfill({ status: requests.length === 1 ? 504 : 404, json: {}, headers }),
  );
  await page.goto('/trips');
  await page.locator('#trip-budget').fill('32000.50');
  await page.locator('#trip-rules-mode').click();
  const input = page.locator('#trip-rules-text');
  await input.fill('Поездка в Петербург');
  expect(requests).toEqual([]);
  const submit = page.locator('#trip-rules-parse');
  await submit.click();
  await expect(page.locator('#trip-rules-status')).toContainText('время ожидания истекло');
  await expect(page.locator('#trip-option-compare')).toBeDisabled();
  await expect(page.locator('#trip-option-preview')).toBeDisabled();
  expect(requests).toEqual([path]);
  expect(
    await page
      .locator('app-trips-rules-review')
      .evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth),
  ).toBe(true);
  await submit.click();
  await expect(page.getByText(/Разбор больше недоступен/)).toBeVisible();
  await expect(input).toHaveCount(0);
  await expect(page.locator('#trip-rules-mode')).toHaveCount(0);
  await expect(page.locator('#trip-budget')).toHaveValue('32000.50');
  await expect(page.locator('#trip-budget')).toBeEditable();
  expect(requests).toEqual([path, path]);
  expect(fixture.failures).toEqual([]);
});
