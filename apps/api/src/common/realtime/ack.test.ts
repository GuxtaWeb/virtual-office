import { ForbiddenException, Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { z } from 'zod';
import { AppException } from '../errors/app-exception.js';
import { toAck } from './ack.js';

describe('toAck', () => {
  let errorLog: MockInstance;

  beforeEach(() => {
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sucesso dá {ok:true,data}', async () => {
    await expect(toAck(async () => ({ mapVersion: 2 }))).resolves.toEqual({
      ok: true,
      data: { mapVersion: 2 },
    });
  });

  it('aceita função síncrona e data null', async () => {
    await expect(toAck(() => null)).resolves.toEqual({ ok: true, data: null });
  });

  it('AppException dá {ok:false,error:{code,message}}', async () => {
    const ack = await toAck(async () => {
      throw new AppException('ZONE_LOCKED', 'A sala está trancada.');
    });
    expect(ack).toEqual({
      ok: false,
      error: { code: 'ZONE_LOCKED', message: 'A sala está trancada.' },
    });
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('ZodError dá VALIDATION_FAILED', async () => {
    const ack = await toAck(async () => z.object({ to: z.int() }).parse({ to: 'x' }));
    expect(ack).toEqual({
      ok: false,
      error: { code: 'VALIDATION_FAILED', message: expect.any(String) },
    });
  });

  it('HttpException do Nest dá o código equivalente', async () => {
    const ack = await toAck(async () => {
      throw new ForbiddenException();
    });
    expect(ack).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('qualquer outro erro dá INTERNAL sem vazar a mensagem, e é registrado no log', async () => {
    const ack = await toAck(async () => {
      throw new TypeError('cannot read properties of undefined (reading "secret")');
    });
    expect(ack).toEqual({ ok: false, error: { code: 'INTERNAL', message: expect.any(String) } });
    expect(JSON.stringify(ack)).not.toContain('secret');
    expect(errorLog).toHaveBeenCalledTimes(1);
  });
});
