# features/realtime

**Dono:** Multiplayer (F2-MP-03, Fase 2).

| Arquivo                   | O que faz                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `office-session.tsx`      | contrato `OfficeSession` (docs/EVENTS.md §1.1), `OfficeSessionProvider`, `useOfficeSession`, `createIdleOfficeSession` |
| `office-session-store.ts` | `OfficeSessionStore`, a sessão sem React: socket, `office:join`, eventos, reconexão e renovação do token               |
| `token-expiry.ts`         | lê o `exp` do access token para renovar antes de vencer                                                                |
| `testing.tsx`             | `createFakeOfficeSession` e `FakeOfficeSessionProvider`, para os testes de Chat, HUD, Voz e Vídeo                      |
| `fake-socket.ts`          | socket falso dos testes da sessão (faz o papel do servidor)                                                            |

Como a sessão funciona:

- O provider cria uma `OfficeSessionStore` por `officeId` e a expõe com `useSyncExternalStore`. A sessão só
  muda de objeto quando algo muda; os métodos (`move`, `on`, `serverNow`...) têm identidade estável.
- **Join:** a cada `connect` do socket (o primeiro e cada reconexão), `office:join`. O snapshot substitui os
  jogadores (sem duplicar) e recalcula o offset do relógio (`serverTime − Date.now()`). Eventos que chegam antes
  do ack valem por cima do snapshot.
- **Erros do join:** `NOT_FOUND`, `FORBIDDEN`, `OFFICE_FULL` e `VALIDATION_FAILED` levam ao status `error`; os
  outros tentam de novo em 2 s (`UNAUTHORIZED` renova o token antes).
- **Queda:** status `reconnecting` (ou `connecting`, antes do primeiro join); o Socket.IO reconecta sozinho, e
  um desligamento pelo servidor pede `socket.connect()`. Depois de `session:replaced` o status fica `replaced`
  e não há reconexão.
- **Removido do escritório** (`office:removed`): status `error` com "Você não faz mais parte deste escritório.",
  sem snapshot nem jogadores (o jogo, a voz e o chat param). O socket é desligado pelo cliente, e nem a volta da
  conexão nem um ack atrasado do join mudam isso.
- **Mapa** (`office:map-updated`): `mapVersion` só cresce; uma versão igual ou mais antiga que a do snapshot é
  ignorada. `selfZoneId` é recalculado na hora, então a voz segue a sala nova mesmo de quem está parado.
- **Token:** a cada 10 s confere o `exp` do access token e renova quando falta menos de 1 min
  (docs/EVENTS.md §12). Renovação que diz que a sessão acabou → `expireSession()`. O refresh no
  `connect_error UNAUTHORIZED` é do `connectOfficeSocket` (`lib/socket.ts`).
- **Estado:** `player:*`, `zone:locked` e `office:map-updated` são aplicados como upsert idempotente;
  `move`, `setZoneLock` e `setMediaState` aplicam o próprio ack. `selfZoneId` é recalculado a cada 100 ms com
  `currentTile` + `createZoneLookup`. `chat:message` só vai para quem assinou com `on`.
