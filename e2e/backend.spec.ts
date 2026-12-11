import { expect, Page, test } from '@playwright/test';

/**
 * O caminho de PRODUÇÃO inteiro, sem dublê:
 *
 *   REST real → SQLite → gateway do servidor → canal WS → delta →
 *   bindTransport → engine → bolha na tela
 *
 * Os outros specs rodam em memória (determinísticos e rápidos); estes
 * apontam o playground para `tools/dev-server` via `?backend=1`. O servidor
 * usa banco efêmero por execução e o provedor de IA `canned`, então o texto
 * da resposta é previsível.
 */
const BACKEND = 'http://localhost:4751';
const APP = `/?backend=${encodeURIComponent(BACKEND)}`;

const paneTitled = (page: Page, title: string) =>
  page.locator('.mch-pane').filter({
    has: page.locator('.mch-pane-title', { hasText: title }),
  });

/**
 * Hidratação vinda do servidor (o motor nasce vazio nesse modo). NÃO se
 * afere a QUANTIDADE de conversas: o banco é compartilhado com o site de
 * atendimento (support.spec), que cria conversas novas — contar o seed
 * seria testar o estado do banco, não a hidratação.
 */
const hidratado = async (page: Page) => {
  await expect(
    page.locator('aside .mch-item', { hasText: 'Grupo · Central de Conversas' }),
  ).toBeVisible({ timeout: 10_000 });
};

/* O produto abre em UMA conversa; estes fluxos leem PAINEL POR TÍTULO, que
   é do workspace. Toda carga (inclusive reload e segunda aba) liga o modo. */
const workspace = async (page: Page) => {
  await page.getByRole('button', { name: 'Várias conversas' }).click();
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await page.goto(APP);
  await hidratado(page);
  await workspace(page);
});

test('back-end: o histórico vem do servidor, não do seed do browser', async ({ page }) => {
  await expect(page.locator('.shell-header')).toContainText(BACKEND);
  await expect(page.locator('.shell-header')).toContainText('gateway do servidor');
  const pane = paneTitled(page, 'Grupo · Central de Conversas');
  await expect(pane.locator('mos-chat-message')).toHaveCount(4);
});

test('back-end: mensagem enviada PERSISTE e sobrevive ao reload', async ({ page }) => {
  const pane = paneTitled(page, 'Grupo · Central de Conversas');
  const texto = `persistida-${Date.now()}`;
  await pane.locator('textarea').fill(texto);
  await pane.locator('textarea').press('Enter');
  await expect(pane.locator('mos-chat-message').last()).toContainText(texto);

  await page.reload();
  await hidratado(page);
  await workspace(page);
  await expect(
    paneTitled(page, 'Grupo · Central de Conversas').locator('mos-chat-message').last(),
  ).toContainText(texto);
});

test('back-end: resposta da IA chega em STREAMING pelo canal (delta real)', async ({
  page,
}) => {
  await page.locator('.mch-item', { hasText: 'Assistente Mosaicoo' }).click();
  const pane = paneTitled(page, 'Assistente Mosaicoo');

  await pane.locator('textarea').fill('quem produz a resposta?');
  await pane.locator('textarea').press('Enter');

  const bolha = pane.locator('mos-chat-message').last();
  // o shell chega vazio e CRESCE: prova que são fatias, não um POST único
  await expect(bolha).toContainText('Recebi sua mensagem', { timeout: 10_000 });
  const parcial = (await bolha.textContent()) ?? '';
  await expect(bolha).toContainText('deltas do canal', { timeout: 10_000 });
  const completo = (await bolha.textContent()) ?? '';
  expect(completo.length).toBeGreaterThan(parcial.length);
});

test('back-end: busca consulta o índice do servidor', async ({ page }) => {
  const pane = paneTitled(page, 'Grupo · Central de Conversas');
  await pane.locator('textarea').fill('achado pelo indice do servidor');
  await pane.locator('textarea').press('Enter');
  await expect(pane.locator('mos-chat-message').last()).toContainText('achado pelo indice');

  await page.locator('input[type="search"]').fill('indice do servidor');
  const resultados = page.locator('aside .mch-item');
  await expect(resultados).toHaveCount(1, { timeout: 10_000 });
  await expect(resultados.first()).toContainText('achado pelo indice do servidor');
});

/**
 * Mensagem enviada com a conversa FECHADA do outro lado vira aviso; apagada
 * antes da leitura, o aviso sai (é chamada para ação) e a lápide fica na
 * conversa, que é onde o rastro pertence.
 */
