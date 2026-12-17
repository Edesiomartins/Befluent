# Migration e rollback

Não há migration Alembic nesta etapa. Nenhuma tabela foi criada, alterada ou apagada. Usuários, nivelamentos, lições e progresso antigo permanecem.

## Por que não houve migration

O contrato de conclusão é calculado na leitura:

- exercícios e questões já estão em `lessons.content_json`;
- respostas objetivas já estão em `lesson_activity_attempts`;
- textos já estão em `writing_submissions`;
- o bloco concluído já está em `curriculum_blocks.status`.

## Rollback do código

1. Não fazer deploy desta branch, ou voltar o deploy para o commit anterior em `main`.
2. Ordem se um dia esta branch subir: backend primeiro, frontend depois, como no `backend/README.md`, porque `NEXT_PUBLIC_API_URL` entra no build.
3. Reverter o backend para a revisão anterior remove a trava. Blocos voltam a concluir sem tentativa. Os dados gravados por conclusões já feitas não precisam de script: status `completed` continua válido.
4. Não há `downgrade` de schema para rodar. Não executar `DROP`, `TRUNCATE` nem `stamp`.

## Configuração nova, opcional

- `PROMOTION_CHECKPOINT_STREAK` (padrão 2)
- `PROMOTION_MIN_ACCURACY` (padrão 0.80)

Se as variáveis não existirem no Coolify, o padrão atual permanece. Não é obrigatório alterá-las.
