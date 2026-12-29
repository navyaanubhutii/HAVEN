from __future__ import annotations

import json
import logging
import os
from typing import Any, Dict, List, Optional

import requests

from expiry_engine import calculate_item_status
from insights_engine import calculate_insights_summary
from prediction_engine import compute_replenishment_predictions
from product_catalog import normalize_product_name
from recipe_engine import generate_recipe_suggestions

logger = logging.getLogger("haven.copilot")


# ---------------------------------------------------------------------------
# 8 Grounded Household Tools
# ---------------------------------------------------------------------------

def tool_lookup_inventory(inventory: List[Dict[str, Any]], query: Optional[str] = None) -> List[Dict[str, Any]]:
    results = []
    q_norm = normalize_product_name(query or "")
    for item in inventory:
        name = str(item.get("name", "")).strip()
        if not name:
            continue
        if q_norm and q_norm not in normalize_product_name(name):
            continue
        st = calculate_item_status(item.get("expiry_date") or item.get("expiryDate") or "")
        results.append({
            "name": name,
            "quantity": item.get("quantity", 1),
            "unit": item.get("unit", "pcs"),
            "storage_location": item.get("storage_location") or item.get("storageLocation") or "Pantry",
            "status": st["status"],
            "days_remaining": st["days_remaining"],
        })
    return results


def tool_lookup_expiring(inventory: List[Dict[str, Any]], within_days: int = 7) -> List[Dict[str, Any]]:
    expiring = []
    for item in tool_lookup_inventory(inventory):
        days = item["days_remaining"]
        if days is not None and days <= within_days:
            expiring.append(item)
    expiring.sort(key=lambda x: x["days_remaining"] if x["days_remaining"] is not None else 999)
    return expiring


def tool_recipe_recommendations(
    inventory: List[Dict[str, Any]],
    preferences: Dict[str, Any],
    *,
    max_cooking_time: Optional[int] = None,
    budget_preference: Optional[str] = None,
) -> List[Dict[str, Any]]:
    return generate_recipe_suggestions(
        inventory,
        dietary_prefs=preferences.get("dietary_prefs") or preferences.get("dietaryPrefs"),
        allergies=preferences.get("allergies"),
        max_cooking_time=max_cooking_time,
        household_size=int(preferences.get("members_count") or preferences.get("membersCount") or 2),
        cuisine_prefs=preferences.get("cuisine_prefs") or preferences.get("cuisinePrefs"),
        budget_preference=budget_preference or preferences.get("budget_preference"),
    )


