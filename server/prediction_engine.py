from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from expiry_engine import calculate_item_status
from product_catalog import normalize_product_name


def _parse_iso_dt(value: Optional[str]) -> Optional[date]:
    if not value:
        return None
    raw = str(value).strip()[:10]
    try:
        return datetime.strptime(raw, "%Y-%m-%d").date()
    except ValueError:
        return None


def compute_replenishment_predictions(
    inventory_items: List[Dict[str, Any]],
    history_events: List[Dict[str, Any]],
    *,
    reference_date: Optional[date] = None,
) -> Dict[str, Any]:
    """
    Explainable statistical grocery replenishment engine.
    Uses actual inventory batches, purchase dates, consumption events, and waste events.
    Never fabricates consumption rates or spending when historical data is insufficient.
    """
    today = reference_date or date.today()

    # Aggregate current pantry stock by normalized product name
    pantry_by_norm: Dict[str, Dict[str, Any]] = {}
    for item in inventory_items:
        name = str(item.get("name", "")).strip()
        if not name:
            continue
        norm = normalize_product_name(name) or name.lower()
        qty = float(item.get("quantity") or 0)
        unit = str(item.get("unit") or "pcs")
        exp_date = item.get("expiry_date") or item.get("expiryDate") or ""
        st = calculate_item_status(exp_date, reference_date=today)
        entry = pantry_by_norm.setdefault(
            norm,
            {
                "display_name": name,
                "category": item.get("category") or "Other",
                "active_quantity": 0.0,
                "unit": unit,
                "batch_count": 0,
                "soonest_expiry_days": None,
                "purchase_dates": [],
            },
        )
        if st["status"] != "expired":
            entry["active_quantity"] += qty
            entry["batch_count"] += 1
            if st["days_remaining"] is not None:
                cur_soon = entry["soonest_expiry_days"]
                if cur_soon is None or st["days_remaining"] < cur_soon:
                    entry["soonest_expiry_days"] = st["days_remaining"]
        p_dt = _parse_iso_dt(item.get("purchase_date") or item.get("purchaseDate"))
        if p_dt:
            entry["purchase_dates"].append(p_dt)

    # Aggregate consumption / waste / purchase history events
    events_by_norm: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {
            "display_name": "",
            "category": "Other",
            "unit": "pcs",
            "purchased_count": 0,
            "consumed_count": 0,
            "wasted_count": 0,
            "consumed_qty_total": 0.0,
            "wasted_qty_total": 0.0,
            "purchase_dates": [],
            "event_dates": [],
            "recorded_spend": 0.0,
            "has_price": False,
        }
    )

    for ev in history_events:
        raw_name = str(ev.get("item_name") or ev.get("itemName") or "").strip()
        if not raw_name:
            continue
        norm = normalize_product_name(raw_name) or raw_name.lower()
        bucket = events_by_norm[norm]
        if not bucket["display_name"]:
            bucket["display_name"] = raw_name
        bucket["category"] = ev.get("category") or bucket["category"]
        bucket["unit"] = ev.get("unit") or bucket["unit"]

        ev_type = str(ev.get("event_type") or ev.get("action_type") or ev.get("actionType") or "")
        qty = float(ev.get("quantity") or 1.0)
        ev_date = _parse_iso_dt(ev.get("occurred_at") or ev.get("logged_at") or ev.get("loggedAt"))
        if ev_date:
            bucket["event_dates"].append(ev_date)

        price = ev.get("price")
        if ev_type == "purchased":
            bucket["purchased_count"] += 1
            if ev_date:
                bucket["purchase_dates"].append(ev_date)
            if price is not None and float(price) > 0:
                bucket["recorded_spend"] += float(price)
                bucket["has_price"] = True
        elif ev_type in ("consumed", "used_before_expiry", "rescued"):
            bucket["consumed_count"] += 1
            bucket["consumed_qty_total"] += qty
        elif ev_type == "wasted":
            bucket["wasted_count"] += 1
            bucket["wasted_qty_total"] += qty

    all_norms = sorted(set(pantry_by_norm.keys()) | set(events_by_norm.keys()))
    total_history_events = len(history_events)

    if total_history_events == 0 and not pantry_by_norm:
        return {
            "data_sufficiency": "insufficient",
            "message": "Not enough household inventory or consumption history yet. Add items or log usage to unlock predictions.",
            "predictions": [],
            "frequently_purchased": [],
            "frequently_wasted": [],
            "overbuying_alerts": [],
            "total_history_events": 0,
        }

    predictions: List[Dict[str, Any]] = []
    frequently_purchased: List[Dict[str, Any]] = []
    frequently_wasted: List[Dict[str, Any]] = []
    overbuying_alerts: List[Dict[str, Any]] = []

    for norm in all_norms:
        pantry = pantry_by_norm.get(norm)
        hist = events_by_norm.get(norm)

        display_name = (pantry["display_name"] if pantry else hist["display_name"]) or norm.title()
        category = (pantry["category"] if pantry else hist["category"]) or "Other"
        unit = (pantry["unit"] if pantry else hist["unit"]) or "pcs"
        active_qty = round(pantry["active_quantity"], 2) if pantry else 0.0
        batch_count = pantry["batch_count"] if pantry else 0

        purchased_count = (hist["purchased_count"] if hist else 0) + (len(pantry["purchase_dates"]) if pantry else 0)
        consumed_count = hist["consumed_count"] if hist else 0
        wasted_count = hist["wasted_count"] if hist else 0
        consumed_qty = hist["consumed_qty_total"] if hist else 0.0

        # Track frequently purchased and frequently wasted
        if purchased_count >= 2:
            frequently_purchased.append({
                "name": display_name,
                "category": category,
                "purchase_count": purchased_count,
                "active_quantity": active_qty,
                "unit": unit,
            })

        if wasted_count >= 1:
            frequently_wasted.append({
                "name": display_name,
                "category": category,
                "wasted_count": wasted_count,
                "wasted_quantity": round(hist["wasted_qty_total"], 2) if hist else 0,
                "unit": unit,
            })

        # Overbuying detection: multiple active batches + prior waste, or very high waste ratio
        if (batch_count >= 2 and wasted_count >= 1) or (wasted_count >= 2 and wasted_count > consumed_count):
            overbuying_alerts.append({
                "name": display_name,
                "reason": (
                    f"{batch_count} active batches in pantry with {wasted_count} wasted event(s) logged."
                    if batch_count >= 2 and wasted_count >= 1
                    else f"Wasted {wasted_count} time(s) vs consumed {consumed_count} time(s)."
                ),
                "suggestion": "Consider buying a smaller pack size on your next trip.",
            })

        # Calculate consumption rate only when real consumption events exist
        has_enough_consumption = consumed_count >= 2 and consumed_qty > 0
        estimated_days_left: Optional[int] = None
        recommended_date: Optional[str] = None
        suggested_qty: Optional[float] = None
        confidence = "insufficient"
        data_sufficiency = "insufficient"

        if has_enough_consumption and hist["event_dates"]:
            span_days = max(7, (max(hist["event_dates"]) - min(hist["event_dates"])).days + 1)
            daily_rate = consumed_qty / float(span_days)
            if daily_rate > 0:
                estimated_days_left = max(0, round(active_qty / daily_rate))
                recommended_date = (today + timedelta(days=max(0, estimated_days_left - 1))).isoformat()
                suggested_qty = round(max(1.0, daily_rate * 7.0), 2)
                data_sufficiency = "sufficient" if consumed_count >= 3 else "limited"
                confidence = "high" if consumed_count >= 4 else "medium"
                explanation = (
                    f"Based on {consumed_count} logged consumption events (~{round(daily_rate, 2)} {unit}/day) "
                    f"and {active_qty} {unit} currently in pantry."
                )
        elif pantry and pantry["soonest_expiry_days"] is not None and active_qty > 0:
            # No consumption history yet, but we have real expiry or low-quantity stock
            if pantry["soonest_expiry_days"] <= 2:
                estimated_days_left = max(0, pantry["soonest_expiry_days"])
                recommended_date = (today + timedelta(days=estimated_days_left)).isoformat()
                suggested_qty = active_qty
                data_sufficiency = "limited"
                confidence = "low"
                explanation = (
                    f"Insufficient consumption history ({consumed_count} events); current batch expires in "
                    f"{pantry['soonest_expiry_days']} day(s)."
                )
            else:
                continue
        elif active_qty <= 0 and purchased_count >= 2:
            estimated_days_left = 0
            recommended_date = today.isoformat()
            suggested_qty = 1.0
            data_sufficiency = "limited"
            confidence = "low"
            explanation = f"Out of stock in pantry after {purchased_count} prior purchase record(s)."
        else:
            continue

        predictions.append({
            "name": display_name,
            "normalized_name": norm,
            "category": category,
            "prediction": (
                "Out of stock — restock suggested"
                if estimated_days_left == 0
                else f"Estimated to run out in ~{estimated_days_left} day(s)"
            ),
            "estimated_days_until_runout": estimated_days_left,
            "recommended_shopping_date": recommended_date,
            "suggested_quantity": suggested_qty,
            "unit": unit,
            "confidence": confidence,
            "data_sufficiency": data_sufficiency,
            "supporting_data": {
                "current_quantity": active_qty,
                "purchased_count": purchased_count,
                "consumed_count": consumed_count,
                "wasted_count": wasted_count,
            },
            "explanation": explanation,
        })

    predictions.sort(
        key=lambda p: (
            p["estimated_days_until_runout"] if p["estimated_days_until_runout"] is not None else 999,
            -p["supporting_data"]["purchased_count"],
        )
    )
    frequently_purchased.sort(key=lambda x: x["purchase_count"], reverse=True)
    frequently_wasted.sort(key=lambda x: x["wasted_count"], reverse=True)

    overall_sufficiency = (
        "sufficient"
        if total_history_events >= 5
        else "limited"
        if total_history_events >= 1 or len(pantry_by_norm) >= 1
        else "insufficient"
    )

    return {
        "data_sufficiency": overall_sufficiency,
        "message": (
            "Predictions derived from logged household purchases, consumption, and pantry stock."
            if overall_sufficiency == "sufficient"
            else "Limited consumption history available — predictions are conservative and will sharpen as you log meals and purchases."
        ),
        "predictions": predictions,
        "frequently_purchased": frequently_purchased[:6],
        "frequently_wasted": frequently_wasted[:6],
        "overbuying_alerts": overbuying_alerts[:5],
        "total_history_events": total_history_events,
    }
