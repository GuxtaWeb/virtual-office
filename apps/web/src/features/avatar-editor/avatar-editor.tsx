'use client';

import {
  DEFAULT_AVATAR,
  avatarAppearanceSchema,
  randomAvatar,
  type AvatarAppearance,
  type UserDto,
} from '@vo/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { buttonPrimary, buttonSecondary, textLink } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { AvatarPreview } from './avatar-preview';
import { Customizer } from './customizer';

type Load =
  | { status: 'loading' }
  | { status: 'error'; unauthorized: boolean; message: string }
  | { status: 'ready' };

type Save =
  | { status: 'idle' | 'saved' }
  /** `changed`: a aparência mudou depois do envio, então a resposta não vale para a atual. */
  | { status: 'saving'; changed: boolean }
  | { status: 'error'; message: string };

const messageOf = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

/**
 * Editor de avatar: carrega a aparência atual (`GET /me`), edita e grava com
 * `PUT /me/avatar`. Quem protege a rota é o layout da aplicação.
 */
export function AvatarEditor() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [appearance, setAppearance] = useState<AvatarAppearance>(DEFAULT_AVATAR);
  const [save, setSave] = useState<Save>({ status: 'idle' });

  useEffect(() => {
    const controller = new AbortController();
    api<UserDto>('/me', { signal: controller.signal }).then(
      (user) => {
        if (controller.signal.aborted) return;
        const parsed = avatarAppearanceSchema.safeParse(user.avatar);
        setAppearance(parsed.success ? parsed.data : DEFAULT_AVATAR);
        setLoad({ status: 'ready' });
      },
      (err: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({
          status: 'error',
          unauthorized: err instanceof ApiError && err.status === 401,
          message: messageOf(err, 'Não foi possível carregar seu avatar.'),
        });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  function change(next: AvatarAppearance) {
    setAppearance(next);
    setSave((current) =>
      current.status === 'saving' ? { status: 'saving', changed: true } : { status: 'idle' },
    );
  }

  async function onSave() {
    const parsed = avatarAppearanceSchema.safeParse(appearance);
    if (!parsed.success) {
      setSave({ status: 'error', message: 'Esta combinação não é válida.' });
      return;
    }
    setSave({ status: 'saving', changed: false });
    try {
      const user = await api<UserDto>('/me/avatar', { method: 'PUT', body: parsed.data });
      useSession.getState().setUser(user);
      setSave((current) => ({
        status: current.status === 'saving' && current.changed ? 'idle' : 'saved',
      }));
    } catch (err) {
      setSave({ status: 'error', message: messageOf(err, 'Não foi possível salvar o avatar.') });
    }
  }

  if (load.status === 'loading') {
    return (
      <p role="status" className="text-ink-300">
        Carregando seu avatar…
      </p>
    );
  }

  if (load.status === 'error') {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-ember-300">
          {load.unauthorized ? 'Você precisa entrar para editar seu avatar.' : load.message}
        </p>
        {load.unauthorized ? (
          <Link href="/login?next=/avatar" className={textLink}>
            Entrar
          </Link>
        ) : (
          <button
            type="button"
            className={buttonSecondary}
            onClick={() => {
              setLoad({ status: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            Tentar de novo
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="grid items-start gap-6 md:grid-cols-[auto_1fr]">
      <div className="space-y-4">
        <AvatarPreview appearance={appearance} />
        <div className="flex gap-3">
          <button
            type="button"
            className={`${buttonSecondary} flex-1`}
            onClick={() => change(randomAvatar())}
          >
            Aleatório
          </button>
          <button
            type="button"
            className={`${buttonPrimary} flex-1`}
            disabled={save.status === 'saving'}
            onClick={() => void onSave()}
          >
            {save.status === 'saving' ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
        <p role="status" className="min-h-5 text-center text-sm text-lagoon-300">
          {save.status === 'saved' ? 'Avatar salvo!' : ''}
        </p>
        {save.status === 'error' ? (
          <p role="alert" className="text-center text-sm text-ember-300">
            {save.message}
          </p>
        ) : null}
      </div>
      <Customizer appearance={appearance} onChange={change} />
    </div>
  );
}
