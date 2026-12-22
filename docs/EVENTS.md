# Eventos em tempo real (Socket.IO)

Contrato do tempo real do Virtual Office. A fonte da verdade é `packages/shared/src/events.ts`: tipos dos eventos, `clientEventSchemas` e `SOCKET_AUTH_ERROR`. Nenhum evento é emitido fora deste catálogo (PROJECT §7.5). Só o Coordenador altera este arquivo e o `events.ts`. Para pedir mudança, use a tabela "Pedidos de mudança de contrato" em `docs/TASKS.md`.

**Estado:** o catálogo, os schemas e a matemática de movimento existem em `@vo/shared`. O servidor (`apps/api`) e o cliente (`apps/web`) estão em construção. Os nomes deles seguem a Task 5 e a Task 6 do plano da Fase 1 (`AppIoAdapter`, `TokenService`, `RealtimeEmitter`, `rooms`, `toAck`, `PresenceReader`, `connectOfficeSocket`, `emitWithAck`, `OfficeGame`) e os pontos de integração do plano da Fase 2 (`DomainEvents`, `OfficeSession`, `ZoneLockService`). Planos: `docs/superpowers/plans/`.

## 1. Conexão e autenticação

| Item             | Valor                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Endereço         | a origem da API (`NEXT_PUBLIC_API_URL`; em dev, `http://localhost:4000`), com namespace e path padrão do Socket.IO                     |
| Transporte       | só WebSocket (`transports: ['websocket']`)                                                                                             |
| Credencial       | `auth: { token: <access token> }` no handshake                                                                                         |
| Tipos no cliente | `OfficeSocket = Socket<ServerToClientEvents, ClientToServerEvents>`                                                                    |
| Tipos na API     | `TypedServer` e `TypedSocket`: Socket.IO tipado com `ClientToServerEvents`, `ServerToClientEvents`, `InterServerEvents` e `SocketData` |

**Servidor (`AppIoAdapter`):**

1. CORS só para `WEB_ORIGIN`, com credenciais. Adapter `@socket.io/redis-adapter` com dois clientes ioredis (pub e sub).
2. Middleware: lê `socket.handshake.auth.token` e chama `TokenService.verifyAccessToken`. Se der certo, grava `socket.data = { user: { userId, email }, officeId: null }` (`SocketData`). Se o token faltar, for inválido ou tiver expirado, chama `next(new Error('UNAUTHORIZED'))`.
3. Na conexão, põe o socket na sala `user:{userId}` e entrega o servidor ao `RealtimeEmitter.attach`.

**Cliente (`connectOfficeSocket()`):**

- `auth` é uma **função** que lê o access token atual a cada tentativa. Toda reconexão usa o token mais novo.
- Em `connect_error` com `err.message === SOCKET_AUTH_ERROR` (`'UNAUTHORIZED'`), chama `refreshSession()` e, se vier token novo, `socket.connect()`. Se o refresh falhar, a sessão acabou: `onSessionExpired` leva à tela de login.

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente (web)
    participant S as API (AppIoAdapter)
    participant A as API (POST /api/auth/refresh)
    C->>S: handshake com auth: { token }
    alt token válido
        S->>S: socket.data = { user, officeId: null }; entra em user:{userId}
        S-->>C: connect
    else token ausente, inválido ou expirado
        S-->>C: connect_error (message 'UNAUTHORIZED')
        C->>A: refreshSession() (cookie vo_refresh)
        alt refresh ok
            A-->>C: AuthResponse com accessToken novo
            C->>S: socket.connect() com o token novo
        else refresh falhou
            A-->>C: 401
            C->>C: onSessionExpired: tela de login
        end
    end
