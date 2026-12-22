# API REST

Contrato HTTP do Virtual Office. Os tipos vêm de `@vo/shared` (`packages/shared/src`); este documento diz como a API os usa. Só o Coordenador altera este arquivo. Para pedir mudança, use a tabela "Pedidos de mudança de contrato" em `docs/TASKS.md`.

**Estado:** todos os schemas e DTOs citados aqui existem em `@vo/shared`. A API (`apps/api`) está em construção (F1-05). Os nomes do lado da API seguem a Task 5 do plano da Fase 1 (`ERROR_STATUS`, `AppException`, `ApiExceptionFilter`, `ZodPipe`, `OfficeAccessService`, `OfficeMapService`, `PresenceReader`) e os pontos de integração do plano da Fase 2 (`DomainEvents`). Planos: `docs/superpowers/plans/`.

## 1. Convenções

### 1.1 Base, formato e validação

- Base: `{NEXT_PUBLIC_API_URL}/api`. Em dev, `http://localhost:4000/api`. O prefixo global `api` é aplicado no `main.ts`.
- Corpo e resposta em JSON. Datas são strings ISO 8601 em UTC, como `"2026-12-21T15:04:05.000Z"`.
- IDs são strings: cuid gerado pelo Prisma, menos os ids fixos do seed (`demo-ana`, `demo-bruno`, `demo-office`).
- Toda entrada (corpo e query) passa pelo schema zod indicado na tabela, com `ZodPipe` ou `parseOrThrow`. Os schemas normalizam: o e-mail sai aparado e em minúsculas (`" Ana@X.com "` → `"ana@x.com"`), e nomes e textos saem sem espaços nas pontas.
- CORS só para a origem `WEB_ORIGIN`, com credenciais. O cliente web chama com `credentials: 'include'`, para o cookie de refresh ir junto.

### 1.2 Autenticação e sessão

| Peça          | Como funciona                                                                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access token  | JWT HS256 com `sub` (id do usuário) e `email`, válido por `ACCESS_TOKEN_TTL_SEC` = 900 s. Vai no cabeçalho `Authorization: Bearer <accessToken>`. O cliente guarda o token só em memória. |
| Refresh token | Opaco, gerado com `generateToken()` (32 bytes em base64url). Vai no cookie `vo_refresh` (`REFRESH_COOKIE_NAME`). O banco guarda só `sha256(token)` em `Session.tokenHash`.                |
| Rotação       | Cada `POST /auth/refresh` emite um token novo na mesma `Session.family` e revoga o anterior (`revokedAt`, `replacedById`).                                                                |
| Reuso         | Reapresentar um refresh token já girado revoga a família inteira e responde 401.                                                                                                          |

Atributos do cookie `vo_refresh`:

| Atributo   | Valor                                                          |
| ---------- | -------------------------------------------------------------- |
| `HttpOnly` | sim                                                            |
| `SameSite` | `Lax`                                                          |
| `Secure`   | só com a web em https (`WEB_ORIGIN`): em produção, sempre      |
| `Path`     | `/api/auth` (o navegador só envia o cookie para `/api/auth/*`) |
| `Max-Age`  | `REFRESH_TOKEN_TTL_DAYS` = 30 dias (2 592 000 s)               |

Exemplo de cabeçalho: `Set-Cookie: vo_refresh=<token>; Max-Age=2592000; Path=/api/auth; HttpOnly; SameSite=Lax`.

### 1.3 Níveis de acesso

| Nível             | Quem passa                                                                      |
| ----------------- | ------------------------------------------------------------------------------- |
| pública           | qualquer pessoa                                                                 |
| cookie            | quem envia um `vo_refresh` válido                                               |
| user              | quem envia um Bearer válido                                                     |
| membro            | user que é `OfficeMember` do escritório da rota, com qualquer papel             |
| `OWNER` / `ADMIN` | membro com um dos papéis listados (`OFFICE_ROLES` = `OWNER`, `ADMIN`, `MEMBER`) |

Quem não é membro recebe **404 `NOT_FOUND`**, não 403: a API não revela que o escritório existe (`OfficeAccessService.requireRole`). Um membro sem o papel exigido recebe 403 `FORBIDDEN`.

