// @vitest-environment jsdom
import type { OfficeSnapshot } from '@vo/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFakeOfficeSession,
  FakeOfficeSessionProvider,
  type OfficeSession,
} from '@/features/realtime';
import { MediaBar } from './media-bar';

afterEach(cleanup);

const snapshot = { office: { id: 'o1', name: 'Escritório' } } as OfficeSnapshot;

function renderBar(overrides: Partial<OfficeSession>) {
  render(
    <FakeOfficeSessionProvider session={createFakeOfficeSession(overrides)}>
      <MediaBar>
        <button type="button">Microfone</button>
      </MediaBar>
    </FakeOfficeSessionProvider>,
  );
}

describe('MediaBar', () => {
  it('mostra os controles dentro do escritório, inclusive enquanto a conexão volta', () => {
    renderBar({ snapshot, status: 'reconnecting' });
    expect(screen.getByRole('group', { name: 'Voz e vídeo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Microfone' })).toBeTruthy();
  });

  it.each([
    ['antes de entrar', { status: 'connecting' as const }],
    ['quando o escritório abriu em outra aba', { snapshot, status: 'replaced' as const }],
    ['quando não deu para entrar', { snapshot, status: 'error' as const }],
  ])('some %s', (_when, overrides) => {
    renderBar(overrides);
    expect(screen.queryByRole('group', { name: 'Voz e vídeo' })).toBeNull();
  });
});
