import { expect, Locator, Page, test } from '@playwright/test';

/**
 * Fluxos reais no browser (o que jsdom não prova): hover das ações,
 * rolagem/destaque, BroadcastChannel, foco e tema. Cada teste parte de
 * storage limpo — o layout do workspace persiste em localStorage e vazaria
 * entre testes.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/');
  // no celular o segmented nem existe (multi é desligado de verdade),
  // e é exatamente isso que o bloco "celular" testa
  const seg = page.getByRole('button', { name: 'Várias conversas' });
  if (await seg.count()) await seg.click();
});

/* A tela abre em UMA conversa: o beforeEach acima liga o multi porque estes
   fluxos são de workspace — painéis lado a lado. O padrão tem teste
   próprio, logo abaixo. */
test('o produto abre em UMA conversa, sem grade', async ({ page }) => {
  await page.goto('/'); // sem o multi do beforeEach
  await expect(page.locator('.mch-pane')).toHaveCount(0);
  await expect(page.locator('mos-chat-conversation-panel')).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Uma conversa' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

const firstPane = (page: Page) => page.locator('.mch-pane').first();
const composer = (pane: Locator) => pane.locator('textarea');
/** Painel pelo TÍTULO da barra (hasText no pane inteiro casaria também com
 * autores de mensagens de outros painéis). */
const paneTitled = (page: Page, title: string) =>
  page.locator('.mch-pane').filter({
    has: page.locator('.mch-pane-title', { hasText: title }),
  });

async function send(pane: Locator, text: string) {
  await composer(pane).fill(text);
  await composer(pane).press('Enter');
}

test('carga: lista de conversas e painel do grupo com histórico', async ({ page }) => {
  await expect(page.locator('.mch-item')).toHaveCount(6);
  await expect(firstPane(page).locator('.mch-pane-title')).toContainText(
    'Grupo · Central de Conversas',
  );
  await expect(firstPane(page).locator('mos-chat-message')).toHaveCount(5);
});

test('enviar: a mensagem entra otimista e confirma com ✓', async ({ page }) => {
  const pane = firstPane(page);
  await send(pane, 'mensagem do E2E');
  const last = pane.locator('mos-chat-message').last();
  await expect(last).toContainText('mensagem do E2E');
  await expect(last.locator('.mch-ticks')).toHaveText('✓');
});

test('responder: contexto no composer e citação na bolha enviada', async ({ page }) => {
  const pane = firstPane(page);
  const firstRow = pane.locator('.mch-row').first();
  await firstRow.hover();
  // as ações vivem no menu da seta
  await firstRow.getByTitle('Opções da mensagem').click();
  await firstRow.getByRole('menuitem', { name: 'Responder' }).click();
  await expect(pane.locator('.mch-context')).toContainText('Respondendo Rafael Moreira');

  await send(pane, 'respondendo pelo E2E');
  const last = pane.locator('mos-chat-message').last();
  await expect(last.locator('.mch-quote')).toContainText('Boa tarde');
  await expect(pane.locator('.mch-context')).toHaveCount(0); // contexto limpo
});

test('menção: @ sugere participante e a bolha destaca', async ({ page }) => {
  const pane = firstPane(page);
  await composer(pane).fill('olha isso @Be');
  await expect(pane.locator('.mch-suggestions button')).toHaveText(['@Beatriz Nunes (Coordenadora)']);
  await pane.locator('.mch-suggestions button').click();
  await composer(pane).press('Enter');

  const last = pane.locator('mos-chat-message').last();
  await expect(last.locator('.mch-mention')).toHaveText('@Beatriz Nunes (Coordenadora)');
});

test('busca na lista: seção Mensagens e destaque ao clicar no resultado', async ({ page }) => {
  const box = page.locator('aside .mch-list-search input');
  await box.fill('pesquisa');
  await expect(page.locator('aside .mch-section')).toHaveText(['Mensagens']);

  await page.locator('aside .mch-item', { hasText: 'campo de pesquisa' }).click();
  await expect(page.locator('.mch-row-highlight')).toBeVisible();
  await expect(page.locator('.mch-row-highlight')).toContainText('campo de pesquisa');
});

test('fixar: botão do painel acende o indicador na linha de baixo da lista', async ({ page }) => {
  await firstPane(page).getByTitle('Fixar no topo').click();
  const item = page.locator('.mch-item').first();
  await expect(item.locator('.mch-item-bottom .mch-item-pin')).toBeVisible();
  await expect(firstPane(page).getByTitle('Desafixar do topo')).toBeVisible();
});

test('workspace: lista abre painel novo; aumentar e fechar funcionam', async ({ page }) => {
  await page.locator('.mch-item', { hasText: 'Rafael Moreira' }).click();
  await expect(page.locator('.mch-pane')).toHaveCount(2);

  const dmPane = paneTitled(page, 'Rafael Moreira');
  await dmPane.getByTitle('Aumentar').click();
  await expect(dmPane).toHaveClass(/mch-size-l/);

  await dmPane.getByTitle('Fechar').click();
  await expect(page.locator('.mch-pane')).toHaveCount(1);
});

test('sino do topbar: aviso pendente abre a conversa e destaca a mensagem', async ({ page }) => {
  // o DM não está aberto → a mensagem remota vira aviso
  await page.getByRole('button', { name: 'Simular remota' }).click();
  await expect(page.locator('.mch-bell-badge')).toHaveText('1');

  await page.locator('.mch-bell').click();
  const aviso = page.locator('.mch-notif-item');
  await expect(aviso).toContainText('Rafael Moreira');
  await aviso.click();

  await expect(paneTitled(page, 'Rafael Moreira')).toBeVisible();
  await expect(page.locator('.mch-row-highlight')).toContainText('Mensagem remota');
  await expect(page.locator('.mch-bell-badge')).toHaveCount(0); // sino zerou
});

test('assistente (F9): a resposta chega em STREAMING na conversa ai', async ({ page }) => {
  await page.locator('.mch-item', { hasText: 'Assistente Mosaicoo' }).click();
  const aiPane = paneTitled(page, 'Assistente Mosaicoo');
  await composer(aiPane).fill('Como funciona o streaming?');
  await composer(aiPane).press('Enter');

  const last = aiPane.locator('mos-chat-message').last();
  await expect(last).toContainText('assistente de demonstração', { timeout: 10_000 });
  await expect(last).toContainText('gateway LLM do host', { timeout: 10_000 });
});

test('resumo (F9): ✨ do painel gera o resumo da conversa', async ({ page }) => {
  await firstPane(page).getByTitle('Resumir conversa').click();
  await expect(firstPane(page).locator('.mch-summary-text')).toContainText(
    'resumo de demonstração',
    { timeout: 5_000 },
  );
  await expect(firstPane(page).locator('.mch-summary-text')).toContainText('5 mensagens');
});

test('tema: alternar aplica o dark na raiz e nas superfícies', async ({ page }) => {
  await page.getByRole('button', { name: /^Tema:/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(23, 20, 31)');
});

test('workspace: UMA conversa ocupa tudo e some com os tamanhos', async ({ page }) => {
  const pane = firstPane(page);
  await expect(page.locator('.mch-pane')).toHaveCount(1);

  // sem com quem dividir espaço, tamanho não existe
  await expect(pane.getByTitle('Aumentar')).toHaveCount(0);
  await expect(pane.getByTitle('Diminuir')).toHaveCount(0);
  await expect(pane.getByTitle('Fechar')).toHaveCount(1);

  // e ele preenche a largura da grade
  const grade = await page.locator('.mch-grid').boundingBox();
  const painel = await pane.boundingBox();
  expect(painel!.width).toBeGreaterThan(grade!.width * 0.95);

  // com dois, os controles voltam
  await page.locator('.mch-item', { hasText: 'Rafael Moreira' }).click();
  await expect(page.locator('.mch-pane')).toHaveCount(2);
  await expect(firstPane(page).getByTitle('Aumentar')).toHaveCount(1);
});

test('participantes: lista, papel do dono e adicionar pelo host', async ({ page }) => {
  const pane = firstPane(page);
  await pane.getByTitle('Opções da conversa').click();
  await page.getByRole('menuitem', { name: 'Participantes' }).click();

  await expect(pane.locator('.mch-person')).toHaveCount(3);
  await expect(pane.locator('.mch-person').first()).toContainText('Lucas Andrade');

  // sou dono: mudo o papel dos OUTROS (2 seletores), nunca o meu
  await expect(pane.locator('.mch-person-role')).toHaveCount(2);

  // sem `addParticipant` do host, a TELA abre o seletor dela, alimentado
  // pelo mesmo diretório de usuários do "novo grupo"
  await pane.locator('.mch-person-add').click();
  // o seletor só oferece quem NÃO está na conversa
  await expect(page.locator('.mch-pick-person')).toHaveCount(1);
  await page.locator('.mch-pick-person').click();
  await expect(pane.locator('.mch-person')).toHaveCount(4);
});

test('carga: a janela segura o DOM e "anteriores" não faz a tela saltar', async ({ page }) => {
  await page.goto('/?bulk=1000'); // recarrega: o modo volta ao padrão
  await page.getByRole('button', { name: 'Várias conversas' }).click();
  const pane = firstPane(page);
  // 1.004 mensagens no motor, 200 no DOM
  await expect(pane.locator('mos-chat-message')).toHaveCount(200);

  const antes = await page.evaluate(() => {
    const scroll = document.querySelector('.mch-scroll') as HTMLElement;
    scroll.scrollTop = 0;
    const linha = scroll.querySelector('.mch-row[data-message-id]') as HTMLElement;
    return { id: linha.getAttribute('data-message-id'), topo: linha.getBoundingClientRect().top };
  });

  await pane.locator('.mch-older').click();
  await expect(pane.locator('mos-chat-message')).toHaveCount(400);

  // a mensagem que a pessoa estava lendo continua onde estava
  const depois = await page.evaluate(
    (id) =>
      (
        document.querySelector(`.mch-row[data-message-id="${id}"]`) as HTMLElement
      ).getBoundingClientRect().top,
    antes.id,
  );
  expect(Math.abs(depois - antes.topo)).toBeLessThan(4);
});

/* O teto de 8.192 é do SERVIDOR (400 acima disso). O caminho realista de
   estourar é COLAR — ninguém digita 8 mil caracteres —, e `fill` é
   exatamente esse caminho: dispara `input`, não `keydown`. */
test('texto acima do teto avisa e NÃO envia (o texto continua lá)', async ({ page }) => {
  const pane = firstPane(page);
  const box = composer(pane);

  await box.fill('a'.repeat(7500)); // reta final: contador, sem bloqueio
  await expect(pane.locator('.mch-limit')).toHaveText('7500/8192');
  await expect(pane.locator('.mch-limit.mch-over')).toHaveCount(0);

  const antes = await pane.locator('mos-chat-message').count();
  await box.fill('a'.repeat(8200));
  await expect(pane.locator('.mch-limit.mch-over')).toContainText('8.192');
  await box.press('Enter');

  await expect(pane.locator('mos-chat-message')).toHaveCount(antes); // nada foi
  await expect(box).toHaveValue('a'.repeat(8200)); // e nada se perdeu
});

test('imagem: clicar amplia, as setas andam e o Esc fecha', async ({ page }) => {
  const pane = firstPane(page);
  await pane.locator('.mch-att-image-btn').first().click();

  const viewer = page.locator('.mch-viewer');
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('.mch-viewer-name')).toHaveText('planta.png');
  await expect(viewer.locator('.mch-viewer-count')).toHaveText('1 de 2');

  // o visualizador cobre o painel inteiro (é ali que ele vive)
  const caixaViewer = await viewer.boundingBox();
  const caixaPainel = await pane.locator('mos-chat-conversation-panel').boundingBox();
  expect(Math.round(caixaViewer!.width)).toBe(Math.round(caixaPainel!.width));

  await page.keyboard.press('ArrowRight');
  await expect(viewer.locator('.mch-viewer-name')).toHaveText('patio.webp');

  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});

/*
 * O menu da mensagem é fixo e se ajusta à janela: perto do fim da conversa
 * ou numa bolha estreita, um menu absoluto sairia recortado pelo overflow.
 * jsdom não faz layout, então isto SÓ pode ser provado aqui.
 */
test('menu da mensagem se ajusta e nunca sai da janela', async ({ page }) => {
  const pane = firstPane(page);
  const linhas = pane.locator('.mch-row');
  const total = await linhas.count();

  const abrir = async (indice: number) => {
    const linha = linhas.nth(indice);
    await linha.hover(); // a seta só aparece no hover da linha
    await linha.locator('.mch-msg-more').click();
  };

  const dentroDaJanela = async () => {
    const menu = page.locator('.mch-msg-menu');
    await expect(menu).toBeVisible();
    await expect(menu).toHaveCSS('position', 'fixed'); // escapa do overflow
    const caixa = await menu.boundingBox();
    const janela = page.viewportSize()!;
    expect(caixa!.x).toBeGreaterThanOrEqual(0);
    expect(caixa!.y).toBeGreaterThanOrEqual(0);
    expect(caixa!.x + caixa!.width).toBeLessThanOrEqual(janela.width);
    expect(caixa!.y + caixa!.height).toBeLessThanOrEqual(janela.height);
  };

  // primeira (topo) e última (encostada no composer): os dois extremos
  // que saíam recortados
  for (const indice of [0, total - 1]) {
    await abrir(indice);
    await dentroDaJanela();
    await page.keyboard.press('Escape');
    await expect(page.locator('.mch-msg-menu')).toHaveCount(0);
  }
});

/*
 * O ⋮ da conversa segue a mesma regra: numa janela baixa, com o painel perto
 * do fim da área de rolagem, ele não pode sair recortado.
 */
test('menu ⋮ da conversa não é recortado em janela baixa', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 });
  await page.locator('.mch-item').nth(1).click();
  await page.locator('.mch-item').nth(2).click();
  await expect(page.locator('.mch-pane')).toHaveCount(3);

  // encosta o cabeçalho do último painel no fim da área visível
  await page.evaluate(() => {
    const area = document.querySelector('.mch-main') as HTMLElement;
    const paineis = [...document.querySelectorAll('.mch-pane')];
    const botao = paineis[paineis.length - 1].querySelector(
      '[title="Opções da conversa"]',
    ) as HTMLElement;
    area.scrollTop += botao.getBoundingClientRect().top - area.getBoundingClientRect().bottom + 40;
  });

  const paineis = page.locator('.mch-pane');
  await paineis.last().getByTitle('Opções da conversa').click();

  const menu = page.locator('.mch-conv-menu');
  await expect(menu).toBeVisible();
  const caixa = await menu.boundingBox();
  const janela = page.viewportSize()!;
  expect(caixa!.y).toBeGreaterThanOrEqual(0);
  expect(caixa!.y + caixa!.height).toBeLessThanOrEqual(janela.height);
  expect(caixa!.x + caixa!.width).toBeLessThanOrEqual(janela.width);

  await page.keyboard.press('Escape'); // o foco está no menu, então fecha
  await expect(menu).toHaveCount(0);
});

