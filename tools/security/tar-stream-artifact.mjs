import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { assertPhysical } from '../openspec/files.mjs';
import { readPackageArchive } from './braces-artifact.mjs';

const source = 'tools/vendor/tar-stream-compat';
const archive = 'tools/vendor/tar-stream-compat-8.0.5.tgz';
const resolved = `file:${archive}`;
const version = '8.0.5';
const alias = `npm:tar@${version}`;
const localIntegrity =
  'sha512-mZdeYCUYsO+dC5NvCYX/m4ptZnBfHiuy+2eQ6oGOvYLwSGkqARoBEqo3NdrcCZZ17EeFVijZ3dMeoLWd/eGopA==';
const upstreamIntegrity =
  'sha512-iYroSHv/iVs5Bfy7uXCZVTye64oecqEETP3jvxksDcJlf8E3hreHYyhT+Qu7b+JgniditLaQbk4ZujNAnPEX9w==';
const files = ['index.cjs', 'package.json'];
const upstreamEntry = 'node_modules/tar-upstream/dist/commonjs/server/index.min.js';
const upstreamFiles = {
  'node_modules/tar-upstream/package.json': 'cf664119bfb9a3ac4d814c3358ad74930dcb32212bf9de782eb3dbcc9e9df5d6',
  'node_modules/tar-upstream/dist/commonjs/package.json':
    '8005a3491db7d92f36ac66369861589f9c47123d3a7c71e643fc2c06168cd45a',
  [upstreamEntry]: '94bb9fdef173df641ddd48b3ec1f69563b57910842e360ef4ab17c11d2874361',
};
const proofs = new WeakMap();

async function physicalFile(root, path) {
  return readFile(await assertPhysical(root, join(root, path)));
}

async function verifyFiles(root, directory, packed) {
  const physical = await assertPhysical(root, join(root, directory));
  const names = await readdir(physical);
  if (names.length !== files.length || files.some((name) => !names.includes(name))) {
    throw new Error('Tar stream adapter inventory drift');
  }
  for (const name of files) {
    if (!packed.get(name)?.equals(await physicalFile(root, join(directory, name)))) {
      throw new Error(`Tar stream adapter source differs from the archive: ${name}`);
    }
  }
}

export async function verifyTarStreamArtifact(root) {
  root = resolve(root);
  const bytes = await physicalFile(root, archive);
  if (`sha512-${createHash('sha512').update(bytes).digest('base64')}` !== localIntegrity) {
    throw new Error('Tar stream adapter integrity drift');
  }
  const packed = readPackageArchive(bytes, files);
  await verifyFiles(root, source, packed);
  const proof = Object.freeze({});
  proofs.set(proof, { root, packed });
  return proof;
}

export function verifyTarStreamManifest(pkg) {
  if (pkg.devDependencies?.tar !== resolved || pkg.overrides?.tar !== '$tar') {
    throw new Error('Tar stream adapter manifest drift');
  }
}

export function verifyTarStreamLock(lock, proof) {
  if (!proofs.has(proof)) throw new Error('Verified tar stream adapter proof required');
  const packages = lock.packages;
  const adapter = packages['node_modules/tar'];
  const upstream = packages['node_modules/tar-upstream'];
  const paths = Object.keys(packages).filter(
    (path) => /(?:^|\/)node_modules\/tar(?:-upstream)?$/.test(path) || packages[path]?.name === 'tar',
  );
  if (
    paths.length !== 2 ||
    packages['']?.devDependencies?.tar !== resolved ||
    adapter?.version !== version ||
    adapter.resolved !== resolved ||
    adapter.integrity !== localIntegrity ||
    adapter.dependencies?.['tar-upstream'] !== alias ||
    upstream?.name !== 'tar' ||
    upstream.version !== version ||
    upstream.resolved !== `https://registry.npmjs.org/tar/-/tar-${version}.tgz` ||
    upstream.integrity !== upstreamIntegrity
  ) {
    throw new Error('Tar stream adapter or upstream lock drift');
  }
}

export async function verifyInstalledTarStream(proof) {
  const verified = proofs.get(proof);
  if (!verified) throw new Error('Verified tar stream adapter proof required');
  const { root, packed } = verified;
  await verifyFiles(root, 'node_modules/tar', packed);
  for (const [path, expected] of Object.entries(upstreamFiles)) {
    const actual = createHash('sha256')
      .update(await physicalFile(root, path))
      .digest('hex');
    if (actual !== expected) throw new Error(`Installed upstream tar drift: ${path}`);
  }
  const bundleDir = await assertPhysical(root, join(root, 'node_modules/tar-upstream/dist/commonjs/server'));
  if ((await readdir(bundleDir)).some((name) => name.toLowerCase() === 'package.json')) {
    throw new Error('Unexpected upstream tar bundle package scope');
  }
  const adapter = await assertPhysical(root, join(root, 'node_modules/tar/index.cjs'));
  const upstream = await assertPhysical(root, join(root, upstreamEntry));
  if ((await assertPhysical(root, createRequire(adapter).resolve('tar-upstream'))) !== upstream) {
    throw new Error('Tar stream adapter resolves an unverified upstream');
  }
  for (const consumer of ['pacote/lib/fetcher.js', 'pacote/lib/dir.js', 'node-gyp/lib/install.js']) {
    const importer = await assertPhysical(root, join(root, 'node_modules', consumer));
    if ((await assertPhysical(root, createRequire(importer).resolve('tar'))) !== adapter) {
      throw new Error(`${consumer} resolves an unverified tar stream adapter`);
    }
  }
}
