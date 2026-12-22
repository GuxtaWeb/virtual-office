# modules/admin

- **Dono:** agente Administração (`admin`).
- **Fase:** 4, tarefa F4-AD-01.

Nome e membros do escritório (docs/API.md §2.1, rotas 12 a 15, e §2.2 "Administração").

| Rota                                      | Quem                                 | Resposta          | Erros         |
| ----------------------------------------- | ------------------------------------ | ----------------- | ------------- |
| `PATCH /api/offices/:id`                  | `OWNER`, `ADMIN`                     | 200 `OfficeDto`   | 400, 403, 404 |
| `GET /api/offices/:id/members`            | membro                               | 200 `MemberDto[]` | 404           |
| `PATCH /api/offices/:id/members/:userId`  | `OWNER`                              | 200 `MemberDto`   | 400, 403, 404 |
| `DELETE /api/offices/:id/members/:userId` | `OWNER`, `ADMIN` ou o próprio membro | 204               | 403, 404      |

- `ADMIN` remove só `MEMBER`. Ninguém muda o papel do `OWNER`, que também não sai nem é removido.
- O papel do alvo é conferido no `where` da própria escrita, não numa leitura antes dela.
- `office.member-updated` e `office.member-removed` saem depois da escrita, e só se ela mudou algo:
  papel igual ao atual e remoção repetida não publicam nada.
- A lista vem com o dono primeiro, depois administradores e membros, cada grupo por ordem de entrada.
  Não traz e-mail.
- `office-dto.ts` monta o `OfficeDto` para um membro; `modules/invites` também usa.

Testes: `admin.int.test.ts` (Postgres real), com `testing.ts`, que os convites reaproveitam.
