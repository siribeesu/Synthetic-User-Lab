from __future__ import annotations

from typing import Any
from fastapi import Depends, FastAPI, Header, HTTPException

from app.agents.interviewer import analyze_interview_session, run_interview_turn
from app.agents.orchestrator import (
    run_experiment_orchestrator,
    run_insights_and_bias_orchestrator,
    run_report_generation_agent,
)
from app.agents.simulation import run_browser_simulation
from app.agents.user_generation import run_user_generation_agent
from app.config import settings
from app.embeddings import compute_embedding, rank_memories_by_similarity
from app.schemas import (
    ExperimentRunRequest,
    InsightsRequest,
    InsightsResponse,
    InterviewAnalysisRequest,
    InterviewAnalysisResponse,
    InterviewTurnRequest,
    InterviewTurnResponse,
    MemoryEmbedRequest,
    MemoryEmbedResponse,
    MemorySearchRequest,
    MemorySearchResponse,
    SimulationRequest,
    SimulationResponse,
    UserGenerationRequest,
    UserGenerationResponse,
)

app = FastAPI(
    title="Synthetic User Intelligence AI Service",
    version="1.0.0",
    description="LangGraph multi-agent orchestration, Gemini structured generation, Sentence Transformers memory, and Playwright sandbox.",
)


def verify_internal_key(x_internal_api_key: str = Header(default="")) -> None:
    if settings.ai_service_api_key and x_internal_api_key != settings.ai_service_api_key:
        raise HTTPException(status_code=401, detail="Invalid internal API key")


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "gemini_configured": bool(settings.gemini_api_key),
        "allow_mock_ai": settings.allow_mock_ai,
        "model": settings.gemini_model,
        "embedding_model": settings.embedding_model,
    }


@app.post(
    "/agents/generate-users",
    response_model=UserGenerationResponse,
    dependencies=[Depends(verify_internal_key)],
)
def api_generate_users(req: UserGenerationRequest) -> UserGenerationResponse:
    return run_user_generation_agent(req)


@app.post(
    "/memories/embed",
    response_model=MemoryEmbedResponse,
    dependencies=[Depends(verify_internal_key)],
)
def api_embed_memory(req: MemoryEmbedRequest) -> MemoryEmbedResponse:
    return MemoryEmbedResponse(embedding=compute_embedding(req.content))


@app.post(
    "/memories/search",
    response_model=MemorySearchResponse,
    dependencies=[Depends(verify_internal_key)],
)
def api_search_memories(req: MemorySearchRequest) -> MemorySearchResponse:
    ranked = rank_memories_by_similarity(req.query, req.memories, top_k=req.top_k)
    return MemorySearchResponse(results=ranked)


@app.post(
    "/agents/interview/turn",
    response_model=InterviewTurnResponse,
    dependencies=[Depends(verify_internal_key)],
)
def api_interview_turn(req: InterviewTurnRequest) -> InterviewTurnResponse:
    return run_interview_turn(req)


@app.post(
    "/agents/interview/analyze",
    response_model=InterviewAnalysisResponse,
    dependencies=[Depends(verify_internal_key)],
)
def api_interview_analyze(req: InterviewAnalysisRequest) -> InterviewAnalysisResponse:
    return analyze_interview_session(req)


@app.post(
    "/agents/experiments/run",
    dependencies=[Depends(verify_internal_key)],
)
def api_run_experiment(req: ExperimentRunRequest) -> dict[str, Any]:
    return run_experiment_orchestrator(req)


@app.post(
    "/agents/simulations/run",
    response_model=SimulationResponse,
    dependencies=[Depends(verify_internal_key)],
)
async def api_run_simulation(req: SimulationRequest) -> SimulationResponse:
    return await run_browser_simulation(req)


@app.post(
    "/agents/insights/generate",
    response_model=InsightsResponse,
    dependencies=[Depends(verify_internal_key)],
)
def api_generate_insights(req: InsightsRequest) -> InsightsResponse:
    return run_insights_and_bias_orchestrator(req)


@app.post(
    "/agents/reports/generate",
    dependencies=[Depends(verify_internal_key)],
)
def api_generate_report(payload: dict[str, Any]) -> dict[str, Any]:
    return run_report_generation_agent(payload)
