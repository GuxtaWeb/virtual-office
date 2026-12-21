import { Injectable, Logger } from '@nestjs/common';
import { officeMapSchema, type OfficeMapData } from '@vo/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppException } from '../errors/app-exception.js';

export interface CurrentOfficeMap {
  version: number;
  /** Congelado (compartilhado pelo cache): faça `structuredClone` antes de alterar. */
  map: OfficeMapData;
}

/** Limite de escritórios com mapa em memória; o menos usado sai primeiro. */
const MAX_CACHED_OFFICES = 500;

/**
 * Mapa atual de cada escritório, validado com `officeMapSchema`.
 * Cada versão salva é imutável, então o cache guarda o mapa por `officeId:versão`:
 * toda leitura confere `Office.currentMapVersion` e só busca o mapa se a versão mudou.
 */
@Injectable()
export class OfficeMapService {
  private readonly logger = new Logger(OfficeMapService.name);
  private readonly cache = new Map<string, CurrentOfficeMap>();

  constructor(private readonly prisma: PrismaService) {}

  async getCurrent(officeId: string): Promise<CurrentOfficeMap> {
    const office = await this.prisma.office.findUnique({
      where: { id: officeId },
      select: { currentMapVersion: true },
    });
    if (!office) throw new AppException('NOT_FOUND', 'Escritório não encontrado.');
    const version = office.currentMapVersion;

    const cached = this.cache.get(officeId);
    if (cached?.version === version) {
      this.remember(officeId, cached);
      return cached;
    }

    const row = await this.prisma.officeMap.findUnique({
      where: { officeId_version: { officeId, version } },
      select: { data: true },
    });
    if (!row) {
      this.logger.error(`Escritório ${officeId}: a versão ${version} do mapa não existe no banco.`);
      throw new AppException('INTERNAL', 'O mapa deste escritório está indisponível.');
    }

    const parsed = officeMapSchema.safeParse(row.data);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ');
      this.logger.error(`Escritório ${officeId}: o mapa v${version} salvo é inválido (${issues}).`);
      throw new AppException('INTERNAL', 'O mapa deste escritório está corrompido.');
    }

    const entry: CurrentOfficeMap = Object.freeze({ version, map: deepFreeze(parsed.data) });
    this.remember(officeId, entry);
    return entry;
  }

  /** Descarta o mapa em cache do escritório (por exemplo, depois de salvar uma versão nova). */
  invalidate(officeId: string): void {
    this.cache.delete(officeId);
  }

  private remember(officeId: string, entry: CurrentOfficeMap): void {
    this.cache.delete(officeId);
    this.cache.set(officeId, entry);
    if (this.cache.size > MAX_CACHED_OFFICES) {
      const leastRecent = this.cache.keys().next().value;
      if (leastRecent !== undefined) this.cache.delete(leastRecent);
    }
  }
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
