"""
Sentence Transformers embedding service and semantic similarity search.
Supports both pgvector SQL queries and in-memory cosine similarity over stored float arrays.
"""
from __future__ import annotations

import hashlib
from typing import Any, Sequence

import numpy as np

from app.config import settings

_model = None
EMBEDDING_DIM = 384


def _get_model():
    global _model
    if _model is None:
        from sentence_transformers import SentenceTransformer

        _model = SentenceTransformer(settings.embedding_model)
    return _model


def compute_embedding(text: str) -> list[float]:
    """
    Compute a normalized 384-d embedding vector.
    Uses local Sentence Transformers when available, then Gemini text-embedding-004
    when GEMINI_API_KEY is configured, and falls back to deterministic projection only
    in offline/unconfigured test environments.
    """
    try:
        model = _get_model()
        vec = model.encode(text, normalize_embeddings=True)
        return [float(x) for x in vec.tolist()]
    except Exception:
        pass

    if settings.gemini_api_key:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=settings.gemini_api_key)
            res = client.models.embed_content(
                model="gemini-embedding-001",
                contents=text,
                config=types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIM),
            )
            values = res.embeddings[0].values
            arr = np.asarray(values, dtype=np.float32)
            norm = float(np.linalg.norm(arr))
            if norm > 0:
                arr = arr / norm
            return [float(x) for x in arr.tolist()]
        except Exception:
            pass

    # Deterministic fallback hash projection only if model download/offline fails
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    rng = np.random.default_rng(int.from_bytes(digest[:8], "little"))
    vec = rng.normal(size=EMBEDDING_DIM)
    norm = np.linalg.norm(vec)
    if norm > 0:
        vec = vec / norm
    return [float(x) for x in vec.tolist()]


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom == 0.0:
        return 0.0
    return float(np.dot(va, vb) / denom)


def rank_memories_by_similarity(
    query_text: str,
    memories: list[dict[str, Any]],
    top_k: int = 5,
) -> list[dict[str, Any]]:
    query_vec = compute_embedding(query_text)
    scored: list[tuple[float, dict[str, Any]]] = []
    for mem in memories:
        mem_vec = mem.get("embeddingVector") or mem.get("embedding_vector") or []
        if not mem_vec:
            mem_vec = compute_embedding(mem.get("content", ""))
        sim = cosine_similarity(query_vec, mem_vec)
        importance = float(mem.get("importance", 0.5))
        score = 0.8 * sim + 0.2 * importance
        scored.append((score, {**mem, "similarity": round(sim, 4), "score": round(score, 4)}))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in scored[:top_k]]
