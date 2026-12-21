# Fase 1 — Fundação: Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o monorepo pronto para o trabalho paralelo da Fase 2. Isso inclui contratos compartilhados com testes, schema do banco, serviços locais, esqueletos de `api` e `web` que já compilam, documentação, registro de tarefas e os agentes especializados.

**Architecture:** monorepo npm workspaces + Turborepo, tudo ESM. `@vo/shared` é a fonte de verdade dos contratos: tipos, schemas zod, eventos, matemática isométrica, movimento e A\*. Ele é compilado com `tsc` e consumido pela API (NestJS) e pela web (Next.js). `@vo/db` encapsula o Prisma 7. `@vo/game` (Phaser 3) e `@vo/avatar` (canvas) só rodam no navegador e são exportados como fonte TS, transpilados pelo Next.

**Tech Stack:** Node 26, npm 11, TypeScript 6.0.3, Next 16.5, React 19.3, Tailwind 4.3, Phaser 3.90.0, NestJS 12.7, Socket.IO 4.8, Prisma 7.10.1 (+ `@prisma/adapter-pg`), PostgreSQL 18, Redis 8, ioredis, LiveKit, zod 4, Zustand 5, Vitest 5, Playwright 1.66, Turborepo 2.11.

**Spec:** `docs/PROJECT.md`

## Global Constraints

- Node `>=24` (a máquina tem 26.15.1), npm workspaces, sem pnpm.
- **TypeScript `6.0.3` fixo.** O 7.x não serve porque o `@nestjs/cli` 12 usa `~6.0.2` e o `typescript-eslint` exige `<6.1.0`.
- **Prisma `7.10.1`** (`prisma`, `@prisma/client`, `@prisma/adapter-pg`). A tag `latest` aponta para 8.0.0-rc e não deve ser usada.
- **Phaser `3.90.0`**: o usuário pediu Phaser 3.
- Todos os `package.json` com `"type": "module"`. Imports relativos em pacotes compilados por `tsc` (`shared`, `db`, `api`) usam a extensão `.js`.
- Portas: web `3000`, api `4000`, Postgres `5432`, Redis `6379`, LiveKit `7880` (HTTP/WS) e `7881` (TCP), UDP `7882` (mux). *Ajuste na implementação: o Windows reserva 50000–50059, então a faixa original não pode ser publicada.*
- Tile `64×32` px. Velocidade de 4 tiles/s (`250 ms` por tile). Voz a 100% até 2 tiles e 0% a partir de 7, assinatura até 8 tiles, bolhas de vídeo até 3 tiles. Presença com 30 s de tolerância. Chat com no máximo 500 caracteres e páginas de 50.
- Arte 100% original. Nenhum asset, nome ou logo do Habbo ou da Salinha.
- Todo texto visível ao usuário em **português (pt-BR)**. Identificadores de código em inglês.
- Fim de linha LF (`.gitattributes`). Scripts npm devem funcionar em PowerShell e bash: nada de `rm -rf` nem `export`.
- `npm test` roda **sem** Docker (só testes unitários). Testes que dependem de Postgres, Redis ou LiveKit ficam em `test:integration`.
- Cada agente só altera arquivos do seu módulo (tabela em `docs/PROJECT.md` §8). Contratos (`packages/shared`, `docs/API.md`, `docs/EVENTS.md`) só mudam pelo Coordenador.

## Review Focus

1. **Mapa inválido salvo no banco** (spawn em parede, móvel fora do mapa, zona sobreposta). `officeMapSchema` tem que rejeitar o mapa com uma mensagem que aponte o problema. → testes na Task 2.
2. **Clique em destino impossível** (parede, fora do mapa, área isolada, o próprio tile). `findPath` devolve `null` ou `[]` e nunca trava. → testes na Task 2.
3. **Mudar de rota no meio do caminho.** O avatar não pode voltar nem teleportar: a nova rota começa no próximo tile. → teste de `nextAnchor` na Task 2.
4. **E-mail com maiúsculas e espaços** (`" Ana@X.com "`). Cadastro e login tratam como o mesmo e-mail. → teste de `emailSchema` na Task 2.
5. **API sem variável de ambiente ou com segredo fraco.** Ela não sobe, e o erro diz quais variáveis faltam. → teste de `loadEnv` na Task 5.

---

## Estrutura de arquivos (Fase 1)

```
package.json · turbo.json · tsconfig.base.json · eslint.config.js · .prettierrc · .prettierignore
.gitattributes · .nvmrc · .env.example · docker-compose.yml · README.md · CLAUDE.md
infra/postgres/init/01-test-db.sql · infra/livekit/livekit.yaml
packages/shared/  src/{index,constants,errors,iso,movement,pathfinding,map,catalog,avatar,avatar-sheet,events}.ts
                  src/schemas/{auth,office,chat,media}.ts · src/templates/default-office.ts
                  src/server/{index,password,tokens}.ts   (subpath "@vo/shared/server", só Node)
packages/db/      prisma/schema.prisma · prisma.config.ts · prisma/migrations/20261221000000_init/migration.sql
                  src/{index,client,seed}.ts
packages/game/    src/{index,types,office-game}.ts            (stub de boot do Phaser)
packages/avatar/  src/{index,render}.ts                         (stub de compositor)
apps/api/         src/main.ts · src/app.module.ts · src/config/{env,load-env,config.module}.ts
                  src/infra/{prisma,redis}/… · src/infra/socket/app-io.adapter.ts
                  src/common/{errors,validation,auth,access,maps,realtime}/…
                  src/modules/health/… · src/modules/realtime/presence.reader.ts
apps/web/         next.config.ts · postcss.config.mjs · src/app/{layout,page,globals.css}
                  src/app/(auth)/{login,register}/page.tsx · src/app/offices/[officeId]/page.tsx
                  src/lib/{env,api,session-store,socket}.ts · src/features/*/README.md
e2e/              playwright.config.ts · tests/smoke.spec.ts
docs/             ARCHITECTURE.md · API.md · EVENTS.md · TASKS.md
.claude/agents/   16 arquivos (15 agentes + mobile reservado)
```

---

### Task 1: Raiz do monorepo e dependências de todas as fases

**Por quê aqui:** instalar tudo de uma vez evita que agentes paralelos briguem por `package-lock.json`.

**Files:**
- Create: `package.json`, `turbo.json`, `tsconfig.base.json`, `.gitattributes`, `.nvmrc`, `.prettierrc`, `.prettierignore`, `eslint.config.js`
- Create: `packages/{shared,db,game,avatar}/package.json`, `apps/{api,web}/package.json`, `e2e/package.json`

**Interfaces:**
- Produces: workspaces `@vo/shared`, `@vo/db`, `@vo/game`, `@vo/avatar`, `@vo/api`, `@vo/web`, `@vo/e2e`. Scripts raiz:
  `build`, `dev`, `test`, `test:integration`, `typecheck`, `lint`, `format`, `e2e` (todos via `turbo run`, exceto `e2e`, `format` e `lint`), `services:up` (`docker compose up -d --wait`), `services:down`, `db:migrate` (`npm run migrate:deploy -w @vo/db`), `db:seed`.
- `turbo.json`: `build` depende de `^build` (saídas `dist/**`, `.next/**`, `!.next/cache/**`); `typecheck`, `test` e `test:integration` dependem de `^build`; `dev` é `persistent` e sem cache.

