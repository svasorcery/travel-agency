import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { appendFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { verifyInstalledTarStream, verifyTarStreamArtifact } from '../security/tar-stream-artifact.mjs';

test('pacote and node-gyp consume ordinary tar archives through the tar 8 stream adapter', async () => {
  const require = createRequire(import.meta.url);
  const pacote = require('pacote');
  const pacoteRequire = createRequire(require.resolve('pacote/package.json'));
  const nodeGypRequire = createRequire(require.resolve('node-gyp/package.json'));
  for (const resolveFor of [pacoteRequire, nodeGypRequire]) {
    assert.equal(resolveFor('tar/package.json').version, '8.2.3');
  }
  const packageTar = pacoteRequire('tar');
  const nodeGypTar = nodeGypRequire('tar');
  await mkdir(resolve('TestResults'), { recursive: true });
  const base = await realpath(resolve('TestResults'));
  const directory = await mkdtemp(join(base, 'tar-compat-'));
  try {
    const source = join(directory, 'package');
    const unpacked = join(directory, 'unpacked');
    const headers = join(directory, 'headers');
    const streamedHeaders = join(directory, 'streamed-headers');
    const archive = join(directory, 'fixture.tgz');
    await mkdir(source);
    await mkdir(headers);
    await mkdir(streamedHeaders);
    const manifest = { name: 'fictional-tar-package', version: '1.0.0' };
    await writeFile(join(source, 'package.json'), JSON.stringify(manifest));
    await writeFile(join(source, 'fixture.h'), '/* fictional header */');
    await writeFile(join(source, '.gitignore'), 'node_modules\n');
    await packageTar.c({ file: archive, gzip: true, cwd: directory }, ['package']);

    await pacote.extract(archive, unpacked, { cache: join(directory, 'cache') });
    assert.equal(await readFile(join(unpacked, 'fixture.h'), 'utf8'), '/* fictional header */');
    assert.equal(await readFile(join(unpacked, '.npmignore'), 'utf8'), 'node_modules\n');

    const packed = await pacote.tarball(source, {
      tree: { path: source, package: manifest, isProjectRoot: true, edgesOut: new Map() },
      cache: join(directory, 'cache'),
      ignoreScripts: true,
    });
    const packedFile = join(directory, 'pacote-packed.tgz');
    const packedHeaders = join(directory, 'pacote-packed');
    await writeFile(packedFile, packed);
    await mkdir(packedHeaders);
    await nodeGypTar.extract({ file: packedFile, cwd: packedHeaders, strip: 1 });
    assert.equal(await readFile(join(packedHeaders, 'fixture.h'), 'utf8'), '/* fictional header */');

    await nodeGypTar.extract({
      file: archive,
      cwd: headers,
      strip: 1,
      filter: (path) => path.endsWith('.h'),
    });
    assert.equal(await readFile(join(headers, 'fixture.h'), 'utf8'), '/* fictional header */');
    await assert.rejects(readFile(join(headers, 'package.json')), { code: 'ENOENT' });
    await pipeline(
      createReadStream(archive),
      nodeGypTar.extract({ cwd: streamedHeaders, strip: 1, filter: (path) => path.endsWith('.h') }),
    );
    assert.equal(await readFile(join(streamedHeaders, 'fixture.h'), 'utf8'), '/* fictional header */');
    await assert.rejects(readFile(join(streamedHeaders, 'package.json')), { code: 'ENOENT' });

    const sink = nodeGypTar.extract({ cwd: streamedHeaders, strip: 1 });
    const rejected = assert.rejects(once(sink, 'finish'), /fictional archive source failure/);
    new Readable({
      read() {
        this.destroy(new Error('fictional archive source failure'));
      },
    }).pipe(sink);
    await rejected;

    const closedSink = nodeGypTar.extract({ cwd: streamedHeaders, strip: 1 });
    const incomplete = assert.rejects(
      once(closedSink, 'finish', { signal: AbortSignal.timeout(2_000) }),
      /Tar input closed before end/,
    );
    try {
      new Readable({
        read() {
          this.destroy();
        },
      }).pipe(closedSink);
      await incomplete;
    } finally {
      closedSink.destroy();
    }
  } finally {
    const actual = await realpath(directory);
    assert.ok(actual.startsWith(base + sep) && basename(actual).startsWith('tar-compat-'));
    await rm(actual, { recursive: true, force: true });
  }
});

test('tar integrity verification rejects installed upstream bundle drift', async () => {
  await mkdir(resolve('TestResults'), { recursive: true });
  const base = await realpath(resolve('TestResults'));
  const directory = await mkdtemp(join(base, 'tar-proof-'));
  const entry = 'node_modules/tar-upstream/dist/commonjs/index.min.js';
  try {
    for (const path of [
      'tools/vendor/tar-stream-compat',
      'tools/vendor/tar-stream-compat-8.2.3.tgz',
      'node_modules/tar',
      'node_modules/tar-upstream/package.json',
      'node_modules/tar-upstream/dist/commonjs/package.json',
      'node_modules/pacote/lib/fetcher.js',
      'node_modules/pacote/lib/dir.js',
      'node_modules/node-gyp/lib/install.js',
      entry,
    ]) {
      const target = join(directory, path);
      await mkdir(dirname(target), { recursive: true });
      await cp(resolve(path), target, { recursive: true });
    }
    const proof = await verifyTarStreamArtifact(directory);
    await verifyInstalledTarStream(proof);
    const scope = join(directory, dirname(entry), 'package.json');
    const original = await readFile(scope);
    await writeFile(scope, '{"type":"module"}');
    await assert.rejects(verifyInstalledTarStream(proof), /Installed upstream tar drift: .*commonjs\/package.json/);
    await writeFile(scope, original);
    await appendFile(join(directory, entry), '\n');
    await assert.rejects(verifyInstalledTarStream(proof), /Installed upstream tar drift/);
  } finally {
    const actual = await realpath(directory);
    assert.ok(actual.startsWith(base + sep) && basename(actual).startsWith('tar-proof-'));
    await rm(actual, { recursive: true, force: true });
  }
});

test('Angular and webpack-dev-server resolve fixed proxy middleware on their existing major versions', () => {
  const require = createRequire(import.meta.url);
  for (const [consumer, version] of [
    ['@angular-devkit/build-angular', '3.0.11'],
    ['webpack-dev-server', '2.0.12'],
  ]) {
    const resolveFor = createRequire(require.resolve(consumer + '/package.json'));
    assert.equal(resolveFor('http-proxy-middleware/package.json').version, version);
    assert.equal(typeof resolveFor('http-proxy-middleware').createProxyMiddleware, 'function');
  }
});

test('the installed WebSocket consumers exchange an ordinary message over loopback', {
  timeout: 15_000,
}, async () => {
  const require = createRequire(import.meta.url);
  for (const consumer of ['faye-websocket', 'sockjs']) {
    const resolveFor = createRequire(require.resolve(consumer + '/package.json'));
    assert.equal(resolveFor('websocket-driver/package.json').version, '0.8.3');
  }
  const resolveForWebpack = createRequire(require.resolve('webpack-dev-server/package.json'));
  assert.equal(resolveForWebpack('ws/package.json').version, '8.23.0');
  const Client = resolveForWebpack('ws');
  const Faye = require('faye-websocket');
  const server = createServer();
  server.on('upgrade', (request, socket, head) => {
    const websocket = new Faye(request, socket, head);
    websocket.on('message', ({ data }) => websocket.send(data));
  });
  let client;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    client = new Client(`ws://127.0.0.1:${server.address().port}`);
    const signal = AbortSignal.timeout(5000);
    await once(client, 'open', { signal });
    const message = once(client, 'message', { signal });
    client.send('fictional compatibility marker');
    const [received] = await message;
    assert.equal(received.toString(), 'fictional compatibility marker');
  } finally {
    client?.terminate();
    await new Promise((done) => server.close(done));
  }
});