```

O token só é verificado no handshake. Ver §12, item 1.

### 1.1 Sessão do escritório no cliente (`OfficeSession`)

Ponto de integração do plano da Fase 2. `apps/web/src/features/realtime` (Multiplayer) exporta `OfficeSessionProvider({ officeId, children })` e `useOfficeSession(): OfficeSession`. O resto da web (HUD, chat, canvas) usa o tempo real só por aqui:

| Membro                        | O que é                                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `status`                      | `'connecting'`, `'joined'`, `'reconnecting'`, `'replaced'` ou `'error'`                                                |
| `error`                       | o último `ApiError`, ou `null`                                                                                         |
| `snapshot`                    | o último `OfficeSnapshot` (mapa e escritório), ou `null` antes do primeiro join                                        |
| `players`                     | `ReadonlyMap<string, PlayerState>` com o estado vivo                                                                   |
| `selfUserId`                  | o id de quem está logado, ou `null` antes do primeiro join                                                             |
| `selfZoneId`                  | a zona onde o próprio avatar está agora (`currentTile` + `createZoneLookup`; muda a cada tile), ou `null` fora de zona |
| `lockedZoneIds`               | `ReadonlySet<string>` das salas trancadas                                                                              |
| `serverNow()`                 | `Date.now() + offset` (§6)                                                                                             |
| `move(to)`                    | emite `player:move`; resolve com o `MoveState` do servidor ou rejeita com `ApiError` (ex.: `PATH_NOT_FOUND`)           |
| `setZoneLock(zoneId, locked)` | emite `zone:lock`; rejeita com `ApiError` (`NOT_IN_ZONE`, `FORBIDDEN`)                                                 |
| `setMediaState(state)`        | emite `media:state` (microfone, câmera e tela); só a Voz chama (`OfficeMediaProvider`)                                 |
| `socket`                      | o `OfficeSocket`, ou `null`                                                                                            |
| `on(event, handler)`          | assina um evento servidor → cliente; devolve a função que cancela                                                      |

## 2. Respostas: `Ack<T>`

Todo evento cliente → servidor recebe resposta por acknowledgement (`packages/shared/src/errors.ts`):

```ts
type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } };
```

- **Servidor:** cada handler roda dentro de `toAck(fn)`. `AppException` vira `{ ok: false, error: { code, message } }`, `ZodError` vira `VALIDATION_FAILED` e qualquer outro erro vira `INTERNAL`. Nenhum erro derruba o socket.
- **Cliente:** `emitWithAck(socket, event, payload, timeoutMs = 5000)` resolve com `data`. Rejeita com `ApiError` quando vem `{ ok: false }` ou quando o tempo acaba.
- O ack não tem status HTTP, só `code` e `message`. A tabela de códigos está em `docs/API.md` §1.4.

## 3. Catálogo

### 3.1 Cliente → servidor

Todos com ack `Ack<T>`. "Tarefa" é o ID em `docs/TASKS.md`.

| Evento         | Payload (TS)                                                        | `T` (dados do ack)                    | Validação (`clientEventSchemas`)            | Erros previstos no ack                                           | Fase | Tarefa   |
| -------------- | ------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------- | ---- | -------- |
| `office:join`  | `OfficeJoinInput` = `{ officeId: string }`                          | `OfficeSnapshot`                      | `officeId`: string de 1 a 64                | `NOT_FOUND`, `OFFICE_FULL`, `RATE_LIMITED`                       | 2    | F2-MP-01 |
| `office:leave` | `{}` (`Record<string, never>`)                                      | `null`                                | objeto vazio                                | —                                                                | 2    | F2-MP-01 |
| `player:move`  | `PlayerMoveInput` = `{ to: TilePos }`                               | `{ move: MoveState }`                 | `to`: `tilePosSchema` (inteiros de 0 a 63)  | `NOT_IN_OFFICE`, `PATH_NOT_FOUND`, `ZONE_LOCKED`, `RATE_LIMITED` | 2    | F2-MP-02 |
| `chat:send`    | `ChatSendInput`                                                     | `ChatMessageDto`                      | `chatSendInputSchema`                       | `NOT_IN_OFFICE`, `NOT_IN_ZONE`, `NOT_FOUND`, `RATE_LIMITED`      | 2    | F2-CH-01 |
| `zone:lock`    | `ZoneLockInput` = `{ zoneId: string; locked: boolean }`             | `{ zoneId: string; locked: boolean }` | `zoneId`: `zoneIdSchema`; `locked`: boolean | `NOT_IN_OFFICE`, `NOT_IN_ZONE`, `FORBIDDEN`, `RATE_LIMITED`      | 2    | F2-MP-02 |
| `media:state`  | `MediaState` = `{ mic: boolean; camera: boolean; screen: boolean }` | `null`                                | `mediaStateSchema`                          | `NOT_IN_OFFICE`, `RATE_LIMITED`                                  | 2    | F2-MP-01 |

Qualquer evento também pode responder `VALIDATION_FAILED` (payload fora do schema) e `INTERNAL`.

`ChatSendInput` (`packages/shared/src/schemas/chat.ts`):

```ts
type ChatSendInput =
  | { channel: 'OFFICE'; text: string }
  | { channel: 'ZONE'; text: string } // vai para a zona onde quem envia está agora
  | { channel: 'DM'; toUserId: string; text: string };
