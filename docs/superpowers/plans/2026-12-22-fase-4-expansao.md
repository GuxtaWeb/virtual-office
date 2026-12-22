# Fase 4 — Expansão: Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quem é dono de um escritório chama pessoas por um link, cuida de quem entra e redesenha o espaço, e quem está lá dentro vê tudo mudar na hora.

**Architecture:** Três módulos novos na API (`invites`, `admin` e `maps`) gravam no Postgres e publicam eventos de domínio. O Multiplayer reage a eles ao vivo: tira quem foi removido, troca o papel, troca o mapa e recoloca quem ficou em lugar impossível. Na web, o editor abre no lugar do jogo, dentro da página do escritório, com a sessão viva: a voz e o chat continuam. A administração e o convite são páginas próprias.

**Tech Stack:** a mesma das fases anteriores, sem dependências novas.

**Spec:** `docs/PROJECT.md` §7.8 · contratos: `docs/API.md` (rotas 12 a 21, "Administração" e "Mapa"), `docs/EVENTS.md` §3.2 e §10, `packages/shared/src/map.ts` e `schemas/office.ts`.

## Global Constraints

- Todas as das Fases 1 a 3 (TS 6.0.3, ESM, pt-BR na interface, arte original, LF, TDD, `npm test` sem Docker, sem dependências novas).
- Nenhum agente altera arquivos de outro. Pedidos vão para `docs/TASKS.md` → "Pedidos de mudança de contrato".
- **Quem pode o quê é decidido na API**, em toda rota, pelo papel lido do banco (`OfficeAccessService.requireRole`). Esconder um botão não é proteção.
- Todo mapa salvo passa pelo `officeMapSchema`, no cliente (para avisar antes) e na API (para valer).
- Texto que alguém escreveu (nome de escritório, de sala, de pessoa) aparece sempre como texto.

## Review Focus

1. **Dois administradores editam o mapa ao mesmo tempo.** O segundo a salvar não apaga o trabalho do primeiro sem saber: recebe o 409 e escolhe entre abrir a versão nova ou salvar a sua por cima. → teste do WP-ME.
2. **Alguém está onde a mesa nova foi posta, ou dentro da sala que foi apagada.** Vai para o tile livre mais perto e continua andando, conversando e ouvindo. → teste do WP-MP e E2E.
3. **Duas pessoas usam a última vaga de um convite no mesmo instante.** Só uma entra. E quem já é membro e abre o link de novo não gasta vaga. → teste de integração do WP-AD.
4. **Alguém é removido enquanto está dentro.** Sai na hora, da tela e da conversa, com um aviso claro, e o F5 não o traz de volta. → testes do WP-MP e E2E.
5. **O convite chega a quem ainda não tem conta.** Depois do cadastro, a pessoa está no convite, e não numa lista vazia. Convite vencido, revogado ou esgotado diz o que houve. → testes do WP-AD e E2E.

---

## Pontos de integração (Coordenador, antes do disparo)

**Contratos** (`packages/shared`, `docs/EVENTS.md`, `domain-events.ts`)
- `player:updated` ganha `role: OfficeRole`.
- Evento novo, servidor → cliente: `office:removed` `{}`, para quem foi removido do escritório; o socket já saiu das salas dele.
- Evento de domínio novo: `office.member-updated` `{ officeId; userId; role }`, publicado pela Administração e assinado pelo Multiplayer.

**API**
- `InvitesModule`, `AdminModule` e `MapsModule` (vazios) registrados no `AppModule`. O corpo de até 1 MB já é aceito (`JSON_BODY_LIMIT`); o maior mapa possível tem 0,3 MB.

**Web**
- `components/office-room.tsx`: a composição da página do escritório, com o estado `editing`. Com o editor aberto, `<MapEditor onClose />` fica no lugar de `OfficeView` e `VideoStage`; a barra de voz, o HUD e o chat continuam.
- HUD: "Editar mapa" (dono e administradores, pelo `role` de `players.get(selfUserId)`) e "Pessoas" → `/admin/{officeId}`. No cartão da lista de escritórios, o mesmo link.
- `lib/routes.ts`: `adminPath(officeId)` e `invitePath(token)`. `/admin/*` já exige login; `/invites/*` é público.
- Stubs: `features/map-editor/index.ts` (`MapEditor`), `app/admin/[officeId]/page.tsx` e `app/invites/[token]/page.tsx`. As duas páginas são da Administração.

**Nomes que o E2E procura**

| Onde     | Nome                                                                                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HUD      | botão "Editar mapa"; link "Pessoas"                                                                                                                              |
| Editor   | região "Editor de mapa"; abas "Piso", "Paredes", "Móveis" e "Salas"; botões com o nome do catálogo ("Tijolo", "Mesa"…), "Apagar", "Desfazer", "Refazer", "Salvar" e "Fechar" |
| Pessoas  | título "Pessoas"; em cada linha, o nome, "Papel de {nome}" e "Remover {nome}"; "Sair do escritório"                                                                |
| Convites | botão "Criar convite"; campo "Link do convite"; botões "Copiar link" e "Revogar"                                                                                  |
| Convite  | título com o nome do escritório; botões "Entrar no escritório", "Criar conta" e "Já tenho conta"                                                                  |

