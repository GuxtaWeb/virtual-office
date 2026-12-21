# modules/admin

- **Dono:** agente Administração (`admin`).
- **Fase:** 4, tarefa F4-AD-01.

Administração do escritório (PROJECT.md §7.8), só para OWNER e ADMIN:

- Renomear o escritório: `PATCH /api/offices/:id`.
- Membros e papéis: `GET`, `PATCH` e `DELETE /api/offices/:id/members/:userId`. ADMIN não remove ADMIN nem OWNER, e o OWNER não sai.
- Convites com link: `POST`, `GET` e `DELETE /api/offices/:id/invites`.
- Acesso com `OfficeAccessService.requireRole(officeId, userId, ['OWNER', 'ADMIN'])`.
