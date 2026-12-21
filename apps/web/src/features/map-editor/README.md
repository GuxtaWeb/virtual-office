# features/map-editor

**Dono:** Editor de mapas (F4-ME-01, Fase 4).

O que fica aqui:

- A interface do modo de edição: pintar piso e paredes, colocar móveis (girar e remover) e desenhar zonas.
- Salvar com `PUT /offices/:id/map` (`saveMapInputSchema`, com `baseVersion` para detectar conflito) e
  aplicar o `office:map-updated` recebido.

O desenho do modo de edição dentro do canvas fica em `packages/game`, combinado com o agente Motor virtual.
