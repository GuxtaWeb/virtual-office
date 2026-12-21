import { describe, expect, it } from 'vitest';
import { avatarAppearanceSchema, officeMapSchema } from '@vo/shared';
import { verifyPassword } from '@vo/shared/server';
import { buildSeedData, DEMO_PASSWORD } from './seed-data.js';

describe('buildSeedData', () => {
  it('monta Ana (OWNER) e Bruno (MEMBER) no Escritório Demo', async () => {
    const data = await buildSeedData();
    expect(data.users.map((u) => [u.email, u.role])).toEqual([
      ['ana@demo.local', 'OWNER'],
      ['bruno@demo.local', 'MEMBER'],
    ]);
    expect(data.office.name).toBe('Escritório Demo');
  });

  it('guarda a senha demo como hash argon2id verificável', async () => {
    const data = await buildSeedData();
    for (const user of data.users) {
      expect(user.passwordHash).not.toContain(DEMO_PASSWORD);
      expect(await verifyPassword(user.passwordHash, DEMO_PASSWORD)).toBe(true);
    }
  });

  it('usa e-mails minúsculos, avatares e mapa válidos', async () => {
    const data = await buildSeedData();
    for (const user of data.users) {
      expect(user.email).toBe(user.email.toLowerCase());
      expect(avatarAppearanceSchema.safeParse(user.avatar).success).toBe(true);
    }
    expect(officeMapSchema.safeParse(data.office.map).success).toBe(true);
  });
});
