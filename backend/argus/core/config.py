from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", populate_by_name=True)

    backend: Literal["demo", "supabase"] = Field("demo", validation_alias="ARGUS_BACKEND")
    sqlite_path: str = Field("./argus-demo.db", validation_alias="ARGUS_SQLITE_PATH")
    demo_secret: str = Field("", validation_alias="ARGUS_DEMO_SECRET")

    supabase_url: str = Field("", validation_alias="SUPABASE_URL")
    supabase_key: str = Field("", validation_alias="SUPABASE_PUBLISHABLE_KEY")

    agent_mode: Literal["demo", "claude"] = Field("demo", validation_alias="ARGUS_AGENT_MODE")
    agent_model: str = Field("claude-opus-5-6", validation_alias="ARGUS_AGENT_MODEL")
    anthropic_api_key: str = Field("", validation_alias="ANTHROPIC_API_KEY")

    user_agent: str = Field("ArgusOS/0.1", validation_alias="ARGUS_USER_AGENT")
    news_topic: str = Field(
        "(economy OR climate OR infrastructure) sourcelang:portuguese",
        validation_alias="ARGUS_NEWS_TOPIC",
    )
    rate_limit_per_minute: int = Field(240, validation_alias="ARGUS_RATE_LIMIT")
    max_image_mb: int = Field(15, validation_alias="ARGUS_MAX_IMAGE_MB")

    @model_validator(mode="after")
    def _check_supabase(self):
        self.supabase_url = self.supabase_url.rstrip("/")
        if self.backend == "supabase" and not (self.supabase_url and self.supabase_key):
            raise ValueError(
                "ARGUS_BACKEND=supabase exige SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY"
            )
        if self.supabase_key.startswith("sb_secret_"):
            raise ValueError("Use a chave publicável: a chave secreta ignora o RLS")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
