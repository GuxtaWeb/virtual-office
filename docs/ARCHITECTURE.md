# Arquitetura

Como o Virtual Office é montado, quem é dono de cada parte e por que as decisões foram tomadas. Este documento deriva do design aprovado (`docs/PROJECT.md`) e dos planos em `docs/superpowers/plans/`. Os contratos detalhados estão em `docs/API.md` (REST) e `docs/EVENTS.md` (Socket.IO).

## 1. Visão geral

```mermaid
flowchart LR
    subgraph browser["Navegador (Chrome e Edge; Firefox secundário)"]
        WEB["apps/web · @vo/web<br/>Next.js 16 · React 19 · Tailwind 4"]
        GAME["@vo/game<br/>Phaser 3.90"]
        AV["@vo/avatar<br/>spritesheets em canvas"]
        LKC["livekit-client"]
        WEB --> GAME
        WEB --> AV
        WEB --> LKC
    end

    subgraph node["Node no dev · contêiner na produção"]
        API["apps/api · @vo/api<br/>NestJS 12: REST /api + Socket.IO"]
    end

    subgraph compose["docker compose"]
        PG[("PostgreSQL 18")]
        RD[("Redis 8")]
        LK["LiveKit server"]
    end

    WEB -- "HTTP JSON /api<br/>Bearer + cookie vo_refresh" --> API
    WEB -- "Socket.IO (WebSocket)<br/>auth.token" --> API
    LKC -- "WebRTC: sinalização :7880<br/>mídia UDP :7882 ou TCP :7881" --> LK
    API -- "Prisma 7 + @prisma/adapter-pg" --> PG
    API -- "ioredis: presença, trancas,<br/>rate limit, adapter do Socket.IO" --> RD
    API -. "assina tokens com<br/>LIVEKIT_API_KEY e LIVEKIT_API_SECRET" .-> LK
```

| Peça     | Responsabilidade                                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| web      | Páginas (login, cadastro, escritórios, escritório, editor de avatar, admin, editor de mapa), estado do cliente, conexão Socket.IO, cliente LiveKit. Monta o Phaser só no navegador, com `dynamic(() => import(...), { ssr: false })`. |
| api      | Autenticação, usuários, escritórios, membros, convites, mapas, chat e tokens de mídia. É a **autoridade de posição** dos jogadores e a fonte da presença.                                                                             |
| Postgres | Tudo que precisa sobreviver a um reinício.                                                                                                                                                                                            |
| Redis    | Presença e posição em tempo real, trancas de sala, rate limiting e o adapter do Socket.IO (para escalar a API horizontalmente).                                                                                                       |
| LiveKit  | Áudio, vídeo e tela (Fase 3). A API só assina os tokens; a mídia vai direto do navegador para o LiveKit.                                                                                                                              |

## 2. Estado atual

| Peça                                                                          | Estado                                        | Tarefa                     |
| ----------------------------------------------------------------------------- | --------------------------------------------- | -------------------------- |
| Monorepo, `@vo/shared` (contratos) e `@vo/db` (schema, migration, seed)       | pronto                                        | F1-01 a F1-03              |
| Serviços (`docker-compose.yml`, `infra/`, `.env.example`)                     | pronto para desenvolvimento e testes          | F1-04                      |
| `apps/api`: autenticação, usuários, escritórios, tempo real e chat            | pronto                                        | F1-05, F2-BE, F2-MP, F2-CH |
| `apps/web`: login, cadastro, escritórios, escritório, chat e editor de avatar | pronto                                        | F2-FE, F2-MP, F2-CH, F2-AV |
| `@vo/game` (motor isométrico) e `@vo/avatar` (compositor)                     | pronto                                        | F2-GE-01, F2-AV-01         |
| E2E (Playwright)                                                              | `@smoke` e fluxos com a API real              | F1-07, F2-QA a F4-QA       |
| Voz, vídeo e tela por LiveKit                                                 | pronto                                        | F3-VO, F3-VI               |
| Editor de mapas e administração                                               | pronto                                        | F4-ME, F4-AD, F4-MP        |
| Produção (`infra/production`, `docs/DEPLOY.md`) e CI                          | testada nesta máquina e no CI; falta publicar | F6-DO-01                   |

Registro completo: `docs/TASKS.md`.

## 3. Pacotes

### 3.1 Workspaces

