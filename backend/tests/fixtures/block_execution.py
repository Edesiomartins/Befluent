"""Executa um bloco do cronograma do jeito que a API passa a exigir.

Abrir, responder o que foi atribuído e só então concluir. Testes que
apenas querem avançar a sequência usam isto em vez de pular a execução.
"""

from __future__ import annotations


def satisfy_assigned_activities(client, auth, lesson: dict) -> None:
    lesson_id = lesson.get("lesson_id")
    mode = lesson.get("mode")
    if not lesson_id or not mode:
        return

    if mode == "grammar":
        for index, item in enumerate(lesson.get("exercises") or []):
            if not isinstance(item, dict) or not item.get("options") or not item.get("answer"):
                continue
            response = client.post(
                f"/api/v1/lessons/{lesson_id}/objective-answers",
                headers=auth,
                json={
                    "activity_key": f"grammar:exercise:{index}",
                    "selected_answer": item["answer"],
                },
            )
            assert response.status_code == 200, response.text

    if mode in {"listening", "reading"}:
        for index, item in enumerate(lesson.get("questions") or []):
            if not isinstance(item, dict) or not item.get("options") or not item.get("answer"):
                continue
            response = client.post(
                f"/api/v1/lessons/{lesson_id}/objective-answers",
                headers=auth,
                json={
                    "activity_key": f"{mode}:question:{index}",
                    "selected_answer": item["answer"],
                },
            )
            assert response.status_code == 200, response.text

    if mode == "writing" and lesson.get("prompt"):
        language = lesson.get("language_code") or lesson.get("target_language") or "en"
        minimum = int(lesson.get("min_words") or 25)
        maximum = int(lesson.get("max_words") or minimum + 40)
        if language == "ja":
            text = "あ" * max(minimum, 40)
        elif language in {"zh-CN", "zh"}:
            text = "学" * max(minimum, 40)
        else:
            text = " ".join(["estudo"] * max(minimum, 1))
        response = client.post(
            "/api/v1/writing",
            headers=auth,
            json={
                "language_code": language,
                "prompt": lesson["prompt"],
                "content_text": text,
                "target_level": lesson.get("level") or "A2",
                "min_words": minimum,
                "max_words": max(maximum, minimum),
            },
        )
        assert response.status_code == 200, response.text


def execute_block(client, auth, block_id: str):
    started = client.post(f"/api/v1/curriculum/block/{block_id}/start", headers=auth)
    assert started.status_code == 200, started.text
    satisfy_assigned_activities(client, auth, started.json()["lesson"])
    return client.post(
        f"/api/v1/curriculum/block/{block_id}/complete",
        headers=auth,
        json={},
    )
