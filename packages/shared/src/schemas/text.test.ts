import { describe, expect, it } from 'vitest';
import { zoneDefSchema } from '../map.js';
import { displayNameSchema } from './auth.js';
import { chatHistoryQuerySchema, chatSendInputSchema, chatTextSchema } from './chat.js';
import { officeNameSchema } from './office.js';

const NUL = '\u0000';

describe('nomes', () => {
  it('tira o que não se vê ou inverte a escrita, que serviria para imitar outra pessoa', () => {
    expect(displayNameSchema.parse('Ana\u200b')).toBe('Ana');
    expect(displayNameSchema.parse('\u202eanA')).toBe('anA');
    expect(displayNameSchema.parse(`An${NUL}a`)).toBe('An a');
    expect(displayNameSchema.parse('Ana\n\n  Souza')).toBe('Ana Souza');
    expect(officeNameSchema.parse('Estúdio\u2066 Aurora')).toBe('Estúdio Aurora');
  });

  it('recusa nome que, sem o invisível, fica vazio ou curto', () => {
    expect(displayNameSchema.safeParse('\u200b\u200b\u200b').success).toBe(false);
    expect(displayNameSchema.safeParse('\u200d\u200d\u200d').success).toBe(false);
    expect(displayNameSchema.safeParse('A\u200b').success).toBe(false);
    expect(officeNameSchema.safeParse('\u3164\u3164').success).toBe(false);
  });

  it('mantém acentos, outros alfabetos e emoji composto', () => {
    for (const name of ['João D’Ávila', '田中 さくら', 'نور', '👩‍💻 Bia', "O'Neil-Silva"]) {
      expect(displayNameSchema.parse(name)).toBe(name);
    }
  });

  it('vale também para o nome das salas no mapa', () => {
    const zone = { id: 'sala', kind: 'OPEN', tiles: [] };
    expect(zoneDefSchema.parse({ ...zone, name: `Sala${NUL} 1\u202e` }).name).toBe('Sala 1');
  });
});

describe('texto do chat', () => {
  it('guarda quebra de linha e tab, e tira os outros controles (o Postgres recusa o nulo)', () => {
    expect(chatTextSchema.parse(`um${NUL}\n\tdois\u0007`)).toBe('um\n\tdois');
    expect(chatTextSchema.parse('oi \u202eotxet')).toBe('oi otxet');
    expect(chatTextSchema.safeParse(NUL).success).toBe(false);
  });

  it('id com caractere nulo é inválido, e não um erro do banco', () => {
    const toUserId = `a${NUL}`;
    expect(chatSendInputSchema.safeParse({ channel: 'DM', toUserId, text: 'oi' }).success).toBe(
      false,
    );
    expect(chatHistoryQuerySchema.safeParse({ channel: 'DM', userId: toUserId }).success).toBe(
      false,
    );
  });
});