test('Angular CLI SDK retains tool registration and calls over a fictional in-memory connection', {
  timeout: 15_000,
}, async () => {
  const require = createRequire(import.meta.url);
  const cli = createRequire(require.resolve('@angular/cli/package.json'));
  const { McpServer } = cli('@modelcontextprotocol/sdk/server/mcp.js');
  const { Client } = cli('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = cli('@modelcontextprotocol/sdk/inMemory.js');
  const server = new McpServer({ name: 'fictional-server', version: '1.0.0' });
  const client = new Client({ name: 'fictional-client', version: '1.0.0' });
  server.registerTool('fictional_marker', { description: 'Local compatibility marker' }, async () => ({
    content: [{ type: 'text', text: 'fictional-sdk-marker' }],
  }));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const tools = await client.listTools();
    assert.deepEqual(
      tools.tools.map((tool) => tool.name),
      ['fictional_marker'],
    );
    const result = await client.callTool({ name: 'fictional_marker', arguments: {} });
    assert.equal(result.content[0].text, 'fictional-sdk-marker');
  } finally {
    await client.close();
    await server.close();
  }
});

test('Angular CLI SDK refuses redirects without forwarding a fictional custom header or POST body', {
  timeout: 15_000,
}, async () => {
  const require = createRequire(import.meta.url);
  const cli = createRequire(require.resolve('@angular/cli/package.json'));
  const { StreamableHTTPClientTransport } = cli('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const requests = [];
  let forwarded = 0;
  const destination = createServer((request, response) => {
    forwarded++;
    request.resume();
    response.writeHead(202).end();
  });
  const origin = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ body, key: request.headers['x-fictional-key'] });
    if (request.url === '/redirect') {
      response.writeHead(307, { Location: `http://127.0.0.1:${destination.address().port}/other` }).end();
    } else {
      response.writeHead(202).end();
    }
  });
  const transports = [];
  try {
    for (const server of [destination, origin]) {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
    }
    const message = { jsonrpc: '2.0', method: 'notifications/fictional', params: { text: 'fictional-body' } };
    for (const path of ['/direct', '/redirect']) {
      const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${origin.address().port}${path}`), {
        requestInit: { headers: { 'X-Fictional-Key': 'fictional-key' } },
        fetch: (url, init) =>
          fetch(url, { ...init, signal: AbortSignal.any([init.signal, AbortSignal.timeout(5000)]) }),
      });
      transports.push(transport);
      await transport.start();
      if (path === '/direct') await transport.send(message);
      else await assert.rejects(transport.send(message));
    }
    assert.equal(forwarded, 0);
    assert.deepEqual(requests, [
      { body: JSON.stringify(message), key: 'fictional-key' },
      { body: JSON.stringify(message), key: 'fictional-key' },
    ]);
  } finally {
    for (const transport of transports) await transport.close();
    for (const server of [origin, destination]) {
      if (server.listening)
        await new Promise((done) => {
          server.close(done);
          server.closeAllConnections();
        });
    }
  }
});

test('Angular builder Vite serves a fictional ES module through its retained dev-server API', {
  timeout: 30_000,
}, async () => {
  const require = createRequire(import.meta.url);
  const builder = createRequire(require.resolve('@angular/build/package.json'));
  const { createServer: createViteServer } = await import(pathToFileURL(builder.resolve('vite')).href);
  await mkdir(resolve('TestResults'), { recursive: true });
  const base = await realpath(resolve('TestResults'));
  const temporary = await mkdtemp(join(base, 'dependency-vite-'));
  let server;
  try {
    await writeFile(join(temporary, 'entry.js'), 'export const marker = "fictional-vite-marker";\n');
    server = await createViteServer({
      root: temporary,
      configFile: false,
      envFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    await server.listen();
    const response = await fetch(`http://127.0.0.1:${server.httpServer.address().port}/entry.js`, {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /fictional-vite-marker/);
  } finally {
    if (server) await server.close();
    const actual = await realpath(temporary);
    assert.ok(actual.startsWith(base + sep) && basename(actual).startsWith('dependency-vite-'));
    await rm(actual, { recursive: true, force: true });
  }
});

