from __future__ import annotations

from typing import Any, Dict, List

from expiry_engine import calculate_item_status
from product_catalog import classify_product, normalize_product_name

UNIT_BASE: Dict[str, tuple[str, float]] = {
    "g": ("g", 1.0),
    "kg": ("g", 1000.0),
    "ml": ("ml", 1.0),
    "l": ("ml", 1000.0),
    "pcs": ("pcs", 1.0),
    "pack": ("pack", 1.0),
    "tsp": ("tsp", 1.0),
    "tbsp": ("tbsp", 1.0),
}


def _to_base(qty: float, unit: str) -> tuple[str, float]:
    u = (unit or "pcs").strip().lower()
    if u in UNIT_BASE:
        base_unit, factor = UNIT_BASE[u]
        return base_unit, qty * factor
    return u, qty


def _from_base(qty: float, base_unit: str) -> tuple[float, str]:
    if base_unit == "g" and qty >= 1000:
        return round(qty / 1000.0, 2), "kg"
    if base_unit == "ml" and qty >= 1000:
        return round(qty / 1000.0, 2), "L"
    return round(qty, 2), ("L" if base_unit == "l" else base_unit)


def compute_meal_plan_shopping_diff(
    meal_items: List[Dict[str, Any]],
    inventory_items: List[Dict[str, Any]],
    existing_shopping: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Aggregate required ingredients across planned meals (ingredient overlap optimization),
    subtract non-expired pantry inventory, and deduplicate against existing shopping list items.
    """
    aggregated: Dict[str, Dict[str, Any]] = {}

    for meal in meal_items:
        servings = max(1, int(meal.get("servings") or 2))
        base_servings = max(1, int(meal.get("base_servings") or servings))
        scale = servings / float(base_servings)

        for ing in meal.get("ingredients") or []:
            raw_name = str(ing.get("name", "")).strip()
            if not raw_name:
                continue
            norm = normalize_product_name(raw_name) or raw_name.lower()
            qty = float(ing.get("numeric_quantity") or ing.get("quantity") or 1.0) * scale
            unit = str(ing.get("unit") or "pcs").strip()
            base_u, base_q = _to_base(qty, unit)

            key = f"{norm}::{base_u}"
            if key not in aggregated:
                cat_info = classify_product(raw_name)
                aggregated[key] = {
                    "name": raw_name,
                    "normalized_name": norm,
                    "category": cat_info.get("category", "Other"),
                    "base_unit": base_u,
                    "required_base_qty": 0.0,
                    "meals": set(),
                }
            aggregated[key]["required_base_qty"] += base_q
            if meal.get("recipe_title"):
                aggregated[key]["meals"].add(str(meal["recipe_title"]))

    # Index non-expired pantry inventory
    pantry_by_norm: Dict[str, List[Dict[str, Any]]] = {}
    for inv in inventory_items:
        exp_date = inv.get("expiry_date") or inv.get("expiryDate") or ""
        exp_src = inv.get("expiry_source") or inv.get("expirySource")
        st = calculate_item_status(exp_date, expiry_source=exp_src)
        if st["status"] == "expired":
            continue
        norm = normalize_product_name(str(inv.get("name", "")))
        if not norm:
            continue
        base_u, base_q = _to_base(float(inv.get("quantity") or 0), str(inv.get("unit") or "pcs"))
        pantry_by_norm.setdefault(norm, []).append({"base_unit": base_u, "base_qty": base_q})

    existing_shop_norms = {
        normalize_product_name(str(s.get("name", "")))
        for s in existing_shopping
        if not s.get("is_completed", False) and not s.get("isCompleted", False)
    }

    to_add: List[Dict[str, Any]] = []
    already_in_pantry: List[Dict[str, Any]] = []
    already_on_shopping_list: List[Dict[str, Any]] = []

    for entry in aggregated.values():
        norm = entry["normalized_name"]
        base_u = entry["base_unit"]
        req_base = entry["required_base_qty"]

        # Sum matching non-expired pantry quantities with compatible units
        pantry_avail = 0.0
        for inv_norm, stocks in pantry_by_norm.items():
            if norm == inv_norm or norm in inv_norm or inv_norm in norm:
                for st in stocks:
                    if st["base_unit"] == base_u:
                        pantry_avail += st["base_qty"]

        missing_base = max(0.0, req_base - pantry_avail)
        req_qty, req_unit = _from_base(req_base, base_u)

        if missing_base <= 0.01:
            already_in_pantry.append({
                "name": entry["name"],
                "required_quantity": req_qty,
                "unit": req_unit,
                "meals": sorted(entry["meals"]),
            })
            continue

        miss_qty, miss_unit = _from_base(missing_base, base_u)

        if any(norm == s or norm in s or s in norm for s in existing_shop_norms if s):
            already_on_shopping_list.append({
                "name": entry["name"],
                "missing_quantity": miss_qty,
                "unit": miss_unit,
                "meals": sorted(entry["meals"]),
            })
            continue

        to_add.append({
            "name": entry["name"],
            "category": entry["category"],
            "quantity": miss_qty,
            "unit": miss_unit,
            "is_estimated_quantity": True,
            "reason": f"Needed for {', '.join(sorted(entry['meals']))} (estimated after pantry check)",
            "meals": sorted(entry["meals"]),
        })

    return {
        "to_add": to_add,
        "already_in_pantry": already_in_pantry,
        "already_on_shopping_list": already_on_shopping_list,
        "overlap_ingredients_count": sum(1 for v in aggregated.values() if len(v["meals"]) > 1),
    }
