'use client';

import { currentTile, type OfficeSnapshot, type TilePos } from '@vo/shared';
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from 'react';
import { buttonChip, buttonPrimary, buttonSecondary, floatingPanel } from '@/components/ui';
import { useOfficeSession } from '@/features/realtime';
import { Dialog } from './dialog';
import {
  createEditorState,
  currentMap,
  ghostOf,
  isDirty,
  reduceEditor,
  type EditorState,
  type EditorTab,
} from './editor-state';
import { canRedo, canUndo } from './history';
import { ICON, Icon } from './palette';
import { FloorPanel, FurniturePanel, WallsPanel } from './panels';
import { useLeaveGuard } from './use-leave-guard';
import { useMapEditorGame } from './use-map-editor-game';
import { useSaveMap } from './use-save-map';
import { zoneColor } from './zone-colors';
import { ZonesPanel } from './zones-panel';

export interface MapEditorProps {
  /** Volta para o escritório. */
  onClose(): void;
}

const TABS: readonly { id: EditorTab; label: string }[] = [
  { id: 'floor', label: 'Piso' },
  { id: 'walls', label: 'Paredes' },
  { id: 'furniture', label: 'Móveis' },
  { id: 'zones', label: 'Salas' },
];
const PANELS = {
  floor: FloorPanel,
  walls: WallsPanel,
  furniture: FurniturePanel,
  zones: ZonesPanel,
} as const;

/** Quadrado: só um ícone ou o zoom. */
const iconButton = `${buttonChip} size-7 tabular-nums`;

const MESSAGE_MS = 3_500;
const PAINT = 0x5eead4;
const ERASE = 0xff6b6b;
const SPAWN = 0xffa36d;

/**
 * Editor do mapa, no lugar do jogo e com a sessão viva (a conversa continua). Só `OWNER` e `ADMIN`
 * chegam aqui, mas quem garante isso é a API, ao salvar.
 */
export function MapEditor({ onClose }: MapEditorProps) {
  const { snapshot, players, selfUserId, serverNow } = useOfficeSession();
  // Onde a pessoa está ao abrir: é o meio da tela, como no jogo.
  const [center] = useState<TilePos | null>(() => {
    const self = selfUserId ? players.get(selfUserId) : undefined;
    return self ? currentTile(self.move, serverNow()) : null;
  });
  // O botão "Editar mapa" só aparece com o escritório aberto.
  if (!snapshot) return null;
  return (
    <Editor
      key={snapshot.office.id}
      snapshot={snapshot}
      center={center ?? snapshot.map.spawn}
      onClose={onClose}
    />
  );
}

/** Onde a ferramenta vai agir: a cor do tile sob o ponteiro, ou `null` se não pinta tile. */
function cursorOf(state: EditorState): number | null {
  switch (state.tab) {
    case 'floor':
      if (state.floorTool === 'spawn') return SPAWN;
      return state.floorTool === 'erase' ? ERASE : PAINT;
    case 'walls':
      return state.wallTool === 'erase' ? ERASE : PAINT;
    case 'zones': {
      if (state.zoneTool === 'erase') return ERASE;
      const index = currentMap(state).zones.findIndex((zone) => zone.id === state.zoneId);
      return index < 0 ? PAINT : zoneColor(index);
    }
    case 'furniture':
      return null;
  }
}