for (const [name, headers, sensitiveHeaders] of [
  ['object credential headers', { Authorization: 'fictional-auth', Cookie: 'fictional-cookie' }, []],
  [
    'cross-realm custom credential headers',
    { 'X-Fictional-Private': 'fictional-cross-realm' },
    runInNewContext('["X-Fictional-Private"]'),
  ],
  ['array credential headers', ['Authorization', 'fictional-auth', 'Cookie', 'fictional-cookie'], []],
  [
    'custom credential headers with regex characters',
    { 'X-Private^Token': 'fictional-one', 'X-Private|Token': 'fictional-two' },
    ['X-Private^Token', 'X-Private|Token'],
  ],
]) {
  test(`Nx redirect consumer strips ${name} across hosts and preserves them on the same host`, {
    timeout: 15_000,
  }, async () => {
    const require = createRequire(import.meta.url);
    const nx = createRequire(require.resolve('nx/package.json'));
    const transport = nx('follow-redirects').http;
    const seen = [];
    const destination = createServer((request, response) => {
      seen.push(request.headers);
      response.end('fictional-destination');
    });
    const origin = createServer((request, response) => {
      if (request.url === '/same-destination') {
        seen.push(request.headers);
        response.end('fictional-destination');
      } else {
        seen.push(request.headers);
        response.writeHead(302, {
          Location:
            request.url === '/same'
              ? '/same-destination'
              : `http://127.0.0.1:${destination.address().port}/destination`,
        });
        response.end();
      }
    });
    try {
      for (const server of [destination, origin]) {
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
      }
      const protectedNames = Array.isArray(headers)
        ? headers.filter((_, index) => index % 2 === 0)
        : Object.keys(headers);
      for (const sameHost of [false, true]) {
        seen.length = 0;
        const requestHeaders = Array.isArray(headers)
          ? [...headers, 'Host', `localhost:${origin.address().port}`, 'X-Safe', 'fictional-public']
          : { ...headers, 'X-Safe': 'fictional-public' };
        const body = await new Promise((done, reject) => {
          const request = transport.get(
            {
              hostname: 'localhost',
              port: origin.address().port,
              family: 4,
              path: sameHost ? '/same' : '/cross',
              headers: requestHeaders,
              sensitiveHeaders,
              signal: AbortSignal.timeout(5000),
            },
            (response) => {
              let text = '';
              response.setEncoding('utf8');
              response.on('data', (chunk) => {
                text += chunk;
              });
              response.on('end', () => done(text));
              response.on('error', reject);
            },
          );
          request.on('error', reject);
        });
        assert.equal(body, 'fictional-destination');
        assert.equal(seen.length, 2);
        assert.equal(seen[1]['x-safe'], 'fictional-public');
        for (const header of protectedNames) {
          const key = header.toLowerCase();
          assert.ok(seen[0][key], `origin received ${key}`);
          assert.equal(seen[1][key], sameHost ? seen[0][key] : undefined, `${key}, sameHost=${sameHost}`);
        }
      }
    } finally {
      for (const server of [origin, destination]) {
        if (server.listening) {
          await new Promise((done) => {
            server.close(done);
            server.closeAllConnections();
          });
        }
      }
    }
  });
}