### 1.4 Erros

Toda resposta de erro tem o formato `ApiErrorBody` (`packages/shared/src/errors.ts`):

```ts
interface ApiErrorBody {
  statusCode: number; // igual ao status HTTP
  code: ErrorCode; // um dos ERROR_CODES
  message: string; // texto legível, em pt-BR
  details?: unknown; // em VALIDATION_FAILED: as issues do zod
}
```

- Um `ZodError` vira 400 `VALIDATION_FAILED`, com `details` = lista de issues. Cada issue traz `path` (onde) e `message` (o quê).
- Um erro inesperado vira 500 `INTERNAL`, sem vazar a mensagem original.
- No Socket.IO os mesmos códigos chegam em `Ack.error.code`, sem status HTTP (ver `docs/EVENTS.md`).

Código → status HTTP. O mapa é o `ERROR_STATUS` da Task 5; `AppException(code, message, status?)` usa esse status quando `status` não é passado.

| `code`                | HTTP | Uso previsto                                                                                                                  |
| --------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------- |
| `VALIDATION_FAILED`   | 400  | Corpo, query ou payload reprovado no schema zod. `details` traz as issues.                                                    |
| `INVALID_CREDENTIALS` | 401  | Login com e-mail ou senha errados. A resposta não diz qual dos dois.                                                          |
| `UNAUTHORIZED`        | 401  | Bearer ausente, inválido ou expirado. Refresh ausente, inválido, expirado ou reusado.                                         |
| `FORBIDDEN`           | 403  | Membro sem o papel exigido, ou ação proibida pela regra (ex.: `ADMIN` removendo o `OWNER`, `zone:lock` numa zona `OPEN`).     |
| `NOT_FOUND`           | 404  | Recurso inexistente, ou quem pede não é membro do escritório.                                                                 |
| `EMAIL_TAKEN`         | 409  | Cadastro com um e-mail já usado.                                                                                              |
| `CONFLICT`            | 409  | `baseVersion` diferente da versão atual do mapa.                                                                              |
| `NOT_IN_ZONE`         | 409  | Ação que exige estar numa zona: chat e histórico `ZONE`, token de mídia de zona, `zone:lock`.                                 |
| `NOT_IN_OFFICE`       | 409  | Evento de socket enviado antes do `office:join`.                                                                              |
| `OFFICE_FULL`         | 409  | `office:join` com o escritório já em `MAX_PLAYERS_PER_OFFICE` (50) pessoas.                                                   |
| `INVITE_INVALID`      | 410  | Convite expirado, revogado ou sem usos restantes.                                                                             |
| `PATH_NOT_FOUND`      | 422  | `player:move` sem rota até o destino, inclusive para dentro de uma sala trancada.                                             |
| `ZONE_LOCKED`         | 423  | Sem uso definido hoje: a tranca é garantida pelo movimento (`PATH_NOT_FOUND`) e o token de mídia só exige estar na zona (§4). |
| `RATE_LIMITED`        | 429  | Passou de um limite de `RATE_LIMITS`.                                                                                         |
| `INTERNAL`            | 500  | Erro inesperado.                                                                                                              |

### 1.5 Limite de taxa

No Redis, por `RATE_LIMITS`. `POST /auth/login`: 5 tentativas por minuto por IP + e-mail (`login`) e 60 por minuto por IP (`loginIp`), para que trocar de e-mail não zere a conta. `POST /auth/register`: 60 a cada 10 minutos por IP (`register`). Uma empresa inteira pode sair pelo mesmo IP, por isso os limites por IP são folgados. Acima deles, 429 `RATE_LIMITED` com `Retry-After`. Os limites dos eventos estão em `docs/EVENTS.md` §11.

## 2. Endpoints

### 2.1 Resumo

Rotas relativas à base `/api`. "Tarefa" é o ID em `docs/TASKS.md` que implementa a rota.

