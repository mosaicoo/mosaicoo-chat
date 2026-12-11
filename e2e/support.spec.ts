import { expect, Page, test } from '@playwright/test';

/**
 * Atendimento e exportação, no caminho real.
 *
 * O site (`/site` do dev-server) é uma página HTML pura: não é Angular, não
 * conhece o motor e só carrega o bundle por `<script type="module">`. A
 * conversa aberta lá cai na fila do playground — mesmo servidor, mesmo
 * banco, identidades diferentes (visitante × atendente).
 */
const BACKEND = 'http://localhost:4751';
const SITE = `${BACKEND}/site`;
const ATENDENTE = `http://localhost:4720/?backend=${encodeURIComponent(BACKEND)}`;

/* O produto abre em UMA conversa; a tela do atendente aqui é lida por
   PAINEL COM TÍTULO (workspace), então cada `goto(ATENDENTE)` liga o modo
   várias conversas logo em seguida. */
const paneTitled = (page: Page, title: string) =>
  page.locator('.mch-pane').filter({
    has: page.locator('.mch-pane-title', { hasText: title }),
  });

/** Cada teste é um visitante NOVO: o id fica no localStorage do site. */
async function abrirSite(page: Page) {
  await page.addInitScript(() => localStorage.clear());
  await page.goto(SITE);
  await expect(page.locator('.mch-widget-launcher')).toBeVisible();
  await page.locator('.mch-widget-launcher').click();
  await expect(page.locator('mos-chat-support-widget textarea')).toBeVisible();
}

test('site de terceiro: o widget sobe por uma linha de script', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await page.goto(SITE);

  // a página não sabe nada de chat: um script, nenhum framework declarado
  const scripts = await page.locator('script[src]').evaluateAll((tags) =>
    tags.map((t) => (t as HTMLScriptElement).getAttribute('src')),
  );
  expect(scripts).toEqual(['/widget/mosaicoo-chat-widget.js']);
  await expect(page.locator('.mch-widget-launcher')).toBeVisible();
});

test('atendimento: visitante fala, atendente responde e a volta chega', async ({
  browser,
}) => {
  const visitante = await browser.newPage();
  const atendente = await browser.newPage();
  await abrirSite(visitante);

  const pergunta = `galpao-${Date.now()}`;
  await visitante.locator('mos-chat-support-widget textarea').fill(pergunta);
  await visitante.locator('mos-chat-support-widget textarea').press('Enter');
  await expect(visitante.locator('mos-chat-support-widget mos-chat-message').last()).toContainText(
    pergunta,
  );

  // a conversa nova aparece na FILA do atendente em tempo real
  await atendente.addInitScript(() => localStorage.clear());
  await atendente.goto(ATENDENTE);
  await atendente.getByRole('button', { name: 'Várias conversas' }).click();
  const naFila = atendente.locator('aside .mch-item', { hasText: 'Atendimento' }).first();
  await expect(naFila).toContainText(pergunta, { timeout: 10_000 });

  await naFila.click();
  const painel = paneTitled(atendente, 'Atendimento').first();
  const resposta = `resposta-${Date.now()}`;
  await painel.locator('textarea').fill(resposta);
  await painel.locator('textarea').press('Enter');

  // ...e volta para o site sem o visitante recarregar nada
  await expect(
    visitante.locator('mos-chat-support-widget mos-chat-message').last(),
  ).toContainText(resposta, { timeout: 10_000 });

  await visitante.close();
  await atendente.close();
});

test('widget fechado: a bolha mostra o contador de não lidas', async ({ browser }) => {
  const visitante = await browser.newPage();
  const atendente = await browser.newPage();
  await abrirSite(visitante);

  const marca = `contador-${Date.now()}`;
  await visitante.locator('mos-chat-support-widget textarea').fill(marca);
  await visitante.locator('mos-chat-support-widget textarea').press('Enter');
  await visitante.locator('.mch-widget-close').click(); // fecha: sem painel, sem topbar

  await atendente.addInitScript(() => localStorage.clear());
  await atendente.goto(ATENDENTE);
  await atendente.getByRole('button', { name: 'Várias conversas' }).click();
  const naFila = atendente.locator('aside .mch-item', { hasText: 'Atendimento' }).first();
  await expect(naFila).toContainText(marca, { timeout: 10_000 });
  await naFila.click();
  const painel = paneTitled(atendente, 'Atendimento').first();
  await painel.locator('textarea').fill('respondendo com o widget fechado');
  await painel.locator('textarea').press('Enter');

  await expect(visitante.locator('.mch-widget-badge')).toHaveText('1', { timeout: 10_000 });

  await visitante.close();
  await atendente.close();
});

test('compliance: exportar traz o histórico COM as lápides', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await page.goto(ATENDENTE);
  await page.getByRole('button', { name: 'Várias conversas' }).click();
  const painel = paneTitled(page, 'Grupo · Central de Conversas');

  const apagada = `sera-apagada-${Date.now()}`;
  await painel.locator('textarea').fill(apagada);
  await painel.locator('textarea').press('Enter');
  // mira a MINHA mensagem pelo texto: o banco é compartilhado e outro teste
  // pode estar escrevendo na mesma conversa em paralelo
  const bolha = painel.locator('.mch-row', { hasText: apagada });
  // ancora no ID antes de apagar: o filtro por TEXTO deixa de casar quando a
  // bolha vira lápide (o texto some — é esse o ponto)
  const id = await bolha.getAttribute('data-message-id');
  await bolha.hover();
  await bolha.getByTitle('Opções da mensagem').click();
  await bolha.getByRole('menuitem', { name: 'Apagar' }).click();
  await bolha.getByRole('menuitem', { name: 'Apagar' }).click(); // confirma
  await expect(painel.locator(`.mch-row[data-message-id="${id}"]`)).toContainText(
    'Mensagem apagada',
  );

  const baixado = page.waitForEvent('download');
  await painel.getByTitle('Opções da conversa').click();
  await page.getByRole('menuitem', { name: /Exportar histórico \(\.md\)/ }).click();

  const arquivo = await baixado;
  expect(arquivo.suggestedFilename()).toBe('c-produto.md');
  const stream = await arquivo.createReadStream();
  const conteudo = (await stream.toArray()).join('');
  // a lápide APARECE — exportação que esconde o apagado não serve p/ auditoria
  expect(conteudo).toContain('mensagem apagada');
  expect(conteudo).toMatch(/apagadas: [1-9]/);
  // e o texto original não volta: foi apagado de verdade
  expect(conteudo).not.toContain(apagada);
});
