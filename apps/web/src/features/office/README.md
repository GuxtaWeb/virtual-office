# features/office

**Dono:** Multiplayer (F2-MP-03, Fase 2).

| Arquivo                                                      | O que faz                                                                                                   |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `office-view.tsx`                                            | `OfficeView`: o escritório em tela cheia e os avisos de conexão (conectando, reconectando, outra aba, erro) |
| `office-stage.tsx`                                           | `OfficeStage`: liga a `OfficeSession` ao `OfficeGame` (mapa, relógio, jogadores, trancas, clique, balões)   |
| `stage-cover.ts`                                             | quem cobre o mapa inteiro (a reunião) avisa aqui, e o jogo para de desenhar até sair da frente              |
| `use-office-game.ts`                                         | sobe e destrói o jogo com segurança no StrictMode                                                           |
| `local-move.ts`, `demo-office.tsx`, `demo-office-loader.tsx` | a demonstração sem servidor e sem login de `/demo` (alvo dos testes @smoke)                                 |

Decisões:

- O `OfficeStage` só aparece depois do primeiro snapshot e some nos status `replaced` e `error`. Reconectando, o jogo
  continua na tela com o aviso "Reconectando…".
- Jogadores: só o que mudou vai ao jogo (`upsertPlayer` para quem entra ou muda de nome, `setPlayerMove`,
  `setPlayerSheet`, `setPlayerConnected`, `removePlayer`). Uma spritesheet (`renderAvatarSheet`) por aparência.
- Clique no tile → `session.move`. Rota recusada mostra uma dica discreta por 2,5 s ("Não dá para chegar aí."
  para `PATH_NOT_FOUND`, a mensagem do servidor para `ZONE_LOCKED`); `RATE_LIMITED` é ignorado.
- Balão (`showSpeech`) para `chat:message` de `OFFICE` e `ZONE`, uma vez por id e só de quem está presente. O
  texto vai ao motor como texto, nunca como HTML.
- Sinal de voz ao lado do nome (`setPlayerVoice`): microfone riscado para quem está sem, barras para quem fala.
  O microfone de quem está longe vem do `PlayerState.media`; se fala, só se sabe de quem se ouve.
- O Phaser nunca roda no servidor: `createOfficeGame` importa o `phaser` dentro da função.