/*
 * INVARIANTE em janela apertada: seja qual for a mensagem, o menu fica
 * dentro da tela. É aqui que a trava final do cálculo importa — quando a
 * janela é baixa demais para o menu caber embaixo OU em cima da âncora.
 */
test('janela apertada: nenhum menu de mensagem sai da tela', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 460 });
  const pane = firstPane(page);
  const linhas = pane.locator('.mch-row');
  const total = await linhas.count();
  const janela = page.viewportSize()!;

  for (let i = 0; i < total; i++) {
    const linha = linhas.nth(i);
    await linha.hover();
    await linha.locator('.mch-msg-more').click();

    const menu = page.locator('.mch-msg-menu');
    await expect(menu, `menu não abriu na linha ${i}`).toBeVisible();
    const caixa = await menu.boundingBox();
    expect(caixa!.y, `mensagem ${i} abriu acima do topo`).toBeGreaterThanOrEqual(0);
    expect(caixa!.x).toBeGreaterThanOrEqual(0);
    expect(
      caixa!.y + caixa!.height,
      `mensagem ${i} passou do fim da tela`,
    ).toBeLessThanOrEqual(janela.height);

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  }
});

/*
 * Rolar a conversa fecha o menu — ele é fixo e ficaria órfão, longe da
 * mensagem a que pertence.
 *
 * A outra metade da regra (a rolagem do PRÓPRIO clique não pode fechar,
 * porque o evento chega depois dele) é provada pelo teste da janela
 * apertada, onde o clique acontece numa mensagem só meio visível.
 */
