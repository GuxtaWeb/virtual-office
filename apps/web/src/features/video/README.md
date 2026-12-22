# features/video

**Dono:** Vídeo (F3-VI-01, Fase 3).

O que fica aqui:

- `VideoStage`: o que aparece sobre o mapa.
  - Área aberta: bolhas de quem está com a câmera ligada, a própria primeiro. São no máximo 6; o resto vira
    "+N". Sem câmera ligada, nada aparece.
  - Sala privada: a reunião abre sozinha quando há mais alguém e fecha depois de 2 s sozinho. "Ver o mapa" e
    "Ver a reunião" valem até sair da sala. Com o mapa à vista, todos ficam em bolhas, com ou sem câmera.
- `Meeting`: a grade 16:9 (`gridLayout`) ou, com alguém mostrando a tela, a tela mais recente em foco e as
  pessoas numa faixa ao lado, "Tela cheia" e a lista de participantes.
- `VideoControls`: câmera, tela (só em sala privada) e "Sair da sala", que anda até o tile livre mais perto
  fora dela (`tileOutsideRoom`).

O que não é daqui:

- A conexão com o LiveKit, a distância e o `media:state` são da Voz. Este módulo só usa `useOfficeMedia()` e
  não importa `livekit-client`.
- As posições e o andar vêm de `useOfficeSession()`.

Cuidados:

- Com a reunião à vista, setas e WASD param no `document`, um passo antes do `window`, onde o jogo escuta.
  Escutar na captura quebraria as setas em menus e listas.
- As bolhas não recebem o mouse: o clique passa para o mapa. Só "Ver a reunião" é clicável.
- Uma imagem é ligada pelo `feed.id`: o mesmo `id` não religa o vídeo.
- O nome das pessoas é sempre texto. Nada de `dangerouslySetInnerHTML`.

Testes: `npx vitest run src/features/video`, dentro de `apps/web`. O `testing.tsx` monta a sessão e a mídia
falsas.
