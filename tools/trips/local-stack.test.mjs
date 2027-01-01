import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const implementation = await import('./local-stack.mjs');
const id = 'a'.repeat(32);

test('spb-option interrupts its browser child and always completes owned cleanup outside the cancelled scope', async () => {
  for (const stop of ['SIGINT', 'SIGTERM', 'failure']) {
    const events = new EventEmitter();
    const stages = [];
    const result = implementation.withOptionTermination(
      async () => {
        if (stop === 'failure') throw Error('fixture failure');
        setTimeout(() => events.emit(stop), 75);
        await implementation.run(process.execPath, ['-e', 'setTimeout(()=>{},10000)'], { interruptible: true });
      },
      (error) => stages.push(error.message),
      async () => {
        const checked = await implementation.run(process.execPath, ['-e', 'process.stdout.write("owned cleanup")']);
        stages.push(checked.stdout);
      },
      events,
    );
    if (stop === 'failure') await result;
    else await assert.rejects(result, /interrupted/);
    assert.deepEqual(stages, [
      stop === 'failure' ? 'fixture failure' : 'Option verification interrupted.',
      'owned cleanup',
    ]);
    assert.equal(events.listenerCount('SIGINT') + events.listenerCount('SIGTERM'), 0);
  }
});

test('only the fictional preview and comparison accept interactive inspection and require a terminal', async () => {
  for (const profile of ['spb-option', 'compare-spb-options', 'compare-spb-december-2026', 'saved-spb-option']) {
    const child = await implementation.run(
      process.execPath,
      ['tools/trips/local-stack.mjs', 'e2e', '--profile', profile, '--small-subnets', '--inspect'],
      { allowFailure: true, timeout: 10000 },
    );
    assert.equal(child.code, 1);
    assert.match(
      child.stderr,
      ['spb-option', 'compare-spb-options'].includes(profile)
        ? /requires a local interactive terminal/
        : /--inspect requires e2e --profile/,
    );
  }
});

test('the isolated hotel rate build is only available in explicit weekend inspection', async () => {
  for (const flags of [
    ['e2e', '--profile', 'compare-spb-options'],
    ['e2e', '--profile', 'spb-option', '--inspect'],
    ['up'],
    ['e2e', '--profile', 'compare-spb-options', '--inspect'],
  ]) {
    const child = await implementation.run(
      process.execPath,
      ['tools/trips/local-stack.mjs', ...flags, '--hotel-rate-demo'],
      {
        allowFailure: true,
        timeout: 10000,
      },
    );
    assert.equal(child.code, 1);
    assert.match(
      child.stderr,
      flags.includes('--inspect') && flags.includes('compare-spb-options')
        ? /requires a local interactive terminal/
        : /--hotel-rate-demo requires/,
    );
  }
});