/** A pessoa está escrevendo: as teclas são do campo. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element?.tagName) return false;
  return element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName);
}

function Editor({
  snapshot,
  center,
  onClose,
}: {
  snapshot: OfficeSnapshot;
  center: TilePos;
  onClose(): void;
}) {
  const { status } = useOfficeSession();
  const [state, dispatch] = useReducer(reduceEditor, null, () =>
    createEditorState(snapshot.map, snapshot.mapVersion),
  );
  const { tab, history, message, baseVersion } = state;
  const map = currentMap(state);
  const dirty = isDirty(state);
  const saving = useSaveMap(snapshot.office.id, ({ map: sent, version }) =>
    dispatch({ type: 'saved', map: sent, version }),
  );
  const busy = saving.state.status === 'saving';
  const conflict = saving.state.status === 'conflict' ? saving.state.theirs : null;

  // Outra pessoa salvou. Sem nada por salvar aqui, o editor acompanha; senão, quem decide é a
  // pessoa, ao salvar. Durante um envio, a versão nova pode ser a que está sendo salva.
  const outdated = snapshot.mapVersion > baseVersion && !busy;
  if (outdated && !dirty && !conflict && !state.gesture) {
    dispatch({
      type: 'load',
      map: snapshot.map,
      version: snapshot.mapVersion,
      notice: 'Outra pessoa salvou o mapa. Esta já é a versão nova.',
    });
  }

  // ---------------------------------------------------------------- motor

  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const { game, failed } = useMapEditorGame(canvas, {
    map,
    center,
    onPointer: (event) => dispatch({ type: 'pointer', event }),
    onZoomChange: setZoom,
  });

  useEffect(() => game?.setMap(map), [game, map]);

  const { zones } = map;
  const colored = useMemo(
    () => (tab === 'zones' ? zones.map((zone, i) => ({ ...zone, color: zoneColor(i) })) : []),
    [tab, zones],
  );
  useEffect(() => game?.setZones(colored), [game, colored]);

  const cursor = cursorOf(state);
  const pickWalls = tab === 'walls' && state.wallTool === 'erase';
  const seeThrough = tab === 'floor' || tab === 'zones';
  useEffect(
    () => game?.setTool({ seeThrough, pickWalls, cursor }),
    [game, seeThrough, pickWalls, cursor],
  );

  const { placing, rotation, pointer, gesture } = state;
  const ghost = useMemo(
    () => ghostOf({ placing, rotation, pointer, gesture, history }),
    [placing, rotation, pointer, gesture, history],
  );
  useEffect(() => game?.setGhost(ghost), [game, ghost]);
  useEffect(() => game?.setSelection(state.selectedId), [game, state.selectedId]);

  // ---------------------------------------------------------------- salvar e sair

  const guard = useLeaveGuard(dirty, section);
  const asking = guard.asking || conflict !== null;

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => dispatch({ type: 'dismiss' }), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (asking || event.defaultPrevented || event.isComposing || isTyping(event.target)) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      dispatch({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (key === 'r' && !event.repeat) dispatch({ type: 'rotate' });
      else if (key === 'delete' || key === 'backspace') dispatch({ type: 'delete' });
      else if (key === 'escape') dispatch({ type: 'escape' });
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const Panel = PANELS[tab];
  const saved = busy ? 'Salvando…' : dirty ? 'Mudanças por salvar' : 'Tudo salvo';

  return (
    <section ref={section} aria-label="Editor de mapa" className="absolute inset-0 bg-ink-950">
      <div ref={canvas} className="absolute inset-0 overflow-hidden" />
      {!game ? (
        <p
          role="status"
          className="absolute top-1/2 left-1/2 -translate-1/2 rounded-lg bg-ink-900/90 px-4 py-2 text-sm text-ink-200 ring-1 ring-ink-700"
        >
          {failed
            ? 'Não foi possível abrir o editor neste navegador.'
            : 'Abrindo o editor do mapa…'}
        </p>
      ) : null}

      <aside
        aria-label="Ferramentas do editor"
        className={`${floatingPanel} absolute top-17 bottom-20 left-3 flex w-64 flex-col overflow-hidden`}
      >
        <div className="space-y-2 border-b border-ink-700/70 p-2.5">
          <div className="flex items-center gap-1.5">
            <p role="status" className="min-w-0 flex-1 truncate pl-0.5 text-xs text-ink-300">
              <span className="sr-only">Mapa: </span>
              {saved}
            </p>
            <button
              type="button"
              aria-label="Desfazer"
              title="Desfazer (Ctrl+Z)"
              disabled={!canUndo(history)}
              onClick={() => dispatch({ type: 'undo' })}
              className={iconButton}
            >
              <Icon d={ICON.undo} />
            </button>
            <button
              type="button"
              aria-label="Refazer"
              title="Refazer (Ctrl+Y)"
              disabled={!canRedo(history)}
              onClick={() => dispatch({ type: 'redo' })}
              className={iconButton}
            >
              <Icon d={ICON.redo} />
            </button>
            <button
              type="button"
              aria-label={zoom === 1 ? 'Aproximar' : 'Afastar'}
              title={zoom === 1 ? 'Aproximar (Ctrl + roda)' : 'Afastar (Ctrl + roda)'}
              disabled={!game}
              onClick={() => game?.setZoom(zoom === 1 ? 2 : 1)}
              className={iconButton}
            >
              {zoom}×
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!dirty || busy}
              onClick={() => void saving.save(history.present, baseVersion)}
              className={`${buttonPrimary} h-8`}
            >
              Salvar
            </button>
            <button
              type="button"
              onClick={() => guard.request(onClose)}
              className={`${buttonSecondary} h-8`}
            >
              Fechar
            </button>
          </div>
          {saving.state.status === 'error' ? (
            <p role="alert" className="text-xs text-rose-200">
              {saving.state.message}
            </p>
          ) : null}
          {status === 'replaced' ? (
            <p className="text-xs text-ember-300">
              O escritório foi aberto em outra aba. O que você fez aqui ainda pode ser salvo.
            </p>
          ) : outdated && dirty ? (
            <p className="text-xs text-ember-300">
              Outra pessoa salvou uma versão nova. Ao salvar, você escolhe qual fica.
            </p>
          ) : null}
        </div>

        <Tabs tab={tab} onChange={(next) => dispatch({ type: 'tab', tab: next })} />
        <div
          role="tabpanel"
          id="editor-painel"
          aria-labelledby={`editor-aba-${tab}`}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5"
        >
          <Panel state={state} dispatch={dispatch} />
        </div>
        <p className="border-t border-ink-700/70 px-2.5 py-2 text-[0.7rem] leading-snug text-ink-400">
          Mover o mapa: setas, roda ou botão direito.
        </p>
      </aside>

      {message ? (
        // No espaço livre entre o painel e o chat, quando ele está aberto.
        <div className="pointer-events-none absolute right-3 bottom-20 left-70 flex justify-center group-has-[[data-chat-panel]]/office:right-86">
          <p
            role="status"
            className="rounded-lg bg-ink-900/95 px-3 py-1.5 text-sm text-ink-100 ring-1 ring-ink-600"
          >
            {message.text}
          </p>
        </div>
      ) : null}

      {conflict ? (
        <Dialog
          title="Alguém salvou outra versão enquanto você editava"
          onCancel={saving.reset}
          actions={
            <>
              <button type="button" onClick={saving.reset} className={buttonSecondary}>
                Continuar editando
              </button>
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: 'load', ...conflict });
                  saving.reset();
                }}
                className={buttonSecondary}
              >
                Abrir a versão nova
              </button>
              <button
                type="button"
                onClick={() => void saving.save(history.present, conflict.version)}
                className={buttonPrimary}
              >
                Salvar a minha por cima
              </button>
            </>
          }
        >
          <p>
            Abrir a versão nova descarta as suas mudanças. Salvar a sua por cima descarta as da
            outra pessoa.
          </p>
        </Dialog>
      ) : guard.asking ? (
        <Dialog
          title="Sair sem salvar?"
          onCancel={guard.stay}
          actions={
            <>
              <button type="button" onClick={guard.stay} className={buttonSecondary}>
                Continuar editando
              </button>
              <button type="button" onClick={guard.confirm} className={buttonPrimary}>
                Descartar e sair
              </button>
            </>
          }
        >
          <p>As mudanças que você fez no mapa e não salvou serão perdidas.</p>
        </Dialog>
      ) : null}
    </section>
  );
}

function Tabs({ tab, onChange }: { tab: EditorTab; onChange(tab: EditorTab): void }) {
  const buttons = useRef(new Map<EditorTab, HTMLButtonElement>());
  return (
    <div role="tablist" aria-label="Ferramentas" className="flex gap-1 px-2 pt-2">
      {TABS.map(({ id, label }, i) => (
        <button
          key={id}
          ref={(button) => {
            if (button) buttons.current.set(id, button);
          }}
          type="button"
          role="tab"
          id={`editor-aba-${id}`}
          aria-controls="editor-painel"
          aria-selected={tab === id}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={(event) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            const next = TABS[(i + step + TABS.length) % TABS.length]!.id;
            onChange(next);
            buttons.current.get(next)?.focus();
          }}
          className={`flex-1 rounded-md px-1 py-1.5 text-xs font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-lagoon-300 ${
            tab === id ? 'bg-ink-700 text-ink-50' : 'text-ink-300 hover:bg-ink-800'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
