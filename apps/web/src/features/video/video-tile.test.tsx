// @vitest-environment jsdom
import type { AvatarAppearance } from '@vo/shared';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeVideoFeed } from '@/features/voice';
import type { Person } from './people';
import { player, trackedFeed } from './testing';
import { LiveVideo, VideoTile } from './video-tile';

vi.mock('@vo/avatar', () => ({
  renderAvatarPreview: (avatar: AvatarAppearance) => {
    const canvas = document.createElement('canvas');
    canvas.dataset.shirt = avatar.shirt.color;
    return canvas;
  },
}));

afterEach(cleanup);

function person(userId: string, overrides: Partial<Person> = {}): Person {
  const { displayName, avatar } = player(userId);
  return {
    userId,
    name: displayName,
    avatar,
    isSelf: false,
    mic: true,
    speaking: false,
    camera: null,
    screen: null,
    ...overrides,
  };
}

const tile = (p: Person) => <VideoTile person={p} width={320} height={180} />;
const video = () => document.querySelector('video')!;

describe('LiveVideo', () => {
  it('toca sozinho, sem som (o som é da Voz) e sem sair da página', () => {
    render(<LiveVideo feed={fakeVideoFeed('cam')} />);
    expect(video()).toMatchObject({ autoplay: true, muted: true, playsInline: true });
    expect(video().dataset.feed).toBe('cam');
  });

  it('troca de transmissão no mesmo elemento, soltando a antiga', () => {
    const [before, after] = [trackedFeed('cam-1'), trackedFeed('cam-2')];
    const view = render(<LiveVideo feed={before} />);
    const element = video();
    expect(before.elements).toEqual([element]);

    view.rerender(<LiveVideo feed={after} />);
    expect(video()).toBe(element);
    expect(before.elements).toEqual([]);
    expect(after.elements).toEqual([element]);

    view.unmount();
    expect(after.elements).toEqual([]);
  });

  it('a mesma transmissão num objeto novo não pisca: nada é solto nem ligado de novo', () => {
    const feed = trackedFeed('cam');
    const attach = vi.spyOn(feed, 'attach');
    const view = render(<LiveVideo feed={feed} />);
    view.rerender(<LiveVideo feed={{ id: 'cam', attach: feed.attach }} />);
    expect(attach).toHaveBeenCalledTimes(1);
    expect(feed.elements).toHaveLength(1);
  });
});

describe('VideoTile', () => {
  it('com câmera, mostra a imagem com o nome', () => {
    render(tile(person('bruno', { camera: fakeVideoFeed('cam-bruno') })));
    const figure = screen.getByRole('figure', { name: 'Câmera de Bruno' });
    expect(figure.querySelector('video')?.dataset.feed).toBe('cam-bruno');
    expect(within(figure).getByText('Bruno')).toBeTruthy();
    expect(figure.querySelector('canvas')).toBeNull();
  });

  it('só a própria câmera é espelhada', () => {
    const camera = fakeVideoFeed('cam');
    const view = render(tile(person('ana', { isSelf: true, camera })));
    expect(screen.getByRole('figure', { name: 'Sua câmera' })).toBeTruthy();
    expect(screen.getByText('Você')).toBeTruthy();
    expect(video().className).toContain('-scale-x-100');
    view.rerender(tile(person('bruno', { camera })));
    expect(video().className).not.toContain('-scale-x-100');
  });

  it('sem câmera, mostra o avatar da pessoa, e ele acompanha a troca de roupa', () => {
    const view = render(tile(person('bruno')));
    const figure = screen.getByRole('figure', { name: 'Bruno, câmera desligada' });
    expect(figure.querySelector('video')).toBeNull();
    expect(figure.querySelector('canvas')?.dataset.shirt).toBe('orange');

    view.rerender(tile(person('bruno', { avatar: player('carla').avatar })));
    expect(figure.querySelectorAll('canvas')).toHaveLength(1);
    expect(figure.querySelector('canvas')?.dataset.shirt).toBe('pink');
  });

  it('o avatar é ampliado em pixels inteiros e cabe na tela', () => {
    for (const height of [60, 81, 99, 137, 276, 513]) {
      const view = render(
        <VideoTile person={person('bruno')} width={height * 2} height={height} />,
      );
      const frame = document.querySelector('canvas')!.parentElement!;
      const bust = frame.parentElement!;
      expect(Number.parseFloat(frame.style.width) % 32).toBe(0);
      expect(Number.parseFloat(frame.style.height)).toBe(Number.parseFloat(frame.style.width) * 2);
      expect(Number.parseFloat(bust.style.height)).toBeLessThanOrEqual(height);
      expect(Number.parseFloat(bust.style.height)).toBeGreaterThan(height * 0.5);
      view.unmount();
    }
  });

  it('avisa quando o microfone está desligado e contorna quem fala', () => {
    const view = render(tile(person('bruno', { mic: false })));
    const figure = screen.getByRole('figure');
    expect(within(figure).getByRole('img', { name: 'Microfone desligado' })).toBeTruthy();
    expect(figure.dataset.speaking).toBeUndefined();

    view.rerender(tile(person('bruno', { speaking: true })));
    expect(within(figure).queryByRole('img', { name: 'Microfone desligado' })).toBeNull();
    expect(figure.dataset.speaking).toBe('');
  });

  it('nome com marcação aparece como texto', () => {
    const name = '<img src=x onerror="window.__xss=1">';
    render(tile(person('bruno', { name })));
    const figure = screen.getByRole('figure', { name: `${name}, câmera desligada` });
    expect(within(figure).getByText(name)).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });
});
