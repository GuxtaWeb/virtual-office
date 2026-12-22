/** As telas que estão sendo mostradas na sala e qual delas ocupa o centro. */
export interface ScreenFocus {
  /** Ids das transmissões (`VideoFeed.id`), da mais antiga para a mais recente. */
  readonly live: readonly string[];
  readonly focused: string | null;
}

export const NO_SCREENS: ScreenFocus = { live: [], focused: null };

/**
 * Acompanha as transmissões no ar. Quem acabou de começar vai para o foco; se a que estava em foco
 * acabou, assume a mais recente das outras. Sem novidade, devolve o próprio `state`.
 */
export function followScreens(state: ScreenFocus, ids: readonly string[]): ScreenFocus {
  const started = ids.filter((id) => !state.live.includes(id));
  const kept = state.live.filter((id) => ids.includes(id));
  if (started.length === 0 && kept.length === state.live.length) return state;
  const live = [...kept, ...started];
  const keepsFocus = started.length === 0 && state.focused !== null && ids.includes(state.focused);
  return { live, focused: keepsFocus ? state.focused : (live.at(-1) ?? null) };
}
