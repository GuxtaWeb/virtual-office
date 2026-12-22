# modules/media

- **Dono:** agente Voz (`voice`).
- **Fase:** 3, tarefa F3-VO-01. Plano: `docs/superpowers/plans/2026-12-21-fase-3-comunicacao.md` (WP-VO-1).

Voz, vídeo e tela com LiveKit (PROJECT.md §7.7): `POST /api/media/token` e a guarda que tira das salas do LiveKit quem saiu do lugar. A tranca de sala privada é do Multiplayer.

| Arquivo               | O que faz                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| `media.controller.ts` | `POST /media/token` (docs/API.md, "Mídia"): 200, `Cache-Control: no-store`                                      |
| `media.service.ts`    | quem recebe token e o que ele permite: 60 s, uma sala só, tela só em sala privada                               |
| `room-names.ts`       | nome da sala no LiveKit: `LIVEKIT_ROOM_PREFIX` + `mediaRoomName` + `#época`, ida e volta                        |
| `room-epochs.ts`      | `RoomEpochs` (Redis `mediaepoch:{officeId}`, campo `open` ou o id da zona): quantas vezes a sala trocou de nome |
| `livekit-admin.ts`    | `LiveKitAdmin`: a única parte que fala com o `RoomServiceClient`                                                |
| `media-guard.ts`      | `MediaGuard`: a varredura das salas                                                                             |

## A guarda

Tirar alguém de uma sala do LiveKit não invalida o token: a pessoa volta em 0,15 s, o `revokeTokenTs` não tem efeito neste servidor, e quem entra recebe do LiveKit outro token de 10 min. A proteção é o nome da sala.

- Em média a cada segundo (intervalo sorteado entre 0,5 e 1,5 s, contado do fim da varredura anterior), a guarda revê todas as salas com o prefixo do ambiente. A lista vem do próprio LiveKit, então nada se perde quando a API reinicia.
- **Quem pode estar:** na aberta, quem está no escritório; na privada, quem está na zona. Os participantes são lidos antes da presença, para que ninguém que acabou de chegar pareça estar fora.
- **Fora do lugar em duas varreduras seguidas:** a pessoa é tirada. A primeira é tolerância.
- **Voltou à mesma sala, ainda fora do lugar:** a época sobe e a sala é apagada. Quem está no lugar pede outro token e segue na sala de nome novo; o token antigo só abre um nome que a guarda apaga. A remoção é lembrada por 15 min, mais que o prazo de qualquer token, ou até a pessoa ser vista no lugar certo.
- **Falhas:** sem conseguir ler a presença, ninguém é tirado. Só a primeira falha de cada queda vai para o log.

Com várias instâncias da API, cada uma varre por conta própria. A época só sobe se ainda for a que a guarda leu (script Lua), então uma insistência causa uma troca só.

## Testes

- `npm test -w @vo/api`: regras do token e da guarda, com LiveKit e presença falsos e tempo controlado.
- `npm run test:integration -w @vo/api`: `room-epochs.int.test.ts` (Redis) e `media.int.test.ts` (LiveKit, Postgres e Redis reais, com pessoas andando pelo Socket.IO e entrando nas salas por WebSocket).
