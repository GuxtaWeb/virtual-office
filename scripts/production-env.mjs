// Cria o `.env.production`, com segredos aleatórios. Não troca um arquivo que já existe.
//   node scripts/production-env.mjs <domínio> <IP público do servidor>
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { fileURLToPath } from 'node:url';

const [domain, ip] = process.argv.slice(2);
if (!/^[a-z0-9.-]+$/i.test(domain ?? '') || !isIPv4(ip ?? '')) {
  console.error('Uso: node scripts/production-env.mjs <domínio> <IP público do servidor>');
  process.exit(1);
}

const secret = () => randomBytes(32).toString('hex');
const content = `# Produção do Virtual Office. Tem segredos: não publique nem envie este arquivo.
DOMAIN=${domain.toLowerCase()}
PUBLIC_IP=${ip}
POSTGRES_PASSWORD=${secret()}
JWT_SECRET=${secret()}
LIVEKIT_API_KEY=API${randomBytes(6).toString('hex')}
LIVEKIT_API_SECRET=${secret()}
`;

const file = fileURLToPath(new URL('../.env.production', import.meta.url));
try {
  writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
  console.log(`Criado: ${file}`);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('O .env.production já existe. Apague-o antes, se quiser mesmo trocar os segredos.');
  process.exit(1);
}
