# features/chat

**Dono:** Chat (F2-CH-02, Fase 2).

O que fica aqui:

- `ChatPanel`: painel lateral com as abas Geral, Sala (zona atual; desabilitada fora de zona) e Privado
  (pessoas do escritório, as presentes primeiro → conversa), contador de não lidas e Enter para enviar.
- Histórico via REST (`GET /offices/:id/messages`, com `api()` de `src/lib/api.ts`) e mensagens ao vivo por
  `useOfficeSession().on('chat:message')`; envio por `chat:send`.
- O balão sobre o avatar não é daqui: o `OfficeView` (Multiplayer) mostra com `showSpeech` (canais `OFFICE` e
  `ZONE`).

Regra: texto do usuário é sempre texto. Nada de `dangerouslySetInnerHTML`.
