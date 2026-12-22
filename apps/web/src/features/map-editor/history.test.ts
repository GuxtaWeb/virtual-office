import { describe, expect, it } from 'vitest';
import { canRedo, canUndo, createHistory, HISTORY_LIMIT, push, redo, undo } from './history';

describe('history', () => {
  it('desfaz e refaz na ordem', () => {
    let h = push(push(createHistory('a'), 'b'), 'c');
    h = undo(h);
    expect(h.present).toBe('b');
    h = undo(h);
    expect(h.present).toBe('a');
    expect(canUndo(h)).toBe(false);
    h = redo(redo(h));
    expect(h.present).toBe('c');
    expect(canRedo(h)).toBe(false);
  });

  it('uma edição nova depois de desfazer joga fora o que dava para refazer', () => {
    const h = push(undo(push(createHistory('a'), 'b')), 'c');
    expect(canRedo(h)).toBe(false);
    expect(undo(h).present).toBe('a');
  });

  it('o mesmo valor não vira um passo, e sem passos nada muda', () => {
    const h = createHistory('a');
    expect(push(h, 'a')).toBe(h);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it('guarda 50 passos', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 60; i++) h = push(h, i);
    let steps = 0;
    while (canUndo(h)) {
      h = undo(h);
      steps++;
    }
    expect(HISTORY_LIMIT).toBe(50);
    expect(steps).toBe(50);
    expect(h.present).toBe(10);
  });
});