async function completionWorkspace(t, profile = 'moscow') {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'trips-completion-')));
  const owned = {
    ...state(root, 'e2e'),
    e2eProfile: profile,
    applicationAsOfUtc: implementation.e2eProfile(profile).instant,
    stateDir: path.join(root, 'TestResults', 'trips-local-stack', `e2e-${id}`),
  };
  await mkdir(path.join(owned.stateDir, 'evidence'), { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  return owned;
}

test('actual Playwright skipped profile exits zero but cannot satisfy completion gate', async (t) => {
  const owned = await completionWorkspace(t);
  const testDir = path.join(owned.stateDir, 'skip-proof');
  await mkdir(testDir);
  const api = createRequire(import.meta.url).resolve('@playwright/test');
  await writeFile(
    path.join(testDir, 'skipped.spec.cjs'),
    `const {test}=require(${JSON.stringify(api)});test.skip('profile must really execute',async()=>{});`,
  );
  const config = path.join(testDir, 'playwright.config.cjs');
  await writeFile(
    config,
    "module.exports={testDir:__dirname,testMatch:'skipped.spec.cjs',workers:1,retries:0,reporter:'line',outputDir:__dirname+'/output'};",
  );
  const result = await implementation.run(
    process.execPath,
    [await implementation.resolveLocalCli('playwright'), 'test', '--config', config],
    { timeout: 30000 },
  );
  assert.equal(result.code, 0);
  assert.match(result.stdout, /1 skipped/);
  await assert.rejects(() => implementation.requireCompletedBrowserProfile(owned), /completion receipt/);
});

test('spb-option keeps the Host on wall clock and enables only its server-selected catalogue', async (t) => {
  const option = { ...(await completionWorkspace(t, 'spb-option')), optionCatalogue: 'A' };
  implementation.validateStateObject(option, option.repoRoot);
  assert.equal(option.applicationAsOfUtc, null);
  const rules = implementation.buildCompose({ ...option, ruleBasedBrief: true });
  assert.equal(rules.services.host.environment.Trips__RuleBasedBrief__Enabled, 'true');
  assert.equal(rules.services.host.environment.Trips__BriefExtraction__Enabled, 'false');
  assert.equal(implementation.buildCompose(option).services.host.environment.Trips__RuleBasedBrief__Enabled, undefined);
  const compose = implementation.buildCompose(option);
  assert.equal(compose.networks.isolated.internal, true);
  assert.equal(compose.services.host.environment.ASPNETCORE_ENVIRONMENT, 'Testing');
  assert.equal(compose.services.host.environment.Trips__OptionPreview__Profile, 'spb-option');
  assert.equal(compose.services.host.environment.Trips__OptionPreview__Catalogue, 'A');
  assert.equal(compose.services.host.environment.Trips__Itinerary__Enabled, 'true');
  assert.equal(compose.services.host.environment.Hotels__Enabled, 'false');
  const demo = {
    ...state(option.repoRoot),
    stateDir: path.join(option.repoRoot, 'TestResults/trips-local-stack/demo'),
  };
  assert.equal(implementation.buildCompose(demo).services.host.environment.Trips__OptionPreview__Enabled, undefined);
  for (const changed of [
    { ...demo, ruleBasedBrief: true },
    { ...option, ruleBasedBrief: false },
    { ...demo, optionCatalogue: 'A' },
    { ...option, optionCatalogue: 'C' },
    { ...option, applicationAsOfUtc: '2026-10-27T12:00:00Z' },
  ])
    assert.throws(() => implementation.validateStateObject(changed, option.repoRoot));
  await assert.rejects(() => implementation.requireCompletedBrowserProfile(option), /completion receipt/);
  const file = path.join(option.stateDir, 'evidence/browser-receipt.json');
  const receipt = {
    schemaVersion: 1,
    status: 'passed',
    stackId: option.id,
    e2eProfile: 'spb-option',
    catalogue: 'A',
    applicationAsOfUtc: null,
    referenceUtc: '2026-10-27T12:00:00Z',
    previewResponses: 5,
    externalRequests: 0,
    writes: 0,
    outboundHttpCalls: 0,
    unknownTotal: true,
    roundTripId: 'RT1',
    hotelId: 'H1',
    nights: 2,
    knownSubtotal: '30000.00',
    arrival: '09:00',
    programmeMinutes: [44, 38, 0],
    shortStay: 'net-only',
    missingRoom: true,
    unsupportedReasons: ['directionUnsupported', 'dateRangeUnsupported', 'groupUnsupported'],
    foreignBudget: {
      currency: 'EUR',
      amount: '1.00',
      sourceCurrency: 'RUB',
      knownSourceSubtotal: '30000.00',
      status: 'indeterminate',
    },
  };
  await writeFile(file, JSON.stringify(receipt));
  await implementation.requireCompletedBrowserProfile(option);
  await assert.rejects(
    () => implementation.requireCompletedBrowserProfile({ ...option, optionCatalogue: 'B' }),
    /completion receipt/,
  );
  for (const patch of [
    { previewResponses: 4 },
    { writes: 1 },
    { outboundHttpCalls: 1 },
    { shortStay: null },
    { programmeMinutes: [0, 38, 0] },
  ]) {
    await writeFile(file, JSON.stringify({ ...receipt, ...patch }));
    await assert.rejects(() => implementation.requireCompletedBrowserProfile(option), /completion receipt/);
  }
  const modern = { ...option, ruleBasedBrief: true };
  const observer = {
    busControl: true,
    controlTrace: true,
    controlHttp: 1,
    modelBus: 0,
    outboundHttp: 0,
    queueLeaks: 0,
    traceLeaks: 0,
    parses: 4,
    previews: 6,
  };
  const boundaries = { observer, ledgerWrites: 0, commercialRecords: 0, logLeaks: 0, plans: 0, receipts: 0 };
  const modernReceipt = { ...receipt, previewResponses: 6, correctionPreview: true, boundaries };
  await writeFile(file, JSON.stringify(modernReceipt));
  await implementation.requireCompletedBrowserProfile(modern);
  for (const change of [
    { modelBus: 1 },
    { queueLeaks: 1 },
    { traceLeaks: 1 },
    { controlHttp: 0 },
    { busControl: false },
    { parses: 3 },
  ]) {
    await writeFile(
      file,
      JSON.stringify({ ...modernReceipt, boundaries: { ...boundaries, observer: { ...observer, ...change } } }),
    );
    await assert.rejects(() => implementation.requireCompletedBrowserProfile(modern), /completion receipt/);
  }
});

test('comparison uses its own disposable volume and disables generation when reopening history', async (t) => {
  const owned = {
    ...(await completionWorkspace(t, 'compare-spb-options')),
    optionCatalogue: 'B',
    ruleBasedBrief: true,
  };
  await implementation.writeStackConfiguration(owned, owned.repoRoot);
  const configuration = async (name) => JSON.parse(await readFile(path.join(owned.stateDir, name), 'utf8'));
  const active = (await configuration('compose.json')).services.host.environment;
  const cold = (await configuration('compose.saved-history.json')).services.host.environment;
  for (const flag of ['Itinerary', 'OptionPreview', 'RuleBasedBrief', 'OptionComparison', 'SavedOptions']) {
    assert.equal(active['Trips__' + flag + '__Enabled'], 'true');
    assert.equal(cold['Trips__' + flag + '__Enabled'], 'false');
  }
  assert.equal(active.Trips__OptionPreview__Catalogue, 'B');
  assert.equal(active.ASPNETCORE_ENVIRONMENT, 'Testing');
  assert.equal(owned.webPort, 4206);
  assert.equal(owned.oidcPort, 8186);
  for (const patch of [
    { optionCatalogue: 'C' },
    { ruleBasedBrief: false },
    { mode: 'saved-spb-option' },
    { webPort: 4207 },
  ])
    assert.throws(() => implementation.validateStateObject({ ...owned, ...patch }, owned.repoRoot));
});

test('December uses its own catalogue and rejects a different map package', async (t) => {
  const owned = {
    ...(await completionWorkspace(t, 'compare-spb-december-2026')),
    optionCatalogue: 'D',
    ruleBasedBrief: true,
  };
  await implementation.writeStackConfiguration(owned, owned.repoRoot);
  const configuration = async (name) => JSON.parse(await readFile(path.join(owned.stateDir, name), 'utf8'));
  const active = (await configuration('compose.json')).services.host.environment;
  const cold = (await configuration('compose.saved-history.json')).services.host.environment;
  assert.equal(active.Trips__OptionPreview__Profile, 'spb-december-testing');
  assert.equal(active.Trips__OptionPreview__Catalogue, 'D');
  assert.equal(active.Trips__OptionPreview__DecemberPackageDirectory, '/state/december-package');
  assert.equal(cold.Trips__OptionComparison__Enabled, 'false');
  assert.equal(cold.Trips__SavedOptions__Enabled, 'false');
  assert.throws(() => implementation.validateStateObject({ ...owned, optionCatalogue: 'B' }, owned.repoRoot));

  const foreignPackage = path.join(owned.stateDir, 'other-package');
  await mkdir(foreignPackage);
  await writeFile(path.join(foreignPackage, 'saint-petersburg-v1.manifest.json'), '{}');
  await assert.rejects(() => implementation.readDecemberPackage(foreignPackage), /manifest digest mismatch/);
});

test('December reads the complete checked-in v2 package without a local override', async () => {
  const packageFiles = await implementation.readDecemberPackage();
  const manifest = JSON.parse(packageFiles['saint-petersburg-v1.manifest.json']);
  assert.equal(manifest.datasetId, 'saint-petersburg-outdoor');
  assert.equal(manifest.version, '2');
  assert.deepEqual(Object.keys(packageFiles).sort(), [
    'ATTRIBUTION.txt',
    'input-manifest.json',
    'inventory.json',
    'preparation-profile.json',
    'saint-petersburg-v1.json',
    'saint-petersburg-v1.manifest.json',
    'walking-evidence.json',
  ]);
});

test('ordinary web assets include the exact historical December manifest URL', async () => {
  const files = await implementation.readDecemberPackage();
  const publicAlias = new URL(
    '../../apps/web/public/trips-data/saint-petersburg-outdoor/2/saint-petersburg-v2.manifest.json',
    import.meta.url,
  );
  assert.deepEqual(await readFile(publicAlias), files['saint-petersburg-v1.manifest.json']);
});

test('comparison receipt requires a measured original POST, a working cold control and a read-only reopen', async (t) => {
  const profile = 'compare-spb-options';
  const owned = { ...(await completionWorkspace(t, profile)), optionCatalogue: 'B', ruleBasedBrief: true };
  const file = path.join(owned.stateDir, 'evidence', 'browser-receipt.json');
  const observer = {
    busControl: true,
    controlTrace: true,
    controlHttp: 1,
    modelBus: 0,
    outboundHttp: 0,
    queueLeaks: 0,
    traceLeaks: 0,
    previews: 0,
  };
  const boundaries = [0, 1, 1, 0, 1, 1, 1].map((comparisons, i) => ({
    observer: {
      ...observer,
      comparisons,
      rebuilds: i === 1 || i === 2 ? 2 : 0,
      saves: i === 2 ? 1 : 0,
      parses: i < 3 ? 7 : 0,
      reads: i >= 5 ? 1 : 0,
    },
    ledgerWrites: 0,
    commercialRecords: 0,
    logLeaks: 0,
    plans: i < 2 ? 0 : 1,
    receipts: i < 2 ? 0 : 1,
  }));
  const receipt = {
    schemaVersion: 1,
    status: 'passed',
    stackId: id,
    profile,
    catalogue: 'C',
    weekendRetained: true,
    explicitRebuilds: 2,
    conflictPreserved: true,
    rebuiltStopsMatched: true,
    travelDates: ['2026-10-31', '2026-11-01'],
    subtotals: ['24000.00', '18000.00'],
    chosenArrival: '20:00',
    cardsMatched: 2,
    narrowViewport: 390,
    chosenSnapshotMatched: true,
    keysAndPlanPreserved: true,
    keyboardSelection: true,
    selectedTokenSent: true,
    saves: 1,
    browserComparisons: 1,
    hostComparisons: 1,
    coldControlStatus: 404,
    coldBrowserControl: 1,
    coldHostControl: 1,
    coldBrowserWrites: 0,
    coldHostComparisons: 0,
    historyReads: 1,
    historicalPreviews: 0,
    historicalPackageReads: 0,
    foreignStatus: 404,
    allExited: true,
    hostRecreated: true,
    volumePreserved: true,
    finalPlans: 1,
    finalSnapshots: 1,
    finalReceipts: 1,
    boundaries,
  };
  await writeFile(file, JSON.stringify(receipt));
  await implementation.requireCompletedBrowserProfile(owned);
  for (const patch of [
    { coldBrowserWrites: 1 },
    { coldHostComparisons: undefined },
    { coldHostControl: 0 },
    { browserComparisons: 2 },
    { weekendRetained: false },
    { explicitRebuilds: 1 },
    { conflictPreserved: false },
    { rebuiltStopsMatched: false },
    { boundaries: boundaries.map((b) => ({ ...b, observer: { ...b.observer, rebuilds: 0 } })) },
    { travelDates: ['2026-10-28', '2026-10-30'] },
    { subtotals: ['30000.00', '24000.00'] },
    { boundaries: boundaries.map((b) => ({ ...b, observer: { ...b.observer, parses: 1 } })) },
    { selectedTokenSent: false },
    { foreignStatus: 200 },
    ...[0, 1, 3, 4, 5].map((i) => ({
      boundaries: boundaries.map((phase, j) =>
        i === j ? { ...phase, observer: { ...phase.observer, comparisons: undefined } } : phase,
      ),
    })),
  ]) {
    await writeFile(file, JSON.stringify({ ...receipt, ...patch }));
    await assert.rejects(() => implementation.requireCompletedBrowserProfile(owned), /completion receipt/);
  }
  const decemberProfile = 'compare-spb-december-2026';
  const december = { ...(await completionWorkspace(t, decemberProfile)), optionCatalogue: 'D', ruleBasedBrief: true };
  const decemberFile = path.join(december.stateDir, 'evidence', 'browser-receipt.json');
  const decemberReceipt = {
    ...receipt,
    profile: decemberProfile,
    weekendRetained: undefined,
    boundaries: boundaries.map((b) => ({
      ...b,
      observer: { ...b.observer, parses: b.observer.parses ? 1 : 0 },
    })),
    catalogue: 'D',
    mapVersion: '2',
    travelDates: ['2026-12-15', '2026-12-17'],
    subtotals: ['32532.00', '33732.00'],
    chosenArrival: '21:35',
  };
  await writeFile(decemberFile, JSON.stringify(decemberReceipt));
  await assert.rejects(() => implementation.requireCompletedBrowserProfile(december), /completion receipt/);
  await writeFile(decemberFile, JSON.stringify({ ...decemberReceipt, expensesRestoredAndEdited: true }));
  await assert.rejects(() => implementation.requireCompletedBrowserProfile(december), /completion receipt/);
  const completed = { ...decemberReceipt, expensesRestoredAndEdited: true, decemberReturnMatched: true };
  await writeFile(decemberFile, JSON.stringify({ ...completed, explicitRebuilds: 0 }));
  await assert.rejects(() => implementation.requireCompletedBrowserProfile(december), /completion receipt/);
  await writeFile(decemberFile, JSON.stringify(completed));
  await implementation.requireCompletedBrowserProfile(december);
});

test('completion gate requires the full receipt for its exact city and stack', async (t) => {
  for (const profile of ['moscow', 'saint-petersburg']) {
    const owned = await completionWorkspace(t, profile);
    const file = path.join(owned.stateDir, 'evidence', 'browser-receipt.json');
    const name = profile === 'moscow' ? 'moscow-browser.json' : 'petersburg-browser.json';
    const original = JSON.parse(
      await readFile(
        path.join('openspec/changes/archive/2026-10-27-trips-m22-saint-petersburg/receipts', name),
        'utf8',
      ),
    );
    original.stackId = id;
    await writeFile(file, JSON.stringify(original));
    await implementation.requireCompletedBrowserProfile(owned);
    const mutations = [
      (value) => {
        value.status = 'skipped';
      },
      (value) => {
        value.stackId = 'b'.repeat(32);
      },
      (value) => {
        value.e2eProfile = 'foreign';
      },
      (value) => {
        value.applicationAsOfUtc = '2026-01-01T00:00:00Z';
      },
      (value) => {
        value.stages.pop();
      },
      (value) => {
        value.stages[1] = value.stages[0];
      },
      (value) => {
        value.stages[0].outcome = 'skipped';
      },
      (value) => {
        value.candidateRequests = 0;
      },
      (value) => {
        value.candidateRequests = 2;
      },
      (value) => {
        value.loginCount = 2;
      },
      (value) => {
        value.externalRequests = 1;
      },
      (value) => {
        value.restart.allExited = false;
      },
      (value) => {
        value.restart.storagePreserved = false;
      },
      (value) => {
        value.protectedRowSha256 = null;
      },
      (value) => {
        value.errorClass = 'Error';
      },
    ];
    if (profile === 'saint-petersburg')
      mutations.push((value) => {
        value.historicalMoscowPlanSha256 = null;
      });
    for (const mutate of mutations) {
      const value = structuredClone(original);
      mutate(value);
      await writeFile(file, JSON.stringify(value));
      await assert.rejects(() => implementation.requireCompletedBrowserProfile(owned), /completion receipt/);
    }
  }
});

test('actual child preserves split UTF8 in both streams and exact stdout bytes', async () => {
  const script =
    'process.stdout.write(Buffer.from([0xe2,0x82]));process.stderr.write(Buffer.from([0xf0,0x9f]));setTimeout(()=>{process.stdout.write(Buffer.from([0xac]));process.stderr.write(Buffer.from([0xa7,0xad]));},200);';
  const result = await implementation.run(process.execPath, ['-e', script], { timeout: 5000 });
  assert.equal(result.stdout, '€');
  assert.equal(result.stderr, '🧭');
  assert.deepEqual(result.stdoutBytes, Buffer.from('€'));
});

test('actual child keeps nonzero/allowFailure semantics and redacts a split Unicode secret', async () => {
  const secret = 'секрет🧭';
  const script =
    "const bytes=Buffer.from('секрет🧭');process.stdout.write('public diagnostic');process.stderr.write(bytes.subarray(0,bytes.length-2));setTimeout(()=>{process.stderr.write(bytes.subarray(bytes.length-2));process.exit(7);},200);";
  await assert.rejects(
    () => implementation.run(process.execPath, ['-e', script], { secrets: [secret], timeout: 5000 }),
    (error) => {
      assert.match(error.message, /failed \(7\)/);
      assert.match(error.message, /public diagnostic/);
      assert.match(error.message, /\[REDACTED\]/);
      assert(!error.message.includes('секрет'));
      return true;
    },
  );
  const allowed = await implementation.run(process.execPath, ['-e', script], { allowFailure: true, timeout: 5000 });
  assert.equal(allowed.code, 7);
  assert.equal(allowed.stderr, secret);
});

test('actual child output cap counts UTF8 bytes across streams', async () => {
  const script = "process.stdout.write('界'.repeat(1536*1024));process.stderr.write('界'.repeat(1536*1024));";
  await assert.rejects(() => implementation.run(process.execPath, ['-e', script], { timeout: 5000 }), /output limit/);
});

test('actual child keeps arbitrary source bytes without a UTF8 roundtrip', async () => {
  const result = await implementation.run(process.execPath, ['-e', 'process.stdout.write(Buffer.from([255,0,128]));'], {
    timeout: 5000,
  });
  assert.deepEqual(result.stdoutBytes, Buffer.from([255, 0, 128]));
});

test('loopback readiness retains bounded independent statuses, releases bodies and never exports errors', async () => {
  let canceled = 0;
  const calls = [];
  const result = await implementation.loopbackReadiness(state(path.resolve('fixture'), 'e2e'), async (url, options) => {
    calls.push({ url, redirect: options.redirect, credentials: options.credentials });
    return {
      status: calls.length === 1 ? 503 : 200,
      body: {
        cancel: async () => {
          canceled++;
        },
      },
    };
  });
  assert.deepEqual(result, { discovery: { status: 503, failure: null }, web: { status: 200, failure: null } });
  assert.equal(canceled, 2);
  assert(
    calls.every((c) => c.url.startsWith('http://127.0.0.1:') && c.redirect === 'error' && c.credentials === 'omit'),
  );
  const failure = await implementation.loopbackReadiness(state(path.resolve('fixture'), 'e2e'), async () => {
    throw new Error('PRIVATE diagnostic');
  });
  assert.deepEqual(failure, {
    discovery: { status: null, failure: 'request-failed' },
    web: { status: null, failure: 'request-failed' },
  });
  assert(!JSON.stringify(failure).includes('PRIVATE'));
});

test('named E2E city clocks are bound and interactive/legacy states remain unchanged', () => {
  const root = path.resolve('fixture'),
    legacy = state(root, 'e2e');
  assert.doesNotThrow(() => implementation.validateStateObject(legacy, root));
  assert.doesNotThrow(() => implementation.validateStateObject({ ...legacy, e2eProfile: 'moscow' }, root));
  assert.doesNotThrow(() =>
    implementation.validateStateObject(
      { ...legacy, e2eProfile: 'saint-petersburg', applicationAsOfUtc: '2026-10-27T12:00:00Z' },
      root,
    ),
  );
  for (const patch of [
    { e2eProfile: 'saint-petersburg' },
    { e2eProfile: 'unknown' },
    { applicationAsOfUtc: '2026-10-27T12:00:00Z' },
  ])
    assert.throws(() => implementation.validateStateObject({ ...legacy, ...patch }, root));
  assert.throws(() => implementation.validateStateObject({ ...state(root), e2eProfile: 'moscow' }, root));
});

test('only a new named-pipe October comparison stages the map and waits for cold PostgreSQL', async (t) => {
  const owned = {
    ...(await completionWorkspace(t, 'compare-spb-options')),
    optionCatalogue: 'B',
    ruleBasedBrief: true,
    dockerEndpoint: 'npipe:////./pipe/dockerDesktopLinuxEngine',
  };
  const windows = { ...owned, windowsComparison: true };
  implementation.validateStateObject(windows, owned.repoRoot);
  const legacy = implementation.buildCompose(owned);
  const current = implementation.buildCompose(windows);
  assert.equal(implementation.postgresStartup(owned).waitSeconds, 120);
  assert.equal(legacy.services.postgres.healthcheck.start_period, undefined);
  assert.equal(legacy.services.host.tmpfs, undefined);
  assert.equal(implementation.postgresStartup(windows).waitSeconds, 420);
  assert.equal(current.services.postgres.healthcheck.start_period, '300s');
  assert.deepEqual(current.services.postgres.healthcheck.test, legacy.services.postgres.healthcheck.test);
  assert.deepEqual(current.services.host.tmpfs, [
    '/tool/Trips/Itineraries/saint-petersburg-outdoor/1:size=2m,mode=0755',
  ]);
  assert.deepEqual(current.services.host.volumes, legacy.services.host.volumes);
  assert.deepEqual(current.services.tool, legacy.services.tool);
  assert.deepEqual(current.services.host.environment, legacy.services.host.environment);
  await implementation.writeStackConfiguration(windows, windows.repoRoot);
  const config = JSON.parse(await readFile(path.join(owned.stateDir, 'compose.e2e.json'), 'utf8'));
  const [shell, flags, script] = config.services.host.command;
  assert.equal(shell, 'sh');
  assert.equal(flags, '-ec');
  const map = 'Trips/Itineraries/saint-petersburg-outdoor/1';
  assert.ok(script.includes(`cp -a /state/tool/${map}/. /tool/${map}/ && diff -qr /state/tool/${map} /tool/${map}`));
  assert.ok(
    script.endsWith(
      `chmod -R a-w /tool/${map} && exec dotnet /tool/Travel.Trips.LocalStack.dll serve-e2e --state /state --host /host`,
    ),
  );
  for (const patch of [
    { dockerEndpoint: 'unix:///var/run/docker.sock' },
    { windowsComparison: false },
    { e2eProfile: 'compare-spb-december-2026', optionCatalogue: 'D' },
    { e2eProfile: 'spb-option' },
  ])
    assert.throws(
      () => implementation.validateStateObject({ ...windows, ...patch }, owned.repoRoot),
      /Windows comparison/,
    );
});

test('a timed-out subprocess cannot claim readiness from partial stdout', async () => {
  await assert.rejects(
    implementation.run(process.execPath, ['-e', 'console.log(JSON.stringify({ready:true}));setTimeout(()=>{},10000)'], {
      timeout: 500,
      allowFailure: true,
    }),
    /timed out/,
  );
});

test('cold realm startup has a finite extension only after Host and web are ready on time', () => {
  const check = implementation.startupDecision;
  assert.equal(check(180_000, true, true, true, false), 'wait');
  assert.equal(check(240_000, true, true, true, true), 'ready');
  assert.equal(check(179_999, false, false, true, true), 'ready');
  assert.equal(check(363_751, true, true, true, false, true), 'wait');
  assert.equal(check(372_000, true, true, true, true, true), 'ready');
  for (const flags of [
    [480_000, true, true, true, true, true],
    [180_000, false, true, true, true, true],
    [180_000, true, false, true, true, true],
    [180_000, true, true, false, true, true],
    [360_000, true, true, true, true],
    [180_000, false, true, true, true],
    [180_000, true, false, true, true],
    [180_000, true, true, false, true],
    [180_000, true, true, false, false],
  ])
    assert.equal(check(...flags), 'expired');
});

test('flight-links receipt counts both attachments, the refused foreign attachment and removal', async (t) => {
  const owned = await completionWorkspace(t, 'flight-links');
  const file = path.join(owned.stateDir, 'evidence', 'browser-receipt.json');
  const receipt = {
    schemaVersion: 1,
    stackId: owned.id,
    status: 'passed',
    e2eProfile: 'flight-links',
    applicationAsOfUtc: owned.applicationAsOfUtc,
    loginCount: 4,
    patchCount: 4,
    flightEventCounts: {
      afterSeed: 12,
      beforeRestart: 12,
      afterRestart: 12,
      afterDelete: 12,
      afterClose: 13,
      afterStatus: 13,
      afterUnlink: 13,
    },
    deletedPlanPresent: false,
    deletedCollectionPresent: false,
    remainingLinksRevision: '2',
    externalRequests: 0,
    linksRevision: '1',
    restartVerified: true,
    foreignStatus: 404,
    foreignOrderStatus: 404,
    readsAddedEvents: false,
    protectedRowSha256: 'a'.repeat(64),
    protectionKeyFingerprint: 'b'.repeat(64),
  };
  await writeFile(file, JSON.stringify(receipt));
  assert.deepEqual(await implementation.requireCompletedBrowserProfile(owned), receipt);
  for (const wrong of [
    { stackId: 'other' },
    { e2eProfile: 'moscow' },
    { readsAddedEvents: true },
    { flightEventCounts: undefined },
    ...['beforeRestart', 'afterRestart', 'afterDelete', 'afterClose', 'afterStatus', 'afterUnlink'].map((phase) => ({
      flightEventCounts: { ...receipt.flightEventCounts, [phase]: 99 },
    })),
    { deletedPlanPresent: true },
    { deletedCollectionPresent: true },
    { remainingLinksRevision: '1' },
    { foreignStatus: 200 },
    { foreignOrderStatus: 200 },
    { patchCount: 3 },
    { externalRequests: 1 },
    { restartVerified: false },
    { linksRevision: '0' },
  ]) {
    await writeFile(file, JSON.stringify({ ...receipt, ...wrong }));
    await assert.rejects(() => implementation.requireCompletedBrowserProfile(owned), /completion receipt/);
  }
  await assert.rejects(
    () => implementation.flightLinksFixture({ ...owned, e2eProfile: 'moscow' }, 'seed'),
    /profile required/,
  );
  await assert.rejects(() => implementation.flightLinksFixture(owned, 'facts', 'invalid'), /GUID/);
});

test('both cities and the flight-links profile require browser and cleanup success', async () => {
  const seen = [];
  const good = await implementation.runE2eProfiles(async (profile) => {
    seen.push(profile);
    return { stages: { browser: 'passed', cleanup: 'passed' } };
  });
  assert.equal(good.status, 'passed');
  assert.deepEqual(seen, ['moscow', 'saint-petersburg', 'flight-links']);
  for (const result of [
    { stages: { browser: 'skipped', cleanup: 'passed' } },
    { stages: { browser: 'passed', cleanup: 'failed' } },
    { stages: { cleanup: 'passed' } },
  ])
    await assert.rejects(() => implementation.runE2eProfiles(async () => result));
  await assert.rejects(() =>
    implementation.runE2eProfiles(async () => {
      throw Error('failed');
    }),
  );
});

test('hotel-links requires its own Testing environment and complete restart receipt', async (t) => {
  const owned = await completionWorkspace(t, 'hotel-links');
  const settings = implementation.buildCompose(owned).services.host.environment;
  assert.equal(settings.ASPNETCORE_ENVIRONMENT, 'Testing');
  assert.equal(settings.Trips__HotelLinks__Enabled, 'true');
  assert.equal(settings.Hotels__Aggregation__Fictional, 'true');
  assert.equal(settings.Hotels__BookingEnabled, 'false');
  assert.equal(settings.Trips__Itinerary__Enabled, 'false');
  const demo = { ...state(owned.repoRoot), stateDir: path.join(owned.repoRoot, 'TestResults/trips-local-stack/demo') };
  assert.equal(implementation.buildCompose(demo).services.host.environment.Hotels__Enabled, 'false');

  const file = path.join(owned.stateDir, 'evidence', 'browser-receipt.json');
  const receipt = {
    schemaVersion: 1,
    stackId: owned.id,
    e2eProfile: 'hotel-links',
    applicationAsOfUtc: owned.applicationAsOfUtc,
    status: 'passed',
    loginCount: 4,
    externalRequests: 0,
    attachRevision: '1',
    detachRevision: '2',
    restartVerified: true,
    planSha256: 'a'.repeat(64),
    protectedPlanSha256: 'b'.repeat(64),
    hotelOrderSha256: 'c'.repeat(64),
  };
  await writeFile(file, JSON.stringify(receipt));
  assert.deepEqual(await implementation.requireCompletedBrowserProfile(owned), receipt);
  const requireRollback = () => implementation.requireCompletedBrowserProfile(owned, { manualStaysRollback: true });
  await assert.rejects(requireRollback, /rollback rehearsal receipt/);
  const rollbackFile = path.join(owned.stateDir, 'evidence', 'manual-stays-rollback-receipt.json');
  const rollback = {
    status: 'passed',
    stackId: owned.id,
    previous: { sourceHead: '4bd31d844323652038f0264191c277aaaf5b2ae3' },
    blockedTaggedPlans: 1,
    unavailableProbe: 'permission-denied',
    allowedTaggedPlans: 0,
    oldWriteStatus: 200,
    newWriteRejected: true,
  };
  await writeFile(rollbackFile, JSON.stringify(rollback));
  assert.deepEqual(await requireRollback(), receipt);
  for (const wrong of [
    { stackId: 'd'.repeat(32) },
    { previous: { sourceHead: 'e'.repeat(40) } },
    { unavailableProbe: 'unknown' },
    { newWriteRejected: false },
  ]) {
    await writeFile(rollbackFile, JSON.stringify({ ...rollback, ...wrong }));
    await assert.rejects(requireRollback, /rollback rehearsal receipt/);
  }
  for (const wrong of [{ detachRevision: '1' }, { restartVerified: false }, { hotelOrderSha256: undefined }]) {
    await writeFile(file, JSON.stringify({ ...receipt, ...wrong }));
    await assert.rejects(() => implementation.requireCompletedBrowserProfile(owned), /completion receipt/);
  }
});
function state(repoRoot, mode = 'demo') {
  return {
    schemaVersion: 1,
    kind: 'travel-trips-local-stack',
    id,
    mode,
    repoRoot,
    projectName: `travel-trips-${mode}-${id}`,
    webPort: mode === 'demo' ? 4205 : 4206,
    oidcPort: mode === 'demo' ? 8185 : 8186,
    applicationAsOfUtc: mode === 'demo' ? null : '2026-10-24T12:00:00Z',
    createdAtUtc: '2026-10-24T12:00:00Z',
    dockerEndpoint: 'unix:///var/run/docker.sock',
    dockerId: 'local-daemon',
  };
}

test('retained saved option has a distinct owner identity, real clock and fixed historical override', async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'trips-retained-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const mode = 'saved-spb-option';
  const owned = {
    ...state(root),
    mode,
    projectName: `travel-trips-${mode}-${id}`,
    webPort: 4207,
    oidcPort: 8187,
    optionCatalogue: 'B',
    stateDir: path.join(root, 'TestResults', 'trips-local-stack', mode),
  };
  await mkdir(owned.stateDir, { recursive: true });
  owned.ruleBasedBrief = true;
  await implementation.writeStackConfiguration(owned, root);
  const base = JSON.parse(await readFile(path.join(owned.stateDir, 'compose.json'), 'utf8'));
  const history = JSON.parse(await readFile(path.join(owned.stateDir, 'compose.saved-history.json'), 'utf8'));
  assert.equal(base.services.host.environment.Trips__SavedOptions__Enabled, 'true');
  assert.equal(base.services.host.environment.Trips__RuleBasedBrief__Enabled, 'true');
  assert.equal(base.services.host.environment.Trips__OptionPreview__Catalogue, 'B');
  assert.equal(base.services.host.environment.ASPNETCORE_ENVIRONMENT, 'Testing');
  assert.deepEqual(history.services.host.environment, {
    ASPNETCORE_ENVIRONMENT: 'Testing',
    DOTNET_ENVIRONMENT: 'Testing',
    Trips__Enabled: 'true',
    Trips__Itinerary__Enabled: 'false',
    Trips__OptionPreview__Enabled: 'false',
    Trips__RuleBasedBrief__Enabled: 'false',
    Trips__BriefExtraction__Enabled: 'false',
    Trips__OptionPreview__Profile: 'spb-option',
    Trips__OptionPreview__Catalogue: 'B',
    Trips__SavedOptions__Enabled: 'false',
  });
  await assert.rejects(() => lstat(path.join(owned.stateDir, 'compose.saved-expired.json')), { code: 'ENOENT' });
  assert.equal(
    implementation.buildCompose({ ...state(root), stateDir: path.join(root, 'demo') }).services.host.environment
      .Trips__SavedOptions__Enabled,
    undefined,
  );
  for (const change of [
    { webPort: 4205 },
    { oidcPort: 8186 },
    { applicationAsOfUtc: '2026-10-27T12:00:00Z' },
    { e2eProfile: 'spb-option' },
    { optionCatalogue: 'A' },
  ])
    assert.throws(() => implementation.validateStateObject({ ...owned, ...change }, root));
  const foreign = {
    labels: { 'com.docker.compose.project': owned.projectName, 'travel.trips.local-stack-id': 'b'.repeat(32) },
    type: 'volume',
    name: `${owned.projectName}_postgres-data`,
  };
  assert.throws(
    () => implementation.validateResources(owned, { id: owned.dockerId, endpoint: owned.dockerEndpoint }, [foreign]),
    /Foreign/,
  );
});

