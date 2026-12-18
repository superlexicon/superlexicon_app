import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
// The files copied from the client by stage-client-assets.mjs, and the result of the build.
const publicDir = resolve(rootDir, 'public');
const outDir = resolve(rootDir, 'dist');
// The SDK is a nested submodule. It is not an npm dependency: these four rules resolve
// `@superlexicon/sdk…` to its sources, in the same order as the client's own vite.config.js.
const sdkSrc = resolve(rootDir, 'client/packages/sdk/src');

/**
 * What the Settings screen says of this build (`__SLX_BUILD__`): the version of the app, and the
 * commit each submodule is at. Both submodules are read here, as everywhere, and never written.
 */
function buildFacts() {
  const commitOf = (dir: string) => {
    try {
      return execFileSync('git', ['-C', resolve(rootDir, dir), 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    } catch {
      return 'unknown';
    }
  };
  const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8')) as { version?: string };
  const cargo = readFileSync(resolve(rootDir, 'src-tauri/Cargo.toml'), 'utf8');
  return {
    app: String(pkg.version ?? 'unknown'),
    client: commitOf('client'),
    sdk: commitOf('client/packages/sdk'),
    tauri: /^tauri\s*=\s*\{[^}]*version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? 'unknown',
  };
}
// The host stubs that gen-host-stubs.mjs writes from the catalog.
const hostsDir = resolve(rootDir, '.generated/hosts');

function sdkAlias(find: RegExp, replacement: string) {
  return { find, replacement };
}

/** Every document of the app: the two written by hand, and the generated host stubs. */
function htmlInputs(): Record<string, string> {
  const inputs: Record<string, string> = {
    main: resolve(rootDir, 'index.html'),
    app: resolve(rootDir, 'app.html'),
  };
  if (existsSync(hostsDir)) {
    for (const name of readdirSync(hostsDir)) {
      if (name.endsWith('.html')) inputs[`stub-${name.slice(0, -5)}`] = resolve(hostsDir, name);
    }
  }
  return inputs;
}

/**
 * On the development and preview servers only:
 *  - `/app/<slug>` and `/settings` are answered with the store document, as the shell answers
 *    them in the built app (TD-004_spec.md, the URL contract and F22): the store document sends
 *    the browser on to the host document, or shows its Settings screen;
 *  - any other `/<name>.html` that is not one of the app's own documents is served by
 *    `app.html`, as on the client's own server (`slxUniversalAppHostPlugin`). In the built app
 *    every route with a file name is a real file, so no rewrite exists there.
 */
function appHostRewrite() {
  const physical = new Set(['/index.html', '/apps.html', '/app.html']);
  const attach = (server: { middlewares: { use: Function } }) => {
    server.middlewares.use((req: { url?: string }, _res: unknown, next: () => void) => {
      const url = req.url || '';
      const queryAt = url.indexOf('?');
      const cleanPath = queryAt < 0 ? url : url.slice(0, queryAt);
      const query = queryAt < 0 ? '' : url.slice(queryAt);
      if (/^\/(?:app\/[a-z0-9_-]+|settings)\/?$/i.test(cleanPath)) {
        req.url = '/index.html' + query;
      } else if (/^\/[a-z0-9_-]+\.html$/i.test(cleanPath) && !physical.has(cleanPath.toLowerCase())) {
        req.url = '/app.html' + query;
      }
      next();
    });
  };
  return {
    name: 'slx-app-host',
    configureServer: attach,
    configurePreviewServer: attach,
  };
}

/**
 * On the development and preview servers only: a bundle is delivered as stored.
 *
 * App bundles are gzip files whose address ends in `.html.gz`, and the SDK verifies one by
 * the hash of the stored bytes. The servers' static file handler reads that ending as "a
 * compressed copy of an HTML document": it answers with `Content-Encoding: gzip`, the
 * browser decompresses the body, and the SDK hashes the wrong bytes. So that every bundle
 * fails verification, bundles are answered here first, as `application/gzip`. The built app
 * has no server of its own: its files are embedded in the shell.
 */
function bundleBytesAsStored() {
  const attach = (server: { middlewares: { use: Function } }, dir: string) => {
    const bundles = join(dir, 'app-bundles');
    server.middlewares.use((req: { method?: string; url?: string }, res: ServerResponse, next: () => void) => {
      const file = /^\/app-bundles\/([a-z0-9_-]+\.html\.gz)$/.exec((req.url ?? '').split('?')[0])?.[1];
      // Everything else, and a bundle that is not there, goes on to the servers' own handlers.
      if (!file || (req.method !== 'GET' && req.method !== 'HEAD') || !existsSync(join(bundles, file))) return next();
      const bytes = readFileSync(join(bundles, file));
      res.writeHead(200, {
        'Content-Type': 'application/gzip',
        'Content-Length': bytes.length,
        // A bundle under test changes with every build: the browser must ask for it again.
        'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    });
  };
  return {
    name: 'slx-app-bundle-bytes',
    configureServer: (server: { middlewares: { use: Function } }) => attach(server, publicDir),
    configurePreviewServer: (server: { middlewares: { use: Function } }) => attach(server, outDir),
  };
}

/**
 * On the preview server only: the content security policy of the shell, as a browser can get it.
 *
 * The shell puts the policy of src-tauri/tauri.conf.json on every document it serves
 * (TD-004_spec.md, D18). A desktop browser has no shell, so the preview server writes the same
 * text into a <meta> tag of each document it serves. The policy is read from that one file, so
 * the browser checks the app against exactly what the shell will enforce. (The shell also adds
 * the address of its isolation frame to the policy; a browser has no such frame.)
 */
function policyAsMetaOnPreview() {
  const attach = (server: { middlewares: { use: Function } }) => {
    server.middlewares.use((req: { method?: string; url?: string; headers: { accept?: string } }, res: ServerResponse, next: () => void) => {
      // A document asked for by a page or a person, not a file read by code.
      if (req.method !== 'GET' || !(req.headers.accept ?? '').includes('text/html')) return next();
      // Read at each request: the policy may have changed since the server began.
      const conf = JSON.parse(readFileSync(resolve(rootDir, 'src-tauri/tauri.conf.json'), 'utf8')) as { app?: { security?: { csp?: string } } };
      const policy = conf.app?.security?.csp ?? '';
      if (!policy) return next();
      const cleanPath = decodeURIComponent((req.url ?? '').split('?')[0]);
      // The addresses the shell answers with a document: `/`, `/settings` (rewritten above), `/<name>.html`.
      const named = cleanPath.toLowerCase().endsWith('.html') ? cleanPath.slice(1) : existsSync(join(outDir, `${cleanPath.slice(1)}.html`)) ? `${cleanPath.slice(1)}.html` : 'index.html';
      const file = join(outDir, named);
      if (!existsSync(file)) return next();
      const html = readFileSync(file, 'utf8').replace(/<head([^>]*)>/i, `<head$1>\n    <meta http-equiv="Content-Security-Policy" content="${policy.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" />`);
      if (!html.includes('http-equiv="Content-Security-Policy"')) return next();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html), 'Cache-Control': 'no-cache' });
      res.end(html);
    });
  };
  return { name: 'slx-app-policy-on-preview', configurePreviewServer: attach };
}

export default defineConfig({
  plugins: [appHostRewrite(), bundleBytesAsStored(), policyAsMetaOnPreview()],
  publicDir,
  // The address the shell loads in dev-server mode (`build.devUrl` of src-tauri/tauri.conf.json).
  server: { port: 1420, strictPort: true },
  // The dev tools set these at build time (SLX_NETWORK, SLX_BUILD_TYPE, SLX_LOCAL_HOST,
  // SLX_DIAGNOSTICS); they are read as `import.meta.env.SLX_…`. Vite exposes no other variable
  // of the shell.
  envPrefix: 'SLX_',
  // The client's code reads this compile-time constant; the client defines it too.
  define: {
    __SLX_HAS_SLIDES__: JSON.stringify(false),
    __SLX_BUILD__: JSON.stringify(buildFacts()),
  },
  resolve: {
    alias: [
      sdkAlias(/^@superlexicon\/sdk\/(.+\.css)$/, resolve(sdkSrc, '$1')),
      sdkAlias(/^@superlexicon\/sdk\/ui$/, resolve(sdkSrc, 'ui/index.js')),
      sdkAlias(/^@superlexicon\/sdk\/(.+)$/, resolve(sdkSrc, '$1.js')),
      sdkAlias(/^@superlexicon\/sdk$/, resolve(sdkSrc, 'index.js')),
    ],
  },
  build: {
    outDir,
    // The SDK is one large module (about 600 kB minified); its size is tracked as risk R10.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: htmlInputs(),
    },
  },
});
