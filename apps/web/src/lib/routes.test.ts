import { describe, expect, it } from 'vitest';
import {
  AFTER_LOGIN_PATH,
  adminPath,
  firstParam,
  invitePath,
  isProtectedPath,
  loginPath,
  officePath,
  registerPath,
  safeNextPath,
} from './routes';

describe('safeNextPath()', () => {
  it('aceita caminhos internos, com query e âncora', () => {
    expect(safeNextPath('/offices')).toBe('/offices');
    expect(safeNextPath('/offices/demo-office')).toBe('/offices/demo-office');
    expect(safeNextPath('/avatar?aba=cabelo#topo')).toBe('/avatar?aba=cabelo#topo');
  });

  it('sem valor, volta para a lista de escritórios', () => {
    expect(AFTER_LOGIN_PATH).toBe('/offices');
    expect(safeNextPath(undefined)).toBe('/offices');
    expect(safeNextPath(null)).toBe('/offices');
    expect(safeNextPath('')).toBe('/offices');
  });

  it('recusa endereços de outro site', () => {
    for (const evil of [
      'https://evil.example',
      'http://evil.example/offices',
      '//evil.example',
      '//evil.example/offices',
      '/\\evil.example',
      '\\\\evil.example',
      '/\t/evil.example',
      '/\n/evil.example',
      ' //evil.example',
      '/..//evil.example',
      '/.//evil.example',
      'javascript:alert(1)',
      'data:text/html,oi',
    ]) {
      expect(safeNextPath(evil), evil).toBe('/offices');
    }
  });

  it('recusa caminho relativo (sem a barra inicial)', () => {
    expect(safeNextPath('offices')).toBe('/offices');
    expect(safeNextPath('evil.example/offices')).toBe('/offices');
  });

  it('não volta para o login nem para o cadastro (evita laço)', () => {
    expect(safeNextPath('/login')).toBe('/offices');
    expect(safeNextPath('/login?next=%2Favatar')).toBe('/offices');
    expect(safeNextPath('/register')).toBe('/offices');
  });

  it('usa o primeiro valor quando a query traz o parâmetro repetido', () => {
    expect(safeNextPath(['/avatar', '/offices/x'])).toBe('/avatar');
    expect(safeNextPath(['https://evil.example'])).toBe('/offices');
  });

  it('aceita outro destino padrão', () => {
    expect(safeNextPath('//evil.example', '/')).toBe('/');
  });
});

describe('loginPath() e registerPath()', () => {
  it('codificam o destino em next', () => {
    expect(loginPath('/offices/demo-office')).toBe('/login?next=%2Foffices%2Fdemo-office');
    expect(registerPath('/avatar?aba=1')).toBe('/register?next=%2Favatar%3Faba%3D1');
  });

  it('sem destino (ou com o destino padrão), não poluem a URL', () => {
    expect(loginPath()).toBe('/login');
    expect(loginPath('/offices')).toBe('/login');
    expect(registerPath(undefined)).toBe('/register');
  });

  it('nunca carregam um destino externo', () => {
    expect(loginPath('https://evil.example')).toBe('/login');
  });
});

describe('isProtectedPath()', () => {
  it('protege escritórios, avatar e administração', () => {
    for (const path of ['/offices', '/offices/', '/offices/demo-office', '/avatar', '/admin/x']) {
      expect(isProtectedPath(path), path).toBe(true);
    }
  });

  it('deixa as páginas públicas livres', () => {
    for (const path of ['/', '/demo', '/login', '/register', '/officesx', '/avatars', '']) {
      expect(isProtectedPath(path), path).toBe(false);
    }
  });
});

describe('adminPath() e invitePath()', () => {
  it('codificam o id e o token', () => {
    expect(adminPath('demo-office')).toBe('/admin/demo-office');
    expect(invitePath('a/b')).toBe('/invites/a%2Fb');
  });

  it('o convite abre sem login; as pessoas do escritório, não', () => {
    expect(isProtectedPath(invitePath('abc'))).toBe(false);
    expect(isProtectedPath(adminPath('demo-office'))).toBe(true);
  });
});

describe('officePath()', () => {
  it('codifica o id', () => {
    expect(officePath('demo-office')).toBe('/offices/demo-office');
    expect(officePath('a/b?c')).toBe('/offices/a%2Fb%3Fc');
  });
});

describe('firstParam()', () => {
  it('pega o primeiro valor de um parâmetro de searchParams', () => {
    expect(firstParam('/avatar')).toBe('/avatar');
    expect(firstParam(['/a', '/b'])).toBe('/a');
    expect(firstParam([])).toBeUndefined();
    expect(firstParam(undefined)).toBeUndefined();
  });
});
