# Virtual Office

Escritório virtual multiplayer em pixel art isométrica, com voz por proximidade e videoconferência nas salas privadas. Design aprovado: `docs/PROJECT.md`. Arquitetura: `docs/ARCHITECTURE.md`. Tarefas: `docs/TASKS.md`.

## Regras de ouro

- **Nunca declare uma tarefa concluída sem o teste que prova.** Cite o comando e o resultado.
- **Nunca use arte ou nome do Habbo** (nem sprite, logo, fonte ou asset do Habbo ou da Salinha). Toda a arte é original e gerada por código.
- Contratos (`packages/shared`, `docs/API.md`, `docs/EVENTS.md`) só o Coordenador altera.
- Trabalhe só nas pastas do seu agente, na sua worktree.
- Não instale nem atualize dependências sem o Coordenador. As de todas as fases já estão instaladas, e o `package-lock.json` é compartilhado.

## Comandos (raiz)

| Comando                                         | O que faz                                                                                                                                     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm install`                                   | instala tudo (Node 26, npm 11)                                                                                                                |
| `npm run services:up` / `npm run services:down` | sobe e derruba Postgres, Redis e LiveKit (Docker)                                                                                             |
| `npm run db:migrate`                            | aplica as migrations (`prisma migrate deploy`)                                                                                                |
| `npm run db:seed`                               | compila o `@vo/db` e cria os usuários e o escritório de demonstração (idempotente)                                                            |
| `npm run dev`                                   | web em http://localhost:3000 e API em http://localhost:4000                                                                                   |
| `npm run build`                                 | build de todos os pacotes (Turborepo)                                                                                                         |
| `npm test`                                      | testes unitários, sem Docker                                                                                                                  |
| `npm run test:integration`                      | testes `*.int.test.ts`, com os serviços no ar                                                                                                 |
| `npm run typecheck`                             | `tsc` em todos os pacotes                                                                                                                     |
| `npm run lint`                                  | ESLint                                                                                                                                        |
| `npm run format` / `npm run format:check`       | Prettier (escreve / só confere)                                                                                                               |
| `npm run e2e`                                   | Playwright, só os `@smoke`; antes, `npm run build` e, uma vez por máquina, `npx --workspace @vo/e2e playwright install --only-shell chromium` |

Num workspace: `npm run <script> -w <pacote>`, por exemplo `npm test -w @vo/shared`.

| Pacote                   | Scripts                                                                           |
| ------------------------ | --------------------------------------------------------------------------------- |
| `@vo/shared`             | `build`, `dev`, `typecheck`, `test`                                               |
| `@vo/db`                 | `generate`, `build`, `typecheck`, `test`, `migrate:deploy`, `migrate:dev`, `seed` |
| `@vo/api`                | `build`, `dev`, `start`, `typecheck`, `test`, `test:integration`                  |
| `@vo/web`                | `dev`, `build`, `start`, `typecheck`, `test`                                      |
| `@vo/game`, `@vo/avatar` | `typecheck`, `test` (sem build: o Next transpila a fonte)                         |
| `@vo/e2e`                | `e2e`, `typecheck`                                                                |

`E2E_WITH_API=1` roda também os fluxos de `e2e/tests/flows`, com API, Postgres e Redis reais. Antes, só `npm run services:up`: o Playwright compila e sobe uma web e uma API de produção só dele (portas 3100 e 4100) e recria o banco `virtual_office_e2e` a cada rodada, então pode rodar com o `npm run dev` aberto. No PowerShell: `$env:E2E_WITH_API = '1'; npm run e2e`. Com `E2E_URL=https://localhost`, os fluxos rodam contra a pilha de produção já no ar (`docs/DEPLOY.md`).

## Estrutura

```
apps/api/         NestJS: REST em /api, gateway Socket.IO, tokens LiveKit
apps/web/         Next.js (App Router) + Tailwind; hospeda o Phaser
packages/shared/  contratos: tipos, schemas zod, eventos, constantes, iso, movimento, A*
packages/db/      Prisma: schema, migrations, seed
packages/game/    motor Phaser (sem React)
packages/avatar/  compositor de avatar (spritesheets em canvas)
e2e/              Playwright
infra/            configs do Postgres e do LiveKit usadas pelo docker-compose.yml
scripts/          scripts portáveis (clean.mjs)
docs/             PROJECT, ARCHITECTURE, API, EVENTS, TASKS; planos em docs/superpowers/plans/
.claude/agents/   os 16 agentes
```