| Pacote       | Pasta             | Responsabilidade                                                                                                                                                                    | Build                                     | Dono                                                  |
| ------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------- |
| `@vo/shared` | `packages/shared` | Contratos: tipos, schemas zod, eventos, constantes, matemática isométrica, movimento, A\*, catálogo, mapa padrão. O subpath `@vo/shared/server` (argon2id e tokens) é só para Node. | `tsc` → `dist/`                           | Coordenador                                           |
| `@vo/db`     | `packages/db`     | Schema Prisma, migrations, seed, `createPrismaClient`                                                                                                                               | `prisma generate` + `tsc` → `dist/`       | Banco de dados                                        |
| `@vo/game`   | `packages/game`   | Motor Phaser: cenas, render isométrico, câmera, input, profundidade. Sem React.                                                                                                     | sem build: fonte TS transpilada pelo Next | Motor virtual (o modo de edição é do Editor de mapas) |
| `@vo/avatar` | `packages/avatar` | Compositor de avatar em camadas que gera spritesheets em canvas                                                                                                                     | sem build: fonte TS transpilada pelo Next | Avatares                                              |
| `@vo/api`    | `apps/api`        | NestJS: REST, gateway Socket.IO, tokens LiveKit                                                                                                                                     | `nest build` → `dist/`                    | por módulo (§6.1)                                     |
| `@vo/web`    | `apps/web`        | Next.js (App Router) + Tailwind; hospeda o Phaser                                                                                                                                   | `next build`                              | por pasta (§6.2)                                      |
| `@vo/e2e`    | `e2e`             | Playwright                                                                                                                                                                          | —                                         | QA                                                    |

### 3.2 Dependências entre pacotes

```mermaid
flowchart BT
    shared["@vo/shared"]
    db["@vo/db"] --> shared
    game["@vo/game"] --> shared
    avatar["@vo/avatar"] --> shared
    api["@vo/api"] --> shared
    api --> db
    web["@vo/web"] --> shared
    web --> game
    web --> avatar
    e2e["@vo/e2e"] --> shared
```

O Turborepo constrói nessa ordem: `build`, `typecheck`, `test` e `test:integration` dependem do `build` dos pacotes de que dependem (`^build`). `shared` e `db` exportam `dist/`, então precisam de build antes de `api` e `web`.

### 3.3 `@vo/shared` por arquivo