test('back-end: apagar antes da leitura remove o aviso do outro lado', async ({ browser }) => {
  const lucas = await browser.newPage();
  const rafael = await browser.newPage();
  await lucas.addInitScript(() => localStorage.clear());
  await rafael.addInitScript(() => localStorage.clear());
  await lucas.goto(APP);
  await rafael.goto(`${APP}&user=rafael`);
  await hidratado(lucas);
  await hidratado(rafael);
  await workspace(lucas);
  await workspace(rafael);

  // Lucas abre a DM e envia; do lado do Rafael a DM está FECHADA
  await lucas.locator('.mch-item', { hasText: 'Rafael Moreira' }).click();
  const dm = paneTitled(lucas, 'Rafael Moreira');
  const texto = `apagar-${Date.now()}`;
  await dm.locator('textarea').fill(texto);
  await dm.locator('textarea').press('Enter');

  // o aviso aparece no sino do Rafael
  const sino = rafael.locator('.mch-bell-badge');
  await expect(sino).toHaveText('1', { timeout: 10_000 });

  // Lucas se arrepende e apaga
  const bolha = dm.locator('.mch-row').last();
  await bolha.hover();
  await bolha.getByTitle('Opções da mensagem').click();
  await bolha.getByRole('menuitem', { name: 'Apagar' }).click();
  await bolha.getByRole('menuitem', { name: 'Apagar' }).click(); // confirma
  await expect(dm.locator('mos-chat-message').last()).toContainText('Mensagem apagada');

  // o aviso SOME do sino do Rafael e a lápide fica na conversa dele
  await expect(sino).toHaveCount(0, { timeout: 10_000 });
  // e a lista não conta lápide como não-lida
  await expect(
    rafael.locator('.mch-item', { hasText: 'Lucas Andrade' }).locator('.mch-badge'),
  ).toHaveCount(0);
  await rafael.locator('.mch-item', { hasText: 'Lucas Andrade' }).click();
  await expect(
    paneTitled(rafael, 'Lucas Andrade').locator('mos-chat-message').last(),
  ).toContainText('Mensagem apagada');

  await lucas.close();
  await rafael.close();
});

/**
 * Recibo de leitura (docs/backend-contract.md): sem ele o contador só zerava na sessão
 * e o servidor nunca sabia. O efeito visível para o AUTOR é o ✓✓ — que só
 * acende porque o recibo virou evento `read` no canal.
 */
test('back-end: quando o outro lê, a minha bolha vira ✓✓', async ({ browser }) => {
  const lucas = await browser.newPage();
  const rafael = await browser.newPage();
  await lucas.addInitScript(() => localStorage.clear());
  await rafael.addInitScript(() => localStorage.clear());
  await lucas.goto(APP);
  await rafael.goto(`${APP}&user=rafael`);
  await hidratado(lucas);
  await hidratado(rafael);
  await workspace(lucas);
  await workspace(rafael);

  // Lucas escreve na DM; do lado dele a bolha nasce com ✓ (entregue)
  await lucas.locator('.mch-item', { hasText: 'Rafael Moreira' }).click();
  const dm = paneTitled(lucas, 'Rafael Moreira');
  const texto = `recibo-${Date.now()}`;
  await dm.locator('textarea').fill(texto);
  await dm.locator('textarea').press('Enter');
  const bolha = dm.locator('.mch-row', { hasText: texto });
  await expect(bolha.locator('.mch-ticks')).toHaveText('✓');

  // Rafael ABRE a conversa: o painel marca como lida e o recibo sobe
  await rafael.locator('.mch-item', { hasText: 'Lucas Andrade' }).click();
  await expect(
    paneTitled(rafael, 'Lucas Andrade').locator('mos-chat-message').last(),
  ).toContainText(texto);

  // ...e o ✓✓ acende do lado do Lucas, sem ele tocar em nada
  await expect(bolha.locator('.mch-ticks')).toHaveText('✓✓', { timeout: 10_000 });

  await lucas.close();
  await rafael.close();
});

test('back-end: anexo sobe por multipart e volta com URL do servidor', async ({ page }) => {
  const pane = paneTitled(page, 'Grupo · Central de Conversas');
  await pane.locator('input[type="file"]').setInputFiles({
    name: 'nota-e2e.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('conteudo do anexo e2e'),
  });
  await expect(pane.locator('.mch-pending')).toContainText('nota-e2e.txt');

  await pane.locator('textarea').fill('segue o anexo');
  await pane.locator('textarea').press('Enter');

  const link = pane.locator('mos-chat-message').last().locator('a[href*="/files/"]');
  await expect(link).toHaveAttribute('href', new RegExp(`^${BACKEND}/files/`));
});
