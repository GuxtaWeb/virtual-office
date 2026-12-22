'use client';

import type { ZoneDef, ZoneKind } from '@vo/shared';
import { useRef, useState, type FormEvent } from 'react';
import { buttonChip, inputBase, inputValid } from '@/components/ui';
import { currentMap, selectedZone } from './editor-state';
import { Hint, ICON, Icon, ToolButton } from './palette';
import type { PanelProps } from './panels';
import { cssColor, zoneColor } from './zone-colors';

const NAME_MAX = 40;
const KIND_LABEL: Record<ZoneKind, string> = { OPEN: 'Aberta', PRIVATE: 'Privada' };
const field = `${inputBase} ${inputValid} min-w-0 px-2.5 py-1.5 text-sm`;

/**
 * Id novo e sorteado, e não tirado do nome: o histórico do chat é guardado pelo id, e uma sala
 * nova não pode herdar a conversa de uma apagada que tinha o mesmo nome.
 */
function newZoneId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `sala-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function ZonesPanel({ state, dispatch }: PanelProps) {
  const { zones } = currentMap(state);
  const selected = selectedZone(state);
  return (
    <>
      {zones.length > 0 ? (
        <ul className="space-y-1.5">
          {zones.map((zone, i) => (
            <li key={zone.id}>
              <ToolButton
                pressed={zone.id === selected?.id}
                onClick={() => dispatch({ type: 'select-zone', zoneId: zone.id })}
              >
                <span
                  aria-hidden="true"
                  className="size-3 shrink-0 rounded-sm"
                  style={{ backgroundColor: cssColor(zoneColor(i)) }}
                />
                <span className="min-w-0 flex-1 truncate text-left">{zone.name}</span>
                <span className="text-[0.65rem] text-ink-300">{KIND_LABEL[zone.kind]}</span>
              </ToolButton>
              {zone.id === selected?.id ? (
                <ZoneTools zone={zone} state={state} dispatch={dispatch} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <Hint>
          Este mapa ainda não tem salas. Cada sala tem o seu chat, e a privada tem conversa só para
          quem está dentro.
        </Hint>
      )}
      <NewZone onCreate={(zone) => dispatch({ type: 'create-zone', zone })} />
    </>
  );
}

function ZoneTools({ zone, state, dispatch }: PanelProps & { zone: ZoneDef }) {
  const { zoneTool } = state;
  const { id, name, kind, tiles } = zone;
  return (
    <div className="mt-1.5 space-y-2 rounded-lg bg-ink-950/60 p-2.5 ring-1 ring-ink-700/70">
      <div className="grid grid-cols-2 gap-1.5">
        <ToolButton
          layout="option"
          pressed={zoneTool === 'paint'}
          onClick={() => dispatch({ type: 'zone-tool', tool: 'paint' })}
        >
          Pintar área
        </ToolButton>
        <ToolButton
          layout="option"
          pressed={zoneTool === 'erase'}
          onClick={() => dispatch({ type: 'zone-tool', tool: 'erase' })}
        >
          Tirar área
        </ToolButton>
      </div>
      <Hint>
        {tiles.length === 0
          ? 'Arraste no mapa para marcar a área da sala.'
          : `${tiles.length} ${tiles.length === 1 ? 'tile' : 'tiles'}. Arraste no mapa; com Shift, vale para o retângulo.`}
      </Hint>
      {/* A chave traz de volta o nome atual quando ele muda por fora (Desfazer). */}
      <ZoneName
        key={name}
        name={name}
        onRename={(next) => dispatch({ type: 'edit-zone', zone: { id, kind, name: next } })}
      />
      <KindPicker
        label="Tipo da sala"
        kind={kind}
        onChange={(next) => dispatch({ type: 'edit-zone', zone: { id, name, kind: next } })}
      />
      <button
        type="button"
        title="Apagar esta sala"
        onClick={() => dispatch({ type: 'delete-zone' })}
        className={`${buttonChip} w-full`}
      >
        <Icon d={ICON.trash} className="size-3.5" />
        Apagar
      </button>
    </div>
  );
}

/** O nome vale ao sair do campo ou no Enter: um passo só no "Desfazer", e não um por letra. */
function ZoneName({ name, onRename }: { name: string; onRename(name: string): void }) {
  const [value, setValue] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  function finish() {
    const next = value.trim();
    if (next === '') setValue(name);
    else if (next !== name) onRename(next);
  }
  return (
    <input
      ref={input}
      type="text"
      aria-label="Nome da sala"
      value={value}
      maxLength={NAME_MAX}
      autoComplete="off"
      onChange={(event) => setValue(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') input.current?.blur();
        if (event.key === 'Escape') setValue(name);
      }}
      className={field}
    />
  );
}

function KindPicker({
  label,
  kind,
  onChange,
}: {
  label: string;
  kind: ZoneKind;
  onChange(kind: ZoneKind): void;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-1.5">
      {(['OPEN', 'PRIVATE'] as const).map((option) => (
        <ToolButton
          key={option}
          layout="option"
          pressed={kind === option}
          onClick={() => onChange(option)}
        >
          {KIND_LABEL[option]}
        </ToolButton>
      ))}
    </div>
  );
}

function NewZone({ onCreate }: { onCreate(zone: Omit<ZoneDef, 'tiles'>): void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ZoneKind>('PRIVATE');
  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim() === '') return;
    onCreate({ id: newZoneId(), name: name.trim(), kind });
    setName('');
  }
  return (
    <form
      onSubmit={submit}
      aria-label="Nova sala"
      className="space-y-2 border-t border-ink-700/70 pt-3"
    >
      <input
        type="text"
        aria-label="Nome da nova sala"
        placeholder="Nome da nova sala"
        value={name}
        maxLength={NAME_MAX}
        autoComplete="off"
        onChange={(event) => setName(event.target.value)}
        className={field}
      />
      <KindPicker label="Tipo da nova sala" kind={kind} onChange={setKind} />
      <button type="submit" disabled={name.trim() === ''} className={`${buttonChip} w-full`}>
        Criar sala
      </button>
    </form>
  );
}