| Arquivo (`packages/shared/src`)          | Conteúdo principal                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `constants.ts`                           | `TILE_WIDTH` 64, `TILE_HEIGHT` 32, `MOVE_SPEED_TILES_PER_SEC` 4, `MS_PER_TILE` 250, `MAX_PATH_TILES` 256, `PRESENCE_GRACE_MS` 30 000, `MAX_PLAYERS_PER_OFFICE` 50, `CHAT_MAX_LENGTH` 500, `CHAT_PAGE_SIZE` 50, `VOICE_FULL_VOLUME_TILES` 2, `VOICE_SILENT_TILES` 7, `VOICE_SUBSCRIBE_TILES` 8, `VIDEO_BUBBLE_TILES` 3, `ACCESS_TOKEN_TTL_SEC` 900, `REFRESH_TOKEN_TTL_DAYS` 30, `REFRESH_COOKIE_NAME`, `MAP_MIN_SIZE` 8, `MAP_MAX_SIZE` 64, `RATE_LIMITS` |
| `errors.ts`                              | `ERROR_CODES`, `ErrorCode`, `ApiErrorBody`, `Ack<T>`, `isErrorCode`                                                                                                                                                                                                                                                                                                                                                                                       |
| `iso.ts`                                 | `TilePos`, `Point`, `Direction`, `DIRECTIONS`, `tileToScreen`, `screenToTile`, `screenToTileFloat`, `directionBetween`, `tileDistance`, `isoDepth`, `sameTile`                                                                                                                                                                                                                                                                                            |
| `movement.ts`                            | `MoveState`, `MoveSample`, `idleMove`, `moveDurationMs`, `sampleMove`, `currentTile`, `finalTile`, `nextAnchor`, `composeMove`                                                                                                                                                                                                                                                                                                                            |
| `pathfinding.ts`                         | `WalkGrid`, `FindPathOptions`, `isWalkable`, `findPath` (A\* determinístico), `findNearestTile`                                                                                                                                                                                                                                                                                                                                                           |
| `catalog.ts`                             | `FLOOR_KINDS`, `WALL_KINDS`, `FURNITURE_KINDS`, `FURNITURE_CATALOG`, `FLOOR_LABELS`, `WALL_LABELS`                                                                                                                                                                                                                                                                                                                                                        |
| `map.ts`                                 | `OfficeMapData`, `FurnitureInstance`, `ZoneDef`, `ZONE_KINDS`, `tilePosSchema`, `zoneIdSchema`, `officeMapSchema`, `tileIndex`, `furnitureSize`, `seatFacing`, `furnitureFootprint`, `buildWalkGrid`, `createZoneLookup`, `entryTile`                                                                                                                                                                                                                     |
| `avatar.ts`                              | `SKIN_TONES`, `HAIR_COLORS`, `CLOTH_COLORS`, `AVATAR_STYLES`, `AvatarAppearance`, `avatarAppearanceSchema`, `DEFAULT_AVATAR`, `randomAvatar`                                                                                                                                                                                                                                                                                                              |
| `avatar-sheet.ts`                        | `AVATAR_SHEET` (frames de 32×64, âncora (16,60), linhas `SE, SW, NW, NE`, 5 frames), `AVATAR_SHEET_WIDTH`, `AVATAR_SHEET_HEIGHT`, `avatarFrameRect`                                                                                                                                                                                                                                                                                                       |
| `schemas/auth.ts`                        | `emailSchema`, `passwordSchema`, `displayNameSchema`, `registerInputSchema`, `loginInputSchema`, `updateMeInputSchema`, `UserDto`, `AuthResponse`                                                                                                                                                                                                                                                                                                         |
| `schemas/office.ts`                      | `OFFICE_ROLES`, `officeNameSchema`, `createOfficeInputSchema`, `updateOfficeInputSchema`, `updateMemberInputSchema`, `createInviteInputSchema`, `saveMapInputSchema`, `OfficeDto`, `OfficeDetailDto`, `MemberDto`, `InviteDto`, `InvitePreviewDto`, `SaveMapResponse`                                                                                                                                                                                     |
| `schemas/chat.ts`                        | `CHAT_CHANNELS`, `chatTextSchema`, `chatSendInputSchema`, `chatHistoryQuerySchema`, `ChatMessageDto`, `dmKey`                                                                                                                                                                                                                                                                                                                                             |
| `schemas/media.ts`                       | `mediaRoomSchema`, `mediaTokenInputSchema`, `MediaTokenResponse`, `mediaRoomName`, `MediaState`, `mediaStateSchema`, `MEDIA_OFF`                                                                                                                                                                                                                                                                                                                          |
| `events.ts`                              | `PlayerState`, `OfficeSnapshot`, `ClientToServerEvents`, `ServerToClientEvents`, `InterServerEvents`, `SocketData`, `clientEventSchemas`, `SOCKET_AUTH_ERROR`                                                                                                                                                                                                                                                                                             |
| `templates/default-office.ts`            | `createDefaultOfficeMap()`: mapa 32×24 com recepção (spawn), área de trabalho, lounge e as salas privadas Aurora e Boreal                                                                                                                                                                                                                                                                                                                                 |
| `server/password.ts`, `server/tokens.ts` | `hashPassword`, `verifyPassword` (argon2id nativo do Node), `generateToken`, `sha256`. Exportados só por `@vo/shared/server`.                                                                                                                                                                                                                                                                                                                             |

### 3.4 Modelo de dados (`@vo/db`)

```mermaid
erDiagram
    User ||--o{ Session : "refresh tokens"
    User ||--o{ OfficeMember : "participa"
    Office ||--o{ OfficeMember : "membros"
    Office ||--o{ Invite : "convites"
    User ||--o{ Invite : "criou"
    Office ||--o{ OfficeMap : "versões do mapa"
    Office ||--o{ ChatMessage : "mensagens"
    User ||--o{ ChatMessage : "enviou"
    User |o--o{ ChatMessage : "recebeu (DM)"

    User {
        string id PK
        string email UK "sempre minúsculo"
        string passwordHash "argon2id, formato PHC"
        string displayName
        json avatar "AvatarAppearance"
    }
    Session {
        string id PK
        string userId FK
        string tokenHash UK "sha256 do refresh"
        string family "rotação e detecção de reuso"
        datetime expiresAt
        datetime revokedAt "opcional"
        string replacedById "opcional"
    }
    Office {
        string id PK
        string name
        int currentMapVersion "padrão 1"
    }
    OfficeMember {
        string officeId PK, FK
        string userId PK, FK
        enum role "OWNER, ADMIN ou MEMBER"
    }
    Invite {
        string id PK
        string officeId FK
        string token UK
        string createdById FK
        datetime expiresAt
        int maxUses
        int uses "padrão 0"
        datetime revokedAt "opcional"
    }
    OfficeMap {
        string id PK
        string officeId FK "único com version"
        int version
        json data "OfficeMapData, com as zonas"
    }
    ChatMessage {
        string id PK
        string officeId FK
        enum channel "OFFICE, ZONE ou DM"
        string zoneId "em ZONE"
        string senderId FK
        string recipientId FK "em DM"
        string dmKey "em DM"
        string text "VarChar 500"
    }
```

