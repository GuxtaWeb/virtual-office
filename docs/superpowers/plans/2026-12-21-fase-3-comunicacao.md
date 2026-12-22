# Fase 3 — Comunicação: Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quem está perto se ouve, com o volume caindo pela distância; quem entra numa sala privada faz uma reunião com voz, vídeo e tela que só quem está dentro ouve e vê.

**Architecture:** A API assina os tokens do LiveKit e vigia as salas: quem não está no lugar é tirado delas. No cliente, uma única conexão (`OfficeMediaProvider`, da Voz) segue a zona do avatar, troca de sala, assina quem está ao alcance e publica microfone, câmera e tela. O Vídeo só desenha o que essa conexão entrega, pela interface `OfficeMedia`, fixada antes do disparo.

**Tech Stack:** a mesma da Fase 1, mais `livekit-server-sdk` 2.21 (API) e `livekit-client` 2.26 (web), já instalados. Servidor LiveKit 1.14.1 no Docker.

**Spec:** `docs/PROJECT.md` §7.7 · contratos: `docs/API.md` (mídia), `docs/EVENTS.md` (`media:state`), `apps/web/src/features/voice/office-media.tsx`.

## Global Constraints

- Todas as das Fases 1 e 2 (TS 6.0.3, ESM, pt-BR na interface, arte original, LF, TDD, `npm test` sem Docker, sem dependências novas).
- Nenhum agente altera arquivos de outro. Pedidos vão para `docs/TASKS.md` → "Pedidos de mudança de contrato".
- Distâncias em tiles, sempre das constantes do `@vo/shared`: volume pleno até 2 (`VOICE_FULL_VOLUME_TILES`), silêncio em 7 (`VOICE_SILENT_TILES`), assinatura de voz até 8 (`VOICE_SUBSCRIBE_TILES`), câmera até 3 (`VIDEO_BUBBLE_TILES`).
- Zonas `OPEN` não mudam quem ouve quem. Compartilhar tela só existe em sala privada.
- **A privacidade da sala privada é garantida pelo servidor**, não pelo cliente (PROJECT §5 e §7.7).
- Microfone, câmera e tela começam desligados. Desligado quer dizer desligado: o navegador solta o dispositivo.

## O que foi medido no LiveKit antes de planejar

Com o servidor do `docker-compose.yml` e o Chromium do Playwright com mídia falsa:

1. Áudio e vídeo passam pelo Docker Desktop (porta UDP 7882): a conexão leva de 0,15 a 1,3 s, e a faixa chega em 0,3 s.
2. `canPublishSources` vale no servidor: publicar a tela sem permissão falha com "insufficient permissions".
3. **Tirar alguém da sala não basta.** `removeParticipant` desconecta, mas o token continua valendo, e a pessoa volta em 0,15 s. O `revokeTokenTs` é aceito e **não tem efeito** neste servidor.
4. **Token curto também não basta.** Assim que alguém entra, o LiveKit manda para ele outro token, válido por 10 min. O prazo do nosso só vale até a primeira conexão.
5. Um WebSocket comum em `/rtc?access_token=…&protocol=15` conta como participante: serve para testar a guarda sem navegador. `listRooms` ainda diz `numParticipants: 0` logo depois da entrada, então não use esse número para pular salas.
6. A mesma faixa local sobrevive a `room.disconnect(false)` e pode ser publicada na sala seguinte.
7. Uma página que não vem de um endereço local (por exemplo, inventada com `page.route`) não consegue falar com `localhost:7880`: o Chromium bloqueia. Teste a partir da web de verdade.

## Review Focus

1. **Quem saiu da sala privada e insiste em voltar com o token antigo** (cliente modificado). Não volta a ouvir a conversa. → teste do WP-VO-1 e E2E.
2. **Atravessar uma sala sem parar, ou entrar e sair depressa.** Termina na sala certa, com uma conexão só, e o microfone nunca fala na sala errada. → teste do WP-VO-2.
3. **Microfone negado, inexistente ou em uso, e LiveKit fora do ar.** Aviso claro em pt-BR; o mapa e o chat continuam. → teste do WP-VO-2.
4. **F5 dentro do escritório.** O navegador segura o som até um clique: aparece "Ativar som", e qualquer clique na página também libera. → teste do WP-VO-2.
5. **Sair da sala compartilhando a tela**, ou parar pela barra do próprio navegador. A transmissão acaba para todos, ninguém fica com um quadro congelado, e o botão volta ao normal. → testes do WP-VO-2 e do WP-VI.

---

## Pontos de integração (Coordenador, antes do disparo)