test('rolar a conversa fecha o menu da mensagem', async ({ page }) => {
  const pane = firstPane(page);
  const primeira = pane.locator('.mch-row').first();
  await primeira.hover();
  await primeira.locator('.mch-msg-more').click();
  await expect(page.locator('.mch-msg-menu')).toBeVisible();

  await pane.locator('.mch-scroll').evaluate((el) => (el.scrollTop = el.scrollTop + 120));
  await expect(page.locator('.mch-msg-menu')).toHaveCount(0);
});

/*
 * Com vários painéis, escolher na lista uma conversa que está FORA da área
 * visível do workspace tem de trazê-la à vista — e marcar qual é. jsdom não
 * faz layout, então só aqui isso se prova.
 *
 * A rolagem é FORÇADA antes do clique de propósito: sem isso os painéis
 * ficariam no topo e o teste passaria mesmo sem o recurso.
 */
test('multi: escolher na lista destaca o painel e rola até ele', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 520 });

  for (const titulo of ['Rafael Moreira', 'Avisos da Coordenação', 'Financeiro · Operações']) {
    await page.locator('.mch-item', { hasText: titulo }).click();
  }
  await expect(page.locator('.mch-pane')).toHaveCount(4);

  const area = page.locator('.mch-main');
  await area.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const rolagemAntes = await area.evaluate((el) => el.scrollTop);
  expect(rolagemAntes).toBeGreaterThan(0); // a área rola mesmo

  // a primeira conversa está lá em cima, fora de vista
  await page.locator('.mch-item', { hasText: 'Grupo · Central de Conversas' }).click();

  const ativo = page.locator('.mch-pane-active');
  await expect(ativo).toHaveCount(1);
  await expect(ativo.locator('.mch-pane-title')).toContainText('Grupo · Central de Conversas');

  const caixaPainel = await ativo.boundingBox();
  const caixaArea = await area.boundingBox();
  expect(caixaPainel!.y).toBeGreaterThanOrEqual(caixaArea!.y - 1);
  expect(caixaPainel!.y).toBeLessThan(caixaArea!.y + caixaArea!.height);
});

