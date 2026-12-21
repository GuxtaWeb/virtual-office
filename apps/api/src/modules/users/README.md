# modules/users

- **Dono:** agente Backend (`backend`).
- **Fase:** 2, tarefa F2-BE-02.

Perfil do usuário logado (docs/API.md §2.2). Todas as rotas exigem `Authorization: Bearer` (`JwtAuthGuard` e `@CurrentUser()`).

| Rota                 | Corpo                    | Resposta      | Erros    |
| -------------------- | ------------------------ | ------------- | -------- |
| `GET /api/me`        | —                        | 200 `UserDto` | 401      |
| `PATCH /api/me`      | `updateMeInputSchema`    | 200 `UserDto` | 400, 401 |
| `PUT /api/me/avatar` | `avatarAppearanceSchema` | 200 `UserDto` | 400, 401 |

- `PATCH /api/me` só muda o `displayName` (2 a 32 caracteres, aparado); outros campos do corpo são descartados pelo schema. Nome igual ao atual não grava nem publica nada.
- `PUT /api/me/avatar` recebe a `AvatarAppearance` inteira, salva e publica `user.profile-updated { userId, displayName, avatar }` no `DomainEvents`.
- O `PATCH /api/me` também publica `user.profile-updated` quando o nome muda (pedido do Coordenador na Fase 2; o comentário do `DomainEvents` já prevê).
- A publicação espera os assinantes: quando a resposta sai, o Multiplayer já recebeu o evento (ele emite `player:updated`, docs/EVENTS.md §10).
- Um access token ainda válido de um usuário que não existe mais recebe 401 `UNAUTHORIZED`.

## `UsersService.toDto(user)`

Estático: quem precisa do `UserDto` não precisa injetar o serviço. Recebe uma linha com os campos de `USER_DTO_SELECT` (`id`, `email`, `displayName`, `avatar`, `createdAt`), nunca devolve o hash da senha e valida o avatar salvo com `avatarAppearanceSchema` (inválido → cópia do `DEFAULT_AVATAR`, com aviso no log). Use `select: USER_DTO_SELECT` nas consultas para não ler o hash à toa.

## Testes

- Unitários: `users.service.test.ts` (Prisma e `DomainEvents` mockados) e `users.controller.test.ts` (HTTP com o serviço mockado).
- Integração: `users.int.test.ts` (Postgres real), com o evento capturado no `DomainEvents`.