- Prisma 7.10.1 com o gerador `prisma-client` (ESM, imports com `.js`), saída em `packages/db/src/generated/prisma` (fora do git) e adapter `@prisma/adapter-pg`. A URL do banco fica em `prisma.config.ts`, que lê `DATABASE_URL` do `.env` da raiz.
- Migration inicial: `packages/db/prisma/migrations/20261221000000_init`, gerada sem banco com `prisma migrate diff`.
- Todas as chaves estrangeiras apagam em cascata. `OfficeMap.createdById` é só uma coluna, sem chave estrangeira. `Office.currentMapVersion` aponta para `OfficeMap.version` (`@@unique([officeId, version])`).
- Índices de chat: `[officeId, channel, createdAt]`, `[officeId, zoneId, createdAt]` e `[officeId, dmKey, createdAt]`. Sessões: `tokenHash` único, índices em `userId` e `family`.
- Colunas `Json` são validadas na API com os schemas de `@vo/shared` (`avatarAppearanceSchema`, `officeMapSchema`).
- Seed (`npm run db:seed`, `runSeed`): `ana@demo.local` (`OWNER`) e `bruno@demo.local` (`MEMBER`), senha `demo12345`, no "Escritório Demo" (`demo-office`). É idempotente (upserts numa transação): rodar de novo redefine a senha e o papel dos dois e preserva nomes, avatares, o escritório e o mapa.

## 4. Serviços, portas e ambiente

### 4.1 Portas locais

| Serviço    | Porta | Protocolo        | Observação                                                                 |
| ---------- | ----- | ---------------- | -------------------------------------------------------------------------- |
| web (Next) | 3000  | HTTP             | `npm run dev`                                                              |
| api (Nest) | 4000  | HTTP e WebSocket | `API_PORT`                                                                 |
| PostgreSQL | 5432  | TCP              | usuário e senha `vo`/`vo`; bancos `virtual_office` e `virtual_office_test` |
| Redis      | 6379  | TCP              | sem persistência no dev                                                    |
| LiveKit    | 7880  | HTTP e WebSocket | sinalização (`LIVEKIT_URL`)                                                |
| LiveKit    | 7881  | TCP              | WebRTC sobre TCP (`rtc.tcp_port`)                                          |
| LiveKit    | 7882  | UDP              | mídia WebRTC numa porta só, com mux (`rtc.udp_port`)                       |

O LiveKit usa uma única porta UDP porque o Windows/Hyper-V reserva as portas 50000–50059, e o Docker Desktop não consegue publicar uma faixa que caia nelas. No dev, o LiveKit anuncia `127.0.0.1` aos navegadores (`--node-ip 127.0.0.1` na linha de comando, `use_external_ip: false`).

### 4.2 Arquivos de infraestrutura