---

## Pacotes de trabalho

### WP-MP · Mudanças ao vivo (`modules/realtime`, `features/realtime`, `features/office`) — F4-MP-01

**Arquivos:** `realtime.service.ts` (assina os três eventos), `relocate.ts` (puro), `office-session-store.ts`, `office-view.tsx` e os testes.

**Interfaces**
- Consome: `DomainEvents`, `OfficeMapService`, `PresenceService`, `ZoneLockService`, `findNearestTile`, `buildWalkGrid`.
- Produz:

```ts
/** O movimento de alguém depois que o mapa mudou: o mesmo, se o caminho ainda serve; senão, parado no tile livre mais perto. */
function moveAfterMapChange(map: OfficeMapData, move: MoveState, now: number): MoveState;
```

**Regras**
- [ ] `office.map-updated`: invalida o cache, lê o mapa novo e, na fila de cada pessoa, aplica `moveAfterMapChange`. Emite `office:map-updated` antes dos `player:moved`, para ninguém desenhar alguém dentro de uma parede.
- [ ] Caminho interrompido pelo mapa novo: a pessoa para no último tile bom antes do bloqueio. Tile atual bloqueado ou fora do piso: o livre mais perto a pé, contando como passável o lugar onde está; sem saída, o `spawn`.
- [ ] Tranca de sala que sumiu ou virou aberta: cai, com `zone:locked` e `byUserId: null`.
- [ ] `office.member-removed`: tira a presença, emite `player:left` aos outros e `office:removed` só aos sockets da pessoa naquele escritório, que saem das salas. Entrar e ser removido ao mesmo tempo não deixa a pessoa dentro: o `office:join` confere o papel de novo depois de gravar a presença.
- [ ] `office.member-updated`: troca o `role` na presença e emite `player:updated`. O administrador rebaixado perde na hora o direito de entrar em sala trancada.
- [ ] Cliente: `office:removed` leva a sessão a `error`, com "Você não faz mais parte deste escritório." e o link para a lista. Não reconecta.

**Testes:** `moveAfterMapChange` (caminho livre, bloqueado no meio, parado em cima do bloqueio, ilhado); integração com dois sockets reais para cada evento; a store e a `OfficeView` com o servidor falso.

### WP-AD · Pessoas e convites (`modules/{admin,invites}`, `features/admin`, `app/{admin,invites}`) — F4-AD-01

**Arquivos (API):** `admin.controller.ts`, `admin.service.ts`, `invites.controller.ts`, `invites.service.ts`, os dois módulos, os `README.md` e os testes.
**Arquivos (web):** `features/admin/{members-panel,invites-panel,office-panel,invite-screen}.tsx`, as duas páginas, `README.md` e os testes.

**Regras da API** (além de `docs/API.md`)
- [ ] `accept` numa transação: conta a vaga com uma única atualização condicional (`uses < maxUses`, não revogado, dentro do prazo) e cria o membro. Já é membro: devolve o `OfficeDto` sem gastar vaga, mesmo com o convite vencido.
- [ ] O token do convite tem 32 bytes aleatórios (`generateToken`). Só `OWNER` e `ADMIN` o veem na lista; a prévia pública não traz ids.
- [ ] `ADMIN` não remove `ADMIN` nem `OWNER`, não muda papéis e não rebaixa a si mesmo. O `OWNER` não sai nem é removido.
- [ ] Publica `office.member-removed` e `office.member-updated` só depois de a transação valer.

**Regras da web**
- [ ] `/admin/{officeId}` serve a todo membro, com o que cada um pode: `MEMBER` vê as pessoas e "Sair do escritório"; `ADMIN` também remove membros e cuida dos convites e do nome; `OWNER` também muda papéis.
- [ ] Remover alguém e sair pedem confirmação, com o nome da pessoa e o que acontece.
- [ ] Convite: validade de 1, 7 ou 30 dias e 1, 10, 50 ou 100 usos (padrão 7 dias e 10 usos). O link aparece pronto para copiar assim que é criado; a lista mostra usos, prazo e estado.
- [ ] `/invites/{token}`: mostra o escritório e quem convidou antes de qualquer login. Entrar é sempre um clique, nunca automático ao abrir o link. Sem conta: "Criar conta" e "Já tenho conta", voltando para o convite (`next`).

**Testes:** integração de cada linha da tabela de permissões (papel de quem faz × papel do alvo), a corrida pela última vaga com `Promise.all`, prazo com relógio controlado; telas com Testing Library.

### WP-ME · Editor de mapa (`modules/maps`, `packages/game` em modo de edição, `features/map-editor`) — F4-ME-01

