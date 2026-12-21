import { Injectable } from '@nestjs/common';
import type { Prisma } from '@vo/db';
import {
  createDefaultOfficeMap,
  type CreateOfficeInput,
  type OfficeDetailDto,
  type OfficeDto,
  type OfficeRole,
} from '@vo/shared';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** Versão do mapa de todo escritório novo (`Office.currentMapVersion`). */
export const INITIAL_MAP_VERSION = 1;

/** Campos do `Office` que entram no `OfficeDto`, com o total de membros. */
const OFFICE_DTO_SELECT = {
  id: true,
  name: true,
  createdAt: true,
  _count: { select: { members: true } },
} as const satisfies Prisma.OfficeSelect;

type OfficeRow = Prisma.OfficeGetPayload<{ select: typeof OFFICE_DTO_SELECT }>;

/**
 * Escritórios do usuário (F2-BE-03, docs/API.md §2.2). Quem não é membro de um
 * escritório recebe 404, como se ele não existisse (`OfficeAccessService.requireRole`).
 */
@Injectable()
export class OfficesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: OfficeAccessService,
    private readonly maps: OfficeMapService,
  ) {}

  /**
   * `GET /offices`: escritórios de que o usuário é membro, na ordem em que entrou (o
   * escritório pessoal primeiro). `role` é o papel dele; `memberCount`, o total de membros.
   */
  async listForUser(userId: string): Promise<OfficeDto[]> {
    const memberships = await this.prisma.officeMember.findMany({
      where: { userId },
      orderBy: [{ joinedAt: 'asc' }, { officeId: 'asc' }],
      select: { role: true, office: { select: OFFICE_DTO_SELECT } },
    });
    return memberships.map(({ role, office }) => toOfficeDto(office, role));
  }

  /** `POST /offices`: escritório novo com o mapa padrão (versão 1), e quem cria vira OWNER. */
  create(userId: string, input: CreateOfficeInput): Promise<OfficeDto> {
    return this.prisma.$transaction((tx) => this.createWithOwner(tx, userId, input.name));
  }

  /**
   * `GET /offices/:id`: `OfficeDto` + o mapa na versão atual (`Office.currentMapVersion`),
   * lido pelo `OfficeMapService`. Só para membros; os outros recebem 404.
   */
  async getDetail(officeId: string, userId: string): Promise<OfficeDetailDto> {
    const role = await this.access.requireRole(officeId, userId);
    const office = await this.prisma.office.findUnique({
      where: { id: officeId },
      select: OFFICE_DTO_SELECT,
    });
    if (!office) throw new AppException('NOT_FOUND', 'Escritório não encontrado.');
    const current = await this.maps.getCurrent(officeId);
    return { ...toOfficeDto(office, role), mapVersion: current.version, map: current.map };
  }

  /**
   * Cria o escritório com o mapa padrão (`OfficeMap` versão 1) e `ownerId` como OWNER,
   * numa única escrita aninhada. Recebe o cliente de quem chama: o cadastro passa o da
   * própria transação, para usuário, escritório e sessão nascerem juntos.
   */
  async createWithOwner(
    db: Prisma.TransactionClient,
    ownerId: string,
    name: string,
  ): Promise<OfficeDto> {
    const office = await db.office.create({
      data: {
        name,
        currentMapVersion: INITIAL_MAP_VERSION,
        maps: {
          create: {
            version: INITIAL_MAP_VERSION,
            data: createDefaultOfficeMap() as Prisma.InputJsonValue,
            createdById: ownerId,
          },
        },
        members: { create: { userId: ownerId, role: 'OWNER' } },
      },
      select: { id: true, name: true, createdAt: true },
    });
    return {
      id: office.id,
      name: office.name,
      role: 'OWNER',
      memberCount: 1,
      createdAt: office.createdAt.toISOString(),
    };
  }
}

function toOfficeDto(office: OfficeRow, role: OfficeRole): OfficeDto {
  return {
    id: office.id,
    name: office.name,
    role,
    memberCount: office._count.members,
    createdAt: office.createdAt.toISOString(),
  };
}
