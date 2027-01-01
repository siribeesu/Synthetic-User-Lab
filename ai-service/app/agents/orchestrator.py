"""
Central LangGraph Multi-Agent Orchestrator.
Implements distinct, testable nodes for:
1. ResearchPlanningAgent
2. BehaviourAnalysisAgent
3. SentimentAnalysisAgent
4. BiasDetectionAgent
5. RecommendationAgent
6. ReportGenerationAgent
"""
from __future__ import annotations

import time
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel

from app.llm import ensure_ai_available, generate_structured
from app.schemas import (
    BiasGapReport,
    ExperimentRunRequest,
    FindingItem,
    InsightsRequest,
    InsightsResponse,
    RecommendationItem,
)


class _ParticipantDecision(BaseModel):
    decision: str
    completed: bool
    willingness_to_pay_score: float
    sentiment: str
    reasoning: str
    new_memory: str


class _ExperimentPlanOut(BaseModel):
    evaluation_criteria: list[str]
    key_questions: list[str]
    expected_failure_modes: list[str]


class _InsightsEnvelope(BaseModel):
    findings: list[FindingItem]
    recommendations: list[RecommendationItem]
    bias_report: BiasGapReport


class _ReportOut(BaseModel):
    executive_summary: str
    key_findings_bullets: list[str]
    limitations_and_uncertainty: str


# ---------- Experiment Orchestrator ----------

class _ExpState(TypedDict):
    req: ExperimentRunRequest
    plan: dict[str, Any]
    participant_outcomes: list[dict[str, Any]]
    summary: dict[str, Any]
    agent_executions: list[dict[str, Any]]
    model_used: str
    is_mock: bool


def _research_planning_node(state: _ExpState) -> _ExpState:
    req = state["req"]
    start = time.perf_counter()
    if not ensure_ai_available():
        plan = {
            "evaluation_criteria": ["Value clarity", "Price-to-value fit", "Task completion"],
            "key_questions": [f"Does {req.name} validate: {req.hypothesis}?"],
            "expected_failure_modes": ["Price objection", "Unclear onboarding"],
        }
        exec_log = {
            "agentName": "ResearchPlanningAgent",
            "status": "COMPLETED",
            "latencyMs": int((time.perf_counter() - start) * 1000),
            "modelUsed": "mock-planner",
            "isMock": True,
            "outputPayload": plan,
        }
        return {**state, "plan": plan, "agent_executions": [*state["agent_executions"], exec_log]}

    out, meta = generate_structured(
        system_prompt="You are the Research Planning Agent. Convert the research hypothesis into structured evaluation criteria.",
        user_prompt=f"Experiment: {req.name}\nType: {req.experiment_type}\nHypothesis: {req.hypothesis}\nConfig: {req.configuration}",
        response_schema=_ExperimentPlanOut,
        temperature=0.4,
    )
    plan = out.model_dump()
    exec_log = {
        "agentName": "ResearchPlanningAgent",
        "status": "COMPLETED",
        "latencyMs": meta.latency_ms,
        "modelUsed": meta.model_used,
        "isMock": False,
        "outputPayload": plan,
    }
    return {
        **state,
        "plan": plan,
        "agent_executions": [*state["agent_executions"], exec_log],
        "model_used": meta.model_used,
    }