**API**
- `MediaModule` (vazio, já importa o `RealtimeModule`) está registrado no `AppModule`. O dono preenche.
- `LIVEKIT_ROOM_PREFIX` (`Env`, padrão `''`): começo do nome de toda sala do LiveKit. Dev, worktrees, E2E e testes de integração dividem um servidor e têm prefixos diferentes (`loadIntegrationEnv()` cria um por execução). **A guarda só mexe em salas com o próprio prefixo.**
- A web não tem mais `NEXT_PUBLIC_LIVEKIT_URL`: o endereço vem em `MediaTokenResponse.url`.

**Web** (`apps/web/src/features/voice/office-media.tsx`)
- `OfficeMediaProvider` e `useOfficeMedia(): OfficeMedia`, com `status`, `room`, `self`, `others`, `audioBlocked`, `resumeAudio`, `setMic`, `setCamera`, `setScreen`, `devices`, `selectedDevices` e `selectDevice`. `VideoFeed.attach(element)` mostra uma imagem e devolve a função que para. Falhas são `MediaError`, com a mensagem pronta em pt-BR.
- Testes de quem consome: `createFakeOfficeMedia`, `fakeVideoFeed` e `FakeOfficeMediaProvider`.
- A página do escritório já compõe, nesta ordem de empilhamento: `OfficeView`, `VideoStage`, `OfficeHud`, `MediaBar` (`components/media-bar.tsx`) com `VoiceControls` e `VideoControls`, e `ChatPanel`.
- Espaço reservado por quem cobre o mapa: 4,5 rem no topo (HUD), 5,5 rem embaixo (barra) e, com o chat aberto, 21,5 rem à direita. O chat aberto tem `data-chat-panel`, e a raiz da página é `group/office`: `group-has-[[data-chat-panel]]/office:right-86`.
- Só a Voz chama `session.setMediaState`: um escritor só para `media:state`.

**Nomes que o E2E procura** (não mude sem avisar o QA)

| Onde                 | Nome                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Barra, Voz           | botões "Ligar microfone" / "Desligar microfone", "Ativar som", "Dispositivos"                                                              |
| Barra, Vídeo         | botões "Ligar câmera" / "Desligar câmera", "Compartilhar tela" / "Parar de compartilhar", "Sair da sala"                                   |
| Som                  | um `<audio data-voice-user="{userId}">` no DOM por voz assinada; o volume da proximidade está em `audio.volume`                            |
| Área aberta          | região "Câmeras por perto"                                                                                                                 |
| Sala privada         | região "Reunião em {nome da sala}", com "Ver o mapa" e, no mapa, "Ver a reunião"                                                           |
| Cada pessoa, em vídeo | `<figure>` com o nome acessível "Câmera de {nome}", "{nome}, câmera desligada" ou "Tela de {nome}"; na própria, "Sua câmera" e "Sua tela" |

---

## Pacotes de trabalho

### WP-VO-1 · Token e guarda (`apps/api/src/modules/media`) — F3-VO-01

**Arquivos:** `media.controller.ts`, `media.service.ts` (token), `room-names.ts`, `room-epochs.ts` (Redis), `livekit-admin.ts` (única parte que fala com o `RoomServiceClient`), `media-guard.ts` (varredura), `media.module.ts`, `README.md` e os testes.

**Interfaces**
- Consome: `OfficeAccessService.requireRole`, `OfficeMapService.getCurrent`, `PresenceReader`, `RedisService`, `ENV`, `mediaTokenInputSchema`, `mediaRoomName`.
- Produz:

