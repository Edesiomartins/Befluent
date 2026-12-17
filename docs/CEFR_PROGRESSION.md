# Progressão CEFR

## Regra em vigor

`evaluate_promotion` promove só as semanas ainda pendentes quando:

- há checkpoints consecutivos suficientes (padrão: 2);
- os dois últimos foram feitos na mesma faixa;
- cada um tem acerto individual de pelo menos 80%.

Não é a média dos dois. Um checkpoint em 75% e outro em 90% não promove.

Os limiares vêm de `PROMOTION_CHECKPOINT_STREAK` e `PROMOTION_MIN_ACCURACY` nas configurações. O padrão continua 2 e 0.80. Semanas e blocos já concluídos não são reescritos.

Tempo de uso, quantidade de aulas e pontos não promovem. Um resultado fraco isolado não rebaixa o aluno: a função simplesmente não promove.

## O que a conclusão de bloco não faz

Fechar um bloco grava execução. `mastery_status` no contrato de conclusão descreve as tentativas objetivas daquela lição. Ele não chama `evaluate_mastery` e não marca o objetivo como dominado.

Habilidade sem evidência permanece `not_started` nesse contrato, não zero.
