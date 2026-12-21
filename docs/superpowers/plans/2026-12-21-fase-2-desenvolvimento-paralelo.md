# Fase 2 — Desenvolvimento paralelo: Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dois navegadores logados entram no mesmo escritório, se veem andar em pixel art isométrico, personalizam o avatar e conversam no chat, com tudo persistido.

**Architecture:** Seis agentes trabalham ao mesmo tempo, cada um na sua worktree (`C:\dev\virtual-office-worktrees\<agente>`, branch `feat/<agente>-fase2`) e só nos seus diretórios. Eles se encaixam por contratos fixados pelo Coordenador antes do disparo: `@vo/shared`, `docs/API.md`, `docs/EVENTS.md` e os **pontos de integração** abaixo (módulos Nest já registrados, barramento de eventos de domínio e componentes React com stubs). O Coordenador integra uma branch por vez e roda a suíte inteira a cada merge.

**Tech Stack:** a mesma da Fase 1 (ver o plano da Fase 1, Global Constraints).

**Spec:** `docs/PROJECT.md` · contratos: `docs/API.md`, `docs/EVENTS.md`, `packages/shared/src/**`.

## Global Constraints

- Todas as da Fase 1 (TS 6.0.3, ESM, Prisma 7.10.1, Phaser 3.90, pt-BR na UI, arte original, LF, scripts portáveis).
- Nenhum agente altera `packages/shared`, `packages/db`, `package.json`/`package-lock.json` da raiz, nem arquivos de outro agente. Pedidos vão para `docs/TASKS.md` → "Pedidos de mudança de contrato".
- Sem dependências novas sem o Coordenador.
- `npm test` continua rodando sem Docker. Testes que precisam de Postgres e Redis reais ficam em `*.int.test.ts` (`npm run test:integration`).
- Uma rota nova parte sempre de `nextAnchor` e é montada com `composeMove` (EVENTS.md).
- **Servidor autoritativo:** o cliente nunca decide posição de ninguém, nem a própria. Ele pode prever o próprio caminho para responder na hora, mas adota o `MoveState` que o servidor devolver.

## Review Focus

1. **Duas abas da mesma conta no mesmo escritório.** Só um avatar aparece. A aba antiga recebe `session:replaced` e mostra o aviso "Você abriu este escritório em outra aba". → teste do Multiplayer.
2. **Queda de rede de 5 s.** O avatar continua no lugar, marcado como desconectado. O cliente reconecta sozinho e recebe snapshot novo, sem duplicar nada. → teste do Multiplayer (servidor) e E2E (QA).
3. **Refresh token usado duas vezes** (roubo). A família inteira é revogada e as duas sessões caem no login. → teste do Backend.
4. **Chat com HTML ou script** (`<img onerror=…>`). Aparece como texto literal no painel e no balão, nunca interpretado. → teste do Chat (web) e E2E.
5. **Clique em tile inalcançável ou em parede.** Nada quebra, o avatar não se mexe, e no máximo aparece uma indicação discreta. → teste do Multiplayer (ack `PATH_NOT_FOUND`) e do Motor (sem erro no clique).

---

## Pontos de integração (Coordenador, antes do disparo)

**API** (feito: commit f3054e5)
- `AppModule.forRoot(env)` já importa `AuthModule`, `UsersModule`, `OfficesModule`, `RealtimeModule` e `ChatModule`. Cada um existe como `@Module({})` vazio no arquivo `<nome>.module.ts` da sua pasta. O dono preenche o próprio módulo e não mexe no `app.module.ts`.
- `RealtimeModule` exporta `PresenceReader`, hoje apontando para o provisório `EmptyPresenceReader`. O Multiplayer troca pelo `PresenceService`, e o Chat importa o `RealtimeModule` para injetar.
- Testes de integração usam `loadIntegrationEnv()` (`src/testing/integration-env.ts`): sempre `DATABASE_URL_TEST` e `REDIS_URL_TEST`. Cada agente recebe o próprio banco (`virtual_office_test_be`, `_mp`, `_ch`, já migrados) e o próprio índice do Redis.
- `common/events/domain-events.ts`: `DomainEvents` (global no `CoreModule`), um barramento tipado em memória com `emit(event, payload): Promise<void>` (espera os assinantes; falha de um não afeta os outros) e `on(event, handler): () => void`. Eventos:
  - `user.profile-updated` `{ userId; displayName; avatar }`. O Backend publica; o Multiplayer atualiza a presença e emite `player:updated`.
  - `office.member-removed` `{ officeId; userId }` (Fase 4). O Multiplayer derruba o jogador.
  - `office.map-updated` `{ officeId; mapVersion }` (Fase 4). O Multiplayer recarrega o mapa e emite `office:map-updated`.