| #   | Método e rota                           | Auth                                 | Entrada (`@vo/shared`)          | Saída                                        | Erros                                            | Fase | Tarefa   |
| --- | --------------------------------------- | ------------------------------------ | ------------------------------- | -------------------------------------------- | ------------------------------------------------ | ---- | -------- |
| 1   | `POST /auth/register`                   | pública                              | corpo `registerInputSchema`     | 201 `AuthResponse` + cookie `vo_refresh`     | 400, 409 `EMAIL_TAKEN`, 429 `RATE_LIMITED`       | 2    | F2-BE-01 |
| 2   | `POST /auth/login`                      | pública                              | corpo `loginInputSchema`        | 200 `AuthResponse` + cookie                  | 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED`    | 2    | F2-BE-01 |
| 3   | `POST /auth/refresh`                    | cookie                               | —                               | 200 `AuthResponse` + cookie novo             | 401 `UNAUTHORIZED`                               | 2    | F2-BE-01 |
| 4   | `POST /auth/logout`                     | cookie                               | —                               | 204, cookie apagado                          | —                                                | 2    | F2-BE-01 |
| 5   | `GET /me`                               | user                                 | —                               | 200 `UserDto`                                | 401                                              | 2    | F2-BE-02 |
| 6   | `PATCH /me`                             | user                                 | corpo `updateMeInputSchema`     | 200 `UserDto`                                | 400                                              | 2    | F2-BE-02 |
| 7   | `PUT /me/avatar`                        | user                                 | corpo `avatarAppearanceSchema`  | 200 `UserDto`                                | 400                                              | 2    | F2-BE-02 |
| 8   | `GET /offices`                          | user                                 | —                               | 200 `OfficeDto[]`                            | —                                                | 2    | F2-BE-03 |
| 9   | `POST /offices`                         | user                                 | corpo `createOfficeInputSchema` | 201 `OfficeDto`                              | 400                                              | 2    | F2-BE-03 |
| 10  | `GET /offices/:id`                      | membro                               | —                               | 200 `OfficeDetailDto`                        | 404                                              | 2    | F2-BE-03 |
| 11  | `GET /offices/:id/messages`             | membro                               | query `chatHistoryQuerySchema`  | 200 `ChatMessageDto[]` (mais novas primeiro) | 400, 404, 409 `NOT_IN_ZONE`                      | 2    | F2-CH-01 |
| 12  | `PATCH /offices/:id`                    | `OWNER`, `ADMIN`                     | corpo `updateOfficeInputSchema` | 200 `OfficeDto`                              | 403, 404                                         | 4    | F4-AD-01 |
| 13  | `GET /offices/:id/members`              | membro                               | —                               | 200 `MemberDto[]`                            | 404                                              | 4    | F4-AD-01 |
| 14  | `PATCH /offices/:id/members/:userId`    | `OWNER`                              | corpo `updateMemberInputSchema` | 200 `MemberDto`                              | 403, 404                                         | 4    | F4-AD-01 |
| 15  | `DELETE /offices/:id/members/:userId`   | `OWNER`, `ADMIN` ou o próprio membro | —                               | 204                                          | 403, 404                                         | 4    | F4-AD-01 |
| 16  | `POST /offices/:id/invites`             | `OWNER`, `ADMIN`                     | corpo `createInviteInputSchema` | 201 `InviteDto`                              | 403                                              | 4    | F4-AD-01 |
| 17  | `GET /offices/:id/invites`              | `OWNER`, `ADMIN`                     | —                               | 200 `InviteDto[]`                            | 403                                              | 4    | F4-AD-01 |
| 18  | `DELETE /offices/:id/invites/:inviteId` | `OWNER`, `ADMIN`                     | —                               | 204 (revoga)                                 | 403, 404                                         | 4    | F4-AD-01 |
| 19  | `GET /invites/:token`                   | pública                              | —                               | 200 `InvitePreviewDto`                       | 404                                              | 4    | F4-AD-01 |
| 20  | `POST /invites/:token/accept`           | user                                 | —                               | 200 `OfficeDto`                              | 404, 410 `INVITE_INVALID`                        | 4    | F4-AD-01 |
| 21  | `PUT /offices/:id/map`                  | `OWNER`, `ADMIN`                     | corpo `saveMapInputSchema`      | 200 `SaveMapResponse`                        | 400, 403, 409 `CONFLICT`                         | 4    | F4-ME-01 |
| 22  | `POST /media/token`                     | membro do `officeId` do corpo        | corpo `mediaTokenInputSchema`   | 200 `MediaTokenResponse`                     | 403, 404, 409 `NOT_IN_OFFICE`, 409 `NOT_IN_ZONE` | 3    | F3-VO-01 |
| 23  | `GET /health`                           | pública                              | —                               | 200 `{ status, db, redis }`                  | 503                                              | 1    | F1-05    |

Além dos erros da tabela, valem para todas as rotas:

- 401 `UNAUTHORIZED` em toda rota com nível user, membro ou papel;
- 404 `NOT_FOUND` em toda rota de escritório quando quem pede não é membro;
- 400 `VALIDATION_FAILED` em toda rota com corpo ou query;
- 500 `INTERNAL` em qualquer rota.

### 2.2 Regras por grupo

**Autenticação (F2-BE-01)**

- `POST /auth/register` cria, numa transação, o `User` (senha com `hashPassword`, aparência com `randomAvatar()`), o escritório pessoal "Escritório de {displayName}" com `createDefaultOfficeMap()` como `OfficeMap` versão 1 (quem se cadastra vira `OWNER`) e a `Session`. A resposta é igual à do login, com status 201.
- `POST /auth/login` confere a senha com `verifyPassword`. O erro é sempre o mesmo, `INVALID_CREDENTIALS`, exista ou não o e-mail.
- `POST /auth/refresh` não tem corpo: lê o cookie, gira o token e devolve um `AuthResponse` novo. Token já girado revoga a família.
- `POST /auth/logout` revoga a sessão do cookie, apaga o cookie e responde sempre 204.

**Usuário (F2-BE-02)**

- `PATCH /me` só muda `displayName` (2 a 32 caracteres, aparado).
- `PUT /me/avatar` recebe a `AvatarAppearance` inteira. Depois de salvar, publica `user.profile-updated { userId, displayName, avatar }` no `DomainEvents`. O Multiplayer atualiza a presença e emite `player:updated` na sala `office:{id}` de cada escritório onde o usuário está (`docs/EVENTS.md` §10).

**Escritórios (F2-BE-03)**

- `GET /offices` lista os escritórios de que o usuário é membro. Em cada `OfficeDto`, `role` é o papel de quem pede e `memberCount` é o total de membros.
- `POST /offices` cria o escritório com o mapa padrão (versão 1). Quem cria vira `OWNER`. O nome segue `officeNameSchema` (2 a 48 caracteres).
- `GET /offices/:id` devolve `OfficeDetailDto` = `OfficeDto` + `mapVersion` + `map`, na versão atual (`Office.currentMapVersion`).

**Histórico de chat (F2-CH-01)**

- Query de `chatHistoryQuerySchema`:
  - `channel`: `OFFICE`, `ZONE` ou `DM` (`CHAT_CHANNELS`);
  - `zoneId`: obrigatório em `ZONE`;
  - `userId`: obrigatório em `DM` (o outro participante da conversa);
  - `before`: opcional, ISO 8601 em UTC com `Z`, como o `createdAt` das mensagens. Traz só mensagens anteriores a esse instante;
  - `limit`: 1 a 50, padrão `CHAT_PAGE_SIZE` = 50.
- Ordem: mais novas primeiro. Para a página seguinte, mande `before` = `createdAt` da mensagem mais antiga recebida.
- `ZONE` exige estar na zona agora (`PresenceReader.getCurrentZoneId`) ou ser `OWNER`/`ADMIN`. Senão, 409 `NOT_IN_ZONE`.
- `DM` só devolve a conversa entre quem pede e `userId`, buscada pela chave `dmKey` dos dois ids.

**Administração (F4-AD-01)**

- `PATCH /offices/:id` renomeia o escritório (`officeNameSchema`).
- `PATCH /offices/:id/members/:userId` é só do `OWNER`. O corpo aceita `role` `ADMIN` ou `MEMBER`, e o papel do `OWNER` não muda (403). A mudança publica `office.member-updated { officeId, userId, role }`, e vale na hora para quem está no escritório.
- `DELETE /offices/:id/members/:userId`: `OWNER` e `ADMIN` removem membros, e qualquer membro pode sair passando o próprio `userId`. `ADMIN` não remove outro `ADMIN` nem o `OWNER`. O `OWNER` não sai. A remoção publica `office.member-removed { officeId, userId }`, e o Multiplayer derruba o jogador do escritório.
- `POST /offices/:id/invites`: `expiresInHours` de 1 a 720 (padrão 168) e `maxUses` de 1 a 100 (padrão 10). Um corpo `{}` usa os padrões. O `token` do `InviteDto` vai no link do convite.
- `DELETE /offices/:id/invites/:inviteId` revoga o convite (`revokedAt`); não apaga a linha.
- `GET /invites/:token` é a prévia pública: `officeName`, `invitedBy`, `expiresAt` e `valid`. Token inexistente → 404.
- `POST /invites/:token/accept` torna a pessoa `MEMBER` e conta um uso. Quem já é membro recebe o `OfficeDto` sem mudança e sem gastar um uso, mesmo com o convite vencido. Convite expirado, revogado ou esgotado → 410 `INVITE_INVALID`. Token inexistente → 404 `NOT_FOUND`.

**Mapa (F4-ME-01)**

- `baseVersion` é a versão em que a edição se baseou. Se for diferente de `Office.currentMapVersion`, a resposta é 409 `CONFLICT`.
- O `map` passa inteiro pelo `officeMapSchema`: tamanho de 8 a 64, `floor` e `walls` com `width × height` itens, ids únicos, móveis dentro do mapa e sobre piso, zonas sem tile em comum e sobre piso, `spawn` caminhável. Cada falha vem em `details` com o `path` do problema.
- Salvar cria um `OfficeMap` com a versão seguinte, atualiza `currentMapVersion`, invalida o cache (`OfficeMapService.invalidate`) e publica `office.map-updated { officeId, mapVersion }`. O Multiplayer recarrega o mapa e emite `office:map-updated { mapVersion, map }` na sala `office:{id}`.

**Mídia (F3-VO-01)**

- `room: { type: 'open' }` → sala LiveKit `office:{officeId}:open`. `room: { type: 'zone', zoneId }` → `office:{officeId}:zone:{zoneId}`. Os nomes saem de `mediaRoomName`.
- `open`: precisa estar no escritório agora (senão 409 `NOT_IN_OFFICE`), para ninguém ouvir sem aparecer. `zone`: precisa estar na zona agora (zona inexistente ou de fora dela → 409 `NOT_IN_ZONE`), e a zona precisa ser `PRIVATE` (zona `OPEN` não tem sala própria → 403 `FORBIDDEN`, como no `zone:lock`). A tranca de sala não é checada aqui: desde a Fase 2 ela é garantida pelo movimento, porque ninguém de fora entra numa sala trancada (`docs/EVENTS.md` §5).
- O token vale 60 s, só para aquela sala, com `identity` igual ao `userId`. Publica microfone e câmera e, em sala privada, também a tela. O LiveKit recusa o resto.
- **Quem sai do lugar é tirado da sala do LiveKit** pela API, em cerca de 2 s. Quem insiste com o token antigo faz a sala trocar de nome: os outros pedem outro token e voltam em menos de 1 s, e o antigo não serve mais. O cliente trata toda desconexão que não pediu do mesmo jeito: pede um token novo.
- Resposta (`Cache-Control: no-store`): `url` (o `LIVEKIT_URL`; a web não tem outra configuração do endereço, e a API pode usar outro, `LIVEKIT_INTERNAL_URL`), `token` (JWT do LiveKit assinado com `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` pelo `livekit-server-sdk`) e `roomName` (o nome no LiveKit, com o prefixo do ambiente).

**Saúde (F1-05)**

- 200 `{ "status": "ok", "db": "up", "redis": "up" }`. Se algo cair, 503 com `status: "degraded"` e a parte caída como `"down"`. Esse 503 não usa `ApiErrorBody`.

## 3. Exemplos

Os textos de `message` são ilustrativos; o Backend define os textos finais, em pt-BR. Tokens e ids não fixos estão abreviados.

### 3.1 Cadastro

```http
POST /api/auth/register
Content-Type: application/json