// text: chatTextSchema (aparado, de 1 a CHAT_MAX_LENGTH = 500 caracteres)
```

### 3.2 Servidor → cliente

| Evento               | Payload (TS)                                                                          | Destino                                                                                                             | Quando                                                                                                                                                        | Fase  | Tarefa                           |
| -------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------------------------------- |
| `player:joined`      | `PlayerState`                                                                         | `office:{id}`                                                                                                       | alguém entra sem presença anterior                                                                                                                            | 2     | F2-MP-01                         |
| `player:left`        | `{ userId: string }`                                                                  | `office:{id}`                                                                                                       | `office:leave`, ou fim dos 30 s de tolerância sem volta                                                                                                       | 2     | F2-MP-01, F2-MP-03               |
| `player:moved`       | `{ userId: string; move: MoveState }`                                                 | `office:{id}`                                                                                                       | `player:move` aceito                                                                                                                                          | 2     | F2-MP-02                         |
| `player:presence`    | `{ userId: string; connected: boolean }`                                              | `office:{id}`                                                                                                       | o socket caiu (`false`) ou voltou dentro da tolerância (`true`)                                                                                               | 2     | F2-MP-03                         |
| `player:updated`     | `{ userId: string; displayName: string; avatar: AvatarAppearance; role: OfficeRole }` | `office:{id}` de cada escritório onde o usuário está                                                                | o nome, o avatar ou o papel mudou: `user.profile-updated` (Backend) ou `office.member-updated` (Administração), §10                                           | 2 e 4 | F2-BE-02, F4-AD-01 e Multiplayer |
| `chat:message`       | `ChatMessageDto`                                                                      | `OFFICE`: `office:{id}`; `ZONE`: `user:{id}` de quem está na zona; `DM`: `user:{id}` do remetente e do destinatário | `chat:send` aceito                                                                                                                                            | 2     | F2-CH-01                         |
| `session:replaced`   | `{}` (`Record<string, never>`)                                                        | o socket antigo                                                                                                     | a mesma conta entrou no mesmo escritório por outro socket; o antigo é desligado                                                                               | 2     | F2-MP-01                         |
| `zone:locked`        | `{ zoneId: string; locked: boolean; byUserId: string \| null }`                       | `office:{id}`                                                                                                       | `zone:lock` aceito; `byUserId` é `null` quando a tranca cai sozinha                                                                                           | 2     | F2-MP-02                         |
| `player:media`       | `{ userId: string } & MediaState`                                                     | `office:{id}`                                                                                                       | `media:state` aceito                                                                                                                                          | 2     | F2-MP-01                         |
| `office:map-updated` | `{ mapVersion: number; map: OfficeMapData }`                                          | `office:{id}`                                                                                                       | alguém salvou o mapa (`office.map-updated`, §10). Quem ficou em lugar impossível é recolocado, com `player:moved` logo depois                                 | 4     | F4-ME-01 e F4-MP-01              |
| `office:removed`     | `{}`                                                                                  | os sockets, neste escritório, de quem deixou de ser membro                                                          | `office.member-removed` (§10). O socket já saiu das salas do escritório; os outros recebem `player:left`. O cliente mostra o aviso e não tenta entrar de novo | 4     | F4-MP-01                         |

A coluna "Destino" sai das salas, do `RealtimeEmitter` e do `PresenceReader`. Quem implementa pode refinar (por exemplo, excluir quem originou a ação) sem mudar o contrato, porque o cliente segue duas regras:

- `player:*` e `zone:locked` são aplicados como upsert idempotente. Receber de novo o próprio `player:moved`, igual ao ack, não muda nada.
- `chat:message` é deduplicado pelo `id`, porque quem envia já recebeu a mensagem no ack.

### 3.3 Tipos de apoio

Copiados de `events.ts` e `movement.ts`:

```ts
/** Estado de um jogador como os clientes o veem. */
interface PlayerState {
  userId: string;
  displayName: string;
  avatar: AvatarAppearance;
  role: OfficeRole;
  move: MoveState;
  /** `false` durante a tolerância de reconexão (30 s). */
  connected: boolean;
  media: MediaState;
}

/** Tudo que o cliente precisa ao entrar num escritório (resposta de `office:join`). */
interface OfficeSnapshot {
  office: { id: string; name: string };
  mapVersion: number;
  map: OfficeMapData;
  selfUserId: string;
  players: PlayerState[];
  lockedZoneIds: string[];
  /** Relógio do servidor (ms epoch). Cliente: `offset = serverTime − Date.now()`. */
  serverTime: number;
}

interface SocketData {
  user: { userId: string; email: string };
  /** Escritório em que o socket entrou com `office:join`. */
  officeId: string | null;
}

type InterServerEvents = Record<string, never>; // vazio

