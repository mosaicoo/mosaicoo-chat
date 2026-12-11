import { describe, expect, it, vi } from 'vitest';

import { cancelable, Emitter } from './emitter';

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- Emitter requires Record<string, unknown>
type Events = { ping: number; pong: string };

describe('Emitter (core headless)', () => {
  it('entrega o payload aos inscritos do evento', () => {
    const emitter = new Emitter<Events>();
    const seen: number[] = [];
    emitter.on('ping', (n) => seen.push(n));
    emitter.emit('ping', 1);
    emitter.emit('ping', 2);
    emitter.emit('pong', 'ignorado por este handler');
    expect(seen).toEqual([1, 2]);
  });

  it('a desinscrição remove só o handler devolvido', () => {
    const emitter = new Emitter<Events>();
    const a = vi.fn();
    const b = vi.fn();
    const offA = emitter.on('ping', a);
    emitter.on('ping', b);
    offA();
    emitter.emit('ping', 7);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledWith(7);
  });

  it('handler pode (des)inscrever outros durante a emissão sem quebrar o loop', () => {
    const emitter = new Emitter<Events>();
    const late = vi.fn();
    emitter.on('ping', () => emitter.on('ping', late));
    expect(() => emitter.emit('ping', 1)).not.toThrow();
    // o inscrito durante a emissão só participa da PRÓXIMA
    expect(late).not.toHaveBeenCalled();
    emitter.emit('ping', 2);
    expect(late).toHaveBeenCalledWith(2);
  });

  it('cancelable registra cancelamento e motivo', () => {
    const event = cancelable({ id: 'm1' });
    expect(event.canceled).toBe(false);
    event.cancel('bloqueado pela política do canal');
    expect(event.canceled).toBe(true);
    expect(event.reason).toBe('bloqueado pela política do canal');
  });
});