{ "email": " Carla@Exemplo.com ", "password": "segredo-forte-1", "displayName": "Carla" }
```

```http
HTTP/1.1 201 Created
Set-Cookie: vo_refresh=<token opaco>; Max-Age=2592000; Path=/api/auth; HttpOnly; SameSite=Lax
Content-Type: application/json
```

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.<payload>.<assinatura>",
  "expiresIn": 900,
  "user": {
    "id": "cmj8x2k9p0000vo01carla0001",
    "email": "carla@exemplo.com",
    "displayName": "Carla",
    "avatar": {
      "skin": "skin-2",
      "hair": { "style": "bun", "color": "auburn" },
      "shirt": { "style": "polo", "color": "green" },
      "pants": { "style": "joggers", "color": "charcoal" },
      "shoes": { "style": "boots", "color": "black" },
      "accessory": { "style": "none", "color": "white" }
    },
    "createdAt": "2026-12-21T15:04:05.000Z"
  }
}
```

O e-mail volta aparado e em minúsculas, e o avatar é sorteado por `randomAvatar()`.

E-mail já cadastrado:

```json
{ "statusCode": 409, "code": "EMAIL_TAKEN", "message": "Este e-mail já está cadastrado." }
```

Senha curta (a `message` da issue vem do `passwordSchema`):