**Dependências por workspace (versões com `^`):**
- raiz (dev): `turbo`, `typescript@6.0.3` (exato), `@types/node@^26`, `eslint`, `typescript-eslint`, `@eslint/js`, `globals`, `prettier`, `vitest`
- `@vo/shared`: `zod`
- `@vo/db`: `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg`, `@vo/shared` · dev: `prisma@7.10.1`, `@types/pg`, `tsx`, `dotenv`
- `@vo/game`: `phaser@3.90.0`, `@vo/shared` · `@vo/avatar`: `@vo/shared`
- `@vo/api`: `@nestjs/{common,core,platform-express,websockets,platform-socket.io,jwt}` (*sem `throttler`: o rate limit é feito no Redis*), `reflect-metadata`, `rxjs`, `socket.io`, `@socket.io/redis-adapter`, `ioredis`, `cookie-parser`, `livekit-server-sdk`, `zod`, `@vo/shared`, `@vo/db` · dev: `@nestjs/cli`, `@nestjs/schematics`, `@nestjs/testing`, `@types/express`, `@types/cookie-parser`, `@types/supertest`, `supertest`, `unplugin-swc`, `@swc/core`, `socket.io-client`
- `@vo/web`: `next`, `react`, `react-dom`, `zustand`, `socket.io-client`, `livekit-client`, `@vo/shared`, `@vo/game`, `@vo/avatar` · dev: `tailwindcss`, `@tailwindcss/postcss`, `@types/react`, `@types/react-dom`, `@testing-library/react`, `jsdom`
- `@vo/e2e` (dev): `@playwright/test`, `socket.io-client`, `@vo/shared`

- [ ] **Step 1:** escrever os arquivos acima. Cada workspace recebe scripts vazios ou placeholder (`"build": "tsc -b"` etc.), que as Tasks 2 a 7 preenchem.
- [ ] **Step 2:** rodar `npm install`. Esperado: termina com exit 0, e `npm ls --workspaces --depth=0` não mostra `ERR!` nem `invalid`.
- [ ] **Step 3:** commit `chore: monorepo npm workspaces + turbo e dependências`.

---

### Task 2: `@vo/shared` — contratos, matemática e A\* (Coordenador, TDD)

**Files:** `packages/shared/src/**` (lista acima), testes em `packages/shared/src/**/*.test.ts`, `tsconfig.json` (`module`/`moduleResolution` `NodeNext`, `outDir dist`, `declaration`), `vitest.config.ts`.
`package.json` com `exports`: `"."` → `./dist/index.js` (+types) e `"./server"` → `./dist/server/index.js`. Os testes ficam fora do `dist` (`exclude` no tsconfig de build).

**Interfaces (Produces): o contrato que todos os agentes consomem**

`constants.ts`: `TILE_WIDTH=64`, `TILE_HEIGHT=32`, `MOVE_SPEED_TILES_PER_SEC=4`, `MS_PER_TILE=250`, `MAX_PATH_TILES=256`, `PRESENCE_GRACE_MS=30_000`, `CHAT_MAX_LENGTH=500`, `CHAT_PAGE_SIZE=50`, `VOICE_FULL_VOLUME_TILES=2`, `VOICE_SILENT_TILES=7`, `VOICE_SUBSCRIBE_TILES=8`, `VIDEO_BUBBLE_TILES=3`, `MAX_PLAYERS_PER_OFFICE=50`, `ACCESS_TOKEN_TTL_SEC=900`, `REFRESH_TOKEN_TTL_DAYS=30`, `REFRESH_COOKIE_NAME='vo_refresh'`, `MAP_MIN_SIZE=8`, `MAP_MAX_SIZE=64`, `RATE_LIMITS={ move:{points:10,windowMs:1000}, chat:{points:5,windowMs:5000}, login:{points:5,windowMs:60000} }`.

`errors.ts`: `ERROR_CODES` = `VALIDATION_FAILED, INVALID_CREDENTIALS, EMAIL_TAKEN, UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT, RATE_LIMITED, INVITE_INVALID, ZONE_LOCKED, NOT_IN_ZONE, NOT_IN_OFFICE, PATH_NOT_FOUND, OFFICE_FULL, INTERNAL`; `type ErrorCode`; `interface ApiErrorBody { statusCode: number; code: ErrorCode; message: string; details?: unknown }`; `type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } }`.

`iso.ts`: `interface TilePos {x;y}` (inteiros), `interface Point {x;y}` (contínuo, em tiles); `type Direction = 'NE'|'SE'|'SW'|'NW'` (+x = SE, +y = SW, −x = NW, −y = NE); `tileToScreen(p: Point): Point` (centro do losango, tile (0,0) em (0,0)); `screenToTile(p: Point): TilePos` (inverso com `Math.round`); `directionBetween(a: Point, b: Point): Direction` (eixo dominante; `a==b` → `'SE'`); `tileDistance(a: Point, b: Point): number` (euclidiana); `isoDepth(p: Point): number` (`x+y`).

`movement.ts`: `interface MoveState { from: TilePos; path: TilePos[]; startedAt: number; direction: Direction }` (`startedAt` em ms epoch do servidor; `direction` = para onde olha parado). Funções: `idleMove(at: TilePos, now: number, direction?: Direction): MoveState`; `moveDurationMs(m): number` (`path.length * 250`); `sampleMove(m, now): { position: Point; direction: Direction; moving: boolean }` (interpolação linear por segmento); `currentTile(m, now): TilePos`; `nextAnchor(m, now): { tile: TilePos; at: number }`, que dá o próximo tile a ser alcançado e quando. Se estiver parado, devolve o tile atual e `now`. **É daí que parte qualquer rota nova.** `composeMove(m, now, pathFromAnchor): MoveState` monta o novo estado mantendo o trecho em andamento, então `sampleMove(novo, now)` é igual a `sampleMove(antigo, now)` e não há salto. *(Adicionado durante a implementação: dispensa lógica especial no cliente.)* Também existem `finalTile(m)` e `currentTile(m, now)`.

`pathfinding.ts`: `interface WalkGrid { width: number; height: number; walkable: Uint8Array }` (índice `y*width+x`); `isWalkable(g, p): boolean` (fora do mapa → `false`); `findPath(g, from, to, opts?: { maxExpanded?: number }): TilePos[] | null`.
A\* com 4 vizinhos, custo uniforme e heurística Manhattan. **Determinístico**: vizinhos na ordem `+x, +y, −x, −y`, e o heap desempata por `f`, depois `h`, depois ordem de inserção. Assim, cliente e servidor calculam a mesma rota. Devolve `[]` se `from == to`. O retorno exclui `from` e inclui `to`. Devolve `null` se `to` estiver fora do mapa, não for caminhável ou for inalcançável, ou se passar de `maxExpanded` (padrão `width*height`). `from` pode estar bloqueado.

