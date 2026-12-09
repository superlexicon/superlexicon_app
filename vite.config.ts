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
 * On the development and preview servers only: `/app/<slug>` and any `/<name>.html` that is
 * not one of the app's own documents are served by `app.html`, as the client's
 * `slxUniversalAppHostPlugin` does. In the built app every route with a file name is a real
 * file, so no rewrite exists there.
 */
function appHostRewrite() {
  const physical = new Set(['/index.html', '/apps.html', '/app.html']);
  const attach = (server: { middlewares: { use: Function } }) => {
    server.middlewares.use((req: { url?: string }, _res: unknown, next: () => void) => {
      const url = req.url || '';
      const queryAt = url.indexOf('?');
      const cleanPath = queryAt < 0 ? url : url.slice(0, queryAt);
      const query = queryAt < 0 ? '' : url.slice(queryAt);
      if (
        /^\/app\/[a-z0-9_-]+\/?$/i.test(cleanPath) ||
        (/^\/[a-z0-9_-]+\.html$/i.test(cleanPath) && !physical.has(cleanPath.toLowerCase()))
      ) {
        req.url = '/app.html' + query;
      }
      next();
    });
  };
  return {
    name: 'slx-mobile-app-host',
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
    name: 'slx-mobile-bundle-bytes',
    configureServer: (server: { middlewares: { use: Function } }) => attach(server, publicDir),
    configurePreviewServer: (server: { middlewares: { use: Function } }) => attach(server, outDir),
  };
}

export default defineConfig({
  plugins: [appHostRewrite(), bundleBytesAsStored()],
  publicDir,
  // The address the shell loads in dev-server mode (`build.devUrl` of src-tauri/tauri.conf.json).
  server: { port: 1420, strictPort: true },
  // The dev tools set these at build time (SLX_NETWORK, SLX_LOCAL_HOST, SLX_DIAGNOSTICS);
  // they are read as `import.meta.env.SLX_…`. Vite exposes no other variable of the shell.
  envPrefix: 'SLX_',
  // The client's code reads this compile-time constant; the client defines it too.
  define: {
    __SLX_HAS_SLIDES__: JSON.stringify(false),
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
