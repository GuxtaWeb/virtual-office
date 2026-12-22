import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@vo/db';
import {
  avatarAppearanceSchema,
  DEFAULT_AVATAR,
  type MemberDto,
  type OfficeDto,
  type OfficeRole,
  type UpdateMemberInput,
  type UpdateOfficeInput,
} from '@vo/shared';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { readOfficeDto } from './office-dto.js';

/** Campos de um membro que entram no `MemberDto`. O e-mail não sai: os outros membros não o veem. */
const MEMBER_SELECT = {
  userId: true,
  role: true,
  joinedAt: true,
  user: { select: { displayName: true, avatar: true } },
} as const satisfies Prisma.OfficeMemberSelect;

type MemberRow = Prisma.OfficeMemberGetPayload<{ select: typeof MEMBER_SELECT }>;

/** Quem cada papel pode remover. Sair do escritório é outra regra (`removeMember`). */
const REMOVABLE_BY: Readonly<Record<OfficeRole, readonly OfficeRole[]>> = {
  OWNER: ['ADMIN', 'MEMBER'],
  ADMIN: ['MEMBER'],
  MEMBER: [],
};

/**
 * Membros, papéis e nome do escritório (F4-AD-01, docs/API.md §2.2 "Administração").
 *
 * As regras sobre o papel do alvo vão no `where` da própria escrita, e não numa leitura antes
 * dela: uma promoção no mesmo instante não deixa passar uma remoção que já não pode. Os eventos
 * de domínio saem depois da escrita e só se ela mudou alguma linha.
 */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: OfficeAccessService,
    private readonly events: DomainEvents,
  ) {}

  /** `PATCH /offices/:id`: `OWNER` e `ADMIN`. */
  async renameOffice(
    officeId: string,
    actorId: string,
    input: UpdateOfficeInput,
  ): Promise<OfficeDto> {
    await this.access.requireRole(officeId, actorId, ['OWNER', 'ADMIN']);
    await this.prisma.office.updateMany({ where: { id: officeId }, data: { name: input.name } });
    const office = await readOfficeDto(this.prisma, officeId, actorId);
    if (!office) throw new AppException('NOT_FOUND', 'Escritório não encontrado.');
    return office;
  }

  /** `GET /offices/:id/members`: todo membro vê. Dono, administradores e membros, por entrada. */
  async listMembers(officeId: string, actorId: string): Promise<MemberDto[]> {
    await this.access.requireRole(officeId, actorId);
    const rows = await this.prisma.officeMember.findMany({
      where: { officeId },
      // O Postgres ordena o enum pela declaração: OWNER, ADMIN, MEMBER.
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }, { userId: 'asc' }],
      select: MEMBER_SELECT,
    });
    return rows.map((row) => this.toMemberDto(row));
  }

  /** `PATCH /offices/:id/members/:userId`: só o `OWNER`, e o papel dele mesmo não muda. */
  async updateRole(
    officeId: string,
    actorId: string,
    userId: string,
    { role }: UpdateMemberInput,
  ): Promise<MemberDto> {
    await this.access.requireRole(officeId, actorId, ['OWNER']);
    const { count } = await this.prisma.officeMember.updateMany({
      where: { officeId, userId, role: role === 'ADMIN' ? 'MEMBER' : 'ADMIN' },
      data: { role },
    });
    if (count > 0) await this.events.emit('office.member-updated', { officeId, userId, role });

    const member = await this.prisma.officeMember.findUnique({
      where: { officeId_userId: { officeId, userId } },
      select: MEMBER_SELECT,
    });
    if (!member) throw memberNotFound();
    if (member.role === 'OWNER') {
      throw new AppException('FORBIDDEN', 'O papel do dono não muda.');
    }
    return this.toMemberDto(member);
  }

  /** `DELETE /offices/:id/members/:userId`: remover alguém ou, com o próprio id, sair. */
  async removeMember(officeId: string, actorId: string, userId: string): Promise<void> {
    const actorRole = await this.access.requireRole(officeId, actorId);
    const leaving = actorId === userId;
    const removable: readonly OfficeRole[] = leaving
      ? ['ADMIN', 'MEMBER']
      : REMOVABLE_BY[actorRole];
    if (removable.length === 0) throw new AppException('FORBIDDEN');

    const { count } = await this.prisma.officeMember.deleteMany({
      where: { officeId, userId, role: { in: [...removable] } },
    });
    if (count > 0) {
      await this.events.emit('office.member-removed', { officeId, userId });
      return;
    }
    if ((await this.access.getRole(officeId, userId)) === null) throw memberNotFound();
    throw new AppException(
      'FORBIDDEN',
      leaving
        ? 'O dono não pode sair do escritório.'
        : 'Você não pode remover alguém com esse papel.',
    );
  }

  private toMemberDto(row: MemberRow): MemberDto {
    const avatar = avatarAppearanceSchema.safeParse(row.user.avatar);
    if (!avatar.success) {
      this.logger.warn(`Avatar inválido salvo para ${row.userId}; usando o padrão.`);
    }
    return {
      userId: row.userId,
      displayName: row.user.displayName,
      avatar: avatar.success ? avatar.data : DEFAULT_AVATAR,
      role: row.role,
      joinedAt: row.joinedAt.toISOString(),
    };
  }
}

function memberNotFound(): AppException {
  return new AppException('NOT_FOUND', 'Essa pessoa não faz parte do escritório.');
}