`catalog.ts`: `FLOOR_KINDS = ['wood','carpet-blue','carpet-gray','tile-white','concrete']`, `WALL_KINDS = ['plaster','glass','brick']`, `FURNITURE_KINDS` + `FURNITURE_CATALOG: Record<FurnitureKind, { label: string /* pt-BR */; size: { w: number; h: number }; blocking: boolean; seat: boolean }>`.
Os tipos iniciais, com tamanho na rotação 0, bloqueio e assento, são:
- `desk` 2×1 (bloqueia)
- `desk-pc` 2×1 (bloqueia)
- `chair` 1×1 (livre, assento)
- `office-chair` 1×1 (livre, assento)
- `sofa` 2×1 (livre, assento)
- `armchair` 1×1 (livre, assento)
- `meeting-table` 3×2 (bloqueia)
- `coffee-table` 2×1 (bloqueia)
- `reception-desk` 3×1 (bloqueia)
- `bookshelf` 2×1 (bloqueia)
- `plant` 1×1 (bloqueia)
- `lamp` 1×1 (bloqueia)
- `coffee-machine` 1×1 (bloqueia)
- `whiteboard` 2×1 (bloqueia)
- `tv-screen` 2×1 (bloqueia)
- `rug` 3×2 (livre)

`map.ts`: `interface FurnitureInstance { id: string; kind: FurnitureKind; x: number; y: number; rotation: 0|1|2|3 }` (rotação 1 e 3 trocam `w`/`h`; `x,y` = canto de menor x,y); `type ZoneKind = 'OPEN'|'PRIVATE'`; `interface ZoneDef { id: string; name: string; kind: ZoneKind; tiles: number[] }`; `interface OfficeMapData { schemaVersion: 1; width; height; floor: (FloorKind|null)[]; walls: (WallKind|null)[]; furniture: FurnitureInstance[]; zones: ZoneDef[]; spawn: TilePos }`.
Funções: `tileIndex(map, p)`, `furnitureFootprint(f): TilePos[]`, `buildWalkGrid(map, opts?: { blockedZoneIds?: Iterable<string> }): WalkGrid` (caminhável = tem piso, não tem parede, não tem móvel `blocking` e não está numa zona bloqueada), `createZoneLookup(map): (p: TilePos) => ZoneDef | null`, `tilePosSchema`, `officeMapSchema`.
O schema verifica: tamanhos entre 8 e 64; `floor`/`walls` com `width*height` itens; ids únicos; móveis dentro do mapa e sobre piso; zonas sem tile repetido, dentro do mapa e sobre piso; `spawn` caminhável. **Cada falha gera uma `issue` com `path`.**

`templates/default-office.ts`: `createDefaultOfficeMap(): OfficeMapData`. Mapa 32×24 com paredes de fundo em `x=0` e `y=0`, e com estas áreas:
- recepção `OPEN`, com o `spawn` (id `reception`);
- área de trabalho `OPEN` com fileiras de `desk-pc` e `office-chair` (id `workspace`);
- lounge `OPEN` com sofás, tapete e máquina de café (id `lounge`);
- duas salas `PRIVATE`, cercadas por paredes, com uma porta cada e `meeting-table` dentro (ids `meeting-a` e `meeting-b`, nomes "Sala Aurora" e "Sala Boreal").

Tem que passar no `officeMapSchema`.

`avatar.ts`: paletas `SKIN_TONES` (8 ids `skin-1…skin-8` → hex), `HAIR_COLORS` (10), `CLOTH_COLORS` (16); `AVATAR_STYLES = { hair: ['none','short','buzz','long','bun','curly','spiky','ponytail'], shirt: ['tshirt','longsleeve','hoodie','polo','tank','blazer','sweater','stripes'], pants: ['jeans','chinos','shorts','skirt','joggers'], shoes: ['sneakers','boots','loafers','sandals'], accessory: ['none','glasses','sunglasses','cap','headphones'] }`; `interface AvatarAppearance { skin; hair:{style;color}; shirt:{style;color}; pants:{style;color}; shoes:{style;color}; accessory:{style;color} }` (cabelo usa `HAIR_COLORS`, o resto `CLOTH_COLORS`); `avatarAppearanceSchema`; `DEFAULT_AVATAR`; `randomAvatar(rng?: () => number): AvatarAppearance`.

`avatar-sheet.ts`: `AVATAR_SHEET = { frameWidth: 32, frameHeight: 64, anchorX: 16, anchorY: 60, directions: ['SE','SW','NW','NE'], framesPerDirection: 5 }` (frame 0 = parado, 1–4 = ciclo de caminhada; linha = índice da direção); `avatarFrameRect(direction, frame): { x; y; w; h }`.

`schemas/auth.ts`: `emailSchema` (trim → lowercase → e-mail válido, máx. 254), `passwordSchema` (8–128), `displayNameSchema` (trim, 2–32), `registerInputSchema`, `loginInputSchema` (senha 1–128), `updateMeInputSchema {displayName}`; `interface UserDto { id; email; displayName; avatar: AvatarAppearance; createdAt: string }`; `interface AuthResponse { accessToken: string; expiresIn: number; user: UserDto }`.

`schemas/office.ts`: `OFFICE_ROLES = ['OWNER','ADMIN','MEMBER']`, `officeNameSchema` (trim, 2–48), `createOfficeInputSchema`, `updateOfficeInputSchema`, `updateMemberInputSchema { role: 'ADMIN'|'MEMBER' }`, `createInviteInputSchema { expiresInHours: 1–720 = 168; maxUses: 1–100 = 10 }`, `saveMapInputSchema { baseVersion: int ≥ 1; map: officeMapSchema }`; DTOs `OfficeDto { id; name; role; memberCount; createdAt }`, `OfficeDetailDto = OfficeDto & { mapVersion; map }`, `MemberDto { userId; displayName; avatar; role; joinedAt }`, `InviteDto { id; token; expiresAt; maxUses; uses; revoked; createdAt }`, `InvitePreviewDto { officeName; invitedBy; expiresAt; valid }`, `SaveMapResponse { mapVersion }`.

`schemas/chat.ts`: `CHAT_CHANNELS = ['OFFICE','ZONE','DM']`, `chatTextSchema` (trim, 1–500), `chatSendInputSchema` (discriminated union por `channel`: `OFFICE` e `ZONE` só com `text`, `DM` com `toUserId` + `text`; em `ZONE` vale a zona atual de quem envia), `chatHistoryQuerySchema` (`channel`, `zoneId?`, `userId?`, `before?` ISO, `limit` 1–50 = 50; `ZONE` exige `zoneId` e `DM` exige `userId`), `ChatMessageDto { id; officeId; channel; zoneId: string|null; recipientId: string|null; senderId; senderName; text; createdAt }`, `dmKey(a, b): string` (ids ordenados, unidos por `:`).

`schemas/media.ts`: `mediaTokenInputSchema { officeId; room: {type:'open'} | {type:'zone'; zoneId} }`, `MediaTokenResponse { url; token; roomName }`, `mediaRoomName(officeId, room)` → `office:{id}:open` ou `office:{id}:zone:{zoneId}`, `MediaState { mic; camera; screen }`, `mediaStateSchema`.

`events.ts`: `PlayerState { userId; displayName; avatar; role; move: MoveState; connected: boolean; media: MediaState }`; `OfficeSnapshot { office: {id; name}; mapVersion; map; selfUserId; players: PlayerState[]; lockedZoneIds: string[]; serverTime: number }`; `ClientToServerEvents`, `ServerToClientEvents`, `InterServerEvents` (vazio), `SocketData { user: { userId; email }; officeId: string | null }`; `clientEventSchemas` (um schema zod por evento cliente→servidor, `satisfies Record<keyof ClientToServerEvents, ZodType>`); `SOCKET_AUTH_ERROR = 'UNAUTHORIZED'`. O catálogo completo fica abaixo e é copiado para `docs/EVENTS.md`.

