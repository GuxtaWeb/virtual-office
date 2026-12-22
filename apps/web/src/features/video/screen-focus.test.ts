import { describe, expect, it } from 'vitest';
import { followScreens, NO_SCREENS } from './screen-focus';

describe('followScreens', () => {
  it('sem telas, nada em foco e o mesmo objeto de volta', () => {
    expect(NO_SCREENS.focused).toBeNull();
    expect(followScreens(NO_SCREENS, [])).toBe(NO_SCREENS);
  });

  it('a tela que acabou de entrar no ar vai para o foco', () => {
    const one = followScreens(NO_SCREENS, ['bruno']);
    expect(one.focused).toBe('bruno');
    expect(followScreens(one, ['ana', 'bruno']).focused).toBe('ana');
  });

  it('sem novidade, devolve o mesmo objeto, seja qual for a ordem em que as telas vêm', () => {
    const two = followScreens(followScreens(NO_SCREENS, ['bruno']), ['bruno', 'ana']);
    expect(followScreens(two, ['bruno', 'ana'])).toBe(two);
    expect(followScreens(two, ['ana', 'bruno'])).toBe(two);
  });

  it('a escolhida fica em foco enquanto estiver no ar e nenhuma outra começar', () => {
    const two = followScreens(followScreens(NO_SCREENS, ['bruno']), ['bruno', 'ana']);
    const chosen = { ...two, focused: 'bruno' };
    expect(followScreens(chosen, ['bruno', 'ana'])).toBe(chosen);
    expect(followScreens(chosen, ['bruno']).focused).toBe('bruno');
    expect(followScreens(chosen, ['bruno', 'ana', 'carla']).focused).toBe('carla');
  });

  it('acabou a que estava em foco: a mais recente das que sobraram assume', () => {
    let state = NO_SCREENS;
    for (const live of [['b'], ['b', 'a'], ['b', 'a', 'c']]) state = followScreens(state, live);
    state = followScreens({ ...state, focused: 'b' }, ['a', 'c']);
    expect(state.focused).toBe('c');
    state = followScreens(state, ['a']);
    expect(state.focused).toBe('a');
    state = followScreens(state, []);
    expect(state.focused).toBeNull();
  });

  it('a mesma pessoa desliga e liga de novo: é outra transmissão, e vai para o foco', () => {
    let state = followScreens(followScreens(NO_SCREENS, ['bruno-1']), ['bruno-1', 'ana']);
    state = followScreens(state, ['ana']);
    expect(followScreens(state, ['bruno-2', 'ana']).focused).toBe('bruno-2');
  });
});
