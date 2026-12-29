"""Deterministic expiration classification and shelf-life suggestion engine.

Every expiration value distinguishes its provenance:
  - manufacturer_verified: explicitly read from manufacturer label / verified input
  - user_entered: entered or edited directly by the user
  - estimated: suggested from category/product shelf-life rules (NOT verified!)
  - unknown: no expiration date is known

Estimated dates are editable suggestions only and NEVER imply food safety.
"""
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple
import re

VALID_EXPIRY_SOURCES = {
    "manufacturer_verified",
    "user_entered",
    "estimated",
    "unknown",
}

# Category default shelf-life estimates (in days from purchase date)
SHELF_LIFE_ESTIMATES: Dict[str, int] = {
    "Dairy": 5,
    "Vegetables": 4,
    "Fruits": 6,
    "Grains": 180,
    "Pulses": 240,
    "Bakery": 4,
    "Snacks": 60,
    "Beverages": 30,
    "Spices": 270,
    "Meat & Seafood": 2,
    "Frozen Foods": 90,
    "Household Essentials": 365,
    "Household": 365,  # Backwards compatibility alias
    "Other": 10,
}

# Specific product overrides (days from purchase date)
# Ordered keys are matched with word boundaries so "egg" does not hit "eggplant".
PRODUCT_SHELF_LIFE: Dict[str, int] = {
    "spinach": 2,
    "palak": 2,
    "methi": 2,
    "coriander": 3,
    "dhaniya": 3,
    "dhania": 3,
    "mint": 3,
    "pudina": 3,
    "milk": 3,
    "doodh": 3,
    "bread": 4,
    "pav": 3,
    "bun": 3,
    "tomato": 5,
    "tomatoes": 5,
    "tamatar": 5,
    "curd": 5,
    "dahi": 5,
    "yogurt": 7,
    "yoghurt": 7,
    "paneer": 4,
    "lassi": 4,
    "buttermilk": 3,
    "chaas": 3,
    "banana": 4,
    "bananas": 4,
    "kela": 4,
    "apple": 14,
    "apples": 14,
    "seb": 14,
    "mango": 5,
    "aam": 5,
    "orange": 12,
    "santra": 12,
    "lemon": 14,
    "nimbu": 14,
    "atta": 120,
    "maida": 150,
    "rava": 120,
    "suji": 120,
    "sooji": 120,
    "poha": 180,
    "rice": 365,
    "basmati": 365,
    "pasta": 365,
    "oats": 240,
    "dal": 270,
    "toor": 270,
    "moong": 270,
    "urad": 270,
    "masoor": 270,
    "chana": 270,
    "rajma": 300,
    "besan": 150,
    "jeera": 300,
    "haldi": 300,
    "masala": 240,
    "egg": 14,
    "eggs": 14,
    "chicken": 2,
    "fish": 1,
    "prawn": 1,
    "prawns": 1,
    "cheese": 14,
    "butter": 30,
    "ghee": 270,
    "garlic": 30,
    "lahsun": 30,
    "ginger": 21,
    "adrak": 21,
    "onion": 21,
    "onions": 21,
    "pyaz": 21,
    "potato": 25,
    "potatoes": 25,
    "aloo": 25,
    "bhindi": 4,
    "cucumber": 6,
    "carrot": 10,
    "cabbage": 10,
    "cauliflower": 6,
    "gobi": 6,
    "capsicum": 6,
    "mushroom": 3,
}

_COMPILED_PRODUCT_LIFE: List[Tuple[str, re.Pattern[str], int]] = [
    (key, re.compile(rf"(?<![a-zA-Z]){re.escape(key)}(?![a-zA-Z])", re.IGNORECASE), days)
    for key, days in sorted(PRODUCT_SHELF_LIFE.items(), key=lambda kv: len(kv[0]), reverse=True)
]


def parse_iso_date(value: Any) -> date:
    """Strictly parse a YYYY-MM-DD calendar date.

    Raises ValueError for empty, malformed, or impossible calendar dates
    (e.g. '2026-02-30') rather than silently inventing a date.
    """
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    raw = str(value or "").strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        raise ValueError(f"Invalid date format '{raw}'; expected YYYY-MM-DD.")
    return datetime.strptime(raw, "%Y-%m-%d").date()


def estimate_expiry_days(product_name: str, category: str = "Other") -> int:
    days, _, _ = estimate_expiry_days_with_basis(product_name, category)
    return days


def estimate_expiry_days_with_basis(product_name: str, category: str = "Other") -> Tuple[int, str, Optional[str]]:
    """Return (estimated_days, basis, matched_key).

    basis is 'product_rule' when a specific product rule matched,
    or 'category_default' when falling back to the category estimate.
    """
    cleaned = (product_name or "").strip()
    for key, pattern, days in _COMPILED_PRODUCT_LIFE:
        if pattern.search(cleaned):
            # Guard: e.g. 'milk powder' or 'milk biscuit' shouldn't get 3 days
            lower = cleaned.lower()
            if key in ("milk", "doodh") and any(w in lower for w in ("powder", "biscuit", "chocolate", "cookie", "whitener")):
                continue
            return days, "product_rule", key
    return SHELF_LIFE_ESTIMATES.get(category, SHELF_LIFE_ESTIMATES["Other"]), "category_default", None


