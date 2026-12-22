import { BrandMark } from './brand';

/** Tela cheia de espera da sessão (bootstrap ou ida para o login). */
export function SessionLoading({ message }: { message: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-[radial-gradient(ellipse_at_center,var(--color-ink-900),var(--color-ink-950)_70%)] px-6">
      <div role="status" aria-live="polite" className="flex flex-col items-center gap-4">
        <BrandMark className="size-12 animate-pulse motion-reduce:animate-none" />
        <p className="text-sm text-ink-300">{message}</p>
      </div>
    </div>
  );
}