```json
{
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "Dados inválidos.",
  "details": [
    {
      "code": "too_small",
      "origin": "string",
      "minimum": 8,
      "inclusive": true,
      "path": ["password"],
      "message": "a senha precisa de pelo menos 8 caracteres"
    }
  ]
}
```

### 3.2 Login (usuária demo)

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "ana@demo.local", "password": "demo12345" }
```

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.<payload>.<assinatura>",
  "expiresIn": 900,
  "user": {
    "id": "demo-ana",
    "email": "ana@demo.local",
    "displayName": "Ana",
    "avatar": {
      "skin": "skin-4",
      "hair": { "style": "long", "color": "dark-brown" },
      "shirt": { "style": "blazer", "color": "teal" },
      "pants": { "style": "chinos", "color": "charcoal" },
      "shoes": { "style": "loafers", "color": "black" },
      "accessory": { "style": "glasses", "color": "black" }
    },
    "createdAt": "2026-12-21T15:00:00.000Z"
  }
}
```

O payload do JWT é `{ "sub": "demo-ana", "email": "ana@demo.local", "iat": …, "exp": iat + 900 }`. A resposta também traz o `Set-Cookie` do `vo_refresh`.

Senha errada:

```json
{ "statusCode": 401, "code": "INVALID_CREDENTIALS", "message": "E-mail ou senha incorretos." }
```

