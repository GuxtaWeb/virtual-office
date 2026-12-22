'use client';

import type { MediaRoom } from '@vo/shared';
import { createContext, useContext } from 'react';

/**
 * Contrato da voz e do vídeo no cliente (plano da Fase 3, "Pontos de integração"). Dono: Voz
 * (F3-VO-02). O Vídeo e a barra de controles só consomem via `useOfficeMedia()`. Mudar esta
 * interface é mudança de contrato: peça ao Coordenador.
 */
export type OfficeMediaStatus =
  /** Fora do escritório: nada conectado. */
  | 'idle'
  /** Entrando numa sala de mídia, inclusive na troca entre a área aberta e uma sala privada. */
  | 'connecting'
  | 'connected'
  /** A conexão caiu e está voltando sozinha. */
  | 'reconnecting'
  /** Não deu para conectar; tenta de novo sozinho. O mapa e o chat continuam funcionando. */
  | 'unavailable';

/** Uma imagem ao vivo pronta para mostrar: a câmera ou a tela de alguém. */
export interface VideoFeed {
  /** Identifica a transmissão: muda quando a pessoa desliga e liga de novo. */
  readonly id: string;
  /**
   * Mostra em `element` e devolve a função que para de mostrar. Vários elementos podem mostrar a
   * mesma imagem.
   */
  attach(element: HTMLVideoElement): () => void;
}

/** O que alguém está transmitindo agora. */
export interface MediaFeeds {
  /** Microfone ligado. */
  readonly mic: boolean;
  readonly speaking: boolean;
  /** `null`: câmera desligada ou, na área aberta, longe demais. */
  readonly camera: VideoFeed | null;
  readonly screen: VideoFeed | null;
}

export interface MediaParticipant extends MediaFeeds {
  readonly userId: string;
}

export type MediaDeviceRole = 'microphone' | 'speaker' | 'camera';

export interface MediaDevice {
  readonly id: string;
  readonly label: string;
}

export type MediaErrorCode =
  /** A pessoa ou o navegador negou o acesso. */
  | 'denied'
  /** Nenhum microfone ou câmera. */
  | 'not-found'
  /** Outro programa está usando. */
  | 'in-use'
  /** A pessoa fechou a janela de escolher a tela: não é erro para mostrar. */
  | 'cancelled'
  /** Compartilhar tela fora de uma sala privada. */
  | 'not-here'
  /** Sem conexão com o servidor de mídia, ou outra falha. */
  | 'unavailable';

/** Falha ao ligar microfone, câmera ou tela. `message` já vem em pt-BR, pronta para mostrar. */
export class MediaError extends Error {
  override readonly name = 'MediaError';
  readonly code: MediaErrorCode;

  constructor(code: MediaErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface OfficeMedia {
  status: OfficeMediaStatus;
  /** Sala de mídia onde a pessoa está, ou onde está entrando; `null` em `idle`. */
  room: MediaRoom | null;
  /**
   * O que a própria pessoa deixou ligado. Durante uma troca de sala ou uma queda, continua dizendo
   * o que volta a ser transmitido sozinho.
   */
  self: MediaFeeds;
  /** Os outros na mesma sala de mídia, por `userId`. */
  others: ReadonlyMap<string, MediaParticipant>;
  /** O navegador segura o som até a pessoa interagir com a página (depois de um F5, por exemplo). */
  audioBlocked: boolean;
  /** Libera o som; chame dentro de um clique. */
  resumeAudio(): Promise<void>;
  /** Ligam e desligam. Rejeitam com `MediaError`. */
  setMic(on: boolean): Promise<void>;
  setCamera(on: boolean): Promise<void>;
  /** Só em sala privada (`room.type === 'zone'`); fora dela, `not-here`. */
  setScreen(on: boolean): Promise<void>;
  /** Vazios até a pessoa dar permissão ao navegador. */
  devices: Readonly<Record<MediaDeviceRole, readonly MediaDevice[]>>;
  /** `null`: o padrão do navegador. */
  selectedDevices: Readonly<Record<MediaDeviceRole, string | null>>;
  selectDevice(role: MediaDeviceRole, deviceId: string): Promise<void>;
}

const OfficeMediaContext = createContext<OfficeMedia | null>(null);

/** Provider cru do contexto. Uso normal: `OfficeMediaProvider`; em testes: `FakeOfficeMediaProvider`. */
export const OfficeMediaContextProvider = OfficeMediaContext.Provider;

export function useOfficeMedia(): OfficeMedia {
  const media = useContext(OfficeMediaContext);
  if (!media) throw new Error('useOfficeMedia precisa estar dentro de <OfficeMediaProvider>.');
  return media;
}

export const FEEDS_OFF: MediaFeeds = Object.freeze({
  mic: false,
  speaking: false,
  camera: null,
  screen: null,
});

/** Mídia parada: o estado antes de entrar (e a base das versões falsas dos testes). */
export function createIdleOfficeMedia(overrides: Partial<OfficeMedia> = {}): OfficeMedia {
  const notReady = () =>
    Promise.reject(new MediaError('unavailable', 'A voz ainda não está conectada. Aguarde.'));
  return {
    status: 'idle',
    room: null,
    self: FEEDS_OFF,
    others: new Map(),
    audioBlocked: false,
    resumeAudio: () => Promise.resolve(),
    setMic: notReady,
    setCamera: notReady,
    setScreen: notReady,
    devices: { microphone: [], speaker: [], camera: [] },
    selectedDevices: { microphone: null, speaker: null, camera: null },
    selectDevice: () => Promise.resolve(),
    ...overrides,
  };
}