| Cliente → servidor (todos com ack `Ack<T>`) | payload | `T` | Fase |
|---|---|---|---|
| `office:join` | `{ officeId }` | `OfficeSnapshot` | 2 |
| `office:leave` | `{}` | `null` | 2 |
| `player:move` | `{ to: TilePos }` | `{ move: MoveState }` | 2 |
| `chat:send` | `ChatSendInput` | `ChatMessageDto` | 2 |
| `zone:lock` | `{ zoneId; locked }` | `{ zoneId; locked }` | 3 |
| `media:state` | `MediaState` | `null` | 3 |

| Servidor → cliente | payload | Fase |
|---|---|---|
| `player:joined` | `PlayerState` | 2 |
| `player:left` | `{ userId }` | 2 |
| `player:moved` | `{ userId; move: MoveState }` | 2 |
| `player:presence` | `{ userId; connected }` | 2 |
| `player:updated` | `{ userId; displayName; avatar }` | 2 |
| `chat:message` | `ChatMessageDto` | 2 |
| `session:replaced` | `{}` | 2 |
| `player:media` | `{ userId } & MediaState` | 3 |
| `zone:locked` | `{ zoneId; locked; byUserId: string \| null }` | 3 |
| `office:map-updated` | `{ mapVersion; map }` | 4 |

`server/password.ts` (só Node): `hashPassword(pw): Promise<string>` usa o `crypto.argon2` nativo do Node, com `argon2id`, `memory=19456`, `passes=2`, `parallelism=1`, `tagLength=32` e salt de 16 bytes. O resultado é uma string PHC `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>` em base64 sem padding. `verifyPassword(stored, pw): Promise<boolean>` compara com `timingSafeEqual` e devolve `false` para hash malformado.
`server/tokens.ts`: `generateToken(bytes=32): string` (base64url), `sha256(input): string` (base64url).

- [ ] **Step 1: escrever os testes que falham.** Nomes e asserções principais:
  - `iso.test.ts`:
    - `tileToScreen({x:1,y:0})` → `{x:32,y:16}`, e `tileToScreen({x:0,y:1})` → `{x:-32,y:16}`.
    - `screenToTile(tileToScreen(p))` devolve `p` para 20 tiles aleatórios.
    - `directionBetween({0,0},{1,0})` dá `'SE'`, `({0,0},{0,1})` dá `'SW'`, `({1,0},{0,0})` dá `'NW'` e `({0,1},{0,0})` dá `'NE'`.
  - `pathfinding.test.ts`:
    - corredor em L: o comprimento é o mínimo, a rota exclui `from` e inclui `to`.
    - `from == to` → `[]`; destino em parede → `null`; destino fora do mapa → `null`; área isolada → `null`.
    - 100 chamadas idênticas devolvem rotas idênticas.
    - `from` bloqueado ainda encontra rota.
    - em grade 64×64 vazia termina em menos de 50 ms.
  - `movement.test.ts`:
    - `sampleMove` em `startedAt + 125` sobre a rota `[(1,0)]` saindo de `(0,0)` → `position {x:0.5,y:0}` e `moving:true`.
    - depois de `moveDurationMs` → posição final e `moving:false`.
    - `nextAnchor` aos 260 ms de uma rota de 3 tiles → `tile = path[1]` e `at = startedAt + 500`.
    - parado → tile atual e `now`.
  - `map.test.ts`:
    - `createDefaultOfficeMap()` passa no schema.
    - `spawn` sobre parede falha com issue de `path` `['spawn']`.
    - móvel fora do mapa falha.
    - zonas com tile em comum falham.
    - `buildWalkGrid` com `blockedZoneIds:['meeting-a']` bloqueia todos os tiles da zona.
    - `createZoneLookup` acha a zona do `spawn` (`reception`).
    - existe rota do `spawn` até dentro de `meeting-a` e de `meeting-b`.
  - `schemas.test.ts`:
    - `emailSchema.parse(' Ana@X.com ')` → `'ana@x.com'`.
    - senha de 7 caracteres falha.
    - `chatTextSchema` com `'   '` falha, e com 501 caracteres falha.
    - `chatSendInputSchema` `DM` sem `toUserId` falha.
    - `randomAvatar()` passa em `avatarAppearanceSchema` (50 sorteios).
    - `dmKey('b','a') === dmKey('a','b')`.
  - `events.test.ts`: cada chave de `clientEventSchemas` aceita um payload válido de exemplo e rejeita `{}` (menos `office:leave`).
  - `server/password.test.ts`:
    - verificar o hash da própria senha dá `true`.
    - senha errada dá `false`.
    - dois hashes da mesma senha diferem.
    - hash malformado dá `false`, sem lançar erro.
- [ ] **Step 2:** `npm test -w @vo/shared` → FALHA (módulos inexistentes).
- [ ] **Step 3:** implementar os módulos com as assinaturas acima. O A\* usa um heap binário próprio, sem dependência.
- [ ] **Step 4:** `npm test -w @vo/shared` → todos passam; `npm run build -w @vo/shared` gera `dist/index.js`, `dist/index.d.ts` e `dist/server/index.js`.
- [ ] **Step 5:** commit `feat(shared): contratos, mapa, movimento e A*`.

---

### Task 3: `@vo/db` — schema Prisma, migration e seed (Coordenador / Banco)

**Files:** `packages/db/prisma/schema.prisma`, `packages/db/prisma.config.ts`, `packages/db/prisma/migrations/20261221000000_init/migration.sql` + `migration_lock.toml`, `packages/db/src/{index,client,seed}.ts`, `packages/db/src/seed-data.ts`, teste `src/seed-data.test.ts`.

**Schema (decisões):**
- generator `prisma-client`, `output = "../src/generated/prisma"`, `moduleFormat = "esm"`, `importFileExtension = "js"`. A pasta gerada vai para o `.gitignore`, e o build roda `prisma generate && tsc -b`.
- `datasource db { provider = "postgresql" }`. A URL fica em `prisma.config.ts`, que lê `DATABASE_URL` do `.env` da raiz.
- enums `OfficeRole { OWNER ADMIN MEMBER }`, `ChatChannel { OFFICE ZONE DM }`.
- `User { id cuid; email unique (sempre minúsculo); passwordHash; displayName; avatar Json; createdAt; updatedAt }`. *Decisão: a aparência é coluna de `User`, não tabela própria, porque é sempre 1:1 e evita join.*
- `Session { id; userId → User cascade; tokenHash unique; family; expiresAt; revokedAt?; replacedById?; userAgent?; createdAt }`, com índices em `userId` e `family` (rotação com detecção de reuso).
- `Office { id; name; currentMapVersion Int @default(1); createdAt; updatedAt }`.
- `OfficeMember { officeId; userId; role @default(MEMBER); joinedAt }` com `@@id([officeId, userId])` e `@@index([userId])`, ambos em cascade.
- `Invite { id; officeId cascade; token unique; createdById → User; expiresAt; maxUses; uses @default(0); revokedAt?; createdAt }` com `@@index([officeId])`.
- `OfficeMap { id; officeId cascade; version Int; data Json; createdById?; createdAt }` com `@@unique([officeId, version])`. *Decisão: as zonas ficam dentro de `data` (`OfficeMapData.zones`) e são versionadas junto com o mapa, em vez de uma tabela `Zone`. Mapa e zonas mudam juntos no editor, e o chat de zona referencia o id estável da zona.*
- `ChatMessage { id; officeId cascade; channel; zoneId?; senderId → User; recipientId? → User; dmKey?; text VarChar(500); createdAt }` com índices `[officeId, channel, createdAt]`, `[officeId, zoneId, createdAt]` e `[officeId, dmKey, createdAt]`.

