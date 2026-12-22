# Virtual Office — Design do Projeto

> Status: **rascunho para aprovação** · 2026-12-21
> Este documento é a referência de design. `ARCHITECTURE.md`, `API.md`, `EVENTS.md` e `TASKS.md` são derivados dele na Fase 1.

## 1. Intenção

Uma plataforma de escritório virtual multiplayer no navegador. As pessoas de uma equipe entram num escritório desenhado em pixel art isométrico, andam com um avatar personalizado e conversam por voz de proximidade (quem está perto se ouve). Também podem entrar em salas privadas para reuniões com vídeo e compartilhamento de tela, como no Google Meet.

Referências de experiência: **Salinha** (escritório virtual com presença e conversa espontânea) e **Habbo Hotel** (estética isométrica, avatar em camadas, editor de roupa por abas, andar clicando no piso).

**Identidade visual própria.** Nenhum sprite, logo, fonte, nome ou asset do Habbo ou da Salinha é usado ou copiado. Toda a arte é original, gerada por código (ver §7.4).

## 2. Objetivos, não-objetivos, anti-objetivos

**Objetivos (MVP, na ordem de prioridade do briefing)**

1. Login e cadastro.
2. Escritório virtual em pixel art isométrico.
3. Personalização de avatar.
4. Movimentação multiplayer em tempo real.
5. Voz por proximidade.
6. Salas privadas.
7. Videoconferência.
8. Compartilhamento de tela.
9. Chat (geral, de sala e privado).
10. Persistência de todos os dados acima.

**Não-objetivos (fora do MVP)**

- App mobile nativo. O agente `mobile` fica reservado e inativo.
- Gravação de reuniões, transcrição, IA.
- SSO, OAuth social, pagamentos e planos.
- Recuperação de senha e verificação de e-mail, para não exigir um provedor de e-mail no MVP. _(decisão do Claude)_
- Permissões finas além dos três papéis e listas de acesso por sala. _(decisão do Claude)_
- Paredes bloqueando o som (no MVP a voz na área aberta depende só da distância). _(decisão do Claude)_
- Mais de 50 pessoas simultâneas por escritório.
- Escritórios com vários andares ou mapas conectados.

**Anti-objetivos (falha mesmo que "funcione")**

- Usar arte ou marca de terceiros.
- Funcionalidade só de interface, sem backend real e persistência.
- Áudio de sala privada vazando para quem está fora dela.
- Posições divergentes entre clientes (cada um vendo o outro num lugar diferente).
- Declarar algo pronto sem teste automatizado que o comprove.

## 3. Restrições

- **Stack definida pelo usuário:** Next.js, React, TypeScript, Tailwind CSS, Phaser 3, NestJS, Socket.IO, PostgreSQL, Prisma, Redis, WebRTC via LiveKit e Docker.
- **Máquina de desenvolvimento:** Windows 11, Node 26, npm 11, git 2.56. O usuário vai instalar o **Docker Desktop**. Postgres, Redis e LiveKit rodam via `docker-compose.yml`, que é a fonte de verdade dos serviços em dev, testes e produção. Web e API rodam com Node direto no dev e em contêiner na produção.
- **Local do repositório:** `C:\dev\virtual-office`, fora do OneDrive. As worktrees dos agentes ficam em `C:\dev\virtual-office-worktrees\<agente>`.
- Navegadores alvo: Chrome e Edge recentes no desktop, com Firefox como secundário.
- Execução por equipe de agentes. Cada agente é dono de um módulo e não altera módulos de outros sem coordenação.

## 4. Fases (definidas pelo usuário)