## Donos

Tabela do PROJECT §8, com as pastas detalhadas pelo plano da Fase 2. Pasta sem dono claro: pergunte ao Coordenador (`docs/ARCHITECTURE.md` §8).

| Agente (arquivo)                  | Pastas                                                                                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Coordenador (`architect.md`)      | `packages/shared`, `docs/API.md`, `docs/EVENTS.md`, pontos de integração, integração na `main`, infraestrutura comum da API (`apps/api/src/{common,config,infra,testing}`, `app.module.ts`, `main.ts`) |
| Frontend (`frontend.md`)          | `apps/web` fora das pastas de outros agentes: `apps/web/src/app` (menos `avatar/`, `admin/` e `invites/`), `apps/web/src/components`, `apps/web/src/lib`                                               |
| Motor virtual (`game-engine.md`)  | `packages/game`                                                                                                                                                                                        |
| Avatares (`avatars.md`)           | `packages/avatar`, `apps/web/src/features/avatar-editor`, `apps/web/src/app/avatar`                                                                                                                    |
| Backend (`backend.md`)            | `apps/api/src/modules/{auth,users,offices}`                                                                                                                                                            |
| Multiplayer (`multiplayer.md`)    | `apps/api/src/modules/realtime`, `apps/web/src/features/realtime`, `apps/web/src/features/office`                                                                                                      |
| Voz (`voice.md`)                  | `apps/api/src/modules/media`, `apps/web/src/features/voice`                                                                                                                                            |
| Vídeo (`video.md`)                | `apps/web/src/features/video`                                                                                                                                                                          |
| Chat (`chat.md`)                  | `apps/api/src/modules/chat`, `apps/web/src/features/chat`                                                                                                                                              |
| Editor de mapas (`map-editor.md`) | `apps/web/src/features/map-editor`, `apps/api/src/modules/maps` (Fase 4), modo de edição em `packages/game`                                                                                            |
| Administração (`admin.md`)        | `apps/web/src/app/{admin,invites}`, `apps/web/src/features/admin`, `apps/api/src/modules/{admin,invites}` (Fase 4)                                                                                     |
| Banco de dados (`database.md`)    | `packages/db`                                                                                                                                                                                          |
| QA (`qa.md`)                      | `e2e/`, configs de teste                                                                                                                                                                               |
| DevOps (`devops.md`)              | `docker-compose.yml`, `infra/`, CI                                                                                                                                                                     |
| Documentação (`docs.md`)          | `docs/` (exceto contratos), `README.md`                                                                                                                                                                |
| Mobile (`mobile.md`)              | reservado, inativo no MVP                                                                                                                                                                              |

Na Fase 2, só o Coordenador altera `packages/shared`, `packages/db`, o `package.json` da raiz e o `package-lock.json`.

## Convenções