interface MoveState {
  from: TilePos; // tile de partida
  path: TilePos[]; // tiles a percorrer, sem `from`; vazio = parado em `from`
  startedAt: number; // ms epoch DO SERVIDOR em que o avatar sai de `from`
  direction: Direction; // para onde olha ao terminar o caminho (ou parado)
}
```

`players` traz todos os jogadores presentes, inclusive quem entrou (identificado por `selfUserId`). O `media` de quem ainda não ligou nada é `MEDIA_OFF` (tudo `false`).

## 4. Autoridade do servidor

### 4.1 Regras gerais

1. O servidor decide posição, rota, zona atual, tranca e presença. O cliente nunca decide a posição de ninguém, nem a própria: ele pode prever o próprio caminho para responder na hora, mas adota o `MoveState` que o servidor devolve.
2. Todo payload passa por `clientEventSchemas[evento]` antes de qualquer lógica. Reprovado → `VALIDATION_FAILED`.
3. `player:move`, `chat:send`, `zone:lock` e `media:state` exigem `office:join` antes (`socket.data.officeId`). Sem isso → `NOT_IN_OFFICE`.
4. O servidor usa o próprio relógio (`Date.now()` na API) para `startedAt` e para amostrar posições. O relógio do cliente nunca entra no estado.
5. Zona atual de um jogador = zona do `currentTile(move, now)`, consultada com `createZoneLookup(map)`. Chat e Voz leem isso pelo `PresenceReader` (`getCurrentZoneId`, `listUsersInZone`).

### 4.2 `player:move` passo a passo

1. Limite `RATE_LIMITS.move` (10 a cada 1 000 ms, por socket). Excedeu → `RATE_LIMITED`.
2. `now = Date.now()`. `m` é o `MoveState` atual do jogador, lido da presença.
3. `anchor = nextAnchor(m, now)`: o próximo tile que o avatar alcança. Toda rota nova parte dali; o avatar nunca volta nem teleporta.
4. `grid = buildWalkGrid(map, { blockedZoneIds })`. `blockedZoneIds` são as salas trancadas, menos a zona onde o jogador está agora. Para `OWNER` e `ADMIN`, a lista é vazia (§5).
5. `path = findPath(grid, anchor.tile, to)`.
   - `null` (fora do mapa, parede, móvel que bloqueia, área isolada, sala trancada) → `PATH_NOT_FOUND`.
   - `[]` (destino = âncora) é válido: o avatar só termina o passo em que está.
6. Rota com mais de `MAX_PATH_TILES` (256) passos é recusada com `PATH_NOT_FOUND`, nunca cortada (§12).
7. `move = composeMove(m, now, path)`. O servidor grava `move` na presença, emite `player:moved { userId, move }` em `office:{id}` e responde `{ ok: true, data: { move } }`.

O A\* é determinístico (vizinhos na ordem `+x, +y, −x, −y`; desempate por `f`, depois `h`, depois ordem de inserção). Por isso o cliente pode calcular a mesma rota com `findPath` para pré-visualizar o caminho.

### 4.3 Semântica de `MoveState`

- Cada passo leva `MS_PER_TILE` = 250 ms (`MOVE_SPEED_TILES_PER_SEC` = 4). A duração total é `moveDurationMs(m)` = `path.length × 250`.
- O estado é autossuficiente: com ele e o relógio do servidor, qualquer cliente calcula a posição em qualquer instante. Não existe evento de "cheguei".
- Direções (`directionBetween`, eixo dominante): +x = `SE`, +y = `SW`, −x = `NW`, −y = `NE`.

| Função                                | O que devolve                                                                                                                                                                                                                                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sampleMove(m, now)`                  | `{ position: Point; direction; moving }`. Antes de `startedAt`: em `from`, olhando para o primeiro passo, `moving: false`. Depois do fim, ou com `path` vazio: em `finalTile(m)`, olhando para `m.direction`, `moving: false`. No meio: interpolação linear dentro do passo atual, direção do passo, `moving: true`. |
| `currentTile(m, now)`                 | o tile mais próximo da posição (arredondada). Serve para zona, voz e chat de sala.                                                                                                                                                                                                                                   |
| `nextAnchor(m, now)`                  | `{ tile, at }`: o próximo tile que o avatar alcança e quando. Parado, ou exatamente sobre um tile: esse tile e `now`.                                                                                                                                                                                                |
| `composeMove(m, now, pathFromAnchor)` | o estado novo ao mudar de rota em `now`. Mantém o passo em andamento, então `sampleMove(novo, now)` é igual a `sampleMove(antigo, now)`.                                                                                                                                                                             |
| `idleMove(at, now, direction = 'SE')` | estado parado em `at`.                                                                                                                                                                                                                                                                                               |
| `finalTile(m)`                        | o último tile da rota, ou `from` se a rota é vazia.                                                                                                                                                                                                                                                                  |
| `moveDurationMs(m)`                   | `path.length × MS_PER_TILE`.                                                                                                                                                                                                                                                                                         |

Exemplo (o mesmo de `movement.test.ts`): `m = { from: (0,0), path: [(1,0), (2,0), (3,0)], startedAt: T0, direction: 'SE' }`.

