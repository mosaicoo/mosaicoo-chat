/**
 * Gate de saúde de PRÉ-PUBLICAÇÃO: valida o pacote REAL que iria ao npm —
 * estrutura + runtime — antes de qualquer publish. Roda em CI e local
 * (`npm run health-gate`). Exit != 0 = aborta o release.
 *
 * Cobre:
 *  - .map vazando no pacote (deve ser strip);
 *  - exports map apontando arquivos inexistentes;
 *  - FESM quebrado (bundle inutilizável em runtime).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const SH = { shell: true }; // Node novo exige shell p/ spawnar .cmd no Windows
const DIST = resolve('dist/chat');
const fail = (msg) => {
  console.error(`x health-gate: ${msg}`);
  process.exit(1);
};
const ok = (msg) => console.log(`  ok ${msg}`);

if (!existsSync(DIST)) fail('dist/chat não existe — rode `npm run build` antes.');

// 0) o dist é do FONTE ATUAL? ---------------------------------------------------
// O gate não builda: rodado depois de um bump sem rebuild, validaria o pacote
// da versão ANTERIOR. Por isso a primeira checagem compara as versões.
const pkg = JSON.parse(readFileSync(join(DIST, 'package.json'), 'utf8'));
const source = JSON.parse(readFileSync(resolve('projects/chat/package.json'), 'utf8'));
if (pkg.version !== source.version) {
  fail(
    `dist DESATUALIZADO: dist/chat está em ${pkg.version} e o fonte em ` +
      `${source.version} — rode \`npm run build:release\` antes do gate.`,
  );
}
ok(`dist confere com o fonte (v${source.version})`);

// 1) exports map: cada alvo aponta um arquivo existente ------------------------
const expected = ['.', './core', './ui', './adapters'];
for (const key of expected) {
  const entry = pkg.exports?.[key];
  if (!entry) fail(`exports["${key}"] ausente no package.json publicado`);
  for (const target of [entry.types, entry.default].filter(Boolean)) {
    if (!existsSync(join(DIST, target))) fail(`exports["${key}"] -> ${target} não existe`);
  }
}
if (!pkg.exports['./styles/*.css']) fail('exports["./styles/*.css"] ausente');
ok(`exports map resolve os ${expected.length} entry points + styles`);

// 2) empacota como o npm faria e inspeciona o CONTEÚDO real --------------------
// O envelope de `npm pack --json` difere entre versões do npm: o npm 10
// devolve um ARRAY [{files}] e o npm 11 um OBJETO {"<pacote>": {files}}. O
// gate aceita os dois.
const packed = JSON.parse(
  execFileSync(NPM, ['pack', DIST, '--dry-run', '--json'], { encoding: 'utf8', ...SH }),
);
const listing = Array.isArray(packed) ? packed[0] : Object.values(packed ?? {})[0];
if (!Array.isArray(listing?.files)) {
  fail(`formato inesperado de \`npm pack --json\` (npm ${process.env['npm_config_user_agent'] ?? '?'})`);
}
const files = listing.files.map((f) => f.path);
const maps = files.filter((f) => f.endsWith('.map'));
if (maps.length) fail(`.map vazando no pacote (${maps.length}) — devem ser strip`);
ok(`tarball sem .map (${files.length} arquivos)`);
const hasFesm = files.some((f) => f.startsWith('fesm2022/') && f.endsWith('.mjs'));
const hasTypes = files.some((f) => f.endsWith('.d.ts'));
if (!hasFesm) fail('FESM (fesm2022/*.mjs) ausente no pacote');
if (!hasTypes) fail('typings (*.d.ts) ausentes no pacote');
ok('FESM + typings presentes');

// 3) RUNTIME: importa o FESM do core (zero-dep) e exercita o motor -------------
const coreFesm = join(DIST, pkg.exports['./core'].default);
const core = await import(pathToFileURL(coreFesm).href);
if (core.MCH_VERSION !== pkg.version) {
  fail(`MCH_VERSION (${core.MCH_VERSION}) != package.version (${pkg.version})`);
}
if (typeof core.createChat !== 'function') fail('createChat não exportado no runtime');
const engine = core.createChat({
  currentUserId: 'me',
  conversations: [{ id: 'c1', kind: 'dm', participants: [] }],
});
const sent = engine.execute({ type: 'send', conversationId: 'c1', text: 'gate' });
if (!sent.ok) fail(`send não funcionou no runtime (${sent.error})`);
const edited = engine.execute({
  type: 'edit',
  conversationId: 'c1',
  messageId: sent.messageId,
  text: 'gate!',
});
if (!edited.ok || engine.query.messagesOf('c1')[0].text !== 'gate!') {
  fail('edit não funcionou no runtime');
}
ok(`core roda em runtime (v${core.MCH_VERSION}: createChat + send + edit)`);

// 4) o tarball realmente instala e resolve os subpaths -------------------------
const tmp = mkdtempSync(join(tmpdir(), 'mch-gate-'));
try {
  const tgz = execFileSync(NPM, ['pack', DIST, '--pack-destination', tmp], {
    encoding: 'utf8',
    ...SH,
  }).trim();
  execFileSync(NPM, ['init', '-y'], { cwd: tmp, stdio: 'ignore', ...SH });
  execFileSync(NPM, ['install', join(tmp, tgz), 'tslib', '--no-audit', '--no-fund'], {
    cwd: tmp,
    stdio: 'ignore',
    ...SH,
  });
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { MCH_VERSION, createChat } from '@mosaicoo/chat/core';
       import { MemoryChatAdapter, bindAdapter } from '@mosaicoo/chat/adapters';
       const engine = createChat({ currentUserId: 'me', conversations: [{ id: 'c1', kind: 'dm', participants: [] }] });
       const unbind = bindAdapter(engine, new MemoryChatAdapter());
       const sent = engine.execute({ type: 'send', conversationId: 'c1', text: 'gate' });
       await new Promise((r) => setTimeout(r, 0));
       const status = engine.query.messagesOf('c1')[0]?.status;
       unbind();
       if (!sent.ok || status !== 'sent') { console.error('fluxo otimista inesperado: ' + status); process.exit(2); }
       console.log('installed-import-ok ' + MCH_VERSION);`,
    ],
    { cwd: tmp, stdio: 'inherit' },
  );
  ok('tarball instala e os subpaths @mosaicoo/chat/{core,adapters} resolvem');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log('ok health-gate: pacote saudável — liberado para publicar.');
