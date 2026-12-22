// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackFeed } from './track-feed';

class FakeStream {
  constructor(readonly tracks: unknown[]) {}
}
const track = { id: 'cam-1' } as MediaStreamTrack;

beforeEach(() => {
  vi.stubGlobal('MediaStream', FakeStream);
  // O jsdom não toca vídeo nem conhece srcObject.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('AbortError'));
});
afterEach(() => vi.restoreAllMocks());

describe('trackFeed', () => {
  it('mostra a mesma faixa em vários elementos, sem som, e cada um para por conta própria', () => {
    const feed = trackFeed(track);
    expect(feed.id).toBe('cam-1');
    const [a, b] = [document.createElement('video'), document.createElement('video')];
    const stopA = feed.attach(a);
    feed.attach(b);
    expect((a.srcObject as unknown as FakeStream).tracks).toEqual([track]);
    expect([a.muted, a.autoplay, a.playsInline]).toEqual([true, true, true]);

    stopA();
    expect(a.srcObject).toBeNull();
    expect(b.srcObject).not.toBeNull();
  });

  it('parar não apaga outra imagem que já tomou o elemento', () => {
    const video = document.createElement('video');
    const stop = trackFeed(track).attach(video);
    trackFeed({ id: 'cam-2' } as MediaStreamTrack).attach(video);
    stop();
    expect(video.srcObject).not.toBeNull();
  });
});
