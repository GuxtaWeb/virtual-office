'use client';

import {
  FLOOR_KINDS,
  FLOOR_LABELS,
  FURNITURE_CATALOG,
  FURNITURE_KINDS,
  WALL_KINDS,
  WALL_LABELS,
} from '@vo/shared';
import { buttonChip } from '@/components/ui';
import { selectedFurniture, type EditorAction, type EditorState } from './editor-state';
import { Hint, ICON, Icon, Thumbnail, ToolButton } from './palette';

export interface PanelProps {
  state: EditorState;
  dispatch(action: EditorAction): void;
}

const swatch = 'h-8 w-14';

export function FloorPanel({ state, dispatch }: PanelProps) {
  const tool = state.floorTool;
  return (
    <>
      <div className="space-y-1.5">
        {FLOOR_KINDS.map((kind) => (
          <ToolButton
            key={kind}
            pressed={tool === kind}
            onClick={() => dispatch({ type: 'floor-tool', tool: kind })}
          >
            <Thumbnail layer="floor" kind={kind} className={swatch} />
            {FLOOR_LABELS[kind]}
          </ToolButton>
        ))}
        <ToolButton
          pressed={tool === 'erase'}
          onClick={() => dispatch({ type: 'floor-tool', tool: 'erase' })}
        >
          <span className={`${swatch} grid place-items-center`}>
            <Icon d={ICON.erase} className="size-5" />
          </span>
          Apagar
        </ToolButton>
      </div>
      <Hint>
        {tool === 'spawn'
          ? 'Clique no tile onde as pessoas devem aparecer ao entrar.'
          : 'Arraste para pintar. Com Shift, preenche o retângulo.'}
      </Hint>
      <div className="border-t border-ink-700/70 pt-3">
        <ToolButton
          pressed={tool === 'spawn'}
          onClick={() => dispatch({ type: 'floor-tool', tool: 'spawn' })}
        >
          <span className={`${swatch} grid place-items-center text-ember-400`}>
            <Icon d={ICON.door} className="size-5" />
          </span>
          Ponto de entrada
        </ToolButton>
      </div>
    </>
  );
}

export function WallsPanel({ state, dispatch }: PanelProps) {
  const tool = state.wallTool;
  return (
    <>
      <div className="space-y-1.5">
        {WALL_KINDS.map((kind) => (
          <ToolButton
            key={kind}
            pressed={tool === kind}
            onClick={() => dispatch({ type: 'wall-tool', tool: kind })}
          >
            <Thumbnail layer="wall" kind={kind} className="h-14 w-14" />
            {WALL_LABELS[kind]}
          </ToolButton>
        ))}
        <ToolButton
          pressed={tool === 'erase'}
          onClick={() => dispatch({ type: 'wall-tool', tool: 'erase' })}
        >
          <span className="grid h-8 w-14 place-items-center">
            <Icon d={ICON.erase} className="size-5" />
          </span>
          Apagar
        </ToolButton>
      </div>
      <Hint>
        Arraste para {tool === 'erase' ? 'derrubar' : 'erguer'}. Com Shift, vale para o retângulo.
      </Hint>
    </>
  );
}

export function FurniturePanel({ state, dispatch }: PanelProps) {
  const selected = selectedFurniture(state);
  const { placing } = state;
  const inHand = placing ?? selected?.kind;
  return (
    <>
      <div className="space-y-2 rounded-lg bg-ink-950/60 p-2.5 ring-1 ring-ink-700/70">
        <p className="text-xs text-ink-200">
          {inHand ? (
            <>
              <span className="font-semibold text-ink-50">{FURNITURE_CATALOG[inHand].label}</span>
              {placing ? ' · clique para pôr' : ' · arraste para mover'}
            </>
          ) : (
            'Escolha um móvel, ou clique num do mapa.'
          )}
        </p>
        <div className="flex gap-1.5">
          <button
            type="button"
            title="R"
            disabled={!inHand}
            onClick={() => dispatch({ type: 'rotate' })}
            className={`${buttonChip} flex-1`}
          >
            <Icon d={ICON.rotate} className="size-3.5" />
            Girar
          </button>
          <button
            type="button"
            title="Delete"
            disabled={!selected}
            onClick={() => dispatch({ type: 'delete' })}
            className={`${buttonChip} flex-1`}
          >
            <Icon d={ICON.trash} className="size-3.5" />
            Apagar
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {FURNITURE_KINDS.map((kind) => (
          <ToolButton
            key={kind}
            layout="tile"
            pressed={placing === kind}
            onClick={() => dispatch({ type: 'place-kind', kind })}
          >
            <Thumbnail layer="furniture" kind={kind} className="h-16 w-full" />
            <span className="mt-1 leading-tight">{FURNITURE_CATALOG[kind].label}</span>
          </ToolButton>
        ))}
      </div>
    </>
  );
}