def estimate_expiry_info(
    product_name: str,
    category: str = "Other",
    purchase_date: Optional[str] = None,
) -> Dict[str, Any]:
    """Generate an editable shelf-life suggestion anchored to purchase_date (or today)."""
    base_date = date.today()
    if purchase_date:
        try:
            base_date = parse_iso_date(purchase_date)
        except ValueError:
            base_date = date.today()

    days, basis, matched_key = estimate_expiry_days_with_basis(product_name, category)
    suggested_date = base_date + timedelta(days=days)
    return {
        "estimated_days": days,
        "expiry_date": suggested_date.strftime("%Y-%m-%d"),
        "expiry_source": "estimated",
        "expiry_basis": basis,
        "matched_key": matched_key,
        "note": (
            f"Estimated {days}-day shelf life from {'product rule' if basis == 'product_rule' else 'category default'}. "
            "Verify against the package label before consuming."
        ),
    }


def calculate_item_status(
    expiry_date_str: Optional[Any],
    reference_date: Optional[date] = None,
    expiry_source: Optional[str] = None,
) -> Dict[str, Any]:
    """Deterministically compute calendar-day status for an expiry date.

    Never throws and never substitutes a fabricated date for missing/invalid input.
    """
    raw = "" if expiry_date_str is None else str(expiry_date_str).strip()
    source = expiry_source if expiry_source in VALID_EXPIRY_SOURCES else ("unknown" if not raw else None)

    if not raw or raw.lower() == "unknown":
        return {
            "days_remaining": None,
            "status": "unknown",
            "label": "Expiry unknown",
            "color": "slate",
            "is_valid_date": False,
            "expiry_source": "unknown",
        }

    try:
        exp_date = parse_iso_date(expiry_date_str)
    except ValueError:
        return {
            "days_remaining": None,
            "status": "unknown",
            "label": "Invalid date",
            "color": "slate",
            "is_valid_date": False,
            "expiry_source": "unknown",
            "error": "Invalid date format; expected YYYY-MM-DD.",
        }

    today = reference_date if isinstance(reference_date, date) else date.today()
    days_remaining = (exp_date - today).days

    if days_remaining < 0:
        status = "expired"
        label = f"Expired {abs(days_remaining)} day{'s' if abs(days_remaining) != 1 else ''} ago"
        color = "red"
    elif days_remaining == 0:
        status = "expiring_today"
        label = "Expires today"
        color = "red"
    elif days_remaining <= 3:
        status = "use_soon"
        label = f"Use within {days_remaining} day{'s' if days_remaining != 1 else ''}"
        color = "amber"
    else:
        status = "fresh"
        label = f"{days_remaining} days remaining"
        color = "green"

    result: Dict[str, Any] = {
        "days_remaining": days_remaining,
        "status": status,
        "label": label,
        "color": color,
        "is_valid_date": True,
    }
    if source:
        result["expiry_source"] = source
    return result


def compute_pantry_health(items: List[Dict[str, Any]], reference_date: Optional[date] = None) -> Dict[str, Any]:
    """Calculate composite Pantry Health Score (0 - 100%).

    Formula:
      Score = 100 - ((Expired * 25 + ExpiringToday * 15 + UseSoon * 5) / KnownDatedItems)
    Items with unknown/invalid dates are tracked separately and do not crash calculation.
    """
    if not items:
        return {
            "health_score": 100,
            "total_items": 0,
            "fresh_count": 0,
            "use_soon_count": 0,
            "expiring_today_count": 0,
            "expired_count": 0,
            "unknown_count": 0,
        }

    fresh_cnt = 0
    use_soon_cnt = 0
    expiring_today_cnt = 0
    expired_cnt = 0
    unknown_cnt = 0

    for item in items:
        raw_date = item.get("expiry_date") if "expiry_date" in item else item.get("expiryDate")
        status_info = calculate_item_status(raw_date, reference_date=reference_date)
        st = status_info["status"]
        if st == "fresh":
            fresh_cnt += 1
        elif st == "use_soon":
            use_soon_cnt += 1
        elif st == "expiring_today":
            expiring_today_cnt += 1
        elif st == "expired":
            expired_cnt += 1
        else:
            unknown_cnt += 1

    scored_total = fresh_cnt + use_soon_cnt + expiring_today_cnt + expired_cnt
    if scored_total == 0:
        health_score = 100
    else:
        penalty = (expired_cnt * 25.0 + expiring_today_cnt * 15.0 + use_soon_cnt * 5.0) / float(scored_total)
        health_score = max(0, min(100, int(round(100.0 - penalty))))

    return {
        "health_score": health_score,
        "total_items": len(items),
        "fresh_count": fresh_cnt,
        "use_soon_count": use_soon_cnt,
        "expiring_today_count": expiring_today_cnt,
        "expired_count": expired_cnt,
        "unknown_count": unknown_cnt,
    }
