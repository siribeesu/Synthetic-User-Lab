"""
Interviewer Agent (LangGraph).
Conducts adaptive qualitative interviews with synthetic users, grounded in their
personality profile and retrieved semantic memories. Also extracts themes and sentiment.
"""
from __future__ import annotations

import time
from typing import Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

from app.llm import ensure_ai_available, generate_structured
from app.schemas import (
    InterviewAnalysisRequest,
    InterviewAnalysisResponse,
    InterviewTurnRequest,
    InterviewTurnResponse,
)


class _InterviewerQuestionOut(BaseModel):
    question: str
    follow_up_reason: str


class _PersonaResponseOut(BaseModel):
    answer: str
    sentiment: Literal["positive", "neutral", "negative", "mixed"]
    extracted_themes: list[str]
    new_memory_content: str
    new_memory_type: Literal["SHORT_TERM", "LONG_TERM", "PREFERENCE", "EPISODIC"]


class _InterviewAnalysisOut(BaseModel):
    summary: str
    frustrations: list[str]
    themes: list[str]
    sentiment_score: float = Field(ge=-1.0, le=1.0)
    key_preference_memory: str


class _TurnState(TypedDict):
    req: InterviewTurnRequest
    question: str
    follow_up_reason: str
    answer: str
    sentiment: Literal["positive", "neutral", "negative", "mixed"]
    extracted_themes: list[str]
    new_memory_content: str
    new_memory_type: Literal["SHORT_TERM", "LONG_TERM", "PREFERENCE", "EPISODIC"]
    model_used: str
    is_mock: bool
    latency_ms: int


def _question_node(state: _TurnState) -> _TurnState:
    req = state["req"]
    if req.interviewer_prompt and not req.auto_generate_question:
        return {
            **state,
            "question": req.interviewer_prompt,
            "follow_up_reason": "Researcher-provided question",
        }

    if not ensure_ai_available():
        turn_num = len(req.history) // 2 + 1
        q = (
            req.interviewer_prompt
            or (
                f"Considering your role as {req.persona.get('occupation', 'a user')}, "
                f"what is your primary reaction to {req.topic}?"
                if turn_num == 1
                else f"You mentioned concerns earlier. How would {req.topic} need to change for you to adopt it?"
            )
        )
        return {
            **state,
            "question": q,
            "follow_up_reason": "Mock adaptive follow-up based on conversation turn",
        }

    system_prompt = (
        "You are an expert UX & Product Researcher conducting an adaptive qualitative interview. "
        "Ask ONE concise, open-ended question that builds on the participant's previous answers and "
        "addresses the research objectives without leading the participant."
    )
    user_prompt = (
        f"Topic: {req.topic}\n"
        f"Objectives: {', '.join(req.objectives)}\n"
        f"Product Context: {req.product_context}\n"
        f"Conversation History: {req.history[-8:]}\n"
        f"Researcher guidance (optional): {req.interviewer_prompt or 'None'}\n"
    )
    out, _ = generate_structured(system_prompt, user_prompt, _InterviewerQuestionOut, temperature=0.6)
    return {
        **state,
        "question": out.question,
        "follow_up_reason": out.follow_up_reason,
    }


