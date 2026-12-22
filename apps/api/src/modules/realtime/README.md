# modules/realtime

- **Dono:** agente Multiplayer (`multiplayer`).
- **Fase:** 2 (F2-MP-01, F2-MP-02 e F2-MP-03) e 4 (F4-MP-01, mudanças ao vivo).

Presença e movimento em tempo real (PROJECT.md §7.5; contrato em `docs/EVENTS.md`).

| Arquivo                    | O que faz                                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `realtime.gateway.ts`      | `@WebSocketGateway()`: valida cada payload com `clientEventSchemas` e responde `Ack<T>` pelo `toAck`                                                  |
| `realtime.service.ts`      | regras: `office:join` (snapshot, lotação, um socket por usuário, `session:replaced`), `office:leave`, `player:move`, `zone:lock`, mídia e a varredura |
| `movement-rules.ts`        | `planMove` (rota de `player:move`, sem efeitos) e `occupiedZoneIds` (zonas com alguém dentro agora)                                                   |
| `relocate.ts`              | `moveAfterMapChange`: o movimento de alguém depois que o mapa mudou, sem efeitos                                                                      |
| `zone-lock.service.ts`     | `ZoneLockService` (Redis `zonelock:{officeId}`): trancar, destrancar e soltar a tranca das salas vazias                                               |
| `rate-limiter.ts`          | `RateLimiter` (Redis `ratelimit:{escopo}:{id}`): `RATE_LIMITS.move` por socket                                                                        |
| `presence.service.ts`      | `PresenceService` (Redis `presence:{officeId}`), implementa o `PresenceReader` que Chat e Voz injetam                                                 |
| `presence-record.ts`       | o valor de cada campo da presença: `PlayerState` + socket dono + quando ele caiu                                                                      |
| `player-directory.ts`      | leituras do Postgres: nome do escritório, perfil (nome e avatar) e escritórios de um usuário                                                          |
| `realtime-store.ts`        | `RealtimeStore` (hash, troca atômica `hcas` e contador de janela) e a implementação Redis (scripts Lua)                                               |
| `memory-realtime-store.ts` | a mesma interface em memória, para os testes; `realtime-store.contract.ts` tem os casos que as duas cumprem                                           |
| `keyed-mutex.ts`           | fila por jogador dentro do processo (dois eventos do mesmo jogador não se cruzam)                                                                     |
| `realtime.constants.ts`    | tokens (`REALTIME_STORE`, `REALTIME_OPTIONS`, `REALTIME_CLOCK`), tempos padrão e chaves Redis                                                         |

## Decisões

- **Presença (`presence:{officeId}`, hash userId → JSON):** refina a proposta do EVENTS.md §9. O valor é
  `{ player: PlayerState, socketId, disconnectedAt }`: o socket dono decide quem é a aba atual (a antiga recebe
  `session:replaced` e é desligada) e `disconnectedAt` marca a tolerância de reconexão. O `PresenceReader`
  devolve só o `PlayerState`.
- **Concorrência:** toda escrita de um jogador passa pela fila dele (`KeyedMutex`, ordem dos eventos dentro do
  processo) e pela troca atômica do campo no Redis (`hcas`, um script Lua: entre instâncias da API, quem gravou
  no meio faz a conta ser refeita). A lotação (`MAX_PLAYERS_PER_OFFICE`) é conferida no mesmo script.
- **`office:join`:** o socket entra na sala `office:{id}` antes de a presença ser lida, então nada do que
  acontece entre o snapshot e o ack se perde; o cliente aplica esses eventos depois do snapshot.
- **Eventos para os outros:** `player:joined`, `player:moved`, `player:presence`, `player:updated` e
  `player:media` vão para a sala sem o socket que originou a ação (ele já tem o resultado no ack).
  `player:left` e `zone:locked` vão para a sala toda.
- **Perfil:** o `user.profile-updated` (Backend) atualiza a presença em cada escritório de que a pessoa é
  membro e emite `player:updated` onde ela está.

### Mudanças ao vivo (EVENTS.md §3.2 e §10)

- **Ler de novo depois de gravar:** o mapa, o papel e o vínculo mudam no banco a qualquer momento, até por outra
  instância da API, e só a instância que fez a mudança recebe o evento de domínio. Quem grava uma presença com base
  neles (`office:join`, `player:move`, o próprio `office.map-updated`) confere o banco de novo logo depois. Ou essa
  leitura já traz a mudança, ou o evento, publicado depois do commit, encontra o que foi gravado e corrige.
- **`office.map-updated`:** `office:map-updated` primeiro; depois, na fila de cada pessoa (inclusive quem está na
  tolerância), `moveAfterMapChange`, com `player:moved` só para quem mudou, inclusive para ela mesma. Se outra versão
  foi salva no meio, refaz com ela. No fim, cai a tranca das salas que sumiram, viraram abertas ou esvaziaram.
