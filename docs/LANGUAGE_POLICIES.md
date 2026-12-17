# Política de contagem e de idioma

## Autoridade

`backend/app/services/language_units.py` define a contagem. `frontend/lib/language-units.ts` repete a mesma regra para o contador enquanto o aluno escreve. A correção oficial continua sendo a do `POST /api/v1/writing`, que devolve `word_count`, `unit` e `unit_label_pt`.

Os testes `backend/tests/test_activity_completion.py` e `frontend/tests/language-units.test.ts` usam os mesmos exemplos.

## Regras

- Inglês, espanhol, francês, italiano, alemão e latim: palavras. Contração (`don't`), elisão (`l'école`, `d'accordo`) e hífen (`well-known`) contam como uma palavra. Composto alemão sem espaço conta como uma palavra.
- Japonês e mandarim: caracteres de hiragana, katakana e hanzi/kanji. Texto só em letras latinas conta 0 caracteres. A interface diz “caracteres”, não “palavras”.
- A meta de escrita desses dois idiomas é o dobro da meta em palavras da mesma faixa. Não é uma conversão universal científica; é um ajuste para a unidade deixar de ser a mesma contagem de palavras do inglês.

## Idiomas do produto

`en`, `es-ES`, `fr`, `it`, `de`, `ja`, `zh-CN`, `la`.

Instrução e explicação de apoio continuam em português quando o contrato de idioma do aluno permite. O conteúdo alvo não é substituído por inglês quando o idioma pedido não tem banco.

## O que esta etapa não unificou

A avaliação heurística de escrita ainda usa a tokenização antiga para diversidade lexical. A faixa exibida ao aluno e o `within_range` usam a contagem nova. Pronúncia, áudio e conversa não passaram a ter uma métrica fonética nova.
