import config from '../../playwright.config';
import { expect, test } from '../../support/fixtures';
import { createVoiceFile } from '../../support/voice-file';

// O arquivo do microfone falso é escolhido quando o navegador abre: por isso, num arquivo à parte.
const launchOptions = config.projects![0]!.use!.launchOptions!;
test.use({
  launchOptions: {
    ...launchOptions,
    args: [...launchOptions.args!, `--use-file-for-fake-audio-capture=${createVoiceFile()}`],
  },
});

test('quem fala ganha um sinal ao lado do nome, e o perde ao se calar', async ({
  pair: { ana, bruno },
}) => {
  expect(await ana.seesSpeaking(bruno)).toBe(false);
  await bruno.press('Ligar microfone');
  await expect.poll(() => ana.seesSpeaking(bruno)).toBe(true);

  await bruno.press('Desligar microfone');
  await expect.poll(() => ana.seesSpeaking(bruno)).toBe(false);
});