test('a stopped workspace with storage but no Host requires an explicit, supported mode', async () => {
  const profile = 'saved-spb-option';
  const owned = {
    ...state(path.resolve('fixture')),
    mode: profile,
    projectName: `travel-trips-${profile}-${id}`,
    webPort: 4207,
    oidcPort: 8187,
    optionCatalogue: 'B',
  };
  const postgres = { type: 'container', service: 'postgres', state: { Running: false, Status: 'exited', Pid: 0 } };
  const storage = { type: 'volume', name: `${owned.projectName}_postgres-data` };
  const interrupted = [postgres, storage];
  await assert.rejects(
    () => implementation.stoppedSavedMode(owned, interrupted),
    /Previous saved Host mode is unknown/,
  );
  for (const mode of ['history', 'B'])
    assert.equal(await implementation.stoppedSavedMode(owned, interrupted, mode), mode);
  for (const mode of ['A', 'expired', 'unexpected'])
    await assert.rejects(
      () => implementation.stoppedSavedMode(owned, interrupted, mode),
      /matching stopped saved profile/,
    );
  const partial = [{ ...postgres, state: { Running: true } }, storage];
  for (const mode of [undefined, 'B', 'history'])
    await assert.rejects(() => implementation.stoppedSavedMode(owned, partial, mode), /Stop the owned saved stack/);
});

