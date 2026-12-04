import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decideTripsDecember, isTripsDecemberPath } from './trips-december-changes.mjs';

const detector = fileURLToPath(new URL('./trips-december-changes.mjs', import.meta.url));

async function repository(t) {
  const parent = resolve(tmpdir());
  const root = await mkdtemp(join(parent, 'trips-december-ci-'));
  assert.match(relative(parent, root), /^trips-december-ci-[A-Za-z0-9]+$/);
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '--quiet');
  git('config', 'user.email', 'trips-ci-test@example.invalid');
  git('config', 'user.name', 'Trips CI test');
  const put = async (path, content) => {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  };
  const commit = (title) => {
    git('add', '--all');
    git('commit', '--quiet', '--no-gpg-sign', '--no-verify', '-m', title);
    return git('rev-parse', 'HEAD');
  };
  return { root, put, commit };
}

test('matches Trips source, fixture, runner and shared runtime changes', () => {
  for (const path of [
    'modules/trips/Travel.Modules.Trips.Core/TripPlan.cs',
    'tests/trips/Travel.Modules.Trips.Tests.Integration/SavedOptionHttpTests.cs',
    'apps/web/src/app/trips/trips-page.component.ts',
    'apps/web/src/app/auth/keycloak-session.ts',
    'apps/web/src/app/app.routes.ts',
    'apps/web/src/index.html',
    'apps/Travel.Host/Program.cs',
    'shared/ts/api-client/src/trips-api.service.ts',
    'tests/fixtures/trips-december-testing/map-v2/manifest.json',
    'tests/travel-e2e/trips-full-stack/compared-options.ts',
    'tests/travel-e2e/playwright.trips-full-stack.config.ts',
    'tools/trips/local-stack.mjs',
    'tools/ci/trips-december-changes.mjs',
    '.github/workflows/ci.yml',
    'Directory.Packages.props',
    'package-lock.json',
  ])
    assert.equal(isTripsDecemberPath(path), true, path);

  for (const path of [
    'modules/flights/Travel.Modules.Flights.Core/Flight.cs',
    'modules/trips-experiment/Trip.cs',
    'tests/travel-e2e/demo/flights-search.spec.ts',
    '.github/workflows/deploy.yml',
    'docs/adr/0006-testing-strategy.md',
  ])
    assert.equal(isTripsDecemberPath(path), false, path);
});

test('uses the entire PR and push range and detects a file moved out of Trips', async (t) => {
  const { root, put, commit } = await repository(t);
  const source = 'modules/trips/Example.cs';
  await put(source, 'original');
  await put('docs/status.md', 'original');
  const base = commit('base');
  await put('docs/status.md', 'unrelated');
  const unrelated = commit('unrelated');
  await put(source, 'changed');
  const changed = commit('Trips change');
  await put('docs/status.md', 'only docs in last commit');
  const head = commit('PR / push head');

  for (const event of ['pull_request', 'push']) {
    assert.equal(decideTripsDecember({ event, base, head: unrelated }, root).run, false);
    assert.equal(decideTripsDecember({ event, base: unrelated, head }, root).run, true);
    assert.equal(decideTripsDecember({ event, base: changed, head }, root).run, false);
  }

  await rename(join(root, source), join(root, 'docs', 'Moved.cs'));
  const moved = commit('move Trips source out of scope');
  assert.equal(decideTripsDecember({ event: 'push', base: head, head: moved }, root).run, true);

  const output = join(root, 'steps-output');
  const env = { ...process.env, GITHUB_OUTPUT: output, GITHUB_EVENT_NAME: 'push', NX_BASE: head, NX_HEAD: moved };
  execFileSync(process.execPath, [detector], { cwd: root, env, stdio: 'pipe' });
  execFileSync(process.execPath, [detector], {
    cwd: root,
    env: { ...env, NX_BASE: changed, NX_HEAD: head },
    stdio: 'pipe',
  });
  assert.equal(await readFile(output, 'utf8'), 'run=true\nrun=false\n');
});

test('selects December for isolated changes to shared build inputs or other Trips browser tests', async (t) => {
  const { root, put, commit } = await repository(t);
  await put('docs/status.md', 'original');
  let base = commit('base');
  const skipped = [];
  for (const path of [
    'apps/Travel.ServiceDefaults/Extensions.cs',
    'apps/web/postcss.config.json',
    'apps/web/public/favicon.ico',
    'apps/web/src/server.ts',
    'tests/travel-e2e/trips-demo/trips-workspace.spec.ts',
    'tests/travel-e2e/playwright.trips-demo.config.ts',
    'tests/travel-e2e/playwright.trips-response.config.ts',
  ]) {
    await put(path, 'changed');
    const head = commit(path);
    if (!decideTripsDecember({ event: 'pull_request', base, head }, root).run) skipped.push(path);
    base = head;
  }
  assert.deepEqual(skipped, []);
});

test('uses the December profile when the event does not provide a trustworthy comparison', async (t) => {
  const { root, put, commit } = await repository(t);
  await put('docs/status.md', 'only docs');
  const head = commit('head');
  for (const value of [
    { event: 'workflow_dispatch', base: head, head },
    { event: 'push', base: '0'.repeat(40), head },
    { event: 'pull_request', base: 'f'.repeat(40), head },
  ])
    assert.equal(decideTripsDecember(value, root).run, true);
});
