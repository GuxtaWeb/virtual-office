import { describe, expect, expectTypeOf, it } from 'vitest';
import { clientEventSchemas, type AckData } from './events.js';
import type { MoveState } from './movement.js';

const validExamples: Record<keyof typeof clientEventSchemas, unknown> = {
  'office:join': { officeId: 'off_1' },
  'office:leave': {},
  'player:move': { to: { x: 3, y: 4 } },
  'chat:send': { channel: 'OFFICE', text: 'olá' },
  'zone:lock': { zoneId: 'meeting-a', locked: true },
  'media:state': { mic: true, camera: false, screen: false },
};

describe('clientEventSchemas', () => {
  for (const [event, schema] of Object.entries(clientEventSchemas)) {
    it(`${event} aceita um payload válido`, () => {
      expect(
        schema.safeParse(validExamples[event as keyof typeof clientEventSchemas]).success,
      ).toBe(true);
    });

    if (event !== 'office:leave') {
      it(`${event} rejeita payload vazio`, () => {
        expect(schema.safeParse({}).success).toBe(false);
      });
    }
  }

  it('player:move rejeita coordenadas fracionárias ou negativas', () => {
    expect(clientEventSchemas['player:move'].safeParse({ to: { x: 1.5, y: 0 } }).success).toBe(
      false,
    );
    expect(clientEventSchemas['player:move'].safeParse({ to: { x: -1, y: 0 } }).success).toBe(
      false,
    );
  });
});

describe('AckData', () => {
  it('extrai o tipo dos dados do ack de cada evento', () => {
    expectTypeOf<AckData<'player:move'>>().toEqualTypeOf<{ move: MoveState }>();
    expectTypeOf<AckData<'office:leave'>>().toEqualTypeOf<null>();
    expectTypeOf<AckData<'zone:lock'>>().toEqualTypeOf<{ zoneId: string; locked: boolean }>();
  });
});
