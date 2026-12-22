import { PASSWORD, expect, newEmail, test } from '../../support/fixtures';
import { OfficeScreen } from '../../support/office-screen';

test('quem se cadastra ganha um escritório, aparece nele com o avatar que escolheu, e tudo continua depois de sair', async ({
  page,
}) => {
  const email = newEmail('Dora');
  await page.goto('/');
  await page.getByRole('link', { name: 'Criar uma conta' }).click();
  await page.getByLabel('Nome de exibição').fill('Dora');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page.getByRole('heading', { name: 'Escritório de Dora' })).toBeVisible();

  // O avatar do cadastro é sorteado: escolhe uma cor de camisa que ainda não seja a dele.
  await page.getByRole('link', { name: 'Seu avatar' }).click();
  await page.getByRole('tab', { name: 'Camisa' }).click();
  await page.getByRole('button', { name: 'Camiseta', exact: true }).click();
  const yellow = page.getByRole('button', { name: 'Amarelo', exact: true });
  const wasYellow = (await yellow.getAttribute('aria-pressed')) === 'true';
  const dora = new OfficeScreen(page, wasYellow ? 'purple' : 'yellow');
  await page.getByRole('button', { name: wasYellow ? 'Roxo' : 'Amarelo', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Avatar salvo!')).toBeVisible();

  await page.getByRole('link', { name: 'Voltar aos escritórios' }).click();
  await dora.enter('Escritório de Dora');
  await dora.expectToSee(dora);
  await dora.expectZone('Recepção');

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByText('Você saiu da sua conta.')).toBeVisible();
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(
    dora.connection.or(page.getByRole('heading', { name: 'Seus escritórios' })),
  ).toBeVisible();
  if (!(await dora.connection.isVisible())) await dora.enter('Escritório de Dora');
  await dora.expectConnected();
  await dora.expectToSee(dora);
});