test('saved-option completion is bound to cold history, both losses and all four persisted snapshots', async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'trips-saved-completion-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const profile = 'saved-spb-option',
    directory = path.join(root, 'TestResults', 'trips-local-stack', 'e2e-' + id);
  const owned = {
    ...state(root),
    mode: profile,
    e2eProfile: profile,
    projectName: `travel-trips-${profile}-${id}`,
    webPort: 4207,
    oidcPort: 8187,
    optionCatalogue: 'B',
    stateDir: directory,
  };
  await mkdir(path.join(directory, 'evidence'), { recursive: true });
  const file = path.join(directory, 'evidence', 'browser-receipt.json');
  const receipt = {
    schemaVersion: 1,
    status: 'passed',
    stackId: id,
    profile,
    snapshotSha256: 'f'.repeat(64),
    coldRead: true,
    protectedKeysPreserved: true,
    historyReads: 8,
    beforeCommitGet: 404,
    retryStatus: 200,
    afterCommitGet: 200,
    ordinaryPosts: 0,
    previewPosts: 4,
    savePosts: 5,
    expiredPreviewStatus: 503,
    netStayChecked: true,
    foreignBudgetChecked: true,
    transitions: ['history', 'A', 'history', 'expired'].map((effective) => ({
      effective,
      allExited: true,
      volumePreserved: true,
      refusedForeignOwner: true,
      refusedBusyPort: true,
      refusedTampering: true,
      refusedUnknownMode: true,
      refusedStorageMismatch: true,
      resumedVerifiedMode: true,
    })),
    afterCommit: 'recovered-by-read',
    beforeCommit: 'same-ticket-replayed',
    finalPlans: 4,
    finalSnapshots: 4,
    finalReceipts: 4,
  };
  await writeFile(file, JSON.stringify(receipt));
  await implementation.requireCompletedBrowserProfile(owned);
  for (const patch of [
    { historyReads: undefined },
    { coldRead: false },
    { finalReceipts: 3 },
    { ordinaryPosts: 1 },
    { beforeCommitGet: 200 },
    { retryStatus: 201 },
    { transitions: [] },
    ...['refusedUnknownMode', 'refusedStorageMismatch', 'resumedVerifiedMode'].map((flag) => ({
      transitions: receipt.transitions.map((step, index) => (index === 0 ? { ...step, [flag]: false } : step)),
    })),
  ]) {
    await writeFile(file, JSON.stringify({ ...receipt, ...patch }));
    await assert.rejects(() => implementation.requireCompletedBrowserProfile(owned), /completion receipt/);
  }
});

