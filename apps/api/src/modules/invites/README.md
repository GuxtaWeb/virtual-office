# modules/invites

- **Dono:** agente Administração (`admin`).
- **Fase:** 4, tarefa F4-AD-01.

Convites por link (docs/API.md §2.1, rotas 16 a 20, e §2.2 "Administração").

| Rota                                        | Quem             | Resposta               | Erros                   |
| ------------------------------------------- | ---------------- | ---------------------- | ----------------------- |
| `POST /api/offices/:id/invites`             | `OWNER`, `ADMIN` | 201 `InviteDto`        | 400, 403, 404           |
| `GET /api/offices/:id/invites`              | `OWNER`, `ADMIN` | 200 `InviteDto[]`      | 403, 404                |
| `DELETE /api/offices/:id/invites/:inviteId` | `OWNER`, `ADMIN` | 204 (revoga)           | 403, 404                |
| `GET /api/invites/:token`                   | pública          | 200 `InvitePreviewDto` | 404                     |
| `POST /api/invites/:token/accept`           | user             | 200 `OfficeDto`        | 404, 410 INVITE_INVALID |

- **A vaga:** `accept` conta o uso com um único `UPDATE … WHERE uses < maxUses` (sem revogação e dentro
  do prazo) e cria o membro na mesma transação. Duas pessoas na última vaga: a segunda espera a linha
  e recebe 410. A mesma pessoa em dois pedidos: o segundo desfaz o uso que contou e devolve o
  escritório.
- **Já é membro:** devolve o `OfficeDto` com o papel que a pessoa tem, sem gastar vaga, mesmo com o
  convite vencido, revogado ou esgotado.
- **O token não vai para o log:** `InviteTokenFilter` o tira da URL e da mensagem antes de o filtro de
  erros da API registrar um 5xx. Token fora do formato do `generateToken` dá 404 sem ir ao banco.

Testes: `invites.int.test.ts` (Postgres real).
