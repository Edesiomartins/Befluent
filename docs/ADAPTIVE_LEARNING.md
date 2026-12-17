# Aprendizagem adaptativa

O perfil por habilidade já existe em `UserLanguage`: vocabulário/gramática, leitura, escuta, escrita e fala têm níveis próprios. O Teaching Engine guarda estado por objetivo (`not_started`, `learning`, `practicing`, `needs_remediation`, `retrying`, `mastered`, `needs_review`).

Esta etapa não criou outro perfil. O contrato de conclusão apenas lê as tentativas da lição e devolve um estado de observação. Ausência de tentativa objetiva fica `not_started`, não 0%.

O planejador do cronograma continua sendo `curriculum_generator` mais o fio do dia. Não foi reescrito para redistribuir pronúncia, conversa e escuta a partir de percentuais de dashboard. Fazer isso sem uma medida nova e testada mudaria aulas futuras com uma fórmula ainda não calibrada.

A promoção está em `CEFR_PROGRESSION.md`.
