/**
 * A constant of the web build (vite.config.ts, `__SLX_BUILD__`): the app's version, and the
 * commits of the two submodules it is built from.
 */
declare const __SLX_BUILD__: {
  app: string;
  client: string;
  sdk: string;
  tauri: string;
};
