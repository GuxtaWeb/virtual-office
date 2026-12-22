import { createOfficeInputSchema, loginInputSchema, registerInputSchema } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import {
  FIELD_SPECS,
  describeError,
  fieldErrorsFromDetails,
  formErrorsFromApi,
  issueMessage,
  validateForm,
} from './validation';

const REGISTER_FIELDS = {
  displayName: FIELD_SPECS.displayName,
  email: FIELD_SPECS.email,
  password: FIELD_SPECS.newPassword,
};
const LOGIN_FIELDS = { email: FIELD_SPECS.email, password: FIELD_SPECS.password };

describe('validateForm() com os schemas do @vo/shared', () => {
  it('devolve os dados normalizados pelo schema quando tudo está certo', () => {
    const result = validateForm(
      registerInputSchema,
      { displayName: '  Carla ', email: ' Carla@Exemplo.com ', password: 'segredo-forte-1' },
      REGISTER_FIELDS,
    );
    expect(result).toEqual({
      ok: true,
      data: { displayName: 'Carla', email: 'carla@exemplo.com', password: 'segredo-forte-1' },
    });
  });

  it('campo vazio pede o valor, em pt-BR', () => {
    const result = validateForm(loginInputSchema, { email: '  ', password: '' }, LOGIN_FIELDS);
    expect(result).toEqual({
      ok: false,
      fieldErrors: { email: 'Informe o seu e-mail.', password: 'Informe a sua senha.' },
    });
  });

  it('traduz e-mail inválido, senha curta e nome curto', () => {
    const result = validateForm(
      registerInputSchema,
      { displayName: 'C', email: 'carla@', password: '1234567' },
      REGISTER_FIELDS,
    );
    expect(result).toEqual({
      ok: false,
      fieldErrors: {
        displayName: 'O nome precisa de pelo menos 2 caracteres.',
        email: 'Informe um e-mail válido, como nome@empresa.com.',
        password: 'A senha precisa de pelo menos 8 caracteres.',
      },
    });
  });

  it('traduz o limite máximo', () => {
    const result = validateForm(
      createOfficeInputSchema,
      { name: 'x'.repeat(49) },
      {
        name: FIELD_SPECS.officeName,
      },
    );
    expect(result).toEqual({
      ok: false,
      fieldErrors: { name: 'O nome do escritório pode ter no máximo 48 caracteres.' },
    });
  });
});

describe('issueMessage()', () => {
  it('cobre os códigos do zod sem cair em inglês', () => {
    const spec = FIELD_SPECS.displayName;
    expect(issueMessage({ path: ['displayName'], code: 'invalid_type' }, spec)).toBe(
      'Informe o seu nome.',
    );
    expect(issueMessage({ path: ['displayName'], code: 'too_small', minimum: 1 }, spec)).toBe(
      'Informe o seu nome.',
    );
    expect(issueMessage({ path: ['displayName'], code: 'custom', message: 'Too bad' }, spec)).toBe(
      'Confira o nome.',
    );
  });
});

describe('fieldErrorsFromDetails()', () => {
  it('leva as issues do VALIDATION_FAILED da API para os campos', () => {
    const details = [
      {
        code: 'too_small',
        origin: 'string',
        minimum: 8,
        inclusive: true,
        path: ['password'],
        message: 'a senha precisa de pelo menos 8 caracteres',
      },
      { code: 'invalid_format', format: 'email', path: ['email'], message: 'e-mail inválido' },
    ];
    expect(fieldErrorsFromDetails(details, REGISTER_FIELDS)).toEqual({
      fieldErrors: {
        password: 'A senha precisa de pelo menos 8 caracteres.',
        email: 'Informe um e-mail válido, como nome@empresa.com.',
      },
      unmatched: false,
    });
  });

  it('avisa quando sobra issue sem campo e ignora detalhes que não são issues', () => {
    expect(fieldErrorsFromDetails([{ path: ['outro'], code: 'custom' }], LOGIN_FIELDS)).toEqual({
      fieldErrors: {},
      unmatched: true,
    });
    expect(fieldErrorsFromDetails({ field: 'email' }, LOGIN_FIELDS)).toEqual({
      fieldErrors: {},
      unmatched: true,
    });
  });
});

describe('describeError()', () => {
  it('usa a mensagem própria do código quando existe', () => {
    const err = new ApiError(401, 'INVALID_CREDENTIALS', 'Credenciais inválidas.');
    expect(describeError(err, { INVALID_CREDENTIALS: 'E-mail ou senha incorretos.' })).toBe(
      'E-mail ou senha incorretos.',
    );
  });

  it('senão, a mensagem da API (já em pt-BR)', () => {
    const err = new ApiError(404, 'NOT_FOUND', 'Escritório não encontrado.');
    expect(describeError(err)).toBe('Escritório não encontrado.');
  });

  it('rede fora mostra o aviso de conexão, mesmo com mensagem própria para INTERNAL', () => {
    const err = new ApiError(0, 'INTERNAL', 'Não foi possível falar com o servidor.');
    expect(describeError(err, { INTERNAL: 'Erro no servidor.' })).toBe(
      'Não foi possível falar com o servidor.',
    );
  });

  it('erro que não é da API não vaza detalhes', () => {
    expect(describeError(new TypeError('x is undefined'))).toBe(
      'Algo deu errado. Tente de novo em instantes.',
    );
  });
});

describe('formErrorsFromApi()', () => {
  it('VALIDATION_FAILED com issues dos campos vira erro por campo, sem alerta geral', () => {
    const err = new ApiError(400, 'VALIDATION_FAILED', 'Dados inválidos.', [
      { code: 'too_small', minimum: 8, path: ['password'], message: 'curta' },
    ]);
    expect(formErrorsFromApi(err, REGISTER_FIELDS)).toEqual({
      fieldErrors: { password: 'A senha precisa de pelo menos 8 caracteres.' },
      formError: null,
    });
  });

  it('VALIDATION_FAILED sem campo conhecido vira alerta geral', () => {
    const err = new ApiError(400, 'VALIDATION_FAILED', 'Dados inválidos.', [
      { code: 'custom', path: [], message: 'x' },
    ]);
    expect(
      formErrorsFromApi(err, REGISTER_FIELDS, { VALIDATION_FAILED: 'Confira os dados.' }),
    ).toEqual({ fieldErrors: {}, formError: 'Confira os dados.' });
  });

  it('outros erros viram alerta geral com a mensagem própria do código', () => {
    const err = new ApiError(429, 'RATE_LIMITED', 'Too many requests');
    expect(formErrorsFromApi(err, LOGIN_FIELDS, { RATE_LIMITED: 'Espere um minuto.' })).toEqual({
      fieldErrors: {},
      formError: 'Espere um minuto.',
    });
  });
});
