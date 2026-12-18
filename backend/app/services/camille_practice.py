"""Aula guiada de francês A1 com Camille.

O progresso fica na lição e na sessão de estudo já existentes. O nível, o
nivelamento e o cronograma não mudam. A avaliação das respostas é feita aqui,
no servidor. Gravações de voz não são armazenadas.
"""

from __future__ import annotations

import random
import re
import unicodedata
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.core.errors import APIError
from app.models import Lesson, StudySession, UserLanguage
from app.services.lesson_thread import LessonThread, ThreadTerm, enroll

KIND = "camille_a1"
STAGE_COUNT = 12

REVIEW_TERMS = (
    ThreadTerm("Je m'appelle", "meu nome é", "Je m'appelle Camille.", "Meu nome é Camille."),
    ThreadTerm("Je viens de", "eu venho de", "Je viens de Lyon.", "Eu venho de Lyon."),
    ThreadTerm("Et vous ?", "e você?", "Je suis Camille. Et vous ?", "Sou Camille. E você?"),
)

_PRESENT = re.compile(
    r"^(je m'appelle|moi,? c'est|je suis|mon nom est) +\S+",
    re.IGNORECASE,
)
_ORIGIN = re.compile(
    r"^(je viens (de |d'|du |des )|je suis (de |d')|je suis originaire (de |d'))\S+",
    re.IGNORECASE,
)
_ASK_NAME = re.compile(
    r"^(bonjour[, !]+)?("
    r"comment (vous appelez[- ]vous|vous vous appelez|tu t'appelles|t'appelles[- ]tu)"
    r"|vous vous appelez comment"
    r"|tu t'appelles comment"
    r"|quel est (votre|ton) (pre)?nom"
    r")\s*\??$",
    re.IGNORECASE,
)
def _fold(text: str) -> str:
    normalized = unicodedata.normalize("NFD", text.strip().replace("’", "'").replace("`", "'"))
    stripped = "".join(char for char in normalized if unicodedata.category(char) != "Mn")
    return re.sub(r"\s+", " ", stripped).strip()


def _shuffle(items: list[str]) -> list[str]:
    ordered = list(items)
    random.shuffle(ordered)
    return ordered


def _new_state() -> dict[str, Any]:
    words = ["Je", "m'appelle", "Nina"]
    word_order = _shuffle(words)
    if word_order == words:
        word_order = list(reversed(words))
    return {
        "kind": KIND,
        "language_code": "fr",
        "stage": 0,
        "orders": {
            "match": _shuffle(["Et vous ?", "Enchantée !", "Je viens de Paris."]),
            "polite": _shuffle(["Enchantée !", "Et vous ?", "Je viens de Paris."]),
            "city": _shuffle(["Paris", "Nice", "Lyon"]),
            "transfer": _shuffle(["Marseille", "Lyon", "Paris"]),
            "words": word_order,
        },
        "tries": {},
        "helps": [],
        "results": [],
        "feedback": None,
        "finished": False,
    }


def _lesson_state(lesson: Lesson) -> dict[str, Any]:
    content = lesson.content_json if isinstance(lesson.content_json, dict) else {}
    if content.get("kind") != KIND:
        raise APIError(404, "camille_not_found", "Esta prática da Camille não foi encontrada.")
    return content


def _active_lesson(db: Session, user_language_id: str) -> Lesson | None:
    lessons = db.scalars(
        select(Lesson)
        .where(Lesson.user_language_id == user_language_id, Lesson.status == "active")
        .order_by(Lesson.created_at.desc())
    ).all()
    for lesson in lessons:
        content = lesson.content_json if isinstance(lesson.content_json, dict) else {}
        if content.get("kind") == KIND:
            return lesson
    return None


def _save(db: Session, lesson: Lesson, state: dict[str, Any]) -> None:
    lesson.content_json = state
    flag_modified(lesson, "content_json")
    db.add(lesson)


