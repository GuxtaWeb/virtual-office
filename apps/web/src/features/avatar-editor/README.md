# features/avatar-editor

**Dono:** Avatares (F2-AV-02, Fase 2). A rota `src/app/avatar/` também é do agente Avatares.

- `avatar-editor.tsx`: carrega a aparência (`GET /me`), "Aleatório" (`randomAvatar`) e "Salvar"
  (`PUT /me/avatar`, validado por `avatarAppearanceSchema`), atualizando a sessão com `setUser`.
- `avatar-preview.tsx`: preview girando nas 4 direções (⟲ ⟳) com a caminhada (frames 1–4).
- `customizer.tsx`: abas Corpo, Cabelo, Camisa, Calça, Sapatos e Acessórios, com peças e paleta.
- `options.ts`: o que cada aba oferece e os nomes em pt-BR.
- `avatar-canvas.tsx`: um frame de `renderAvatarPreview` (`@vo/avatar`) ampliado.

A proteção da rota é do layout da aplicação; aqui o erro 401 só mostra um link para `/login`.
