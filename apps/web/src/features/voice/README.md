# features/voice

**Dono:** Voz (F3-VO-02).

Voz e transporte de mídia do escritório: conecta ao LiveKit na sala da zona em que a pessoa está,
ajusta o volume pela distância e publica microfone, câmera e tela. O Vídeo consome o resultado por
`useOfficeMedia()`; a interface `OfficeMedia` (`office-media.tsx`) é contrato.

| Arquivo                     | O que faz                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `office-media-provider.tsx` | liga a sessão do escritório à store e a store ao React                                     |
| `office-media-store.ts`     | as regras, sem React nem LiveKit: em que sala estar, o que publicar, quando tentar de novo |
| `livekit-connection.ts`     | uma conexão a uma sala; único arquivo que usa `livekit-client`, carregado com `import()`   |
| `proximity.ts`              | volume por distância e quem assinar, com folga para não piscar na fronteira                |
| `media-devices.ts`          | `getUserMedia`, tela, lista de dispositivos, escolhas guardadas e erros em pt-BR           |
| `track-feed.ts`             | a câmera e a tela próprias como `VideoFeed`                                                |
| `voice-controls.tsx`        | microfone, "Ativar som" e avisos; `device-menu.tsx` é o menu "Dispositivos"                |
| `testing.tsx`               | mídia de mentira para testar quem consome `useOfficeMedia()`                               |

## Regras que é fácil quebrar

- **Troca de sala:** a conexão antiga fecha antes de a nova abrir, e cada tentativa tem um número;
  resposta de token ou de conexão de uma tentativa velha é descartada.
- **A intenção mora na store, não na conexão:** o microfone e a câmera ligados passam de uma sala
  para a outra com a mesma faixa. A tela, não: ela para na troca.
- **Desligar solta o dispositivo** (`track.stop()`), para a luz da câmera apagar.
- **Proximidade não passa pelo React:** a cada 100 ms, volume e assinaturas mudam direto na conexão;
  `getMedia()` só muda de objeto quando algo visível muda.
- **Só a Voz chama `setMediaState`**, um envio por vez, até o servidor ter o que está ligado de fato.
- O som de cada pessoa toca num `<audio data-voice-user="{userId}">`; o E2E lê o `volume` dele.

## Som bloqueado nos testes

`page.evaluate` e os localizadores do Playwright contam como gesto do usuário e liberam o som. Para
ver "Ativar som", não toque na página entre abri-la e o som de alguém chegar.