| Fase                        | Conteúdo                                                                                                               | Saída verificável                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1. Fundação                 | Monorepo, arquitetura, schema do banco, contratos de API e de eventos, tipos compartilhados, agentes, plano de tarefas | `npm run build` e `npm test` passam; migration aplica; docs completos                   |
| 2. Desenvolvimento paralelo | Frontend, Motor virtual, Avatares, Backend, Multiplayer, Chat                                                          | Dois navegadores logados veem um ao outro andar e conversar no chat (teste E2E)         |
| 3. Comunicação              | Voz por proximidade, salas privadas, vídeo, compartilhamento de tela                                                   | Teste E2E com mídia falsa: o volume muda com a distância e a sala privada isola o áudio |
| 4. Expansão                 | Editor de mapas, administração (membros, convites, permissões)                                                         | O dono edita o mapa e convida um membro, que entra no escritório                        |
| 5. Integração e testes      | Suíte E2E completa, revisão de integração, correções                                                                   | Toda a suíte passa em ambiente limpo                                                    |
| 6. Publicação               | Docker de produção, CI, deploy                                                                                         | O alvo de deploy é decidido no início da fase                                           |

Testes rodam ao final de **cada** integração. A Fase 5 é a passada completa, não o primeiro teste.

## 5. Abordagens consideradas

**A. Monorepo com Next.js (web) + NestJS (API e tempo real) + LiveKit (mídia) — escolhida.**
É a stack pedida. Separa os responsáveis: a web cuida da interface e do motor, a API cuida de regras, persistência e autoridade sobre posições, e o LiveKit cuida da mídia. Custo: três serviços para rodar localmente, além de Postgres e Redis.

**B. Next.js full-stack (rotas de API + servidor customizado para Socket.IO).** Tem menos serviços, mas contraria o NestJS pedido. Um servidor customizado também tira o Next do modelo serverless, e o tempo real fica acoplado ao front. Descartada.

**C. WebRTC P2P em malha, sem LiveKit.** Não precisa de servidor de mídia, mas degrada acima de 5 ou 6 pessoas próximas, e compartilhar tela em malha pesa no cliente. Contraria o LiveKit pedido. Descartada.

**Voz por proximidade, sub-decisão:**

- _A1, só volume no cliente, uma sala LiveKit por escritório:_ é simples, mas um cliente modificado ouve tudo, o que quebra o anti-objetivo de privacidade.
- _A2, híbrido (escolhida):_ a área aberta é uma sala LiveKit com volume por distância no cliente e assinatura seletiva. Cada sala privada é uma **sala LiveKit separada**, e o token só é emitido pelo servidor a quem está dentro da zona e tem permissão. A privacidade é garantida pelo servidor, e a proximidade continua leve.

## 6. Arquitetura

```
apps/
  web/        Next.js (App Router) + React + Tailwind. Hospeda o Phaser.
  api/        NestJS: REST + gateway Socket.IO + emissão de tokens LiveKit.
packages/
  shared/     Tipos, schemas zod, nomes e payloads de eventos, constantes,
              matemática isométrica, pathfinding A*. Usado por web e api.
  db/         Schema Prisma, migrations, seed, cliente Prisma exportado.
  game/       Motor Phaser: cenas, render isométrico, câmera, input,
              movimento, colisão, profundidade. Sem React.
  avatar/     Catálogo de partes, templates de pixel, compositor de camadas
              que gera spritesheets em canvas (usado por game e pelo editor).
  ui/         (opcional) componentes React compartilhados.
assets/       Fontes de arte geradas e mapas-modelo em JSON.
```

Ferramentas: **npm workspaces + Turborepo** (evita instalar pnpm), TypeScript estrito, ESLint e Prettier, **Vitest** em todos os pacotes (Nest com SWC) e **Playwright** para E2E.

Portas locais: web `3000`, api `4000`, LiveKit `7880`, Postgres `5432`, Redis `6379`.

### 6.1 Responsabilidades por serviço

- **web:** páginas (login, cadastro, lista de escritórios, escritório, editor de avatar, admin, editor de mapa), estado do cliente, conexão Socket.IO, cliente LiveKit, montagem do Phaser via `dynamic(..., { ssr: false })`.
- **api:** autenticação, usuários, avatares, escritórios, membros, convites, mapas, zonas, chat e tokens de mídia. Também é a **autoridade de posição** dos jogadores e fonte da presença.
- **Postgres:** tudo que precisa sobreviver a um reinício.
- **Redis:** presença e posição em tempo real, adapter do Socket.IO (para escalar horizontalmente) e rate limiting.
- **LiveKit:** áudio, vídeo e tela.