test('rejects tampered project, ports, clock and copied checkout state', () => {
  assert.equal(typeof implementation.validateStateObject, 'function');
  const root = path.resolve('fixture');
  assert.doesNotThrow(() => implementation.validateStateObject(state(root), root));
  for (const patch of [
    { projectName: 'foreign' },
    { webPort: 4200 },
    { oidcPort: 8180 },
    { applicationAsOfUtc: '2026-01-01T00:00:00Z' },
    { repoRoot: path.resolve('other') },
    { dockerEndpoint: 'tcp://127.0.0.1:2375' },
    { id: '../escape' },
    { smallSubnets: false },
  ]) {
    assert.throws(() => implementation.validateStateObject({ ...state(root), ...patch }, root));
  }
});

test('small E2E networks request separate automatic /24s and keep the ordinary topology', () => {
  const root = path.resolve('fixture');
  const ordinary = { ...state(root, 'e2e'), stateDir: path.join(root, 'TestResults/trips-local-stack/e2e-' + id) };
  const small = { ...ordinary, smallSubnets: true };
  implementation.validateStateObject(small, root);
  assert.throws(() => implementation.validateStateObject({ ...ordinary, smallSubnets: 'yes' }, root));
  const expected = implementation.buildCompose(ordinary);
  for (const net of Object.values(expected.networks)) {
    assert.equal(net.ipam, undefined);
    net.ipam = { config: [{ subnet: '0.0.0.0/24' }] };
  }
  assert.deepEqual(implementation.buildCompose(small), expected);
});

