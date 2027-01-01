import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/.storage/**',
      '**/dist/**',
      '**/.next/**',
      '**/.cloudflare/**',
      '**/.vinext/**',
      '**/node_modules/**',
      '**/generated/**',
      '**/.pgdata/**',
      '**/next-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': ['warn', { allow: ['warn', 'error', 'log'] }],
    },
  },
  // Plain Node scripts (CLI helpers, smoke tests).
  {
    files: ['**/*.mjs', '**/*.cjs', 'scripts/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  // The PWA service worker runs in a worker scope, not a page or Node.
  { files: ['**/public/sw.js'], languageOptions: { globals: globals.serviceworker } },
);
