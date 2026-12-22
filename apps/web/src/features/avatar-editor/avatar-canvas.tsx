'use client';

import { renderAvatarPreview } from '@vo/avatar';
import { AVATAR_SHEET, type AvatarAppearance, type Direction } from '@vo/shared';
import { useEffect, useRef } from 'react';

interface AvatarCanvasProps {
  appearance: AvatarAppearance;
  direction: Direction;
  frame: number;
  /** Ampliação inteira, para os pixels ficarem nítidos. */
  scale: number;
  /** Com rótulo, vira uma imagem acessível; sem ele, é decorativo. */
  label?: string;
}

/** Um frame do avatar num canvas ampliado. O desenho só acontece no navegador. */
export function AvatarCanvas({ appearance, direction, frame, scale, label }: AvatarCanvasProps) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = renderAvatarPreview(appearance, direction, frame);
    canvas.style.display = 'block';
    canvas.style.width = `${AVATAR_SHEET.frameWidth * scale}px`;
    canvas.style.height = `${AVATAR_SHEET.frameHeight * scale}px`;
    canvas.style.imageRendering = 'pixelated';
    ref.current?.replaceChildren(canvas);
  }, [appearance, direction, frame, scale]);

  return (
    <span
      ref={ref}
      className="block"
      data-direction={direction}
      data-frame={frame}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
