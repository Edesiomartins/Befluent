"""Contagem oficial de texto por idioma.

O backend é a autoridade. O frontend reproduz as mesmas regras em
`frontend/lib/language-units.ts`. Os testes dos dois lados usam os mesmos
exemplos.

Japonês e mandarim contam caracteres de escrita (kana, kanji, hanzi),
não palavras separadas por espaço. Os demais idiomas do BeFluent contam
palavras, preservando contração, elisão, hífen e composto.
"""

from __future__ import annotations

import re

CHARACTER_LANGUAGES = frozenset({"ja", "zh-CN", "zh", "zh-TW"})

_CHARACTER = re.compile(r"[\u3040-\u30ff\u31f0-\u31ff\u3400-\u9fff\uf900-\ufaff]")
_WORD = re.compile(
    r"[0-9A-Za-zÀ-ÖØ-öø-ÿĀ-žŒœß]+(?:['’-][0-9A-Za-zÀ-ÖØ-öø-ÿĀ-žŒœß]+)*"
)


def count_language_units(text: str, language_code: str | None) -> dict:
    """Devolve a contagem oficial e a unidade que a interface deve mostrar."""
    cleaned = (text or "").strip()
    code = (language_code or "").strip()
    if code in CHARACTER_LANGUAGES:
        count = len(_CHARACTER.findall(cleaned))
        return {
            "count": count,
            "unit": "characters",
            "unit_label_pt": "caracteres",
        }
    count = len(_WORD.findall(cleaned))
    return {
        "count": count,
        "unit": "words",
        "unit_label_pt": "palavras",
    }
