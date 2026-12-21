# features/office

**Dono:** Multiplayer (F2-MP-03, Fase 2). **Hoje:** demonstração local da Fase 1 (Frontend).

O que fica aqui:

- `OfficeView` (Fase 2): cria o `OfficeGame` de `@vo/game` em tela cheia, sincroniza os jogadores da
  `OfficeSession` (spritesheets com `renderAvatarSheet` de `@vo/avatar`), manda o clique no tile para
  `move` e mostra o balão das mensagens de chat (`showSpeech`).
- `use-office-game.ts`: hook que sobe e destrói o jogo com segurança no StrictMode. Reaproveite no `OfficeView`.
- `local-move.ts`, `demo-office.tsx` e `demo-office-loader.tsx`: a demonstração sem servidor de
  `/offices/demo` (dois avatares, rota local com `findPath` + `composeMove`). Saem quando o `OfficeView` entrar.

Regras:

- O Phaser nunca roda no servidor: `createOfficeGame` importa o `phaser` dentro da função, e o componente
  do jogo é carregado com `next/dynamic` e `ssr: false`.
- O motor (`packages/game`) é do agente Motor virtual (F2-GE-01); aqui só se usa a interface `OfficeGame`.
