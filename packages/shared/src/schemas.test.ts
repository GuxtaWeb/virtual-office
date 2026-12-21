import { describe, expect, it } from 'vitest';
import { avatarAppearanceSchema, DEFAULT_AVATAR, randomAvatar } from './avatar.js';
import { avatarFrameRect, AVATAR_SHEET } from './avatar-sheet.js';
import { emailSchema, passwordSchema, registerInputSchema } from './schemas/auth.js';
import {
  chatHistoryQuerySchema,
  chatSendInputSchema,
  chatTextSchema,
  dmKey,
} from './schemas/chat.js';
import { mediaRoomName } from './schemas/media.js';
import { createInviteInputSchema } from './schemas/office.js';

describe('auth', () => {
  it('normaliza e-mail com espaços e maiúsculas', () => {
    expect(emailSchema.parse(' Ana@X.com ')).toBe('ana@x.com');
  });

  it('rejeita e-mail inválido e senha curta', () => {
    expect(emailSchema.safeParse('ana@').success).toBe(false);
    expect(passwordSchema.safeParse('1234567').success).toBe(false);
    expect(passwordSchema.safeParse('12345678').success).toBe(true);
  });

  it('cadastro apara o nome de exibição', () => {
    const input = registerInputSchema.parse({
      email: 'a@b.co',
      password: '12345678',
      displayName: '  Ana  ',
    });
    expect(input.displayName).toBe('Ana');
  });
});

describe('chat', () => {
  it('rejeita texto vazio, só espaços ou com mais de 500 caracteres', () => {
    expect(chatTextSchema.safeParse('').success).toBe(false);
    expect(chatTextSchema.safeParse('   ').success).toBe(false);
    expect(chatTextSchema.safeParse('a'.repeat(501)).success).toBe(false);
    expect(chatTextSchema.safeParse('a'.repeat(500)).success).toBe(true);
  });

  it('DM exige destinatário', () => {
    expect(chatSendInputSchema.safeParse({ channel: 'DM', text: 'oi' }).success).toBe(false);
    expect(
      chatSendInputSchema.safeParse({ channel: 'DM', toUserId: 'u2', text: 'oi' }).success,
    ).toBe(true);
    expect(chatSendInputSchema.safeParse({ channel: 'OFFICE', text: 'oi' }).success).toBe(true);
  });

  it('histórico de ZONE exige zoneId e de DM exige userId', () => {
    expect(chatHistoryQuerySchema.safeParse({ channel: 'ZONE' }).success).toBe(false);
    expect(chatHistoryQuerySchema.safeParse({ channel: 'DM' }).success).toBe(false);
    const ok = chatHistoryQuerySchema.parse({ channel: 'ZONE', zoneId: 'meeting-a', limit: '20' });
    expect(ok.limit).toBe(20);
    expect(chatHistoryQuerySchema.parse({ channel: 'OFFICE' }).limit).toBe(50);
  });

  it('dmKey independe da ordem', () => {
    expect(dmKey('b', 'a')).toBe(dmKey('a', 'b'));
  });
});

describe('avatar', () => {
  it('a aparência padrão e 50 sorteios são válidos', () => {
    expect(avatarAppearanceSchema.safeParse(DEFAULT_AVATAR).success).toBe(true);
    for (let i = 0; i < 50; i++) {
      expect(avatarAppearanceSchema.safeParse(randomAvatar()).success).toBe(true);
    }
  });

  it('rejeita estilo fora do catálogo', () => {
    const bad = { ...DEFAULT_AVATAR, hair: { style: 'moicano-dourado', color: 'black' } };
    expect(avatarAppearanceSchema.safeParse(bad).success).toBe(false);
  });

  it('calcula o retângulo de cada frame da spritesheet', () => {
    expect(avatarFrameRect('SE', 0)).toEqual({ x: 0, y: 0, w: 32, h: 64 });
    expect(avatarFrameRect('SW', 2)).toEqual({ x: 64, y: 64, w: 32, h: 64 });
    expect(AVATAR_SHEET.directions).toEqual(['SE', 'SW', 'NW', 'NE']);
  });
});

describe('office e media', () => {
  it('convite usa padrões de 168 h e 10 usos', () => {
    expect(createInviteInputSchema.parse({})).toEqual({ expiresInHours: 168, maxUses: 10 });
  });

  it('monta o nome da sala de mídia', () => {
    expect(mediaRoomName('o1', { type: 'open' })).toBe('office:o1:open');
    expect(mediaRoomName('o1', { type: 'zone', zoneId: 'meeting-a' })).toBe(
      'office:o1:zone:meeting-a',
    );
  });
});
