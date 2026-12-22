# Virtual Office

Um escritório virtual multiplayer em pixel art isométrica. Cada pessoa tem um avatar, anda pelo escritório e conversa por voz com quem está por perto, como num escritório de verdade. Dentro de uma sala privada, a conversa vira uma videoconferência com compartilhamento de tela.

Feito para equipes, com até 50 pessoas ao mesmo tempo em cada escritório. Roda no navegador: Chrome e Edge no desktop, com Firefox como secundário.

## O que o MVP tem

- Conta com e-mail e senha. Quem se cadastra ganha um escritório pessoal e pode convidar outras pessoas por link.
- Avatar em pixel art, montado num editor com abas para corpo, cabelo, camisa, calça, sapatos e acessórios.
- Escritório isométrico com móveis e salas. Para andar, clique no chão ou use as setas.
- Multiplayer em tempo real, com o servidor decidindo a posição de todos.
- Chat geral, de sala e privado, com balão de fala sobre o avatar.
- Voz por proximidade na área aberta e bolhas de câmera de quem está perto.
- Salas privadas com áudio isolado, grade de vídeo, compartilhamento de tela e tranca.
- Editor de mapas e administração de membros, papéis e convites.

## Estado

O MVP está pronto: dá para criar a conta, montar o avatar, entrar no escritório com outras pessoas, andar, conversar por voz com quem está perto, fazer reunião com câmera e tela numa sala privada, trancar a sala, escrever no chat, editar o mapa, convidar por link e cuidar de quem é do escritório, com tudo salvo no banco. Falta publicar, o que depende de um servidor e de um domínio: o passo a passo está em [`docs/DEPLOY.md`](docs/DEPLOY.md), e a pilha de produção já rodou inteira, em HTTPS, numa máquina de desenvolvimento. O andamento de cada tarefa e o que ainda não foi provado estão em [`docs/TASKS.md`](docs/TASKS.md).

## Stack

Next.js 16, React 19, Tailwind 4 e Phaser 3.90 na web; NestJS 12 e Socket.IO 4.8 na API; PostgreSQL 18 com Prisma 7; Redis 8; LiveKit para áudio e vídeo; TypeScript 6, Turborepo, Vitest e Playwright.

## Como rodar

### Pré-requisitos

- Node.js 26 (veja `.nvmrc`) com npm 11.
- Docker Desktop. No Windows, com WSL 2.
- Portas livres: 3000, 4000, 5432, 6379, 7880, 7881 (TCP) e 7882 (UDP).

### Passos

1. Crie o `.env` a partir do exemplo. No PowerShell, `Copy-Item .env.example .env`; no bash, `cp .env.example .env`.
2. Instale as dependências: `npm install`.
3. Suba Postgres, Redis e LiveKit: `npm run services:up`.
4. Crie as tabelas: `npm run db:migrate`.
5. Crie os dados de demonstração: `npm run db:seed`.
6. Rode a web e a API: `npm run dev`.

Abra http://localhost:3000. A API responde em http://localhost:4000/api/health.

Para parar os serviços: `npm run services:down`.

### Usuários de demonstração

O seed cria o "Escritório Demo" com duas pessoas:

| E-mail             | Senha       | Papel             |
| ------------------ | ----------- | ----------------- |
| `ana@demo.local`   | `demo12345` | dona (`OWNER`)    |
| `bruno@demo.local` | `demo12345` | membro (`MEMBER`) |

### Testes

| Comando                    | O que roda                                                         | Precisa de                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                 | testes unitários de todos os pacotes                               | só o `npm install`                                                                                                                        |
| `npm run test:integration` | testes de integração (`*.int.test.ts`)                             | `npm run services:up`                                                                                                                     |
| `npm run typecheck`        | checagem de tipos                                                  | —                                                                                                                                         |
| `npm run lint`             | ESLint                                                             | —                                                                                                                                         |
| `npm run e2e`              | testes de ponta a ponta no Chromium, com câmera e microfone falsos | `npm run build` antes; o Chromium do Playwright, instalado uma vez com `npx --workspace @vo/e2e playwright install --only-shell chromium` |

Sozinho, `npm run e2e` roda só os testes rápidos. Para rodar também os fluxos completos (cadastro, duas pessoas no mesmo escritório, chat e queda de rede), suba os serviços e defina `E2E_WITH_API=1`: no PowerShell, `$env:E2E_WITH_API = '1'; npm run e2e`; no bash, `E2E_WITH_API=1 npm run e2e`. Eles usam portas (3100 e 4100) e banco próprios, então não mexem nos seus dados e podem rodar com o `npm run dev` aberto.

## Documentação

| Documento                                      | Conteúdo                                                        |
| ---------------------------------------------- | --------------------------------------------------------------- |
| [`docs/PROJECT.md`](docs/PROJECT.md)           | o design aprovado: produto, decisões, fases                     |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | componentes, pacotes, portas, fluxos, donos e decisões técnicas |
| [`docs/API.md`](docs/API.md)                   | a API REST                                                      |
| [`docs/EVENTS.md`](docs/EVENTS.md)             | os eventos em tempo real (Socket.IO)                            |
| [`docs/DEPLOY.md`](docs/DEPLOY.md)             | publicar num servidor, atualizar e fazer backup                 |
| [`docs/TASKS.md`](docs/TASKS.md)               | o registro de tarefas                                           |
| [`CLAUDE.md`](CLAUDE.md)                       | o guia para os agentes que desenvolvem o projeto                |

## Arte

Toda a arte do Virtual Office é original e gerada por código: pisos, paredes, móveis e avatares são desenhados em canvas. O projeto se inspira na experiência do Habbo Hotel e da Salinha, mas não usa sprites, logos, fontes, nomes nem nenhum outro asset deles.
