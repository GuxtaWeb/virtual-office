# modules/offices

- **Dono:** agente Backend (`backend`).
- **Fase:** 2, tarefa F2-BE-03.

Escritórios do usuário (docs/API.md §2.1, rotas 8 a 10, e §2.2). Todas as rotas exigem `Authorization: Bearer`.

| Rota                   | Quem   | Corpo                     | Resposta              | Erros    |
| ---------------------- | ------ | ------------------------- | --------------------- | -------- |
| `GET /api/offices`     | user   | —                         | 200 `OfficeDto[]`     | 401      |
| `POST /api/offices`    | user   | `createOfficeInputSchema` | 201 `OfficeDto`       | 400, 401 |
| `GET /api/offices/:id` | membro | —                         | 200 `OfficeDetailDto` | 401, 404 |

- `GET /api/offices` lista os escritórios de que o usuário é membro, na ordem em que ele entrou (o escritório pessoal, criado no cadastro, vem primeiro). `role` é o papel de quem pede e `memberCount`, o total de membros.
- `POST /api/offices` cria o escritório com `createDefaultOfficeMap()` como `OfficeMap` versão 1 (`currentMapVersion` 1), numa transação, e quem cria vira `OWNER`. O nome é aparado pelo schema (2 a 48 caracteres).
- `GET /api/offices/:id` devolve o `OfficeDto` com `mapVersion` e `map` na versão atual (`Office.currentMapVersion`), lidos pelo `OfficeMapService` (com cache por versão).
- Quem não é membro recebe 404 `NOT_FOUND` com a mesma mensagem de um id inexistente (`OfficeAccessService.requireRole`), sem ler o escritório nem o mapa.
- `GET` responde com `Cache-Control: no-store`.

## Para outros módulos

- `OfficesService.createWithOwner(tx, ownerId, name)` cria o escritório com o mapa padrão e o dono numa única escrita aninhada, usando o cliente de transação de quem chama. O cadastro (`modules/auth`) usa para criar o escritório pessoal junto com o usuário e a sessão.
- Na Fase 4, renomear o escritório e gerir membros e convites ficam com a tarefa F4-AD-01 (agente Administração). Quem salvar o mapa (`PUT /api/offices/:id/map`, F4-ME-01) chama `OfficeMapService.invalidate`.

## Testes

- Unitários: `offices.service.test.ts` (Prisma e `OfficeMapService` mockados, `OfficeAccessService` real) e `offices.controller.test.ts` (HTTP com o serviço mockado).
- Integração: `offices.int.test.ts` (Postgres e Redis reais), com o fluxo completo register → login → refresh → `/me` → `/offices` → `/offices/:id`.
