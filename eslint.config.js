import tseslint from 'typescript-eslint';

// Rules 3 and 4 that protect the submodules (TD-003_spec.md, the rules the scaffold follows):
//  - from client/, only the storefront and the host runtime may be imported, and only
//    by relative path into the client's own sources;
//  - the SDK is imported only as `@superlexicon/sdk` or `@superlexicon/sdk/<subpath>`,
//    never through a relative path into its folder.
//
// Each is a pattern on the import's path, which must match the whole path. The rule's own
// folder patterns are not used: they cannot leave single files out of a folder (a negated
// pattern after `**/client/**` does not free the file).
const RESTRICTED = [
  {
    regex: '^(?!.*\\/client\\/src\\/(?:embedded-app-directory|app-host-boot|app-host-runtime)\\.js$)(?:.*\\/)?client\\/',
    message: 'Only embedded-app-directory.js, app-host-boot.js and app-host-runtime.js may be imported from client/.',
  },
  {
    regex: '(?:.*\\/)?packages\\/sdk\\/',
    message: 'Import the SDK as @superlexicon/sdk or @superlexicon/sdk/<subpath>, never by a path into its folder.',
  },
];

// The same, for `import('…')`, which the rule of ESLint does not look at. The host document
// takes the client's host boot module that way (src/host/host-entry.ts).
const restrictedDynamicImports = {
  meta: { type: 'problem', schema: false, messages: { restricted: '{{message}}' } },
  create(context) {
    return {
      ImportExpression(node) {
        if (node.source.type !== 'Literal' || typeof node.source.value !== 'string') return;
        const source = node.source.value.trim();
        const hit = RESTRICTED.find(({ regex }) => new RegExp(regex, 'iu').test(source));
        if (hit) context.report({ node, messageId: 'restricted', data: { message: hit.message } });
      },
    };
  },
};

// The two submodules are never linted or touched: they are used as they are.
export default tseslint.config(
  {
    ignores: ['client/**', 'dist/**', 'public/**', '.generated/**', '.local/**', 'src-tauri/**', 'node_modules/**'],
  },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    plugins: { 'slx-imports': { rules: { 'no-restricted-dynamic-imports': restrictedDynamicImports } } },
    rules: {
      'no-restricted-imports': ['error', { patterns: RESTRICTED.map(({ regex, message }) => ({ regex, message })) }],
      'slx-imports/no-restricted-dynamic-imports': 'error',
    },
  },
);
