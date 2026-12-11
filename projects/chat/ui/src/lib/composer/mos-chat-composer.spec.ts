import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { DEFAULT_MAX_TEXT_CHARS, MosChatComposer } from './mos-chat-composer';

async function render(inputs?: Record<string, unknown>) {
  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({ imports: [MosChatComposer] }).compileComponents();
  const fixture = TestBed.createComponent(MosChatComposer);
  for (const [key, value] of Object.entries(inputs ?? {})) {
    fixture.componentRef.setInput(key, value);
  }
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const box = el.querySelector<HTMLTextAreaElement>('textarea')!;
  return { fixture, el, box };
}

const CANDIDATES = [
  { id: 'ana', name: 'Ana Prado' },
  { id: 'bea', name: 'Beatriz' },
];

function typeInto(box: HTMLTextAreaElement, value: string) {
  box.value = value;
  box.selectionStart = box.selectionEnd = value.length;
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('MosChatComposer — F6', () => {
  it('📎 e 🎤 só aparecem com as capabilities ligadas (jsdom sem MediaRecorder oculta o 🎤)', async () => {
    const { el } = await render();
    expect(el.querySelector('[title="Anexar arquivo"]')).toBeNull();

    const { el: withAttach } = await render({ canAttach: true, canRecord: true });
    expect(withAttach.querySelector('[title="Anexar arquivo"]')).toBeTruthy();
    expect(withAttach.querySelector('[title="Gravar áudio"]')).toBeNull(); // sem MediaRecorder
  });

  it('digitar @ sugere participantes filtrando pelo nome', async () => {
    const { fixture, el, box } = await render({ mentionCandidates: CANDIDATES });
    typeInto(box, 'oi @a');
    fixture.detectChanges();
    const options = [...el.querySelectorAll('.mch-suggestions button')];
    expect(options.map((o) => o.textContent?.trim())).toEqual(['@Ana Prado']);

    typeInto(box, 'oi @');
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-suggestions button')).toHaveLength(2);

    typeInto(box, 'sem arroba');
    fixture.detectChanges();
    expect(el.querySelector('.mch-suggestions')).toBeNull();
  });

  it('escolher sugestão insere @Nome; Enter com sugestões abertas NÃO envia', async () => {
    const { fixture, el, box } = await render({ mentionCandidates: CANDIDATES });
    const submitted = vi.fn();
    fixture.componentInstance.submitted.subscribe(submitted);

    typeInto(box, 'oi @an');
    fixture.detectChanges();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(submitted).not.toHaveBeenCalled(); // Enter escolheu, não enviou
    expect(box.value).toBe('oi @Ana Prado ');
    expect(el.querySelector('.mch-suggestions')).toBeNull();

    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(submitted).toHaveBeenCalledWith('oi @Ana Prado');
  });

  it('sem texto só envia com allowEmpty (anexos pendentes no painel)', async () => {
    const { fixture, box } = await render();
    const submitted = vi.fn();
    fixture.componentInstance.submitted.subscribe(submitted);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(submitted).not.toHaveBeenCalled();

    fixture.componentRef.setInput('allowEmpty', true);
    fixture.detectChanges();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(submitted).toHaveBeenCalledWith('');
  });
});

/*
 * TETO DE TEXTO (8.192): recusar no cliente devolve o texto ao autor com o
 * motivo, em vez de o texto sumir num erro do servidor.
 */
describe('MosChatComposer — teto de texto', () => {
  const enviarPor = (box: HTMLTextAreaElement) =>
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

  it('acima do teto NÃO envia, avisa o motivo e PRESERVA o texto', async () => {
    const { fixture, el, box } = await render({ maxTextChars: 20 });
    const submitted = vi.fn();
    fixture.componentInstance.submitted.subscribe(submitted);

    const longo = 'x'.repeat(21);
    typeInto(box, longo);
    fixture.detectChanges();

    enviarPor(box);
    expect(submitted).not.toHaveBeenCalled();
    expect(el.querySelector('.mch-limit.mch-over')?.textContent).toContain('20');
    // quem escreveu demais corta o que sobrou; recomeçar seria punição
    expect(box.value).toBe(longo);

    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    expect(submitted).not.toHaveBeenCalled(); // o botão também está travado
  });

  it('cortando o excesso, envia normalmente', async () => {
    const { fixture, el, box } = await render({ maxTextChars: 20 });
    const submitted = vi.fn();
    fixture.componentInstance.submitted.subscribe(submitted);

    typeInto(box, 'x'.repeat(21));
    fixture.detectChanges();
    typeInto(box, 'x'.repeat(20));
    fixture.detectChanges();

    expect(el.querySelector('.mch-limit.mch-over')).toBeNull();
    enviarPor(box);
    expect(submitted).toHaveBeenCalledWith('x'.repeat(20));
  });

  /*
   * COLAR é o caminho realista de estourar 8 mil caracteres — ninguém digita
   * isso. Colagem dispara `input`, não `keydown`: a medida tem de estar no
   * `input`.
   */
  it('texto COLADO conta (o evento é input, não keydown)', async () => {
    const { fixture, el, box } = await render({ maxTextChars: 20 });
    box.value = 'y'.repeat(30);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    expect(el.querySelector('.mch-limit.mch-over')).toBeTruthy();
  });

  it('o contador só aparece na reta final, e o texto aparado é o medido', async () => {
    const { fixture, el, box } = await render({ maxTextChars: 100 });
    typeInto(box, 'z'.repeat(80)); // 80% — sem régua na tela
    fixture.detectChanges();
    expect(el.querySelector('.mch-limit')).toBeNull();

    typeInto(box, 'z'.repeat(95));
    fixture.detectChanges();
    expect(el.querySelector('.mch-limit')?.textContent).toContain('95/100');

    // espaços das pontas não contam: o envio manda o texto APARADO
    typeInto(box, `   ${'z'.repeat(80)}   `);
    fixture.detectChanges();
    expect(el.querySelector('.mch-limit')).toBeNull();
  });

  it('maxTextChars 0 desliga a checagem (quem prefere a recusa do servidor)', async () => {
    const { fixture, el, box } = await render({ maxTextChars: 0 });
    const submitted = vi.fn();
    fixture.componentInstance.submitted.subscribe(submitted);

    typeInto(box, 'w'.repeat(50_000));
    fixture.detectChanges();

    expect(el.querySelector('.mch-limit')).toBeNull();
    enviarPor(box);
    expect(submitted).toHaveBeenCalled();
  });

  /* O padrão é parte do contrato público (DEFAULT_MAX_TEXT_CHARS): mudar o
     número é mudança visível para quem usa. */
  it('o padrão é 8.192 — o mesmo do servidor', async () => {
    const { fixture, el, box } = await render();
    expect(DEFAULT_MAX_TEXT_CHARS).toBe(8192);

    typeInto(box, 'k'.repeat(8193));
    fixture.detectChanges();
    expect(el.querySelector('.mch-limit.mch-over')).toBeTruthy();

    const submitted = vi.fn();
    fixture.componentInstance.submitted.subscribe(submitted);
    enviarPor(box);
    expect(submitted).not.toHaveBeenCalled();
  });

  /* Rascunho e edição escrevem no textarea SEM passar pelo input: se a
     medida não acontecesse ali, uma mensagem longa aberta para editar
     nasceria "dentro do limite" e o envio levaria 400. */
  it('rascunho longo já nasce medido', async () => {
    const { fixture, el } = await render({
      maxTextChars: 20,
      draft: { key: 'c1', text: 'd'.repeat(40) },
    });
    fixture.detectChanges();
    expect(el.querySelector('.mch-limit.mch-over')).toBeTruthy();
  });
});
