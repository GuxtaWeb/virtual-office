import { expect, test } from '../../support/fixtures';
import { OfficeScreen } from '../../support/office-screen';

// O rastro que o Playwright grava depois de cada ação conta, para o navegador, como um gesto da
// pessoa: com ele, o som já nasceria liberado.
test.use({ trace: 'off' });

test('aba nova com alguém falando: o navegador segura o som, e "Ativar som" libera', async ({
  pair: { ana, bruno },
}) => {
  await bruno.press('Ligar microfone');
  await ana.expectToHear(bruno, 1);

  // Numa aba em que ninguém clicou ainda, o navegador não deixa tocar.
  const page = await ana.page.context().newPage();
  await page.goto(ana.page.url(), { waitUntil: 'commit' });
  const newTab = new OfficeScreen(page, ana.shirt, ana.account);
  await newTab.pressUntouched('Ativar som');
  await newTab.expectToHear(bruno, 1);
  await expect(newTab.mediaBar.getByRole('button', { name: 'Ativar som' })).toHaveCount(0);
});
