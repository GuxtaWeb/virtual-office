import { Injectable } from '@nestjs/common';
import type { Prisma } from '@vo/db';
import { createDefaultOfficeMap, type OfficeDto } from '@vo/shared';

/** Versão do mapa de todo escritório novo (`Office.currentMapVersion`). */
export const INITIAL_MAP_VERSION = 1;

/** Escritórios do usuário (F2-BE-03). */
@Injectable()
export class OfficesService {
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
