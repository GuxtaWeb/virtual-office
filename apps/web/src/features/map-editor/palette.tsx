'use client';

import { renderThumbnail, type PaletteItem } from '@vo/game';
import { memo, useEffect, useRef, type ReactNode } from 'react';

const focus =
  'outline-offset-2 focus-visible:outline-2 focus-visible:outline-lagoon-300 disabled:cursor-not-allowed disabled:opacity-50';

const SHAPES = {
  row: 'gap-2.5 px-2 py-1',
  tile: 'flex-col justify-between p-1.5 text-center',
  option: 'justify-center px-2 py-1.5',
} as const;

/** Botão que liga uma ferramenta; ligado, fica marcado. */
export function ToolButton({
  pressed,
  onClick,
  children,
  layout = 'row',
}: {
  pressed: boolean;
  onClick(): void;
  children: ReactNode;
  layout?: 'row' | 'tile' | 'option';
}) {
  const shape = SHAPES[layout];
  const color = pressed
    ? 'bg-lagoon-500/20 text-ink-50 ring-lagoon-400'
    : 'text-ink-200 ring-ink-700 hover:bg-ink-800 hover:text-ink-50';
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`flex w-full min-w-0 items-center rounded-lg text-xs font-medium ring-1 transition-colors ${shape} ${color} ${focus}`}
    >
      {children}
    </button>
  );
}

/** Miniatura desenhada pelo motor: é a mesma arte do mapa. */
export const Thumbnail = memo(function Thumbnail({
  layer,
  kind,
  className,
}: PaletteItem & { className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const canvas = renderThumbnail({ layer, kind } as PaletteItem);
    canvas.className = 'max-h-full max-w-full';
    // Quase sempre reduzida, e não ampliada: sem suavizar, perderia linhas inteiras do desenho.
    canvas.style.imageRendering = 'auto';
    ref.current?.replaceChildren(canvas);
  }, [layer, kind]);
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center ${className}`}
    />
  );
});

/** Desenho simples (24 × 24) para o que não é um item do catálogo. */
export function Icon({ d, className = 'size-4' }: { d: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

export const ICON = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  erase: 'm7 20-4-4a2 2 0 0 1 0-3L13 3a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-9 9H7ZM9 7l8 8M12 20h9',
  rotate: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  door: 'M5 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17M3 21h18M12.5 12v.01',
} as const;

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-ink-300">{children}</p>;
}
