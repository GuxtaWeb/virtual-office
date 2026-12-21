import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_HTTP_STATUS } from './errors.js';

describe('ERROR_HTTP_STATUS', () => {
  it('tem um status HTTP de erro para cada código, e só para eles', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(ERROR_HTTP_STATUS[code]).toBeLessThan(600);
    }
    expect(Object.keys(ERROR_HTTP_STATUS).sort()).toEqual([...ERROR_CODES].sort());
  });

  it('mantém os status documentados no API.md', () => {
    expect(ERROR_HTTP_STATUS).toMatchObject({
      VALIDATION_FAILED: 400,
      UNAUTHORIZED: 401,
      NOT_FOUND: 404,
      INVITE_INVALID: 410,
      PATH_NOT_FOUND: 422,
      ZONE_LOCKED: 423,
      RATE_LIMITED: 429,
      INTERNAL: 500,
    });
  });
});