def _latest_finished(db: Session, user_language_id: str) -> Lesson | None:
    lessons = db.scalars(
        select(Lesson)
        .where(Lesson.user_language_id == user_language_id, Lesson.status == "completed")
        .order_by(Lesson.created_at.desc())
    ).all()
    for lesson in lessons:
        content = lesson.content_json if isinstance(lesson.content_json, dict) else {}
        if content.get("kind") == KIND and content.get("finished"):
            return lesson
    return None


def start_camille(db: Session, profile: UserLanguage, *, resume_finished: bool = True) -> dict[str, Any]:
    existing = _active_lesson(db, profile.id)
    if existing is not None:
        return public_state(existing, resumed=True)
    if resume_finished:
        finished = _latest_finished(db, profile.id)
        if finished is not None:
            return public_state(finished, resumed=True)
    session = StudySession(
        user_language_id=profile.id,
        status="active",
        summary_short="Prática livre: Café des Arts com Camille",
    )
    db.add(session)
    db.flush()
    state = _new_state()
    lesson = Lesson(
        user_language_id=profile.id,
        study_session_id=session.id,
        title="Café des Arts · Camille",
        objective="Apresentar-se, dizer a origem e perguntar o nome.",
        content_json=state,
        status="active",
    )
    db.add(lesson)
    db.commit()
    db.refresh(lesson)
    return public_state(lesson, resumed=False)


def _owned_lesson(db: Session, profile: UserLanguage, lesson_id: str) -> Lesson:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or lesson.user_language_id != profile.id:
        raise APIError(404, "camille_not_found", "Esta prática da Camille não foi encontrada.")
    _lesson_state(lesson)
    return lesson


def mark_help(db: Session, profile: UserLanguage, lesson_id: str) -> dict[str, Any]:
    lesson = _owned_lesson(db, profile, lesson_id)
    state = dict(_lesson_state(lesson))
    helps = list(state.get("helps") or [])
    stage = int(state.get("stage") or 0)
    if stage not in helps:
        helps.append(stage)
    state["helps"] = helps
    _save(db, lesson, state)
    db.commit()
    db.refresh(lesson)
    return public_state(lesson, resumed=True)


def advance_teaching(db: Session, profile: UserLanguage, lesson_id: str) -> dict[str, Any]:
    lesson = _owned_lesson(db, profile, lesson_id)
    state = dict(_lesson_state(lesson))
    stage = int(state.get("stage") or 0)
    if stage not in {0, 1, 2}:
        raise APIError(409, "camille_answer_required", "Esta etapa pede uma resposta antes de continuar.")
    state["stage"] = stage + 1
    state["feedback"] = None
    _save(db, lesson, state)
    db.commit()
    db.refresh(lesson)
    return public_state(lesson, resumed=True)


def _record(state: dict[str, Any], *, channel: str, helped: bool, tries: int) -> None:
    results = list(state.get("results") or [])
    results.append(
        {
            "stage": int(state.get("stage") or 0),
            "channel": channel,
            "helped": helped,
            "tries": tries,
            "first_try": tries == 0 and not helped,
        }
    )
    state["results"] = results


def _expected_choice(stage: int) -> str | None:
    return {3: "Et vous ?", 4: "Et vous ?", 5: "Nice", 6: "Marseille"}.get(stage)


