import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ROOT_ENV_FILE, loadRootEnvFile } from './load-env.js';

describe('loadRootEnvFile', () => {
  const touchedKeys: string[] = [];
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const key of touchedKeys.splice(0)) delete process.env[key];
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('aponta para o .env da raiz do monorepo', () => {
    expect(path.basename(ROOT_ENV_FILE)).toBe('.env');
    const rootPackage = JSON.parse(
      readFileSync(path.join(path.dirname(ROOT_ENV_FILE), 'package.json'), 'utf8'),
    ) as { name: string };
    expect(rootPackage.name).toBe('virtual-office');
  });

  it('sem o arquivo, não faz nada e devolve false', () => {
    expect(loadRootEnvFile(path.join(tmpdir(), 'vo-arquivo-que-nao-existe', '.env'))).toBe(false);
  });

  it('carrega o arquivo sem sobrescrever o que já está no ambiente', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vo-env-'));
    tempDirs.push(dir);
    const file = path.join(dir, '.env');
    writeFileSync(file, 'VO_TEST_FROM_FILE=arquivo\nVO_TEST_KEEP=arquivo\n');
    touchedKeys.push('VO_TEST_FROM_FILE', 'VO_TEST_KEEP');
    process.env.VO_TEST_KEEP = 'ambiente';

    expect(loadRootEnvFile(file)).toBe(true);
    expect(process.env.VO_TEST_FROM_FILE).toBe('arquivo');
    expect(process.env.VO_TEST_KEEP).toBe('ambiente');
  });
});
