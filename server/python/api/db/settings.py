import os
from pathlib import Path
from typing import Optional
from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

_repo_root = Path(__file__).resolve().parents[4]


class DatabaseSettings(BaseSettings):
    # App environment (development, staging, production, test)
    APP_ENV: str = Field(default="production", validation_alias="APP_ENV")

    # Database connections
    DATABASE_URL: SecretStr = Field(default=SecretStr("postgresql://postgres:postgres@localhost:5432/difaryx"), validation_alias="DATABASE_URL")
    DATABASE_POOL_SIZE: int = Field(default=5, validation_alias="DATABASE_POOL_SIZE")
    DATABASE_MAX_OVERFLOW: int = Field(default=10, validation_alias="DATABASE_MAX_OVERFLOW")

    # Auth configuration
    AUTH_PROVIDER: str = Field(default="firebase", validation_alias="AUTH_PROVIDER")
    FIREBASE_PROJECT_ID: Optional[str] = Field(default=None, validation_alias="FIREBASE_PROJECT_ID")
    FIREBASE_WEB_API_KEY: Optional[SecretStr] = None
    WEB_ORIGIN: Optional[str] = None
    WEB_SESSION_TTL_SECONDS: int = Field(default=28800, ge=300, le=86400)
    PUBLIC_BETA_SELF_SERVICE: bool = False
    GOOGLE_LOGIN_CLIENT_ID: Optional[str] = None
    GOOGLE_LOGIN_CLIENT_SECRET: Optional[SecretStr] = None

    # FastAPI settings
    CORS_ALLOWED_ORIGINS: str = Field(default="http://localhost:5173", validation_alias="CORS_ALLOWED_ORIGINS")

    model_config = SettingsConfigDict(
        env_file=(
            str(_repo_root / ".env"),
            str(_repo_root / ".env.local"),
        ),
        env_file_encoding="utf-8",
        extra="ignore"
    )

    def get_database_url_str(self) -> str:
        url = self.DATABASE_URL.get_secret_value()
        if url.startswith("postgresql://"):
            url = "postgresql+psycopg://" + url[len("postgresql://"):]
        return url


# Instantiate settings globally
settings = DatabaseSettings()
