import js from '@eslint/js';
import globals from 'globals';
import revinyl from './tools/eslint/noSqlInterpolation.js';

export default [
  { ignores: ['node_modules/', 'client/dist/', 'coverage/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
    },
  },
  {
    files: ['server/**/*.js', '*.config.js', 'client/vite.config.js', 'tools/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  // Part 9: no values pasted into SQL (tools/eslint/noSqlInterpolation.js).
  {
    files: ['server/**/*.js'],
    plugins: { revinyl },
    rules: { 'revinyl/no-sql-interpolation': 'error' },
  },
  { files: ['client/src/**/*.js'], languageOptions: { globals: globals.browser } },
  {
    files: ['shared/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
];
