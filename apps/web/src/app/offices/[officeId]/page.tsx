import type { Metadata } from 'next';
import { OfficeRoom } from '@/components/office-room';
import { RequireSession } from '@/components/require-session';
import { OfficeSessionProvider } from '@/features/realtime';
import { OfficeMediaProvider } from '@/features/voice';

export const metadata: Metadata = { title: 'Escritório' };

/**
 * Ponto de integração (Coordenador): a sessão do escritório (Multiplayer) e a voz
 * (Voz) por fora, e tudo o que aparece dentro dele em `OfficeRoom`.
 *
 * O `SessionGate` do layout raiz já protege `/offices/*`; o `RequireSession`
 * daqui fica explícito porque o `OfficeSessionProvider` precisa do access token
 * (aninhado, ele só monta com a sessão pronta e não redireciona duas vezes).
 */
export default async function OfficePage({ params }: PageProps<'/offices/[officeId]'>) {
  const { officeId } = await params;
  return (
    <RequireSession>
      <OfficeSessionProvider officeId={officeId}>
        <OfficeMediaProvider>
          <OfficeRoom />
        </OfficeMediaProvider>
      </OfficeSessionProvider>
    </RequireSession>
  );
}
