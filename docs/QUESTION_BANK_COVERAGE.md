# Cobertura do banco estático

Fonte: `app.services.question_bank_audit.static_bank_coverage`, executado em 2026-12-17 no código desta branch. Não houve geração por API.

Meta de referência: 200 itens por idioma e faixa. O relatório não completa essa meta com paráfrase.

## Totais medidos

- 8 idiomas × 4 faixas = 32 células.
- Exercícios de gramática no banco estático: **128**.
- Itens de vocabulário no banco estático: **272**.
- Células de gramática abaixo de 200: **32 de 32**.

Cada célula de gramática fica abaixo da meta. O déficit não foi preenchido. Gerar milhares de itens por modelo pago continua fora desta entrega.

Leitura e escuta do modo mock usam um texto ou roteiro por faixa, com poucas questões objetivas montadas na geração. Isso também não chega a 200 variantes por bloco.

## Como repetir

```powershell
cd backend
.\.venv\Scripts\python.exe -c "from app.services.question_bank_audit import static_bank_coverage; import json; print(json.dumps(static_bank_coverage(), ensure_ascii=False, indent=2))"
```
