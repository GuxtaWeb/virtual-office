# features/voice

**Dono:** Voz (F3-VO-02, Fase 3).

O que fica aqui:

- Cliente LiveKit (`livekit-client`, servidor em `LIVEKIT_URL` de `src/lib/env.ts`), com token de `POST /media/token`.
- Volume por distância (`VOICE_FULL_VOLUME_TILES` → `VOICE_SILENT_TILES`) e assinatura seletiva
  (`VOICE_SUBSCRIBE_TILES`), usando as posições da `OfficeSession` (ou `OfficeGame.getPlayerPosition`).
- Troca de sala ao entrar e sair de zona privada (`selfZoneId`) e controles de microfone (`media:state`).
