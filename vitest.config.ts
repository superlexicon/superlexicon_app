import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

/**
 * The unit tests (TD-004_spec.md, D29): the app's own code that needs no page, each beside its
 * module, and the scripts of the web build.
 *
 * The config of the build is kept as it is, for the two constants it defines and for the rules
 * that resolve the SDK; the tests run in Node, without a page.
 */
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
      // One file after another: refuse-lan-validators.ts wraps fetch and WebSocket of the process that imports it, as it does in a document.
      fileParallelism: false,
    },
  }),
);
