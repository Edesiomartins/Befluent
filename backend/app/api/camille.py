"""Prática guiada de francês A1 com Camille."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.helpers import user_language
from app.core.database import get_db
from app.core.deps import current_user
from app.core.errors import APIError
from app.models import User
from app.services.camille_practice import (
    advance_teaching,
    mark_help,
    restart_camille,
    start_camille,
    submit_answer,
)

router = APIRouter(prefix="/practice/camille", tags=["camille"])


class LessonIn(BaseModel):
    lesson_id: str = Field(min_length=1, max_length=36)


class AnswerIn(LessonIn):
    answer: str = Field(min_length=1, max_length=180)
    channel: str = Field(default="written", max_length=20)


def _french_profile(db: Session, user: User):
    profile = user_language(db, user.id, "fr")
    return profile


@router.post("/start")
def start(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return start_camille(db, _french_profile(db, user))


@router.post("/advance")
def advance(data: LessonIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return advance_teaching(db, _french_profile(db, user), data.lesson_id)


@router.post("/help")
def help_step(data: LessonIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return mark_help(db, _french_profile(db, user), data.lesson_id)


@router.post("/answer")
def answer(data: AnswerIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    channel = data.channel if data.channel in {"written", "spoken", "choice", "order"} else "written"
    if not data.answer.strip():
        raise APIError(422, "camille_empty", "Escreva uma resposta antes de enviar.")
    return submit_answer(
        db,
        _french_profile(db, user),
        data.lesson_id,
        answer=data.answer,
        channel=channel,
    )


@router.post("/restart")
def restart(data: LessonIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return restart_camille(db, _french_profile(db, user), data.lesson_id)
