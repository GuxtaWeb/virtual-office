/** A cor de uma sala pela posição dela na lista: o passo de 137,5° afasta as vizinhas. */
export function zoneColor(index: number): number {
  const hue = (170 + index * 137.508) % 360;
  // HSL com saturação de 75% e luz de 62%.
  const chroma = 0.75 * (1 - Math.abs(2 * 0.62 - 1));
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    return Math.round((0.62 - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return (channel(0) << 16) | (channel(8) << 8) | channel(4);
}

export const cssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
