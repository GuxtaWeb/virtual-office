import { MediaError, type MediaDevice, type MediaDeviceRole } from './office-media';

export type CaptureSource = 'microphone' | 'camera' | 'screen';

export type DeviceLists = Readonly<Record<MediaDeviceRole, readonly MediaDevice[]>>;
/** O dispositivo escolhido para cada papel; `null` é o padrão do navegador. */
export type DeviceChoices = Readonly<Record<MediaDeviceRole, string | null>>;

export interface ScreenCapture {
  video: MediaStreamTrack;
  /** O som da aba compartilhada, se a pessoa deixou. */
  audio: MediaStreamTrack | null;
}

/**
 * O que a store usa do navegador para capturar som e imagem. As faixas são de quem pediu: para
 * soltar o dispositivo, `track.stop()`. Toda falha é `MediaError`.
 */
export interface LocalDevices {
  openMicrophone(deviceId: string | null): Promise<MediaStreamTrack>;
  openCamera(deviceId: string | null): Promise<MediaStreamTrack>;
  /** Precisa ser chamado dentro do clique: o navegador só abre a janela assim. */
  openScreen(): Promise<ScreenCapture>;
  /** Vazia, em cada papel, até a pessoa dar permissão. */
  list(): Promise<DeviceLists>;
  onChange(listener: () => void): () => void;
  loadChoices(): DeviceChoices;
  saveChoices(choices: DeviceChoices): void;
}

export const DEFAULT_CHOICES: DeviceChoices = { microphone: null, speaker: null, camera: null };
export const NO_DEVICES: DeviceLists = { microphone: [], speaker: [], camera: [] };

const STORAGE_KEY = 'vo:media-devices';

const ROLE_BY_KIND: Readonly<Record<MediaDeviceKind, MediaDeviceRole>> = {
  audioinput: 'microphone',
  audiooutput: 'speaker',
  videoinput: 'camera',
};

/** O Chrome lista o padrão também com estes ids; aqui, o padrão é `null`. */
const ALIASES: ReadonlySet<string> = new Set(['default', 'communications']);

const TEXTS = {
  microphone: {
    denied: 'O navegador bloqueou o microfone. Libere o microfone no cadeado da barra de endereço.',
    'not-found': 'Nenhum microfone encontrado. Conecte um e tente de novo.',
    'in-use': 'O microfone está em uso por outro programa. Feche-o e tente de novo.',
    unavailable: 'Não foi possível ligar o microfone. Tente de novo.',
  },
  camera: {
    denied: 'O navegador bloqueou a câmera. Libere a câmera no cadeado da barra de endereço.',
    'not-found': 'Nenhuma câmera encontrada. Conecte uma e tente de novo.',
    'in-use': 'A câmera está em uso por outro programa. Feche-o e tente de novo.',
    unavailable: 'Não foi possível ligar a câmera. Tente de novo.',
  },
  screen: {
    denied:
      'O sistema bloqueou a captura da tela. Libere o navegador nas configurações de privacidade.',
    cancelled: 'A tela não foi compartilhada.',
    unavailable: 'Não foi possível compartilhar a tela. Tente de novo.',
  },
} as const;

/** Erro do navegador → `MediaError`, com a frase pronta que diz o que fazer. */
export function toMediaError(error: unknown, source: CaptureSource): MediaError {
  if (error instanceof MediaError) return error;
  const { name, message } = error instanceof Error ? error : { name: '', message: '' };
  if (source === 'screen') {
    const texts = TEXTS.screen;
    if (name !== 'NotAllowedError') return new MediaError('unavailable', texts.unavailable);
    // Fechar a janela de escolha e o bloqueio do sistema chegam com o mesmo nome.
    return /system/i.test(message)
      ? new MediaError('denied', texts.denied)
      : new MediaError('cancelled', texts.cancelled);
  }
  const texts = TEXTS[source];
  switch (name) {
    case 'NotAllowedError':
      return new MediaError('denied', texts.denied);
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new MediaError('not-found', texts['not-found']);
    case 'NotReadableError':
    case 'AbortError':
      return new MediaError('in-use', texts['in-use']);
    default:
      return new MediaError('unavailable', texts.unavailable);
  }
}

/** `undefined` numa página sem https (fora de localhost). */
const mediaDevices = (): MediaDevices | undefined => navigator.mediaDevices;

function requireMediaDevices(): MediaDevices {
  const devices = mediaDevices();
  if (devices) return devices;
  throw new MediaError(
    'unavailable',
    'O navegador só libera microfone, câmera e tela em endereços seguros (https).',
  );
}

async function capture(
  source: 'microphone' | 'camera',
  deviceId: string | null,
): Promise<MediaStreamTrack> {
  const constraints = (id: string | null): MediaStreamConstraints => {
    const chosen = id === null ? {} : { deviceId: { exact: id } };
    return source === 'microphone'
      ? {
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            ...chosen,
          },
        }
      : { video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...chosen } };
  };
  try {
    const devices = requireMediaDevices();
    const stream = await devices.getUserMedia(constraints(deviceId)).catch((error: unknown) => {
      const gone =
        error instanceof Error && ['OverconstrainedError', 'NotFoundError'].includes(error.name);
      if (deviceId === null || !gone) throw error;
      return devices.getUserMedia(constraints(null));
    });
    const [track] = source === 'microphone' ? stream.getAudioTracks() : stream.getVideoTracks();
    if (!track) throw new Error('o navegador devolveu uma captura sem faixa');
    return track;
  } catch (error) {
    throw toMediaError(error, source);
  }
}

/** Os dispositivos de verdade, pelo navegador. */
export const browserDevices: LocalDevices = {
  openMicrophone: (deviceId) => capture('microphone', deviceId),
  openCamera: (deviceId) => capture('camera', deviceId),

  async openScreen() {
    try {
      const stream = await requireMediaDevices().getDisplayMedia({
        video: true,
        audio: true,
        // Som do sistema ou a própria aba devolveriam a voz da reunião para ela mesma.
        systemAudio: 'exclude',
        selfBrowserSurface: 'exclude',
      } as DisplayMediaStreamOptions);
      const [video] = stream.getVideoTracks();
      if (!video) throw new Error('o navegador devolveu uma tela sem imagem');
      return { video, audio: stream.getAudioTracks()[0] ?? null };
    } catch (error) {
      throw toMediaError(error, 'screen');
    }
  },

  async list() {
    const found = (await mediaDevices()?.enumerateDevices()) ?? [];
    const lists: Record<MediaDeviceRole, MediaDevice[]> = {
      microphone: [],
      speaker: [],
      camera: [],
    };
    for (const { kind, deviceId, label } of found) {
      if (!deviceId || !label || ALIASES.has(deviceId)) continue;
      lists[ROLE_BY_KIND[kind]].push({ id: deviceId, label });
    }
    return lists;
  },

  onChange(listener) {
    const devices = mediaDevices();
    devices?.addEventListener('devicechange', listener);
    return () => devices?.removeEventListener('devicechange', listener);
  },

  loadChoices() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown;
      const read = (role: MediaDeviceRole): string | null => {
        const id = (saved as Partial<Record<MediaDeviceRole, unknown>> | null)?.[role];
        return typeof id === 'string' && id ? id : null;
      };
      return { microphone: read('microphone'), speaker: read('speaker'), camera: read('camera') };
    } catch {
      return DEFAULT_CHOICES;
    }
  },

  saveChoices(choices) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(choices));
    } catch {
      // Sem armazenamento, a escolha vale só para esta visita.
    }
  },
};
