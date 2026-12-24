from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class SyntheticUserProfile(BaseModel):
    simulation_code: str = Field(..., description="Unique ID within simulation, e.g. SU-001")
    display_name: str
    age_group: str
    location: str
    occupation: str
    income_range: str | None = None
    tech_familiarity: str
    spending_habits: str
    personality_traits: dict[str, Any] = Field(default_factory=dict)
    preferences: dict[str, Any] = Field(default_factory=dict)
    goals: list[str] = Field(default_factory=list)
    frustrations: list[str] = Field(default_factory=list)
    decision_patterns: str
    brand_preferences: list[str] = Field(default_factory=list)
    purchase_motivations: list[str] = Field(default_factory=list)
    behavioral_constraints: list[str] = Field(default_factory=list)
    ai_assumptions: dict[str, Any] = Field(
        default_factory=dict,
        description="Explicitly marks which attributes were inferred by AI vs provided by user",
    )


class UserGenerationRequest(BaseModel):
    project_name: str
    product_description: str = ""
    target_audience: str = ""
    research_objectives: list[str] = Field(default_factory=list)
    segment_name: str = "General"
    segment_description: str = ""
    count: int = Field(default=3, ge=1, le=20)
    existing_codes: list[str] = Field(default_factory=list)
    existing_summaries: list[str] = Field(default_factory=list)


class UserGenerationResponse(BaseModel):
    profiles: list[SyntheticUserProfile]
    model_used: str
    is_mock: bool
    latency_ms: int
    disclaimer: str = (
        "Synthetic AI-generated personas; they simulate hypothetical customer profiles "
        "and do not represent actual human customers."
    )


class MemoryEmbedRequest(BaseModel):
    content: str


class MemoryEmbedResponse(BaseModel):
    embedding: list[float]


class MemorySearchRequest(BaseModel):
    query: str
    memories: list[dict[str, Any]]
    top_k: int = 5


class MemorySearchResponse(BaseModel):
    results: list[dict[str, Any]]


class InterviewTurnRequest(BaseModel):
    topic: str
    objectives: list[str] = Field(default_factory=list)
    product_context: str = ""
    persona: dict[str, Any]
    relevant_memories: list[dict[str, Any]] = Field(default_factory=list)
    history: list[dict[str, Any]] = Field(default_factory=list)
    interviewer_prompt: str | None = None
    auto_generate_question: bool = True


class InterviewTurnResponse(BaseModel):
    question: str
    follow_up_reason: str
    answer: str
    sentiment: Literal["positive", "neutral", "negative", "mixed"]
    extracted_themes: list[str] = Field(default_factory=list)
    new_memory_content: str
    new_memory_type: Literal["SHORT_TERM", "LONG_TERM", "PREFERENCE", "EPISODIC"] = "EPISODIC"
    model_used: str
    is_mock: bool
    latency_ms: int


class InterviewAnalysisRequest(BaseModel):
    topic: str
    persona: dict[str, Any]
    messages: list[dict[str, Any]]


class InterviewAnalysisResponse(BaseModel):
    summary: str
    frustrations: list[str]
    themes: list[str]
    sentiment_score: float = Field(ge=-1.0, le=1.0)
    key_preference_memory: str
    model_used: str
    is_mock: bool
    latency_ms: int


class ExperimentRunRequest(BaseModel):
    experiment_id: str
    name: str
    experiment_type: str
    hypothesis: str
    configuration: dict[str, Any] = Field(default_factory=dict)
    scenarios: list[dict[str, Any]] = Field(default_factory=list)
    product_context: str = ""
    participants: list[dict[str, Any]] = Field(default_factory=list)
    memories_by_user: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)


class SimulationRequest(BaseModel):
    session_id: str
    target_url: str
    objective: str
    constraints: list[str] = Field(default_factory=list)
    persona: dict[str, Any]
    relevant_memories: list[dict[str, Any]] = Field(default_factory=list)
    approved_external_actions: bool = False


class SimulationEventItem(BaseModel):
    step_index: int
    category: Literal["OBSERVED_BROWSER_EVENT", "INFERRED_INTENTION"]
    event_type: str
    page_url: str | None = None
    selector: str | None = None
    description: str
    payload: dict[str, Any] = Field(default_factory=dict)
    is_error: bool = False


class SimulationResponse(BaseModel):
    status: Literal["COMPLETED", "AWAITING_APPROVAL", "FAILED"]
    task_completed: bool
    abandoned: bool
    abandonment_reason: str | None = None
    requires_approval: bool = False
    pending_action: dict[str, Any] | None = None
    duration_ms: int
    summary: str
    events: list[SimulationEventItem]
    model_used: str
    is_mock: bool


class InsightsRequest(BaseModel):
    project_name: str
    product_context: str = ""
    objectives: list[str] = Field(default_factory=list)
    synthetic_users: list[dict[str, Any]] = Field(default_factory=list)
    experiments: list[dict[str, Any]] = Field(default_factory=list)
    interviews: list[dict[str, Any]] = Field(default_factory=list)
    simulations: list[dict[str, Any]] = Field(default_factory=list)


class RecommendationItem(BaseModel):
    identified_problem: str
    relevant_segment: str
    supporting_evidence: list[str]
    explanation: str
    suggested_improvement: str
    confidence_level: Literal["low", "medium", "high"]
    uncertainty_notes: str
    follow_up_experiment: str


class FindingItem(BaseModel):
    title: str
    category: str
    segment_name: str | None = None
    description: str
    evidence: list[str]
    severity: Literal["low", "medium", "high", "critical"]
    sentiment: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)


class BiasGapReport(BaseModel):
    representation_gaps: list[str]
    demographic_skew: str
    behavioral_diversity_score: float = Field(ge=0.0, le=1.0)
    mitigation_suggestions: list[str]


class InsightsResponse(BaseModel):
    findings: list[FindingItem]
    recommendations: list[RecommendationItem]
    bias_report: BiasGapReport
    agent_executions: list[dict[str, Any]]
    model_used: str
    is_mock: bool
