import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

/**
 * The end-to-end tests (TD-004_spec.md, D29): the web build, served as the app's preview server
 * serves it, in WebKit and in Chromium, at the two sizes of the window of the app. Each test
 * reads what the checks of the app say on the page (src/boot/diagnostics.ts and the two walks),
 * so that a run fails by itself where a line says FAILED.
 *
 * The tests need the chain for the app with its data, as the tools of TD-001 and TD-002 make it
 * (`to_do/TD-002_spec.md`): the build is given the catalog and the deployments data of that
 * chain, and GET installs from the node. The build is made here, before the server starts.
 */

const root = fileURLToPath(new URL('.', import.meta.url));

/** The folder of the tools, next to the app's repository unless SLX_TOOLS_DIR says otherwise. */
const tools = process.env.SLX_TOOLS_DIR ?? resolve(root, '..', 'superlexicon_tools', 'superlexicon_app');
const catalog = resolve(tools, 'hps_app_bundles');
const deployments = resolve(tools, 'local-deployments.json');
for (const [what, file] of [
  ['the catalog of the local chain', catalog],
  ['the deployments data of the local chain', deployments],
] as const) {
  if (!existsSync(file)) {
    throw new Error(
      `The end-to-end tests need ${what} at ${file}, which the tools of TD-001 and TD-002 make ` +
        '(superlexicon_tools/superlexicon_app). Set SLX_TOOLS_DIR when the tools are elsewhere.',
    );
  }
}

/** The port of the preview server of the tests. Not the one a person uses (4173). */
const port = 4180;
const sizes = [
  { width: 1280, height: 800 },
  { width: 800, height: 600 },
];

export default defineConfig({
  testDir: './e2e',
  // One browser after another: the walk presses GET on one local node.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    ...sizes.flatMap((viewport) => [
      { name: `webkit-${viewport.width}`, use: { ...devices['Desktop Safari'], viewport } },
      { name: `chromium-${viewport.width}`, use: { ...devices['Desktop Chrome'], viewport } },
    ]),
  ],
  webServer: {
    // Vite 8 lets one preview server run for a project; a person may have one open for the same
    // build (on 4173), so the lock is bypassed: this one only reads dist/, on its own port.
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${port}/`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { SLX_LOCAL_OVERLAY: catalog, SLX_LOCAL_DEPLOYMENTS: deployments },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