## 7. Decisões por área

### 7.1 Autenticação (Backend)

- Cadastro e login com e-mail e senha. A senha é guardada com hash **argon2**.
- **Access token JWT** de 15 minutos, mantido em memória no cliente. **Refresh token** opaco, rotativo, em cookie `httpOnly` `SameSite=Lax`, com hash salvo no banco e revogável.
- O Socket.IO autentica no handshake (`auth.token` = access token). Quando o token expira, o socket é derrubado e o cliente reconecta com um token novo.
- CORS com credenciais, só para a origem da web.

### 7.2 Modelo de dados (Banco de dados)

`User` (com a aparência do avatar na coluna `avatar`, em JSON validado por zod), `Session` (refresh tokens), `Office`, `OfficeMember` (papéis `OWNER`, `ADMIN` e `MEMBER`), `Invite` (token, expiração, usos), `OfficeMap` (grade, pisos, paredes, móveis **e zonas** em JSON versionado; cada zona tem nome, lista de tiles e tipo `OPEN` ou `PRIVATE`, e o estado "trancada" é temporário e fica no Redis, não no banco), `ChatMessage` (canal `OFFICE`, `ZONE` ou `DM`, com índices por canal e data).
_Ajuste na implementação (Coordenador): `Avatar` e `Zone` não viraram tabelas. A aparência é 1:1 com o usuário, e as zonas mudam junto com o mapa, então são salvas na mesma versão do `OfficeMap`._
Cada cadastro cria um escritório pessoal com o mapa-modelo padrão. Assim, o login já leva a algo jogável antes de existir a administração.

### 7.3 Mapa e motor (Motor virtual)

- Grade de tiles isométrica com tile de **64×32 px** e mapa-modelo de cerca de **32×24 tiles**: recepção, área aberta com mesas, lounge e **duas salas de reunião privadas**.
- Movimento **por clique no piso**, como no Habbo, mais as setas para andar um tile por vez. O caminho é calculado por **A\* no pacote `shared`**, com o mesmo código no cliente e no servidor.
- Profundidade pela ordem `x + y` do tile, com móveis de múltiplos tiles ordenados pelo tile mais à frente. _Na implementação, o motor fatia o móvel por tile e ordena cada fatia pelo próprio tile: um avatar ao lado de uma mesa comprida fica atrás de uma ponta e na frente da outra, o que um tile só por móvel não permite._
- 4 direções de avatar (as diagonais isométricas), animação parado e andando com 4 frames, velocidade de 4 tiles por segundo.
- Câmera segue o próprio avatar, com zoom de 1x a 2x em inteiros (pixel art sem borrar).

### 7.4 Arte e avatares (Avatares)

- **Arte original gerada por código.** As partes do avatar são templates de pixel indexados por paleta, definidos em TypeScript. O compositor do pacote `avatar` empilha as camadas e aplica as cores, gerando um spritesheet em canvas por aparência. O Phaser carrega esse canvas como textura, e o editor React mostra o mesmo canvas. Assim há uma única fonte de verdade.
- Camadas, de baixo para cima: corpo (tom de pele), calça, sapato, camisa, cabelo e acessório (óculos ou chapéu). Paleta de cores por parte.
- Móveis e pisos também são gerados proceduralmente: mesas, cadeiras, sofá, plantas, monitores, estantes, paredes e pisos.
- Editor de avatar com abas (Corpo, Cabelo, Camisa, Calça, Sapatos, Acessórios), grade de peças, paleta e preview girando nas 4 direções. A estrutura lembra o Habbo, mas o visual é próprio.
- Catálogo inicial: no mínimo 6 cabelos, 8 camisas, 5 calças, 4 sapatos, 4 acessórios e 8 tons de pele.

### 7.5 Multiplayer

