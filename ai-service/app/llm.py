"""
Gemini LLM wrapper with Pydantic structured outputs and explicit configuration/mock handling.
Never pretends mock outputs are real AI results.
"""
from __future__ import annotations

import json
import time
from typing import Type, TypeVar

from fastapi import HTTPException
from google import genai
from google.genai import types
from pydantic import BaseModel

from app.config import settings

T = TypeVar("T", bound=BaseModel)


class LLMResult(BaseModel):
    model_used: str
    is_mock: bool
    latency_ms: int


def get_gemini_client() -> genai.Client | None:
    if not settings.gemini_api_key:
        return None
    return genai.Client(api_key=settings.gemini_api_key)


def ensure_ai_available() -> bool:
    """
    Returns True if real Gemini API is configured, False if running in explicit mock mode.
    Raises HTTP 503 if neither is available.
    """
    if settings.gemini_api_key:
        return True
    if settings.allow_mock_ai:
        return False
    raise HTTPException(
        status_code=503,
        detail=(
            "GEMINI_API_KEY is not configured in ai-service. "
            "Set GEMINI_API_KEY in ai-service/.env, or set ALLOW_MOCK_AI=true for local development."
        ),
    )


def generate_structured(
    system_prompt: str,
    user_prompt: str,
    response_schema: Type[T],
    temperature: float = 0.7,
) -> tuple[T, LLMResult]:
    """
    Calls Gemini API with structured JSON output matching `response_schema`.
    """
    start = time.perf_counter()
    client = get_gemini_client()
    if client is None:
        if not settings.allow_mock_ai:
            ensure_ai_available()
        raise RuntimeError("Mock mode must be handled explicitly by caller")

    try:
        schema_json = json.dumps(response_schema.model_json_schema())
        structured_system = (
            f"{system_prompt}\n\n"
            "You must respond with ONLY valid JSON that strictly conforms to this JSON Schema:\n"
            f"{schema_json}"
        )
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=user_prompt,
            config=types.GenerateContentConfig(
                system_instruction=structured_system,
                temperature=temperature,
                response_mime_type="application/json",
            ),
        )
        raw_text = (response.text or "{}").strip()
        if raw_text.startswith("```"):
            raw_text = raw_text.strip("`").removeprefix("json").strip()
        parsed = response_schema.model_validate_json(raw_text)
        latency_ms = int((time.perf_counter() - start) * 1000)
        return parsed, LLMResult(
            model_used=settings.gemini_model,
            is_mock=False,
            latency_ms=latency_ms,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Gemini API structured generation failed: {exc}",
        ) from exc


def generate_text(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.7,
) -> tuple[str, LLMResult]:
    start = time.perf_counter()
    client = get_gemini_client()
    if client is None:
        ensure_ai_available()
        raise RuntimeError("Mock mode must be handled explicitly by caller")

    try:
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=user_prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=temperature,
            ),
        )
        latency_ms = int((time.perf_counter() - start) * 1000)
        return (response.text or "").strip(), LLMResult(
            model_used=settings.gemini_model,
            is_mock=False,
            latency_ms=latency_ms,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Gemini API text generation failed: {exc}",
        ) from exc
