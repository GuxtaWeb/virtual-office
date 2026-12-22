'use client';

export interface MapEditorProps {
  /** Volta para o escritório. */
  onClose(): void;
}

/** Stub do Coordenador (pontos de integração da Fase 4): o editor é do Editor de mapas (F4-ME-01). */
export function MapEditor({ onClose }: MapEditorProps) {
  return (
    <section aria-label="Editor de mapa" className="absolute inset-0 grid place-items-center">
      <button type="button" onClick={onClose}>
        Fechar
      </button>
    </section>
  );
}