**Web** (feito: commit `feat(web): pontos de integração da fase 2`)
- A página `apps/web/src/app/offices/[officeId]/page.tsx` (Frontend) compõe:
  ```tsx
  <RequireSession>                                {/* Frontend: sem sessão → /login?next= */}
    <OfficeSessionProvider officeId={officeId}>  {/* features/realtime */}
      <OfficeView />                              {/* features/office: canvas em tela cheia */}
      <OfficeHud />                               {/* Frontend: barra superior, status, sair */}
      <ChatPanel />                               {/* features/chat: painel lateral */}
    </OfficeSessionProvider>
  </RequireSession>
  ```
- `features/realtime/index.ts` exporta `OfficeSessionProvider({ officeId, children })` e `useOfficeSession(): OfficeSession`:
  ```ts
  interface OfficeSession {
    status: 'connecting' | 'joined' | 'reconnecting' | 'replaced' | 'error';
    error: ApiError | null;
    snapshot: OfficeSnapshot | null;               // último snapshot (mapa, escritório)
    players: ReadonlyMap<string, PlayerState>;     // estado vivo
    selfUserId: string | null;
    selfZoneId: string | null;                     // zona onde o próprio avatar está agora (muda a cada tile)
    lockedZoneIds: ReadonlySet<string>;
    serverNow(): number;                           // Date.now() + offset
    move(to: TilePos): Promise<MoveState>;         // rejeita com ApiError (PATH_NOT_FOUND, ZONE_LOCKED)
    setZoneLock(zoneId: string, locked: boolean): Promise<void>; // rejeita com ApiError (NOT_IN_ZONE, FORBIDDEN)
    setMediaState(state: MediaState): Promise<void>; // microfone, câmera e tela (a Voz e o Vídeo chamam na Fase 3)
    socket: OfficeSocket | null;
    on<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]): () => void;
  }
  ```
- `features/office/index.ts` exporta `OfficeView()`.
- `features/chat/index.ts` exporta `ChatPanel()`.
- O Coordenador cria stubs que já compilam com esses nomes e tipos. Cada dono substitui o seu.
- Para testes de quem consome a sessão: `createFakeOfficeSession(overrides)` e `FakeOfficeSessionProvider` (`features/realtime/testing.tsx`). O Multiplayer mantém os dois funcionando.
- A demonstração local, sem servidor e sem login, fica em `/demo` (`features/office/demo-office*`): é o alvo do @smoke e do link da página inicial, e continua funcionando na Fase 2.
- `ERROR_HTTP_STATUS` (código → status HTTP) e `AckData<E>` (dados do ack de cada evento) estão no `@vo/shared`.
- A rota `apps/web/src/app/avatar/page.tsx` pertence ao agente Avatares.

---

## Pacotes de trabalho

### WP-BE · Backend (`apps/api/src/modules/{auth,users,offices}`) — F2-BE-01..03
- **Auth:**
  - `POST /auth/register` cria `User` (avatar `randomAvatar()`), o escritório pessoal "Escritório de {displayName}" com `createDefaultOfficeMap()` (`OfficeMap` v1, OWNER) e a `Session`, numa transação.
  - `login`.
  - `refresh` com rotação. A reapresentação de um token já rotacionado revoga a família.
  - `logout`.
  - Cookie `vo_refresh` conforme o API.md.
  - Limite de login (`RATE_LIMITS.login`) por IP + e-mail, no Redis.
- **Users:**
  - `GET/PATCH /me`.
  - `PUT /me/avatar`, que valida, salva e publica `user.profile-updated`.
  - Exporta `UsersService.toDto(user)`.
- **Offices:**
  - `GET /offices` (com `role` e `memberCount`).
  - `POST /offices`.
  - `GET /offices/:id` (detalhe com mapa, via `OfficeMapService`).
- **Testes unitários** (Prisma e Redis mockados): hash nunca exposto; e-mail duplicado → `EMAIL_TAKEN`; senha errada → `INVALID_CREDENTIALS` com a mesma mensagem de e-mail inexistente; rotação; reuso revoga a família (Review Focus 3); cookie `httpOnly`; quem não é membro → 404.
- **Testes de integração** (`*.int.test.ts`, banco real): register → login → refresh → `/me` → `/offices` → `/offices/:id`.

