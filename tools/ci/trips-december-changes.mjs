import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const prefixes = [
  'modules/trips/',
  'modules/identity/',
  'apps/Travel.Host/',
  'apps/Travel.ServiceDefaults/',
  'apps/web/public/',
  'apps/web/src/app/trips/',
  'apps/web/src/app/auth/',
  'apps/web/src/app/rail/',
  'apps/web/src/assets/',
  'apps/web/tsconfig.',
  'shared/dotnet/Travel.Shared.',
  'shared/dotnet/Travel.IntegrationContracts.',
  'shared/ts/api-client/',
  'shared/ts/ui-kit/',
  'tests/trips/',
  'tests/fixtures/trips-',
  'tests/travel-e2e/trips-demo/',
  'tests/travel-e2e/trips-full-stack/',
  'tools/trips/',
];

const files = new Set([
  '.gitattributes',
  '.github/workflows/ci.yml',
  '.npmrc',
  'Directory.Build.props',
  'Directory.Build.targets',
  'Directory.Packages.props',
  'NuGet.Config',
  'nuget.config',
  'Travel.slnx',
  'global.json',
  'nx.json',
  'package.json',
  'package-lock.json',
  'tsconfig.base.json',
  'apps/web/postcss.config.json',
  'apps/web/project.json',
  'apps/web/src/app/app.ts',
  'apps/web/src/app/app.html',
  'apps/web/src/app/app.scss',
  'apps/web/src/app/app.config.ts',
  'apps/web/src/app/app.config.server.ts',
  'apps/web/src/app/app.routes.ts',
  'apps/web/src/app/app.routes.server.ts',
  'apps/web/src/index.html',
  'apps/web/src/main.ts',
  'apps/web/src/main.server.ts',
  'apps/web/src/server.ts',
  'apps/web/src/styles.scss',
  'tests/travel-e2e/playwright.trips-demo.config.ts',
  'tests/travel-e2e/playwright.trips-full-stack.config.ts',
  'tests/travel-e2e/playwright.trips-response.config.ts',
  'tests/travel-e2e/tsconfig.json',
  'tools/ci/trips-december-changes.mjs',
  'tools/ci/trips-december-changes.test.mjs',
]);

export function isTripsDecemberPath(path) {
  return files.has(path) || prefixes.some((prefix) => path.startsWith(prefix));
}

export function decideTripsDecember({ event, base, head }, cwd = process.cwd()) {
  if (event === 'workflow_dispatch') return { run: true, reason: 'manual CI run' };
  const isCommit = (sha) => typeof sha === 'string' && /^[a-f0-9]{40}$/i.test(sha) && !/^0+$/.test(sha);
  if ((event !== 'push' && event !== 'pull_request') || !isCommit(base) || !isCommit(head)) {
    return { run: true, reason: 'no trusted change range' };
  }

  try {
    const changed = execFileSync(
      'git',
      ['diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', base, head, '--'],
      {
        cwd,
        encoding: 'utf8',
        stdio: 'pipe',
      },
    );
    return changed.split('\0').some(isTripsDecemberPath)
      ? { run: true, reason: 'Trips or a shared dependency changed' }
      : { run: false, reason: 'no Trips changes' };
  } catch {
    return { run: true, reason: 'Git could not compare the event commits' };
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { GITHUB_ACTIONS, GITHUB_EVENT_NAME, GITHUB_OUTPUT, NX_BASE, NX_HEAD } = process.env;
  const { run, reason } = decideTripsDecember({ event: GITHUB_EVENT_NAME, base: NX_BASE, head: NX_HEAD });
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `run=${run}\n`);
  else if (GITHUB_ACTIONS === 'true') throw new Error('GitHub Actions did not provide a step output file.');
  console.log(`December Trips profile ${run ? 'selected' : 'skipped'}: ${reason}.`);
}
