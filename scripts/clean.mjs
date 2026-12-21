// Remove pastas de build de forma portátil (PowerShell e bash).
// Uso: node ../../scripts/clean.mjs dist .next
import { rmSync } from 'node:fs';

for (const target of process.argv.slice(2)) {
  rmSync(target, { recursive: true, force: true });
}