| `now`                | `sampleMove(m, now).position` | `moving` | `nextAnchor(m, now)`               |
| -------------------- | ----------------------------- | -------- | ---------------------------------- |
| `T0 − 50`            | (0, 0)                        | `false`  | (0,0) em `now`                     |
| `T0 + 125`           | (0.5, 0)                      | `true`   | (1,0) em `T0 + 250`                |
| `T0 + 250`           | (1, 0)                        | `true`   | (1,0) em `now` (está sobre o tile) |
| `T0 + 260`           | (1.04, 0)                     | `true`   | (2,0) em `T0 + 500`                |
| `T0 + 750` ou depois | (3, 0)                        | `false`  | (3,0) em `now`                     |

## 5. Tranca de sala privada (Fase 2, Multiplayer)

Passou da Fase 3 (Voz) para a Fase 2 (Multiplayer) porque decide por onde se anda. Implementação: `ZoneLockService`, com o estado no Redis (`zonelock:{officeId}`, §9). Tarefa F2-MP-02.

| Regra                   | Detalhe                                                                                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Quem tranca e destranca | Só quem está **dentro** da zona agora (`NOT_IN_ZONE` para quem está fora).                                                                                                                                                                                   |
| Que zona                | Só zona `PRIVATE`. Zona `OPEN` → `FORBIDDEN`.                                                                                                                                                                                                                |
| Efeito                  | Com a sala trancada, a rota de `player:move` é calculada sem os tiles dela (`buildWalkGrid` com `blockedZoneIds`). Destino dentro da sala trancada → `ZONE_LOCKED`; destino fora dela → a rota contorna a sala (ou `PATH_NOT_FOUND`, se não houver caminho). |
| Exceções                | Quem já está dentro anda livremente pela sala e pode sair. `OWNER` e `ADMIN` sempre entram.                                                                                                                                                                  |
| Fim automático          | A tranca cai sozinha quando a sala esvazia: na chegada de um movimento, no `office:leave` e no fim da tolerância de reconexão (30 s).                                                                                                                        |
| Aviso                   | Toda mudança emite `zone:locked` em `office:{id}`, com `byUserId` = quem mudou, ou `null` quando a tranca cai sozinha. O snapshot traz `lockedZoneIds`.                                                                                                      |
| Mídia                   | Na Fase 3, o token LiveKit da sala (`POST /media/token`) só exige estar na zona: a tranca já é garantida pelo movimento.                                                                                                                                     |

```mermaid
sequenceDiagram
    autonumber
    participant A as Ana (dentro da Sala Aurora)
    participant S as API (realtime)
    participant R as Redis
    participant O as office:{id}
    participant B as Bruno (MEMBER, fora)
    A->>S: zone:lock { zoneId: 'meeting-a', locked: true }
    S->>S: zona PRIVATE? Ana está dentro? (senão FORBIDDEN / NOT_IN_ZONE)
    S->>R: HSET zonelock:{officeId} meeting-a demo-ana
    S-->>O: zone:locked { zoneId: 'meeting-a', locked: true, byUserId: 'demo-ana' }
    S-->>A: ack { ok: true, data: { zoneId: 'meeting-a', locked: true } }
    B->>S: player:move { to: tile dentro da Sala Aurora }
    S->>S: buildWalkGrid(map, { blockedZoneIds: ['meeting-a'] })
    S-->>B: ack { ok: false, error: { code: 'ZONE_LOCKED' } }
    Note over A,S: Ana sai e a sala fica vazia
    S->>R: HDEL zonelock:{officeId} meeting-a
    S-->>O: zone:locked { zoneId: 'meeting-a', locked: false, byUserId: null }
```

## 6. Relógio

- `OfficeSnapshot.serverTime` é o relógio do servidor (ms epoch) no momento do join.
- Ao receber o snapshot, o cliente calcula `offset = serverTime − Date.now()`. A `OfficeSession` expõe `serverNow()` = `Date.now() + offset`, e o jogo recebe o offset em `OfficeGame.setClockOffset(offset)`.
- Para desenhar: `sampleMove(move, Date.now() + offset)` a cada frame.
- O offset é recalculado a cada snapshot, ou seja, a cada join e a cada reconexão.

## 7. Presença e reconexão