test('fresh demo may select /24 networking without changing its services, clock or ownership', () => {
  const root = path.resolve('fixture');
  const normal = { ...state(root), stateDir: path.join(root, 'TestResults/trips-local-stack/demo') };
  const small = { ...normal, smallSubnets: true };
  implementation.validateStateObject(small, root);
  const expected = implementation.buildCompose(normal);
  for (const network of Object.values(expected.networks)) {
    assert.equal(network.ipam, undefined);
    network.ipam = { config: [{ subnet: '0.0.0.0/24' }] };
  }
  assert.deepEqual(implementation.buildCompose(small), expected);
  for (const patch of [
    { applicationAsOfUtc: '2026-10-27T12:00:00Z' },
    { e2eProfile: 'spb-option' },
    { projectName: 'another-demo' },
  ])
    assert.throws(() => implementation.validateStateObject({ ...small, ...patch }, root));
});

test('existing demo state cannot be reconfigured by up --small-subnets', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'trips-up-selection-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  const original = JSON.stringify(state(dir));
  await writeFile(file, original);
  await assert.rejects(() => implementation.up(file, true), /requires a fresh demo/);
  assert.equal(await readFile(file, 'utf8'), original);
});

test('refuses remote endpoints, including a local-looking SSH host', () => {
  assert.equal(typeof implementation.validateDockerEndpoint, 'function');
  for (const endpoint of [
    'tcp://127.0.0.1:2375',
    'ssh://localhost',
    'unix://remote/socket',
    'npipe:////server/pipe/docker_engine',
  ]) {
    assert.throws(() => implementation.validateDockerEndpoint(endpoint));
  }
  assert.equal(
    implementation.validateDockerEndpoint('npipe:////./pipe/dockerDesktopLinuxEngine'),
    'npipe:////./pipe/dockerDesktopLinuxEngine',
  );
});

