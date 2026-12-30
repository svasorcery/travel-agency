import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { assertPhysical } from '../openspec/files.mjs';
import { readPackageArchive } from './braces-artifact.mjs';

const source = 'tools/vendor/html-minifier-compat';
const archive = `${source}-1.0.0.tgz`;
const integrity = 'sha512-D6yf5f7fO4LFNCL3rtcJ1042qcGxvfB+pMZG55b3pSOL0LcSAcz3L+4fpJRWgkmUTETNhOp4uZRDLVDKRj03zw==';
const installed = 'node_modules/html-minifier-terser';

export function verifyHtmlMinifierLock(lock) {
  const adapter = lock.packages[installed];
  const upstream = lock.packages['node_modules/html-minifier'];
  if (
    lock.packages['']?.devDependencies?.['html-minifier-terser'] !== `file:${archive}` ||
    adapter?.name !== '@travel/html-minifier-compat' ||
    adapter.version !== '1.0.0' ||
    adapter.resolved !== `file:${archive}` ||
    adapter.integrity !== integrity ||
    adapter.dependencies?.['html-minifier'] !== '5.7.0' ||
    upstream?.version !== '5.7.0' ||
    upstream.resolved !== 'https://registry.npmjs.org/html-minifier/-/html-minifier-5.7.0.tgz' ||
    upstream.integrity !==
      'sha512-P13dXJIfvaFSPgLeGUXgftR6HMGkMObnLrgE8tNA1LcZ9wwylP+2QlN6yypnNJoud7iVvb112wGjaBLyuSReBw==' ||
    Object.keys(lock.packages).some((path) => path.endsWith('/node_modules/html-minifier-terser'))
  )
    throw new Error('HTML minifier lock drift');
}

export async function verifyHtmlMinifierAdapter(root, manifest, artifactsOnly) {
  if (
    manifest.devDependencies?.['html-minifier-terser'] !== `file:${archive}` ||
    manifest.overrides?.['html-webpack-plugin']?.['html-minifier-terser'] !== '$html-minifier-terser'
  )
    throw new Error('HTML minifier manifest drift');

  const read = async (path) => readFile(await assertPhysical(root, join(root, path)));
  const bytes = await read(archive);
  if (`sha512-${createHash('sha512').update(bytes).digest('base64')}` !== integrity)
    throw new Error('HTML minifier archive drift');
  const files = ['index.cjs', 'package.json'];
  const packed = readPackageArchive(bytes, files);
  for (const dir of artifactsOnly ? [source] : [source, installed]) {
    for (const file of files) {
      if (!packed.get(file)?.equals(await read(join(dir, file)))) throw new Error('HTML minifier adapter drift');
    }
  }
  if (artifactsOnly) return;
  const plugin = createRequire(join(root, 'node_modules/html-webpack-plugin/index.js'));
  const entry = await assertPhysical(root, join(root, installed, 'index.cjs'));
  if (
    plugin.resolve('html-minifier-terser') !== entry ||
    createRequire(entry).resolve('html-minifier/package.json') !==
      (await assertPhysical(root, join(root, 'node_modules/html-minifier/package.json')))
  )
    throw new Error('Unexpected HTML minifier resolution');
}
