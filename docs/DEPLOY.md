# Publicação

Tudo roda num servidor Linux com Docker, atrás de um endereço só, em HTTPS. Sem HTTPS o navegador não libera microfone, câmera nem tela.

```
navegador ── https/wss :443 ──> Caddy ──> web (Next.js)
                                  ├─ /api, /socket.io ──> API ──> Postgres, Redis
                                  └─ /rtc ──> LiveKit (sinalização)
navegador ── voz e vídeo :7882/udp ou :7881/tcp ──> LiveKit
```

Os arquivos ficam em `infra/production`. O Postgres, o Redis e a API de administração do LiveKit só existem na rede interna do Docker.

## Antes

- **Servidor:** Linux com Docker e o plugin Compose, IP público fixo e disco para o banco. Compilar as imagens pede uns 4 GB de memória e 6 GB de disco livre. Com 30 pessoas andando, a API usou 15% de um processador e 300 MB. O que mais pesa no uso é o vídeo: o LiveKit reenvia cada câmera e cada tela para todos da sala, então confira a banda de saída.
- **Processador:** comum (x86) ou ARM. Em ARM, a pilha inteira passou nos fluxos de navegador, mas emulada: num ARM emulado, o `prisma generate` falha com "Unable to parse JSON" até se rodar o Node com `--liftoff-only`. Num ARM de verdade, falta provar.
- **Domínio:** um registro `A` apontando para o IP do servidor.
- **Código:** o repositório é privado. Crie uma chave SSH no servidor, cadastre a parte pública no GitHub, em Settings → Deploy keys, sem permissão de escrita, e clone por SSH.
- **Firewall:** libere 80/tcp, 443/tcp, 443/udp, 7881/tcp e 7882/udp.

## Publicar

Na raiz do repositório, no servidor:

```sh
node scripts/production-env.mjs escritorio.exemplo 203.0.113.7
docker compose --env-file .env.production -f infra/production/compose.yml up -d --build
```

O primeiro comando cria o `.env.production`, com segredos aleatórios (sem Node no servidor, rode-o em outra máquina e copie o arquivo). Guarde uma cópia em lugar seguro: sem a senha do Postgres, a API não abre o banco que já existe. O segundo compila as imagens, aplica as migrations e sobe tudo. O certificado sai sozinho no primeiro acesso.

Confira: `https://<domínio>/api/health` responde `{"status":"ok",...}`. Depois, entre com duas contas em dois computadores e teste a voz: é ela que depende das portas 7881 e 7882.

O banco começa vazio. Não rode o seed em produção: as contas de demonstração têm a senha publicada no repositório.

## Atualizar

`git pull` e o mesmo `up -d --build`. As migrations rodam antes de a API nova subir. Quem está no escritório cai por alguns segundos e volta sozinho.

Mudou o domínio? Troque `DOMAIN` no `.env.production` e recompile: o endereço fica embutido na web.

## Backup

```sh
docker compose --env-file .env.production -f infra/production/compose.yml exec -T postgres pg_dump -U vo -Fc virtual_office > backup.dump
```

Agende e leve o arquivo para fora do servidor. Para voltar:

```sh
docker compose --env-file .env.production -f infra/production/compose.yml stop api
docker compose --env-file .env.production -f infra/production/compose.yml exec -T postgres pg_restore -U vo -d virtual_office --clean --if-exists < backup.dump
docker compose --env-file .env.production -f infra/production/compose.yml start api
```

## Num computador de casa, pelo Tailscale

Para um grupo pequeno, de graça, mesmo quando a operadora não dá um IP próprio (CGNAT). Só entra quem está na rede do Tailscale ou recebeu o compartilhamento do computador, e só enquanto ele está ligado.

1. Instale o Tailscale e entre na conta. No painel, dê um nome neutro ao computador (ele fica público com o certificado) e ative **HTTPS Certificates**, em DNS.
2. `npm run services:down`: o LiveKit de desenvolvimento usa as mesmas portas, e o Postgres e o Redis dele aceitariam conexões de quem está na rede.
3. Suba, com o endereço e o IP que `tailscale status` mostra:

```sh
node scripts/production-env.mjs escritorio.exemplo.ts.net 100.64.0.7
docker compose --env-file .env.production -f infra/production/compose.yml -f infra/production/tailscale.yml up -d --build
tailscale serve --bg 8080
```

O `tailscale serve` cuida do HTTPS, renova o certificado e volta sozinho quando o computador liga. Nos outros comandos deste guia, acrescente `-f infra/production/tailscale.yml`. Para tirar do ar: `tailscale serve --https=443 off` e o mesmo `docker compose`, com `stop`.

## Limites conhecidos

- Uma rede que só deixa sair pela porta 443 usa o escritório, mas fica sem voz e vídeo. Para esses casos falta um TURN em TLS, com domínio próprio.
- Um servidor só: enquanto ele reinicia, o escritório fica fora do ar.

## Testar na própria máquina

`node scripts/production-env.mjs localhost 127.0.0.1` e o mesmo `up`. O Caddy usa um certificado próprio, e o navegador vai avisar. As portas 7881 e 7882 são as mesmas do LiveKit de desenvolvimento: antes, `npm run services:down`.

Com a pilha no ar, `E2E_URL=https://localhost npm run e2e` faz nela os fluxos de navegador, e `node e2e/scripts/load.mjs https://localhost 30 30` põe 30 pessoas andando por 30 segundos (com `NODE_EXTRA_CA_CERTS` apontando para o certificado do Caddy: `/data/caddy/pki/authorities/local/root.crt` no contêiner). Os dois criam contas: nunca os aponte para o endereço que as pessoas usam. Para apagar tudo no fim: o mesmo comando, com `down -v --rmi local`.
