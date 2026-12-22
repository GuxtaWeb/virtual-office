'use client';

import type { AvatarAppearance } from '@vo/shared';
import { useRef, useState, type KeyboardEvent } from 'react';
import { AvatarCanvas } from './avatar-canvas';
import { EDITOR_TABS } from './options';

const focus = 'outline-offset-2 focus-visible:outline-2 focus-visible:outline-lagoon-300';
const selectedRing = 'ring-2 ring-lagoon-400';
const idleRing = 'ring-1 ring-ink-700 hover:ring-ink-500';

interface CustomizerProps {
  appearance: AvatarAppearance;
  onChange(next: AvatarAppearance): void;
}

/** Abas das camadas, cada uma com a grade de peças e a paleta. */
export function Customizer({ appearance, onChange }: CustomizerProps) {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tab = EDITOR_TABS[active]!;

  function onTabKeyDown(event: KeyboardEvent) {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const next = (active + by + EDITOR_TABS.length) % EDITOR_TABS.length;
    setActive(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="Partes do avatar"
        className="flex flex-wrap gap-1 rounded-xl bg-ink-900 p-1 ring-1 ring-ink-800"
      >
        {EDITOR_TABS.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`avatar-tab-${item.id}`}
            aria-selected={index === active}
            aria-controls="avatar-panel"
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={onTabKeyDown}
            className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${focus} ${
              index === active
                ? 'bg-lagoon-400 text-ink-950'
                : 'text-ink-200 hover:bg-ink-800 hover:text-ink-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id="avatar-panel"
        aria-labelledby={`avatar-tab-${tab.id}`}
        className="space-y-5"
      >
        {tab.pieces ? (
          <div
            role="group"
            aria-label={tab.pieces.title}
            className="grid grid-cols-3 gap-2 sm:grid-cols-4"
          >
            {tab.pieces.items.map((piece) => {
              const selected = tab.pieces!.selected(appearance) === piece.id;
              return (
                <button
                  key={piece.id}
                  type="button"
                  aria-label={piece.label}
                  aria-pressed={selected}
                  onClick={() => onChange(tab.pieces!.apply(appearance, piece.id))}
                  className={`flex flex-col items-center gap-1 rounded-xl bg-ink-900 px-2 pb-2 ${focus} ${
                    selected ? selectedRing : idleRing
                  }`}
                >
                  <AvatarCanvas
                    appearance={tab.pieces!.apply(appearance, piece.id)}
                    direction="SE"
                    frame={0}
                    scale={2}
                  />
                  <span className="text-xs text-ink-200">{piece.label}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        <div>
          <p className="mb-2 text-sm font-medium text-ink-200">{tab.palette.title}</p>
          <div role="group" aria-label={tab.palette.title} className="flex flex-wrap gap-2.5">
            {tab.palette.items.map((swatch) => {
              const selected = tab.palette.selected(appearance) === swatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={swatch.label}
                  aria-pressed={selected}
                  title={swatch.label}
                  onClick={() => onChange(tab.palette.apply(appearance, swatch.id))}
                  style={{ backgroundColor: swatch.hex }}
                  className={`size-9 rounded-full ${focus} ${
                    selected ? 'ring-2 ring-lagoon-300 ring-offset-2 ring-offset-ink-950' : idleRing
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