- O servidor é autoritativo. O cliente envia `player:move { to }`. O servidor roda o A\* sobre o mapa e as colisões, rejeita destinos inválidos, salva o estado do caminho no Redis e transmite `player:path { userId, path, startedAt }`. Cada cliente interpola a partir de `startedAt` com a mesma velocidade, então todos veem o mesmo trajeto. _Na implementação, o evento é `player:moved { userId, move }` (com `MoveState`), e o snapshot vem no ack de `office:join`; o catálogo fiel está em `docs/EVENTS.md`._
- Ao entrar, o servidor envia `office:snapshot` com o mapa, a versão e os jogadores com posições e aparências.
- Na reconexão, a presença fica numa janela de 30 segundos antes de transmitir `player:left`. O cliente reconecta com backoff e recebe um snapshot novo.
- Rate limit de movimento por socket e de chat por pessoa.
- O catálogo de eventos fica em `packages/shared/src/events.ts` e em `docs/EVENTS.md`. Nenhum evento é emitido fora desse catálogo.

### 7.6 Chat

- Canais: escritório (geral), zona (sala atual) e DM. O envio é por Socket.IO, e as mensagens são persistidas no Postgres.
- Ao entrar num canal, o cliente recebe as últimas 50 mensagens. O histórico anterior vem paginado via REST.
- O balão de fala aparece sobre o avatar por alguns segundos, como no Habbo, e a mensagem também entra no painel lateral.

### 7.7 Voz, vídeo e tela (Fase 3)

- `POST /media/token`: o servidor verifica se o usuário é membro e se está na zona. Só então emite o token LiveKit para `office:{id}:open` ou `office:{id}:zone:{zoneId}`.
- **Área aberta:** a assinatura é seletiva, só de quem está a até 8 tiles. O volume é 100% até 2 tiles e cai linearmente até 0% em 7 tiles. Câmeras de quem está a até 3 tiles aparecem como bolhas no topo da tela.
- **Sala privada:** ao entrar na zona, o cliente sai da sala aberta e entra na sala da zona, com áudio a volume pleno para todos ali. A interface vira uma grade de vídeo no estilo Meet, com destaque para quem fala, compartilhamento de tela em foco e lista de participantes.
- Controles: microfone, câmera, sair da sala e seleção de dispositivos. **Compartilhar tela só existe dentro de sala privada**; na área aberta o botão fica desabilitado. _(decisão do Claude)_
- **Zonas `OPEN`** (recepção, lounge) são só rótulo e canal de chat. Não alteram quem ouve quem: na área aberta vale apenas a distância. _(decisão do Claude)_
- **Zonas `PRIVATE`:** qualquer membro do escritório pode entrar, e o que se fala lá dentro só é ouvido lá dentro. Quem está dentro pode **trancar a sala** temporariamente, como fechar a porta de uma reunião. Com a sala trancada, o servidor recusa caminhos que entrem nela e recusa o token de mídia. A tranca se desfaz sozinha quando a sala esvazia. `OWNER` e `ADMIN` sempre podem entrar. _(decisão do Claude)_

### 7.8 Administração e editor de mapas (Fase 4)

- **Admin:** listar e remover membros, mudar papéis, criar e revogar convites com link, renomear o escritório. "Permissões" no MVP são os três papéis (`OWNER`, `ADMIN`, `MEMBER`). _(decisão do Claude)_
- **Editor de mapa:** modo de edição dentro do escritório (só `OWNER` e `ADMIN`) para pintar piso, colocar e remover paredes, posicionar, girar e remover móveis de um catálogo, e desenhar zonas. Salvar cria uma nova versão do `OfficeMap`, e os clientes conectados recebem `office:map-updated`.

## 8. Equipe de agentes e propriedade de arquivos