/*
 * O input[type=search] traz um "x" PRÓPRIO do navegador, suprimido para não
 * haver duas formas de cancelar na mesma caixa.
 *
 * Provado pelo COMPORTAMENTO, não por `getComputedStyle` do pseudo-elemento:
 * para pseudo-elementos da UA o Chrome devolve o padrão dele, ignorando o
 * estilo do autor. Com o botão nativo presente, clicar na ponta direita
 * DENTRO do input limparia o campo.
 */
test('busca: só existe UM botão de limpar, o do produto', async ({ page }) => {
  const caixa = page.locator('.mch-list-search');
  const input = caixa.locator('input');
  await input.fill('cart');
  await expect(caixa.locator('button')).toHaveCount(1); // o nosso

  const r = (await input.boundingBox())!;
  await page.mouse.click(r.x + r.width - 6, r.y + r.height / 2);
  await expect(input).toHaveValue('cart'); // não havia x nativo para limpar
});

/*
 * CELULAR. Dois pontos que só existem aqui: o layout mestre-detalhe e o
 * fato de que TOQUE NÃO TEM HOVER — sem isso a seta do menu da mensagem
 * nunca aparecia, e o menu ficava inalcançável no celular.
 */
test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

  test('mestre-detalhe: a lista dá lugar à conversa, e o voltar traz de volta', async ({
    page,
  }) => {
    await expect(page.locator('.mch-item').first()).toBeVisible();
    await expect(page.locator('.mch-seg')).toHaveCount(0); // multi não existe aqui
    await expect(page.locator('.mch-back')).toHaveCount(0);

    await page.locator('.mch-item', { hasText: 'Rafael Moreira' }).click();

    await expect(page.locator('mos-chat-conversation-panel')).toBeVisible();
    await expect(page.locator('.mch-item').first()).toBeHidden(); // lista saiu
    const voltar = page.locator('.mch-back');
    await expect(voltar).toBeVisible();

    await voltar.click();
    await expect(page.locator('.mch-item').first()).toBeVisible();
    await expect(page.locator('.mch-back')).toHaveCount(0);
  });

  test('sem hover: a seta do menu da mensagem fica visível e com alvo de dedo', async ({
    page,
  }) => {
    await page.locator('.mch-item', { hasText: 'Rafael Moreira' }).click();
    const seta = page.locator('.mch-msg-more').first();

    // sem passar o mouse em nada: no toque ela já está lá
    await expect(seta).toBeVisible();
    const caixa = await seta.boundingBox();
    expect(caixa!.width).toBeGreaterThanOrEqual(32);
    expect(caixa!.height).toBeGreaterThanOrEqual(32);

    await seta.click();
    await expect(page.locator('.mch-msg-menu')).toBeVisible();
  });
});

/*
 * Busca dentro da conversa: foco no campo ao abrir e casamento por PARTES,
 * sem caixa e sem acento. O playground não liga a capability de busca no
 * modo memória: tudo aqui é a busca LOCAL.
 */
test('busca na conversa: foco no campo e casamento por partes', async ({ page }) => {
  const pane = firstPane(page);
  await pane.getByTitle('Buscar nesta conversa').click();

  const campo = pane.locator('.mch-search-box input');
  await expect(campo).toBeFocused(); // sem isto, era um clique a mais

  await campo.fill('bo'); // parte de "Boa tarde", em minúscula
  await expect(pane.locator('.mch-search-hit')).toHaveCount(1);
  await expect(pane.locator('.mch-search-hit mark').first()).toHaveText('Bo');

  await campo.fill('HISTORICO'); // caixa alta e SEM acento; a mensagem tem
  await expect(pane.locator('.mch-search-hit mark').first()).toHaveText('histórico');

  // escolher leva de volta à conversa, com a mensagem destacada
  await pane.locator('.mch-search-hit').first().click();
  await expect(pane.locator('.mch-search-box')).toHaveCount(0);
  await expect(pane.locator('.mch-row-highlight')).toHaveCount(1);
});
