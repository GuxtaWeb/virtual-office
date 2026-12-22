# modules/maps

- **Dono:** agente Editor de mapas (`map-editor`).
- **Fase:** 4, tarefa F4-ME-01.

| Rota                       | Quem              | Corpo                | Resposta              | Erros                   |
| -------------------------- | ----------------- | -------------------- | --------------------- | ----------------------- |
| `PUT /api/offices/:id/map` | `OWNER` e `ADMIN` | `saveMapInputSchema` | 200 `SaveMapResponse` | 400, 401, 403, 404, 409 |

- `baseVersion` diferente de `Office.currentMapVersion` → 409 `CONFLICT`. Quem decide é a atualização
  condicional dentro da transação: de dois salvamentos ao mesmo tempo com a mesma base, um vale e o
  outro recebe 409.
- A versão nova (`OfficeMap`) e a atual (`Office.currentMapVersion`) são gravadas juntas. As versões
  antigas ficam no banco.
- Depois da transação, invalida o cache (`OfficeMapService.invalidate`) e só então publica
  `office.map-updated`. Avisar os clientes e recolocar quem ficou em lugar impossível é do Multiplayer.
- A leitura do mapa é de `GET /api/offices/:id` (`modules/offices`).

## Testes

- `maps.service.test.ts`: a ordem das etapas, com o Prisma mockado.
- `maps.int.test.ts`: Postgres e Redis reais, com a corrida entre dois salvamentos.