| #   | Agente (arquivo em `.claude/agents/`) | Skills do fullstack-dev-skills                  | Dono de                                                                                                                                                 |
| --- | ------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | Coordenador (`architect.md`)          | architecture-designer, feature-forge            | `packages/shared`, docs de contrato, integração, infraestrutura comum da API (`apps/api/src/{common,config,infra,testing}`, `app.module.ts`, `main.ts`) |
| 02  | Frontend (`frontend.md`)              | nextjs-developer, react-expert, typescript-pro  | `apps/web` (exceto pastas de outros agentes)                                                                                                            |
| 03  | Motor virtual (`game-engine.md`)      | game-developer, typescript-pro                  | `packages/game`                                                                                                                                         |
| 04  | Avatares (`avatars.md`)               | game-developer, react-expert                    | `packages/avatar`, `apps/web/src/features/avatar-editor`                                                                                                |
| 05  | Backend (`backend.md`)                | nestjs-expert, api-designer, fullstack-guardian | `apps/api/src/modules/{auth,users,offices}`                                                                                                             |
| 06  | Multiplayer (`multiplayer.md`)        | websocket-engineer, typescript-pro              | `apps/api/src/modules/realtime`, `apps/web/src/features/realtime`                                                                                       |
| 07  | Voz (`voice.md`)                      | websocket-engineer, typescript-pro              | `apps/api/src/modules/media`, `apps/web/src/features/voice`                                                                                             |
| 08  | Vídeo (`video.md`)                    | react-expert, typescript-pro                    | `apps/web/src/features/video`                                                                                                                           |
| 09  | Chat (`chat.md`)                      | nestjs-expert, websocket-engineer               | `apps/api/src/modules/chat`, `apps/web/src/features/chat`                                                                                               |
| 10  | Editor de mapas (`map-editor.md`)     | game-developer, react-expert                    | `apps/web/src/features/map-editor`, `apps/api/src/modules/maps` (`PUT /offices/:id/map`), modo de edição em `packages/game`                             |
| 11  | Administração (`admin.md`)            | nextjs-developer, api-designer                  | `apps/web/src/app/admin`, `apps/web/src/features/admin`, `apps/api/src/modules/{admin,invites}`                                                         |
| 12  | Banco de dados (`database.md`, novo)  | postgres-pro, sql-pro                           | `packages/db`                                                                                                                                           |
| 13  | QA (`qa.md`)                          | test-master, playwright-expert                  | `e2e/`, configs de teste                                                                                                                                |
| 14  | DevOps (`devops.md`)                  | devops-engineer, cloud-architect                | `docker-compose.yml`, `infra/`, CI                                                                                                                      |
| 15  | Documentação (`docs.md`, novo)        | code-documenter, code-reviewer                  | `docs/` (exceto contratos), README                                                                                                                      |
| —   | Mobile (`mobile.md`)                  | —                                               | Reservado, inativo no MVP                                                                                                                               |

**Regras de coordenação**

- Contratos (`packages/shared`, `docs/API.md`, `docs/EVENTS.md`) só mudam pelo Coordenador. Quem precisar de uma mudança pede por escrito em `docs/TASKS.md`.
- Cada agente trabalha em **worktree git própria**, numa branch `feat/<agente>-<tarefa>`. O Coordenador integra na `main` e roda a suíte inteira a cada merge.
- `docs/TASKS.md` é o registro central de tarefas, dependências, donos e status. Uma tarefa só vira "concluída" com o teste que a comprova citado.

## 9. O que fica para quem constrói

- Escolhas de biblioteca menores: gerenciador de estado no cliente (sugestão: Zustand), cliente HTTP, logger.
- Desenho exato dos templates de pixel e da paleta, desde que sigam §7.4.
- Layout exato do mapa-modelo, desde que tenha os ambientes de §7.3.
- Detalhes visuais do dashboard e dos menus, com Tailwind e identidade própria.

## 10. Questões em aberto

- ~~Ambiente local sem Docker~~ — resolvido: o usuário instala o Docker Desktop.
- ~~Repositório dentro do OneDrive~~ — resolvido: o repositório vai para `C:\dev\virtual-office`.
- **Alvo de deploy (Fase 6):** servidor e domínio, que o usuário escolhe. O resto está decidido: um servidor só, com Docker Compose e LiveKit próprio (`docs/DEPLOY.md`).
