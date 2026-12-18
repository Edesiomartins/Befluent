"""Lições de estudo, geradas a partir do nível estimado pelo teste de nivelamento."""

from __future__ import annotations
from app.services.assessment_level import verified_current_level

import threading
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.helpers import ensure_language_access, user_language
from app.core.database import get_db
from app.core.deps import current_user
from app.core.errors import APIError
from app.core.levels import SKILL_LABELS
from app.models import (
    Language,
    Lesson,
    LessonActivity,
    StudySession,
    TeachingFlowSession,
    User,
    UserLanguage,
)
from app.prompts.library import MODE_SKILL, SUPPORTED_MODES
from app.schemas import LessonGenerateIn, VocabularyCycleAnswerIn
from app.services.ai import get_ai_provider
from app.services.content_repository import fetch_approved_unit, record_lesson_usage, lesson_display_title
from app.services.learner_context import build_context, recommended_modes
from app.services.lesson_attempts import (
    attempt_to_dict,
    list_attempts_for_lesson,
    prepare_retry,
    submit_objective_answer,
)
from app.services.lesson_envelope import apply_lesson_envelope
from app.services.progress import aggregate_progress
from app.services.study_sessions import abandon_session, complete_session
from app.services import teaching_flow, teaching_slice, vocabulary_learning, activity_pool


class Create(BaseModel):
    language_code: str
    title: str = "Aula guiada"
    objective: str = "Praticar comunicação"


class SessionActionIn(BaseModel):
    summary: str | None = Field(default=None, max_length=500)


_PRACTICE_LOCKS: dict[str, threading.Lock] = {}
_PRACTICE_LOCKS_GUARD = threading.Lock()
_PRACTICE_LOCK_TIMEOUT_SECONDS = 5.0


def _thread_lock(user_id: str, language_code: str, mode: str) -> threading.Lock:
    key = f"{user_id}:{language_code}:{mode}"
    with _PRACTICE_LOCKS_GUARD:
        lock = _PRACTICE_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _PRACTICE_LOCKS[key] = lock
        return lock


