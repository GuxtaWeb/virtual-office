import { DEFAULT_AVATAR, type InviteDto, type MemberDto } from '@vo/shared';

/** Apoio dos testes da Administração: só os `*.test.tsx` importam este módulo. */

/**
 * O jsdom tem o `<dialog>`, mas não o `showModal` nem o `close`. Aqui vai o mínimo; prender o
 * foco e deixar o resto da página inerte é do navegador, e a prova disso é ao vivo.
 */
export function installDialog(): void {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
}

export function member(overrides: Partial<MemberDto> = {}): MemberDto {
  return {
    userId: 'demo-ana',
    displayName: 'Ana',
    avatar: DEFAULT_AVATAR,
    role: 'OWNER',
    joinedAt: '2026-12-21T15:00:00.000Z',
    ...overrides,
  };
}

export function invite(overrides: Partial<InviteDto> = {}): InviteDto {
  return {
    id: 'inv-1',
    token: 'tok-1',
    expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    maxUses: 10,
    uses: 0,
    revoked: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}
