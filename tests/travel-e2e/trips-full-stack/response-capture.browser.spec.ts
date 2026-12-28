import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, type Page, test } from '@playwright/test';
import {
  observeCandidateResponse,
  observeFlightLinksUpdateResponse,
  observeOptionComparisonResponse,
  observeOptionPreviewResponse,
  observeOptionSaveResponse,
  observeSavedOptionResponse,
  observeTripWorkspaceUpdateResponse,
} from './candidate-response';

import { parsePath, watchRuleRequests } from './rule-based-brief';

test('local refinements are detected in side requests, headers and even a rules POST', async ({ page }) => {
  const local = await fixture(page);
  try {
    const saturday = 'Вымышленная прогулка в субботу';
    const sunday = 'Вымышленная прогулка в воскресенье';
    const counts = watchRuleRequests(
      page,
      { full: '', tagged: '', weekend: '', unsupported: '', refused: '', marker: '', needles: ['ordinary brief'] },
      [saturday, sunday],
    );
    await page.evaluate(
      async ({ path, saturday, sunday }) => {
        await fetch(path, { method: 'POST', body: 'ordinary brief' });
        await fetch('/check?' + new URLSearchParams({ q: saturday }));
        await fetch('/check', { headers: { 'X-Fixture': encodeURIComponent(sunday) } });
        await fetch(path, { method: 'POST', body: JSON.stringify({ text: saturday }) });
        await fetch('/check', { method: 'POST', body: sunday });
      },
      { path: parsePath, saturday, sunday },
    );
    expect(counts).toEqual({ parses: 2, previews: 0, saves: 0, leaks: 4 });
  } finally {
    await local.close();
  }
});

const tripId = '11111111-1111-4111-8111-111111111111';
const candidatePath = `/api/trips/${tripId}/itinerary-candidate`;
const savePath = '/api/trips/saved-options';