- **Um socket por usuário por escritório.** Se a mesma conta faz `office:join` no mesmo escritório por outro socket, o socket antigo recebe `session:replaced {}` e é desconectado. O novo assume a presença, com o mesmo `MoveState`. Só um avatar aparece.
- A aba antiga fica no status `replaced` e mostra o aviso "Você abriu este escritório em outra aba" (plano da Fase 2).
- Um socket fica em no máximo um escritório por vez (`SocketData.officeId`).
- **Queda do socket:** o jogador continua no escritório por `PRESENCE_GRACE_MS` = 30 s, com `connected: false`. A sala recebe `player:presence { userId, connected: false }`. O `MoveState` continua valendo e termina sozinho.
- **Rede que cai sem fechar a conexão** (Wi-Fi, tampa do notebook): o servidor só percebe pela falta de resposta ao ping (10 s + 10 s, no `AppIoAdapter`), então os 30 s começam a contar em até 20 s. O cliente percebe na hora, pelo aviso do navegador (menos em `localhost`, onde o Socket.IO o ignora), ou no mesmo prazo do ping.
- **Volta dentro de 30 s:** o cliente reconecta sozinho (backoff do próprio Socket.IO), refaz `office:join` e recebe um snapshot novo, sem duplicar nada. A sala recebe `player:presence { userId, connected: true }`. Ninguém vê a pessoa sair e entrar.
- **Sem volta em 30 s:** a presença é apagada, a sala recebe `player:left { userId }` e, se a sala privada onde a pessoa estava ficou vazia, a tranca cai (§5). Se a pessoa voltar depois, é uma entrada nova, no `spawn`.
- **Entrada nova:** a pessoa aparece no `spawn` do mapa. Se já tem alguém parado nele, ou a caminho dele, aparece no tile livre mais perto, sem sair da zona do `spawn` (`entryTile`, em `@vo/shared`): ninguém entra por cima de outra pessoa.
- **`office:leave`:** sai na hora, com `player:left` sem tolerância. O cliente web o envia ao sair da página do escritório (voltar aos escritórios, abrir o editor de avatar, sair da conta) e só desliga o socket depois do ack, ou de 1 s sem resposta: o Socket.IO ignora um evento que chega junto com a desconexão. F5 e fechar a aba contam como queda e têm a tolerância de 30 s.

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant S as API (realtime)
    participant O as Outros em office:{id}
    Note over C,S: a rede cai
    S->>S: disconnect: presença com connected = false
    S-->>O: player:presence { userId, connected: false }
    alt volta em menos de PRESENCE_GRACE_MS (30 s)
        C->>S: reconecta (auth com o token atual)
        C->>S: office:join { officeId }
        S->>S: presença com connected = true (mesmo MoveState)
        S-->>O: player:presence { userId, connected: true }
        S-->>C: ack OfficeSnapshot (novo offset de relógio)
    else 30 s sem voltar
        S->>S: apaga a presença; libera a tranca se a sala esvaziou
        S-->>O: player:left { userId }
    end
