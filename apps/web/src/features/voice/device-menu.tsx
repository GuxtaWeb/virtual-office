'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { buttonChip, floatingPanel, inputBase, inputValid } from '@/components/ui';
import { VoiceIcon } from './icons';
import { MediaError, useOfficeMedia, type MediaDeviceRole } from './office-media';

const FIELDS: readonly { role: MediaDeviceRole; label: string; hint: string }[] = [
  { role: 'microphone', label: 'Microfone', hint: 'Ligue o microfone uma vez para escolher.' },
  {
    role: 'speaker',
    label: 'Alto-falante',
    hint: 'Ligue o microfone uma vez para escolher. Alguns navegadores só usam o padrão.',
  },
  { role: 'camera', label: 'Câmera', hint: 'Ligue a câmera uma vez para escolher.' },
];

/** Botão "Dispositivos" e o painel que escolhe microfone, alto-falante e câmera. */
export function DeviceMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLSelectElement>('select:enabled')?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (!open || event.key !== 'Escape') return;
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div ref={root} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        aria-label="Dispositivos"
        title="Dispositivos"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
        className={`${buttonChip} size-10 p-0! aria-expanded:bg-ink-700`}
      >
        <VoiceIcon name="devices" />
      </button>
      {open ? <DevicePanel id={panelId} /> : null}
    </div>
  );
}

function DevicePanel({ id }: { id: string }) {
  const { devices, selectedDevices, selectDevice } = useOfficeMedia();
  const [error, setError] = useState<string | null>(null);

  async function choose(role: MediaDeviceRole, deviceId: string) {
    try {
      await selectDevice(role, deviceId);
      setError(null);
    } catch (failure) {
      setError(
        failure instanceof MediaError
          ? failure.message
          : 'Não foi possível trocar o dispositivo. Tente de novo.',
      );
    }
  }

  return (
    <div
      id={id}
      role="dialog"
      aria-label="Dispositivos"
      className={`${floatingPanel} absolute bottom-full left-0 z-10 mb-5 flex w-72 flex-col gap-3 p-3`}
    >
      {FIELDS.map(({ role, label, hint }) => {
        const options = devices[role];
        const fieldId = `${id}-${role}`;
        const empty = options.length === 0;
        return (
          <div key={role} className="flex flex-col gap-1">
            <label htmlFor={fieldId} className="text-xs font-semibold text-ink-200">
              {label}
            </label>
            <select
              id={fieldId}
              value={selectedDevices[role] ?? ''}
              disabled={empty}
              aria-describedby={empty ? `${fieldId}-hint` : undefined}
              onChange={(event) => void choose(role, event.target.value)}
              className={`${inputBase} ${inputValid} py-2! text-xs disabled:opacity-60`}
            >
              <option value="">Padrão do navegador</option>
              {options.map((device) => (
                <option key={device.id} value={device.id}>
                  {device.label}
                </option>
              ))}
            </select>
            {empty ? (
              <p id={`${fieldId}-hint`} className="text-xs text-ink-300">
                {hint}
              </p>
            ) : null}
          </div>
        );
      })}
      {error ? (
        <p role="alert" className="text-xs text-rose-200">
          {error}
        </p>
      ) : null}
    </div>
  );
}
