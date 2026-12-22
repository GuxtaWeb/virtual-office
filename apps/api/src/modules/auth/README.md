# modules/auth

- **Dono:** agente Backend (`backend`).
- **Fase:** 2, tarefa F2-BE-01.

Cadastro, login e sessão (PROJECT.md §7.1, docs/API.md §1.2 e §2.2).

| Rota                      | Resposta                                 | Erros                                         |
| ------------------------- | ---------------------------------------- | --------------------------------------------- |
| `POST /api/auth/register` | 201 `AuthResponse` + cookie `vo_refresh` | 400, 409 `EMAIL_TAKEN`                        |
| `POST /api/auth/login`    | 200 `AuthResponse` + cookie              | 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED` |
| `POST /api/auth/refresh`  | 200 `AuthResponse` + cookie novo         | 401 `UNAUTHORIZED` (e o cookie é apagado)     |
| `POST /api/auth/logout`   | 204, cookie apagado                      | —                                             |

## Peças

- `AuthController`: lê e grava o cookie (`refresh-cookie.ts`), aplica os limites de login e de cadastro e responde com `Cache-Control: no-store`.
- `AuthService`: o cadastro cria, numa transação, o `User` (senha com `hashPassword`, avatar `randomAvatar()`), o escritório "Escritório de {displayName}" (`OfficesService.createWithOwner`: `OfficeMap` versão 1 com `createDefaultOfficeMap()`, o usuário como `OWNER`) e a `Session`. O login confere a senha com `verifyPassword`; sem usuário, confere contra um hash descartável, para o tempo de resposta não revelar se o e-mail existe.
- `SessionsService`: refresh tokens opacos (`generateToken`), salvos só como `sha256` em `Session.tokenHash`, válidos por `REFRESH_TOKEN_TTL_DAYS`.
  - Cada login abre uma família (`Session.family`). Cada refresh cria a sessão seguinte na mesma família e revoga a anterior (`revokedAt`, `replacedById`), com um compare-and-set (`UPDATE ... WHERE "revokedAt" IS NULL`).
  - Um token já revogado que volta (reuso) revoga a família inteira e responde 401. Dois refreshes simultâneos com o mesmo token contam como reuso: o servidor é estrito, e a web serializa os refreshes entre abas.
  - O logout revoga a família do cookie. As sessões vencidas do usuário são apagadas a cada login; as revogadas ficam até vencer, porque são elas que denunciam o reuso.
- `AuthRateLimiter`: no login, `RATE_LIMITS.loginIp` por IP e `RATE_LIMITS.login` por IP + e-mail; no cadastro, `RATE_LIMITS.register` por IP. Janela fixa no Redis (`ratelimit:{escopo}:{sha256}`, script Lua atômico). Conta toda tentativa, certa ou errada. Acima do limite: 429 com `Retry-After`.

## Cookie `vo_refresh`

`Set-Cookie: vo_refresh=<token>; Max-Age=2592000; Path=/api/auth; Expires=<data>; HttpOnly; SameSite=Lax`. Com `WEB_ORIGIN` em https, também `Secure` (API.md §4, item 4).

## Testes

- Unitários (Prisma e Redis mockados): `auth.service.test.ts`, `sessions.service.test.ts`, `auth-rate-limiter.test.ts` e `auth.controller.test.ts` (HTTP com os serviços mockados).
- Integração (`auth.int.test.ts`, Postgres e Redis reais): cadastro completo, `EMAIL_TAKEN` (inclusive em corrida), mesmo 401 para senha errada e e-mail inexistente, rotação, reuso nas duas ordens (Review Focus 3), refresh simultâneo, logout e limite de login.
