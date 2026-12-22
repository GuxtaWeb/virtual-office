import { Inject, Injectable } from '@nestjs/common';
import { RATE_LIMITS } from '@vo/shared';
import { AppException } from '../../common/errors/app-exception.js';
import { REALTIME_STORE, realtimeKeys } from './realtime.constants.js';
import type { RealtimeStore } from './realtime-store.js';

/** Escopos de `RATE_LIMITS` aplicados pelo tempo real (por socket, docs/EVENTS.md §11). */
export type RealtimeRateScope = 'move' | 'state';

/**
 * Limite de taxa em janela fixa no Redis (`ratelimit:{escopo}:{id}`, docs/EVENTS.md §9): a janela
 * começa na primeira ação e dura `windowMs`; passou de `points` ações nela → `RATE_LIMITED`.
 */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REALTIME_STORE) private readonly store: RealtimeStore) {}

  async consume(scope: RealtimeRateScope, id: string): Promise<void> {
    const { points, windowMs } = RATE_LIMITS[scope];
    const hits = await this.store.hitWindow(realtimeKeys.rateLimit(scope, id), windowMs);
    if (hits > points) throw new AppException('RATE_LIMITED');
  }
}