**Interfaces (Produces):** `createPrismaClient(databaseUrl: string): PrismaClient` (com `PrismaPg`); re-exports `PrismaClient`, `Prisma`, `OfficeRole`, `ChatChannel` e os tipos de modelo; `buildSeedData(): Promise<SeedData>`, que é puro: monta usuários demo com hash, o escritório e o mapa padrão; `runSeed(prisma)`, que faz upsert e é idempotente. Usuários demo: `ana@demo.local` (OWNER) e `bruno@demo.local` (MEMBER), senha `demo12345`, no escritório "Escritório Demo".
Scripts: `generate`, `build`, `migrate:deploy` (`prisma migrate deploy`), `migrate:dev`, `seed` (`tsx src/seed.ts`), `test`.

- [ ] **Step 1:** teste `seed-data.test.ts`: `buildSeedData()` devolve 2 usuários com e-mails minúsculos, `verifyPassword(user.passwordHash, 'demo12345') === true`, mapa válido em `officeMapSchema` e papéis OWNER/MEMBER. Rodar → FALHA.
- [ ] **Step 2:** escrever schema, config, `client.ts`, `seed-data.ts` e `seed.ts`. Gerar a migration **sem banco**: `prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > prisma/migrations/20261221000000_init/migration.sql`.
- [ ] **Step 3:** `npx prisma validate` → "is valid"; `npm run build -w @vo/db` → exit 0; `npm test -w @vo/db` → passa.
- [ ] **Step 4 (quando o Docker estiver de pé):** `npm run services:up && npm run db:migrate && npm run db:seed` → migration aplicada e seed sem erro. Rodar o seed 2 vezes → sem duplicatas.
- [ ] **Step 5:** commit `feat(db): schema prisma, migration inicial e seed`.

---

### Task 4: Serviços locais (DevOps)

**Files:** `docker-compose.yml`, `infra/postgres/init/01-test-db.sql` (cria `virtual_office_test`), `infra/livekit/livekit.yaml`, `.env.example`.

- `postgres:18-alpine` (usuário/senha `vo`/`vo`, banco `virtual_office`, volume em `/var/lib/postgresql`, healthcheck `pg_isready`); `redis:8-alpine` (healthcheck `redis-cli ping`); `livekit/livekit-server:latest` com `--config /etc/livekit.yaml`, chave `devkey` com segredo de 32+ caracteres (*ajuste na implementação: versões recentes do LiveKit recusam segredo curto*), `rtc.tcp_port 7881`, `rtc.udp_port 7882` (mux, uma porta só), `use_external_ip: false` e `--node-ip 127.0.0.1` na linha de comando.
- `.env.example`: `DATABASE_URL=postgresql://vo:vo@localhost:5432/virtual_office`, `DATABASE_URL_TEST=…/virtual_office_test`, `REDIS_URL=redis://localhost:6379`, `JWT_SECRET` (≥ 32 caracteres, só para dev), `WEB_ORIGIN=http://localhost:3000`, `API_PORT=4000`, `LIVEKIT_URL=ws://localhost:7880`, `LIVEKIT_API_KEY=devkey`, `LIVEKIT_API_SECRET=devsecret-change-me-devsecret-change-me`, `NEXT_PUBLIC_API_URL=http://localhost:4000`, `NEXT_PUBLIC_LIVEKIT_URL=ws://localhost:7880`.

- [ ] **Step 1:** escrever os arquivos.
- [ ] **Step 2:** `docker compose config --quiet` → exit 0 (valida a sintaxe, não precisa do daemon).
- [ ] **Step 3 (com Docker):** `npm run services:up` → os 3 serviços `healthy`; `curl http://localhost:7880` → `OK`.
- [ ] **Step 4:** commit `chore(infra): docker compose com postgres, redis e livekit`.

---

### Task 5: `apps/api` — infraestrutura comum (Backend)

**Files:** `apps/api/{nest-cli.json,tsconfig.json,tsconfig.build.json,vitest.config.ts}`, `src/main.ts`, `src/app.module.ts`, `src/config/{env.ts,load-env.ts,config.module.ts}`, `src/infra/prisma/{prisma.service.ts,prisma.module.ts}`, `src/infra/redis/{redis.service.ts,redis.module.ts}`, `src/infra/socket/app-io.adapter.ts`, `src/common/errors/{app-exception.ts,api-exception.filter.ts}`, `src/common/validation/zod.ts`, `src/common/auth/{token.service.ts,jwt-auth.guard.ts,current-user.decorator.ts,auth-core.module.ts}`, `src/common/access/office-access.service.ts`, `src/common/maps/office-map.service.ts`, `src/common/realtime/{rooms.ts,realtime-emitter.service.ts,ack.ts}`, `src/common/core.module.ts`, `src/modules/health/{health.controller.ts,health.module.ts}`, `src/modules/realtime/presence.reader.ts`, e um `README.md` em cada pasta de `src/modules/{auth,users,offices,invites,realtime,chat,media,admin}` dizendo o dono e a fase.

