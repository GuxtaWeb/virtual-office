'use client';

import type { ReactNode } from 'react';
import {
  createIdleOfficeMedia,
  OfficeMediaContextProvider,
  type OfficeMedia,
  type VideoFeed,
} from './office-media';

/**
 * Para testes de quem consome a mídia (Vídeo, barra de controles): uma versão falsa com o formato
 * do contrato, já conectada na área aberta. Contrato do Coordenador: a Voz mantém estes helpers
 * funcionando.
 */
export function createFakeOfficeMedia(overrides: Partial<OfficeMedia> = {}): OfficeMedia {
  return createIdleOfficeMedia({ status: 'connected', room: { type: 'open' }, ...overrides });
}

/** Imagem falsa: enquanto está em `element`, ele tem `data-feed` igual ao `id`. */
export function fakeVideoFeed(id: string): VideoFeed {
  return {
    id,
    attach(element) {
      element.dataset.feed = id;
      return () => {
        if (element.dataset.feed === id) delete element.dataset.feed;
      };
    },
  };
}

export function FakeOfficeMediaProvider({
  media,
  children,
}: {
  media: OfficeMedia;
  children: ReactNode;
}) {
  return <OfficeMediaContextProvider value={media}>{children}</OfficeMediaContextProvider>;
}
