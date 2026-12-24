import os
from fastapi.testclient import TestClient

# Ensure test environment uses explicit mock mode when testing without live API key
os.environ["AI_SERVICE_API_KEY"] = "test-key"
os.environ["ALLOW_MOCK_AI"] = "true"
os.environ["GEMINI_API_KEY"] = ""

from app.config import settings
from app.main import app
from app.embeddings import rank_memories_by_similarity

client = TestClient(app)
HEADERS = {"X-Internal-API-Key": "test-key"}


def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_internal_api_key_required():
    res = client.post(
        "/agents/generate-users",
        json={"project_name": "Test", "count": 1},
    )
    assert res.status_code == 401


def test_missing_api_key_without_mock_returns_503():
    prev_mock = settings.allow_mock_ai
    settings.allow_mock_ai = False
    try:
        res = client.post(
            "/agents/generate-users",
            headers=HEADERS,
            json={"project_name": "Test", "count": 1},
        )
        assert res.status_code == 503
    finally:
        settings.allow_mock_ai = prev_mock


def test_user_generation_agent_mock_mode():
    res = client.post(
        "/agents/generate-users",
        headers=HEADERS,
        json={
            "project_name": "B2B Analytics",
            "product_description": "Self-serve BI tool",
            "target_audience": "Product managers",
            "segment_name": "SMB",
            "count": 3,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_mock"] is True
    assert len(data["profiles"]) == 3
    codes = {p["simulation_code"] for p in data["profiles"]}
    assert len(codes) == 3


def test_interviewer_agent_turn_and_analysis():
    persona = {
        "display_name": "Synthetic Persona SU-001",
        "occupation": "Product Designer",
        "spending_habits": "Value-conscious",
        "frustrations": ["Hidden pricing tiers"],
    }
    turn = client.post(
        "/agents/interview/turn",
        headers=HEADERS,
        json={
            "topic": "Annual Pricing",
            "persona": persona,
            "relevant_memories": [{"content": "Dislikes surprise fees"}],
            "history": [],
        },
    )
    assert turn.status_code == 200
    body = turn.json()
    assert body["question"]
    assert body["answer"]
    assert body["sentiment"] in {"positive", "neutral", "negative", "mixed"}

    analysis = client.post(
        "/agents/interview/analyze",
        headers=HEADERS,
        json={
            "topic": "Annual Pricing",
            "persona": persona,
            "messages": [
                {"role": "interviewer", "content": body["question"]},
                {"role": "synthetic_user", "content": body["answer"]},
            ],
        },
    )
    assert analysis.status_code == 200
    assert "themes" in analysis.json()


def test_experiment_and_insights_orchestrators():
    exp_res = client.post(
        "/agents/experiments/run",
        headers=HEADERS,
        json={
            "experiment_id": "exp-1",
            "name": "Pricing Tier Test",
            "experiment_type": "PRICING",
            "hypothesis": "Transparent pricing improves conversion",
            "participants": [
                {"id": "u1", "displayName": "SU-001", "spendingHabits": "price-sensitive"},
                {"id": "u2", "displayName": "SU-002", "spendingHabits": "enterprise"},
            ],
            "memories_by_user": {},
        },
    )
    assert exp_res.status_code == 200
    exp_data = exp_res.json()
    assert len(exp_data["participant_outcomes"]) == 2
    assert len(exp_data["agent_executions"]) == 2

    ins_res = client.post(
        "/agents/insights/generate",
        headers=HEADERS,
        json={
            "project_name": "B2B Analytics",
            "synthetic_users": [{"location": "Austin, TX", "ageGroup": "25-34"}],
            "experiments": [exp_data["summary"]],
        },
    )
    assert ins_res.status_code == 200
    ins_data = ins_res.json()
    assert len(ins_data["recommendations"]) >= 1
    assert "behavioral_diversity_score" in ins_data["bias_report"]


def test_semantic_memory_ranking():
    memories = [
        {"id": "1", "content": "Rejected $99/mo plan due to high price", "importance": 0.9, "embeddingVector": [1.0, 0.0, 0.0]},
        {"id": "2", "content": "Prefers dark mode in analytics tools", "importance": 0.5, "embeddingVector": [0.0, 1.0, 0.0]},
    ]
    ranked = rank_memories_by_similarity("pricing cost expensive", memories, top_k=2)
    assert len(ranked) == 2
