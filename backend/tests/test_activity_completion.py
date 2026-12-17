"""Conclusão de bloco exige execução persistida e não vira domínio."""

from datetime import date

from sqlalchemy import func, select

from app.core.curriculum import BlockSkill, BlockStatus
from app.core.levels import CEFRLevel, LevelSource
from app.models import CurriculumBlock, CurriculumDay, CurriculumWeek, Language, ReviewItem, User, UserLanguage
from app.services.curriculum_generator import generate_curriculum
from app.services.language_units import count_language_units
from app.services.question_bank_audit import static_bank_coverage
from fixtures.block_execution import execute_block, satisfy_assigned_activities

START = date(2026, 8, 3)


def _profile(db):
    user = db.scalar(select(User).where(User.email == "admin@befluent.local"))
    language = db.scalar(select(Language).where(Language.code == "en"))
    profile = UserLanguage(
        user_id=user.id,
        language_id=language.id,
        is_active=True,
        onboarding_completed=True,
        diagnostic_completed=True,
        current_level=CEFRLevel.A2,
        level_source=LevelSource.PLACEMENT_TEST,
        vocabulary_grammar_level=CEFRLevel.A2,
        reading_level=CEFRLevel.A2,
        listening_level=CEFRLevel.A2,
        writing_level=CEFRLevel.A2,
        speaking_level=CEFRLevel.A2,
    )
    db.add(profile)
    db.commit()
    return profile


def _blocks(db, curriculum):
    return list(
        db.scalars(
            select(CurriculumBlock)
            .join(CurriculumDay, CurriculumDay.id == CurriculumBlock.day_id)
            .join(CurriculumWeek, CurriculumWeek.id == CurriculumDay.week_id)
            .where(CurriculumWeek.curriculum_id == curriculum.id)
            .order_by(CurriculumDay.day_number, CurriculumBlock.position)
        )
    )


def _day_blocks(db, block):
    return list(
        db.scalars(
            select(CurriculumBlock)
            .where(CurriculumBlock.day_id == block.day_id)
            .order_by(CurriculumBlock.position)
        )
    )


def test_grammar_block_rejects_completion_without_answers(client, auth, db_session):
    profile = _profile(db_session)
    curriculum = generate_curriculum(db_session, profile.id, 90, start_date=START)
    db_session.commit()
    grammar = next(block for block in _blocks(db_session, curriculum) if block.skill == BlockSkill.GRAMMAR)
    for prior in _day_blocks(db_session, grammar):
        if prior.position >= grammar.position:
            break
        assert execute_block(client, auth, prior.id).status_code == 200

    started = client.post(f"/api/v1/curriculum/block/{grammar.id}/start", headers=auth)
    assert started.status_code == 200
    assert started.json()["completion"]["can_complete"] is False

    refused = client.post(f"/api/v1/curriculum/block/{grammar.id}/complete", headers=auth, json={})
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "pending_activities"
    db_session.expire_all()
    assert db_session.get(CurriculumBlock, grammar.id).status != BlockStatus.COMPLETED


