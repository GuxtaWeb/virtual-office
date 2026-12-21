# features/avatar-editor

**Dono:** Avatares (F2-AV-02, Fase 2). A rota `src/app/avatar/` também é do agente Avatares.

O que fica aqui:

- O editor de `/avatar`: abas Corpo, Cabelo, Camisa, Calça, Sapatos e Acessórios, com a grade de peças
  (`AVATAR_STYLES`) e a paleta da camada (`SKIN_TONES`, `HAIR_COLORS`, `CLOTH_COLORS`).
- Preview grande com `renderAvatarPreview(appearance, direction, frame)` de `@vo/avatar`, girando nas
  4 direções e animando a caminhada (frames 1–4).
- "Salvar" via `PUT /me/avatar` (payload validado por `avatarAppearanceSchema`) e "Aleatório" com `randomAvatar`.
