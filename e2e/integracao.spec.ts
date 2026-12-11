import { expect, Page, test } from '@playwright/test';

/**
 * CHAT INTEGRADO a outra tela.
 *
 * A "tela operacional" do playground representa OUTRO módulo do sistema
 * (um card, uma tela de operações). Nela não existe nenhum componente de
 * chat montado, e mesmo assim ela:
 *
 *   1. dispara mensagem para o grupo de um setor (comando do motor);
 *   2. abre a conversa da ENTIDADE numa gaveta, dentro da própria tela.
 *
 * Por isso o motor mora no HOST (`core`+`adapters`), não dentro do bundle
 * da UI — senão a tela operacional teria de carregar esse bundle inteiro só
 * para enviar uma linha de texto.
 */
const abrirOperacional = async (page: Page) => {
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/');
  await page.getByLabel('tela operacional (chat integrado)').check();
  await expect(page.locator('.ops-card')).toBeVisible();
};

test('tela operacional dispara para o grupo SEM nenhuma UI de chat montada', async ({
  page,
}) => {
  await abrirOperacional(page);
  // o painel/workspace saiu do ar: só a tela do outro módulo está montada
  await expect(page.locator('mos-chat-conversation-panel')).toHaveCount(0);

  await page.getByRole('button', { name: 'Avisar o Financeiro' }).click();

  // ainda sem UI de chat — o envio é comando, não interface
  await expect(page.locator('mos-chat-conversation-panel')).toHaveCount(0);
  await expect(page.locator('.ops-flash')).toContainText('Enviado ao grupo');

  // e a mensagem está lá: voltando ao chat, a lista mostra a prévia.
  // (a tela do chat inteira sai do ar no modo operacional — por isso o
  // retorno é parte da prova, não um detalhe do teste)
  await page.getByLabel('tela operacional (chat integrado)').uncheck();
  await expect(
    page.locator('.mch-aside .mch-item', { hasText: 'Financeiro · Operações' }),
  ).toContainText('Proposta #482 travada no desconto');
});

test('card abre a conversa da ENTIDADE numa gaveta, com o histórico dela', async ({
  page,
}) => {
  await abrirOperacional(page);
  await page.getByRole('button', { name: 'Falar sobre este cartão' }).click();

  const gaveta = page.locator('.ops-drawer');
  await expect(gaveta.locator('.mch-header h2')).toContainText('Cartão · Proposta #482');
  // encontra a thread EXISTENTE do cartão (id derivado do entityRef),
  // em vez de criar outra
  await expect(gaveta.locator('mos-chat-message')).toHaveCount(1);
  await expect(gaveta.locator('mos-chat-message')).toContainText('travado no financeiro');

  // e conversa de verdade ali dentro, sem sair da tela operacional
  await gaveta.locator('textarea').fill('vou verificar com a Beatriz');
  await gaveta.locator('textarea').press('Enter');
  await expect(gaveta.locator('mos-chat-message').last()).toContainText(
    'vou verificar com a Beatriz',
  );
});

test('abrir o mesmo card duas vezes não cria uma segunda conversa', async ({ page }) => {
  await abrirOperacional(page);
  const antes = await page.locator('aside .mch-item').count();

  await page.getByRole('button', { name: 'Falar sobre este cartão' }).click();
  await expect(page.locator('.ops-drawer')).toBeVisible();
  await page.locator('.ops-drawer-bar button').click();
  await page.getByRole('button', { name: 'Falar sobre este cartão' }).click();
  await expect(page.locator('.ops-drawer')).toBeVisible();

  // id derivado do entityRef = idempotente, sem endpoint novo
  await expect(page.locator('aside .mch-item')).toHaveCount(antes);
});

/*
 * O painel avulso adiciona participante sozinho: basta o DIRETÓRIO (a mesma
 * capability da tela cheia) e o seletor é o da lib.
 */
test('gaveta: com o diretório, o painel adiciona participante sozinho', async ({ page }) => {
  await abrirOperacional(page);
  await page.getByRole('button', { name: 'Falar sobre este cartão' }).click();

  const painel = page.locator('.ops-drawer mos-chat-conversation-panel');
  await painel.getByTitle('Opções da conversa').click();
  await page.getByRole('menuitem', { name: 'Participantes' }).click();
  await expect(painel.locator('.mch-person')).toHaveCount(2);

  await painel.locator('.mch-person-add').click();
  // o seletor é FIXO na janela: dentro da gaveta ele sairia cortado
  await expect(page.locator('.mch-picker')).toBeVisible();
  // nem eu nem quem já está na conversa aparecem
  await expect(page.locator('.mch-pick-person')).toHaveCount(2);

  await page.locator('.mch-pick-person').first().click();
  await expect(page.locator('.mch-picker')).toHaveCount(0);
  await expect(painel.locator('.mch-person')).toHaveCount(3);
});
