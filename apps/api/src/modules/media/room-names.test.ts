import { describe, expect, it } from 'vitest';
import { liveKitRoomName, parseLiveKitRoomName, type MediaRoomRef } from './room-names.js';

const OPEN: MediaRoomRef = { officeId: 'demo-office', room: { type: 'open' }, epoch: 0 };
const ZONE: MediaRoomRef = {
  officeId: 'cmf0abc123',
  room: { type: 'zone', zoneId: 'meeting-a' },
  epoch: 0,
};

describe('liveKitRoomName', () => {
  it('é o prefixo do ambiente mais o mediaRoomName do contrato', () => {
    expect(liveKitRoomName('', OPEN)).toBe('office:demo-office:open');
    expect(liveKitRoomName('voice:', ZONE)).toBe('voice:office:cmf0abc123:zone:meeting-a');
  });

  it('depois de uma troca de nome, leva a época no fim', () => {
    expect(liveKitRoomName('', { ...OPEN, epoch: 1 })).toBe('office:demo-office:open#1');
    expect(liveKitRoomName('voice:', { ...ZONE, epoch: 12 })).toBe(
      'voice:office:cmf0abc123:zone:meeting-a#12',
    );
  });
});

describe('parseLiveKitRoomName', () => {
  it.each([
    ['', OPEN],
    ['', { ...OPEN, epoch: 3 }],
    ['voice:', ZONE],
    ['voice:', { ...ZONE, epoch: 12 }],
    ['e2e:', { ...ZONE, room: { type: 'zone', zoneId: 'open' }, epoch: 1 }],
  ] satisfies [string, MediaRoomRef][])('com o prefixo "%s", desfaz %o', (prefix, ref) => {
    expect(parseLiveKitRoomName(prefix, liveKitRoomName(prefix, ref))).toEqual(ref);
  });

  it.each([
    ['', 'voice:office:demo-office:open', 'de outro ambiente, visto por quem não usa prefixo'],
    ['voice:', 'office:demo-office:open', 'do ambiente sem prefixo'],
    ['voice:', 'video:office:demo-office:open', 'de outro prefixo'],
    ['voice:', 'my-voice:office:demo-office:open', 'com o prefixo no meio do nome'],
    ['', 'office:demo-office', 'sem o tipo da sala'],
    ['', 'office::open', 'sem o escritório'],
    ['', 'office:demo-office:zone:', 'sem a zona'],
    ['', 'office:demo-office:zone:Sala A', 'com uma zona que o mapa não aceita'],
    ['', 'office:demo-office:open#0', 'com a época 0 escrita'],
    ['', 'office:demo-office:open#x', 'com uma época que não é número'],
    ['', 'office:demo-office:open\noutra', 'com outra linha'],
    ['', 'sala-de-outro-sistema', 'de outro sistema'],
  ])('com o prefixo "%s", ignora "%s" (%s)', (prefix, name) => {
    expect(parseLiveKitRoomName(prefix, name)).toBeNull();
  });
});
