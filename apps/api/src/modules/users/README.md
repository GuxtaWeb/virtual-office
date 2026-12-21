# modules/users

- **Dono:** agente Backend (`backend`).
- **Fase:** 2, tarefa F2-BE-02.

Perfil do usuário logado (rotas com `@UseGuards(JwtAuthGuard)` e `@CurrentUser()`):

- `GET /api/me` → `UserDto`.
- `PATCH /api/me` (`updateMeInputSchema`) → `UserDto`.
- `PUT /api/me/avatar` (`avatarAppearanceSchema`) → `UserDto`. Valida, salva e publica `user.profile-updated` no barramento de eventos de domínio; quem emite `player:updated` é o Multiplayer.
- Exporta `UsersService.toDto(user)`.