def test_grammar_block_completes_after_wrong_answer_without_mastery(client, auth, db_session):
    profile = _profile(db_session)
    curriculum = generate_curriculum(db_session, profile.id, 90, start_date=START)
    db_session.commit()
    grammar = next(block for block in _blocks(db_session, curriculum) if block.skill == BlockSkill.GRAMMAR)
    for prior in _day_blocks(db_session, grammar):
        if prior.position >= grammar.position:
            break
        assert execute_block(client, auth, prior.id).status_code == 200

    started = client.post(f"/api/v1/curriculum/block/{grammar.id}/start", headers=auth)
    lesson = started.json()["lesson"]
    exercise = lesson["exercises"][0]
    wrong = next(option for option in exercise["options"] if option != exercise["answer"])
    answered = client.post(
        f"/api/v1/lessons/{lesson['lesson_id']}/objective-answers",
        headers=auth,
        json={"activity_key": "grammar:exercise:0", "selected_answer": wrong},
    )
    assert answered.status_code == 200
    assert answered.json()["correct"] is False

    for index, item in enumerate(lesson["exercises"][1:], start=1):
        extra = client.post(
            f"/api/v1/lessons/{lesson['lesson_id']}/objective-answers",
            headers=auth,
            json={
                "activity_key": f"grammar:exercise:{index}",
                "selected_answer": item["answer"],
            },
        )
        assert extra.status_code == 200, extra.text

    done = client.post(f"/api/v1/curriculum/block/{grammar.id}/complete", headers=auth, json={})
    assert done.status_code == 200, done.text
    body = done.json()
    assert body["completion"]["mastery_status"] == "needs_review"
    assert body["completion"]["execution_status"] == "completed"
    assert body["block"]["score"] == 0 or body["block"]["score"] < 1

    reviews_after = db_session.scalar(select(func.count(ReviewItem.id)))
    again = client.post(f"/api/v1/curriculum/block/{grammar.id}/complete", headers=auth, json={})
    assert again.status_code == 200
    assert again.json()["idempotent"] is True
    assert again.json()["review_items_added"] == 0
    assert db_session.scalar(select(func.count(ReviewItem.id))) == reviews_after


def test_later_block_cannot_be_completed_out_of_sequence(client, auth, db_session):
    profile = _profile(db_session)
    curriculum = generate_curriculum(db_session, profile.id, 90, start_date=START)
    db_session.commit()
    grammar = next(block for block in _blocks(db_session, curriculum) if block.skill == BlockSkill.GRAMMAR)
    response = client.post(f"/api/v1/curriculum/block/{grammar.id}/complete", headers=auth, json={})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "curriculum_block_locked"


def test_writing_block_requires_a_saved_text(client, auth, db_session):
    profile = _profile(db_session)
    curriculum = generate_curriculum(db_session, profile.id, 90, start_date=START)
    db_session.commit()
    writing = next(block for block in _blocks(db_session, curriculum) if block.skill == BlockSkill.WRITING)
    for prior in _day_blocks(db_session, writing):
        if prior.position >= writing.position:
            break
        assert execute_block(client, auth, prior.id).status_code == 200

    started = client.post(f"/api/v1/curriculum/block/{writing.id}/start", headers=auth)
    assert started.status_code == 200
    refused = client.post(f"/api/v1/curriculum/block/{writing.id}/complete", headers=auth, json={})
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "pending_activities"

    satisfy_assigned_activities(client, auth, started.json()["lesson"])
    done = client.post(f"/api/v1/curriculum/block/{writing.id}/complete", headers=auth, json={})
    assert done.status_code == 200, done.text
    assert done.json()["completion"]["assessment_status"] in {"assessed", "insufficient_evidence"}


def test_language_unit_policy_matches_the_shared_examples():
    assert count_language_units("don't stop", "en")["count"] == 2
    assert count_language_units("well-known writer", "en")["count"] == 2
    assert count_language_units("l'école", "fr")["count"] == 1
    assert count_language_units("d'accordo", "it")["count"] == 1
    assert count_language_units("Donaudampfschifffahrt", "de")["count"] == 1
    japanese = count_language_units("私は学生です", "ja")
    assert japanese["unit"] == "characters"
    assert japanese["count"] == 6
    mandarin = count_language_units("我是学生", "zh-CN")
    assert mandarin["unit"] == "characters"
    assert mandarin["count"] == 4
    assert count_language_units("hello", "ja")["count"] == 0
    latin = count_language_units("Dominus vobiscum", "la")
    assert latin["unit"] == "words"
    assert latin["count"] == 2


def test_static_bank_coverage_reports_real_deficit():
    report = static_bank_coverage()
    assert report["target_per_language_band"] == 200
    assert report["rows"]
    assert report["bands_below_grammar_target"] == len(report["rows"])
    assert report["grammar_exercises_total"] > 0
    assert all(row["grammar_deficit_vs_target"] > 0 for row in report["rows"])
