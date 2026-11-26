const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'node_modules/*', '.expo/*'],
  },
  {
    // Root setup file is not matched by eslint-config-expo's test patterns,
    // so give it the jest globals explicitly.
    files: ['jest.setup.js'],
    languageOptions: { globals: { ...globals.jest } },
  },
  {
    rules: {
      'import/order': 'off',
      // The React Compiler rules below assume pure-compiler components.
      // This app intentionally uses imperative React Native patterns
      // (Animated refs, registry mutation, layout-driven state) that are
      // safe but not compiler-expressible. Downgraded to warnings;
      // documented in DEVIATIONS.md.
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]);
