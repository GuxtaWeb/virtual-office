import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/**
 * Valida `data` com o schema e devolve o valor já transformado (trim, minúsculas, padrões).
 * Lança `ZodError`, que o `ApiExceptionFilter` e o `toAck` convertem em `VALIDATION_FAILED`.
 */
export function parseOrThrow<T>(schema: z.ZodType<T>, data: unknown): T {
  return schema.parse(data);
}

/**
 * Pipe de validação com zod.
 *
 * ```ts
 * @Post('register')
 * register(@Body(new ZodPipe(registerInputSchema)) input: RegisterInput) { ... }
 * ```
 */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    return parseOrThrow(this.schema, value);
  }
}
