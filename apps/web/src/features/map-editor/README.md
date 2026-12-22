# features/map-editor

**Dono:** Editor de mapas (F4-ME-01, Fase 4).

O editor do mapa do escritório, para `OWNER` e `ADMIN`: piso, paredes, móveis, salas e o ponto de
entrada. Fica no lugar do jogo, com a sessão viva. Exporta só `MapEditor`.

| Arquivo                         | O que faz                                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `edits.ts`                      | `applyEdit(map, edit)`: aplica uma edição ou diz por que não vale; o resultado sempre é válido       |
| `history.ts`                    | Desfazer e refazer, com 50 passos                                                                    |
| `editor-state.ts`               | O reducer: ferramentas, gestos do ponteiro (um arrasto = um passo), seleção e prévia                 |
| `map-editor.tsx`                | A tela: liga o estado ao motor, teclado, salvar e perguntas                                          |
| `panels.tsx`, `zones-panel.tsx` | As quatro abas                                                                                       |
| `palette.tsx`, `dialog.tsx`     | Botões com miniatura e a janela de pergunta                                                          |
| `use-map-editor-game.ts`        | Cria e destrói o motor (`createMapEditorGame`, em `packages/game/src/map-editor-*`)                  |
| `use-save-map.ts`               | `PUT /offices/:id/map` com `baseVersion`; no 409, busca a versão atual para a pessoa escolher        |
| `use-leave-guard.ts`            | Pergunta antes de sair com mudanças: links e "Sair" do HUD, voltar do navegador, fechar e recarregar |

Regras que não aparecem no código à primeira vista:

- O id de uma sala não muda ao renomear, e o de uma sala nova é sorteado: o histórico do chat é
  guardado pelo id.
- Outra pessoa salvou: sem mudanças por salvar, o editor passa sozinho para a versão nova (pelo
  `snapshot` da sessão); com mudanças, avisa, e a escolha vem ao salvar.
- Quem impede alguém sem permissão de salvar é a API (`apps/api/src/modules/maps`).