def submit_answer(
    db: Session,
    profile: UserLanguage,
    lesson_id: str,
    *,
    answer: str,
    channel: str,
) -> dict[str, Any]:
    lesson = _owned_lesson(db, profile, lesson_id)
    state = dict(_lesson_state(lesson))
    stage = int(state.get("stage") or 0)
    if stage < 3 or stage > 10 or state.get("finished"):
        raise APIError(409, "camille_no_answer", "Esta etapa não espera uma resposta agora.")

    helped = stage in set(state.get("helps") or [])
    tries_map = dict(state.get("tries") or {})
    tries = int(tries_map.get(str(stage)) or 0)
    folded = _fold(answer)
    ok = False
    retry = "Tente de novo com a estrutura desta etapa."
    success = "Muito bem."

    if stage in {3, 4, 5, 6}:
        expected = _expected_choice(stage) or ""
        ok = folded.casefold() == _fold(expected).casefold()
        retry = {
            3: "Ouça de novo. A expressão breve para devolver a pergunta é « Et vous ? ».",
            4: "Camille já disse o nome. A devolução educada e breve é « Et vous ? ».",
            5: "Ouça o que vem depois de « je viens de ». « J'habite à » diz onde ela mora.",
            6: "Na nova situação, Hugo diz de onde vem. Procure a cidade depois de « je viens de ».",
        }[stage]
        success = f"Isso. A resposta é {expected}."
    elif stage == 7:
        words = [part for part in answer.replace("’", "'").split() if part]
        ok = [_fold(part).casefold() for part in words] == ["je", "m'appelle", "nina"]
        retry = "Comece pelo sujeito « Je », depois « m'appelle » e o nome Nina."
        success = "Je m'appelle Nina. Agora você pode repetir em voz alta ou seguir."
        channel = "order"
    elif stage == 8:
        ok = bool(_PRESENT.match(folded))
        retry = "Tente « Je m'appelle », « Moi, c'est » ou « Je suis », seguido de um nome."
        success = "Apresentação reconhecida. A escrita registra a estrutura, não a pronúncia."
    elif stage == 9:
        ok = bool(_ORIGIN.match(folded))
        retry = "Camille perguntou a origem. Experimente « Je viens de » e o nome da cidade."
        success = "Camille: Ah, très bien ! Uma nova pessoa chegou à mesa."
    elif stage == 10:
        ok = bool(_ASK_NAME.match(folded))
        retry = "Pergunte o nome com vous. Uma forma possível é « Comment vous appelez-vous ? »."
        success = "Paul: Je m'appelle Paul. Enchanté !"

    if channel == "spoken" and ok:
        success = success + " A transcrição só conferiu a estrutura. Não há nota de pronúncia."

    if not ok:
        tries_map[str(stage)] = tries + 1
        state["tries"] = tries_map
        state["feedback"] = {"ok": False, "message": retry}
        _save(db, lesson, state)
        db.commit()
        db.refresh(lesson)
        return public_state(lesson, resumed=True)

    _record(state, channel=channel or "written", helped=helped, tries=tries)
    state["feedback"] = {"ok": True, "message": success}
    if stage == 10:
        state["stage"] = 11
        state["finished"] = True
        _finish(db, profile, lesson, state)
    else:
        state["stage"] = stage + 1
    _save(db, lesson, state)
    db.commit()
    db.refresh(lesson)
    return public_state(lesson, resumed=True)


def _finish(db: Session, profile: UserLanguage, lesson: Lesson, state: dict[str, Any]) -> None:
    lesson.status = "completed"
    if lesson.study_session_id:
        session = db.get(StudySession, lesson.study_session_id)
        if session is not None and session.status == "active":
            session.status = "completed"
            session.ended_at = datetime.now(timezone.utc)
            session.summary_short = "Café des Arts concluído. Término não é domínio."
    enroll(
        db,
        user_language_id=profile.id,
        thread=LessonThread(terms=REVIEW_TERMS, sources=("Café des Arts",)),
    )
    state["review_enrolled"] = True


def restart_camille(db: Session, profile: UserLanguage, lesson_id: str) -> dict[str, Any]:
    lesson = _owned_lesson(db, profile, lesson_id)
    state = dict(_lesson_state(lesson))
    if not state.get("finished"):
        raise APIError(409, "camille_not_finished", "Conclua esta prática antes de recomeçar.")
    lesson.status = "completed"
    db.commit()
    return start_camille(db, profile, resume_finished=False)


