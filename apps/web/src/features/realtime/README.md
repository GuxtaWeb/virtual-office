# features/realtime

**Dono:** Multiplayer (F2-MP-03, Fase 2).

O que fica aqui:

- `OfficeSessionProvider({ officeId, children })` e `useOfficeSession(): OfficeSession`, com a interface do
  plano da Fase 2: status da conexão, snapshot, jogadores ao vivo, `selfZoneId`, `lockedZoneIds`,
  `serverNow()`, `move(to)`, `setZoneLock(zoneId, locked)`, `setMediaState(state)` e `on(evento, handler)`.
- Hoje há um stub (Coordenador) em `office-session.tsx`: `createIdleOfficeSession()` é o estado inicial.
- `testing.tsx`: `createFakeOfficeSession(overrides)` e `FakeOfficeSessionProvider`, que o Chat, o HUD, a Voz e
  o Vídeo usam nos testes. Mantenha os dois funcionando com a interface do contrato.
- Conexão pelo `connectOfficeSocket()` e acks pelo `emitWithAck()` de `src/lib/socket.ts`.
- Reconexão, refresh do token em `UNAUTHORIZED` (o `lib/socket.ts` já tenta uma vez), offset de relógio
  (`serverTime − Date.now()`, repassado ao jogo com `setClockOffset`) e `session:replaced`.

Contratos dos eventos: `ClientToServerEvents` e `ServerToClientEvents` em `@vo/shared`.
