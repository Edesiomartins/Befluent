# Motor de aprendizagem

O BeFluent não passou a ter um motor paralelo. A conclusão nova fica em `app/services/activity_completion.py` e chama os registros que já existiam.

## Estados

Execução, avaliação e domínio saem juntos na resposta, mas não são a mesma coisa.

- Execução: a atividade foi aberta, respondida ou o bloco foi fechado.
- Avaliação: há tentativa corrigida, ainda falta resposta, ou não havia o que avaliar.
- Domínio: continua com o Teaching Engine. Fechar o bloco não grava `mastered`.

## Onde olhar

- Conclusão: `docs/ACTIVITY_COMPLETION.md`
- Promoção: `docs/CEFR_PROGRESSION.md`
- Contagem: `docs/LANGUAGE_POLICIES.md`
- Revisão: `docs/MEMORY_AND_REVIEW.md`
- Banco: `docs/QUESTION_BANK_COVERAGE.md`
- Auditoria: `docs/BEFLUENT_V2_AUDIT.md`

## Limite consciente

Conversação com objetivo comunicativo, nota de pronúncia fonética e redistribuição automática da sessão por habilidade fraca não foram implementadas nesta branch. O código anterior desses fluxos permanece.