```

## 8. Salas Socket.IO

| Sala          | Função (Task 5)    | Quem está                                          | Entra quando  | Usada para                                                                  |
| ------------- | ------------------ | -------------------------------------------------- | ------------- | --------------------------------------------------------------------------- |
| `office:{id}` | `rooms.office(id)` | sockets que fizeram `office:join` nesse escritório | `office:join` | `player:*`, `chat:message` de `OFFICE`, `zone:locked`, `office:map-updated` |
| `user:{id}`   | `rooms.user(id)`   | todos os sockets do usuário                        | conexão       | `chat:message` de `ZONE` e `DM`, avisos para uma pessoa                     |

O `RealtimeEmitter` envia para essas salas com `toOffice(officeId)`, `toUser(userId)` e `toUsers(userIds)`. Não confunda com as salas do LiveKit (`office:{id}:open` e `office:{id}:zone:{zoneId}`, de `mediaRoomName`), que são de mídia, não de Socket.IO.

## 9. Chaves Redis (proposta)

> **Proposta do Coordenador.** O Multiplayer pode refinar e registra a versão final aqui, por pedido de mudança no `docs/TASKS.md`.

| Chave                     | Tipo                   | Conteúdo                                                            | Escreve                         | Lê                                                |
| ------------------------- | ---------------------- | ------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------- |
| `presence:{officeId}`     | hash                   | `userId` → JSON `{ player: PlayerState, socketId, disconnectedAt }` | Multiplayer (`PresenceService`) | Multiplayer; Chat e Voz pelo `PresenceReader`     |
| `zonelock:{officeId}`     | hash                   | `zoneId` → `userId` de quem trancou                                 | Multiplayer (`ZoneLockService`) | Multiplayer (rotas e `lockedZoneIds` do snapshot) |
| `ratelimit:{escopo}:{id}` | contador com expiração | ações na janela atual                                               | quem aplica o limite            | quem aplica o limite                              |

- `escopo` é uma chave de `RATE_LIMITS`. Em `move` e `state`, `id` é o id do socket; em `chat`, o id da pessoa. Em `login`, `id` é o resumo de IP + e-mail; em `loginIp` e `register`, o do IP.
- O adapter do Socket.IO usa canais pub/sub próprios (prefixo padrão `socket.io`), fora deste esquema.
- O Redis do dev roda sem persistência (`--save ''` e `--appendonly no` no `docker-compose.yml`): presença e trancas somem quando ele reinicia.
- A tranca é temporária e fica só no Redis, nunca no Postgres (PROJECT §7.2).

## 10. Eventos de domínio da API (internos)

Ponto de integração do plano da Fase 2: `apps/api/src/common/events/domain-events.ts` exporta `DomainEvents`, um barramento tipado em memória com `emit(event, payload)` e `on(event, handler): () => void`. Esses eventos não vão para o navegador; eles desacoplam os módulos da API.

| Evento                  | Payload                           | Publica                                    | Assina e faz                                                                                        |
| ----------------------- | --------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `user.profile-updated`  | `{ userId; displayName; avatar }` | Backend, em `PUT /me/avatar` e `PATCH /me` | Multiplayer: atualiza a presença e emite `player:updated`                                           |
| `office.member-removed` | `{ officeId; userId }`            | Administração (`DELETE …/members/:userId`) | Multiplayer: tira o jogador, emite `office:removed` para ele e `player:left` aos outros             |
| `office.member-updated` | `{ officeId; userId; role }`      | Administração (`PATCH …/members/:userId`)  | Multiplayer: troca o papel na presença e emite `player:updated`                                     |
| `office.map-updated`    | `{ officeId; mapVersion }`        | Editor de mapas (`PUT …/map`)              | Multiplayer: recarrega o mapa, recoloca quem ficou em lugar impossível e emite `office:map-updated` |

## 11. Limites de taxa

Valores de `RATE_LIMITS` (`packages/shared/src/constants.ts`):

| Escopo     | `points` | `windowMs` | Onde                                                           | Excedeu                 |
| ---------- | -------- | ---------- | -------------------------------------------------------------- | ----------------------- |
| `move`     | 10       | 1 000      | `player:move`, por socket                                      | ack `RATE_LIMITED`      |
| `chat`     | 5        | 5 000      | `chat:send`, por pessoa                                        | ack `RATE_LIMITED`      |
| `state`    | 20       | 5 000      | `office:join`, `zone:lock` e `media:state` somados, por socket | ack `RATE_LIMITED`      |
| `login`    | 5        | 60 000     | `POST /auth/login`, por IP + e-mail                            | HTTP 429 `RATE_LIMITED` |
| `loginIp`  | 60       | 60 000     | `POST /auth/login`, por IP                                     | HTTP 429 `RATE_LIMITED` |
| `register` | 60       | 600 000    | `POST /auth/register`, por IP                                  | HTTP 429 `RATE_LIMITED` |

## 12. Pontos resolvidos pelo Coordenador

1. **Token expirado com o socket aberto.** Resolvido na F1-05: o `AppIoAdapter` fecha o transporte quando o access token vence, e o cliente reconecta sozinho com o token novo. O cliente renova o token cerca de 1 min antes de vencer, e o servidor só emite `player:presence { connected: false }` depois de 3 s sem reconexão, para os avatares não piscarem a cada 15 min (F2-MP-03).
2. **Rotas maiores que `MAX_PATH_TILES`.** Recusadas com `PATH_NOT_FOUND`. Cortar a rota levaria o avatar a um lugar que a pessoa não escolheu.
3. **`media:state` → `player:media`.** É do Multiplayer, na Fase 2 (`modules/realtime`): valida, grava em `PlayerState.media` no Redis e transmite `player:media`. No cliente, só a Voz chama `setMediaState`, com o que a conexão está transmitindo (Fase 3).
4. **`office:join` num socket que já está em outro escritório.** O servidor faz antes o `office:leave` do anterior (sai da sala `office:{id}` e os outros de lá recebem `player:left`) e então segue com o join.

## 13. Fluxos

### 13.1 Entrar no escritório

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant S as API (realtime)
    participant R as Redis
    participant A as Socket antigo da mesma conta
    participant O as Outros em office:{id}
    C->>S: office:join { officeId }
    S->>S: clientEventSchemas + OfficeAccessService.requireRole (não membro → NOT_FOUND)
    S->>R: lê presence:{officeId}
    opt a conta já tem socket neste escritório
        S-->>A: session:replaced {} e desconecta
    end
    alt presença dentro da tolerância
        S->>R: connected = true (mantém o MoveState)
        S-->>O: player:presence { userId, connected: true }
    else entrada nova
        S->>S: já tem MAX_PLAYERS_PER_OFFICE (50)? → OFFICE_FULL
        S->>R: PlayerState com idleMove(entryTile(map, ocupados), now)
        S-->>O: player:joined PlayerState
    end
    S->>S: socket entra em office:{id}; socket.data.officeId = officeId
    S-->>C: ack { ok: true, data: OfficeSnapshot }
    C->>C: offset = serverTime − Date.now(); setMap, setClockOffset, upsertPlayer, setLockedZones
```

O mapa vem de `OfficeMapService.getCurrent(officeId)`, que valida com `officeMapSchema` e guarda cache por versão.

### 13.2 Mover

Exemplo: Ana está parada no `spawn` (27,20) e clica em (24,20).

