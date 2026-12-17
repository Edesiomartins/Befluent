# Resultados de teste — 2026-12-17

Ambiente: Windows, Python 3.11.15 do `.venv` do backend, Node do frontend. O pacote `lingua-language-detector` 2.2.0, pinado no `requirements.txt`, não tem wheel para este Python. Para conseguir importar a suíte, o venv local recebeu a 2.1.1. O `requirements.txt` não foi alterado. Nenhuma chamada paga de IA foi feita; os testes usam o mock.

## Backend

Suíte completa (`python -m pytest -q --tb=line`), antes do ajuste do teste de idempotência:

- Aprovados na barra de progresso: 1910
- Reprovado: 1
- Ignorados: 5

O único reprovado foi `tests/test_language_progress.py::test_conclusao_de_licao_nao_duplica_evento`. Ele esperava HTTP 409 na segunda conclusão da lição. A API agora responde 200 com `idempotent: true` e não grava o evento de novo. O teste foi atualizado para esse contrato e, executado sozinho, passou.

A suíte completa não foi rodada outra vez depois dessa correção de uma asserção. Durou cerca de 25 minutos na primeira vez.

Ignorados, pelos `pytest.skip` que fecham a conta de 5:

- `test_retry_antirrepeticao.py`: “MCQ não encontrada no slice”, “MCQ não encontrada”, “Sem variante segura para exercitar ERROR_REPAIRED”.
- `test_reset_test_user_learning_postgres.py` (2 testes): `POSTGRES_TEST_URL` não estava configurada. A checagem de segurança no PostgreSQL não rodou.

Não houve teste desabilitado para a suíte passar.

## Frontend

- `npm test`: 56 arquivos, 412 testes aprovados, 0 reprovados.
- `npx tsc --noEmit`: saiu com código 0.
- Playwright (`npm run test:e2e`) não foi executado. As jornadas de navegador pedidas na fase 8 não têm evidência desta rodada.
- `npm run build`: compilou com sucesso (`Compiled successfully`, código de saída 0).

## O que estes testes cobrem de novo

- Bloco de gramática não conclui sem resposta e conclui depois de um erro, sem virar domínio.
- Segunda conclusão não duplica a fila.
- Bloco fora de ordem responde 409 `curriculum_block_locked`.
- Escrita exige texto salvo.
- Contagem de `don't`, `well-known`, `l'école`, `d'accordo`, composto alemão, japonês, mandarim e latim.
- HTTP 409 genérico não é tratado como conclusão já feita.
