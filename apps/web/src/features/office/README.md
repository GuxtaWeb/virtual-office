# features/office

**Dono:** Multiplayer (F2-MP-03, Fase 2). **Hoje:** stub do `OfficeView` (Coordenador) e a demonstração local de `/demo`.

O que fica aqui:

- `OfficeView` (Fase 2): cria o `OfficeGame` de `@vo/game` em tela cheia, sincroniza os jogadores da
  `OfficeSession` (spritesheets com `renderAvatarSheet` de `@vo/avatar`), manda o clique no tile para
  `move` e mostra o balão das mensagens de chat (`showSpeech`).
- `use-office-game.ts`: hook que sobe e destrói o jogo com segurança no StrictMode. Reaproveite no `OfficeView`.
- `local-move.ts`, `demo-office.tsx` e `demo-office-loader.tsx`: a demonstração sem servidor de
  `/demo` (dois avatares, rota local com `findPath` + `composeMove`). Ficam: `/demo` é o alvo dos testes @smoke e do
  link "Ver demonstração" da página inicial. Pode reaproveitar peças do `OfficeView`, mas `/demo` continua
  mostrando o canvas sem servidor e sem login.

Regras:

- O Phaser nunca roda no servidor: `createOfficeGame` importa o `phaser` dentro da função, e o componente
  do jogo é carregado com `next/dynamic` e `ssr: false`.
- O motor (`packages/game`) é do agente Motor virtual (F2-GE-01); aqui só se usa a interface `OfficeGame`.
