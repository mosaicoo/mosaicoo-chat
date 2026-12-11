import { expect, test } from '@playwright/test';

/**
 * GRAVAÇÃO DE ÁUDIO — o único caminho da UI que estava sem teste algum: o
 * jsdom não tem `MediaRecorder`, então nada aqui pode ser coberto por
 * unit test. O Chromium roda com microfone sintético
 * (`--use-fake-device-for-media-stream`, ver playwright.config.ts).
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/');
});

test('o navegador do teste tem microfone: getUserMedia entrega um stream', async ({ page }) => {
  const trilhas = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const total = stream.getAudioTracks().length;
    stream.getTracks().forEach((t) => t.stop());
    return total;
  });
  expect(trilhas).toBe(1); // sem isto, todo teste de gravação seria vazio
});

test('MediaRecorder produz dados de áudio de verdade', async ({ page }) => {
  const bytes = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const pedacos: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && pedacos.push(e.data);
    recorder.start(200);
    await new Promise((r) => setTimeout(r, 700));
    const fim = new Promise<void>((r) => (recorder.onstop = () => r()));
    recorder.stop();
    await fim;
    stream.getTracks().forEach((t) => t.stop());
    return new Blob(pedacos).size;
  });
  expect(bytes).toBeGreaterThan(0);
});

/* A tela abre em UMA conversa (padrão do produto): o alvo é o painel
   puro, sem a moldura de grade do workspace. */
const painel = (page: import('@playwright/test').Page) =>
  page.locator('mos-chat-conversation-panel').first();

test('o 🎤 aparece na conversa (capability de upload ligada na demo)', async ({ page }) => {
  await expect(painel(page).getByTitle('Gravar áudio')).toBeVisible();
});

// -- a barra de gravação --------------------------------------------------

/** Grava por um tempinho e devolve a barra. */
async function gravar(page: import('@playwright/test').Page, ms = 1200) {
  const p = painel(page);
  await p.getByTitle('Gravar áudio').click();
  const barra = p.locator('.mch-rec-bar');
  await expect(barra).toBeVisible();
  await page.waitForTimeout(ms);
  return { p, barra };
}

/* O TEXTO é a ferramenta principal: o enviar é sempre o enviar, e o 🎤
   fica com os utensílios. A regra "texto OU áudio" vale no ENVIO — o
   áudio vai sozinho —, não em trocar um botão pelo outro. */
test('o enviar continua sendo enviar, com ou sem texto, e o 🎤 fica ao lado', async ({ page }) => {
  const p = painel(page);
  await expect(p.getByTitle('Gravar áudio')).toBeVisible();
  await expect(p.getByRole('button', { name: 'Enviar' })).toBeVisible();

  await p.locator('textarea').fill('oi');
  await expect(p.getByTitle('Gravar áudio')).toBeVisible(); // não some
  await expect(p.getByRole('button', { name: 'Enviar' })).toBeVisible();
});

test('gravar mostra tempo correndo, e a linha do composer sai de cena', async ({ page }) => {
  const { p, barra } = await gravar(page, 2200);

  await expect(barra.locator('.mch-rec-time')).toContainText(/0:0[1-9]/);
  await expect(p.locator('.mch-composer-row')).toBeHidden();
  await barra.getByTitle('Descartar gravação').click();
  await expect(barra).toHaveCount(0);
});

/* Sem isto o único jeito de desistir era parar e apagar o chip depois. */
test('cancelar descarta: nada é enviado', async ({ page }) => {
  const antes = await painel(page).locator('mos-chat-message').count();
  const { p, barra } = await gravar(page);

  await barra.getByTitle('Descartar gravação').click();
  await expect(barra).toHaveCount(0);
  await expect(p.locator('.mch-composer-row')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await p.locator('mos-chat-message').count()).toBe(antes);
});

test('enviar publica o áudio como mensagem, sozinho', async ({ page }) => {
  const { p, barra } = await gravar(page);
  const antes = await p.locator('mos-chat-message').count();

  await barra.getByRole('button', { name: 'Enviar' }).click();
  await expect(barra).toHaveCount(0);

  const ultima = p.locator('mos-chat-message').last();
  await expect(p.locator('mos-chat-message')).toHaveCount(antes + 1);
  await expect(ultima.locator('audio')).toBeVisible(); // virou áudio tocável
});

