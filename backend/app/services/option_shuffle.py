"""Embaralha alternativas de francês uma vez e guarda a ordem na lição.

A resposta continua sendo o texto da opção, não a posição. A ordem fica no
conteúdo persistido para o refresh não sortear de novo. Uma lição nova pode
receber outra ordem.
"""

from __future__ import annotations

import copy
import random
from typing import Any


def persist_french_option_order(payload: dict[str, Any], language_code: str) -> dict[str, Any]:
    if language_code != "fr" or not isinstance(payload, dict):
        return payload
    if payload.get("option_order_persisted"):
        return payload
    data = copy.deepcopy(payload)
    _shuffle_options(data)
    data["option_order_persisted"] = True
    return data


def _shuffle_options(node: Any) -> None:
    if isinstance(node, dict):
        options = node.get("options")
        if isinstance(options, list) and len(options) > 1 and all(isinstance(item, str) for item in options):
            shuffled = list(options)
            random.shuffle(shuffled)
            node["options"] = shuffled
        for value in node.values():
            _shuffle_options(value)
    elif isinstance(node, list):
        for item in node:
            _shuffle_options(item)
