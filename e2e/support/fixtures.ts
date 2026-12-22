import { randomUUID } from 'node:crypto';
import { test as base, expect, type Browser } from '@playwright/test';
import {
  DEFAULT_AVATAR,
  type AuthResponse,
  type ClothColorId,
  type InviteDto,
  type OfficeDto,
} from '@vo/shared';
import { API_URL } from './env';
import { BESIDE_SPAWN, OfficeScreen } from './office-screen';

export const PASSWORD = 'senha-do-e2e';
export const newEmail = (name: string) => `${name.toLowerCase()}-${randomUUID()}@e2e.local`;

interface Pair {
  officeId: string;
  officeName: string;
  ana: OfficeScreen;
  bruno: OfficeScreen;
}

/** Conta nova pela API, num navegador próprio, já com a sessão (o cookie fica no contexto). */
async function newPerson(browser: Browser, displayName: string, shirt: ClothColorId) {
  const context = await browser.newContext();
  const registered = await context.request.post(`${API_URL}/api/auth/register`, {
    data: { displayName, email: newEmail(displayName), password: PASSWORD },
  });
  expect(registered.ok()).toBe(true);
  const { accessToken, user } = (await registered.json()) as AuthResponse;
  const headers = { Authorization: `Bearer ${accessToken}` };
  const saved = await context.request.put(`${API_URL}/api/me/avatar`, {
    headers,
    data: { ...DEFAULT_AVATAR, shirt: { style: 'tshirt', color: shirt } },
  });
  expect(saved.ok()).toBe(true);
  const offices = await context.request.get(`${API_URL}/api/offices`, { headers });
  const [office] = (await offices.json()) as OfficeDto[];
  const page = await context.newPage();
  const screen = new OfficeScreen(page, shirt, { userId: user.id, accessToken });
  return { context, user, office: office!, screen };
}

type Person = Awaited<ReturnType<typeof newPerson>>;

const bearer = ({ screen }: Person) => ({
  Authorization: `Bearer ${screen.account!.accessToken}`,
});

/** `guest` aceita um convite de `owner`. */
async function join(owner: Person, guest: Person): Promise<void> {
  const invited = await owner.context.request.post(
    `${API_URL}/api/offices/${owner.office.id}/invites`,
    { headers: bearer(owner), data: {} },
  );
  expect(invited.ok()).toBe(true);
  const { token } = (await invited.json()) as InviteDto;
  const accepted = await guest.context.request.post(`${API_URL}/api/invites/${token}/accept`, {
    headers: bearer(guest),
  });
  expect(accepted.ok()).toBe(true);
}

/**
 * `pair`: Ana e Bruno, contas novas a cada teste, já dentro do escritório da Ana e lado a lado.
 * Como nada é compartilhado, os testes podem rodar em paralelo e se repetir.
 */
export const test = base.extend<{ pair: Pair }>({
  pair: async ({ browser }, use) => {
    const [ana, bruno] = await Promise.all([
      newPerson(browser, 'Ana', 'teal'),
      newPerson(browser, 'Bruno', 'orange'),
    ]);
    await join(ana, bruno);

    await Promise.all([ana.screen.page.goto('/offices'), bruno.screen.page.goto('/offices')]);
    await ana.screen.enter(ana.office.name);
    await bruno.screen.enter(ana.office.name, BESIDE_SPAWN);
    await ana.screen.expectToSee(bruno.screen);
    await bruno.screen.expectToSee(ana.screen);

    await use({
      officeId: ana.office.id,
      officeName: ana.office.name,
      ana: ana.screen,
      bruno: bruno.screen,
    });
    await Promise.all([ana.context.close(), bruno.context.close()]);
  },
});

export { expect };
