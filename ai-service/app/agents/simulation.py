"""
Simulation Agent using Playwright for isolated browser-based product interaction testing.
Strictly separates OBSERVED_BROWSER_EVENT from INFERRED_INTENTION.
Enforces human approval before consequential external actions (payment, checkout submit, account creation).
"""
from __future__ import annotations

import time
from typing import Literal
from urllib.parse import urlparse

from playwright.async_api import async_playwright
from pydantic import BaseModel

from app.config import settings
from app.llm import ensure_ai_available, generate_structured
from app.schemas import SimulationEventItem, SimulationRequest, SimulationResponse

SENSITIVE_KEYWORDS = (
    "pay",
    "payment",
    "purchase",
    "buy now",
    "place order",
    "complete order",
    "create account",
    "sign up",
    "register",
    "submit",
)


class _PlannedBrowserStep(BaseModel):
    action: Literal["click", "fill", "search", "evaluate_abandon", "complete"]
    target_text_or_selector: str | None = None
    input_value: str | None = None
    inferred_intention: str
    is_consequential_external_action: bool = False
    should_abandon: bool = False
    abandonment_reason: str | None = None


def _is_sensitive_label(text: str | None) -> bool:
    if not text:
        return False
    lower = text.lower()
    return any(kw in lower for kw in SENSITIVE_KEYWORDS)


