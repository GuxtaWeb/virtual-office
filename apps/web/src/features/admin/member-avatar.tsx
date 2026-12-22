'use client';

import { renderAvatarPreview } from '@vo/avatar';
import type { AvatarAppearance } from '@vo/shared';
import { useEffect, useRef } from 'react';

/** O rosto do avatar num selo redondo, com pixels em dobro. Decorativo: o nome vem ao lado. */
export function MemberAvatar({ appearance }: { appearance: AvatarAppearance }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = renderAvatarPreview(appearance, 'SE');
    canvas.style.cssText = 'display:block;width:64px;height:128px;margin:-24px 0 0 -10px';
    ref.current?.replaceChildren(canvas);
  }, [appearance]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className="block size-11 shrink-0 overflow-hidden rounded-full bg-ink-700 ring-1 ring-ink-600"
    />
  );
}
