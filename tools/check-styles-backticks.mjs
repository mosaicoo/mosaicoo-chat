#!/usr/bin/env node
/**
 * GUARD-RAIL: crase dentro de `styles: ...` ou `template: ...`.
 *
 * Os componentes desta lib escrevem CSS e HTML em template literals. Uma
 * crase dentro de um comentário ali ENCERRA a string, e o compilador
 * responde com uma cascata de erros de TypeScript sem relação com a causa
 * — "',' expected", "Decorator argument must be literal" — em linhas
 * distantes do problema.
 *
 * Roda antes dos testes (npm test) porque é onde o custo aparece cedo.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'projects');

function arquivosTs(dir) {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivosTs(caminho);
    return nome.endsWith('.ts') && !nome.endsWith('.spec.ts') ? [caminho] : [];
  });
}

/** Linhas com crase entre a abertura de `styles:` e o fim do literal. */
export function crasesNoBlocoDeEstilos(conteudo) {
  const linhas = conteudo.split(/\r?\n/);
  const achados = [];
  let dentro = false;
  for (const [indice, linha] of linhas.entries()) {
    if (!dentro) {
      // vale para styles: E template: — os dois são template literais, e
      // uma crase em comentário encerra qualquer um deles
      if (/\b(styles|template):\s*\[?\s*`/.test(linha)) dentro = true;
      continue;
    }
    if (/^\s*`\s*[,)\]]*\s*$/.test(linha)) {
      dentro = false;
      continue;
    }
    if (linha.includes('`')) achados.push(indice + 1);
  }
  return achados;
}

// auto-teste: um guard-rail que não pega o caso é decoração
const RUIM = ['  styles: `', '    /* olha a `crase` */', '  `,'].join('\n');
const RUIM_TPL = ['  template: `', '    <!-- olha a `crase` -->', '  `,'].join('\n');
if (crasesNoBlocoDeEstilos(RUIM).length !== 1 || crasesNoBlocoDeEstilos(RUIM_TPL).length !== 1) {
  console.error('check-styles-backticks: o próprio detector está quebrado.');
  process.exit(2);
}

const culpados = arquivosTs(RAIZ)
  .map((caminho) => ({ caminho, linhas: crasesNoBlocoDeEstilos(readFileSync(caminho, 'utf8')) }))
  .filter((arquivo) => arquivo.linhas.length > 0);

if (culpados.length) {
  console.error('\nCrase DENTRO de styles: ou template: — isso encerra o template literal:\n');
  for (const { caminho, linhas } of culpados) {
    console.error(`  ${relative(process.cwd(), caminho)}  (linha${linhas.length > 1 ? 's' : ''} ${linhas.join(', ')})`);
  }
  console.error('\nTire as crases do comentário CSS e rode de novo.\n');
  process.exit(1);
}

console.log('ok check-styles-backticks: nenhum template literal com crase.');
