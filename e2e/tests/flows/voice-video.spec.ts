import type { MediaTokenResponse } from '@vo/shared';
import { expect, test } from '../../support/fixtures';
import { askForRoomToken, enterWithToken } from '../../support/intruder';
import { expectPlaying } from '../../support/office-screen';

const BOREAL = 'Sala Boreal';
const BOREAL_ID = 'meeting-b';
/** Dentro da Sala Boreal: junto da porta, no canto e no fundo, a mais de 5 tiles da porta. */
const BY_THE_DOOR = { x: 24, y: 11 };
const IN_THE_CORNER = { x: 24, y: 8 };
const AT_THE_BACK = { x: 29, y: 9 };
/** O vão da porta: é para onde "Sair da sala" leva. */
const DOORWAY = { x: 23, y: 11 };

test.beforeEach(async ({ pair: { ana, bruno } }) => {
  await Promise.all([ana.zoomOut(), bruno.zoomOut()]);
});

test('a voz chega de verdade, mais baixa com a distância, e de longe não chega', async ({
  pair: { ana, bruno },
}) => {
  await ana.expectNotToReceive(bruno); // o microfone começa desligado
  await bruno.press('Ligar microfone');
  await ana.expectToHear(bruno, 1);

  await bruno.walkTo({ x: 22, y: 20 }); // a 5 tiles
  await ana.expectToHear(bruno, 0.4);
  await bruno.expectToSee(ana);
  await bruno.walkTo({ x: 12, y: 20 }); // no Lounge, a 15
  await ana.expectNotToReceive(bruno);

  // Outra zona aberta não muda nada: só a distância conta.
  await ana.walkTo({ x: 11, y: 20 });
  await ana.expectToHear(bruno, 1);
  await bruno.press('Desligar microfone');
  await ana.expectNotToReceive(bruno);
});

test('o que se fala na sala privada só é ouvido lá dentro', async ({
  pair: { officeId, ana, bruno },
}) => {
  await Promise.all([ana.press('Ligar microfone'), bruno.press('Ligar microfone')]);
  await ana.expectToHear(bruno, 1);

  await bruno.walkTo(BY_THE_DOOR);
  await bruno.expectZone(BOREAL);
  await ana.walkTo({ x: 21, y: 9 }); // do lado de fora, a menos de 4 tiles: perto o bastante para ouvir
  await ana.expectToSee(bruno); // a câmera segue a Ana: Bruno só está no lugar se ela chegou
  await Promise.all([ana.expectNotToReceive(bruno), bruno.expectNotToReceive(ana)]);
  expect((await askForRoomToken(ana, officeId, BOREAL_ID)).status()).toBe(409);

  await ana.walkTo(AT_THE_BACK);
  await ana.expectZone(BOREAL);
  // Lá dentro a distância não conta.
  await Promise.all([ana.expectToHear(bruno, 1), bruno.expectToHear(ana, 1)]);
});

test('sala trancada: quem está fora não entra, nem no mapa nem na conversa', async ({
  pair: { officeId, ana, bruno },
}) => {
  // Quem tranca é a dona: para ela, nenhuma sala está fechada.
  await ana.press('Ligar microfone');
  await ana.walkTo(BY_THE_DOOR);
  await ana.expectZone(BOREAL);
  await ana.page.getByRole('button', { name: 'Trancar sala' }).click();
  await expect(ana.page.getByRole('button', { name: 'Destrancar' })).toBeVisible();

  const outside = bruno.at;
  await bruno.walkTo(IN_THE_CORNER);
  await expect(bruno.page.getByText('A sala está trancada.')).toBeVisible();
  bruno.at = outside;
  await bruno.expectZone('Recepção');
  expect((await askForRoomToken(bruno, officeId, BOREAL_ID)).status()).toBe(409);

  await ana.page.getByRole('button', { name: 'Destrancar' }).click();
  await expect(ana.page.getByRole('button', { name: 'Trancar sala' })).toBeVisible();
  await bruno.walkTo(IN_THE_CORNER);
  await bruno.expectZone(BOREAL);
  await bruno.expectToHear(ana, 1);
});