def _behaviour_analysis_node(state: _ExpState) -> _ExpState:
    req = state["req"]
    start = time.perf_counter()
    outcomes: list[dict[str, Any]] = []
    ai_ready = ensure_ai_available()
    model_used = state.get("model_used") or "mock-behaviour-agent"
    is_mock = not ai_ready

    for idx, participant in enumerate(req.participants):
        uid = participant["id"]
        memories = req.memories_by_user.get(uid, [])
        variant = "Variant A" if idx % 2 == 0 else "Variant B"

        if not ai_ready:
            # Deterministic persona-grounded simulation in explicit mock mode
            price_sensitive = "price" in str(participant.get("spendingHabits", "")).lower() or "budget" in str(participant.get("spendingHabits", "")).lower()
            completed = not (req.experiment_type == "PRICING" and price_sensitive and idx % 2 == 1)
            wtp = 0.42 if price_sensitive else 0.78
            sentiment = "positive" if completed else "negative"
            outcomes.append(
                {
                    "syntheticUserId": uid,
                    "displayName": participant.get("displayName"),
                    "assignedVariant": variant,
                    "completed": completed,
                    "outcome": {
                        "decision": "adopt" if completed else "reject",
                        "willingness_to_pay_score": wtp,
                        "sentiment": sentiment,
                        "reasoning": (
                            f"Consistent with spending habits ({participant.get('spendingHabits')}) "
                            + (f"and prior memory ({memories[0].get('content')})" if memories else "")
                        ),
                    },
                    "newMemory": (
                        f"In experiment '{req.name}', decided to {'adopt' if completed else 'reject'} "
                        f"({variant}) due to {participant.get('spendingHabits')}."
                    ),
                }
            )
        else:
            out, meta = generate_structured(
                system_prompt=(
                    "You are the Behaviour Analysis Agent simulating a specific synthetic user in a product experiment. "
                    "Remain strictly consistent with their persona traits, constraints, and prior memories. "
                    "Ground every decision, price reference, and feature evaluation strictly in the provided "
                    "Product Context, Configuration, Scenarios, and Persona data—do not fabricate facts."
                ),
                user_prompt=(
                    f"Experiment: {req.name} ({req.experiment_type})\n"
                    f"Hypothesis: {req.hypothesis}\n"
                    f"Assigned Variant: {variant}\n"
                    f"Configuration: {req.configuration}\n"
                    f"Scenarios: {req.scenarios}\n"
                    f"Product Context: {req.product_context}\n"
                    f"Persona: {participant}\n"
                    f"Prior Memories: {memories[:5]}\n"
                    f"Evaluation Plan: {state['plan']}"
                ),
                response_schema=_ParticipantDecision,
                temperature=0.3,
            )
            model_used = meta.model_used
            outcomes.append(
                {
                    "syntheticUserId": uid,
                    "displayName": participant.get("displayName"),
                    "assignedVariant": variant,
                    "completed": out.completed,
                    "outcome": {
                        "decision": out.decision,
                        "willingness_to_pay_score": out.willingness_to_pay_score,
                        "sentiment": out.sentiment,
                        "reasoning": out.reasoning,
                    },
                    "newMemory": out.new_memory,
                }
            )

    completed_count = sum(1 for o in outcomes if o["completed"])
    total = max(len(outcomes), 1)
    avg_wtp = sum(o["outcome"]["willingness_to_pay_score"] for o in outcomes) / total
    sentiment_counts: dict[str, int] = {}
    for o in outcomes:
        s = o["outcome"]["sentiment"]
        sentiment_counts[s] = sentiment_counts.get(s, 0) + 1

    summary = {
        "totalParticipants": len(outcomes),
        "completionRate": round(completed_count / total, 4),
        "abandonmentRate": round((total - completed_count) / total, 4),
        "averageWillingnessToPay": round(avg_wtp, 4),
        "sentimentDistribution": sentiment_counts,
        "plan": state["plan"],
    }

    exec_log = {
        "agentName": "BehaviourAnalysisAgent",
        "status": "COMPLETED",
        "latencyMs": int((time.perf_counter() - start) * 1000),
        "modelUsed": model_used,
        "isMock": is_mock,
        "outputPayload": summary,
    }
    return {
        **state,
        "participant_outcomes": outcomes,
        "summary": summary,
        "agent_executions": [*state["agent_executions"], exec_log],
        "model_used": model_used,
        "is_mock": is_mock,
    }


_exp_builder = StateGraph(_ExpState)
_exp_builder.add_node("research_planning", _research_planning_node)
_exp_builder.add_node("behaviour_analysis", _behaviour_analysis_node)
_exp_builder.add_edge(START, "research_planning")
_exp_builder.add_edge("research_planning", "behaviour_analysis")
_exp_builder.add_edge("behaviour_analysis", END)
_exp_graph = _exp_builder.compile()


def run_experiment_orchestrator(req: ExperimentRunRequest) -> dict[str, Any]:
    res = _exp_graph.invoke(
        {
            "req": req,
            "plan": {},
            "participant_outcomes": [],
            "summary": {},
            "agent_executions": [],
            "model_used": "",
            "is_mock": False,
        }
    )
    return {
        "plan": res["plan"],
        "participant_outcomes": res["participant_outcomes"],
        "summary": res["summary"],
        "agent_executions": res["agent_executions"],
        "model_used": res["model_used"],
        "is_mock": res["is_mock"],
    }


# ---------- Insights, Bias Detection & Recommendations Orchestrator ----------

