/** Ícones da voz em pixel art própria (grade de 12 × 12), no estilo dos do Vídeo. */
const PATHS = {
  mic: 'M5 1h2v5H5V1ZM3 4h1v3h4V4h1v4H7v2h2v1H3v-1h2V8H3V4Z',
  sound: 'M1 4h2V3h1V2h1v8H4V9H3V8H1V4Zm6 0h1v4H7V4Zm2-2h1v8H9V2Z',
  devices:
    'M1 2h5V1h2v1h3v1H8v1H6V3H1V2Zm0 4h2V5h2v1h6v1H5v1H3V7H1V6Zm0 4h6V9h2v1h2v1H9v1H7v-1H1v-1Z',
} as const;

/** Risco de "desligado", do canto de cima à esquerda ao de baixo à direita. */
const SLASH =
  'M0 0h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h-1v-1h-1v-1H9V9H8V8H7V7H6V6H5V5H4V4H3V3H2V2H1V1H0V0Z';

interface VoiceIconProps {
  name: keyof typeof PATHS;
  /** Riscado: o que o ícone representa está desligado. */
  off?: boolean;
}

/** Decorativo: quem usa dá o nome acessível. Com 24 px, cada pixel da grade fica nítido. */
export function VoiceIcon({ name, off = false }: VoiceIconProps) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
      className="size-6 shrink-0"
      shapeRendering="crispEdges"
      fill="currentColor"
    >
      <path d={PATHS[name]} opacity={off ? 0.55 : undefined} />
      {off ? <path d={SLASH} /> : null}
    </svg>
  );
}