- **ESM em tudo** (`"type": "module"`). Em `packages/shared`, `packages/db` e `apps/api` (NodeNext), imports relativos levam `.js`: `import { x } from './y.js'`.
- **`import type`** para tipos (`verbatimModuleSyntax`).
- **Idioma:** interface, mensagens de erro, comentários e documentação em pt-BR; nomes no código em inglês.
- **TDD:** escreva o teste, veja falhar, implemente, veja passar. Unitários em `*.test.ts` (Vitest, sem Docker); integração em `*.int.test.ts`.
- **Formato:** Prettier (aspas simples, vírgula final, 100 colunas) e fim de linha LF (`.gitattributes`).
- **Scripts portáveis** entre PowerShell e bash: nada de `rm -rf` nem `export`; limpeza com `node scripts/clean.mjs`.
- **Worktrees:** cada agente trabalha em `C:\dev\virtual-office-worktrees\<agente>`, na branch `feat/<agente>-<tarefa>` (na Fase 2, `feat/<agente>-fase2`). `C:\dev\virtual-office` é a `main`, do Coordenador.
- **Commits:** um por tarefa, só com os seus arquivos, no estilo `tipo(escopo): descrição` em pt-BR (ex.: `feat(api): ...`, `fix(infra): ...`), terminando com o trailer `Co-Authored-By:` do modelo (ex.: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`). Sem push: o Coordenador integra.

## Contratos

- `packages/shared` (`@vo/shared`) é a fonte da verdade: tipos, schemas zod, eventos, constantes. `@vo/shared/server` (argon2id e tokens) é só para Node.
- `docs/API.md` (REST) e `docs/EVENTS.md` (Socket.IO) dizem como a API e o tempo real usam esses tipos.
- **Para pedir mudança:** acrescente uma linha no fim da tabela "Pedidos de mudança de contrato" em `docs/TASKS.md` e cite o pedido no relatório. Não implemente antes de o Coordenador aplicar a mudança na `main`.

## Ambiente

- Windows 11. O shell padrão é o PowerShell 5.1, que não tem `&&`: use `;` ou `if ($?) { ... }`. Git Bash também está disponível.
- Node 26 (`.nvmrc`). O `engines` pede `>=24.7`, a primeira versão com o `crypto.argon2` usado pelo `@vo/shared/server`.
- `.env` na raiz: copie de `.env.example` (`Copy-Item .env.example .env`).
- Docker Desktop funciona: `npm run services:up` sobe os três serviços com healthcheck.
- LiveKit: 7880 (HTTP e WebSocket), 7881 (TCP) e 7882 (UDP, mux). Não use faixas UDP a partir de 50000: o Windows reserva 50000–50059.
- **Worktrees em paralelo:** o Coordenador cria o `.env` de cada worktree e o `apps/web/.env.local`, com portas, índices do Redis e banco de testes próprios (tabela abaixo). Não use as portas 3000 e 4000, que são da `main`. Para ver no navegador: a API com `npm run dev -w @vo/api` (lê `API_PORT` do seu `.env`) e a web com `npx next dev --port <sua porta web>` dentro de `apps/web`. Não rode `npm run e2e` na worktree: o Playwright usa a porta 3000 e reaproveitaria o servidor de outra worktree. O Coordenador roda o `@smoke` na `main` a cada merge.
- O Redis adapter do Socket.IO usa canais por índice do banco do Redis (`socketIoRedisKey`), então worktrees em índices diferentes não trocam eventos entre si.
- O servidor LiveKit é um só para todos: cada `.env` de worktree tem o seu `LIVEKIT_ROOM_PREFIX` (`voice:`, `video:`), para uma API não tirar das salas as pessoas de outra. O E2E usa `e2e:`.

| Worktree             | Web  | API  | Redis (dev / teste) | Banco de teste           |
| -------------------- | ---- | ---- | ------------------- | ------------------------ |
| `main` (Coordenador) | 3000 | 4000 | 0 / 1               | `virtual_office_test`    |
| `frontend`           | 3001 | 4001 | 8 / —               | —                        |
| `multiplayer`        | 3002 | 4002 | 4 / 5               | `virtual_office_test_mp` |
| `game-engine`        | 3003 | —    | —                   | —                        |
| `avatars`            | 3004 | 4004 | 10 / —              | —                        |
| `backend`            | 3005 | 4005 | 2 / 3               | `virtual_office_test_be` |
| `chat`               | 3006 | 4006 | 6 / 7               | `virtual_office_test_ch` |
| `voice` (Fase 3)     | 3007 | 4007 | 12 / 13             | `virtual_office_test_vo` |
| `video` (Fase 3)     | 3009 | 4009 | 11 / —              | —                        |
| `admin` (Fase 4)     | 3008 | 4008 | 14 / 15             | `virtual_office_test_ad` |
| E2E com API          | 3100 | 4100 | — / 9               | `virtual_office_e2e`     |

Sem banco de teste (—), não rode `npm run test:integration`: ele falha logo, avisando que falta `DATABASE_URL_TEST`.
