// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeOfficeMedia, fakeVideoFeed, type OfficeMedia } from '@/features/voice';
import { feeds, Office, others } from './testing';
import { VideoStage } from './video-stage';

vi.mock('@vo/avatar', () => ({ renderAvatarPreview: () => document.createElement('canvas') }));

afterEach(cleanup);

const camera = (userId: string) => ({ camera: fakeVideoFeed(`cam-${userId}`) });

function renderOpenArea(overrides: Partial<OfficeMedia>) {
  const ui = (next: Partial<OfficeMedia>) => (
    <Office media={createFakeOfficeMedia(next)}>
      <VideoStage />
    </Office>
  );
  const view = render(ui(overrides));
  return { ...view, update: (next: Partial<OfficeMedia>) => view.rerender(ui(next)) };
}

const nearby = () => screen.queryByRole('region', { name: 'Câmeras por perto' });
const names = () => screen.queryAllByRole('figure').map((f) => f.getAttribute('aria-label'));

describe('bolhas de câmera na área aberta', () => {
  it('sem nenhuma câmera, nada aparece, mesmo com gente por perto', () => {
    const { container } = renderOpenArea({ others: others({ bruno: { mic: true } }) });
    expect(container.innerHTML).toBe('');
  });

  it('mostra quem está com a câmera ligada, com o nome, e só enquanto está', () => {
    const view = renderOpenArea({ others: others({ bruno: camera('bruno'), carla: {} }) });
    expect(names()).toEqual(['Câmera de Bruno']);
    const bubble = within(nearby()!).getByRole('figure', { name: 'Câmera de Bruno' });
    expect(bubble.querySelector('video')?.dataset.feed).toBe('cam-bruno');
    expect(within(bubble).getByText('Bruno')).toBeTruthy();

    // Afastou-se: a Voz solta a câmera, e a bolha some.
    view.update({ others: others({ bruno: {}, carla: {} }) });
    expect(nearby()).toBeNull();
  });

  it('a própria câmera aparece, espelhada, mesmo sem ninguém por perto', () => {
    renderOpenArea({ self: feeds(camera('ana')) });
    expect(names()).toEqual(['Sua câmera']);
    expect(document.querySelector('video')!.className).toContain('-scale-x-100');
  });

  it('contorna quem fala', () => {
    renderOpenArea({
      others: others({ bruno: { ...camera('bruno'), speaking: true }, carla: camera('carla') }),
    });
    expect(screen.getByRole('figure', { name: 'Câmera de Bruno' }).dataset.speaking).toBe('');
    expect(
      screen.getByRole('figure', { name: 'Câmera de Carla' }).dataset.speaking,
    ).toBeUndefined();
  });

  it('no máximo 6 bolhas, com a própria entre elas, e "+N" para o resto', () => {
    const six = ['bruno', 'carla', 'davi', 'elisa', 'fabio'];
    const view = renderOpenArea({
      self: feeds(camera('ana')),
      others: others(Object.fromEntries(six.map((id) => [id, camera(id)]))),
    });
    expect(names()).toHaveLength(6);
    expect(screen.queryByText(/^\+/)).toBeNull();

    view.update({
      self: feeds(camera('ana')),
      others: others(Object.fromEntries([...six, 'gabi', 'hugo'].map((id) => [id, camera(id)]))),
    });
    expect(names()).toHaveLength(6);
    expect(names()).toContain('Sua câmera');
    expect(screen.getByText('+2').textContent).toBe('+2 pessoas');
  });

  it('não rouba o clique do mapa: nada na região recebe o mouse', () => {
    renderOpenArea({ others: others({ bruno: camera('bruno') }) });
    expect(nearby()!.className).toContain('pointer-events-none');
    expect(nearby()!.querySelector('[class*="pointer-events-auto"], button, a')).toBeNull();
  });
});
