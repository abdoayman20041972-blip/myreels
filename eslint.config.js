const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'node_modules/*', '.expo/*'],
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
