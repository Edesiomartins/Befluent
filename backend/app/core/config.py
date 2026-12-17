from functools import lru_cache

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(url: str) -> str:
    """SQLAlchemy não reconhece o dialeto 'postgres://' (legado)."""
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url.removeprefix("postgres://")
    if url.startswith("postgresql://") and "+psycopg" not in url.split("://", 1)[0]:
        return "postgresql+psycopg://" + url.removeprefix("postgresql://")
    return url


class Settings(BaseSettings):
    app_name: str = "BeFluent API"
    environment: str = "development"
    debug: bool = False
    database_url: str = "sqlite:///./befluent.db"
    frontend_origin: str = Field(
        default="http://localhost:3000",
        validation_alias=AliasChoices("FRONTEND_ORIGIN", "FRONTEND_URL"),
    )
    session_cookie_name: str = Field(
        default="befluent_session",
        validation_alias=AliasChoices("SESSION_COOKIE_NAME", "COOKIE_NAME"),
    )
    session_secure: bool = Field(
        default=False,
        validation_alias=AliasChoices("SESSION_SECURE", "COOKIE_SECURE"),
    )
    cookie_samesite: str = Field(
        default="lax",
        validation_alias=AliasChoices("COOKIE_SAMESITE", "SESSION_SAMESITE"),
    )
    cookie_domain: str | None = Field(
        default=None,
        validation_alias=AliasChoices("COOKIE_DOMAIN", "SESSION_COOKIE_DOMAIN"),
    )
    session_days: int = 30
    resend_api_key: str = ""
    #: Chave da tarefa agendada que dispara o e-mail diário. Vazio = rota fechada.
    daily_email_key: str = ""
    resend_from_email: str = "no-reply@medquesthub.com.br"
    password_reset_token_minutes: int = 30
    ai_mock_mode: bool = True
    openrouter_api_key: str = ""
    openrouter_model: str = ""
    openrouter_fallback_model: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    max_audio_bytes: int = 10_000_000
    max_audio_duration_seconds: int = 120
    stt_provider: str = "mock"
    stt_api_key: str = ""
    stt_model: str = ""
    stt_fallback_provider: str = ""
    stt_fallback_model: str = "qwen/qwen3-asr-flash-2026-02-10"
    groq_api_key: str = ""
    groq_stt_model: str = "whisper-large-v3-turbo"
    tts_provider: str = "mock"
    tts_api_key: str = ""
    tts_base_url: str = ""
    tts_speed: float = 1.0
    initial_admin_name: str = ""
    initial_admin_email: str = ""
    initial_admin_password: str = ""
    tts_lab_allowed_emails: str = ""
    #: E-mails com acesso a /admin/usuarios. Vazio = ninguém. Sem distinção de maiúsculas.
    admin_emails: str = ""
    placement_item_delivery_minutes: int = 30
    active_session_timeout_hours: int = 6
    min_completed_session_seconds: int = 15
    max_completed_session_hours: int = 6
    content_max_literal_chars: int = 80
    content_similarity_review_threshold: float = 0.35
    content_similarity_block_threshold: float = 0.55
    content_short_excerpt_max_chars: int = 240
    language_entitlements_enabled: bool = False
    #: Promoção do cronograma: dois checkpoints consecutivos, cada um com
    #: acerto individual mínimo. Não é média entre os dois.
    promotion_checkpoint_streak: int = 2
    promotion_min_accuracy: float = 0.80

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_db_url(cls, value: str) -> str:
        return normalize_database_url(str(value))

    @field_validator("cookie_domain", mode="before")
    @classmethod
    def _empty_domain_to_none(cls, value: object) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @field_validator("cookie_samesite", mode="before")
    @classmethod
    def _normalize_samesite(cls, value: object) -> str:
        text = str(value or "lax").strip().lower()
        if text not in {"lax", "strict", "none"}:
            return "lax"
        return text


@lru_cache
def get_settings() -> Settings:
    return Settings()