**Arquivos:** `maps.controller.ts`, `maps.service.ts`, `maps.module.ts`; em `packages/game`, um `createMapEditorGame` próprio, que reaproveita o desenho do jogo; em `features/map-editor`, `edits.ts` (puro), `history.ts` (puro), `map-editor.tsx`, as paletas, `README.md` e os testes.

**Interfaces**
- Consome: `useOfficeSession()` (`snapshot`), `api`, `FURNITURE_CATALOG`, `FLOOR_LABELS`, `WALL_LABELS`, `officeMapSchema`.
- Produz: `MapEditor({ onClose }: { onClose(): void })` e

```ts
type MapEdit =
  | { type: 'floor'; tiles: TilePos[]; kind: FloorKind | null }
  | { type: 'wall'; tiles: TilePos[]; kind: WallKind | null }
  | { type: 'place'; kind: FurnitureKind; x: number; y: number; rotation: 0 | 1 | 2 | 3 }
  | { type: 'move'; id: string; x: number; y: number; rotation: 0 | 1 | 2 | 3 }
  | { type: 'remove'; id: string }
  | { type: 'zone'; zone: Omit<ZoneDef, 'tiles'> }
  | { type: 'zone-tiles'; zoneId: string; tiles: TilePos[]; inside: boolean }
  | { type: 'remove-zone'; zoneId: string }
  | { type: 'spawn'; tile: TilePos };
/** O mapa depois da edição, sempre válido; ou o motivo, em pt-BR, para não aceitar. */
function applyEdit(map: OfficeMapData, edit: MapEdit): { map: OfficeMapData } | { refused: string };
```

**Regras da API**
- [ ] `PUT /offices/:id/map`: `OWNER` e `ADMIN`; `baseVersion` diferente da atual → 409 `CONFLICT`. Dois salvamentos ao mesmo tempo com a mesma base: um vale e o outro recebe 409. Grava a versão nova e a atual na mesma transação, invalida o cache e só então publica `office.map-updated`.

**Regras do editor**
- [ ] O mapa em edição é sempre válido: `applyEdit` recusa o que o `officeMapSchema` recusaria. Tirar o piso ou erguer parede num tile o tira da sala a que pertencia. Parede e piso vazio não entram embaixo de móvel nem no ponto de entrada. Dois móveis não ocupam o mesmo tile, a não ser com um tapete embaixo.
- [ ] Piso e parede: arrastar pinta; com Shift, preenche o retângulo. Um arrasto é um passo só no "Desfazer".
- [ ] Móveis: miniatura desenhada pelo próprio motor; no mapa, a prévia segue o mouse, verde onde cabe e vermelha onde não; R gira. Clicar num móvel posto o seleciona, para arrastar, girar ou apagar (Delete).
- [ ] Salas: criar com nome e tipo (aberta ou privada), pintar e tirar tiles, renomear e apagar, cada uma com a sua cor sobre o piso. Renomear mantém o id, que guarda o histórico do chat.
- [ ] "Desfazer" e "Refazer" por botão e por Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z, com 50 passos.
- [ ] A câmera anda com as setas, com o botão direito e com a roda do mouse, e a pintura não perde o ritmo no maior mapa (64 × 64): meça.
- [ ] "Salvar" só com mudança. Deu certo: continua no editor, com a versão nova como base. 409: "Alguém salvou outra versão enquanto você editava", com "Abrir a versão nova" e "Salvar a minha por cima". Fechar ou sair da página com mudança por salvar pede confirmação.
- [ ] Se outra pessoa salvar enquanto o editor está aberto sem mudanças, ele passa para a versão nova sozinho.
- [ ] As teclas do editor não agem enquanto a pessoa digita num campo.

**Testes:** `applyEdit` (cada tipo, cada recusa, e uma sequência aleatória de 500 edições em que todo resultado passa no `officeMapSchema`), `history`, a API com Postgres real (inclusive a corrida) e o editor com um motor falso.

### WP-QA · E2E (`e2e/`) — F4-QA-01 (Coordenador)

- [ ] O dono cria um convite pela tela; alguém sem conta se cadastra pelo link e aparece no escritório para o dono. O `pair` dos testes passa a usar convite de verdade.
- [ ] O dono ergue uma parede onde o membro está e outra no caminho dele: o membro muda de lugar, vê a parede e não atravessa.
- [ ] O dono apaga a sala privada durante uma conversa: os dois continuam se ouvindo, agora pela distância.
- [ ] O dono remove o membro: ele vê o aviso, some para o dono e não volta com F5.
- [ ] O membro não tem "Editar mapa", e a API recusa se ele tentar.

## Ordem e integração

1. Coordenador: contratos e pontos de integração, commit na `main`, worktrees a partir dele.
2. Em paralelo: Multiplayer (o menor), Administração e Editor de mapas; o Coordenador escreve o E2E.
3. Integração na ordem Multiplayer, Administração, Editor, E2E. A cada merge: build, testes unitários e de integração, typecheck, lint e `@smoke`.
4. Uso real com duas pessoas antes de fechar a fase. Correções com teste.
