-- Banco separado para os testes de integração (DATABASE_URL_TEST).
-- Roda só na primeira subida do volume do Postgres.
CREATE DATABASE virtual_office_test OWNER vo;
