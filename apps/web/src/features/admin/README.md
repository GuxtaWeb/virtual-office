# features/admin

**Dono:** Administração (F4-AD-01, Fase 4). As páginas são `src/app/admin/[officeId]` e
`src/app/invites/[token]`. Regras: `docs/API.md` §2.2, "Administração".

- `admin-screen.tsx` (`/admin/{officeId}`): carrega o nome e os membros e monta os painéis. O papel
  de quem vê sai da lista de membros. A página oferece só o que o papel permite, mas quem decide é a
  API: recusa por papel trocado ou pessoa removida relê a lista e explica o que houve.
- `members-panel.tsx`: "Papel de {nome}" (dono), "Remover {nome}" (dono e administradores) e "Sair do
  escritório" (todos, menos o dono).
- `invites-panel.tsx`: criar, copiar o link e revogar. Só um link aparece por vez. Sem
  `navigator.clipboard` (fora de https e de localhost), o link fica selecionado para copiar à mão.
- `office-panel.tsx`: renomear. Não há evento ao vivo: quem já está dentro vê o nome novo ao abrir
  o escritório de novo.
- `invite-screen.tsx` (`/invites/{token}`): pública. Faz o `bootstrap` da sessão e, até ele responder,
  não oferece nem "Entrar no escritório" nem "Criar conta". Entrar é sempre um clique; cadastro e login
  voltam para o convite pelo `next`.
- `confirm-dialog.tsx`: confirmação num `<dialog>` modal. O foco volta para o botão que o abriu ou,
  se ele sumiu, para o título da lista.
- `use-refresh-on-return.ts`: relê as listas quando a pessoa volta para a janela.
- `testing.ts`: apoio dos testes (o jsdom não tem `showModal`).