- **`moveAfterMapChange`:** o caminho é cortado no último tile bom, sem salto. Quem está em cima do bloqueio vai para
  o tile livre ao lado, de preferência um com saída para o `spawn` (para não ficar preso numa sala que a parede
  fechou); ilhado, vai para o `spawn`. O que já ficou para trás não conta.
- **`office.member-removed`:** apaga a presença, tira os sockets da pessoa da sala do escritório em todas as
  instâncias e emite `office:removed` só para o socket dono da presença. `socket.data.officeId` é zerado pelo aviso
  `leave-room` do adapter, na instância onde o socket está: é por isso que `chat:send` também responde
  `NOT_IN_OFFICE`.
- **`office.member-updated`:** o papel vem do banco, não do evento, para duas trocas seguidas terminarem no papel que
  ficou. Vale a partir do próximo `player:move`; uma rota já aceita para dentro de uma sala trancada continua.
- **`office:join` desfeito:** se a pessoa foi removida, saiu ou caiu enquanto entrava, a presença volta para quem a
  tinha (a outra aba ou a tolerância), e ninguém recebe `player:joined`.

### Movimento (`player:move`, EVENTS.md §4.2)

- Ordem: escritório (`NOT_IN_OFFICE`), limite de taxa (`RATE_LIMITED`, conta toda tentativa com payload
  válido, inclusive as recusadas), mapa atual, trancas e então a rota, dentro da fila do jogador.
- `planMove` bloqueia as salas trancadas menos a zona atual (nada para `OWNER` e `ADMIN`), recusa destino em
  sala bloqueada com `ZONE_LOCKED`, faz `findPath` a partir de `nextAnchor` e monta o estado com `composeMove`.
  Sem caminho, ou com mais de `MAX_PATH_TILES` passos → `PATH_NOT_FOUND`; a rota nunca é cortada.

### Tranca de sala (`zone:lock`, EVENTS.md §5)

- Ordem das checagens: zona inexistente → `NOT_IN_ZONE`; zona `OPEN` → `FORBIDDEN`; quem pede fora da zona
  (pelo `currentTile` agora) → `NOT_IN_ZONE`. Vale para todos os papéis: `OWNER` e `ADMIN` entram numa sala
  trancada, mas só trancam ou destrancam de dentro.
- `zonelock:{officeId}` guarda zoneId → userId de quem trancou por último. `zone:locked` só sai quando algo muda
  (trancar de novo a própria tranca não emite).
- **Fim automático:** uma sala está vazia quando nenhum jogador presente (inclusive na tolerância de reconexão)
  tem o `currentTile` dentro dela. A tranca de uma sala vazia cai em quatro lugares: no `office:leave`, no
  `player:move` seguinte de qualquer pessoa (antes da rota, então uma sala que acabou de esvaziar não barra
  ninguém), no snapshot do `office:join` e na varredura periódica (`sweepIntervalMs`, 1 s), que cobre quem
  simplesmente saiu andando (não existe evento de "cheguei"). A liberação é uma troca atômica contra quem
  trancou: duas instâncias soltam cada sala uma vez só, e uma tranca renovada no meio continua.
- A varredura revê os escritórios em que há sockets desta instância e só lê a presença e o mapa quando o
  escritório tem alguma tranca.

### Relógio

- `REALTIME_CLOCK` (padrão `Date.now()`) é o relógio de `startedAt`, da amostragem de posição, da tolerância e
  das trancas. Os testes do gateway param e adiantam esse relógio para um avatar "chegar" sem esperar 250 ms
  por passo.

### Queda e reconexão (EVENTS.md §7 e §12)

- Na queda, a presença fica com `disconnectedAt` (mesmo `MoveState`). A varredura emite
  `player:presence { connected: false }` depois de `offlineDelayMs` (3 s: a reconexão da troca de token não
  aparece) e, no fim de `graceMs` (30 s), apaga a presença, emite `player:left` e solta a tranca da sala que
  esvaziou. Um `office:join` dentro da tolerância recupera a presença (`player:presence true` só se o `false`
  já tinha saído).
- A varredura cobre os escritórios com sockets desta instância e os que têm presença caída acompanhada por ela.
  Presença vencida que a varredura ainda não apagou não ocupa lugar na lotação (o join apaga e tenta de novo).
- **Desligamento da API** (`beforeApplicationShutdown`): as presenças dos sockets desta instância entram na
  tolerância, em vez de sumir; quem reconectar (em outra instância ou depois do reinício) não sai e entra.
- **Presença órfã** (a API caiu sem desligar): a cada `office:join`, presenças "conectadas" cujo socket não
  está em instância nenhuma (`fetchSockets`) entram na tolerância.
