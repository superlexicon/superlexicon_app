import tseslint from 'typescript-eslint';

// The two submodules are never linted or touched: they are used as they are.
export default tseslint.config(
  {
    ignores: ['client/**', 'dist/**', 'public/**', '.generated/**', '.local/**', 'src-tauri/**', 'node_modules/**'],
  },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    rules: {
      // Rules 3 and 4 that protect the submodules (app_scaffolding_plan.md §5):
      //  - from client/, only the storefront and the host runtime may be imported, and only
      //    by relative path into the client's own sources;
      //  - the SDK is imported only as `@superlexicon/sdk` or `@superlexicon/sdk/<subpath>`,
      //    never through a relative path into its folder.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/client/**', '!**/client/src/embedded-app-directory.js', '!**/client/src/app-host-boot.js', '!**/client/src/app-host-runtime.js'],
              message: 'Only embedded-app-directory.js, app-host-boot.js and app-host-runtime.js may be imported from client/.',
            },
            {
              group: ['**/packages/sdk/**'],
              message: 'Import the SDK as @superlexicon/sdk or @superlexicon/sdk/<subpath>, never by a path into its folder.',
            },
          ],
        },
      ],
    },
  },
);
