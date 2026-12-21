# modules/realtime

- **Dono:** agente Multiplayer (`multiplayer`).
- **Fase:** 2, tarefas F2-MP-01, F2-MP-02 e F2-MP-03.

Presença e movimento em tempo real (PROJECT.md §7.5; contrato em `docs/EVENTS.md`).

| Arquivo                    | O que faz                                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `realtime.gateway.ts`      | `@WebSocketGateway()`: valida cada payload com `clientEventSchemas` e responde `Ack<T>` pelo `toAck`        |
| `realtime.service.ts`      | regras: `office:join` (snapshot, lotação, um socket por usuário, `session:replaced`), `office:leave`, mídia |
| `presence.service.ts`      | `PresenceService` (Redis `presence:{officeId}`), implementa o `PresenceReader` que Chat e Voz injetam       |
| `presence-record.ts`       | o valor de cada campo da presença: `PlayerState` + socket dono + quando ele caiu                            |
| `player-directory.ts`      | leituras do Postgres: nome do escritório, perfil (nome e avatar) e escritórios de um usuário                |
| `realtime-store.ts`        | `RealtimeStore` (hash, troca atômica `hcas` e contador de janela) e a implementação Redis (scripts Lua)     |
| `memory-realtime-store.ts` | a mesma interface em memória, para os testes; `realtime-store.contract.ts` tem os casos que as duas cumprem |
| `keyed-mutex.ts`           | fila por jogador dentro do processo (dois eventos do mesmo jogador não se cruzam)                           |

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
