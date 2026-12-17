"""Autoridade de conclusão de lição e de bloco.

Concluir registra execução. Não promove domínio. O cliente não envia a
decisão: o servidor olha o conteúdo atribuído e as tentativas persistidas.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.curriculum import BlockStatus
from app.models import (
    CurriculumBlock,
    Lesson,
    LessonActivityAttempt,
    WritingSubmission,
)
from app.services.lesson_attempts import make_activity_key

_OBJECTIVE_SURFACES = {
    "grammar": ("exercises", "exercise"),
    "listening": ("questions", "question"),
    "reading": ("questions", "question"),
}


def _objective_item(item: object) -> dict | None:
    if not isinstance(item, dict):
        return None
    options = item.get("options")
    answer = item.get("answer")
    if not isinstance(options, list) or not options or not isinstance(answer, str) or not answer.strip():
        return None
    return item


def _mapping(content: object) -> dict:
    return content if isinstance(content, dict) else {}


def required_activities(content: dict | None) -> list[dict[str, str]]:
    """Atividades obrigatórias que o servidor consegue verificar."""
    payload = _mapping(content)
    mode = str(payload.get("mode") or "")
    required: list[dict[str, str]] = []

    if mode in _OBJECTIVE_SURFACES:
        field, kind = _OBJECTIVE_SURFACES[mode]
        for index, item in enumerate(payload.get(field) or []):
            objective = _objective_item(item)
            if objective is None:
                continue
            prompt = str(objective.get("prompt") or f"Atividade {index + 1}")
            required.append(
                {
                    "activity_key": make_activity_key(mode, kind, index),
                    "kind": "objective",
                    "label": prompt[:180],
                }
            )

    if mode == "writing" and str(payload.get("prompt") or "").strip():
        required.append(
            {
                "activity_key": "writing:production:0",
                "kind": "writing",
                "label": "Produção escrita",
            }
        )
    return required


def _latest_attempts(db: Session, lesson_id: str) -> dict[str, LessonActivityAttempt]:
    rows = db.scalars(
        select(LessonActivityAttempt)
        .where(LessonActivityAttempt.lesson_id == lesson_id)
        .order_by(LessonActivityAttempt.attempt_number.asc())
    ).all()
    latest: dict[str, LessonActivityAttempt] = {}
    for row in rows:
        latest[row.activity_key] = row
    return latest


def _writing_done(db: Session, lesson: Lesson, content: dict) -> bool:
    prompt = str(content.get("prompt") or "").strip()
    if not prompt:
        return False
    rows = db.scalars(
        select(WritingSubmission).where(
            WritingSubmission.user_language_id == lesson.user_language_id,
        )
    ).all()
    for row in rows:
        if str(row.prompt or "").strip() != prompt:
            continue
        text = str(row.content_text or "").strip()
        status = str((row.feedback_json or {}).get("status") or "")
        if text and status in {"assessed", "pending"}:
            return True
    return False


def _activity_done(
    db: Session,
    lesson: Lesson,
    content: dict,
    activity: dict[str, str],
    attempts: dict[str, LessonActivityAttempt],
) -> bool:
    if activity["kind"] == "writing":
        return _writing_done(db, lesson, content)
    attempt = attempts.get(activity["activity_key"])
    return attempt is not None and attempt.status == "submitted"


def _mastery_status(
    required: list[dict[str, str]],
    attempts: dict[str, LessonActivityAttempt],
) -> str:
    """Domínio observado nas tentativas. Conclusão sozinha não entra aqui."""
    objective_keys = [item["activity_key"] for item in required if item["kind"] == "objective"]
    if not objective_keys:
        return "not_started"
    relevant = [attempts[key] for key in objective_keys if key in attempts]
    if len(relevant) < len(objective_keys):
        return "not_started"
    if any(not attempt.is_correct for attempt in relevant):
        return "needs_review"
    assisted = any(
        attempt.revealed_correct_answer or attempt.attempt_number > 1
        for attempt in relevant
    )
    if assisted:
        return "practicing"
    return "practicing"


def _server_score(
    required: list[dict[str, str]],
    attempts: dict[str, LessonActivityAttempt],
) -> float | None:
    keys = [item["activity_key"] for item in required if item["kind"] == "objective"]
    if not keys:
        return None
    if any(key not in attempts for key in keys):
        return None
    independent = 0
    for key in keys:
        attempt = attempts[key]
        if (
            attempt.is_correct
            and not attempt.revealed_correct_answer
            and attempt.attempt_number == 1
        ):
            independent += 1
    return round(independent / len(keys), 4)


def assess_lesson_completion(db: Session, lesson: Lesson | None) -> dict[str, Any]:
    """Contrato de conclusão de uma lição já materializada."""
    if lesson is None:
        return _contract(
            required=[],
            done_keys=[],
            can_complete=False,
            reason="not_started",
            execution_status="not_started",
            assessment_status="insufficient_evidence",
            mastery_status="not_started",
            server_score=None,
            message="Abra a atividade antes de concluir.",
        )

    content = _mapping(lesson.content_json)
    required = required_activities(content)
    attempts = _latest_attempts(db, lesson.id) if required else {}
    done = [
        item["activity_key"]
        for item in required
        if _activity_done(db, lesson, content, item, attempts)
    ]
    pending = [item for item in required if item["activity_key"] not in set(done)]
    mastery = _mastery_status(required, attempts)
    score = _server_score(required, attempts)

    if lesson.status == "completed":
        return _contract(
            required=required,
            done_keys=done,
            can_complete=True,
            reason="already_completed",
            execution_status="completed",
            assessment_status="assessed" if required and not pending else "insufficient_evidence",
            mastery_status=mastery,
            server_score=score,
            message="Esta lição já estava concluída.",
            pending=pending,
        )

    if not required:
        return _contract(
            required=[],
            done_keys=[],
            can_complete=True,
            reason="no_required_activities",
            execution_status="submitted",
            assessment_status="insufficient_evidence",
            mastery_status="not_started",
            server_score=None,
            message="Não há atividades obrigatórias pendentes.",
        )

    if pending:
        return _contract(
            required=required,
            done_keys=done,
            can_complete=False,
            reason="pending_activities",
            execution_status="in_progress" if done else "not_started",
            assessment_status="pending",
            mastery_status=mastery,
            server_score=None,
            message=(
                f"Faltam {len(pending)} de {len(required)} atividades obrigatórias. "
                "Concluir exige a execução, não o acerto absoluto."
            ),
            pending=pending,
        )

    return _contract(
        required=required,
        done_keys=done,
        can_complete=True,
        reason="ready",
        execution_status="submitted",
        assessment_status="assessed",
        mastery_status=mastery,
        server_score=score,
        message="As atividades obrigatórias foram executadas.",
    )


def assess_block_completion(db: Session, block: CurriculumBlock) -> dict[str, Any]:
    """Contrato de conclusão de um bloco do cronograma."""
    lesson = db.get(Lesson, block.lesson_ref) if block.lesson_ref else None
    if block.status == BlockStatus.COMPLETED:
        assessed = assess_lesson_completion(db, lesson)
        assessed["can_complete"] = True
        assessed["completion_reason"] = "already_completed"
        assessed["execution_status"] = "completed"
        assessed["message"] = "Este bloco já estava concluído."
        return assessed

    if lesson is None:
        return _contract(
            required=[],
            done_keys=[],
            can_complete=False,
            reason="not_started",
            execution_status="not_started",
            assessment_status="insufficient_evidence",
            mastery_status="not_started",
            server_score=None,
            message="Abra este bloco e realize as atividades antes de concluir.",
        )

    assessed = assess_lesson_completion(db, lesson)
    if assessed["execution_status"] == "not_started" and assessed["completed_activities"] == 0:
        assessed["execution_status"] = "in_progress" if assessed["required_activities"] else "submitted"
    return assessed


def _contract(
    *,
    required: list[dict[str, str]],
    done_keys: list[str],
    can_complete: bool,
    reason: str,
    execution_status: str,
    assessment_status: str,
    mastery_status: str,
    server_score: float | None,
    message: str,
    pending: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    total = len(required)
    done = len(done_keys)
    blocking = [
        {"activity_key": item["activity_key"], "label": item["label"]}
        for item in (pending or [])
    ]
    percentage = 100 if total == 0 and can_complete else (round(100 * done / total) if total else 0)
    return {
        "required_activities": total,
        "completed_activities": done,
        "pending_activities": total - done,
        "can_complete": can_complete,
        "completion_reason": reason,
        "blocking_activities": blocking,
        "completion_percentage": percentage,
        "mastery_status": mastery_status,
        "execution_status": execution_status,
        "assessment_status": assessment_status,
        "server_score": server_score,
        "message": message,
    }