def public_state(lesson: Lesson, *, resumed: bool) -> dict[str, Any]:
    state = _lesson_state(lesson)
    stage = int(state.get("stage") or 0)
    return {
        "lesson_id": lesson.id,
        "resumed": resumed,
        "stage": stage,
        "stage_count": STAGE_COUNT,
        "finished": bool(state.get("finished")),
        "feedback": state.get("feedback"),
        "screen": _screen(state),
        "summary": _summary(state) if state.get("finished") else None,
        "changes_level": False,
        "stores_recordings": False,
    }


def _screen(state: dict[str, Any]) -> dict[str, Any]:
    stage = int(state.get("stage") or 0)
    orders = state.get("orders") or {}
    screens = {
        0: {
            "kind": "teach",
            "kicker": "Chegada",
            "title": "Um encontro em Paris",
            "body": "Você chegou a uma mesa no Café des Arts. Hoje vai dizer seu nome, contar de onde vem e perguntar o nome de outra pessoa.",
            "lines": [{"speaker": "Camille", "text": "Bonjour ! Je suis Camille. On commence ?"}],
            "translation": "Olá! Sou Camille. Vamos começar?",
            "action": "Começar",
        },
        1: {
            "kind": "listen",
            "kicker": "Escuta",
            "title": "Escute a conversa",
            "body": "Ouça como Louis diz o nome e a cidade. As duas pessoas podem soar diferentes quando o navegador tiver mais de uma voz em francês.",
            "lines": [
                {"speaker": "Camille", "text": "Bonjour ! Je m'appelle Camille. Et vous ?"},
                {"speaker": "Louis", "text": "Moi, c'est Louis. Je viens de Lyon."},
                {"speaker": "Camille", "text": "Enchantée, Louis !"},
            ],
            "transcript": "Bonjour ! Je m'appelle Camille. Et vous ? — Moi, c'est Louis. Je viens de Lyon. — Enchantée, Louis !",
            "translation": "Olá! Meu nome é Camille. E o seu? — Eu sou Louis. Venho de Lyon. — Prazer, Louis!",
            "action": "Explorar as expressões",
        },
        2: {
            "kind": "teach",
            "kicker": "Ensino",
            "title": "Como se apresentar",
            "body": "Use Je m'appelle antes do nome e Je viens de antes de uma cidade. Para devolver a pergunta com educação, use Et vous ?",
            "lines": [
                {"speaker": "Louis", "text": "Je m'appelle Louis."},
                {"speaker": "Louis", "text": "Je viens de Lyon."},
                {"speaker": "Camille", "text": "Et vous ?"},
            ],
            "action": "Praticar",
        },
        3: {
            "kind": "choice",
            "kicker": "Áudio e expressão",
            "title": "Qual expressão você ouviu?",
            "body": "Ouça a fala e escolha a expressão correspondente. O texto pode ficar oculto até você responder.",
            "lines": [{"speaker": "Camille", "text": "Et vous ?"}],
            "hide_text": True,
            "options": orders.get("match") or [],
            "action": "Responder",
        },
        4: {
            "kind": "choice",
            "kicker": "Uso",
            "title": "Qual expressão combina?",
            "body": "Camille já disse o nome. Como ela devolve a pergunta de forma breve e educada?",
            "options": orders.get("polite") or [],
            "action": "Responder",
        },
        5: {
            "kind": "choice",
            "kicker": "Compreensão",
            "title": "De onde vem Léa?",
            "body": "Escute Léa. Qual é a cidade de origem dela?",
            "lines": [
                {
                    "speaker": "Léa",
                    "text": "Bonjour, je m'appelle Léa. Je viens de Nice et maintenant, j'habite à Paris.",
                }
            ],
            "transcript": "Bonjour, je m'appelle Léa. Je viens de Nice et maintenant, j'habite à Paris.",
            "options": orders.get("city") or [],
            "action": "Responder",
        },
        6: {
            "kind": "choice",
            "kicker": "Nova situação",
            "title": "Hugo chega de outra cidade",
            "body": "A conversa mudou de mesa. Ouça Hugo e diga de onde ele vem.",
            "lines": [
                {
                    "speaker": "Hugo",
                    "text": "Salut ! Moi, c'est Hugo. Je viens de Marseille, mais j'habite à Paris.",
                }
            ],
            "transcript": "Salut ! Moi, c'est Hugo. Je viens de Marseille, mais j'habite à Paris.",
            "options": orders.get("transfer") or [],
            "action": "Responder",
        },
        7: {
            "kind": "order",
            "kicker": "Montagem",
            "title": "Monte a frase",
            "body": "Diga « Meu nome é Nina ». Toque nas partes na ordem correta.",
            "words": orders.get("words") or [],
            "action": "Conferir",
        },
        8: {
            "kind": "produce",
            "kicker": "Produção",
            "title": "Agora é sua vez",
            "body": "Apresente-se com um nome real ou fictício. Você pode gravar só para se ouvir, ou escrever. A gravação não é enviada nem guardada.",
            "lines": [{"speaker": "Nina", "text": "Je m'appelle Nina."}],
            "placeholder": "Je m'appelle…",
            "hint": "Je m'appelle, seguido do nome.",
            "action": "Responder",
        },
        9: {
            "kind": "converse",
            "kicker": "Conversa",
            "title": "Converse com Camille",
            "body": "Camille quer saber de onde você vem. Responda por escrito. Se falar, a transcrição só ajuda a conferir a estrutura.",
            "lines": [{"speaker": "Camille", "text": "Je viens de Bordeaux. Et vous, vous venez d'où ?"}],
            "translation": "Venho de Bordeaux. E você, de onde vem?",
            "placeholder": "Je viens de…",
            "hint": "Je viens de, e o nome da cidade.",
            "action": "Responder",
        },
        10: {
            "kind": "converse",
            "kicker": "Pergunta",
            "title": "Faça uma pergunta",
            "body": "Alguém acabou de chegar. Pergunte o nome dessa pessoa usando vous.",
            "placeholder": "Comment vous appelez-vous ?",
            "hint": "Comment vous appelez-vous ?",
            "action": "Responder",
        },
        11: {
            "kind": "summary",
            "kicker": "Resumo",
            "title": "Sua prática de hoje",
            "body": "Você praticou uma apresentação, a origem e uma pergunta educada. Terminar não marca domínio.",
            "action": "Praticar novamente",
        },
    }
    return screens.get(stage) or screens[11]


