# modules/invites

- **Dono:** agente Backend (`backend`), pela tabela do PROJECT.md §8.
- **Fase:** 4, tarefa F4-AD-01, junto com o agente Administração.

Convites por link:

- `GET /api/invites/:token` (pública) → `InvitePreviewDto`.
- `POST /api/invites/:token/accept` → `OfficeDto`. É idempotente para quem já é membro; convite expirado, revogado ou esgotado responde 410 `INVITE_INVALID`.
- A gestão dos convites (`POST`, `GET` e `DELETE /api/offices/:id/invites`, só OWNER e ADMIN) faz parte da F4-AD-01.