test('Storybook production HTML keeps its content and minifies with the maintained package', async () => {
  const require = createRequire(import.meta.url);
  const storybook = createRequire(require.resolve('@storybook/builder-webpack5'));
  const webpack = storybook('webpack');
  const HtmlWebpackPlugin = storybook('html-webpack-plugin');
  const compiler = webpack({
    mode: 'production',
    entry: {},
    plugins: [
      new HtmlWebpackPlugin({
        templateContent: `<!doctype html><html><head><!--remove--><style type="text/css">p { color: red }</style></head>
          <body><p>Trips    weekend</p><script type="text/javascript" src="/demo.js"></script>
          <script type="application/json">{"ok":true}</script></body></html>`,
      }),
    ],
  });
  // Inspect the actual generated HTML without writing build output.
  compiler.hooks.shouldEmit.tap('InspectHtml', () => false);
  try {
    const stats = await new Promise((resolve, reject) =>
      compiler.run((error, result) => (error ? reject(error) : resolve(result))),
    );
    assert.equal(stats.hasErrors(), false, stats.toString('errors-only'));
    const html = stats.compilation.getAsset('index.html').source.source().toString();
    assert.match(html, /<p>Trips weekend<\/p>/);
    assert.match(html, /<style>p \{ color: red \}<\/style>/);
    assert.match(html, /<script src="\/demo.js"><\/script>/);
    assert.match(html, /<script type="application\/json">\{"ok":true\}<\/script>/);
    assert.doesNotMatch(html, /<!--remove-->/);
  } finally {
    await new Promise((resolve, reject) => compiler.close((error) => (error ? reject(error) : resolve())));
  }
});