async def run_browser_simulation(req: SimulationRequest) -> SimulationResponse:
    start = time.perf_counter()
    events: list[SimulationEventItem] = []
    step_idx = 0

    parsed = urlparse(req.target_url)
    if parsed.scheme not in ("http", "https"):
        return SimulationResponse(
            status="FAILED",
            task_completed=False,
            abandoned=True,
            abandonment_reason="Invalid URL scheme; only http/https allowed.",
            duration_ms=int((time.perf_counter() - start) * 1000),
            summary="Simulation aborted due to invalid URL scheme.",
            events=[],
            model_used="playwright-sandbox",
            is_mock=False,
        )

    ai_ready = ensure_ai_available()
    model_used = settings.gemini_model if ai_ready else "mock-simulation-planner"
    is_mock = not ai_ready

    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=settings.playwright_headless)
            context = await browser.new_context(
                viewport={"width": 1280, "height": 800},
                ignore_https_errors=False,
            )
            page = await context.new_page()

            try:
                response = await page.goto(req.target_url, wait_until="domcontentloaded", timeout=15000)
                http_status = response.status if response else None
                title = await page.title()

                step_idx += 1
                events.append(
                    SimulationEventItem(
                        step_index=step_idx,
                        category="OBSERVED_BROWSER_EVENT",
                        event_type="PAGE_NAVIGATED",
                        page_url=page.url,
                        description=f"Loaded '{title}' (HTTP {http_status})",
                        payload={"http_status": http_status, "title": title},
                    )
                )

                # Inspect visible interactive elements
                interactive = await page.evaluate(
                    """() => {
                        const els = Array.from(document.querySelectorAll('a, button, input[type="search"], input[type="text"]'));
                        return els.slice(0, 25).map(el => ({
                            tag: el.tagName.toLowerCase(),
                            text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 80),
                            href: el.getAttribute('href') || null,
                            type: el.getAttribute('type') || null
                        })).filter(x => x.text || x.href);
                    }"""
                )
                body_snippet = await page.evaluate(
                    "() => (document.body ? document.body.innerText.slice(0, 1500) : '')"
                )

                step_idx += 1
                events.append(
                    SimulationEventItem(
                        step_index=step_idx,
                        category="OBSERVED_BROWSER_EVENT",
                        event_type="DOM_INSPECTED",
                        page_url=page.url,
                        description=f"Observed {len(interactive)} interactive elements on page.",
                        payload={"interactive_sample": interactive[:10]},
                    )
                )

                # Plan next step using AI or explicit mock planner
                if ai_ready:
                    system_prompt = (
                        "You are the Simulation Agent guiding a synthetic user through a website. "
                        "Based strictly on the observed DOM elements and the persona's objective & constraints, "
                        "decide the next action. Mark `is_consequential_external_action=true` if the action "
                        "would submit a form, create an account, or initiate a payment/purchase."
                    )
                    user_prompt = (
                        f"Persona: {req.persona}\n"
                        f"Memories: {req.relevant_memories[:4]}\n"
                        f"Objective: {req.objective}\n"
                        f"Constraints: {req.constraints}\n"
                        f"Current URL: {page.url}\n"
                        f"Visible Text Snippet: {body_snippet[:1000]}\n"
                        f"Interactive Elements: {interactive[:15]}"
                    )
                    plan, meta = generate_structured(system_prompt, user_prompt, _PlannedBrowserStep, temperature=0.4)
                    model_used = meta.model_used
                    is_mock = meta.is_mock
                else:
                    first_link = next((el for el in interactive if el["tag"] in ("a", "button") and el["text"]), None)
                    is_sens = _is_sensitive_label(first_link["text"] if first_link else "")
                    plan = _PlannedBrowserStep(
                        action="click" if first_link else "complete",
                        target_text_or_selector=first_link["text"] if first_link else None,
                        inferred_intention=(
                            f"Persona wants to explore '{first_link['text']}' to evaluate '{req.objective}'."
                            if first_link
                            else f"Persona reviewed landing page content against objective '{req.objective}'."
                        ),
                        is_consequential_external_action=is_sens,
                        should_abandon=False,
                    )

                step_idx += 1
                events.append(
                    SimulationEventItem(
                        step_index=step_idx,
                        category="INFERRED_INTENTION",
                        event_type="PERSONA_DECISION",
                        page_url=page.url,
                        description=plan.inferred_intention,
                        payload={"planned_action": plan.action, "target": plan.target_text_or_selector},
                    )
                )

                # Safety gate: require human approval for consequential external actions
                if (plan.is_consequential_external_action or _is_sensitive_label(plan.target_text_or_selector)) and not req.approved_external_actions:
                    await browser.close()
                    return SimulationResponse(
                        status="AWAITING_APPROVAL",
                        task_completed=False,
                        abandoned=False,
                        requires_approval=True,
                        pending_action={
                            "action": plan.action,
                            "target": plan.target_text_or_selector,
                            "reason": "Consequential external action (payment/checkout/account/form submission) requires human approval.",
                        },
                        duration_ms=int((time.perf_counter() - start) * 1000),
                        summary="Paused awaiting human approval before executing consequential external action.",
                        events=events,
                        model_used=model_used,
                        is_mock=is_mock,
                    )

                if plan.should_abandon:
                    await browser.close()
                    return SimulationResponse(
                        status="COMPLETED",
                        task_completed=False,
                        abandoned=True,
                        abandonment_reason=plan.abandonment_reason or "Persona abandoned based on behavioral constraints.",
                        duration_ms=int((time.perf_counter() - start) * 1000),
                        summary=f"Simulated abandonment: {plan.abandonment_reason}",
                        events=events,
                        model_used=model_used,
                        is_mock=is_mock,
                    )

                if plan.action == "click" and plan.target_text_or_selector:
                    try:
                        locator = page.get_by_text(plan.target_text_or_selector, exact=False).first
                        await locator.click(timeout=5000)
                        await page.wait_for_load_state("domcontentloaded", timeout=8000)
                        step_idx += 1
                        events.append(
                            SimulationEventItem(
                                step_index=step_idx,
                                category="OBSERVED_BROWSER_EVENT",
                                event_type="ELEMENT_CLICKED",
                                page_url=page.url,
                                selector=plan.target_text_or_selector,
                                description=f"Clicked '{plan.target_text_or_selector}', navigated to {page.url}",
                                payload={"new_title": await page.title()},
                            )
                        )
                    except Exception as click_err:
                        step_idx += 1
                        events.append(
                            SimulationEventItem(
                                step_index=step_idx,
                                category="OBSERVED_BROWSER_EVENT",
                                event_type="NAVIGATION_PROBLEM",
                                page_url=page.url,
                                selector=plan.target_text_or_selector,
                                description=f"Failed to interact with '{plan.target_text_or_selector}': {click_err}",
                                is_error=True,
                            )
                        )

                await browser.close()
                return SimulationResponse(
                    status="COMPLETED",
                    task_completed=True,
                    abandoned=False,
                    duration_ms=int((time.perf_counter() - start) * 1000),
                    summary=f"Completed sandboxed browser exploration of {req.target_url} for objective '{req.objective}'.",
                    events=events,
                    model_used=model_used,
                    is_mock=is_mock,
                )

            except Exception as nav_err:
                step_idx += 1
                events.append(
                    SimulationEventItem(
                        step_index=step_idx,
                        category="OBSERVED_BROWSER_EVENT",
                        event_type="BROWSER_ERROR",
                        page_url=req.target_url,
                        description=f"Browser navigation failed: {nav_err}",
                        is_error=True,
                    )
                )
                await browser.close()
                return SimulationResponse(
                    status="FAILED",
                    task_completed=False,
                    abandoned=True,
                    abandonment_reason=str(nav_err),
                    duration_ms=int((time.perf_counter() - start) * 1000),
                    summary=f"Browser simulation failed: {nav_err}",
                    events=events,
                    model_used=model_used,
                    is_mock=is_mock,
                )
    except Exception as outer_err:
        return SimulationResponse(
            status="FAILED",
            task_completed=False,
            abandoned=True,
            abandonment_reason=str(outer_err),
            duration_ms=int((time.perf_counter() - start) * 1000),
            summary=f"Playwright runtime error: {outer_err}",
            events=events,
            model_used=model_used,
            is_mock=is_mock,
        )