test('quem saiu da sala privada e insiste com o token antigo não volta a ouvir', async ({
  pair: { officeId, ana, bruno },
}) => {
  await bruno.press('Ligar microfone');
  await Promise.all([ana.walkTo(IN_THE_CORNER), bruno.walkTo(BY_THE_DOOR)]);
  await Promise.all([ana.expectZone(BOREAL), bruno.expectZone(BOREAL)]);
  await ana.expectToHear(bruno, 1);
  const answer = await askForRoomToken(ana, officeId, BOREAL_ID);
  expect(answer.status()).toBe(200);
  const oldToken = (await answer.json()) as MediaTokenResponse;

  await ana.press('Sair da sala');
  ana.at = DOORWAY;
  await ana.expectNotToReceive(bruno);

  // O LiveKit ainda aceita o token: quem tira a pessoa da sala é a API.
  const first = await enterWithToken(oldToken);
  expect(first.sees(bruno)).toBe(true);
  await first.removed;
  // Ela insiste, a sala troca de nome, e o token passa a abrir uma sala vazia.
  const second = await enterWithToken(oldToken);
  await second.removed;
  const third = await enterWithToken(oldToken);
  expect(third.sees(bruno)).toBe(false);
  third.leave();

  // Para quem está no lugar certo, a conversa continua.
  await ana.expectToSee(bruno);
  await ana.walkTo(IN_THE_CORNER);
  await ana.expectZone(BOREAL);
  await ana.expectToHear(bruno, 1);
});

test('câmera: bolha para quem está perto e, na sala privada, reunião com a tela em foco', async ({
  pair: { ana, bruno },
}) => {
  const nearby = ana.page.getByRole('region', { name: 'Câmeras por perto' });
  const meeting = ana.page.getByRole('region', { name: `Reunião em ${BOREAL}` });
  await bruno.press('Ligar câmera');
  await expectPlaying(nearby.getByRole('figure', { name: 'Câmera de Bruno' }));
  await bruno.walkTo({ x: 27, y: 15 }); // a 5 tiles: ainda se ouve, mas não se vê
  await expect(nearby).toHaveCount(0);
  await ana.expectToSee(bruno);
  await bruno.expectToSee(ana);

  await bruno.walkTo(BY_THE_DOOR);
  await ana.walkTo(IN_THE_CORNER);
  await expectPlaying(meeting.getByRole('figure', { name: 'Câmera de Bruno' }));
  await bruno.press('Compartilhar tela');
  await expectPlaying(meeting.getByRole('figure', { name: 'Tela de Bruno' }));

  // Com a reunião na frente, as teclas não andam: ninguém sai da sala sem ver.
  for (let i = 0; i < 3; i++) await ana.page.keyboard.press('KeyA');
  // E o jogo, que ninguém vê, para de desenhar até a pessoa pedir o mapa.
  // O LiveKit junta por até 3 s os avisos de quem entra sem transmitir nada, como a Ana.
  const showMap = bruno.page.getByRole('button', { name: 'Ver o mapa' });
  await expect(showMap).toBeVisible();
  expect(await bruno.isDrawing()).toBe(false);
  await showMap.click();
  expect(await bruno.isDrawing()).toBe(true);
  await bruno.expectToSee(ana);

  await bruno.press('Sair da sala');
  await expect(ana.page.getByRole('figure', { name: 'Tela de Bruno' })).toHaveCount(0);
  await expect(bruno.mediaBar.getByRole('button', { name: 'Compartilhar tela' })).toBeDisabled();
});

test('servidor de voz fora do ar: um aviso, o escritório segue, e a voz volta sozinha', async ({
  pair: { ana, bruno },
}) => {
  await bruno.press('Ligar microfone');
  let down = true;
  await ana.page.routeWebSocket(/\/rtc\b/, (socket) => {
    if (down) void socket.close();
    else socket.connectToServer();
  });
  await ana.reload();
  const notice = ana.mediaBar.getByRole('status').filter({ hasText: /voz/i });
  await expect(notice).toBeVisible();

  await ana.expectToSee(bruno);
  await ana.walkTo({ x: 24, y: 20 });
  await bruno.expectToSee(ana);
  await ana.say('Sem voz, mas sigo aqui');
  await expect(bruno.messages.getByText('Sem voz, mas sigo aqui')).toBeVisible();

  down = false;
  // O app espera cada vez mais entre uma tentativa e outra, até 10 s.
  await expect(ana.voiceOf(bruno)).toHaveCount(1, { timeout: 15_000 });
  await ana.expectToHear(bruno, 0.6); // a 4 tiles
  await expect(notice).toHaveCount(0);
});
