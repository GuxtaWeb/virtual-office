import type { VideoFeed } from './office-media';

/** A própria câmera ou tela como `VideoFeed`, direto da faixa capturada. */
export function trackFeed(track: MediaStreamTrack): VideoFeed {
  return {
    id: track.id,
    attach(element) {
      const stream = new MediaStream([track]);
      element.srcObject = stream;
      element.muted = true;
      element.autoplay = true;
      element.playsInline = true;
      // Interrompido por outra troca de imagem: o `autoplay` cuida.
      element.play().catch(() => undefined);
      return () => {
        if (element.srcObject === stream) element.srcObject = null;
      };
    },
  };
}
