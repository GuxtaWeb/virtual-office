// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FEEDS_OFF, MediaError, type OfficeMedia } from './office-media';
import { createFakeOfficeMedia, FakeOfficeMediaProvider } from './testing';
import { VoiceControls } from './voice-controls';

afterEach(cleanup);

function renderControls(overrides: Partial<OfficeMedia> = {}) {
  const setMic = vi.fn(async (_on: boolean) => undefined);
  const resumeAudio = vi.fn(async () => undefined);
  const selectDevice = vi.fn<OfficeMedia['selectDevice']>(async () => undefined);
  const build = (patch: Partial<OfficeMedia>) => (
    <FakeOfficeMediaProvider
      media={createFakeOfficeMedia({ setMic, resumeAudio, selectDevice, ...patch })}
    >
      <VoiceControls />
    </FakeOfficeMediaProvider>
  );
  const { rerender } = render(build(overrides));
  return {
    setMic,
    resumeAudio,
    selectDevice,
    change: (patch: Partial<OfficeMedia>) => rerender(build({ ...overrides, ...patch })),
  };
}
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => act(async () => void fireEvent.click(button(name)));

describe('microfone', () => {
  it('começa desligado, e o botão diz o que o clique faz', async () => {
    const { setMic, change } = renderControls();
    expect(button('Ligar microfone').getAttribute('aria-pressed')).toBe('false');
    await click('Ligar microfone');
    expect(setMic).toHaveBeenCalledExactlyOnceWith(true);

    change({ self: { ...FEEDS_OFF, mic: true } });
    expect(button('Desligar microfone').getAttribute('aria-pressed')).toBe('true');
    await click('Desligar microfone');
    expect(setMic).toHaveBeenLastCalledWith(false);
  });

  it('ganha um contorno enquanto a pessoa está sendo ouvida', () => {
    const { change } = renderControls({ self: { ...FEEDS_OFF, mic: true } });
    expect(button('Desligar microfone').dataset.speaking).toBeUndefined();
    change({ self: { ...FEEDS_OFF, mic: true, speaking: true } });
    expect(button('Desligar microfone').dataset.speaking).toBe('true');
  });

  it('sem permissão, diz o que fazer; dá para fechar, e tentar de novo limpa', async () => {
    const { setMic } = renderControls();
    setMic.mockRejectedValue(new MediaError('denied', 'Libere o microfone no cadeado.'));
    await click('Ligar microfone');
    expect(screen.getByRole('alert').textContent).toBe('Libere o microfone no cadeado.');
    await click('Fechar aviso');
    expect(screen.queryByRole('alert')).toBeNull();

    await click('Ligar microfone');
    expect(screen.getByRole('alert')).toBeTruthy();
    setMic.mockResolvedValue(undefined);
    await click('Ligar microfone');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('avisos', () => {
  it('som bloqueado: "Ativar som" libera; sem bloqueio, o botão não existe', async () => {
    const { resumeAudio, change } = renderControls({ audioBlocked: true });
    await click('Ativar som');
    expect(resumeAudio).toHaveBeenCalledOnce();
    change({ audioBlocked: false });
    expect(screen.queryByRole('button', { name: 'Ativar som' })).toBeNull();
  });

  it.each([
    ['unavailable', /Voz indisponível/],
    ['reconnecting', /Reconectando a voz/],
    ['connected', /^$/],
    ['connecting', /^$/],
  ] as const)('com a voz em %s, avisa %s', (status, text) => {
    renderControls({ status });
    expect(screen.getByRole('status').textContent).toMatch(text);
    // O microfone continua disponível: o que for ligado vale quando a voz voltar.
    expect(button('Ligar microfone').hasAttribute('disabled')).toBe(false);
  });
});

describe('dispositivos', () => {
  const devices: OfficeMedia['devices'] = {
    microphone: [
      { id: 'mic-1', label: 'Fone' },
      { id: 'mic-2', label: 'Webcam' },
    ],
    speaker: [{ id: 'out-1', label: 'Caixa' }],
    camera: [],
  };
  const panel = () => screen.getByRole('dialog', { name: 'Dispositivos' });
  const select = (name: string) => within(panel()).getByLabelText<HTMLSelectElement>(name);

  it('abre com o que está escolhido; trocar chama selectDevice, e vazio é o padrão', async () => {
    const { selectDevice } = renderControls({
      devices,
      selectedDevices: { microphone: 'mic-2', speaker: null, camera: null },
    });
    expect(button('Dispositivos').getAttribute('aria-expanded')).toBe('false');
    await click('Dispositivos');
    expect(button('Dispositivos').getAttribute('aria-expanded')).toBe('true');
    expect(select('Microfone').value).toBe('mic-2');
    expect(select('Alto-falante').value).toBe('');

    await act(async () => {
      fireEvent.change(select('Microfone'), { target: { value: 'mic-1' } });
      fireEvent.change(select('Microfone'), { target: { value: '' } });
    });
    expect(selectDevice.mock.calls).toEqual([
      ['microphone', 'mic-1'],
      ['microphone', ''],
    ]);
  });

  it('sem permissão ainda, explica como a lista aparece', async () => {
    renderControls({ devices });
    await click('Dispositivos');
    expect(select('Câmera').disabled).toBe(true);
    expect(within(panel()).getByText(/Ligue a câmera/)).toBeTruthy();
  });

  it('se o novo dispositivo não abrir, avisa', async () => {
    const { selectDevice } = renderControls({ devices });
    selectDevice.mockRejectedValue(new MediaError('in-use', 'O microfone está em uso.'));
    await click('Dispositivos');
    await act(async () => {
      fireEvent.change(select('Microfone'), { target: { value: 'mic-1' } });
    });
    expect(screen.getByRole('alert').textContent).toBe('O microfone está em uso.');
  });

  it('fecha com Esc, devolvendo o foco, ou com um clique fora', async () => {
    renderControls({ devices });
    await click('Dispositivos');
    expect(document.activeElement).toBe(select('Microfone'));
    fireEvent.keyDown(select('Microfone'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button('Dispositivos'));

    await click('Dispositivos');
    fireEvent.pointerDown(select('Microfone'));
    expect(screen.queryByRole('dialog')).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
