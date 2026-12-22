/** Ícones da câmera, da reunião e da tela, em pixel art própria (grade de 12 × 12). */
const PATHS = {
  camera: 'M1 3h7v6H1V3Zm8 2h1V4h1v4h-1V7H9V5Z',
  mic: 'M5 1h2v5H5V1ZM3 4h1v3h4V4h1v4H7v2h2v1H3v-1h2V8H3V4Z',
  screen: 'M1 1h10v8H1V1Zm1 1v6h8V2H2Zm3 1h2v1h1v1H7v2H5V5H4V4h1V3ZM3 10h6v1H3v-1Z',
  stopScreen:
    'M1 1h10v8H1V1Zm1 1v6h8V2H2Zm2 1h1v1h2V3h1v1H7v2h1v1H7V6H5v1H4V6h1V4H4V3Zm-1 7h6v1H3v-1Z',
  leave: 'M1 1h6v2H6V2H2v8h4V9h1v2H1V1Zm7 2h1v1h1v1h1v2h-1v1H9v1H8V7H4V5h4V3Z',
  people: 'M3 2h3v3H3V2ZM2 6h5v4H2V6Zm6-3h2v2H8V3Zm0 3h3v3H8V6Z',
  map: 'M5 3h2v1h2v1h2v2H9v1H7v1H5V8H3V7H1V5h2V4h2V3Z',
  meeting: 'M1 2h4v3H1V2Zm6 0h4v3H7V2ZM1 7h4v3H1V7Zm6 0h4v3H7V7Z',
  expand: 'M1 1h4v1H2v3H1V1Zm6 0h4v4h-1V2H7V1ZM1 7h1v3h3v1H1V7Zm9 0h1v4H7v-1h3V7Z',
  shrink: 'M4 1h1v4H1V4h3V1Zm3 0h1v3h3v1H7V1ZM1 7h4v4H4V8H1V7Zm6 0h4v1H8v3H7V7Z',
} as const;

/** Risco de "desligado", do canto de cima à esquerda ao de baixo à direita. */
const SLASH =
  'M0 0h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h-1v-1h-1v-1H9V9H8V8H7V7H6V6H5V5H4V4H3V3H2V2H1V1H0V0Z';

interface PixelIconProps {
  name: keyof typeof PATHS;
  /** Riscado: o que o ícone representa está desligado. */
  off?: boolean;
  className?: string;
}

/** Decorativo: quem usa dá o nome acessível. Em múltiplos de 12 px, os pixels ficam nítidos. */
export function PixelIcon({ name, off = false, className = 'size-3' }: PixelIconProps) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
      shapeRendering="crispEdges"
      fill="currentColor"
    >
      <path d={PATHS[name]} fillRule="evenodd" opacity={off ? 0.55 : undefined} />
      {off ? <path d={SLASH} /> : null}
    </svg>
  );
}
