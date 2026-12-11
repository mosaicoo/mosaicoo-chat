// @ts-check
const { defineConfig } = require('eslint/config');
const rootConfig = require('../../eslint.config.js');

module.exports = defineConfig([
  ...rootConfig,
  {
    files: ['**/*.ts'],
    rules: {
      // Public components use the `mos-chat-` prefix; internal ones use `mch-`.
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: ['mos', 'mch'], style: 'kebab-case' },
      ],
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: ['mos', 'mch'], style: 'camelCase' },
      ],
    },
  },
]);