| Arquivo                              | Conteúdo                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`                 | Projeto `virtual-office` com `postgres:18-alpine` (volume `pgdata` em `/var/lib/postgresql`, healthcheck `pg_isready`), `redis:8-alpine` (sem persistência, healthcheck `redis-cli ping`) e `livekit/livekit-server:latest` (`--config /etc/livekit.yaml --node-ip 127.0.0.1`). É a fonte da verdade dos serviços em dev, testes e produção. |
| `infra/postgres/init/01-test-db.sql` | Cria o banco `virtual_office_test` na primeira subida do volume.                                                                                                                                                                                                                                                                             |
| `infra/livekit/livekit.yaml`         | Porta 7880, `rtc.tcp_port: 7881`, `rtc.udp_port: 7882`, `use_external_ip: false` e a chave de dev `devkey`. Só para desenvolvimento.                                                                                                                                                                                                         |
| `.env.example`                       | Todas as variáveis abaixo, com valores de dev que batem com o compose. Copie para `.env` na raiz.                                                                                                                                                                                                                                            |

Web e API rodam com Node direto no dev (`npm run dev`) e em contêiner na produção (Fase 6).

### 4.3 Variáveis de ambiente

O `.env` fica na raiz do repositório.

| Variável               | Valor de dev (`.env.example`)                           | Quem lê                                  | Para quê                                                                                                  |
| ---------------------- | ------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`         | `postgresql://vo:vo@localhost:5432/virtual_office`      | `@vo/db` (`prisma.config.ts`, seed), api | banco principal                                                                                           |
| `DATABASE_URL_TEST`    | `postgresql://vo:vo@localhost:5432/virtual_office_test` | testes de integração                     | banco de teste                                                                                            |
| `REDIS_URL`            | `redis://localhost:6379`                                | api                                      | presença, trancas, rate limit, adapter                                                                    |
| `API_PORT`             | `4000`                                                  | api                                      | porta HTTP e WebSocket (padrão 4000)                                                                      |
| `WEB_ORIGIN`           | `http://localhost:3000`                                 | api                                      | origem liberada no CORS do REST e do Socket.IO                                                            |
| `TRUST_PROXY`          | `0`                                                     | api                                      | quantos proxies há na frente da API (na produção, 1): é deles que vem o IP de quem chama                  |
| `JWT_SECRET`           | um valor de dev                                         | api                                      | assina o access token; mínimo 32 caracteres; troque em produção                                           |
| `LIVEKIT_URL`          | `ws://localhost:7880`                                   | api                                      | volta em `MediaTokenResponse.url`                                                                         |
| `LIVEKIT_INTERNAL_URL` | igual a `LIVEKIT_URL`                                   | api                                      | por onde a API fala com o LiveKit, quando não é pelo endereço público (na produção, a rede interna)       |
| `LIVEKIT_API_KEY`      | `devkey`                                                | api                                      | assina tokens LiveKit; igual à chave de `infra/livekit/livekit.yaml`                                      |
| `LIVEKIT_API_SECRET`   | `devsecret-change-me-devsecret-change-me`               | api                                      | segredo da chave acima; 32+ caracteres                                                                    |
| `LIVEKIT_ROOM_PREFIX`  | vazio                                                   | api                                      | começo do nome das salas do LiveKit; um para cada ambiente que divide o mesmo servidor (`e2e:`, `voice:`) |
| `NEXT_PUBLIC_API_URL`  | `http://localhost:4000`                                 | web                                      | base do REST e do Socket.IO                                                                               |
| `NODE_ENV`             | não está no arquivo                                     | api                                      | `development` (padrão), `test` ou `production`                                                            |
| `E2E_WITH_API`         | não está no arquivo                                     | e2e                                      | `1` roda também os fluxos de `e2e/tests/flows`, com web, API, banco e índice do Redis próprios            |

- A API valida o ambiente na subida com `envSchema` e `loadEnv` (Task 5): se faltar variável ou o segredo for fraco, ela não sobe e o erro lista as chaves inválidas. Ela lê o `.env` da raiz com `process.loadEnvFile`.
- O Next lê arquivos `.env` só da pasta do app (`apps/web`), não da raiz. Sem `apps/web/.env`, valem os padrões de `apps/web/src/lib/env.ts` (Task 6), que apontam para `localhost`.

## 5. Fluxos de dados

### 5.1 Login e refresh

```mermaid
sequenceDiagram
    autonumber
    participant B as Navegador (web)
    participant A as API (auth)
    participant DB as Postgres
    B->>A: POST /api/auth/login { email, password }
    A->>DB: User pelo e-mail; verifyPassword (argon2id)
    A->>DB: Session { tokenHash: sha256(refresh), family, expiresAt: +30 dias }
    A-->>B: 200 AuthResponse + Set-Cookie vo_refresh (HttpOnly, Path=/api/auth)
    Note over B: accessToken só em memória (setAccessToken)
    B->>A: GET /api/offices (Authorization: Bearer)
    A-->>B: 401 UNAUTHORIZED (o token de 15 min expirou)
    B->>A: POST /api/auth/refresh (cookie)
    A->>DB: revoga a Session antiga (replacedById) e cria a nova na mesma family
    A-->>B: 200 AuthResponse + cookie novo
    B->>A: repete GET /api/offices
```

- Ao abrir a página, `useSession.bootstrap()` chama `refreshSession()`. Com cookie válido, a pessoa já entra logada.
- O cliente HTTP (`api<T>`) faz **uma** tentativa de refresh por 401, compartilhada entre chamadas simultâneas. Se ela falhar, `onSessionExpired` leva ao login.
- Um refresh token já girado que reaparece revoga a família inteira (roubo de token).

### 5.2 Entrar no escritório

1. `/offices` lista os escritórios (`GET /api/offices`).
2. A página `/offices/[officeId]` monta `OfficeSessionProvider` (Multiplayer), que conecta o socket (`connectOfficeSocket()`) e emite `office:join`.
3. O ack traz o `OfficeSnapshot`: mapa, jogadores, salas trancadas e `serverTime`. O cliente calcula o offset do relógio.
4. `OfficeView` (Multiplayer) cria o `OfficeGame` (Motor virtual), passa o mapa e o offset, e cria cada jogador com a spritesheet de `renderAvatarSheet(avatar)` (Avatares).
5. `OfficeHud` (Frontend) e `ChatPanel` (Chat) leem o mesmo estado com `useOfficeSession()`.

