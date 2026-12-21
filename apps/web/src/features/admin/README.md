# features/admin

**Dono:** Administração (F4-AD-01, Fase 4). As rotas dessas telas ficam em `src/app/` (combinar com o Frontend).

O que fica aqui:

- Membros e papéis: `GET /offices/:id/members`, `PATCH` e `DELETE /offices/:id/members/:userId`
  (OWNER, ADMIN, MEMBER).
- Convites por link: `POST`, `GET` e `DELETE /offices/:id/invites`; prévia e aceite em
  `GET /invites/:token` e `POST /invites/:token/accept`.
- Renomear o escritório: `PATCH /offices/:id`.
