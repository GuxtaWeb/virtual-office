import type { OfficeDetailDto } from '@vo/shared';
import { API_URL } from '../../support/env';
import { PASSWORD, expect, newEmail, test } from '../../support/fixtures';
import { BESIDE_SPAWN } from '../../support/office-screen';

const BOREAL = 'Sala Boreal';
/** O vão da porta da Sala Boreal, e o primeiro tile lá dentro. */
const DOORWAY = { x: 23, y: 11 };
const BY_THE_DOOR = { x: 24, y: 11 };

test('quem não tem conta se cadastra pelo link do convite e aparece no escritório', async ({
  pair: { officeId, officeName, ana },
  browser,
}) => {
  const people = await ana.page.context().newPage();
  await people.goto(`/admin/${officeId}`);
  await expect(people.getByRole('heading', { name: 'Pessoas' })).toBeVisible();
  await people.getByRole('button', { name: 'Criar convite' }).click();
  const link = await people.getByLabel('Link do convite').inputValue();

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByRole('heading', { name: officeName })).toBeVisible();
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await page.getByLabel('Nome de exibição').fill('Dora');
  await page.getByLabel('E-mail').fill(newEmail('Dora'));
  await page.getByLabel('Senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Criar conta' }).click();

  // De volta ao convite. Entrar é um clique da pessoa, nunca automático.
  await page.getByRole('button', { name: 'Entrar no escritório' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Conexão:' })).toHaveText(/ Conectado$/);
  const message = page.getByRole('textbox', { name: 'Mensagem' });
  await message.fill('Cheguei!');
  await message.press('Enter');
  await expect(ana.messages.getByText('Cheguei!')).toBeVisible();
  await people.reload();
  await expect(people.getByText('Dora', { exact: true })).toBeVisible();
  await context.close();
});

test('a parede nova tira o membro de onde ele estava e fecha o caminho dele', async ({
  pair: { ana, bruno },
}) => {
  await bruno.zoomOut();
  const editor = await ana.openEditor();
  await editor.getByRole('tab', { name: 'Paredes' }).click();
  await editor.getByRole('button', { name: 'Tijolo' }).click();
  await ana.paint(BESIDE_SPAWN);
  await ana.paint(DOORWAY);
  await ana.saveMap(editor);

  // Bruno foi para um dos tiles ao lado, sem ter feito nada.
  const { x, y } = BESIDE_SPAWN;
  const beside = [
    { x: x + 1, y },
    { x, y: y + 1 },
    { x, y: y - 1 },
    { x: x - 1, y },
  ];
  await expect
    .poll(async () => {
      for (const tile of beside) if (await ana.sees(bruno, tile)) bruno.at = tile;
      return bruno.at;
    }, 'Bruno fora da parede')
    .not.toEqual(BESIDE_SPAWN);
  await bruno.expectToSee(ana);

  // A porta da sala virou parede, para ele também.
  const stopped = bruno.at;
  await bruno.walkTo(BY_THE_DOOR);
  await expect(bruno.page.getByText('Não dá para chegar aí.')).toBeVisible();
  bruno.at = stopped;
  await bruno.walkTo({ x: 24, y: 20 });
  await ana.expectToSee(bruno);
});

test('a sala privada apagada no meio da conversa vira área aberta, e os dois seguem se ouvindo', async ({
  pair: { ana, bruno },
}) => {
  await Promise.all([ana.zoomOut(), bruno.zoomOut()]);
  await bruno.press('Ligar microfone');
  await bruno.walkTo(BY_THE_DOOR);
  await bruno.expectZone(BOREAL);
  await ana.walkTo({ x: 24, y: 8 });
  await ana.expectZone(BOREAL);
  await ana.expectToHear(bruno, 1);
  const meeting = bruno.page.getByRole('region', { name: `Reunião em ${BOREAL}` });
  await expect(meeting).toBeVisible();

  const editor = await ana.openEditor();
  await editor.getByRole('tab', { name: 'Salas' }).click();
  await editor.getByRole('button', { name: BOREAL }).click();
  await editor.getByRole('button', { name: 'Apagar' }).click();
  await ana.saveMap(editor);

  await expect(meeting).toBeHidden();
  await expect(ana.page.getByText(BOREAL)).toHaveCount(0);
  await ana.expectToHear(bruno, 0.8); // agora a distância conta: 3 tiles
});

test('quem é removido sai na hora e não volta', async ({ pair: { officeId, ana, bruno } }) => {
  await bruno.press('Ligar microfone');
  await ana.expectToHear(bruno, 1);
  const people = await ana.page.context().newPage();
  await people.goto(`/admin/${officeId}`);
  await people.getByRole('button', { name: 'Remover Bruno' }).click();
  await people.getByRole('dialog').getByRole('button', { name: 'Remover', exact: true }).click();

  const notice = 'Você não faz mais parte deste escritório.';
  await expect(bruno.page.getByRole('alert').filter({ hasText: notice })).toBeVisible();
  await ana.page.bringToFront();
  await ana.expectNotToSee(bruno);
  await ana.expectNotToReceive(bruno);
  await bruno.reload();
  await expect(bruno.page.getByText('Escritório não encontrado.')).toBeVisible();
});

test('o membro não edita o mapa, nem direto pela API', async ({
  pair: { officeId, ana, bruno },
}) => {
  await expect(ana.page.getByRole('button', { name: 'Editar mapa' })).toBeVisible();
  await expect(bruno.page.getByRole('button', { name: 'Editar mapa' })).toHaveCount(0);

  const headers = { Authorization: `Bearer ${bruno.account!.accessToken}` };
  const url = `${API_URL}/api/offices/${officeId}`;
  const office = (await (await bruno.page.request.get(url, { headers })).json()) as OfficeDetailDto;
  const saved = await bruno.page.request.put(`${url}/map`, {
    headers,
    data: { baseVersion: office.mapVersion, map: office.map },
  });
  expect(saved.status()).toBe(403);
});
