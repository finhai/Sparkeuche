import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'sparkueche/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
