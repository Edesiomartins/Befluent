# BeFluent v2 — auditoria técnica e pedagógica

Data da inspeção: 2026-12-17. Branch de trabalho: `feature/befluent-learning-engine-v2`.

Esta auditoria descreve o que o repositório realmente faz. Ela não trata código desejado como código existente.

## Arquitetura encontrada

- Frontend: Next.js 15.5.22, React 19.1, TypeScript, Tailwind 4, Vitest 4, Playwright.
- Backend: FastAPI 0.116.1, SQLAlchemy 2.0.41, Alembic 1.16.4, Pydantic 2.11.7, pytest 8.4.1.
- Banco: PostgreSQL 18 em produção (README e Compose). Os testes usam SQLite em memória.
- IA, STT e TTS continuam modulares, com modo mock por padrão.
- Autenticação: cookie HTTP-only `befluent_session`. Não foi alterada.
- Não há migration nova nesta etapa. O contrato de conclusão é calculado a partir de tabelas que já existem (`lessons`, `lesson_activity_attempts`, `writing_submissions`, `curriculum_blocks`).

O cronograma (`progression.py`, `curriculum.py`) gera ou recupera uma lição por bloco. O Teaching Engine (objetivos, evidência, domínio) convive com o fluxo legado de lições. Conclusão de bloco e domínio de objetivo já eram conceitos separados no modelo: `LearningEvidence` existe justamente porque “clicou em concluir” não gera evidência.

## Fluxos de aprendizagem

1. O aluno abre o dia em `/cronograma/dia/[id]`.
2. `POST /api/v1/curriculum/block/{id}/start` cria ou reabre a lição. Reabrir não gera outra lição.
3. Gramática, leitura e escuta respondem por `POST /api/v1/lessons/{id}/objective-answers`. O gabarito fica no servidor.
4. Escrita vai para `POST /api/v1/writing` e grava `WritingSubmission`.
5. Vocabulário do cronograma usa o ciclo lexical do Teaching Engine quando há sessão.
6. `POST /api/v1/curriculum/block/{id}/complete` fechava o bloco, a sessão e, no último bloco, o dia.

`useLesson` pede `POST /api/v1/lessons/generate`. Se já existe prática ativa do mesmo modo e idioma, o backend devolve essa lição (`resumed: true`) em vez de gerar outra.

## Funcionalidades que já existiam

- Nivelamento adaptativo, checkpoints e promoção do restante do cronograma.
- Separação entre conclusão e domínio no Teaching Engine (`MasteryState`, `LearningEvidence`).
- Feedback pedagógico de questões objetivas (`answer_feedback.py`), com retry em variante.
- Revisão espaçada simples e substituível (`SimpleScheduler`).
- Banco estático por idioma, incluindo japonês, mandarim e latim eclesiástico.
- Relatório de lição (`lesson_report.py`) e boletim.
- Dashboard com ação “Continuar a missão de hoje”.
- Idempotência da matrícula lexical: concluir de novo não duplica o termo.

## Problemas confirmados

- Só a gramática desabilitava “Concluir e avançar” até resolver os exercícios. Leitura, escuta e escrita nasciam com o botão habilitado.
- `POST /curriculum/block/{id}/complete` marcava o bloco sem olhar tentativas, mesmo que a lição já tivesse exercícios ou uma proposta de escrita.
- O mesmo endpoint aceitava `score` enviado pelo cliente.
- A sequência era obrigatória para iniciar o bloco, não para concluí-lo. Um bloco posterior podia ser concluído direto pela API.
- `completeLesson()` engolia qualquer erro de rede. Vários fluxos tratavam qualquer HTTP 409 como “já concluído”.
- A promoção estava documentada como média de 80%. O código já exigia 80% em cada um dos dois checkpoints.
- A contagem de escrita do frontend era `split` por espaço. O backend usava outra tokenização e quebrava hífen. Japonês e mandarim eram contados como se houvesse palavras separadas por espaço.

## Problemas descartados após a inspeção

- Duplicar item de revisão ao concluir o bloco duas vezes. `lesson_thread.enroll` já ignora termo existente.
- `useLesson` gerar outra aula a cada refresh da prática avulsa. O generate já retoma a lição ativa.
- O Teaching Engine transformar aula concluída em `mastered`. `evaluate_mastery` continua sendo a única autoridade de domínio, e os testes antigos cobrem isso.
- Troca silenciosa do provedor de IA. O mock permanece.

## Riscos

- Conversação, pronúncia e vocabulário do cronograma ainda podem ser concluídos sem uma tentativa oral ou lexical verificável. O servidor só bloqueia o que já consegue provar: questão objetiva com gabarito e produção escrita salva.
- Lições antigas já marcadas como `completed` continuam concluídas. A trava vale para conclusões novas.
- A meta de 200 atividades por bloco não é atingida pelo banco estático. Ver `QUESTION_BANK_COVERAGE.md`.
- Não houve deploy. Produção só muda depois de um deploy explícito, backend antes do frontend.

## Dependências entre módulos

`curriculum.finish_block` → `activity_completion.assess_block_completion` → tentativas e submissões → `progression.complete_block` → sessão, lição, fila lexical.

`lessons.complete_lesson` usa o mesmo avaliador. O frontend só habilita o botão do cronograma quando esse contrato vem no `start` e diz `can_complete`.

## Cobertura de testes antes desta etapa

A suíte já existia (pytest, Vitest, um spec Playwright). O resultado numérico desta rodada está em `TEST_RESULTS.md`. Não usei resultado simulado.

## Estratégia executada

1. Auditoria e branch `feature/befluent-learning-engine-v2`.
2. Contrato de conclusão no backend, idempotência e trava de sequência na conclusão.
3. Frontend deixa de tratar 409 genérico como sucesso e mostra falha de salvamento.
4. Contagem de texto única para os idiomas do projeto.
5. Limiares de promoção configuráveis, sem mudar o padrão (2 checkpoints, 80% cada).
6. Auditoria do banco estático, sem gerar itens por API paga.

## Critérios de aceitação por fase

| Fase | Critério desta entrega | Estado |
| --- | --- | --- |
| 0 Auditoria | Documento fiel ao código | Feito |
| 1 Conclusão e salvamento | Backend recusa bloco objetivo ou escrito sem execução; repetir não duplica a fila | Feito e testado |
| 1 Retomada | Prática avulsa ativa é reaberta | Já existia |
| 2 Feedback e variante | Feedback objetivo e retry já saem do servidor | Já existia; não foi reescrito |
| 3 Memória | Fila existente preservada; auditoria de cobertura criada | Parcial |
| 4 CEFR | Regra real documentada e limiar configurável | Feito sem mudar o padrão |
| 5 Escrita e idiomas | Contagem oficial compartilhada | Feito para contagem; correção oral completa não |
| 6 Dashboard | Ação principal de continuar já existe | Já existia |
| 7 Desempenho | Sem mudança medida de consulta ou latência | Pendente |
| 8 Testes | Novos testes de conclusão, contagem e falha de salvamento | Feito na suíte atual |
| 9 Documentação | Documentos desta pasta | Feito, com limites explícitos |