**Interfaces (Produces):**
- `config/env.ts`: `envSchema` (zod: `NODE_ENV` dev|test|production = development, `API_PORT` = 4000, `DATABASE_URL` url, `REDIS_URL` url, `JWT_SECRET` min 32, `WEB_ORIGIN` url, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`); `type Env`; `loadEnv(source = process.env): Env`, que lança `Error` com a lista das chaves inválidas; token `ENV` (Symbol). `load-env.ts` chama `process.loadEnvFile('<raiz>/.env')` se o arquivo existir. `ConfigModule` global provê `ENV`.
- `common/errors`: `AppException(code: ErrorCode, message: string, status?: number)` (status padrão via `ERROR_STATUS`: VALIDATION_FAILED 400, INVALID_CREDENTIALS 401, UNAUTHORIZED 401, FORBIDDEN 403, NOT_FOUND 404, EMAIL_TAKEN 409, CONFLICT 409, INVITE_INVALID 410, ZONE_LOCKED 423, NOT_IN_ZONE 409, NOT_IN_OFFICE 409, PATH_NOT_FOUND 422, OFFICE_FULL 409, RATE_LIMITED 429, INTERNAL 500); `ApiExceptionFilter` global. Toda resposta de erro tem formato `ApiErrorBody`. `ZodError` vira 400 `VALIDATION_FAILED` com `details` = issues.
- `common/validation/zod.ts`: `ZodPipe<T>` (`@Body(new ZodPipe(schema))`); `parseOrThrow<T>(schema, data): T`.
- `common/auth`: `interface AuthUser { userId: string; email: string }`; `TokenService.signAccessToken(user): string` (HS256, `sub`+`email`, 900 s) e `verifyAccessToken(token): AuthUser` (lança `AppException('UNAUTHORIZED')`); `JwtAuthGuard` (Bearer → `req.user`); `@CurrentUser()`.
- `common/access`: `OfficeAccessService.getRole(officeId, userId): Promise<OfficeRole|null>`; `requireRole(officeId, userId, allowed?: OfficeRole[]): Promise<OfficeRole>`, que lança `NOT_FOUND` para quem não é membro (não revela que o escritório existe) e `FORBIDDEN` para papel não permitido.
- `common/maps`: `OfficeMapService.getCurrent(officeId): Promise<{ version: number; map: OfficeMapData }>` (lê `Office.currentMapVersion`, valida com `officeMapSchema` e guarda cache por `officeId:version`); `invalidate(officeId)`.
- `common/realtime`: `rooms.office(id)` = `office:{id}`, `rooms.user(id)` = `user:{id}`; `type TypedServer`/`TypedSocket` (Socket.IO tipado com os eventos de `@vo/shared`); `RealtimeEmitter` com `attach(server)`, `toOffice(officeId)`, `toUser(userId)` e `toUsers(userIds)` (devolve `BroadcastOperator` tipado); `toAck<T>(fn: () => Promise<T>): Promise<Ack<T>>` (converte `AppException`/`ZodError` em `{ok:false}` e qualquer outro erro em `INTERNAL`).
- `infra/socket/app-io.adapter.ts`: `AppIoAdapter extends IoAdapter`. Faz CORS para `WEB_ORIGIN` com credentials, usa `@socket.io/redis-adapter` com dois clientes ioredis, e tem middleware de auth: `handshake.auth.token` → `TokenService.verifyAccessToken` → `socket.data = { user, officeId: null }`. Se falhar, chama `next(new Error('UNAUTHORIZED'))`. Na conexão, entra em `rooms.user(userId)` e entrega o server ao `RealtimeEmitter.attach`.
- `modules/realtime/presence.reader.ts`: `abstract class PresenceReader { getPlayer(officeId, userId): Promise<PlayerState|null>; listPlayers(officeId): Promise<PlayerState[]>; getCurrentZoneId(officeId, userId, now?): Promise<string|null>; listUsersInZone(officeId, zoneId, now?): Promise<string[]> }`. O Multiplayer implementa e o Chat e a Voz consomem.
- `GET /api/health` → `200 { status: 'ok', db: 'up', redis: 'up' }`, ou `503` com `status: 'degraded'` e a parte que caiu como `'down'`.
- `main.ts`: prefixo global `api`, CORS (`WEB_ORIGIN`, credentials), `cookie-parser`, `ApiExceptionFilter`, `AppIoAdapter` e `enableShutdownHooks`.
- Scripts: `build` (`nest build`), `dev` (`nest start --watch`), `start` (`node dist/main.js`), `test` (`vitest run`, sem serviços), `test:integration` (`vitest run --config vitest.integration.config.ts`), `typecheck`.

- [ ] **Step 1: testes que falham.**
  - `env.test.ts`: `loadEnv({})` lança erro que contém `DATABASE_URL` e `JWT_SECRET`; `JWT_SECRET` de 10 caracteres lança erro; env completo → `API_PORT === 4000`.
  - `token.service.test.ts`: assinar e verificar devolve o mesmo `AuthUser`; token expirado (relógio falso +901 s) dá `UNAUTHORIZED`; token assinado com outro segredo dá `UNAUTHORIZED`.
  - `api-exception.filter.test.ts`: `AppException('EMAIL_TAKEN')` → 409 `{code:'EMAIL_TAKEN'}`; `ZodError` → 400 `VALIDATION_FAILED` com `details`; `Error` comum → 500 `INTERNAL`, sem vazar a mensagem.
  - `office-access.service.test.ts` (Prisma mockado): quem não é membro dá `NOT_FOUND`; MEMBER com `allowed:['OWNER','ADMIN']` dá `FORBIDDEN`.
  - `ack.test.ts`: sucesso dá `{ok:true,data}`; `AppException` dá `{ok:false,error:{code}}`.
  - `app-io.adapter.test.ts`: servidor real em porta efêmera com Redis adapter desligado em teste. `socket.io-client` sem token recebe `connect_error` com `message === 'UNAUTHORIZED'`; com token válido conecta.
  - `health.e2e.test.ts` (Nest `TestingModule` + supertest, Prisma e Redis mockados): `GET /api/health` → 200 `{status:'ok'}`; com o Redis respondendo `false` → 503 `redis:'down'`.
- [ ] **Step 2:** `npm test -w @vo/api` → FALHA.
- [ ] **Step 3:** implementar. Vitest usa `unplugin-swc` para emitir os metadados de decorators.
- [ ] **Step 4:** `npm test -w @vo/api` passa; `npm run build -w @vo/api` → exit 0.
- [ ] **Step 5 (com Docker):** `npm run dev -w @vo/api` e `curl http://localhost:4000/api/health` → `{"status":"ok","db":"up","redis":"up"}`.
- [ ] **Step 6:** commit `feat(api): infraestrutura nest, auth core, socket adapter e health`.

---

### Task 6: `apps/web`, `@vo/game` e `@vo/avatar` — esqueletos que compilam (Frontend)

**Files:** `apps/web/{next.config.ts,postcss.config.mjs,tsconfig.json,vitest.config.ts}`, `src/app/{layout.tsx,page.tsx,globals.css}`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/register/page.tsx`, `src/app/offices/page.tsx`, `src/app/offices/[officeId]/page.tsx`, `src/lib/{env.ts,api.ts,session-store.ts,socket.ts}`, `src/lib/api.test.ts`, `src/features/{office,realtime,chat,avatar-editor,voice,video,map-editor,admin}/README.md`; `packages/game/src/{index.ts,types.ts,office-game.ts}`; `packages/avatar/src/{index.ts,render.ts}`.

**Interfaces (Produces):**
- `lib/env.ts`: `API_URL` (`NEXT_PUBLIC_API_URL` ou `http://localhost:4000`), `LIVEKIT_URL`.
- `lib/api.ts`: `class ApiError extends Error { status; code: ErrorCode; details? }`; `getAccessToken()`, `setAccessToken(t|null)`; `api<T>(path, opts?: { method?; body?; auth?: boolean = true; signal? }): Promise<T>` (prefixo `${API_URL}/api`, `credentials:'include'`, JSON). Numa resposta 401 com `auth`, faz **uma** tentativa de refresh, compartilhada entre chamadas simultâneas, e repete a requisição. Expõe `refreshSession(): Promise<AuthResponse|null>` e `onSessionExpired(cb): () => void`.
- `lib/session-store.ts` (Zustand): `useSession` → `{ status: 'loading'|'authenticated'|'anonymous'; user: UserDto|null; bootstrap(); setAuth(res: AuthResponse); setUser(u); logout() }`.
- `lib/socket.ts`: `type OfficeSocket = Socket<ServerToClientEvents, ClientToServerEvents>`; `connectOfficeSocket(): OfficeSocket` (`transports:['websocket']`, `auth` como função que lê o token atual). Em `connect_error` com `UNAUTHORIZED`, chama `refreshSession()` e reconecta. `emitWithAck(socket, event, payload, timeoutMs = 5000): Promise<T>` rejeita com `ApiError` se receber `{ok:false}` ou estourar o tempo.
- `@vo/game` (fonte TS, `exports: "./src/index.ts"`):
  - `OfficeGameOptions { parent: HTMLElement; selfUserId: string; onTileClick?(t: TilePos): void; onPlayerClick?(userId: string): void }`
  - `GamePlayer { userId; displayName; sheet: HTMLCanvasElement; move: MoveState; isSelf: boolean }`
  - `interface OfficeGame { setMap(map); setClockOffset(ms); upsertPlayer(p: GamePlayer); removePlayer(userId); setPlayerMove(userId, move); setPlayerSheet(userId, sheet); setPlayerConnected(userId, connected); showSpeech(userId, text); setLockedZones(ids); getPlayerPosition(userId): Point|null; destroy() }`
  - `createOfficeGame(opts): Promise<OfficeGame>`

  **Stub da Fase 1:** sobe o Phaser, desenha pisos e paredes como losangos e blocos lisos, desenha jogadores com o frame 0 do `sheet` posicionado por `sampleMove`, e dispara `onTileClick`. O agente Motor substitui tudo isso na Fase 2.
- `@vo/avatar`: `renderAvatarSheet(a: AvatarAppearance): HTMLCanvasElement` (layout `AVATAR_SHEET`) e `renderAvatarPreview(a, direction, frame = 0): HTMLCanvasElement`. **Stub:** silhueta de retângulos coloridos por camada. A arte final fica com o agente Avatares na Fase 2.
- `next.config.ts`: `transpilePackages: ['@vo/game','@vo/avatar']`. O Phaser só carrega com `dynamic(() => import(...), { ssr: false })`.
- Páginas da Fase 1 são placeholders em pt-BR. A `/offices/[officeId]` monta o stub do jogo com `createDefaultOfficeMap()` e um avatar padrão, para provar que Phaser e Next se integram.

- [ ] **Step 1:** teste `api.test.ts` (fetch mockado):
  - 401 dispara refresh e repete a chamada uma vez;
  - duas chamadas 401 simultâneas fazem **um** refresh só;
  - refresh que falha rejeita com `ApiError` 401 e chama `onSessionExpired`;
  - corpo `ApiErrorBody` vira `ApiError` com `code`.
  
  Rodar → FALHA.
- [ ] **Step 2:** implementar `lib/*`, os stubs de `game` e `avatar` e as páginas.
- [ ] **Step 3:** `npm test -w @vo/web` passa; `npm run build -w @vo/web` (`next build`) → exit 0; `npm run typecheck` (todos os pacotes) → exit 0.
- [ ] **Step 4:** commit `feat(web): esqueleto next + tailwind, cliente de api e stubs de jogo/avatar`.

---

### Task 7: Harness E2E (QA)

**Files:** `e2e/playwright.config.ts`, `e2e/tests/smoke.spec.ts`, `e2e/tsconfig.json`.

- Config: `testDir: tests`, `use.baseURL = http://localhost:3000`, só projeto `chromium` com `launchOptions.args` para mídia falsa (`--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`) para a Fase 3. `webServer` sobe `npm run dev -w @vo/web` (porta 3000, `reuseExistingServer`). A API só entra no `webServer` quando `E2E_WITH_API=1`.
- `smoke.spec.ts` (`@smoke`): a página inicial mostra o nome do produto e o link "Entrar"; `/offices/demo` monta um `<canvas>`.

- [ ] **Step 1:** `npx playwright install chromium`.
- [ ] **Step 2:** escrever config e teste; `npm run e2e -- --grep @smoke` → 2 testes passam.
- [ ] **Step 3:** commit `test(e2e): harness playwright e smoke`.

---

### Task 8: Documentação, CLAUDE.md e agentes (Documentação + Coordenador)

**Files:** `CLAUDE.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/EVENTS.md`, `docs/TASKS.md`, `.claude/agents/{architect,frontend,game-engine,avatars,backend,multiplayer,voice,video,chat,map-editor,admin,database,qa,devops,docs,mobile}.md`.

- `docs/API.md`: cada endpoint REST, com método, rota, auth, papéis, corpo (schema de `@vo/shared`), resposta, códigos de erro e fase. A lista está abaixo.
- `docs/EVENTS.md`: conexão e autenticação, as tabelas de eventos da Task 2, regras de autoridade (o servidor calcula rotas, `nextAnchor`, rate limits), relógio (`offset = serverTime − Date.now()` no join), reconexão (30 s, um socket por usuário por escritório e `session:replaced`) e chaves do Redis.
- `docs/ARCHITECTURE.md`: diagrama de componentes, fluxo de dados (login, entrada no escritório, movimento, chat e mídia), decisões com o motivo (incluindo as marcadas "Decisão" neste plano), módulos e donos.
- `docs/TASKS.md`: o registro de tarefas abaixo, com colunas ID | Fase | Agente | Tarefa | Depende de | Status | Prova (teste).
- `CLAUDE.md`: visão em 10 linhas, comandos, estrutura, regras de propriedade de arquivos, convenções (ESM, `.js` nos imports, pt-BR na UI, TDD, um commit por tarefa), como rodar serviços, pendências de ambiente e "nunca declarar concluído sem teste".
- **Agentes:** frontmatter `name` (igual ao nome do arquivo) e `description` (quando usar). O corpo diz o papel, as skills do `fullstack-dev-skills` a carregar com a ferramenta Skill antes de começar (tabela do PROJECT.md §8), os diretórios que o agente possui, os contratos que consome, as regras (não tocar em outros módulos, pedir mudança de contrato no TASKS.md, TDD, rodar os testes do módulo e `npm run typecheck` antes de entregar) e o formato do relatório final. `mobile.md` fica marcado como reservado e inativo.

**Endpoints REST (vão para `docs/API.md`; prefixo `/api`, auth Bearer, salvo indicação):**

| Método e rota | Auth / papel | Corpo → resposta | Erros | Fase |
|---|---|---|---|---|
| `POST /auth/register` | pública | `registerInputSchema` → 201 `AuthResponse` + cookie `vo_refresh`. Cria um escritório pessoal com o mapa padrão e um avatar aleatório | 400, 409 `EMAIL_TAKEN` | 2 |
| `POST /auth/login` | pública | `loginInputSchema` → 200 `AuthResponse` + cookie | 401 `INVALID_CREDENTIALS`, 429 | 2 |
| `POST /auth/refresh` | cookie | → 200 `AuthResponse` + cookie rotacionado. Se um token já usado for reapresentado, revoga a família inteira | 401 | 2 |
| `POST /auth/logout` | cookie | → 204, revoga a sessão e limpa o cookie | — | 2 |
| `GET /me` | user | → `UserDto` | 401 | 2 |
| `PATCH /me` | user | `updateMeInputSchema` → `UserDto` | 400 | 2 |
| `PUT /me/avatar` | user | `avatarAppearanceSchema` → `UserDto`; emite `player:updated` nos escritórios onde o usuário está | 400 | 2 |
| `GET /offices` | user | → `OfficeDto[]` | — | 2 |
| `POST /offices` | user | `createOfficeInputSchema` → 201 `OfficeDto` (criador OWNER, mapa padrão) | 400 | 2 |
| `GET /offices/:id` | membro | → `OfficeDetailDto` | 404 | 2 |
| `GET /offices/:id/messages` | membro | `chatHistoryQuerySchema` (query) → `ChatMessageDto[]` (mais novas primeiro). Em `ZONE`, exige estar na zona ou ser OWNER/ADMIN; em `DM`, só as próprias conversas | 400, 404, 409 | 2 |
| `PATCH /offices/:id` | OWNER/ADMIN | `updateOfficeInputSchema` → `OfficeDto` | 403, 404 | 4 |
| `GET /offices/:id/members` | membro | → `MemberDto[]` | 404 | 4 |
| `PATCH /offices/:id/members/:userId` | OWNER | `updateMemberInputSchema` → `MemberDto` (não altera o OWNER) | 403, 404 | 4 |
| `DELETE /offices/:id/members/:userId` | OWNER/ADMIN, ou o próprio membro | → 204. ADMIN não remove ADMIN nem OWNER; o OWNER não sai | 403, 404 | 4 |
| `POST /offices/:id/invites` | OWNER/ADMIN | `createInviteInputSchema` → 201 `InviteDto` | 403 | 4 |
| `GET /offices/:id/invites` | OWNER/ADMIN | → `InviteDto[]` | 403 | 4 |
| `DELETE /offices/:id/invites/:inviteId` | OWNER/ADMIN | → 204 (revoga) | 403, 404 | 4 |
| `GET /invites/:token` | pública | → `InvitePreviewDto` | 404 | 4 |
| `POST /invites/:token/accept` | user | → `OfficeDto`. Idempotente se a pessoa já for membro | 410 `INVITE_INVALID` | 4 |
| `PUT /offices/:id/map` | OWNER/ADMIN | `saveMapInputSchema` → `SaveMapResponse`; emite `office:map-updated` | 400, 403, 409 `CONFLICT` | 4 |
| `POST /media/token` | membro | `mediaTokenInputSchema` → `MediaTokenResponse`. Em `zone`, exige estar na zona e ela não estar trancada (OWNER/ADMIN sempre entram) | 404, 409 `NOT_IN_ZONE`, 423 `ZONE_LOCKED` | 3 |
| `GET /health` | pública | → `{ status, db, redis }` | 503 | 1 |

**Registro inicial de tarefas** (retrato do início do projeto; o registro vivo, com as decisões posteriores, é o `docs/TASKS.md`):

| ID | Fase | Agente | Tarefa | Depende de |
|---|---|---|---|---|
| F1-01…08 | 1 | Coordenador e equipe | Tasks 1–8 deste plano | — |
| F2-BE-01 | 2 | Backend | Auth: register, login, refresh com rotação e reuso, logout, rate limit no login | F1 |
| F2-BE-02 | 2 | Backend | Users: `/me`, `PATCH /me`, `PUT /me/avatar` | F2-BE-01 |
| F2-BE-03 | 2 | Backend | Offices: listar, criar, detalhar (com mapa) | F2-BE-01 |
| F2-MP-01 | 2 | Multiplayer | `PresenceService` (Redis) implementando `PresenceReader`; gateway `office:join/leave` com snapshot, um socket por usuário e `session:replaced` | F1 |
| F2-MP-02 | 2 | Multiplayer | `player:move` autoritativo (A\* + `nextAnchor` + rate limit) e `player:moved`; tranca de sala privada (`zone:lock`, `zone:locked`, liberação automática) | F2-MP-01 |
| F2-MP-03 | 2 | Multiplayer | Reconexão: tolerância de 30 s, `player:presence`, `player:left`; cliente `features/realtime` + `features/office` ligando socket ao `OfficeGame` | F2-MP-02, F2-GE-01 |
| F2-GE-01 | 2 | Motor virtual | Renderer isométrico real: pisos, paredes, móveis procedurais, ordenação por profundidade, câmera, zoom inteiro, clique no tile, setas, balões de fala, nomes | F1 |
| F2-AV-01 | 2 | Avatares | Compositor de pixel art em camadas (todos os estilos e cores de `AVATAR_STYLES`, 4 direções, parado e 4 frames de caminhada) | F1 |
| F2-AV-02 | 2 | Avatares | Editor de avatar (`/avatar`): abas, grade de peças, paleta, preview girando, salvar via `PUT /me/avatar` | F2-AV-01, F2-BE-02 |
| F2-FE-01 | 2 | Frontend | Telas de login e cadastro, sessão (bootstrap/refresh/logout), lista de escritórios, layout e identidade visual, HUD do escritório com slots para chat e mídia | F1 |
| F2-CH-01 | 2 | Chat | `ChatService` + gateway `chat:send` (OFFICE/ZONE/DM, persistência, rate limit) e `GET /offices/:id/messages` | F2-MP-01 (interface), F2-BE-03 |
| F2-CH-02 | 2 | Chat | Painel de chat (abas Geral/Sala/Privado, histórico, envio) e balão sobre o avatar | F2-CH-01, F2-FE-01 |
| F2-QA-01 | 2 | QA | E2E: cadastro → escritório → editar avatar; dois navegadores se veem andar e trocam mensagens | F2-* |
| F3-VO-01 | 3 | Voz | `POST /media/token` e salas LiveKit aberta e privada (a tranca de zona passou para F2-MP) | F2 |
| F3-VO-02 | 3 | Voz | Cliente: volume por distância, assinatura seletiva, troca de sala ao entrar e sair de zona privada, controles de microfone | F3-VO-01 |
| F3-VI-01 | 3 | Vídeo | Bolhas de câmera na área aberta; grade estilo Meet na sala privada; compartilhamento de tela (só em sala privada); `media:state` | F3-VO-01 |
| F3-QA-01 | 3 | QA | E2E com mídia falsa: volume muda com a distância; sala privada isola áudio; tranca recusa entrada | F3-* |
| F4-ME-01 | 4 | Editor de mapas | Modo de edição: pintar piso, paredes, móveis (girar e remover), zonas; salvar com `baseVersion` | F2 |
| F4-AD-01 | 4 | Administração | API e telas de membros, papéis, convites (link) e renomear escritório | F2 |
| F4-QA-01 | 4 | QA | E2E: dono edita mapa, convida membro, membro entra | F4-* |
| F5-QA-01 | 5 | QA + Documentação | Suíte completa em ambiente limpo e revisão de integração | F4 |
| F6-DO-01 | 6 | DevOps | Dockerfiles de produção, CI (build, test, e2e) e deploy (alvo a decidir) | F5 |

- [ ] **Step 1:** escrever os documentos e os 16 agentes.
- [ ] **Step 2:** revisão cruzada. Todo evento de `events.ts` está no `EVENTS.md`, todo schema citado no `API.md` existe em `@vo/shared`, e todo agente aponta diretórios que existem.
- [ ] **Step 3:** commit `docs: arquitetura, contratos, tarefas e agentes`.

---

## Fechamento da Fase 1

- [ ] `npm run build` → exit 0 · `npm test` → todos passam · `npm run typecheck` → exit 0 · `npm run lint` → exit 0 · `npm run e2e -- --grep @smoke` → passa.
- [ ] Com Docker: `npm run services:up && npm run db:migrate && npm run db:seed` e `GET /api/health` → `ok`.
- [ ] `docs/TASKS.md`: F1-01…08 marcadas como concluídas, cada uma citando o teste que a prova.

## Execução

Tasks 1, 2 e 3 são feitas pelo Coordenador, em sequência, porque são o contrato. Depois, a Task 4 (DevOps), a Task 5 (Backend), a Task 6 (Frontend) e a Task 8 (Documentação) rodam **em paralelo**, cada uma em diretórios disjuntos. A Task 7 (QA) roda depois da Task 6. O Coordenador revisa e integra cada entrega e roda a suíte inteira a cada integração.
