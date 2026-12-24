"""
User Generation Agent (LangGraph node + Gemini structured output).
Generates diverse synthetic user profiles, avoiding duplicates and separating
user-provided context from AI-inferred assumptions.
"""
from __future__ import annotations

import time
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel

from app.llm import ensure_ai_available, generate_structured
from app.schemas import SyntheticUserProfile, UserGenerationRequest, UserGenerationResponse


class _ProfilesEnvelope(BaseModel):
    profiles: list[SyntheticUserProfile]


class _UserGenState(TypedDict):
    request: UserGenerationRequest
    profiles: list[SyntheticUserProfile]
    model_used: str
    is_mock: bool
    latency_ms: int


def _generate_node(state: _UserGenState) -> _UserGenState:
    req = state["request"]
    ai_ready = ensure_ai_available()

    if not ai_ready:
        # Explicit development mock mode when ALLOW_MOCK_AI=true and GEMINI_API_KEY is unset
        start = time.perf_counter()
        profiles: list[SyntheticUserProfile] = []
        base_idx = len(req.existing_codes) + 1
        archetypes = [
            ("25-34", "Austin, TX", "Product Designer", "$75k-$100k", "High", "Value-conscious, compares alternatives", "Analytical and visual", ["Clear UX", "Fast onboarding"]),
            ("35-44", "Chicago, IL", "Operations Manager", "$100k-$140k", "Medium", "ROI-driven, prefers annual billing", "Risk-averse, seeks social proof", ["Reliability", "Team permissions"]),
            ("18-24", "Brooklyn, NY", "Graduate Student", "$20k-$40k", "Very High", "Price-sensitive, free-tier first", "Impulsive on low-cost trials", ["Free plan", "Mobile-first"]),
            ("45-54", "Seattle, WA", "VP of Engineering", "$160k+", "Very High", "Willing to pay for security & SLA", "Checklist-driven, delegates evaluation", ["SSO/RBAC", "API docs"]),
        ]
        for i in range(req.count):
            arch = archetypes[(base_idx + i) % len(archetypes)]
            code = f"SU-{base_idx + i:03d}"
            profiles.append(
                SyntheticUserProfile(
                    simulation_code=code,
                    display_name=f"Synthetic Persona {code}",
                    age_group=arch[0],
                    location=arch[1],
                    occupation=arch[2],
                    income_range=arch[3],
                    tech_familiarity=arch[4],
                    spending_habits=arch[5],
                    personality_traits={"openness": 0.72, "conscientiousness": 0.68, "price_sensitivity": 0.6 + (i % 3) * 0.1},
                    preferences={"communication_style": "direct", "preferred_segment": req.segment_name},
                    goals=arch[7],
                    frustrations=["Hidden pricing tiers", "Slow checkout or onboarding"],
                    decision_patterns=arch[6],
                    brand_preferences=["Linear", "Notion"],
                    purchase_motivations=["Time savings", "Clear ROI"],
                    behavioral_constraints=["Avoids unverified payment forms", "Abandons if setup > 5 minutes"],
                    ai_assumptions={
                        "mode": "mock_development",
                        "user_provided_segment": req.segment_name,
                        "inferred_traits": ["income_range", "personality_traits", "behavioral_constraints"],
                    },
                )
            )
        return {
            **state,
            "profiles": profiles,
            "model_used": "mock-development-generator",
            "is_mock": True,
            "latency_ms": int((time.perf_counter() - start) * 1000),
        }

    system_prompt = (
        "You are the User Generation Agent in a Synthetic User Intelligence Platform. "
        "Generate realistic, behaviorally diverse synthetic customer personas for product research. "
        "Rules:\n"
        "1. Never claim synthetic profiles are real human customers.\n"
        "2. Ensure high demographic, psychographic, and behavioral diversity across the batch.\n"
        "3. Avoid duplicating any existing simulation codes or summaries.\n"
        "4. Clearly record in `ai_assumptions` which attributes were inferred by AI vs provided by the researcher."
    )

    user_prompt = (
        f"Project: {req.project_name}\n"
        f"Product Description: {req.product_description}\n"
        f"Target Audience: {req.target_audience}\n"
        f"Segment: {req.segment_name} — {req.segment_description}\n"
        f"Research Objectives: {', '.join(req.research_objectives)}\n"
        f"Existing Codes to avoid: {', '.join(req.existing_codes)}\n"
        f"Existing Persona Summaries to avoid duplicating: {req.existing_summaries[:15]}\n\n"
        f"Generate exactly {req.count} distinct synthetic user profiles with unique simulation_code values "
        f"(e.g. SU-001, SU-002, continuing after existing codes)."
    )

    parsed, meta = generate_structured(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_schema=_ProfilesEnvelope,
        temperature=0.85,
    )
    return {
        **state,
        "profiles": parsed.profiles,
        "model_used": meta.model_used,
        "is_mock": meta.is_mock,
        "latency_ms": meta.latency_ms,
    }


_graph_builder = StateGraph(_UserGenState)
_graph_builder.add_node("generate", _generate_node)
_graph_builder.add_edge(START, "generate")
_graph_builder.add_edge("generate", END)
_user_gen_graph = _graph_builder.compile()


def run_user_generation_agent(req: UserGenerationRequest) -> UserGenerationResponse:
    result = _user_gen_graph.invoke(
        {
            "request": req,
            "profiles": [],
            "model_used": "",
            "is_mock": False,
            "latency_ms": 0,
        }
    )
    return UserGenerationResponse(
        profiles=result["profiles"],
        model_used=result["model_used"],
        is_mock=result["is_mock"],
        latency_ms=result["latency_ms"],
    )