Detalhes: `docs/EVENTS.md` §1.1 e §13.1.

### 5.3 Movimento

Clique no tile → `onTileClick` → `OfficeSession.move(to)` → `player:move`. O servidor calcula a rota com `findPath` a partir de `nextAnchor`, monta o estado com `composeMove`, grava no Redis e transmite `player:moved`. Todos os clientes desenham com `sampleMove(move, Date.now() + offset)` e veem o mesmo trajeto, porque o `MoveState` é autossuficiente. Detalhes: `docs/EVENTS.md` §4 e §13.2–13.3.

### 5.4 Chat

`chat:send` → validação e limite → zona atual (em `ZONE`) pelo `PresenceReader` → grava `ChatMessage` no Postgres → `chat:message` para o escritório, para quem está na zona ou para as duas pessoas da DM. O painel carrega as 50 mensagens anteriores e as páginas mais antigas por REST (`GET /offices/:id/messages`). Detalhes: `docs/EVENTS.md` §13.4–13.5 e `docs/API.md`.

### 5.5 Mídia

```mermaid
flowchart TD
    subgraph aberta["Área aberta · sala LiveKit office:{id}:open"]
        direction LR
        V1["até 2 tiles: volume 100%"] --> V2["de 2 a 7 tiles: cai linear"] --> V3["7 tiles ou mais: 0%"]
        SUB["assina só quem está a até 8 tiles"]
        CAM["bolhas de câmera de quem está a até 3 tiles"]
    end
    subgraph privada["Sala privada · sala LiveKit office:{id}:zone:{zoneId}"]
        P1["token só para quem está na zona"]
        P2["áudio pleno para todos dentro<br/>grade de vídeo · compartilhar tela"]
    end
    aberta -- "entra numa zona PRIVATE" --> privada
    privada -- "sai da zona" --> aberta
```

- O cliente (`OfficeMediaProvider`, da Voz) pede `POST /media/token` (`{ officeId, room }`) e conecta o `livekit-client` na sala devolvida. É uma conexão só, que segue a zona do avatar; o Vídeo desenha o que ela entrega (`useOfficeMedia()`).
- Na área aberta, o volume depende só da distância (`tileDistance`, `VOICE_FULL_VOLUME_TILES`, `VOICE_SILENT_TILES`, `VOICE_SUBSCRIBE_TILES`, `VIDEO_BUBBLE_TILES`). Zonas `OPEN` não mudam quem ouve quem.
- Cada sala privada é uma sala LiveKit separada, e só quem está dentro recebe o token. A privacidade é garantida pelo servidor, não pelo volume no cliente.
- O token não basta: o LiveKit renova sozinho o de quem está conectado, e não cumpre a revogação (medido na versão 1.14.1). Por isso a API confere as salas a cada segundo e tira quem saiu do lugar. Se a pessoa volta com o token antigo, a sala troca de nome.
- Compartilhar tela só existe dentro de sala privada. O estado de microfone, câmera e tela vai por `media:state` → `player:media`.

## 6. Módulos e donos

A tabela geral de donos é a do `docs/PROJECT.md` §8. Os planos detalham as pastas.

### 6.1 API (`apps/api/src`)

| Pasta ou arquivo                                             | Dono                                         | Tarefas      |
| ------------------------------------------------------------ | -------------------------------------------- | ------------ |
| `main.ts`, `config/`, `infra/`, `common/`, `modules/health/` | criados pelo Backend na F1-05                | F1-05        |
| `app.module.ts`, `common/events/` (`DomainEvents`)           | Coordenador (pontos de integração da Fase 2) | —            |
| `modules/auth`, `modules/users`, `modules/offices`           | Backend                                      | F2-BE-01..03 |
| `modules/admin`, `modules/invites`                           | Administração                                | F4-AD-01     |
| `modules/realtime`                                           | Multiplayer                                  | F2-MP-01..03 |
| `modules/chat`                                               | Chat                                         | F2-CH-01     |
| `modules/media`                                              | Voz                                          | F3-VO-01     |
| `modules/maps`                                               | Editor de mapas                              | F4-ME-01     |

Cada módulo Nest (`AuthModule`, `UsersModule`, `OfficesModule`, `RealtimeModule`, `ChatModule`) já está registrado no `app.module.ts`. O dono preenche o próprio `<nome>.module.ts` e não mexe no `app.module.ts`.

### 6.2 Web (`apps/web/src`)

