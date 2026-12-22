'use client';

import type { MediaTokenResponse } from '@vo/shared';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useOfficeSession } from '@/features/realtime';
import { api } from '@/lib/api';
import { createLiveKitConnection } from './livekit-connection';
import { browserDevices } from './media-devices';
import { createIdleOfficeMedia, OfficeMediaContextProvider } from './office-media';
import { OfficeMediaStore, type OfficeMediaDeps } from './office-media-store';

const defaultDeps: OfficeMediaDeps = {
  requestToken: (officeId, room) =>
    api<MediaTokenResponse>('/media/token', { body: { officeId, room } }),
  createConnection: createLiveKitConnection,
  devices: browserDevices,
};

const IDLE_MEDIA = createIdleOfficeMedia();
const getIdleMedia = () => IDLE_MEDIA;

/**
 * Voz e vídeo do escritório: segue a sessão (zona, posições, conexão) e expõe o `OfficeMedia` a
 * quem está dentro (`OfficeMediaStore`). Fica dentro do `OfficeSessionProvider`.
 */
export function OfficeMediaProvider({ children }: { children: ReactNode }) {
  const session = useOfficeSession();
  const [store] = useState(() => new OfficeMediaStore(defaultDeps));

  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);

  useEffect(() => store.update(session), [store, session]);

  const media = useSyncExternalStore(store.subscribe, store.getMedia, getIdleMedia);
  return <OfficeMediaContextProvider value={media}>{children}</OfficeMediaContextProvider>;
}
