# modules/offices

- **Dono:** agente Backend (`backend`).
- **Fase:** 2, tarefa F2-BE-03.

Escritórios do usuário:

- `GET /api/offices` → `OfficeDto[]`.
- `POST /api/offices` (`createOfficeInputSchema`) → 201 `OfficeDto`. Quem cria vira OWNER, com o mapa padrão.
- `GET /api/offices/:id` → `OfficeDetailDto`, com o mapa vindo do `OfficeMapService`.
- Acesso com `OfficeAccessService.requireRole`: quem não é membro recebe 404.

Na Fase 4, renomear o escritório e gerir membros e convites ficam com a tarefa F4-AD-01 (agente Administração). Quem salvar o mapa (`PUT /api/offices/:id/map`, F4-ME-01) chama `OfficeMapService.invalidate`.