```ts
interface MediaRoomRef { officeId: string; room: MediaRoom; epoch: number }
// `${prefix}${mediaRoomName(officeId, room)}`, mais `#${epoch}` quando epoch > 0
function liveKitRoomName(prefix: string, ref: MediaRoomRef): string;
function parseLiveKitRoomName(prefix: string, name: string): MediaRoomRef | null;
```

**Token** — `POST /media/token`, 200, `Cache-Control: no-store`:
- [ ] Não é membro → 404 `NOT_FOUND`.
- [ ] `open`: precisa estar no escritório agora (`getPlayer`), senão 409 `NOT_IN_OFFICE`. Sem isso, um membro ouviria a área aberta sem aparecer para ninguém.
- [ ] `zone`: zona inexistente ou de fora dela → 409 `NOT_IN_ZONE`; zona `OPEN` → 403 `FORBIDDEN` (a mesma regra do `zone:lock`).
- [ ] `identity` = `userId`. Permissões: entrar só nesta sala, publicar e assinar, `canPublishData: false`, e `canPublishSources` com microfone e câmera; em sala privada, também tela e som da tela. Validade de 60 s.
- [ ] `roomName` da resposta é o nome completo no LiveKit, com o prefixo e a época atual.

**Guarda** — a cada 1 s, em todas as salas com o próprio prefixo (`listRooms`, para valer também depois de reiniciar a API):
- [ ] Sala com época anterior à atual → `deleteRoom`.
- [ ] Pode estar: na sala aberta, quem está presente no escritório; na privada, quem está na zona. Lê os participantes **antes** da presença, para não confundir quem acabou de entrar.
- [ ] Fora do lugar em duas varreduras seguidas → `removeParticipant`. A primeira é tolerância: o cliente honesto já está trocando de sala.
- [ ] O mesmo `userId` de volta à mesma sala, ainda fora do lugar, depois de removido → a sala troca de nome: a época sobe no Redis (`mediaepoch:{officeId}`, campo `open` ou o id da zona, sem prazo; só sobe se ainda for a que a guarda leu) e a sala antiga é apagada. Quem está no lugar pede outro token e volta em menos de 1 s; o token antigo aponta para uma sala vazia. Se a guarda vir a pessoa no lugar certo, esquece a remoção.
- [ ] Falha ao ler a presença → não tira ninguém. LiveKit fora do ar → registra a primeira falha, não uma por segundo (como na varredura do `RealtimeService`). Uma varredura por vez; o timer não segura o processo.

**Testes:** unitários com `LiveKitAdmin` e `PresenceReader` falsos e relógio controlado, um por linha acima; `media.int.test.ts` com LiveKit, Postgres e Redis reais: o servidor aceita o token (`GET /rtc/validate?access_token=…` → 200), um participante por WebSocket (item 5 das medições) é tirado quando sai da zona, e o token antigo não alcança a sala nova.

### WP-VO-2 · Conexão, proximidade e microfone (`apps/web/src/features/voice`) — F3-VO-02

**Arquivos:** `proximity.ts` (regras puras), `office-media-store.ts` (`OfficeMediaStore`, sem React, como a `OfficeSessionStore`), `livekit-connection.ts` (única parte que importa `livekit-client`, com `import()` na primeira conexão), `media-devices.ts`, `office-media-provider.tsx`, `voice-controls.tsx`, `device-menu.tsx`, `README.md` e os testes.

**Interfaces**
- Consome: `useOfficeSession()` (`status`, `snapshot`, `players`, `selfUserId`, `selfZoneId`, `serverNow`, `setMediaState`), `api` de `lib/api.ts`, `sampleMove`, `tileDistance`.
- Produz: `OfficeMedia` (contrato) e

```ts
/** 1 até 2 tiles, 0 a partir de 7, em linha reta no meio. */
function voiceVolume(distance: number): number;
```

**Regras**
- [ ] **Qual sala:** com a sessão em `joined` ou `reconnecting`, a sala da zona `PRIVATE` onde o avatar está; senão, a aberta. Em `replaced`, `error` ou ao sair da página: desconecta e solta os dispositivos.
- [ ] **Troca:** primeiro sai da sala antiga, e só depois pede o token, conecta e volta a publicar o que estava ligado (a mesma faixa, sem pedir permissão de novo). Mudou de ideia no meio: vale o último destino, com uma conexão só. A tela não acompanha a troca: para.
- [ ] **Falhas:** `NOT_IN_ZONE` ou `NOT_IN_OFFICE` (relógios desencontrados na porta) → tenta de novo em 300 ms, enquanto a zona for a mesma. Outra falha → `unavailable` e nova tentativa em 1, 2, 4, 8 e depois a cada 10 s. Desconexão que o cliente não pediu → token novo, mesma regra. Outra conexão com a mesma conta (`DUPLICATE_IDENTITY`) → espera 10 s, para duas abas não ficarem se derrubando.
- [ ] **Área aberta:** `autoSubscribe: false`. A cada 100 ms, com a posição contínua (`sampleMove` e `serverNow()`): voz assinada até 8 tiles e solta depois de 9; câmera assinada até 3 e solta depois de 4 (a folga evita piscar na borda); volume por `voiceVolume`.
- [ ] **Sala privada:** assina tudo, com volume 1.
- [ ] **Som:** um `<audio data-voice-user>` por voz (e pelo som da tela, na sala privada), tirado do DOM quando a assinatura acaba. `audioBlocked` acompanha o LiveKit; o primeiro clique ou tecla na página também libera.
- [ ] **Microfone:** desligar solta o dispositivo. Erros do navegador viram `MediaError` com o que fazer ("Libere o microfone no cadeado da barra de endereço.").
- [ ] **`media:state`:** envia quando `self` muda, um envio por vez, valendo o último; depois de reconectar, reenvia se o servidor estiver diferente.
- [ ] **Dispositivos:** lista e escolha de microfone, alto-falante e câmera, guardada no `localStorage`; se o escolhido sumir, volta para o padrão.
- [ ] **`VoiceControls`:** botão do microfone (`aria-pressed`, e um contorno quando a pessoa está sendo ouvida), "Ativar som", aviso de voz indisponível (`role="status"`), erro do microfone (`role="alert"`, com fechar) e o menu "Dispositivos".

**Testes:** `proximity` (0, 2, 4,5, 7 e 8 tiles; folga na ida e na volta), a store com uma conexão falsa (cada regra acima, com os itens 2 a 5 do Review Focus) e os controles com Testing Library.

### WP-VI · Câmeras, reunião e tela (`apps/web/src/features/video`) — F3-VI-01

**Arquivos:** `video-stage.tsx`, `camera-bubbles.tsx`, `meeting.tsx`, `video-tile.tsx`, `video-controls.tsx`, `grid-layout.ts` e `leave-room.ts` (puros), `README.md` e os testes.

**Interfaces**
- Consome: `useOfficeMedia()`, `useOfficeSession()` (`players`, `snapshot`, `selfZoneId`, `selfUserId`, `move`), `renderAvatarPreview` do `@vo/avatar`.
- Produz: `VideoStage`, `VideoControls` e

```ts
/** Colunas e tamanho das telas 16:9 que mais preenchem a área, para `count` pessoas. */
function gridLayout(count: number, width: number, height: number, gap: number): { columns: number; tileWidth: number; tileHeight: number };
/** O tile livre mais perto fora da sala, seguindo o caminho a pé; `null` se não houver. */
function tileOutsideRoom(map: OfficeMapData, zoneId: string, from: TilePos): TilePos | null;
```

**Regras**
- [ ] **Área aberta:** quem está em `others` com `camera` (a Voz já filtra por distância) e a própria câmera, se ligada, aparecem em bolhas redondas no topo, com o nome e um contorno em quem fala. Sem nenhuma câmera, nada aparece. No máximo 6, e "+N" para o resto. As bolhas não roubam o clique do mapa em volta.
- [ ] **Sala privada, reunião:** abre sozinha quando há outra pessoa na sala; sozinho, o mapa fica à vista e a reunião abre quando alguém chega. "Ver o mapa" e "Ver a reunião" trocam, e a escolha da pessoa vale até ela sair da sala. No mapa, todos da sala aparecem em bolhas, com ou sem câmera.
- [ ] **Grade:** uma tela 16:9 por pessoa, no tamanho que mais preenche a área (`gridLayout`), com nome, microfone desligado indicado e contorno em quem fala. Sem câmera, aparece o avatar em pixel art da pessoa. A própria imagem é espelhada; a tela compartilhada, não.
- [ ] **Tela em foco:** a mais recente ocupa o centro, com as pessoas numa faixa ao lado e o botão "Tela cheia". Com mais de uma tela, clicar numa a põe em foco. Acabou a transmissão: volta para a grade.
- [ ] **Participantes:** botão "Participantes (N)" abre a lista com nome, microfone, câmera e tela de cada um.
- [ ] **Teclado:** com a reunião à vista, setas e WASD não andam (o avatar sairia da sala sem ninguém ver). Escute na fase de captura e deixe passar o que é digitado em campos.
- [ ] **`VideoControls`:** câmera; tela, desabilitada fora de sala privada, com o motivo no `title`; e, em sala privada, "Sair da sala", que anda até `tileOutsideRoom`. Erros em `role="alert"`, com fechar; `cancelled` não mostra nada.

**Testes:** puros (`gridLayout` para 1, 2, 5 e 12 pessoas; `tileOutsideRoom` nas duas salas do mapa padrão) e componentes com a mídia e a sessão falsas (cada regra acima).

### WP-QA · E2E (`e2e/`) — F3-QA-01 (Coordenador)

Com a API, o LiveKit e a mídia falsa do Chromium:
- [ ] Bruno liga o microfone: Ana recebe som de verdade (sinal medido no `<audio>`), a 100% ao lado, 50% a 4,5 tiles, e nada longe.
- [ ] Bruno numa sala privada: Ana, fora, não o ouve nem consegue token; dentro, ouve a 100%.
- [ ] Sala trancada: Ana não entra, nem no mapa nem na conversa.
- [ ] Quem saiu da sala e insiste com o token antigo não volta a ouvir.
- [ ] Câmera: bolha ao lado, some longe, e vira grade na sala privada. Tela: aparece em foco para o outro e some quando quem mostra sai da sala.

## Ordem e integração

1. Coordenador: contratos e pontos de integração, commit na `main`, worktrees `voice` e `video` a partir dele.
2. Em paralelo: a Voz faz WP-VO-1 e depois WP-VO-2; o Vídeo faz WP-VI contra a mídia falsa; o Coordenador escreve o E2E.
3. Integração na ordem Voz, Vídeo, E2E. A cada merge: build, testes unitários e de integração, typecheck, lint e `@smoke`.
4. Uso real com duas pessoas no navegador, antes de fechar a fase. Correções com teste.