for (const [method, targetPath] of [
  ['POST', candidatePath],
  ['POST', savePath],
  ['GET', `/api/trips/${tripId}/saved-option`],
  ['PUT', `/api/trips/${tripId}/workspace-v2`],
  ['PATCH', `/api/trips/${tripId}/flight-links`],
] as const) {
  test(`retains the original ${method} ${targetPath} body when the renderer releases its inspector resource`, async ({
    page,
  }) => {
    const saving = targetPath === savePath;
    const status = saving ? 201 : 200;
    const dataLength = method === 'PATCH' ? 12_000 : 50_000;
    const candidate = saving ? { tripId } : { marker: 'FICTIONAL', nonce: 1, data: 'x'.repeat(dataLength) };
    const requests: string[] = [];
    const server = createServer((request, response) => {
      if (request.url === targetPath) {
        requests.push(request.method ?? '');
        response.writeHead(status, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          etag: '"fictional-response"',
        });
        response.end(JSON.stringify(candidate));
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<button id="go">Generate</button><script>
      go.onclick = async () => {
        const value = await (await fetch('${targetPath}', {
          method: '${method}'${method !== 'GET' ? ", body: '{}'" : ''}
        })).json();
        if (${saving ? `value.tripId === '${tripId}'` : `value.marker === 'FICTIONAL' && value.nonce === 1 && value.data.length === ${dataLength}`})
          location.href = 'about:blank#original-consumed';
      };
    </script>`);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      await page.goto(origin);
      const delayedObserver = new Int32Array(new SharedArrayBuffer(4));
      page.on('response', (response) => {
        if (response.url() === origin + targetPath) Atomics.wait(delayedObserver, 0, 0, 100);
      });
      const action = () => page.locator('#go').click();
      const read = {
        POST: () =>
          saving
            ? observeOptionSaveResponse(page, action)
            : observeCandidateResponse(page, origin + targetPath, action),
        GET: () => observeSavedOptionResponse(page, tripId, action),
        PUT: () => observeTripWorkspaceUpdateResponse(page, tripId, action),
        PATCH: () => observeFlightLinksUpdateResponse(page, tripId, action),
      };
      const observed = await read[method]();
      await expect(page).toHaveURL('about:blank#original-consumed');
      expect(observed.body).toEqual(candidate);
      expect(observed.response.status()).toBe(status);
      expect(observed.response.headers()['etag']).toBe('"fictional-response"');
      expect(requests).toEqual([method]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
}

async function fixture(
  page: Page,
  options: {
    body?: string;
    status?: number;
    duplicate?: boolean;
    held?: boolean;
    redirect?: boolean;
    chunked?: boolean;
    optionRoute?: 'option-preview' | 'option-comparison' | 'saved-options';
  } = {},
) {
  const targetPath = options.optionRoute ? '/api/trips/' + options.optionRoute : candidatePath;
  const text = options.body ?? '{\n  "marker": "FICTIONAL Москва 🚶", "nonce": 1\n}\n';
  let posts = 0;
  let released = false;
  let heldResponse: ServerResponse | undefined;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const release = () => {
    released = true;
    heldResponse?.end(text);
  };
  const server = createServer((request, response) => {
    if (request.url === targetPath) {
      posts++;
      if (options.redirect) {
        response.writeHead(302, { location: '/redirected' });
        response.end();
        return;
      }
      response.writeHead(options.status ?? 200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-fictional-response': 'original',
        ...(options.chunked ? {} : { 'content-length': Buffer.byteLength(text) }),
      });
      if (options.held) {
        response.flushHeaders();
        heldResponse = response;
        if (released) response.end(text);
      } else if (options.chunked) {
        response.write(text.slice(0, 1));
        response.end(text.slice(1));
      } else response.end(text);
      markStarted();
      return;
    }
    if (request.url === '/redirected') {
      response.end('redirect target');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(`<button id="go">Generate</button><script>
      async function candidate() {
        const response = await fetch('${targetPath}', { method: 'POST', body: '{}' });
        window.observed = { raw: await response.text(), status: response.status,
          cacheControl: response.headers.get('cache-control'), marker: response.headers.get('x-fictional-response') };
      }
      go.onclick = () => ${options.duplicate ? 'Promise.all([candidate(), candidate()])' : 'candidate()'};
    </script>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await page.goto(origin);
  return {
    url: origin + targetPath,
    text,
    posts: () => posts,
    started,
    release: () => release(),
    close: async () => {
      release();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
    observed: async () => {
      await page.waitForFunction(() => Boolean((window as unknown as { observed?: unknown }).observed));
      return page.evaluate(
        () =>
          (window as unknown as { observed: { raw: string; status: number; cacheControl: string; marker: string } })
            .observed,
      );
    },
  };
}

test('negotiated preview forwards original bytes exactly once and releases its observers across contexts', async ({
  browser,
}) => {
  for (let opened = 0; opened < 2; opened++) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const server = await fixture(page, { optionRoute: 'option-preview' });
    const listeners = () =>
      ['request', 'response', 'close'].map((event) =>
        (page as unknown as { listenerCount: (name: string) => number }).listenerCount(event),
      );
    const original = listeners();
    try {
      for (let click = 1; click <= 2; click++) {
        const observed = await observeOptionPreviewResponse(page, () => page.locator('#go').click());
        expect(observed.body).toEqual(JSON.parse(server.text));
        expect((await server.observed()).raw).toBe(server.text);
        expect(server.posts()).toBe(click);
        expect(listeners()).toEqual(original);
      }
    } finally {
      await context.close();
      await server.close();
    }
  }
});

test('captures both comparison selections from the original response with exactly one POST', async ({ page }) => {
  const body = JSON.stringify({
    outcome: 'options',
    reasons: [],
    items: [
      { preview: { marker: 'early' }, selection: 'first' },
      { preview: { marker: 'late' }, selection: 'second' },
    ],
  });
  const server = await fixture(page, { optionRoute: 'option-comparison', body });
  try {
    const original = await observeOptionComparisonResponse(page, () => page.locator('#go').click());
    expect(original.body).toEqual(JSON.parse(body));
    expect((await server.observed()).raw).toBe(body);
    expect(server.posts()).toBe(1);
  } finally {
    await server.close();
  }
});

for (const [name, status, body] of [
  ['replay', 200, JSON.stringify({ tripId })],
  ['oversized receipt', 201, JSON.stringify({ tripId, padding: 'x'.repeat(1024) })],
] as const) {
  test(`save observer rejects a ${name} without retrying the POST`, async ({ page }) => {
    const server = await fixture(page, { optionRoute: 'saved-options', status, body });
    try {
      await expect(observeOptionSaveResponse(page, () => page.locator('#go').click())).rejects.toThrow();
      expect(await server.observed()).toMatchObject({ status, raw: body });
      expect(server.posts()).toBe(1);
    } finally {
      await server.close();
    }
  });
}

test('passes original bytes and headers to the browser with exactly one POST', async ({ page }) => {
  const server = await fixture(page);
  try {
    const result = await observeCandidateResponse(page, server.url, () => page.locator('#go').click());
    expect(result.body).toEqual(JSON.parse(server.text));
    expect(result.response.status()).toBe(200);
    expect(result.response.headers()['x-fictional-response']).toBe('original');
    expect(await server.observed()).toEqual({
      raw: server.text,
      status: 200,
      cacheControl: 'no-store',
      marker: 'original',
    });
    expect(server.posts()).toBe(1);
  } finally {
    await server.close();
  }
});

for (const [name, options] of [
  ['HTTP failure', { status: 503 }],
  ['invalid JSON', { body: 'fictional invalid JSON, never an expected candidate' }],
  ['oversized body', { body: JSON.stringify({ data: 'x'.repeat(128 * 1024) }) }],
  ['oversized chunked body', { body: JSON.stringify({ data: 'x'.repeat(128 * 1024) }), chunked: true }],
  ['duplicate POST', { duplicate: true }],
  ['redirect', { redirect: true }],
] as const) {
  test(`fails closed for ${name} and releases the unmodified response`, async ({ page }) => {
    const server = await fixture(page, options);
    try {
      await expect(observeCandidateResponse(page, server.url, () => page.locator('#go').click())).rejects.toThrow(
        'Trips candidate response observation failed.',
      );
      const observed = await server.observed();
      expect(observed.raw).toBe('redirect' in options ? 'redirect target' : server.text);
      expect(server.posts()).toBe('duplicate' in options ? 2 : 1);
    } finally {
      await server.close();
    }
  });
}

test('preserves action failure after capture and does not replay the request', async ({ page }) => {
  const server = await fixture(page);
  try {
    await expect(
      observeCandidateResponse(page, server.url, async () => {
        await page.locator('#go').click();
        await server.observed();
        throw new Error('fictional action failure');
      }),
    ).rejects.toThrow('fictional action failure');
    expect(server.posts()).toBe(1);
  } finally {
    await server.close();
  }
});

test('releases observation after action failure before any request', async ({ page }) => {
  const server = await fixture(page);
  try {
    await expect(
      observeCandidateResponse(page, server.url, async () => {
        throw new Error('fictional action failure');
      }),
    ).rejects.toThrow('fictional action failure');
    expect(server.posts()).toBe(0);
    await page.locator('#go').click();
    expect((await server.observed()).raw).toBe(server.text);
    expect(server.posts()).toBe(1);
  } finally {
    await server.close();
  }
});

test('times out a held body and releases the original request without retry', async ({ page }) => {
  const server = await fixture(page, { held: true });
  try {
    let failed = false;
    const observation = observeCandidateResponse(page, server.url, () => page.locator('#go').click(), 5_000).catch(
      (error: unknown) => {
        failed = true;
        throw error;
      },
    );
    const rejected = expect(observation).rejects.toThrow('Trips candidate response observation failed.');
    // The deadline must expire while an actual body is held, not during setup/click.
    await Promise.race([
      server.started,
      rejected.then(() => {
        throw new Error('Observation ended before the fixture received its request.');
      }),
    ]);
    expect(failed).toBe(false);
    await rejected;
    server.release();
    expect((await server.observed()).raw).toBe(server.text);
    expect(server.posts()).toBe(1);
  } finally {
    await server.close();
  }
});

test('fixture retains an early release until the delayed request arrives', async ({ page }) => {
  const server = await fixture(page, { held: true });
  try {
    server.release();
    await page.locator('#go').click();
    expect((await server.observed()).raw).toBe(server.text);
    expect(server.posts()).toBe(1);
  } finally {
    await server.close();
  }
});

test('rejects foreign scope before invoking the action', async ({ page }) => {
  let actions = 0;
  await expect(
    observeCandidateResponse(page, `http://example.invalid${candidatePath}`, async () => {
      actions++;
    }),
  ).rejects.toThrow('Invalid Trips candidate observation scope.');
  expect(actions).toBe(0);
});
