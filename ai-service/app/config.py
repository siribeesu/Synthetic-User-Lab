from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    port: int = 8000
    database_url: str = "postgresql://postgres:postgres@localhost:5432/synthetic_users"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    ai_service_api_key: str = "dev-internal-ai-key"
    allow_mock_ai: bool = False
    embedding_model: str = "all-MiniLM-L6-v2"
    playwright_headless: bool = True

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
