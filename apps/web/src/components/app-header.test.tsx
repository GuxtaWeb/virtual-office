// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANA, createFetchRouter, noContent } from '@/lib/testing';

type HeaderModule = typeof import('./app-header');
type StoreModule = typeof import('@/lib/session-store');

let AppHeader: HeaderModule['AppHeader'];
let store: StoreModule;

beforeEach(async () => {
  vi.resetModules();
  ({ AppHeader } = await import('./app-header'));
  store = await import('@/lib/session-store');
});

afterEach(cleanup);

describe('AppHeader', () => {
  it('mostra quem está na conta, o link do avatar e sai da conta', async () => {
    const fetchMock = createFetchRouter({ 'POST /auth/logout': noContent });
    vi.stubGlobal('fetch', fetchMock);
    store.useSession.setState({ status: 'authenticated', user: ANA, endedBy: null });
    render(<AppHeader />);

    expect(screen.getByText('Ana')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Virtual Office' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Seu avatar' }).getAttribute('href')).toBe('/avatar');

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(store.useSession.getState()).toMatchObject({
      status: 'anonymous',
      user: null,
      endedBy: 'logout',
    });
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/auth\/logout$/),
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});