def _lock_profile(db: Session, user_language_id: str) -> None:
    db.rollback()
    db.scalar(
        select(UserLanguage)
        .where(UserLanguage.id == user_language_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def _active_practice(
    db: Session, user_language_id: str, mode: str, *, native_language: str | None, target_language: str,
) -> Lesson | None:
    from app.services.language_policy import ensure_stored_content_language

    candidates = db.scalars(
        select(Lesson)
        .join(LessonActivity, LessonActivity.lesson_id == Lesson.id)
        .join(StudySession, StudySession.id == Lesson.study_session_id)
        .where(
            Lesson.user_language_id == user_language_id,
            Lesson.status == "active",
            StudySession.status == "active",
            LessonActivity.position == 1,
            LessonActivity.activity_type == mode,
        )
        .order_by(Lesson.created_at.desc(), Lesson.id.desc())
    )
    for lesson in candidates:
        try:
            ensure_stored_content_language(
                lesson.content_json, native_language, target_language=target_language,
                stored_title=lesson.title, lesson_status=lesson.status,
            )
        except APIError:
            # Regenerar deve continuar disponível para conteúdo incompatível.
            continue
        return lesson
    return None


def _resume_practice(lesson: Lesson, context, mode: str) -> dict:
    """Devolve a prática já entregue, sem nova unidade e sem nova chamada de modelo."""
    payload = dict(lesson.content_json or {})
    payload["lesson_id"] = lesson.id
    payload["study_session_id"] = lesson.study_session_id
    payload["resumed"] = True
    from app.services.activity_pool import log_selection

    selection_trace = {
        "kind": "lesson_generate",
        "reason": "resumed_active_practice",
        "resumed": True,
        "delivered": None,
        "chosen_activity": lesson.id,
        "session_id": lesson.study_session_id,
        "target_language": context.language_code,
        "native_language": context.native_language,
        "cefr_level": payload.get("level"),
        "mode": mode,
        "fallback_used": False,
        "exhaustion": None,
        "excluded_candidates": [],
    }
    if payload.get("language_role_findings"):
        selection_trace["language_roles"] = payload["language_role_findings"]
    log_selection(selection_trace)
    return {**payload, "selection_trace": selection_trace}


class ObjectiveAnswerIn(BaseModel):
    activity_key: str = Field(min_length=3, max_length=120)
    selected_answer: str = Field(min_length=1, max_length=500)
    request_retry: bool = False
    # Campos que o cliente NÃO pode usar para autoridade — ignorados se enviados.
    correct: bool | None = None
    correct_answer: str | None = None
    is_correct: bool | None = None


class ObjectiveRetryIn(BaseModel):
    activity_key: str = Field(min_length=3, max_length=120)


class SessionStartIn(BaseModel):
    """Tamanho da sessão pedido pelo aluno.

    `Literal` em vez de `str`: tamanho desconhecido é erro de contrato (422),
    não uma sessão longa entregue em silêncio no lugar do que se pediu.
    """

    size: Literal["short", "full"] = "full"


router = APIRouter(prefix="/lessons", tags=["lessons"])


def _owned_lesson(db: Session, user: User, lesson_id: str) -> tuple[Lesson, UserLanguage]:
    lesson = db.get(Lesson, lesson_id)
    if not lesson:
        raise APIError(404, "lesson_not_found", "Lição não encontrada.")
    owner = db.get(UserLanguage, lesson.user_language_id)
    if not owner or owner.user_id != user.id:
        raise APIError(404, "lesson_not_found", "Lição não encontrada.")
    language = db.get(Language, owner.language_id)
    if not language:
        raise APIError(404, "language_not_found", "Idioma não encontrado.")
    ensure_language_access(db, user.id, language.code)
    return lesson, owner


def _no_vocabulary_due(lesson_id: str) -> dict:
    return {
        "status": "no_vocabulary_due",
        "lesson_id": lesson_id,
        "flow": None,
        "current_activity": None,
        "activities_total": 0,
    }


def _start_lesson_vocabulary_cycle(
    db: Session,
    *,
    lesson: Lesson,
    owner: UserLanguage,
    size: str = "full",
) -> dict:
    lesson_id = lesson.id
    # `size` só vale para sessão nova. Sessão ativa é retomada como foi
    # planejada: mudar o orçamento no meio invalidaria o cursor e o progresso
    # já mostrado ao aluno.
    active = _standalone_lexical_session(
        db,
        user_language_id=owner.id,
        lesson_id=lesson_id,
        active_only=True,
    )
    if active is not None:
        from app.services.language_progress import SESSION_RESUMED, record_product_event

        record_product_event(
            db,
            user_language_id=owner.id,
            event_type=SESSION_RESUMED,
            dedupe_key=f"session:{active.id}:resumed",
            payload={"lesson_id": lesson_id, "activity_cursor": active.activity_cursor},
        )
        return {
            **teaching_slice.restore_session_payload(db, active),
            "lesson_id": lesson_id,
        }

    from app.services.language_progress import (
        LESSON_STARTED,
        SESSION_STARTED,
        record_product_event,
    )
    from app.services.session_budget import budget_for
    from app.services.session_engine import (
        load_deferred_vocabulary_items,
        load_session_candidates,
        plan_session,
    )

    savepoint = db.begin_nested()
    try:
        items = vocabulary_learning.enroll_lesson_content(
            db,
            user_language_id=owner.id,
            content=lesson.content_json,
        )
        if not items:
            savepoint.rollback()
            return _no_vocabulary_due(lesson_id)
        language = db.get(Language, owner.language_id)
        language_code = language.code if language else "en"
        from app.services.objective_seed import ensure_theme_objective
        objective = ensure_theme_objective(
            db, language_code=language_code,
            level=verified_current_level(owner) or owner.planning_level or "A1",
            theme=lesson.title or "Sessão de estudo",
        )
        deferred_items = load_deferred_vocabulary_items(db, owner.id)
        candidates = load_session_candidates(
            db, user_language_id=owner.id, lesson_items=items,
            language_code=language_code, level=owner.current_level,
            deferred_items=deferred_items,
        )
        from app.services.curated_bank import candidates_for
        from app.services.session_engine import _candidate
        account = db.get(User, owner.user_id)
        native = account.native_language if account is not None else None
        gate: dict = {}
        if objective:
            for candidate in activity_pool.objective_candidates(db, objective, native_language=native, trace=gate):
                wrapped = _candidate(candidate, priority=1)
                if wrapped["area"]:
                    candidates.append(wrapped)
        for activity in candidates_for(
            target_language=language_code,
            native_language=native,
            cefr_level=owner.current_level,
        ):
            wrapped = _candidate(activity, priority=0, item_key=activity.get("activity_id"))
            if wrapped["area"]:
                candidates.append(wrapped)
        plan = plan_session(
            candidates,
            budget=budget_for(size),
            exposure_history=activity_pool.exposure_history(db, owner.id),
            deferred_item_ids={
                str(entry["vocabulary_item_id"])
                for entry in deferred_items
                if isinstance(entry, dict) and entry.get("vocabulary_item_id")
            },
        )
        selection = plan.get("selection_trace")
        if isinstance(selection, dict):
            activity_pool.merge_exclusions(selection, list(gate.get("excluded_candidates") or []))
        if not plan["activities"]:
            savepoint.rollback()
            return _no_vocabulary_due(lesson_id)
        item_ids = list(
            dict.fromkeys(
                activity["vocabulary_item_id"]
                for activity in plan["activities"]
                if activity.get("vocabulary_item_id")
            )
        )
        try:
            session = teaching_flow.start_vocabulary_flow(
                db,
                user_language_id=owner.id,
                vocabulary_item_ids=item_ids,
                lesson_id=lesson_id,
                objective_id=objective.id if objective else None,
                activities=plan["activities"],
                session_plan=plan,
            )
        except APIError as exc:
            if exc.code == "no_vocabulary_due":
                savepoint.rollback()
                return _no_vocabulary_due(lesson_id)
            raise
        record_product_event(
            db,
            user_language_id=owner.id,
            event_type=LESSON_STARTED,
            dedupe_key=lesson_id,
            payload={"lesson_id": lesson_id},
        )
        record_product_event(
            db,
            user_language_id=owner.id,
            event_type=SESSION_STARTED,
            dedupe_key=f"session:{session.id}:started",
            payload={
                "lesson_id": lesson_id,
                "total_exercises": plan["total"],
                **{f"{key}_count": value for key, value in plan["counts"].items()},
            },
        )
        savepoint.commit()
    except Exception:
        if savepoint.is_active:
            savepoint.rollback()
        raise
    return {
        **teaching_slice.restore_session_payload(db, session),
        "lesson_id": lesson_id,
    }


def _standalone_lexical_session(
    db: Session,
    *,
    user_language_id: str,
    lesson_id: str,
    active_only: bool = False,
) -> TeachingFlowSession | None:
    query = select(TeachingFlowSession).where(
        TeachingFlowSession.user_language_id == user_language_id,
        TeachingFlowSession.lesson_id == lesson_id,
        TeachingFlowSession.curriculum_block_id.is_(None),
    )
    if active_only:
        query = query.where(TeachingFlowSession.status == "active")
    sessions = db.scalars(
        query.order_by(
            TeachingFlowSession.updated_at.desc(),
            TeachingFlowSession.id.desc(),
        )
    )
    return next(
        (
            candidate
            for candidate in sessions
            if (candidate.payload_json or {}).get("lexical_cycle") is True
        ),
        None,
    )


@router.get("")
def list_all(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return [
        {"id": x.id, "title": x.title, "status": x.status}
        for x in db.scalars(
            select(Lesson).join(UserLanguage).where(UserLanguage.user_id == user.id)
        )
    ]


@router.get("/modes")
def modes(
    language_code: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Modos disponíveis, com os recomendados primeiro."""
    try:
        context = build_context(db, user, language_code)
    except LookupError:
        raise APIError(404, "language_not_found", "Idioma não encontrado.")

    recommended = recommended_modes(context)
    return {
        "language_code": context.language_code,
        "level": context.level,
        "level_source": context.level_source,
        "level_is_estimated": context.level_is_estimated,
        "weakest_skills": [
            {"skill": code, "label": SKILL_LABELS[code]} for code in context.weakest_skills
        ],
        "recommended_modes": recommended,
        "modes": [
            {
                "mode": mode,
                "skill": MODE_SKILL.get(mode),
                "skill_label": SKILL_LABELS.get(MODE_SKILL.get(mode, "")),
                "level": context.level_for_skill(MODE_SKILL.get(mode)),
                "recommended": mode in recommended,
            }
            for mode in SUPPORTED_MODES
        ],
    }


@router.post("/generate")
def generate(
    data: LessonGenerateIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Gera uma lição calibrada pelo nível do aluno naquela competência.

    Com persistência, uma prática active do mesmo modo é retomada. O lock do
    processo é pego antes de qualquer leitura, para dois pedidos não se
    cruzarem na conexão. FOR UPDATE cobre outro processo no PostgreSQL.
    """
    practice_lock = None
    lock_acquired = False
    if data.persist:
        practice_lock = _thread_lock(user.id, data.language_code, data.mode)
        lock_acquired = practice_lock.acquire(timeout=_PRACTICE_LOCK_TIMEOUT_SECONDS)
        if not lock_acquired:
            raise APIError(
                409,
                "practice_generation_in_progress",
                "Já existe uma geração desta prática em andamento. Tente novamente em alguns segundos.",
            )
    try:
        try:
            context = build_context(db, user, data.language_code)
        except LookupError:
            raise APIError(404, "language_not_found", "Idioma não encontrado.")
        if data.persist:
            try:
                profile = user_language(db, user.id, data.language_code)
            except APIError:
                profile = None
            if profile is not None:
                _lock_profile(db, profile.id)
                existing = _active_practice(
                    db, profile.id, data.mode,
                    native_language=context.native_language, target_language=context.language_code,
                )
                if existing is not None:
                    return _resume_practice(existing, context, data.mode)
        return _generate_unlocked(data, db, user, context)
    except Exception:
        # Libera lock de linha em PostgreSQL e remove estado parcial da sessão.
        db.rollback()
        raise
    finally:
        if practice_lock is not None and lock_acquired:
            practice_lock.release()


def _generate_unlocked(data, db, user, context):
    skill = MODE_SKILL.get(data.mode)
    curated_unit = None
    try:
        ul_preview = user_language(db, user.id, data.language_code)
    except APIError:
        ul_preview = None
    if ul_preview is not None and skill and context.native_language == "pt-BR":
        curated_unit = fetch_approved_unit(
            db,
            language_id=ul_preview.language_id,
            level=context.level_for_skill(skill),
            skill=skill,
            mode=data.mode,
        )

    if curated_unit is not None:
        unit_payload = dict(curated_unit.payload_json or {})
        raw = {
            **unit_payload,
            "title": lesson_display_title(curated_unit, data.mode),
            "objective": unit_payload.get("objective", curated_unit.topic or ""),
            "level": curated_unit.cefr_level,
        }
        if curated_unit.attribution_text:
            raw["attribution_text"] = curated_unit.attribution_text
        payload = apply_lesson_envelope(
            raw,
            context=context,
            mode=data.mode,
            provider="curated_library",
            content_origin="curated_library",
            model=None,
            thread_guaranteed=False,
        )
    else:
        try:
            payload = get_ai_provider().generate_lesson(data.mode, context)
        except ValueError:
            raise APIError(400, "unsupported_mode", "Modo de estudo não suportado.")
        # Garantir contrato mesmo se o provider omitir campos novos.
        payload = apply_lesson_envelope(
            payload,
            context=context,
            mode=data.mode,
            provider=str(payload.get("provider") or "unknown"),
            content_origin=str(payload.get("content_origin") or payload.get("provider") or "ai"),
            model=payload.get("model"),
            thread_guaranteed=payload.get("thread", {}).get("guaranteed")
            if isinstance(payload.get("thread"), dict)
            else None,
        )

    from app.services.option_shuffle import persist_french_option_order

    payload = persist_french_option_order(payload, data.language_code)

    if data.persist:
        try:
            ul = user_language(db, user.id, data.language_code)
        except APIError:
            ul = None
        if ul is not None:
            session = StudySession(
                user_language_id=ul.id,
                status="active",
                ended_at=None,
                summary_short=f"Prática: {payload.get('title', data.mode)}",
            )
            db.add(session)
            db.flush()
            lesson = Lesson(
                user_language_id=ul.id,
                study_session_id=session.id,
                title=payload.get("title", data.mode),
                objective=payload.get("objective", ""),
                content_json=payload,
                status="active",
            )
            db.add(lesson)
            db.flush()
            db.add(
                LessonActivity(
                    lesson_id=lesson.id,
                    position=1,
                    activity_type=data.mode,
                    prompt=payload.get("objective", ""),
                    payload_json=payload,
                )
            )
            if curated_unit is not None:
                record_lesson_usage(
                    db,
                    lesson_id=lesson.id,
                    content_unit_id=curated_unit.id,
                )
            db.commit()
            payload = {**payload, "lesson_id": lesson.id, "study_session_id": session.id}

    from app.services.activity_pool import delivery_record, log_selection
    reason = "curated_lesson" if curated_unit is not None else "lesson_generate"
    delivered = delivery_record(
        {
            "activity_id": payload.get("lesson_id"),
            "type": data.mode,
            "learning_objective_id": payload.get("learning_objective_id"),
            "target_language": payload.get("language_code") or context.language_code,
            "native_language": context.native_language,
            "cefr_level": payload.get("level"),
            "content_unit_id": curated_unit.id if curated_unit is not None else payload.get("content_unit_id"),
            "content_source_id": curated_unit.source_id if curated_unit is not None else payload.get("content_source_id"),
            "content_source": payload.get("content_origin"),
            "provider": payload.get("provider"),
            "model": payload.get("model"),
            "content_version": payload.get("content_version"),
        },
        reason=reason,
        session_id=payload.get("study_session_id"),
    )
    selection_trace = {
        "kind": "lesson_generate",
        "reason": reason,
        "delivered": delivered,
        "chosen_activity": delivered["activity_id"] if delivered else None,
        "session_id": payload.get("study_session_id"),
        "target_language": context.language_code,
        "native_language": context.native_language,
        "cefr_level": payload.get("level"),
        "fallback_used": False,
        "exhaustion": None,
        "excluded_candidates": [],
    }
    if payload.get("language_role_findings"):
        selection_trace["language_roles"] = payload["language_role_findings"]
    log_selection(selection_trace)
    return {**payload, "selection_trace": selection_trace}


@router.post("")
def create(
    data: Create, db: Session = Depends(get_db), user: User = Depends(current_user)
):
    ul = user_language(db, user.id, data.language_code)
    x = Lesson(
        user_language_id=ul.id,
        title=data.title,
        objective=data.objective,
        status="active",
        content_json={"reading": "Texto curto de prática."},
    )
    db.add(x)
    db.flush()
    db.add(
        LessonActivity(
            lesson_id=x.id,
            position=1,
            activity_type="reading",
            prompt="Leia e resuma o texto.",
        )
    )
    db.commit()
    return {"id": x.id, "title": x.title, "status": x.status}


@router.post("/{lesson_id}/vocabulary-cycle/start")
def start_vocabulary_cycle(
    lesson_id: str,
    body: SessionStartIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    lesson, owner = _owned_lesson(db, user, lesson_id)
    from app.services.language_policy import require_static_native_support
    require_static_native_support(user.native_language)
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(lesson.content_json, user.native_language)
    payload = _start_lesson_vocabulary_cycle(
        db,
        lesson=lesson,
        owner=owner,
        size=body.size if body else "full",
    )
    db.commit()
    return payload


@router.get("/{lesson_id}/vocabulary-cycle")
def restore_vocabulary_cycle(
    lesson_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    lesson, owner = _owned_lesson(db, user, lesson_id)
    from app.services.language_policy import require_static_native_support
    require_static_native_support(user.native_language)
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(lesson.content_json, user.native_language)
    session = _standalone_lexical_session(
        db,
        user_language_id=owner.id,
        lesson_id=lesson.id,
    )
    if session is None:
        raise APIError(
            404,
            "vocabulary_cycle_not_found",
            "Ciclo de vocabulário não iniciado para esta lição.",
        )
    return {
        **teaching_slice.restore_session_payload(db, session),
        "lesson_id": lesson.id,
    }


@router.post("/{lesson_id}/vocabulary-cycle/answer")
def answer_vocabulary_cycle(
    lesson_id: str,
    data: VocabularyCycleAnswerIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    lesson, owner = _owned_lesson(db, user, lesson_id)
    from app.services.language_policy import require_static_native_support
    require_static_native_support(user.native_language)
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(lesson.content_json, user.native_language)
    session = _standalone_lexical_session(
        db,
        user_language_id=owner.id,
        lesson_id=lesson.id,
        active_only=True,
    )
    if session is None:
        raise APIError(
            404,
            "vocabulary_cycle_not_found",
            "Ciclo de vocabulário não iniciado para esta lição.",
        )
    if data.remediation_id:
        if data.activity_index != session.activity_cursor:
            raise APIError(409, "attempt_already_submitted", "Só é possível responder a atividade atual do fluxo.")
        payload = teaching_slice.retry_slice(db, session, remediation_id=data.remediation_id,
                                            student_response=data.student_response)
    else:
        payload = teaching_slice.submit_slice_answer(
            db, session, activity_index=data.activity_index, student_response=data.student_response,
        )
    db.commit()
    return payload


@router.get("/{lesson_id}")
def one(lesson_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    lesson, owner = _owned_lesson(db, user, lesson_id)
    content = dict(lesson.content_json or {})
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(
        content, user.native_language, target_language=db.get(Language, owner.language_id).code,
        stored_title=lesson.title, lesson_status=lesson.status,
    )
    if content.get("mode") == "vocabulary" and content.get("language_code") == "la":
        from app.services.latin_pronunciation import sanitize_latin_vocabulary_payload

        content = sanitize_latin_vocabulary_payload(content)
    return {
        "id": lesson.id,
        "title": lesson.title,
        "objective": lesson.objective,
        "content": content,
    }


@router.get("/{lesson_id}/report")
def lesson_report_view(
    lesson_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Boletim permanente da lição: o que foi respondido, o certo e o porquê."""
    from app.services.lesson_report import lesson_report

    lesson, _owner = _owned_lesson(db, user, lesson_id)
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(lesson.content_json, user.native_language)
    return lesson_report(db, lesson)


@router.get("/{lesson_id}/objective-attempts")
def list_objective_attempts(
    lesson_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)
):
    """Restaura tentativas objetivas da lição (fonte de verdade no backend)."""
    lesson, _ = _owned_lesson(db, user, lesson_id)
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(lesson.content_json, user.native_language)
    attempts = list_attempts_for_lesson(db, lesson_id=lesson.id)
    return {
        "lesson_id": lesson.id,
        "attempts": [attempt_to_dict(a) for a in attempts],
    }


@router.post("/{lesson_id}/objective-answers")
def post_objective_answer(
    lesson_id: str,
    data: ObjectiveAnswerIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Submete resposta objetiva. Backend avalia e persiste; cliente não é autoridade."""
    lesson, owner = _owned_lesson(db, user, lesson_id)
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(lesson.content_json, user.native_language)
    # Ignorar flags de acerto/gabarito enviadas pelo cliente (segurança).
    _ = data.correct, data.correct_answer, data.is_correct
    result = submit_objective_answer(
        db,
        lesson=lesson,
        owner=owner,
        activity_key=data.activity_key,
        selected_answer=data.selected_answer,
        request_retry=data.request_retry,
    )
    db.commit()
    return result


@router.post("/{lesson_id}/objective-retries")
def post_objective_retry(
    lesson_id: str,
    data: ObjectiveRetryIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Oferece variante de retry sem reabrir a tentativa anterior."""
    lesson, _ = _owned_lesson(db, user, lesson_id)
    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(lesson.content_json, user.native_language)
    result = prepare_retry(db, lesson=lesson, activity_key=data.activity_key)
    db.commit()
    return result


@router.post("/{lesson_id}/complete")
def complete_lesson(
    lesson_id: str,
    data: SessionActionIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    lesson, owner = _owned_lesson(db, user, lesson_id)
    from app.services.activity_completion import assess_lesson_completion

    if lesson.status == "completed":
        progress = aggregate_progress(db, user.id, user_language_id=owner.id)
        return {
            "lesson_id": lesson.id,
            "status": lesson.status,
            "idempotent": True,
            "progress": progress,
            "completion": assess_lesson_completion(db, lesson),
        }

    from app.services.language_policy import ensure_stored_content_language
    ensure_stored_content_language(
        lesson.content_json,
        user.native_language,
        target_language=db.get(Language, owner.language_id).code,
        stored_title=lesson.title,
        lesson_status=lesson.status,
    )

    completion = assess_lesson_completion(db, lesson)
    if not completion["can_complete"]:
        raise APIError(409, completion["completion_reason"], completion["message"])

    summary = data.summary if data else None
    if lesson.study_session_id:
        session = db.get(StudySession, lesson.study_session_id)
        if session:
            complete_session(db, session, summary=summary)

    lesson.status = "completed"
    from app.services.language_progress import LESSON_COMPLETED, record_product_event

    record_product_event(
        db,
        user_language_id=owner.id,
        event_type=LESSON_COMPLETED,
        dedupe_key=lesson.id,
        payload={"lesson_id": lesson.id, "title": lesson.title},
    )
    db.commit()

    progress = aggregate_progress(db, user.id, user_language_id=owner.id)
    completion["execution_status"] = "completed"
    return {
        "lesson_id": lesson.id,
        "status": lesson.status,
        "idempotent": False,
        "progress": progress,
        "completion": completion,
    }


@router.post("/{lesson_id}/abandon")
def abandon_lesson(
    lesson_id: str,
    data: SessionActionIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    lesson, owner = _owned_lesson(db, user, lesson_id)
    lesson = db.scalar(select(Lesson).where(Lesson.id == lesson.id).with_for_update().execution_options(populate_existing=True))
    if lesson is None:
        raise APIError(404, "lesson_not_found", "Lição não encontrada.")
    if lesson.status == "language_invalid":
        raise APIError(409, "lesson_language_invalid", "Esta lição foi preservada como histórico incompatível e não pode ser alterada.")
    if lesson.status == "completed":
        raise APIError(409, "lesson_already_completed", "Esta lição já foi concluída.")
    if lesson.status == "abandoned":
        return {"lesson_id": lesson.id, "status": lesson.status}

    summary = data.summary if data else None
    if lesson.study_session_id:
        session = db.get(StudySession, lesson.study_session_id)
        if session and session.status == "active":
            abandon_session(db, session, summary=summary)

    lesson.status = "abandoned"
    db.commit()

    progress = aggregate_progress(db, user.id, user_language_id=owner.id)
    return {"lesson_id": lesson.id, "status": lesson.status, "progress": progress}