| Pasta                                                                           | Dono            | Tarefas         |
| ------------------------------------------------------------------------------- | --------------- | --------------- |
| `app/` (menos `app/avatar`, `app/admin` e `app/invites`), `components/`, `lib/` | Frontend        | F1-06, F2-FE-01 |
| `features/realtime`, `features/office`                                          | Multiplayer     | F2-MP-03        |
| `app/avatar`, `features/avatar-editor`                                          | Avatares        | F2-AV-02        |
| `features/chat`                                                                 | Chat            | F2-CH-02        |
| `features/voice`                                                                | Voz             | F3-VO-02        |
| `features/video`                                                                | Vídeo           | F3-VI-01        |
| `features/map-editor`                                                           | Editor de mapas | F4-ME-01        |
| `app/admin`, `app/invites`, `features/admin`                                    | Administração   | F4-AD-01        |

### 6.3 Pontos de integração da Fase 2

Fixados pelo Coordenador antes do disparo, com stubs que já compilam:

- **API:** módulos Nest registrados e o barramento `DomainEvents` (`user.profile-updated`, `office.member-removed`, `office.map-updated`; ver `docs/EVENTS.md` §10).
- **Web:** a página `apps/web/src/app/offices/[officeId]/page.tsx` compõe `OfficeSessionProvider` (`features/realtime`), `OfficeView` (`features/office`), `OfficeHud` (Frontend) e `ChatPanel` (`features/chat`). A interface `OfficeSession` está em `docs/EVENTS.md` §1.1.

### 6.4 Pontos de integração da Fase 3

- **API:** `MediaModule` registrado no `AppModule` e `LIVEKIT_ROOM_PREFIX`.
- **Web:** `OfficeMediaProvider` e `useOfficeMedia()` (`features/voice/office-media.tsx`), a `MediaBar` (`components/media-bar.tsx`) com `VoiceControls` e `VideoControls`, e a `VideoStage` entre o mapa e o HUD.

### 6.5 Pontos de integração da Fase 4

- **Contratos:** `role` no `player:updated`, `office:removed` e o evento de domínio `office.member-updated` (`docs/EVENTS.md` §3.2 e §10).
- **API:** `AdminModule`, `InvitesModule` e `MapsModule` registrados no `AppModule`.
- **Web:** `components/office-room.tsx` compõe tudo o que aparece dentro do escritório e troca o jogo pelo `MapEditor` (`features/map-editor`) durante a edição; `adminPath` e `invitePath` em `lib/routes.ts`; as páginas `app/admin/[officeId]` e `app/invites/[token]`.

## 7. Decisões

