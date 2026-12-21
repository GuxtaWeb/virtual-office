import { createInviteInputSchema, registerInputSchema } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { ZodPipe, parseOrThrow } from './zod.js';

describe('parseOrThrow', () => {
  it('devolve o valor transformado pelo schema', () => {
    const input = parseOrThrow(registerInputSchema, {
      email: ' Ana@X.com ',
      password: 'senha-segura',
      displayName: '  Ana ',
    });
    expect(input).toEqual({ email: 'ana@x.com', password: 'senha-segura', displayName: 'Ana' });
  });

  it('aplica os valores padrão do schema', () => {
    expect(parseOrThrow(createInviteInputSchema, {})).toEqual({ expiresInHours: 168, maxUses: 10 });
  });

  it('lança ZodError com as issues quando o valor é inválido', () => {
    expect(() => parseOrThrow(registerInputSchema, { email: 'x', password: '123' })).toThrow(
      ZodError,
    );
  });
});

describe('ZodPipe', () => {
  it('valida o corpo com o schema informado', () => {
    const pipe = new ZodPipe(registerInputSchema);
    const value = pipe.transform({
      email: 'BRUNO@demo.local',
      password: 'demo12345',
      displayName: 'Bruno',
    });
    expect(value.email).toBe('bruno@demo.local');
  });

  it('lança ZodError para corpo inválido', () => {
    const pipe = new ZodPipe(registerInputSchema);
    expect(() => pipe.transform(undefined)).toThrow(ZodError);
  });
});
