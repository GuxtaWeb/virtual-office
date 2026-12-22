import { Injectable } from '@nestjs/common';
import type { Invite, Prisma } from '@vo/db';
import type { CreateInviteInput, InviteDto, InvitePreviewDto, OfficeDto } from '@vo/shared';
import { generateToken } from '@vo/shared/server';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { readOfficeDto } from '../admin/office-dto.js';

const HOUR_MS = 3_600_000;

/** Formato do `generateToken`: 32 bytes em base64url. Outra coisa nem vai ao banco. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

const INVITE_DTO_SELECT = {
  id: true,
  token: true,
  expiresAt: true,
  maxUses: true,
  uses: true,
  revokedAt: true,
  createdAt: true,
} as const satisfies Prisma.InviteSelect;

type InviteRow = Pick<Invite, keyof typeof INVITE_DTO_SELECT>;
type InviteLimits = Pick<Invite, 'expiresAt' | 'maxUses' | 'uses' | 'revokedAt'>;

/** A pessoa virou membro por outro pedido enquanto este esperava: desfaz o uso contado aqui. */
class AlreadyMember extends Error {}

/**
 * Convites por link (F4-AD-01, docs/API.md §2.2 "Administração"). O token abre a porta do
 * escritório: só `OWNER` e `ADMIN` o veem, e ele nunca vai para o log.
 */
@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: OfficeAccessService,
  ) {}

  /** `POST /offices/:id/invites`. */
  async create(officeId: string, actorId: string, input: CreateInviteInput): Promise<InviteDto> {
    await this.requireManager(officeId, actorId);
    const invite = await this.prisma.invite.create({
      data: {
        officeId,
        token: generateToken(),
        createdById: actorId,
        expiresAt: new Date(Date.now() + input.expiresInHours * HOUR_MS),
        maxUses: input.maxUses,
      },
      select: INVITE_DTO_SELECT,
    });
    return toInviteDto(invite);
  }

  /** `GET /offices/:id/invites`: todos, inclusive os que já não valem, mais novos primeiro. */
  async list(officeId: string, actorId: string): Promise<InviteDto[]> {
    await this.requireManager(officeId, actorId);
    const invites = await this.prisma.invite.findMany({
      where: { officeId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: INVITE_DTO_SELECT,
    });
    return invites.map(toInviteDto);
  }

  /** `DELETE /offices/:id/invites/:inviteId`: marca `revokedAt`. Repetir não muda nada. */
  async revoke(officeId: string, actorId: string, inviteId: string): Promise<void> {
    await this.requireManager(officeId, actorId);
    const { count } = await this.prisma.invite.updateMany({
      where: { id: inviteId, officeId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count > 0) return;
    const existing = await this.prisma.invite.count({ where: { id: inviteId, officeId } });
    if (existing === 0) throw inviteNotFound();
  }

  /** `GET /invites/:token`: o que qualquer pessoa com o link vê, sem ids nem e-mail. */
  async preview(token: string): Promise<InvitePreviewDto> {
    assertTokenFormat(token);
    const invite = await this.prisma.invite.findUnique({
      where: { token },
      select: {
        expiresAt: true,
        maxUses: true,
        uses: true,
        revokedAt: true,
        office: { select: { name: true } },
        createdBy: { select: { displayName: true } },
      },
    });
    if (!invite) throw inviteNotFound();
    return {
      officeName: invite.office.name,
      invitedBy: invite.createdBy.displayName,
      expiresAt: invite.expiresAt.toISOString(),
      valid: invalidReason(invite) === null,
    };
  }

  /**
   * `POST /invites/:token/accept`. Quem já é membro recebe o escritório como está, sem gastar vaga
   * e sem olhar a validade. Senão, numa transação só: conta a vaga com uma atualização condicional
   * (duas pessoas na última vaga: a segunda espera a linha e já a encontra cheia) e cria o membro.
   */
  async accept(token: string, userId: string): Promise<OfficeDto> {
    assertTokenFormat(token);
    const invite = await this.prisma.invite.findUnique({
      where: { token },
      select: { id: true, officeId: true },
    });
    if (!invite) throw inviteNotFound();

    const current = await readOfficeDto(this.prisma, invite.officeId, userId);
    if (current) return current;

    let joined = false;
    try {
      joined = await this.prisma.$transaction((tx) => this.join(tx, invite, userId));
    } catch (error) {
      if (!(error instanceof AlreadyMember)) throw error;
    }

    // Sem vaga, a pessoa ainda pode ter entrado por outro pedido dela mesma (clique duplo).
    const office = await readOfficeDto(this.prisma, invite.officeId, userId);
    if (office) return office;
    if (joined) throw new AppException('NOT_FOUND', 'Escritório não encontrado.');
    throw await this.inviteInvalid(invite.id);
  }

  /** Conta a vaga e cria o membro; `false` se o convite já não vale. */
  private async join(
    tx: Prisma.TransactionClient,
    invite: { id: string; officeId: string },
    userId: string,
  ): Promise<boolean> {
    const seat = await tx.invite.updateMany({
      where: {
        id: invite.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        uses: { lt: this.prisma.invite.fields.maxUses },
      },
      data: { uses: { increment: 1 } },
    });
    if (seat.count === 0) return false;
    const created = await tx.officeMember.createMany({
      data: [{ officeId: invite.officeId, userId, role: 'MEMBER' }],
      skipDuplicates: true,
    });
    if (created.count === 0) throw new AlreadyMember();
    return true;
  }

  private async inviteInvalid(inviteId: string): Promise<AppException> {
    const invite = await this.prisma.invite.findUnique({
      where: { id: inviteId },
      select: { expiresAt: true, maxUses: true, uses: true, revokedAt: true },
    });
    return new AppException('INVITE_INVALID', (invite && invalidReason(invite)) ?? undefined);
  }

  private async requireManager(officeId: string, actorId: string): Promise<void> {
    await this.access.requireRole(officeId, actorId, ['OWNER', 'ADMIN']);
  }
}

/** Por que o convite não vale mais, em pt-BR, ou `null` se ainda vale. */
function invalidReason(invite: InviteLimits): string | null {
  if (invite.revokedAt) return 'Este convite foi cancelado.';
  if (invite.expiresAt.getTime() <= Date.now()) return 'Este convite venceu.';
  if (invite.uses >= invite.maxUses) {
    return 'Este convite já foi usado por todas as pessoas que podiam entrar com ele.';
  }
  return null;
}

function assertTokenFormat(token: string): void {
  if (!TOKEN_FORMAT.test(token)) throw inviteNotFound();
}

function inviteNotFound(): AppException {
  return new AppException('NOT_FOUND', 'Convite não encontrado.');
}

function toInviteDto(invite: InviteRow): InviteDto {
  return {
    id: invite.id,
    token: invite.token,
    expiresAt: invite.expiresAt.toISOString(),
    maxUses: invite.maxUses,
    uses: invite.uses,
    revoked: invite.revokedAt !== null,
    createdAt: invite.createdAt.toISOString(),
  };
}