def tool_lookup_shopping_list(shopping_list: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [
        {
            "name": s.get("name"),
            "quantity": s.get("quantity", 1),
            "unit": s.get("unit", "pcs"),
            "is_completed": bool(s.get("is_completed") or s.get("isCompleted")),
        }
        for s in shopping_list
    ]


def tool_lookup_meal_plan(meal_plan_items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [
        {
            "day": m.get("day_of_week") or m.get("dayOfWeek"),
            "slot": m.get("meal_slot") or m.get("mealSlot"),
            "recipe_title": m.get("recipe_title") or m.get("recipeTitle"),
            "servings": m.get("servings", 2),
        }
        for m in meal_plan_items
    ]


def tool_consumption_history(history_events: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return history_events[:25]


def tool_waste_analytics(history_events: List[Dict[str, Any]]) -> Dict[str, Any]:
    return calculate_insights_summary(history_events)


def tool_replenishment_predictions(
    inventory: List[Dict[str, Any]],
    history_events: List[Dict[str, Any]],
) -> Dict[str, Any]:
    return compute_replenishment_predictions(inventory, history_events)


# ---------------------------------------------------------------------------
# Optional Backend LLM Synthesis (strictly env-configured, never fake)
# ---------------------------------------------------------------------------

def _try_optional_llm_polish(
    question: str,
    grounded_facts: Dict[str, Any],
    deterministic_answer: str,
) -> Optional[str]:
    """
    Optional backend LLM polish if OPENAI_API_KEY is configured in environment.
    Never exposes keys to frontend, enforces 8s timeout, and validates output.
    Returns None when unconfigured or on any failure so deterministic fallback always wins.
    """
    api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        return None

    model = (os.getenv("HAVEN_OPENAI_MODEL") or "gpt-4o-mini").strip()
    system_prompt = (
        "You are HAVEN Copilot, a grounded household assistant. "
        "Rewrite the answer clearly and concisely using ONLY the provided JSON facts. "
        "Never invent quantities, prices, dates, or ingredients not in the facts. "
        "Distinguish verified inventory from estimates."
    )
    try:
        resp = requests.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "temperature": 0.2,
                "max_tokens": 280,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {
                        "role": "user",
                        "content": json.dumps({
                            "question": question,
                            "grounded_facts": grounded_facts,
                            "draft_answer": deterministic_answer,
                        }),
                    },
                ],
            },
            timeout=8,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
        cleaned = str(content).strip()
        if not cleaned or len(cleaned) < 10:
            return None
        return cleaned
    except Exception:
        logger.warning("Optional LLM call failed; falling back to deterministic Copilot.")
        return None


def answer_copilot_question(
    question: str,
    *,
    inventory: List[Dict[str, Any]],
    shopping_list: List[Dict[str, Any]],
    meal_plan_items: List[Dict[str, Any]],
    history_events: List[Dict[str, Any]],
    preferences: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Deterministic, tool-grounded HAVEN Copilot with optional LLM synthesis.
    Returns structured claims, tools_used, provider status, and confirmable action suggestions.
    """
    q = (question or "").strip()
    if not q:
        return {
            "answer": "Ask me about your pantry, expiring items, what to cook tonight, meal plans, waste, or what to buy next.",
            "claim_type": "verified_household",
            "tools_used": [],
            "provider": "deterministic_rule_engine",
            "llm_active": False,
            "action_suggestion": None,
        }

    ql = q.lower()
    tools_used: List[str] = []
    claim_type = "verified_household"
    action_suggestion: Optional[Dict[str, Any]] = None
    grounded_facts: Dict[str, Any] = {}

    # 1. Expiration questions
    if any(k in ql for k in ["expir", "use soon", "going bad", "spoil"]):
        tools_used.append("lookup_expiring")
        days = 7 if "week" in ql else 3
        expiring = tool_lookup_expiring(inventory, within_days=days)
        grounded_facts["expiring"] = expiring
        if not expiring:
            answer = f"Verified household check: No items in your pantry are expiring within the next {days} days."
        else:
            lines = [
                f"• {e['name']} ({e['quantity']} {e['unit']}, {e['storage_location']}) — "
                + ("expired" if (e["days_remaining"] or 0) < 0 else "expires today" if e["days_remaining"] == 0 else f"in {e['days_remaining']} day(s)")
                for e in expiring[:6]
            ]
            answer = f"Verified pantry items expiring within {days} days:\n" + "\n".join(lines)

    # 2. Waste & discard analytics
    elif any(k in ql for k in ["waste", "threw away", "throw away", "discard"]):
        tools_used.extend(["get_waste_analytics", "get_replenishment_predictions"])
        claim_type = "calculated_stat"
        waste = tool_waste_analytics(history_events)
        preds = tool_replenishment_predictions(inventory, history_events)
        grounded_facts["waste"] = waste
        grounded_facts["frequently_wasted"] = preds["frequently_wasted"]
        if not waste.get("has_data"):
            answer = "Calculated analytics: No waste or consumption events have been logged yet. Mark items as Used or Wasted in your Pantry to track waste."
        else:
            wasted_list = ", ".join(
                f"{w['name']} ({w['wasted_count']}x)" for w in preds["frequently_wasted"][:3]
            ) or waste.get("most_frequently_wasted", "None")
            answer = (
                f"Calculated household stats: {waste['items_wasted_count']} item(s) logged as wasted and "
                f"{waste['items_rescued_count']} used before expiry ({waste['waste_reduction_percentage']}% success rate). "
                f"Most frequently discarded: {wasted_list}."
            )

    # 3. Specific item purchase check ("Do I need to buy milk?")
    elif any(k in ql for k in ["do i need to buy", "do we need", "have milk", "already have"]):
        tools_used.extend(["lookup_inventory", "lookup_shopping_list"])
        all_inv = tool_lookup_inventory(inventory)
        # Extract keyword match if specific item mentioned
        tokens = [t for t in normalize_product_name(q).split() if t not in {"do", "i", "need", "to", "buy", "have", "already", "what", "ingredients", "we"}]
        matched = [
            item for item in all_inv
            if any(tok in normalize_product_name(item["name"]) for tok in tokens)
        ] if tokens else all_inv

        grounded_facts["inventory_matches"] = matched
        if tokens and not matched:
            target_item = " ".join(tokens).title()
            answer = f"Verified pantry check: I did not find '{target_item}' in your active pantry inventory."
            action_suggestion = {
                "type": "add_to_shopping_list",
                "label": f"Add {target_item} to shopping list",
                "requires_confirmation": True,
                "payload": {"name": target_item, "quantity": 1, "unit": "pcs", "category": "Other"},
            }
        elif tokens:
            summary = ", ".join(f"{m['name']} ({m['quantity']} {m['unit']}, {m['status']})" for m in matched[:4])
            answer = f"Verified pantry check: You currently have {summary}."
        else:
            if not all_inv:
                answer = "Verified pantry check: Your pantry is currently empty."
            else:
                summary = ", ".join(f"{m['name']} ({m['quantity']} {m['unit']})" for m in all_inv[:8])
                answer = f"Verified pantry inventory ({len(all_inv)} items): {summary}."

    # 4. Affordable / meal plan / zero-shopping dinner / recipe questions
    elif any(k in ql for k in ["cook", "dinner", "recipe", "meal plan", "without buying", "vegetarian"]):
        tools_used.extend(["get_recipe_recommendations", "lookup_meal_plan"])
        claim_type = "ai_recommendation"
        budget_pref = "budget" if any(w in ql for w in ["affordable", "cheap", "budget"]) else None
        prefs = dict(preferences)
        if "vegetarian" in ql:
            prefs["dietary_prefs"] = list(set((prefs.get("dietary_prefs") or []) + ["Vegetarian"]))

        recs = tool_recipe_recommendations(inventory, prefs, budget_preference=budget_pref)
        if "without buying" in ql:
            recs = [r for r in recs if len(r.get("missing_ingredients", [])) == 0]

        grounded_facts["recipes"] = [{"title": r["title"], "missing": len(r["missing_ingredients"]), "utilization": r["pantry_utilization_pct"]} for r in recs[:4]]
        if not recs:
            answer = (
                "No matching recipes found from your current non-expired pantry stock"
                + (" without buying extra ingredients." if "without buying" in ql else ".")
                + " Add more staple ingredients or adjust dietary filters."
            )
        else:
            top = recs[:3]
            lines = [
                f"• {r['title']} ({r['cuisine']}, {r['total_time_mins']} mins, {r['pantry_utilization_pct']}% pantry match, {len(r['missing_ingredients'])} missing)"
                for r in top
            ]
            answer = "Recommended from your non-expired pantry:\n" + "\n".join(lines)
            if top[0].get("missing_ingredients"):
                first_missing = top[0]["missing_ingredients"][0]
                action_suggestion = {
                    "type": "add_to_shopping_list",
                    "label": f"Add missing {first_missing['name']} for {top[0]['title']}",
                    "requires_confirmation": True,
                    "payload": {
                        "name": first_missing["name"],
                        "quantity": first_missing.get("numeric_quantity", 1),
                        "unit": first_missing.get("unit", "pcs"),
                        "category": "Other",
                    },
                }

    # 5. Replenishment / running low / next 7 days shopping
    elif any(k in ql for k in ["running low", "purchase", "buy", "next seven days", "7 days", "replenish", "shopping"]):
        tools_used.extend(["get_replenishment_predictions", "lookup_shopping_list", "lookup_meal_plan"])
        claim_type = "estimated_prediction"
        preds = tool_replenishment_predictions(inventory, history_events)
        shop = tool_lookup_shopping_list(shopping_list)
        grounded_facts["predictions"] = preds["predictions"][:5]
        grounded_facts["shopping_pending"] = [s for s in shop if not s["is_completed"]]

        if not preds["predictions"] and not grounded_facts["shopping_pending"]:
            answer = f"Estimated replenishment ({preds['data_sufficiency']} data): {preds['message']}"
        else:
            parts = []
            if preds["predictions"]:
                pred_lines = [
                    f"• {p['name']}: {p['prediction']} ({p['confidence']} confidence — {p['explanation']})"
                    for p in preds["predictions"][:4]
                ]
                parts.append("Estimated replenishment needs:\n" + "\n".join(pred_lines))
            if grounded_facts["shopping_pending"]:
                shop_names = ", ".join(s["name"] for s in grounded_facts["shopping_pending"][:5])
                parts.append(f"Already on your shopping list: {shop_names}.")
            answer = "\n\n".join(parts)

    # 6. Fallback summary across household state
    else:
        tools_used.extend(["lookup_inventory", "lookup_expiring", "lookup_shopping_list"])
        inv = tool_lookup_inventory(inventory)
        exp = tool_lookup_expiring(inventory, within_days=3)
        shop = [s for s in tool_lookup_shopping_list(shopping_list) if not s["is_completed"]]
        grounded_facts = {"inventory_count": len(inv), "expiring_count": len(exp), "shopping_count": len(shop)}
        answer = (
            f"Verified household summary: {len(inv)} item(s) in pantry, "
            f"{len(exp)} expiring within 3 days, and {len(shop)} pending item(s) on your shopping list."
        )

    llm_answer = _try_optional_llm_polish(q, grounded_facts, answer)
    return {
        "answer": llm_answer or answer,
        "claim_type": claim_type,
        "tools_used": tools_used,
        "provider": "openai" if llm_answer else "deterministic_rule_engine",
        "llm_active": bool(llm_answer),
        "action_suggestion": action_suggestion,
    }