def _persona_reply_node(state: _TurnState) -> _TurnState:
    req = state["req"]
    start = time.perf_counter()

    if not ensure_ai_available():
        p = req.persona
        memories_txt = "; ".join(m.get("content", "") for m in req.relevant_memories[:3])
        frustrations = ", ".join(p.get("frustrations", ["unclear value"])[:2])
        answer = (
            f"As a {p.get('occupation', 'customer')} ({p.get('spending_habits', 'budget-conscious')}), "
            f"my main concern about {req.topic} relates to {frustrations}. "
            + (f"Consistent with my past experience ({memories_txt}), " if memories_txt else "")
            + "I need transparent pricing and fast time-to-value before committing."
        )
        return {
            **state,
            "answer": answer,
            "sentiment": "mixed",
            "extracted_themes": ["Pricing transparency", "Onboarding speed"],
            "new_memory_content": f"Expressed concern about {frustrations} regarding {req.topic}.",
            "new_memory_type": "PREFERENCE",
            "model_used": "mock-development-interviewer",
            "is_mock": True,
            "latency_ms": int((time.perf_counter() - start) * 1000),
        }

    system_prompt = (
        "You are roleplaying a specific synthetic user persona in a product research interview. "
        "Stay 100% consistent with the persona's traits, spending habits, behavioral constraints, "
        "and retrieved memories. Base every product reference, feature, or price strictly on the "
        "provided Product Context and Uploaded Reference Documents—never invent unstated product facts. "
        "If the persona previously rejected something for price or usability, retain that stance unless "
        "compelling new information is presented."
    )
    user_prompt = (
        f"Persona Profile: {req.persona}\n"
        f"Retrieved Long-Term/Episodic Memories: {req.relevant_memories}\n"
        f"Product Context: {req.product_context}\n"
        f"Recent Conversation: {req.history[-6:]}\n"
        f"Interviewer Question: {state['question']}\n\n"
        "Respond authentically in first person as this persona, then extract sentiment, themes, and one concise memory to persist."
    )
    out, meta = generate_structured(system_prompt, user_prompt, _PersonaResponseOut, temperature=0.35)
    return {
        **state,
        "answer": out.answer,
        "sentiment": out.sentiment,
        "extracted_themes": out.extracted_themes,
        "new_memory_content": out.new_memory_content,
        "new_memory_type": out.new_memory_type,
        "model_used": meta.model_used,
        "is_mock": meta.is_mock,
        "latency_ms": meta.latency_ms,
    }


_turn_builder = StateGraph(_TurnState)
_turn_builder.add_node("ask_question", _question_node)
_turn_builder.add_node("persona_reply", _persona_reply_node)
_turn_builder.add_edge(START, "ask_question")
_turn_builder.add_edge("ask_question", "persona_reply")
_turn_builder.add_edge("persona_reply", END)
_turn_graph = _turn_builder.compile()


def run_interview_turn(req: InterviewTurnRequest) -> InterviewTurnResponse:
    res = _turn_graph.invoke(
        {
            "req": req,
            "question": "",
            "follow_up_reason": "",
            "answer": "",
            "sentiment": "neutral",
            "extracted_themes": [],
            "new_memory_content": "",
            "new_memory_type": "EPISODIC",
            "model_used": "",
            "is_mock": False,
            "latency_ms": 0,
        }
    )
    return InterviewTurnResponse(
        question=res["question"],
        follow_up_reason=res["follow_up_reason"],
        answer=res["answer"],
        sentiment=res["sentiment"],
        extracted_themes=res["extracted_themes"],
        new_memory_content=res["new_memory_content"],
        new_memory_type=res["new_memory_type"],
        model_used=res["model_used"],
        is_mock=res["is_mock"],
        latency_ms=res["latency_ms"],
    )


def analyze_interview_session(req: InterviewAnalysisRequest) -> InterviewAnalysisResponse:
    start = time.perf_counter()
    if not ensure_ai_available():
        return InterviewAnalysisResponse(
            summary=f"Mock synthesis of {len(req.messages)} interview messages on '{req.topic}'.",
            frustrations=req.persona.get("frustrations", ["Pricing clarity"])[:3],
            themes=["Value proposition", "Pricing sensitivity", "Usability"],
            sentiment_score=0.15,
            key_preference_memory=f"Prefers transparent pricing and low-friction onboarding for {req.topic}.",
            model_used="mock-development-analyzer",
            is_mock=True,
            latency_ms=int((time.perf_counter() - start) * 1000),
        )

    system_prompt = (
        "You are a Qualitative Research & Sentiment Analysis Agent. "
        "Summarize the interview transcript, extract concrete customer frustrations, recurring themes, "
        "overall sentiment_score (-1.0 to 1.0), and one durable preference memory."
    )
    user_prompt = (
        f"Topic: {req.topic}\n"
        f"Persona: {req.persona}\n"
        f"Transcript: {req.messages}"
    )
    out, meta = generate_structured(system_prompt, user_prompt, _InterviewAnalysisOut, temperature=0.3)
    return InterviewAnalysisResponse(
        summary=out.summary,
        frustrations=out.frustrations,
        themes=out.themes,
        sentiment_score=out.sentiment_score,
        key_preference_memory=out.key_preference_memory,
        model_used=meta.model_used,
        is_mock=meta.is_mock,
        latency_ms=meta.latency_ms,
    )