def run_insights_and_bias_orchestrator(req: InsightsRequest) -> InsightsResponse:
    start = time.perf_counter()
    ai_ready = ensure_ai_available()

    if not ai_ready:
        locations = {u.get("location", "Unknown") for u in req.synthetic_users}
        age_groups = {u.get("ageGroup", "Unknown") for u in req.synthetic_users}
        gaps = []
        if len(age_groups) < 3:
            gaps.append("Limited age-group diversity across synthetic cohort.")
        if len(locations) < 2:
            gaps.append("Geographic concentration in synthetic personas.")
        if not gaps:
            gaps.append("Cohort covers multiple segments, though real-world edge cases remain untested.")

        findings = [
            FindingItem(
                title="Pricing & Onboarding Friction Detected",
                category="pricing_and_ux",
                segment_name="Budget-Conscious Users",
                description=(
                    f"Analysis across {len(req.experiments)} experiment(s), {len(req.interviews)} interview(s), "
                    f"and {len(req.simulations)} simulation(s) indicates sensitivity to upfront pricing clarity."
                ),
                evidence=[
                    f"Experiments analyzed: {len(req.experiments)}",
                    f"Interviews analyzed: {len(req.interviews)}",
                ],
                severity="high",
                sentiment="mixed",
                confidence=0.74,
            )
        ]
        recommendations = [
            RecommendationItem(
                identified_problem="Users hesitate when pricing tiers and onboarding steps are unclear.",
                relevant_segment="Budget-Conscious & SMB Evaluators",
                supporting_evidence=[
                    f"Derived from {len(req.experiments)} stored experiment(s) and {len(req.interviews)} interview(s)."
                ],
                explanation="Personas with cost constraints require transparent tier comparison before committing.",
                suggested_improvement="Introduce an interactive pricing calculator and a 5-minute guided sandbox trial.",
                confidence_level="medium",
                uncertainty_notes="Based on synthetic simulation data; validate with real customer interviews before full rollout.",
                follow_up_experiment="Run an A/B pricing page test comparing transparent tier breakdown vs current layout.",
            )
        ]
        bias_report = BiasGapReport(
            representation_gaps=gaps,
            demographic_skew=f"Observed {len(age_groups)} age groups and {len(locations)} locations.",
            behavioral_diversity_score=round(min(1.0, 0.4 + 0.1 * len(age_groups) + 0.1 * len(locations)), 2),
            mitigation_suggestions=["Generate additional personas in underrepresented age and income brackets."],
        )
        latency = int((time.perf_counter() - start) * 1000)
        return InsightsResponse(
            findings=findings,
            recommendations=recommendations,
            bias_report=bias_report,
            agent_executions=[
                {"agentName": "SentimentAnalysisAgent", "status": "COMPLETED", "latencyMs": latency, "isMock": True},
                {"agentName": "BiasDetectionAgent", "status": "COMPLETED", "latencyMs": latency, "isMock": True},
                {"agentName": "RecommendationAgent", "status": "COMPLETED", "latencyMs": latency, "isMock": True},
            ],
            model_used="mock-insights-orchestrator",
            is_mock=True,
        )

    system_prompt = (
        "You are a multi-agent research synthesis system combining SentimentAnalysisAgent, "
        "BiasDetectionAgent, and RecommendationAgent. "
        "Produce:\n"
        "1. Concrete findings grounded ONLY in the provided experiment, interview, and simulation data.\n"
        "2. Actionable recommendations with explicit uncertainty notes and follow-up experiments.\n"
        "3. A BiasGapReport identifying demographic or behavioral gaps in the synthetic user cohort.\n"
        "Never present speculative predictions as guaranteed business outcomes."
    )
    user_prompt = (
        f"Project: {req.project_name}\n"
        f"Product Context: {req.product_context}\n"
        f"Objectives: {req.objectives}\n"
        f"Synthetic Users ({len(req.synthetic_users)}): {req.synthetic_users[:25]}\n"
        f"Experiments ({len(req.experiments)}): {req.experiments[:10]}\n"
        f"Interviews ({len(req.interviews)}): {req.interviews[:10]}\n"
        f"Simulations ({len(req.simulations)}): {req.simulations[:10]}"
    )

    out, meta = generate_structured(system_prompt, user_prompt, _InsightsEnvelope, temperature=0.4)
    return InsightsResponse(
        findings=out.findings,
        recommendations=out.recommendations,
        bias_report=out.bias_report,
        agent_executions=[
            {"agentName": "SentimentAnalysisAgent", "status": "COMPLETED", "latencyMs": meta.latency_ms, "modelUsed": meta.model_used, "isMock": False},
            {"agentName": "BiasDetectionAgent", "status": "COMPLETED", "latencyMs": meta.latency_ms, "modelUsed": meta.model_used, "isMock": False},
            {"agentName": "RecommendationAgent", "status": "COMPLETED", "latencyMs": meta.latency_ms, "modelUsed": meta.model_used, "isMock": False},
        ],
        model_used=meta.model_used,
        is_mock=False,
    )


def run_report_generation_agent(payload: dict[str, Any]) -> dict[str, Any]:
    if not ensure_ai_available():
        return {
            "executive_summary": (
                f"Research report for '{payload.get('projectName', 'Project')}' synthesizing "
                f"{len(payload.get('experiments', []))} experiments and {len(payload.get('syntheticUsers', []))} synthetic personas."
            ),
            "key_findings_bullets": [
                f.get("title", "Finding") for f in payload.get("findings", [])[:5]
            ] or ["Run experiments and interviews to populate findings."],
            "limitations_and_uncertainty": (
                "Synthetic user simulations provide directional hypotheses and usability signals; "
                "they do not replace real human participant research."
            ),
            "model_used": "mock-report-agent",
            "is_mock": True,
        }

    out, meta = generate_structured(
        system_prompt="You are the Report Generation Agent. Write a clear, objective executive summary and limitations statement.",
        user_prompt=str(payload)[:12000],
        response_schema=_ReportOut,
        temperature=0.3,
    )
    return {
        **out.model_dump(),
        "model_used": meta.model_used,
        "is_mock": False,
    }
