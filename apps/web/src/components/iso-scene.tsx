/**
 * Ilustração isométrica da página inicial, desenhada em SVG (arte própria).
 * Mesma projeção do jogo: tile 64×32, centro do tile (x, y) em ((x − y)·32, (x + y)·16).
 */

type Pt = readonly [number, number];

const center = (x: number, y: number): Pt => [(x - y) * 32, (x + y) * 16];
const pts = (list: readonly Pt[]) => list.map(([x, y]) => `${x},${y}`).join(' ');
const up = ([x, y]: Pt, h: number): Pt => [x, y - h];

/** Losango de uma área de tiles (canto x0,y0, tamanho w×h), com recuo em tiles. */
function area(x0: number, y0: number, w: number, h: number, inset = 0): Pt[] {
  return [
    center(x0 - 0.5 + inset, y0 - 0.5 + inset),
    center(x0 + w - 0.5 - inset, y0 - 0.5 + inset),
    center(x0 + w - 0.5 - inset, y0 + h - 0.5 - inset),
    center(x0 - 0.5 + inset, y0 + h - 0.5 - inset),
  ];
}

function Box(props: {
  x: number;
  y: number;
  w: number;
  h: number;
  height: number;
  inset?: number;
  lift?: number;
  top: string;
  left: string;
  right: string;
}) {
  const [back, rightC, front, leftC] = area(props.x, props.y, props.w, props.h, props.inset).map(
    (p) => up(p, props.lift ?? 0),
  ) as [Pt, Pt, Pt, Pt];
  const t = props.height;
  return (
    <g>
      <polygon points={pts([up(leftC, t), up(front, t), front, leftC])} fill={props.left} />
      <polygon points={pts([up(rightC, t), up(front, t), front, rightC])} fill={props.right} />
      <polygon
        points={pts([up(back, t), up(rightC, t), up(front, t), up(leftC, t)])}
        fill={props.top}
      />
    </g>
  );
}

function Person({ x, y, shirt, hair }: { x: number; y: number; shirt: string; hair: string }) {
  const [cx, cy] = center(x, y);
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={11} ry={4.5} fill="#000" opacity={0.28} />
      <rect x={cx - 6} y={cy - 12} width={5} height={12} rx={2} fill="var(--color-ink-700)" />
      <rect x={cx + 1} y={cy - 12} width={5} height={12} rx={2} fill="var(--color-ink-700)" />
      <rect x={cx - 8} y={cy - 30} width={16} height={20} rx={5} fill={shirt} />
      <circle cx={cx} cy={cy - 38} r={8} fill="#e8b48a" />
      <path d={`M ${cx - 8.5} ${cy - 39} a 8.5 8.5 0 0 1 17 0 l -2 -1 l -13 0 z`} fill={hair} />
    </g>
  );
}

const FLOOR = Array.from({ length: 49 }, (_, i) => ({ x: i % 7, y: Math.floor(i / 7) }));

export function IsoScene({ className }: { className?: string }) {
  const [ax, ay] = center(2, 4);
  const [bx, by] = center(4, 2);
  const midX = (ax + bx) / 2;
  const headY = (ay + by) / 2 - 38;
  return (
    <svg
      viewBox="-240 -96 480 330"
      role="img"
      aria-label="Ilustração: duas pessoas conversando num escritório isométrico"
      className={className}
    >
      <defs>
        <radialGradient id="iso-glow" cx="50%" cy="55%" r="60%">
          <stop offset="0%" stopColor="var(--color-lagoon-500)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--color-lagoon-500)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="0" cy="100" rx="250" ry="150" fill="url(#iso-glow)" />

      {FLOOR.map(({ x, y }) => (
        <polygon
          key={`${x},${y}`}
          points={pts(area(x, y, 1, 1))}
          fill={(x + y) % 2 === 0 ? 'var(--color-ink-800)' : 'var(--color-ink-700)'}
          stroke="var(--color-ink-900)"
          strokeWidth={1}
        />
      ))}

      {/* Paredes do fundo */}
      <Box
        x={-1}
        y={0}
        w={1}
        h={7}
        height={56}
        top="var(--color-ink-500)"
        left="var(--color-ink-700)"
        right="var(--color-ink-600)"
      />
      <Box
        x={0}
        y={-1}
        w={7}
        h={1}
        height={56}
        top="var(--color-ink-500)"
        left="var(--color-ink-700)"
        right="var(--color-ink-600)"
      />

      {/* Tapete e mesa com monitor */}
      <polygon points={pts(area(1, 3, 4, 3, 0.1))} fill="var(--color-ember-500)" opacity={0.35} />
      <Box
        x={1}
        y={0}
        w={2}
        h={1}
        height={16}
        inset={0.08}
        top="#d8b083"
        left="#9c7451"
        right="#b98a5e"
      />
      <Box
        x={1}
        y={0}
        w={2}
        h={1}
        height={13}
        inset={0.32}
        lift={16}
        top="#3a4458"
        left="#1d2330"
        right="#283040"
      />
      <Box
        x={4}
        y={0}
        w={1}
        h={1}
        height={40}
        inset={0.12}
        top="#9a6a44"
        left="#5f3f27"
        right="#7a5236"
      />
      {/* Planta */}
      <Box
        x={6}
        y={1}
        w={1}
        h={1}
        height={9}
        inset={0.3}
        top="#b07a4c"
        left="#6f4a2c"
        right="#8a5c38"
      />
      <Box
        x={6}
        y={1}
        w={1}
        h={1}
        height={16}
        inset={0.18}
        lift={9}
        top="#5fbf6e"
        left="#2f7a3d"
        right="#3f8f4e"
      />

      <Person x={2} y={4} shirt="var(--color-lagoon-500)" hair="#3d2618" />
      <Person x={4} y={2} shirt="var(--color-ember-500)" hair="#1f1a17" />

      {/* Voz por proximidade */}
      <g fill="none" stroke="var(--color-lagoon-300)" strokeWidth={2.5} strokeLinecap="round">
        <path d={`M ${midX - 26} ${headY - 8} q 7 8 0 16`} opacity={0.9} />
        <path d={`M ${midX - 16} ${headY - 13} q 11 13 0 26`} opacity={0.6} />
        <path d={`M ${midX + 26} ${headY - 8} q -7 8 0 16`} opacity={0.9} />
        <path d={`M ${midX + 16} ${headY - 13} q -11 13 0 26`} opacity={0.6} />
      </g>
    </svg>
  );
}
