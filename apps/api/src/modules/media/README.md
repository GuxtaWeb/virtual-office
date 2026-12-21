# modules/media

- **Dono:** agente Voz (`voice`).
- **Fase:** 3, tarefa F3-VO-01.

Voz, vídeo e tela com LiveKit (PROJECT.md §7.7):

- `POST /api/media/token` (`mediaTokenInputSchema`) → `MediaTokenResponse`, para a sala `office:{id}:open` ou `office:{id}:zone:{zoneId}` (`mediaRoomName`). Em zona, exige estar nela (409 `NOT_IN_ZONE`) e que ela não esteja trancada (423 `ZONE_LOCKED`); OWNER e ADMIN sempre entram.
- A tranca de sala privada (`zone:lock`, `zone:locked`, liberação automática) passou para o Multiplayer (F2-MP-02, `ZoneLockService`). Aqui ela só é consultada.
- As variáveis `LIVEKIT_URL`, `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` chegam pelo token `ENV`. A zona de cada usuário vem do `PresenceReader`.
