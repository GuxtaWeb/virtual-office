// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '@/lib/session-store';
import { ANA } from '@/lib/testing';
import { AccountNav } from './account-nav';

afterEach(cleanup);

describe('AccountNav (página inicial)', () => {
  it('sem sessão na memória, oferece "Criar conta" e um único "Entrar", sem chamar a API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    useSession.setState({ status: 'loading', user: null, endedBy: null });
    render(<AccountNav />);

    expect(screen.getByRole('link', { name: 'Criar conta' }).getAttribute('href')).toBe(
      '/register',
    );
    const enter = screen.getAllByRole('link', { name: /entrar/i });
    expect(enter).toHaveLength(1);
    expect(enter[0]!.getAttribute('href')).toBe('/login');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('com sessão (voltando de /offices), leva direto aos escritórios', () => {
    useSession.setState({ status: 'authenticated', user: ANA, endedBy: null });
    render(<AccountNav />);
    expect(screen.getByRole('link', { name: 'Meus escritórios' }).getAttribute('href')).toBe(
      '/offices',
    );
    expect(screen.queryByRole('link', { name: /entrar/i })).toBeNull();
  });
});
