import { Injectable } from '@nestjs/common';
import type { Prisma } from '@vo/db';
import type { SaveMapInput, SaveMapResponse } from '@vo/shared';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

const conflict = () => new AppException('CONFLICT', 'Alguém salvou outra versão do mapa.');

/** Salva o mapa do escritório (F4-ME-01, docs/API.md "Mapa"). */
@Injectable()
export class MapsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: OfficeAccessService,
    private readonly maps: OfficeMapService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * Grava `map` como a versão seguinte a `baseVersion`, que tem de ser a atual: senão, 409, para
   * ninguém apagar sem saber o que outra pessoa acabou de salvar.
   */
  async save(officeId: string, userId: string, input: SaveMapInput): Promise<SaveMapResponse> {
    await this.access.requireRole(officeId, userId, ['OWNER', 'ADMIN']);

    const office = await this.prisma.office.findUnique({
      where: { id: officeId },
      select: { currentMapVersion: true },
    });
    if (office?.currentMapVersion !== input.baseVersion) throw conflict();

    const mapVersion = input.baseVersion + 1;
    await this.prisma.$transaction(async (tx) => {
      // Quem decide é esta linha: de dois salvamentos com a mesma base, o segundo espera o
      // primeiro terminar e não encontra mais a versão que esperava.
      const { count } = await tx.office.updateMany({
        where: { id: officeId, currentMapVersion: input.baseVersion },
        data: { currentMapVersion: mapVersion },
      });
      if (count === 0) throw conflict();
      await tx.officeMap.create({
        data: {
          officeId,
          version: mapVersion,
          data: input.map as Prisma.InputJsonValue,
          createdById: userId,
        },
      });
    });

    this.maps.invalidate(officeId);
    // Espera os assinantes: quando a resposta sai, o escritório já foi avisado.
    await this.events.emit('office.map-updated', { officeId, mapVersion });
    return { mapVersion };
  }
}
