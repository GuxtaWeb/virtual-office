import { WEB_URL } from '../../support/env';
import { expect, test } from '../../support/fixtures';

const BY_THE_DOOR = { x: 24, y: 20 };

test('quem perde a rede é avisado e, na volta, continua no mesmo lugar e vê o que perdeu', async ({
  pair: { ana, bruno },
}) => {
  test.skip(
    new URL(WEB_URL).hostname === 'localhost',
    'em localhost, o Socket.IO não ouve o aviso de rede fora do ar do navegador',
  );
  await bruno.walkTo(BY_THE_DOOR);
  await ana.expectToSee(bruno);

  await bruno.page.context().setOffline(true);
  await expect(bruno.connection).toHaveText(/ Reconectando…$/);
  await expect(bruno.messageInput).toBeDisabled();
  await ana.say('Bruno, você caiu?');
  await ana.walkTo({ x: 27, y: 22 });
  await ana.expectToSee(bruno); // a tolerância é de 30 s

  await bruno.page.context().setOffline(false);
  await bruno.expectConnected();
  await expect(bruno.messages.getByText('Bruno, você caiu?')).toBeVisible();
  await bruno.expectToSee(ana);
  await ana.expectToSee(bruno);
  await bruno.say('Voltei');
  await expect(ana.messages.getByText('Voltei')).toBeVisible();
});

test('F5 volta para o mesmo lugar, sem sumir para os outros', async ({ pair: { ana, bruno } }) => {
  await bruno.walkTo(BY_THE_DOOR);
  await ana.expectToSee(bruno);

  await bruno.page.reload();
  await bruno.expectConnected();
  await bruno.expectToSee(ana);
  await ana.expectToSee(bruno);
});

test('quem volta para a lista de escritórios some na hora para os outros', async ({
  pair: { ana, bruno },
}) => {
  await ana.openTab('Privado');
  await expect(ana.chat.getByRole('button', { name: /^Bruno/ })).toContainText('online');

  await bruno.leave();
  // Quem só caiu ficaria 30 s na lista, como "reconectando", e translúcido no mapa.
  await expect(ana.chat.getByRole('button', { name: /^Bruno/ })).toContainText('ausente');
  await ana.expectNotToSee(bruno);
});
