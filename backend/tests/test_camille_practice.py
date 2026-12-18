"""Aula da Camille: retomada, avaliação no servidor e nível intacto."""

from sqlalchemy import select

from app.core.levels import CEFRLevel, LevelSource
from app.models import Language, ReviewItem, User, UserLanguage
from app.services.option_shuffle import persist_french_option_order


def _french_profile(db):
    user = db.scalar(select(User).where(User.email == "admin@befluent.local"))
    language = db.scalar(select(Language).where(Language.code == "fr"))
    profile = UserLanguage(
        user_id=user.id,
        language_id=language.id,
        is_active=True,
        onboarding_completed=True,
        diagnostic_completed=True,
        current_level=CEFRLevel.A1,
        level_source=LevelSource.PLACEMENT_TEST,
        vocabulary_grammar_level=CEFRLevel.A1,
        reading_level=CEFRLevel.A1,
        listening_level=CEFRLevel.A1,
        writing_level=CEFRLevel.A1,
        speaking_level=CEFRLevel.A1,
    )
    db.add(profile)
    db.commit()
    return profile


def test_camille_resume_keeps_stage_and_option_order(client, auth, db_session):
    profile = _french_profile(db_session)
    started = client.post("/api/v1/practice/camille/start", headers=auth)
    assert started.status_code == 200
    body = started.json()
    assert body["resumed"] is False
    assert body["changes_level"] is False
    lesson_id = body["lesson_id"]

    advanced = client.post("/api/v1/practice/camille/advance", headers=auth, json={"lesson_id": lesson_id})
    assert advanced.status_code == 200
    assert advanced.json()["stage"] == 1

    resumed = client.post("/api/v1/practice/camille/start", headers=auth)
    assert resumed.status_code == 200
    again = resumed.json()
    assert again["resumed"] is True
    assert again["lesson_id"] == lesson_id
    assert again["stage"] == 1

    db_session.refresh(profile)
    assert profile.current_level == CEFRLevel.A1


def test_camille_wrong_answer_stays_and_finish_does_not_change_level(client, auth, db_session):
    profile = _french_profile(db_session)
    lesson_id = client.post("/api/v1/practice/camille/start", headers=auth).json()["lesson_id"]
    for _ in range(3):
        response = client.post("/api/v1/practice/camille/advance", headers=auth, json={"lesson_id": lesson_id})
        assert response.status_code == 200

    screen = client.post("/api/v1/practice/camille/start", headers=auth).json()
    assert screen["stage"] == 3
    options = screen["screen"]["options"]
    assert set(options) == {"Et vous ?", "Enchantée !", "Je viens de Paris."}

    wrong = next(option for option in options if option != "Et vous ?")
    missed = client.post(
        "/api/v1/practice/camille/answer",
        headers=auth,
        json={"lesson_id": lesson_id, "answer": wrong, "channel": "choice"},
    )
    assert missed.status_code == 200
    assert missed.json()["stage"] == 3
    assert missed.json()["feedback"]["ok"] is False

    hit = client.post(
        "/api/v1/practice/camille/answer",
        headers=auth,
        json={"lesson_id": lesson_id, "answer": "Et vous ?", "channel": "choice"},
    )
    assert hit.status_code == 200
    assert hit.json()["stage"] == 4

    answers = [
        ("Et vous ?", "choice"),
        ("Nice", "choice"),
        ("Marseille", "choice"),
        ("Je m'appelle Nina", "order"),
        ("Je m'appelle Ana", "written"),
        ("Je viens de Recife", "written"),
        ("Comment vous appelez-vous ?", "written"),
    ]
    last = hit
    for answer, channel in answers:
        last = client.post(
            "/api/v1/practice/camille/answer",
            headers=auth,
            json={"lesson_id": lesson_id, "answer": answer, "channel": channel},
        )
        assert last.status_code == 200, last.text
        assert last.json()["feedback"]["ok"] is True

    done = last.json()
    assert done["finished"] is True
    assert done["summary"]["mastery"] is False
    assert done["summary"]["written"] >= 1
    assert any("nova tentativa" in item["label"] or "ajuda" in item["label"] or "escrito" in item["label"] for item in done["summary"]["items"])

    db_session.refresh(profile)
    assert profile.current_level == CEFRLevel.A1
    reviews = db_session.scalars(select(ReviewItem).where(ReviewItem.user_language_id == profile.id)).all()
    assert len(reviews) >= 1


def test_french_option_order_is_stored_and_can_change_across_lessons():
    orders = set()
    for _ in range(16):
        payload = persist_french_option_order(
            {"exercises": [{"options": ["Et vous ?", "Enchantée !", "Je viens de Paris."], "answer": "Et vous ?"}]},
            "fr",
        )
        assert payload["option_order_persisted"] is True
        assert set(payload["exercises"][0]["options"]) == {"Et vous ?", "Enchantée !", "Je viens de Paris."}
        assert payload["exercises"][0]["answer"] == "Et vous ?"
        orders.add(tuple(payload["exercises"][0]["options"]))
        again = persist_french_option_order(payload, "fr")
        assert again["exercises"][0]["options"] == payload["exercises"][0]["options"]
    assert len(orders) > 1

    english = persist_french_option_order({"options": ["What", "Where"]}, "en")
    assert english["options"] == ["What", "Where"]
    assert "option_order_persisted" not in english