### 3.3 `GET /offices/:id` (mapa resumido)

```http
GET /api/offices/demo-office
Authorization: Bearer <accessToken da Ana>
```

<!-- prettier-ignore -->
```jsonc
{
  "id": "demo-office",
  "name": "Escritório Demo",
  "role": "OWNER",
  "memberCount": 2,
  "createdAt": "2026-12-21T15:00:00.000Z",
  "mapVersion": 1,
  "map": {
    "schemaVersion": 1,
    "width": 32,
    "height": 24,
    // 768 itens (32 × 24), índice y * width + x; null = sem piso
    "floor": ["concrete", "concrete", "concrete" /* … */],
    // 768 itens; null = sem parede
    "walls": ["plaster", "plaster", "plaster" /* … */],
    // 102 móveis; x e y são o canto de menor x,y; rotation de 0 a 3 (a frente olha para SW, SE, NE, NW)
    "furniture": [
      { "id": "f1", "kind": "desk-pc", "x": 2, "y": 3, "rotation": 0 },
      { "id": "f2", "kind": "office-chair", "x": 2, "y": 4, "rotation": 0 }
      // …
    ],
    // tiles = índices y * width + x
    "zones": [
      { "id": "reception", "name": "Recepção", "kind": "OPEN", "tiles": [461, 462, 463 /* … 181 tiles */] },
      { "id": "workspace", "name": "Área de trabalho", "kind": "OPEN", "tiles": [33, 34, 35 /* … 286 */] },
      { "id": "lounge", "name": "Lounge", "kind": "OPEN", "tiles": [449, 450, 451 /* … 120 */] },
      { "id": "meeting-a", "name": "Sala Aurora", "kind": "PRIVATE", "tiles": [56, 57, 58 /* … 48 */] },
      { "id": "meeting-b", "name": "Sala Boreal", "kind": "PRIVATE", "tiles": [280, 281, 282 /* … 48 */] }
    ],
    "spawn": { "x": 27, "y": 20 }
  }
}
```

