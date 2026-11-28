// Flat ESLint config. Lint covers correctness only — formatting stays with
// the existing house style (no stylistic rules, no Prettier reformat).
//
// Environments:
//   electron/  — main + preload: Node CJS runtime (plus Electron APIs)
//   src/       — renderer: browser ESM (app:// pages, no build step)
//   shared/    — consumed by BOTH processes: browser + node globals
//   test/      — Node only (drives Electron for e2e via child process)

const js = require('@eslint/js');
const globals = require('globals');

const noUnused = ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }];

module.exports = [
  js.configs.recommended,

  // ---------- shared: both processes (ESM) ----------
  {
    files: ['shared/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: { 'no-unused-vars': noUnused, 'no-redeclare': 'off' },
  },

  // ---------- electron main + preload (CJS) ----------
  {
    files: ['electron/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.browser },
    },
    rules: { 'no-unused-vars': noUnused },
  },

  // ---------- renderer (ESM, browser) ----------
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      'no-unused-vars': noUnused,
      // renderer reads window.tv (contextBridge) and window.__TV_TEST__
      'no-restricted-globals': ['error', 'process', 'require', 'module'],
    },
  },

  // ---------- tests / build scripts (CJS + ESM) ----------
  {
    files: ['test/**/*.cjs', 'test/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: { 'no-unused-vars': noUnused, 'no-redeclare': 'off' },
  },
  {
    files: ['test/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },

  // ---------- generated / asset tooling output ----------
  {
    ignores: ['node_modules/**', 'dist/**', 'release/**', 'test-output/**', 'docs/**'],
  },
];
