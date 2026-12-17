# Conclusão de atividade e de bloco

O backend decide se um bloco ou uma lição pode ser concluído. O frontend pode esconder o botão, mas não é a autoridade.

## Contrato

`POST /api/v1/curriculum/block/{id}/start` e `GET /api/v1/curriculum/block/{id}/completion` devolvem:

- `required_activities`, `completed_activities`, `pending_activities`
- `can_complete`
- `completion_reason`: `not_started`, `pending_activities`, `no_required_activities`, `ready` ou `already_completed`
- `blocking_activities`
- `completion_percentage`
- `mastery_status`: vocabulário já usado pelo Teaching Engine (`not_started`, `practicing`, `needs_review`). Conclusão não grava `mastered`.
- `execution_status`: `not_started`, `in_progress`, `submitted`, `completed`
- `assessment_status`: `pending`, `assessed` ou `insufficient_evidence`
- `server_score`: acertos independentes dividido pelas questões objetivas, ou `null`
- `message`: texto em português para o botão desabilitado

`POST /complete` repete esse objeto. Se `can_complete` for falso, responde 409 com o `completion_reason` no código de erro.

## O que é obrigatório

| Modo | Prova aceita |
| --- | --- |
| Gramática | Cada exercício com `options` e `answer` tem tentativa `submitted` |
| Leitura e escuta | Cada questão objetiva tem tentativa `submitted` |
| Escrita | Existe `WritingSubmission` do mesmo aluno, com o mesmo enunciado, texto não vazio e status `assessed` ou `pending` |
| Revisão sem itens devidos | Pode concluir |
| Vocabulário, conversa e pronúncia | Ainda não há prova obrigatória verificável neste contrato |

Errar a questão não impede a conclusão. Impede tratar aquilo como acerto independente. `server_score` só conta acerto na primeira tentativa, sem resposta revelada.

A pontuação enviada no JSON de conclusão é ignorada.

## Sequência e repetição

Concluir um bloco posterior enquanto o anterior está pendente responde 409 `curriculum_block_locked`.

Concluir de novo um bloco já concluído responde 200 com `idempotent: true`. Não altera a pontuação e não matricula o léxico outra vez.

Uma lição já concluída também responde 200 com `idempotent: true`. O código `lesson_already_completed` permanece só no abandono de lição já concluída. HTTP 409 com outro código, como `pending_activities`, é falha.

## Salvamento no cliente

`frontend/lib/save-progress.ts` repete apenas falha de rede e status 408, 429, 500, 502, 503 e 504, no máximo três vezes, com espera de 400 ms, 800 ms e 1600 ms. Não repete 401, 403, 409 nem 422.

O cronograma mostra “Salvando progresso”, “Tentando novamente” e “Aguardando conexão”.