| Decisão                                                | Por quê                                                                                                                                                                                                                                          | Onde                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| **ESM em tudo**                                        | Um só sistema de módulos do navegador à API. O gerador `prisma-client` do Prisma 7 emite ESM, e Next, Vitest e Phaser já trabalham assim. Com `NodeNext`, os imports relativos de `shared`, `db` e `api` levam `.js`.                            | `"type": "module"` em todo `package.json`; `tsconfig.base.json` |
| **TypeScript 6.0.3, não 7**                            | O `@nestjs/cli` 12 usa `~6.0.2` e o `typescript-eslint` exige `<6.1.0`.                                                                                                                                                                          | `package.json` da raiz (versão exata)                           |
| **Prisma 7.10.1, não 8**                               | A tag `latest` aponta para o 8.0.0-rc, que não é estável. O 7.10.1 já tem o gerador ESM e o adapter de driver `@prisma/adapter-pg`.                                                                                                              | `packages/db/package.json` (versões exatas)                     |
| **Phaser 3.90**                                        | Pedido do usuário: a stack definida inclui Phaser 3.                                                                                                                                                                                             | `packages/game`                                                 |
| **Zonas dentro do JSON do mapa**                       | Mapa e zonas mudam juntos no editor e são versionados juntos. O chat de zona referencia o id estável da zona. Substitui a tabela `Zone` citada no PROJECT §7.2.                                                                                  | `OfficeMapData.zones`, coluna `OfficeMap.data`                  |
| **Aparência do avatar como coluna de `User`**          | A relação é sempre 1:1, e a coluna evita um join. Substitui o modelo `Avatar` citado no PROJECT §7.2.                                                                                                                                            | `User.avatar` (`Json`)                                          |
| **`composeMove`**                                      | Mudar de rota no meio do caminho mantém o passo em andamento: a posição no instante da troca não muda, sem lógica especial no cliente. Foi adicionado durante a implementação.                                                                   | `packages/shared/src/movement.ts`                               |
| **A\* determinístico e compartilhado**                 | Cliente e servidor calculam a mesma rota com o mesmo código: vizinhos na ordem `+x, +y, −x, −y` e desempate por `f`, `h` e ordem de inserção. O cliente pode prever o caminho, e o servidor continua a autoridade.                               | `packages/shared/src/pathfinding.ts`                            |
| **argon2id nativo do Node**                            | `crypto.argon2` dispensa dependência nativa e compilação no Windows. Parâmetros OWASP (19 MiB, 2 passadas, paralelismo 1) e hash no formato PHC.                                                                                                 | `@vo/shared/server` (`hashPassword`, `verifyPassword`)          |
| **Refresh opaco, rotativo e com família**              | Sessões revogáveis no banco (só o hash é salvo) e detecção de reuso: um token roubado e reapresentado derruba a família inteira.                                                                                                                 | `Session`, `docs/API.md` §1.2                                   |
| **LiveKit híbrido**                                    | A área aberta é uma sala com volume por distância e assinatura seletiva. Cada sala privada é uma sala LiveKit separada, e o token só é emitido pelo servidor a quem está dentro. Volume só no cliente deixaria um cliente modificado ouvir tudo. | `POST /media/token`, `mediaRoomName`                            |
| **Tranca de sala no movimento (Fase 2)**               | A tranca decide por onde se anda, então fica com o Multiplayer: quem está fora não acha rota para dentro, e a mídia não precisa checar a tranca.                                                                                                 | `docs/EVENTS.md` §5                                             |
| **LiveKit numa porta UDP (7882)**                      | O Windows/Hyper-V reserva 50000–50059, e o Docker Desktop não publica faixas nessa região. O modo mux usa uma porta só.                                                                                                                          | `docker-compose.yml`, `infra/livekit/livekit.yaml`              |
| **npm workspaces, sem pnpm**                           | Evita instalar outro gerenciador; npm 11 e Turborepo bastam.                                                                                                                                                                                     | `package.json` da raiz                                          |
| **Dependências de todas as fases instaladas na F1-01** | Agentes paralelos não disputam o `package-lock.json`.                                                                                                                                                                                            | `package-lock.json`                                             |
| **Scripts portáveis Windows e bash**                   | Nada de `rm -rf` nem `export` nos scripts; limpeza com `node scripts/clean.mjs`. Fim de linha LF pelo `.gitattributes`.                                                                                                                          | `scripts/clean.mjs`, `.gitattributes`                           |
| **`npm test` sem Docker**                              | Os testes unitários rodam em qualquer máquina. O que precisa de Postgres, Redis ou LiveKit fica em `test:integration` (`*.int.test.ts`).                                                                                                         | scripts dos workspaces                                          |
| **`@vo/game` e `@vo/avatar` como fonte TS**            | Só rodam no navegador; o Next os transpila (`transpilePackages`), sem build próprio.                                                                                                                                                             | `exports` apontando para `./src/index.ts`                       |
| **Subpath `@vo/shared/server`**                        | Mantém `node:crypto` fora do bundle do navegador.                                                                                                                                                                                                | `packages/shared/package.json` (`exports`)                      |

Decisões de produto (sem recuperação de senha, três papéis, paredes que não bloqueiam som, tela só em sala privada e outras) estão no `docs/PROJECT.md` §2 e §7.

## 8. Decisões de propriedade e comportamento (Coordenador)

Lacunas que os planos não fechavam, já decididas. O PROJECT §8 e o `CLAUDE.md` refletem estas decisões.

1. **Infraestrutura comum da API** (`apps/api/src/{common,config,infra,testing}`, `app.module.ts`, `main.ts`, `app.setup.ts`): é do Coordenador. Quem precisar mudar algo ali pede no `docs/TASKS.md`.
2. **`apps/web/src/features/admin`**: da Administração, junto com `apps/web/src/app/admin` (Fase 4).
3. **Convites** (`apps/api/src/modules/invites`): passam do Backend para a Administração na Fase 4 (F4-AD-01). O Backend não tem tarefa de convites.
4. **`PUT /offices/:id/map`**: do Editor de mapas, num módulo novo `apps/api/src/modules/maps` (F4-ME-01). Ao salvar, publica `office.map-updated` no `DomainEvents`.
5. **`media:state` no servidor**: do Multiplayer, na Fase 2 (grava em `PlayerState.media` e emite `player:media`). No cliente, só a Voz chama `setMediaState` (EVENTS.md §12).
6. **Token expirado com o socket aberto**: resolvido na F1-05. O `AppIoAdapter` fecha o transporte quando o token vence; o cliente renova antes e reconecta, e o servidor só avisa a desconexão depois de 3 s (EVENTS.md §12).
