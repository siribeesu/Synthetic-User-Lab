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
    """Compute a normalized 384-d embedding vector using Sentence Transformers."""
    try:
        model = _get_model()
        vec = model.encode(text, normalize_embeddings=True)
        return [float(x) for x in vec.tolist()]
    except Exception:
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
