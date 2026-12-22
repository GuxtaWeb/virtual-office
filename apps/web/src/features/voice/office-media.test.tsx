// @vitest-environment jsdom
import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createIdleOfficeMedia, useOfficeMedia } from './office-media';
import { createFakeOfficeMedia, fakeVideoFeed, FakeOfficeMediaProvider } from './testing';

afterEach(cleanup);

describe('contrato OfficeMedia', () => {
  it('useOfficeMedia fora do provider explica o que falta', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useOfficeMedia())).toThrow(/OfficeMediaProvider/);
    vi.restoreAllMocks();
  });

  it('parada, tudo desligado e nada liga: rejeita com MediaError', async () => {
    const media = createIdleOfficeMedia();
    expect(media).toMatchObject({ status: 'idle', room: null, self: { mic: false, camera: null } });
    for (const turnOn of [media.setMic, media.setCamera, media.setScreen]) {
      await expect(turnOn(true)).rejects.toMatchObject({ name: 'MediaError', code: 'unavailable' });
    }
  });

  it('a versão falsa chega a quem consome, e a imagem falsa entra e sai do elemento', () => {
    const feed = fakeVideoFeed('cam-ana');
    const media = createFakeOfficeMedia({
      others: new Map([
        ['ana', { userId: 'ana', mic: true, speaking: false, camera: feed, screen: null }],
      ]),
    });
    function Probe() {
      return <p>{[...useOfficeMedia().others.keys()].join()}</p>;
    }
    const { container } = render(
      <FakeOfficeMediaProvider media={media}>
        <Probe />
      </FakeOfficeMediaProvider>,
    );
    expect(container.textContent).toBe('ana');

    const video = document.createElement('video');
    const detach = feed.attach(video);
    expect(video.dataset.feed).toBe('cam-ana');
    detach();
    expect(video.dataset.feed).toBeUndefined();
  });
});
