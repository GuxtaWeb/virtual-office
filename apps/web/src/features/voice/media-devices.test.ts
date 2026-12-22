import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserDevices, toMediaError } from './media-devices';

const domError = (name: string, message = '') => Object.assign(new Error(message), { name });
const track = (kind: 'audio' | 'video', label = kind) => ({ kind, label, stop: vi.fn() });
const stream = (...tracks: ReturnType<typeof track>[]) => ({
  getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
});

const getUserMedia = vi.fn();
const getDisplayMedia = vi.fn();
const enumerateDevices = vi.fn();
const store = new Map<string, string>();

beforeEach(() => {
  for (const mock of [getUserMedia, getDisplayMedia, enumerateDevices]) mock.mockReset();
  store.clear();
  const mediaDevices = Object.assign(new EventTarget(), {
    getUserMedia,
    getDisplayMedia,
    enumerateDevices,
  });
  vi.stubGlobal('navigator', { mediaDevices });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('microfone e câmera', () => {
  it('sem escolha, abre o padrão do navegador, com cancelamento de eco', async () => {
    const mic = track('audio');
    getUserMedia.mockResolvedValue(stream(mic));

    await expect(browserDevices.openMicrophone(null)).resolves.toBe(mic);
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  });

  it('com escolha, abre exatamente aquele dispositivo', async () => {
    const camera = track('video');
    getUserMedia.mockResolvedValue(stream(camera));

    await expect(browserDevices.openCamera('cam-2')).resolves.toBe(camera);
    expect(getUserMedia.mock.calls[0]?.[0].video).toMatchObject({ deviceId: { exact: 'cam-2' } });
  });

  it.each(['OverconstrainedError', 'NotFoundError'])(
    'se o escolhido sumiu (%s), abre o padrão',
    async (name) => {
      const mic = track('audio');
      getUserMedia.mockRejectedValueOnce(domError(name)).mockResolvedValueOnce(stream(mic));

      await expect(browserDevices.openMicrophone('sumiu')).resolves.toBe(mic);
      expect(getUserMedia.mock.calls[1]?.[0].audio).not.toHaveProperty('deviceId');
    },
  );

  it('permissão negada não pergunta de novo com outro dispositivo', async () => {
    getUserMedia.mockRejectedValue(domError('NotAllowedError'));
    await expect(browserDevices.openMicrophone('mic-2')).rejects.toMatchObject({ code: 'denied' });
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it('página sem endereço seguro: o navegador nem oferece o microfone', async () => {
    vi.stubGlobal('navigator', {});
    await expect(browserDevices.openMicrophone(null)).rejects.toMatchObject({
      name: 'MediaError',
      code: 'unavailable',
      message: expect.stringContaining('https'),
    });
    await expect(browserDevices.openScreen()).rejects.toMatchObject({ code: 'unavailable' });
    await expect(browserDevices.list()).resolves.toEqual({
      microphone: [],
      speaker: [],
      camera: [],
    });
    expect(() => browserDevices.onChange(() => undefined)()).not.toThrow();
  });
});

describe('tela', () => {
  it('não oferece a própria página nem o som do sistema, que devolveriam a reunião', async () => {
    const [video, audio] = [track('video'), track('audio')];
    getDisplayMedia.mockResolvedValue(stream(video, audio));

    await expect(browserDevices.openScreen()).resolves.toEqual({ video, audio });
    expect(getDisplayMedia).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ systemAudio: 'exclude', selfBrowserSurface: 'exclude' }),
    );
  });

  it('sem som, vem só a imagem', async () => {
    const video = track('video');
    getDisplayMedia.mockResolvedValue(stream(video));
    await expect(browserDevices.openScreen()).resolves.toEqual({ video, audio: null });
  });
});

describe('toMediaError', () => {
  it.each([
    [
      'microphone',
      'NotAllowedError',
      'denied',
      /Libere o microfone no cadeado da barra de endereço/,
    ],
    ['camera', 'NotAllowedError', 'denied', /Libere a câmera no cadeado da barra de endereço/],
    ['microphone', 'NotFoundError', 'not-found', /Nenhum microfone/],
    ['camera', 'NotFoundError', 'not-found', /Nenhuma câmera/],
    ['microphone', 'NotReadableError', 'in-use', /microfone.*outro programa/],
    ['camera', 'AbortError', 'in-use', /câmera.*outro programa/],
    ['screen', 'NotAllowedError', 'cancelled', /./],
    ['screen', 'NotReadableError', 'unavailable', /compartilhar a tela/],
    ['microphone', 'TypeError', 'unavailable', /Não foi possível ligar o microfone/],
  ] as const)('%s, %s → %s', (source, name, code, message) => {
    const error = toMediaError(domError(name), source);
    expect(error).toMatchObject({ name: 'MediaError', code });
    expect(error.message).toMatch(message);
  });

  it('tela bloqueada pelo sistema operacional é um erro, e não desistência', () => {
    const error = toMediaError(
      domError('NotAllowedError', 'Permission denied by system'),
      'screen',
    );
    expect(error.code).toBe('denied');
  });
});

describe('lista de dispositivos', () => {
  it('separa por tipo e esconde os sem permissão e os apelidos do padrão', async () => {
    enumerateDevices.mockResolvedValue([
      { kind: 'audioinput', deviceId: 'default', label: 'Padrão - Fone' },
      { kind: 'audioinput', deviceId: 'communications', label: 'Comunicações - Fone' },
      { kind: 'audioinput', deviceId: 'mic-1', label: 'Fone' },
      { kind: 'audiooutput', deviceId: 'out-1', label: 'Caixa' },
      { kind: 'videoinput', deviceId: '', label: '' },
    ]);
    await expect(browserDevices.list()).resolves.toEqual({
      microphone: [{ id: 'mic-1', label: 'Fone' }],
      speaker: [{ id: 'out-1', label: 'Caixa' }],
      camera: [],
    });
  });

  it('avisa quando algo é ligado ou desligado do computador, até cancelar', () => {
    const changed = vi.fn();
    const off = browserDevices.onChange(changed);
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    off();
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    expect(changed).toHaveBeenCalledOnce();
  });
});

describe('escolhas guardadas', () => {
  const none = { microphone: null, speaker: null, camera: null };

  it('voltam na próxima visita', () => {
    const choices = { microphone: 'mic-1', speaker: null, camera: 'cam-2' };
    browserDevices.saveChoices(choices);
    expect(browserDevices.loadChoices()).toEqual(choices);
  });

  it.each(['não é json', '[]', 'null', '{"microphone":7}'])(
    'conteúdo estranho (%s) vira o padrão',
    (raw) => {
      browserDevices.saveChoices(none);
      store.set([...store.keys()][0]!, raw);
      expect(browserDevices.loadChoices()).toEqual(none);
    },
  );

  it('sem armazenamento (navegação privada), segue com o padrão', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw domError('SecurityError');
      },
      setItem: () => {
        throw domError('QuotaExceededError');
      },
    });
    expect(() => browserDevices.saveChoices(none)).not.toThrow();
    expect(browserDevices.loadChoices()).toEqual(none);
  });
});
