/**
 * standard-version — versionamento semântico por conventional commits.
 *
 * A versão publicável mora em projects/chat/package.json (NÃO na raiz, que
 * é `private`). O bump propaga para a constante de runtime MCH_VERSION pelo
 * updater, nunca à mão — assim MCH_VERSION == versão do pacote.
 *
 * O updater da constante é um MÓDULO por caminho (scripts/version-updater.cjs)
 * — updater inline é serializado e perde as funções (aviso "Unable to obtain
 * updater").
 */
module.exports = {
  // fonte da verdade da versão + arquivos que recebem o bump
  packageFiles: [{ filename: 'projects/chat/package.json', type: 'json' }],
  bumpFiles: [
    { filename: 'projects/chat/package.json', type: 'json' },
    {
      filename: 'projects/chat/core/src/lib/version.ts',
      updater: 'scripts/version-updater.cjs',
    },
  ],
  types: [
    { type: 'feat', section: 'Features' },
    { type: 'fix', section: 'Bug Fixes' },
    { type: 'perf', section: 'Performance' },
    { type: 'refactor', section: 'Refactoring' },
    { type: 'docs', hidden: true },
    { type: 'test', hidden: true },
    { type: 'chore', hidden: true },
  ],
};