É o mapa de `createDefaultOfficeMap()`, gravado pelo seed. Para quem não é membro, a resposta é 404 `NOT_FOUND`.

### 3.4 `GET /offices/:id/messages`

Últimas duas mensagens da Sala Aurora:

```http
GET /api/offices/demo-office/messages?channel=ZONE&zoneId=meeting-a&limit=2
Authorization: Bearer <accessToken>
```

```json
[
  {
    "id": "cmj8y0a1b0002vo01msg00002",
    "officeId": "demo-office",
    "channel": "ZONE",
    "zoneId": "meeting-a",
    "recipientId": null,
    "senderId": "demo-bruno",
    "senderName": "Bruno",
    "text": "Pode ser agora, já estou na Sala Aurora.",
    "createdAt": "2026-12-21T15:10:42.000Z"
  },
  {
    "id": "cmj8xzz9y0001vo01msg00001",
    "officeId": "demo-office",
    "channel": "ZONE",
    "zoneId": "meeting-a",
    "recipientId": null,
    "senderId": "demo-ana",
    "senderName": "Ana",
    "text": "Bora revisar o plano?",
    "createdAt": "2026-12-21T15:10:30.000Z"
  }
]
```

Página anterior: `GET /api/offices/demo-office/messages?channel=ZONE&zoneId=meeting-a&limit=2&before=2026-12-21T15:10:30.000Z`.

Conversa privada com o Bruno: `GET /api/offices/demo-office/messages?channel=DM&userId=demo-bruno`. Nas mensagens de `DM`, `zoneId` é `null` e `recipientId` é o destinatário de cada mensagem.

`ZONE` sem `zoneId`:

```json
{
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "Dados inválidos.",
  "details": [
    { "code": "custom", "path": ["zoneId"], "message": "zoneId é obrigatório no canal ZONE" }
  ]
}
```

Um `MEMBER` pedindo o histórico de uma zona onde não está:

```json
{ "statusCode": 409, "code": "NOT_IN_ZONE", "message": "Você não está nesta sala." }
```

## 4. Pontos em aberto

Decisões que o plano não fecha. O Coordenador resolve e atualiza este arquivo; os pontos resolvidos ficam marcados, com a numeração mantida (o código cita os itens pelo número).

1. **`room.type: 'zone'` com zona `OPEN` (resolvido).** 403 `FORBIDDEN`: zonas `OPEN` não têm sala LiveKit própria (PROJECT §7.7).
2. **Nome alterado em `PATCH /me` (resolvido).** Quando o `displayName` muda, a API publica `user.profile-updated`, como no `PUT /me/avatar`, e o Multiplayer emite `player:updated`. Nome igual ao atual não grava nem publica.
3. **`ZONE_LOCKED` (resolvido).** O `player:move` devolve esse código quando o destino fica dentro de uma sala trancada (docs/EVENTS.md).
4. **Cookie `Secure` e proxy em produção (resolvido).** Com `WEB_ORIGIN` em https, o `vo_refresh` também é `Secure`. Atrás de um proxy reverso, `TRUST_PROXY=1` faz o limite de login contar pelo IP que o proxy viu; sem proxy na frente, o cabeçalho `X-Forwarded-For` é ignorado, porque viria do próprio cliente. Em produção a API não sobe com os segredos do `.env.example` nem com a web em http.
5. **Rotas da Fase 4 (resolvido).** `PUT /offices/:id/map` fica no módulo `maps`, do Editor de mapas; as rotas de convite, no módulo `invites`, da Administração (`docs/ARCHITECTURE.md` §8).