### WP-MP · Multiplayer (`apps/api/src/modules/realtime`, `apps/web/src/features/{realtime,office}`) — F2-MP-01..03
- **Servidor:**
  - `PresenceService` (Redis, chaves do EVENTS.md) implementa `PresenceReader`.
  - `RealtimeGateway` trata `office:join` (membro? lotado?), monta o snapshot, mantém um socket por usuário por escritório e emite `session:replaced`. Se o socket já está em outro escritório, faz antes o `office:leave` dele.
  - Também trata `office:leave` e `player:move` (valida, monta a grade com as zonas trancadas exceto a atual, faz `findPath` a partir de `nextAnchor`, usa `composeMove`, recusa com `PATH_NOT_FOUND` rota com mais de `MAX_PATH_TILES` passos, sem cortar, respeita `RATE_LIMITS.move`, e transmite `player:moved`).
  - No disconnect: `player:presence false`, tolerância de 30 s e depois `player:left`.
  - **Sem piscar na troca de token:** o `AppIoAdapter` fecha o transporte quando o access token vence (a cada 15 min) e o cliente reconecta na hora. `player:presence false` só sai depois de 3 s sem reconectar. O cliente renova o token cerca de 1 min antes de vencer, para que a reconexão já use um token válido.
  - Assina `user.profile-updated` → `player:updated`.
  - **Tranca de sala** (movida da Fase 3 para cá, porque decide por onde se anda). `ZoneLockService` usa o Redis `zonelock:{officeId}` (zoneId → userId).
    - `zone:lock` só vale para zona `PRIVATE`, e só para quem está dentro dela agora (`NOT_IN_ZONE`; zona `OPEN` → `FORBIDDEN`).
    - Com a sala trancada, ninguém entra: a rota é calculada sem os tiles dela, exceto para quem já está dentro e para OWNER/ADMIN. Destino dentro da sala trancada → `ZONE_LOCKED`; destino fora dela → a rota contorna a sala.
    - A tranca cai sozinha quando a sala esvazia: na chegada de um movimento, no `office:leave` e no fim da tolerância de reconexão.
    - Toda mudança emite `zone:locked`, e o snapshot traz `lockedZoneIds`.
  - `media:state`: valida, grava em `PlayerState.media` no Redis e emite `player:media`. A Voz e o Vídeo usam na Fase 3 (EVENTS.md §12).
- **Cliente:**
  - `OfficeSessionProvider`/`useOfficeSession` com reconexão, refresh do token em `UNAUTHORIZED`, offset de relógio, `selfZoneId` (calculado com `currentTile` + `createZoneLookup`), `setZoneLock` e `setMediaState`.
  - `OfficeView` cria o `OfficeGame`, sincroniza os jogadores (`renderAvatarSheet`), manda o clique no tile para `move` e mostra balão em `chat:message` dos canais `OFFICE` e `ZONE`.
- **Testes:** gateway com Socket.IO real e presença em memória (fake do Redis); dois clientes se veem; rota inválida → `PATH_NOT_FOUND`; mudar de rota no meio mantém continuidade; segunda aba → `session:replaced` (Review Focus 1); reconexão dentro de 30 s não gera `player:left` (Review Focus 2); tranca: MEMBER de fora recebe `ZONE_LOCKED` ao tentar entrar, ADMIN entra, e a tranca cai quando o último sai; provider com socket falso.

### WP-GE · Motor virtual (`packages/game`) — F2-GE-01
- Renderer isométrico real no lugar do stub, mantendo a interface `OfficeGame`:
  - pisos com textura procedural por `FloorKind`;
  - paredes com altura, o vidro translúcido e as paredes da frente com transparência quando o avatar passa atrás;
  - móveis procedurais para todos os `FURNITURE_KINDS`, nas 4 rotações;
  - profundidade correta com móveis de vários tiles;
  - câmera seguindo o próprio avatar, zoom inteiro de 1x a 2x (roda do mouse; PROJECT §7.3), setas e WASD andando 1 tile (via `onTileClick` do tile vizinho);
  - destaque do tile sob o mouse;
  - nome sobre o avatar e balões de fala (`showSpeech`, 5 s, texto como texto);
  - avatar desconectado semitransparente;
  - animação de caminhada com os frames 1–4 e o frame 0 parado.
- Toda a arte é gerada por código. Nenhum asset de terceiros.
- **Testes:** módulos puros (geração de textura em buffer, ordem de desenho, hit test do tile) no Vitest; o clique em parede não lança erro (Review Focus 5).

### WP-AV · Avatares (`packages/avatar`, `apps/web/src/features/avatar-editor`, `apps/web/src/app/avatar`) — F2-AV-01..02
- Compositor de pixel art final no lugar da silhueta, com a mesma API (`composeAvatarSheet`, `renderAvatarSheet`, `renderAvatarPreview`):
  - todas as combinações de `AVATAR_STYLES` e paletas;
  - 4 direções (NE e NW mostram as costas);
  - ciclo de caminhada de 4 frames;
  - contorno escuro de 1 px estilo pixel art;
  - sombra no chão.
