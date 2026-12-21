# modules/realtime

- **Dono:** agente Multiplayer (`multiplayer`).
- **Fase:** 2, tarefas F2-MP-01, F2-MP-02 e F2-MP-03.

Presença e movimento em tempo real (PROJECT.md §7.5):

- `PresenceService` (Redis) implementando `PresenceReader` (`presence.reader.ts`, já criado). Chat e Voz dependem só da classe abstrata.
- Gateway com `office:join` (responde `OfficeSnapshot`) e `office:leave`. Cada usuário tem um socket por escritório; o anterior recebe `session:replaced`.
- `player:move` autoritativo: A\* de `@vo/shared` a partir de `nextAnchor`, com rate limit; transmite `player:moved`.
- Tranca de sala privada (F2-MP-02): `ZoneLockService` no Redis, com `zone:lock`, `zone:locked` e liberação automática quando a sala esvazia. A rota de quem está fora não passa pelos tiles da sala trancada.
- Reconexão com tolerância de 30 s, emitindo `player:presence` e `player:left`.
- Assina `user.profile-updated` (barramento de eventos de domínio) e emite `player:updated`.

Já pronto: o `AppIoAdapter` autentica o handshake, preenche `socket.data` e põe o socket em `rooms.user`. Também existem `RealtimeEmitter`, `rooms`, `toAck`, `parseOrThrow` e `OfficeMapService`. Quando o access token expira, o adapter fecha a conexão e o cliente reconecta.
