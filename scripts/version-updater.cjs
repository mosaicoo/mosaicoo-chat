/**
 * Updater do standard-version para a constante MCH_VERSION (core/version.ts).
 *
 * Precisa ser um MÓDULO referenciado por CAMINHO no .versionrc (não um objeto
 * inline): o standard-version serializa o config e um updater inline perde as
 * funções ("Unable to obtain updater ... updater:{}"). Como módulo, ele é
 * `require`-ado na hora e as funções sobrevivem.
 */
const VERSION_TS = /(MCH_VERSION\s*=\s*['"])([^'"]+)(['"])/;

module.exports.readVersion = function (contents) {
  const m = contents.match(VERSION_TS);
  return m ? m[2] : '0.0.0';
};

module.exports.writeVersion = function (contents, version) {
  return contents.replace(VERSION_TS, `$1${version}$3`);
};
