"""Auditoria do banco estático de atividades.

Conta o que já existe no código. Não gera itens e não chama provedor de IA.
A meta de 200 variantes por bloco aplicável é um alvo de cobertura, não um
preenchimento artificial.
"""

from __future__ import annotations

from app.services.lesson_bank import (
    BAND_BEGINNER,
    BAND_ELEMENTARY,
    BAND_INTERMEDIATE,
    BAND_UPPER,
    SUPPORTED_LANGUAGES,
    grammar_exercises,
    vocabulary,
)

TARGET_PER_BLOCK = 200
_BANDS = (BAND_BEGINNER, BAND_ELEMENTARY, BAND_INTERMEDIATE, BAND_UPPER)


def static_bank_coverage() -> dict:
    rows: list[dict] = []
    for language_code in SUPPORTED_LANGUAGES:
        for band in _BANDS:
            grammar_count = len(grammar_exercises(language_code, band))
            vocabulary_count = len(vocabulary(language_code, band))
            rows.append(
                {
                    "language_code": language_code,
                    "band": band,
                    "grammar_exercises": grammar_count,
                    "vocabulary_items": vocabulary_count,
                    "grammar_deficit_vs_target": max(0, TARGET_PER_BLOCK - grammar_count),
                    "vocabulary_deficit_vs_target": max(0, TARGET_PER_BLOCK - vocabulary_count),
                }
            )
    grammar_total = sum(row["grammar_exercises"] for row in rows)
    vocabulary_total = sum(row["vocabulary_items"] for row in rows)
    return {
        "target_per_language_band": TARGET_PER_BLOCK,
        "rows": rows,
        "grammar_exercises_total": grammar_total,
        "vocabulary_items_total": vocabulary_total,
        "bands_below_grammar_target": sum(1 for row in rows if row["grammar_deficit_vs_target"] > 0),
        "note": (
            "Contagem do banco estático por idioma e faixa. "
            "Não inclui variantes geradas, duplicadas ou ainda não editoradas."
        ),
    }
