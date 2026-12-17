# Memória e revisão

O agendador em uso é `SimpleScheduler`, substituível, não o FSRS.

- `again`: nova oportunidade em 10 minutos, intervalo guardado não cresce.
- `hard`: cerca de 1 dia.
- `good`: o intervalo atual vezes 2.
- `easy`: o intervalo atual vezes 3.

Esses números são parâmetros do agendador simples. Não são apresentados como lei de memória.

Concluir um bloco que introduz léxico continua chamando `lesson_thread.enroll`. Termo já matriculado não gera outra carta. Uma conclusão repetida agora retorna antes dessa matrícula e informa `review_items_added: 0`.

Prática livre e revisão programada já são fluxos diferentes: o bloco de revisão consome a fila e não reinsere o que acabou de revisar. Esta etapa não criou um segundo motor de repetição.

O controle de identidade de questão objetiva já existe em `question_identity.py` e no retry do `lesson_attempts.py`. A janela de exclusão não foi recalibrada aqui.

A auditoria de cobertura está em `QUESTION_BANK_COVERAGE.md`.
