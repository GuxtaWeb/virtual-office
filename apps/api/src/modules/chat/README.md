# modules/chat

- **Dono:** agente Chat (`chat`).
- **Fase:** 2, tarefa F2-CH-01.

Chat geral, de sala e privado (PROJECT.md §7.6):

- `ChatService` e gateway de `chat:send` (`chatSendInputSchema`), nos canais `OFFICE`, `ZONE` e `DM`. As mensagens são persistidas em `ChatMessage`, com limite de taxa por pessoa (`RATE_LIMITS.chat`), e entregues por `chat:message` via `RealtimeEmitter`.
- `GET /api/offices/:id/messages` (`chatHistoryQuerySchema`) → `ChatMessageDto[]`, das mais novas para as mais antigas.
- A zona de quem envia vem de `PresenceReader.getCurrentZoneId`, e quem está numa zona vem de `listUsersInZone`.