```mermaid
sequenceDiagram
    autonumber
    participant U as Ana
    participant C as Cliente da Ana
    participant S as API (realtime)
    participant O as office:{id}
    U->>C: clica no tile (onTileClick)
    C->>S: player:move { to: { x: 24, y: 20 } }
    S->>S: rate limit move · schema · officeId
    S->>S: anchor = nextAnchor(m, now) → (27,20) em now
    S->>S: path = findPath(buildWalkGrid(map, …), (27,20), (24,20))
    alt path é null
        S-->>C: ack { ok: false, error: { code: 'PATH_NOT_FOUND' } }
    else rota encontrada
        S->>S: move = composeMove(m, now, path); grava na presença
        S-->>O: player:moved { userId, move }
        S-->>C: ack { ok: true, data: { move } }
        C->>C: a cada frame, sampleMove(move, Date.now() + offset)
    end
```

O `move` resultante é `{ from: (27,20), path: [(26,20), (25,20), (24,20)], startedAt: now, direction: 'NW' }`, com 750 ms de duração.

### 13.3 Mudar de rota no meio do caminho

O caso coberto por `movement.test.ts`. O avatar saiu de (0,0) em `T0` com rota `[(1,0), (2,0), (3,0)]`. Em `T0 + 260` ele está em (1.04, 0), indo de (1,0) para (2,0), e o jogador clica em (2,2).

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant S as API (realtime)
    participant O as office:{id}
    C->>S: player:move { to: { x: 2, y: 2 } } (em T0 + 260)
    S->>S: anchor = nextAnchor(m, T0 + 260) → (2,0) em T0 + 500
    S->>S: findPath(grid, (2,0), (2,2)) → [(2,1), (2,2)]
    S->>S: composeMove(m, T0 + 260, [(2,1), (2,2)])
    Note right of S: from (1,0) · path [(2,0), (2,1), (2,2)]<br/>startedAt T0 + 250 · direction SW
    S-->>O: player:moved { userId, move }
    S-->>C: ack { ok: true, data: { move } }
    Note over C,O: sampleMove(novo, T0 + 260) = (1.04, 0), igual ao antigo: sem salto nem volta
```

O passo em andamento, de (1,0) para (2,0), é mantido. A rota nova só começa a valer em (2,0), e a chegada em (2,2) é em `T0 + 1000`.

### 13.4 Chat de zona (`ZONE`)

```mermaid
sequenceDiagram
    autonumber
    participant B as Cliente do Bruno
    participant S as API (chat)
    participant P as PresenceReader
    participant DB as Postgres
    participant Z as user:{id} de quem está na zona
    B->>S: chat:send { channel: 'ZONE', text }
    S->>S: rate limit chat · chatSendInputSchema · officeId
    S->>P: getCurrentZoneId(officeId, userId, now)
    alt fora de qualquer zona (ex.: na porta de uma sala)
        S-->>B: ack { ok: false, error: { code: 'NOT_IN_ZONE' } }
    else zoneId encontrada
        S->>DB: ChatMessage { channel: ZONE, zoneId, senderId, text }
        S->>P: listUsersInZone(officeId, zoneId, now)
        S-->>Z: chat:message ChatMessageDto (RealtimeEmitter.toUsers)
        S-->>B: ack { ok: true, data: ChatMessageDto }
        B->>B: mostra na aba "Sala" e no balão sobre o avatar (showSpeech)
    end
```

- Zonas `OPEN` (recepção, área de trabalho, lounge) também são canais de chat (PROJECT §7.7).
- O balão sobre o avatar aparece para `chat:message` de `OFFICE` e `ZONE`, nunca de `DM`. O texto é sempre mostrado como texto, nunca interpretado como HTML.
- O histórico vem de `GET /offices/:id/messages?channel=ZONE&zoneId=…` (`docs/API.md`).

### 13.5 Mensagem privada (`DM`)

```mermaid
sequenceDiagram
    autonumber
    participant A as Cliente da Ana
    participant S as API (chat)
    participant DB as Postgres
    participant U as user:demo-ana e user:demo-bruno
    A->>S: chat:send { channel: 'DM', toUserId: 'demo-bruno', text }
    S->>S: rate limit chat · chatSendInputSchema · officeId
    S->>S: o destinatário é membro do escritório? (senão NOT_FOUND)
    S->>DB: ChatMessage { channel: DM, recipientId, dmKey: dmKey('demo-ana', 'demo-bruno') }
    S-->>U: chat:message ChatMessageDto (toUsers: remetente e destinatário)
    S-->>A: ack { ok: true, data: ChatMessageDto }
    Note over U: Bruno offline? Ele lê depois em GET /offices/:id/messages?channel=DM&userId=demo-ana
```

`dmKey(a, b)` ordena os dois ids e os une com `:` (`"demo-ana:demo-bruno"`), então a conversa tem a mesma chave nos dois sentidos.