test('Storybook resolves patched middleware and its retained Webpack API serves an asset', {
  timeout: 30_000,
}, async () => {
  const require = createRequire(import.meta.url);
  const storybook = createRequire(require.resolve('@storybook/builder-webpack5'));
  const middlewareFactory = storybook('webpack-dev-middleware');
  for (const consumer of ['@angular-devkit/build-angular', '@storybook/builder-webpack5', 'webpack-dev-server']) {
    const importer = createRequire(require.resolve(consumer + '/package.json'));
    assert.equal(importer('webpack-dev-middleware/package.json').version, '7.4.6', consumer);
  }
  const webpack = require('webpack');
  const express = require('express');
  await mkdir(resolve('TestResults'), { recursive: true });
  const base = await realpath(resolve('TestResults'));
  const temporary = await mkdtemp(join(base, 'dependency-compat-'));
  let compiler, middleware, server;
  try {
    const entry = join(temporary, 'entry.js');
    await writeFile(entry, 'console.log("dependency-compatibility-marker");\n');
    compiler = webpack({
      mode: 'development',
      devtool: false,
      entry,
      output: { path: join(temporary, 'output'), filename: 'main.js', publicPath: '/assets' },
    });
    // Same options and callback used by the retained Storybook builder.
    middleware = middlewareFactory(compiler, { publicPath: '/assets', writeToDisk: true, stats: 'errors-only' });
    const stats = await new Promise((done) => middleware.waitUntilValid(done));
    assert.equal(stats.hasErrors(), false, stats.toString('errors-only'));
    const app = express();
    app.use(middleware);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const response = await fetch(`http://127.0.0.1:${server.address().port}/assets/main.js`, {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /dependency-compatibility-marker/);
  } finally {
    if (server)
      await new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      });
    if (middleware) await new Promise((done) => middleware.close(done));
    if (compiler) await new Promise((done) => compiler.close(done));
    const actual = await realpath(temporary);
    assert.ok(actual.startsWith(base + sep) && basename(actual).startsWith('dependency-compat-'));
    await rm(actual, { recursive: true, force: true });
  }
});

test('pinned deepmerge is excluded from first-party lint while maintained source remains checked', async () => {
  const require = createRequire(import.meta.url);
  const { ESLint } = require('eslint');
  const lint = new ESLint({ cwd: process.cwd() });
  for (const file of ['tools/vendor/deepmerge-4.3.1/index.js', 'tools/vendor/deepmerge-4.3.1/index.d.ts'])
    assert.equal(await lint.isPathIgnored(resolve(file)), true, file);
  for (const file of ['apps/web/src/main.ts', 'tools/security/deepmerge.test.mjs'])
    assert.equal(await lint.isPathIgnored(resolve(file)), false, file);
});

test('Nx infers maintained lint targets without creating a lint task for the pinned deepmerge artifact', async () => {
  const require = createRequire(import.meta.url);
  const { createProjectGraphAsync } = require('@nx/devkit');
  const graph = await createProjectGraphAsync({ exitOnError: false });
  assert.equal(graph.nodes.deepmerge?.data.targets?.lint, undefined);
  for (const name of ['web', 'ui-kit']) assert.ok(graph.nodes[name]?.data.targets?.lint, name);
});