- Editor em `/avatar`:
  - abas Corpo, Cabelo, Camisa, Calça, Sapatos e Acessórios, com a grade de peças e a paleta da camada;
  - preview grande girando nas 4 direções (botões ⟲ ⟳) e animação de caminhada;
  - "Salvar" via `PUT /me/avatar` e "Aleatório".
- **Testes:**
  - para cada estilo, o compositor gera frames diferentes do estilo `none` ou do vizinho;
  - todos os 20 frames têm pixels opacos;
  - o editor salva o payload validado por `avatarAppearanceSchema` (Testing Library com `api` mockado).

### WP-FE · Frontend (`apps/web/src/app` exceto `avatar/`, `apps/web/src/components`, `apps/web/src/lib`) — F2-FE-01
- Telas reais de login e cadastro, com validação pelos schemas de `@vo/shared` e as mensagens de erro da API em pt-BR.
- Sessão: `bootstrap` no carregamento, refresh automático e logout. Rotas protegidas redirecionam para `/login?next=`.
- `/offices`: lista com papel e botão "Entrar", além de "Criar escritório".
- Layout e identidade visual próprios.
- `OfficeHud`: nome do escritório, status da conexão, zona atual, botão "Trancar sala"/"Destrancar" quando `selfZoneId` é uma zona `PRIVATE` (via `setZoneLock`), link para `/avatar` e botão sair.
- A página do escritório compõe os pontos de integração.
- **Testes:** formulários (Testing Library): erro de campo, `EMAIL_TAKEN` e `INVALID_CREDENTIALS` aparecem em pt-BR; redirecionamento sem sessão; `/offices` renderiza a lista vinda da API mockada.

### WP-CH · Chat (`apps/api/src/modules/chat`, `apps/web/src/features/chat`) — F2-CH-01..02
- **Servidor:**
  - `chat:send` (precisa ter entrado no escritório; valida `chatSendInputSchema`; `RATE_LIMITS.chat`).
  - Em `ZONE`, usa a zona atual via `PresenceReader.getCurrentZoneId` (`NOT_IN_ZONE` se não houver) e entrega a quem está nela (`listUsersInZone` → `RealtimeEmitter.toUsers`).
  - Em `DM`, o destinatário precisa ser membro; entrega aos dois (`toUsers`) e grava `dmKey`.
  - Em `OFFICE`, entrega para `toOffice`.
  - Persiste tudo e responde ao ack com o `ChatMessageDto`.
  - `GET /offices/:id/messages` conforme o API.md.
- **Cliente:**
  - `ChatPanel` com as abas Geral, Sala (com o nome da zona atual, desabilitada fora de zona) e Privado (lista de pessoas presentes → conversa).
  - Ao abrir uma conversa, carrega o histórico via REST; recebe mensagens ao vivo por `useOfficeSession().on('chat:message')`.
  - Contador de não lidas e Enter para enviar.
  - Texto sempre como texto (Review Focus 4).
- **Testes:** service com Prisma mockado e `PresenceReader` falso (ZONE fora de zona → `NOT_IN_ZONE`; DM para quem não é membro → `NOT_FOUND`; rate limit); painel com socket falso.

### WP-QA · QA (`e2e/`) — F2-QA-01 (depois da integração)
- E2E com API (`E2E_WITH_API=1`, precisa de Docker):
  - cadastro → escritório pessoal → editar avatar → avatar novo no jogo;
  - Ana e Bruno (seed) no Escritório Demo, em dois contextos de navegador: os dois se veem; Ana clica num tile e Bruno vê Ana andar; mensagem no Geral aparece para os dois (painel e balão);
  - DM;
  - queda de rede (`context.setOffline`) e volta.

## Ordem e integração
1. Coordenador: pontos de integração (acima), commit em `main` e criação das worktrees a partir dele.
2. Disparo paralelo em duas ondas, por causa do disco (9 GB livres; cada worktree com `node_modules` ocupa cerca de 1,2 GB):
   - onda 1: MP, GE, BE e FE (MP, o caminho crítico, começa já; BE e FE reaproveitam as worktrees da Fase 1);
   - onda 2: AV, com instalação própria (o disco voltou a 8 GB livres), e CH, que assumiu a pasta do Backend depois da integração (`git worktree move` + `npm ci` do cache: as junções de `node_modules/@vo` guardam o caminho absoluto da worktree).
3. Integração em `main` na ordem em que as branches ficarem prontas, de preferência GE → AV → BE → MP → CH → FE. A cada merge: `npm run build`, `npm test`, `npm run typecheck`, `npm run lint` e o E2E @smoke.
4. QA (precisa de Docker): E2E completo. Correções voltam ao dono.
