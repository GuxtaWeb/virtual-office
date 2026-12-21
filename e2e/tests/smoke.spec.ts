import { expect, test } from '@playwright/test';

test.describe('@smoke', () => {
  test('a página inicial mostra o produto e o link Entrar', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Virtual Office').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
  });

  test('o escritório demo monta o canvas do jogo sem erros', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/offices/demo');
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 30_000 });
    expect(errors).toEqual([]);
  });
});
