import type { Browser } from '@playwright/test';
import type { ClothColorId } from '@vo/shared';
import { expect, test } from '../../support/fixtures';
import { BESIDE_SPAWN, OfficeScreen, SPAWN } from '../../support/office-screen';

/** Entra com um usuário do seed pela tela de login. */
async function logIn(browser: Browser, email: string, shirt: ClothColorId): Promise<OfficeScreen> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill('demo12345');
  await page.getByRole('button', { name: 'Entrar' }).click();
  return new OfficeScreen(page, shirt);
}

test('Ana e Bruno entram no Escritório Demo e cada um vê o outro andar @local', async ({
  browser,
}) => {
  const [ana, bruno] = await Promise.all([
    logIn(browser, 'ana@demo.local', 'teal'),
    logIn(browser, 'bruno@demo.local', 'orange'),
  ]);
  try {
    await ana.enter('Escritório Demo');
    await bruno.enter('Escritório Demo', BESIDE_SPAWN);
    await Promise.all([ana.zoomOut(), bruno.zoomOut()]);
    await ana.expectToSee(bruno);
    await bruno.expectToSee(ana);

    // Pelo teclado, depois de usar o chat: as teclas têm de continuar andando.
    await bruno.openTab('Geral');
    await bruno.page.keyboard.press('KeyW');
    bruno.at = { x: BESIDE_SPAWN.x, y: BESIDE_SPAWN.y - 1 };
    await ana.expectToSee(bruno);

    // Pelo clique. São 15 tiles, quase 4 s: Bruno a vê andar, não pular. Mede o tempo, e não onde ela
    // está num instante: numa máquina lenta, a foto da tela sai tarde.
    const lounge = { x: 12, y: 20 };
    const start = Date.now();
    await ana.walkTo(lounge);
    await bruno.expectNotToSee(ana, SPAWN);
    await bruno.expectToSee(ana, lounge);
    expect(Date.now() - start).toBeGreaterThan(3000);
    await ana.expectZone('Lounge');
  } finally {
    // As contas são fixas: quem só cai volta para onde estava, e a nova tentativa começaria errada.
    await Promise.allSettled([ana.leave(), bruno.leave()]);
  }
});

test('mensagem no Geral aparece para os dois, no painel e no balão, sempre como texto', async ({
  pair: { ana, bruno },
}) => {
  const html = '<img src=x onerror="document.title=1"><b>Oi, Bruno!</b>';
  expect(await bruno.seesSpeechOf(ana)).toBe(false);
  await ana.say(html);

  for (const person of [ana, bruno]) {
    await expect(person.messages.getByText(html, { exact: true })).toBeVisible();
    await expect(person.messages.locator('img, b')).toHaveCount(0);
    await expect.poll(() => person.seesSpeechOf(ana), 'balão da Ana').toBe(true);
  }
});

test('mensagem privada avisa quem recebe, tem resposta e não vira balão', async ({
  pair: { ana, bruno },
}) => {
  await bruno.chat.getByRole('button', { name: 'Minimizar chat' }).click();
  await ana.openTab('Privado');
  await ana.chat.getByRole('button', { name: /^Bruno/ }).click();
  await ana.say('Tem um minuto?');

  await bruno.page.getByRole('button', { name: 'Abrir chat (1 não lida)' }).click();
  expect(await bruno.seesSpeechOf(ana)).toBe(false);
  await expect(bruno.messages.getByText('Tem um minuto?')).toHaveCount(0); // não vai para o Geral
  await bruno.openTab('Privado');
  await bruno.chat.getByRole('button', { name: /^Ana/ }).click();
  await expect(bruno.messages.getByText('Tem um minuto?')).toBeVisible();
  await bruno.say('Já vou aí');
  await expect(ana.messages.getByText('Já vou aí')).toBeVisible();
});

test('mensagem privada para quem não está no escritório espera por ele na conversa', async ({
  pair: { officeName, ana, bruno },
}) => {
  await bruno.leave();
  await ana.openTab('Privado');
  const person = ana.chat.getByRole('button', { name: /^Bruno/ });
  await expect(person).toContainText('ausente');
  await person.click();
  await ana.say('Me procura quando chegar?');
  await expect(ana.messages.getByText('Me procura quando chegar?')).toBeVisible();

  await bruno.enter(officeName, BESIDE_SPAWN);
  await bruno.openTab('Privado');
  await bruno.chat.getByRole('button', { name: /^Ana/ }).click();
  await expect(bruno.messages.getByText('Me procura quando chegar?')).toBeVisible();
});

test('com todos parados o jogo desenha menos, e com alguém andando desenha todos os quadros', async ({
  pair: { ana, bruno },
}) => {
  await expect.poll(async () => (await ana.drawingRate()).perSecond).toBeLessThan(40);

  const walk = bruno.walkTo({ x: 24, y: 20 });
  await expect.poll(async () => (await ana.drawingRate()).share).toBeGreaterThan(0.9);
  await walk;
  await ana.expectToSee(bruno);
  await expect.poll(async () => (await ana.drawingRate()).perSecond).toBeLessThan(40);
});