/* Pausar não é só parar: serve para CONFERIR antes de mandar. */
test('pausar deixa ouvir o trecho e retomar continua a mesma gravação', async ({ page }) => {
  const { barra } = await gravar(page, 1500);
  const tempo = barra.locator('.mch-rec-time');
  const antesDaPausa = await tempo.textContent();

  await barra.getByTitle('Pausar gravação').click();
  await expect(barra.getByTitle('Ouvir o que foi gravado')).toBeVisible();
  await expect(barra.getByTitle('Continuar gravando')).toBeVisible();
  await expect(barra.locator('.mch-rec-dot.mch-rec-paused')).toBeVisible();

  // pausado, o cronômetro PARA
  await page.waitForTimeout(1500);
  expect(await tempo.textContent()).toBe(antesDaPausa);

  // e dá para ouvir o que já foi gravado
  await barra.getByTitle('Ouvir o que foi gravado').click();
  await expect(barra.getByTitle('Parar a reprodução')).toBeVisible();

  await barra.getByTitle('Continuar gravando').click();
  await expect(barra.getByTitle('Pausar gravação')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await tempo.textContent()).not.toBe(antesDaPausa); // voltou a correr
});

/* A onda falhava em SILÊNCIO: eu a iniciava antes de o canvas existir e
   nada acusava — só a captura de tela mostrou o retângulo vazio. */
test('a onda desenha de verdade (canvas com pixels)', async ({ page }) => {
  const { barra } = await gravar(page, 1500);

  const pintou = await barra.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!;
    const dados = ctx.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < dados.length; i += 4) if (dados[i] > 0) return true; // algum alfa
    return false;
  });

  expect(pintou).toBe(true);
  await barra.getByTitle('Descartar gravação').click();
});

/* Sair da conversa gravando não pode deixar o microfone ligado: o
   navegador seguiria mostrando o indicador de captura. */
test('fechar a conversa durante a gravação desliga o microfone', async ({ page }) => {
  await page.evaluate(() => {
    (window as unknown as { __trilhas: MediaStreamTrack[] }).__trilhas = [];
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await original(c);
      (window as unknown as { __trilhas: MediaStreamTrack[] }).__trilhas.push(
        ...stream.getTracks(),
      );
      return stream;
    };
  });

  // fechar a conversa é ação do WORKSPACE (o painel puro não fecha a si
  // mesmo), então este teste liga o multi para ter o X do painel
  await page.getByRole('button', { name: 'Várias conversas' }).click();
  await gravar(page, 800);
  await page.locator('.mch-pane-tools button[title="Fechar"]').first().click();
  // espera a DESTRUIÇÃO, não um tempo: ler antes dela media o estado errado
  await expect(page.locator('mos-chat-composer')).toHaveCount(0);

  const vivas = await page.evaluate(() =>
    (window as unknown as { __trilhas: MediaStreamTrack[] }).__trilhas.filter(
      (t) => t.readyState === 'live',
    ).length,
  );
  expect(vivas).toBe(0);
});

/* Ao ouvir a prévia, o cursor percorre os traços e o cronômetro acompanha
   o segundo. A comparação é entre o INÍCIO e o FIM da onda no MESMO quadro:
   contar pixels antes/depois mediria a mudança de largura do canvas (os
   botões da barra trocam ao pausar). */
test('ao ouvir a prévia, o cursor percorre a onda e o tempo acompanha', async ({ page }) => {
  const { barra } = await gravar(page, 3000);
  await barra.getByTitle('Pausar gravação').click();
  const tempo = barra.locator('.mch-rec-time');
  const gravado = await tempo.textContent();

  await barra.getByTitle('Ouvir o que foi gravado').click();
  await page.waitForTimeout(700); // ~0,7s de 3s: começo aceso, fim apagado

  const alfa = await barra.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!;
    const maiorAlfa = (x0: number, x1: number) => {
      const d = ctx.getImageData(x0, 0, Math.max(1, x1 - x0), c.height).data;
      let max = 0;
      for (let i = 3; i < d.length; i += 4) max = Math.max(max, d[i]);
      return max;
    };
    return { inicio: maiorAlfa(0, c.width * 0.1), fim: maiorAlfa(c.width * 0.8, c.width) };
  });

  expect(alfa.inicio).toBeGreaterThan(200); // já percorrido: cheio
  expect(alfa.fim).toBeLessThan(150); // ainda por ouvir: apagado
  expect(await tempo.textContent()).not.toBe(gravado); // mostra a ESCUTA

  await barra.getByTitle('Descartar gravação').click();
});

/*
 * TRANSCRIÇÃO (0.21.0) — capability do host. No playground é uma função de
 * demonstração determinística; num host real é o gateway de fala do
 * servidor. O teste prova a CADEIA: gravar → enviar → pedir → ler na bolha.
 */
test('áudio enviado pode ser transcrito e o texto aparece na bolha', async ({ page }) => {
  const { barra } = await gravar(page, 1200);
  await barra.locator('.mch-send').click();

  const bolha = painel(page).locator('mos-chat-message').last();
  await expect(bolha.locator('.mch-att-audio')).toBeVisible();

  await bolha.getByRole('button', { name: 'Transcrever' }).click();
  await expect(bolha.locator('.mch-transcript')).toContainText('galpão');
  // o botão sai de cena quando o texto chega: pedir de novo o mesmo áudio
  // não faz sentido
  await expect(bolha.locator('.mch-transcribe')).toHaveCount(0);
});
