# modules/auth

- **Dono:** agente Backend (`backend`).
- **Fase:** 2, tarefa F2-BE-01.

Cadastro, login e sessão (PROJECT.md §7.1):

- `POST /api/auth/register`: cria o usuário, um avatar aleatório e o escritório pessoal com o mapa padrão. Responde `AuthResponse` e grava o cookie `vo_refresh`.
- `POST /api/auth/login` com rate limit (`RATE_LIMITS.login`); `POST /api/auth/refresh` com rotação e detecção de reuso (token já usado revoga a família); `POST /api/auth/logout`.
- Senha com `hashPassword`/`verifyPassword` de `@vo/shared/server`. Refresh token opaco (`generateToken`), salvo só como `sha256` na tabela `Session`, em cookie `httpOnly` e `SameSite=Lax`.
- Já pronto em `common/`: `TokenService.signAccessToken`, `ZodPipe` e `AppException`.