def _summary(state: dict[str, Any]) -> dict[str, Any]:
    results = list(state.get("results") or [])
    titles = {
        3: "Expressão ouvida",
        4: "Expressão educada",
        5: "Origem de Léa",
        6: "Origem de Hugo",
        7: "Frase montada",
        8: "Apresentação",
        9: "Conversa com Camille",
        10: "Pergunta do nome",
    }
    items = []
    for item in results:
        stage = int(item.get("stage") or 0)
        if item.get("channel") == "written" or item.get("channel") == "spoken":
            label = "por escrito" if item.get("channel") == "written" else "pela fala, sem nota de pronúncia"
        elif item.get("helped"):
            label = "com ajuda"
        elif int(item.get("tries") or 0) > 0:
            label = "sem ajuda, após nova tentativa"
        else:
            label = "sem ajuda, na primeira tentativa"
        items.append({"title": titles.get(stage, "Etapa"), "label": label, "channel": item.get("channel")})
    return {
        "items": items,
        "with_help": sum(1 for item in results if item.get("helped")),
        "without_help": sum(1 for item in results if not item.get("helped") and item.get("channel") not in {"written", "spoken"}),
        "written": sum(1 for item in results if item.get("channel") == "written"),
        "spoken": sum(1 for item in results if item.get("channel") == "spoken"),
        "review": "As expressões desta aula entram na revisão espaçada. Reveja-as depois, sem consultar os exemplos.",
        "mastery": False,
    }