test('rejects foreign paths and junction traversal before touching their contents', async () => {
  assert.equal(typeof implementation.validateOwnedPath, 'function');
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'trips-controller-')));
  try {
    const base = path.join(root, 'TestResults', 'trips-local-stack');
    const outside = path.join(root, 'foreign');
    await mkdir(base, { recursive: true });
    await mkdir(outside);
    await writeFile(path.join(outside, 'retain.txt'), 'owned by someone else');
    await assert.rejects(implementation.validateOwnedPath(outside, root));
    await symlink(outside, path.join(base, 'demo'), process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(implementation.validateOwnedPath(path.join(base, 'demo'), root), /link|reparse/i);
    assert.equal(await readFile(path.join(outside, 'retain.txt'), 'utf8'), 'owned by someone else');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('owner labels and daemon identity must all agree before resource mutation', () => {
  assert.equal(typeof implementation.validateResources, 'function');
  const current = state(path.resolve('fixture'));
  const resource = {
    type: 'container',
    name: `${current.projectName}-host-1`,
    service: 'host',
    labels: { 'com.docker.compose.project': current.projectName, 'travel.trips.local-stack-id': id },
  };
  assert.doesNotThrow(() =>
    implementation.validateResources(current, { id: 'local-daemon', endpoint: current.dockerEndpoint }, [resource]),
  );
  assert.throws(() =>
    implementation.validateResources(current, { id: 'other-daemon', endpoint: current.dockerEndpoint }, [resource]),
  );
  assert.throws(() =>
    implementation.validateResources(current, { id: 'local-daemon', endpoint: current.dockerEndpoint }, [
      { ...resource, labels: {} },
    ]),
  );
  assert.throws(() =>
    implementation.validateResources(current, { id: 'local-daemon', endpoint: current.dockerEndpoint }, [
      { ...resource, name: 'foreign-container' },
    ]),
  );
});

test('occupied port rejects a fresh start before invoking build or creating state', async () => {
  assert.equal(typeof implementation.assertPortsAvailable, 'function');
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(implementation.assertPortsAvailable([server.address().port]), /occupied|unavailable/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('redacts credentials, bearer tokens, cookies and OIDC query material', () => {
  assert.equal(typeof implementation.redactOutput, 'function');
  const text =
    'password=private-secret Authorization: Bearer abc.def.ghi\nCookie: session=bad\nSet-Cookie: x=bad\nhttp://127.0.0.1/callback?code=secret-code&state=secret-state&session_state=secret-session\n{"access_token":"token123","password":"other-secret"}';
  const output = implementation.redactOutput(text, ['private-secret']);
  for (const secret of [
    'private-secret',
    'abc.def.ghi',
    'session=bad',
    'x=bad',
    'secret-code',
    'secret-state',
    'secret-session',
    'token123',
    'other-secret',
  ])
    assert.ok(!output.includes(secret), secret);
});

test('compose isolates backends, publishes loopback only and keeps helper clock out of normal Host', () => {
  assert.equal(typeof implementation.buildCompose, 'function');
  const root = path.resolve('fixture');
  const compose = implementation.buildCompose({
    ...state(root),
    stateDir: path.join(root, 'TestResults/trips-local-stack/demo'),
  });
  assert.equal(compose.networks.isolated.internal, true);
  assert.deepEqual(compose.services.postgres.healthcheck.test, [
    'CMD-SHELL',
    'pg_isready -h 127.0.0.1 -U postgres -d travel',
  ]);
  assert.deepEqual(compose.services.ingress.ports, ['127.0.0.1:4205:4205', '127.0.0.1:8185:8185']);
  for (const [name, service] of Object.entries(compose.services)) {
    assert.equal(service.labels['travel.trips.local-stack-id'], id);
    if (name !== 'ingress') assert.equal(service.ports, undefined);
  }
  assert.equal(compose.services.host.network_mode, 'service:keycloak');
  assert.deepEqual(compose.services.host.command, ['dotnet', '/host/Travel.Host.dll']);
  assert.equal(compose.services.host.environment.Flights__Smtp__Port, '0');
  assert.equal(compose.services.host.environment.Flights__Smtp__Host, '');
  assert.equal(compose.services.host.environment.Flights__Smtp__FromAddress, '');
  assert.deepEqual(compose.services.ingress.tmpfs, ['/data', '/config']);
  assert.deepEqual(compose.services.redis.tmpfs, ['/data']);
});

test('refuses a junction hidden below an apparently owned directory before recursive cleanup', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'trips-controller-')));
  try {
    const owned = path.join(root, 'TestResults/trips-local-stack/demo');
    const foreign = path.join(root, 'foreign');
    await mkdir(path.join(owned, 'private'), { recursive: true });
    await mkdir(foreign);
    await symlink(foreign, path.join(owned, 'private/keys'), process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(implementation.validateOwnedPath(owned, root, true), /link|reparse/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('releases only its own reservations when a later port is occupied', async () => {
  const occupied = net.createServer();
  await new Promise((resolve) => occupied.listen(0, '127.0.0.1', resolve));
  const temporary = net.createServer();
  await new Promise((resolve) => temporary.listen(0, '127.0.0.1', resolve));
  const freePort = temporary.address().port;
  await new Promise((resolve) => temporary.close(resolve));
  try {
    await assert.rejects(
      implementation.assertPortsAvailable([freePort, occupied.address().port]),
      /occupied|unavailable/i,
    );
    await implementation.assertPortsAvailable([freePort]);
    assert.equal(occupied.listening, true);
  } finally {
    await new Promise((resolve) => occupied.close(resolve));
  }
});

test('requires both owner and compose labels on every discovered resource', () => {
  const current = state(path.resolve('fixture'));
  const daemon = { id: current.dockerId, endpoint: current.dockerEndpoint };
  for (const labels of [
    { 'com.docker.compose.project': current.projectName },
    { 'travel.trips.local-stack-id': current.id },
    { 'com.docker.compose.project': 'foreign', 'travel.trips.local-stack-id': current.id },
  ]) {
    assert.throws(() =>
      implementation.validateResources(current, daemon, [
        { type: 'volume', name: `${current.projectName}_postgres-data`, labels },
      ]),
    );
  }
});

test('generated SQL is readable by PostgreSQL UID while configuration stays private on POSIX', async () => {
  assert.equal(typeof implementation.writeStackConfiguration, 'function');
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'trips-controller-')));
  const stateDir = path.join(root, 'TestResults/trips-local-stack/demo');
  try {
    await mkdir(stateDir, { recursive: true });
    await implementation.writeStackConfiguration({ ...state(root), stateDir }, root);
    assert.match(await readFile(path.join(stateDir, 'init-db.sql'), 'utf8'), /CREATE DATABASE keycloak;/);
    assert.equal(
      JSON.parse(await readFile(path.join(stateDir, 'compose.json'), 'utf8')).name,
      `travel-trips-demo-${id}`,
    );
    if (process.platform !== 'win32') {
      assert.equal((await lstat(path.join(stateDir, 'init-db.sql'))).mode & 0o777, 0o644);
      assert.equal((await lstat(path.join(stateDir, 'compose.json'))).mode & 0o777, 0o600);
      assert.equal((await lstat(path.join(stateDir, 'Caddyfile'))).mode & 0o777, 0o600);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('resolves installed Nx and Playwright executables from their package bin metadata', async () => {
  assert.equal(typeof implementation.resolveLocalCli, 'function');
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'trips-controller-')));
  try {
    await mkdir(path.join(root, 'node_modules/nx/dist/bin'), { recursive: true });
    await writeFile(
      path.join(root, 'node_modules/nx/package.json'),
      JSON.stringify({ bin: { nx: './dist/bin/nx.js' } }),
    );
    await writeFile(path.join(root, 'node_modules/nx/dist/bin/nx.js'), '// Local executable');
    await mkdir(path.join(root, 'node_modules/@playwright/test'), { recursive: true });
    await writeFile(
      path.join(root, 'node_modules/@playwright/test/package.json'),
      JSON.stringify({ bin: { playwright: 'cli.js' } }),
    );
    await writeFile(path.join(root, 'node_modules/@playwright/test/cli.js'), '// Local executable');
    assert.equal(await implementation.resolveLocalCli('nx', root), path.join(root, 'node_modules/nx/dist/bin/nx.js'));
    assert.equal(
      await implementation.resolveLocalCli('playwright', root),
      path.join(root, 'node_modules/@playwright/test/cli.js'),
    );
    await writeFile(
      path.join(root, 'node_modules/nx/package.json'),
      JSON.stringify({ bin: { nx: '../../foreign.js' } }),
    );
    await assert.rejects(implementation.resolveLocalCli('nx', root), /local package|outside/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('failed readiness preserves only bounded health facts and never promotes exit one to ready', () => {
  assert.equal(typeof implementation.projectProbeResult, 'function');
  const result = implementation.projectProbeResult({
    code: 1,
    stdout: JSON.stringify({
      ready: true,
      wallUtc: '2026-10-24T12:00:00Z',
      applicationAsOfUtc: '2026-10-24T12:00:00Z',
      checks: { ready: 503, dependencies: 200, private: 'secret' },
      dependencies: {
        trips: 'Unhealthy',
        postgres: 'Healthy',
        redis: 'Healthy',
        nats: 'Healthy',
        duffel: 'Degraded',
        private: 'secret',
      },
      password: 'never-include',
      details: { connectionString: 'never-include' },
    }),
  });
  assert.deepEqual(result, {
    ready: false,
    exitCode: 1,
    wallUtc: '2026-10-24T12:00:00Z',
    applicationAsOfUtc: '2026-10-24T12:00:00Z',
    checks: { ready: 503, dependencies: 200 },
    dependencies: { trips: 'Unhealthy', postgres: 'Healthy', redis: 'Healthy', nats: 'Healthy', duffel: 'Degraded' },
  });
  assert.deepEqual(implementation.projectProbeResult({ code: 1, stdout: 'not JSON private-secret' }), {
    ready: false,
    exitCode: 1,
    failureClass: 'InvalidProbeJson',
  });
  assert.equal(implementation.projectProbeResult({ code: 0, stdout: '{"ready":true}' }).ready, true);
});

test('only an exact successful aggregate zero allows the prior Host', () => {
  const decide = (code, stdout) => implementation.manualStaysRollbackDecision({ code, stdout });
  assert.deepEqual(decide(0, '{"taggedPlans":0}\n'), { outcome: 'allowed', taggedPlans: 0 });
  assert.deepEqual(decide(0, '{"taggedPlans":4}'), { outcome: 'blocked', taggedPlans: 4 });
  assert.deepEqual(decide(1, '{"probeFailure":"permission-denied"}\n'), {
    outcome: 'unavailable',
    taggedPlans: null,
    probeFailure: 'permission-denied',
  });
  for (const [code, payload] of [
    [1, '{"taggedPlans":0}'],
    [0, '{"taggedPlans":-0}'],
    [0, '{"taggedPlans":"0"}'],
    [0, '{"taggedPlans":0,"other":true}'],
    [0, '{"taggedPlans":4,"taggedPlans":0}'],
    [0, '{"taggedPlans":9007199254740992}'],
    [0, ''],
  ]) {
    assert.deepEqual(decide(code, payload), { outcome: 'unavailable', taggedPlans: null });
  }
});

test('child failure retains bounded stdout and stderr while redacting secrets in both', () => {
  assert.equal(typeof implementation.formatChildFailure, 'function');
  const diagnostic = implementation.formatChildFailure(
    '{"errorClass":"LocalStackRefusal","detail":"known-private-value"}',
    'Cannot load native library; Authorization: Bearer secret-token',
    ['known-private-value'],
  );
  assert.match(diagnostic, /LocalStackRefusal/);
  assert.match(diagnostic, /Cannot load native library/);
  assert.ok(!diagnostic.includes('known-private-value'));
  assert.ok(!diagnostic.includes('secret-token'));
  const bounded = implementation.formatChildFailure(
    `${'a'.repeat(12000)}stdout-tail`,
    `${'b'.repeat(12000)}stderr-tail`,
  );
  assert.ok(bounded.length <= 8000);
  assert.match(bounded, /stdout-tail/);
  assert.match(bounded, /stderr-tail/);
});
