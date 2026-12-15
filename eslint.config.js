import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '.claude/**',
      // The comparison harness: a separate private project with its own dependencies
      'bench/compare/**',
      'website/**',
      'playwright-report/**',
      'test-results/**',
      // A CommonJS webpack config, which the Dash build tool reads
      'examples/dash/webpack.config.js',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      // CLEAN and the ASCII check match control characters on purpose (2 violations).
      'no-control-regex': 'off',
    },
  },
  {
    files: ['packages/react/**/*.{ts,tsx}', 'apps/demos/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': ['error', { additionalHooks: 'useIsomorphicLayoutEffect' }],
    },
  },
  {
    files: ['**/*.{js,mjs}', 'vitest.config.ts', 'apps/demos/vite.config.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    // The rendering benchmark passes functions to page.evaluate, which run in the browser.
    files: ['bench/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['examples/**/public/**/*.js', 'examples/starters/**/src/*.js'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    rules: {
      // A leading underscore marks a value that is unused on purpose.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  prettier
);
