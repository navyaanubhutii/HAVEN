from __future__ import annotations

import json, re, unicodedata
from pathlib import Path
from datetime import date
from typing import Any, Dict, List, Optional, Tuple

from expiry_engine import calculate_item_status
from product_catalog import normalize_product_name

ALLERGEN_SYNONYMS: Dict[str, List[str]] = {
    "dairy": ["milk", "curd", "yogurt", "dahi", "paneer", "butter", "ghee", "cheese", "cream"],
    "gluten": ["wheat", "atta", "maida", "bread", "pasta", "spaghetti", "roti", "sooji", "rava", "semolina"],
    "nuts": ["almond", "cashew", "walnut", "pistachio", "badam", "kaju"],
    "peanuts": ["peanut", "groundnut", "moongfali"],
    "egg": ["egg", "eggs"],
    "soy": ["soy", "soya", "tofu", "soy sauce"],
    "fish": ["fish", "salmon", "rohu", "tuna"],
    "shellfish": ["prawn", "shrimp", "crab"],
}

UNIT_CONVERSIONS: Dict[str, Tuple[str, float]] = {
    "g": ("g", 1.0),
    "gm": ("g", 1.0),
    "gms": ("g", 1.0),
    "kg": ("g", 1000.0),
    "ml": ("ml", 1.0),
    "l": ("ml", 1000.0),
    "ltr": ("ml", 1000.0),
    "pcs": ("pcs", 1.0),
    "pack": ("pack", 1.0),
    "cup": ("cup", 1.0),
    "tbsp": ("tbsp", 1.0),
    "tsp": ("tsp", 1.0),
    "cloves": ("cloves", 1.0),
    "bunch": ("bunch", 1.0),
}


def _scale_qty(qty: float, base_servings: int, target_servings: int) -> float:
    if base_servings <= 0 or target_servings <= 0:
        return round(qty, 2)
    return round(qty * (target_servings / float(base_servings)), 2)


def _format_qty(qty: float, unit: str) -> str:
    clean = int(qty) if abs(qty - int(qty)) < 1e-6 else round(qty, 2)
    return f"{clean} {unit}".strip()


_DATA = Path(__file__).with_name("kitchen-data")
CURATED_RECIPES = [r for f in sorted(_DATA.glob("recipes-*.json")) for r in json.loads(f.read_text(encoding="utf-8"))]
ALIASES = json.loads((_DATA / "aliases.json").read_text(encoding="utf-8"))
PORTIONS = json.loads((_DATA / "portions.json").read_text(encoding="utf-8"))
if len(CURATED_RECIPES) < 500:
    raise RuntimeError("Kitchen catalogue export missing or incomplete")

def _canonical(name: str) -> str:
    clean = unicodedata.normalize("NFKC", name).lower()
    clean = re.sub(r"\b\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|grams?|ml|l|ltr|litres?|packs?|pcs?)\b", " ", clean)
    clean = re.sub(r"\b(?:fresh|organic|premium|classic|amul|aashirvaad|tata sampann|mtr)\b", " ", clean)
    clean = "".join(c if c.isspace() or unicodedata.category(c)[0] in "LMN" else " " for c in clean)
    clean = " ".join(clean.split())
    return ALIASES.get(clean, clean)

def _ingredient_matches_inventory(ing: Dict[str, Any], inv_name_norm: str) -> bool:
    return _canonical(ing["name"]) == inv_name_norm

def _convert(name, qty, from_unit, to_unit):
    factors = {**UNIT_CONVERSIONS, "cup":("ml",240), "cups":("ml",240), "katori":("ml",150), "tsp":("ml",5), "tbsp":("ml",15), "piece":("pcs",1), "pieces":("pcs",1), "dozen":("pcs",12)}
    u1,u2 = from_unit.lower(),to_unit.lower()
    a,af=factors.get(u1,(u1,1))
    b,bf=factors.get(u2,(u2,1))
    if a == b:
        return qty*af/bf
    p=PORTIONS.get(_canonical(name),{})
    density=p.get("cup",0)/240 or p.get("tbsp",0)/15 or p.get("tsp",0)/5 or p.get("L",0)/1000
    if density and a=="ml" and b=="g":return qty*af*density/bf
    if density and a=="g" and b=="ml":return qty*af/density/bf
    return None

def _detect_recipe_allergens(recipe: Dict[str, Any], declared_allergies: List[str]) -> List[str]:
    if not declared_allergies:
        return []
    lower_allergies = [a.strip().lower() for a in declared_allergies if a.strip()]
    hits: List[str] = []
    rec_allergens = [a.lower() for a in recipe.get("allergens", [])]
    ing_names = " ".join(i["name"].lower() for i in recipe.get("ingredients", []))

    for allergy in lower_allergies:
        if allergy in rec_allergens:
            hits.append(allergy)
            continue
        synonyms = ALLERGEN_SYNONYMS.get(allergy, [allergy])
        if any(syn in ing_names for syn in synonyms):
            hits.append(allergy)
    return sorted(set(hits))


def _dietary_compatible(recipe: Dict[str, Any], dietary_prefs: List[str]) -> bool:
    prefs = {p.strip().lower() for p in dietary_prefs if p.strip()}
    r_type = recipe.get("dietary_type","").lower()
    allergens = recipe.get("allergens",[])
    names = " ".join(_canonical(i["name"]) for i in recipe["ingredients"])
    meat = re.search(r"\b(chicken|pork|lamb|beef|goat|mutton|duck|turkey|bacon|ham)\b",names)
    seafood = "fish" in allergens or "shellfish" in allergens
    if "vegan" in prefs and (r_type != "vegan" or set(allergens)&{"egg","dairy","fish","shellfish"}): return False
    if "vegetarian" in prefs and (r_type == "non-veg" or "egg" in allergens): return False
    if "eggetarian" in prefs and (meat or seafood or (r_type=="non-veg" and "egg" not in allergens)): return False
    if "pescatarian" in prefs and meat: return False
    if "jain" in prefs and (r_type == "non-veg" or "egg" in allergens or re.search(r"onion|garlic|ginger|potato|carrot|raw banana|beet|radish|shallot|tapioca|mushroom",names)):return False
    if "no onion or garlic" in prefs and re.search(r"onion|garlic|shallot",names):return False
    if "gluten-free" in prefs and _detect_recipe_allergens(recipe,["gluten"]):return False
    if "dairy-free" in prefs and _detect_recipe_allergens(recipe,["dairy"]):return False
    return True


def generate_recipe_suggestions(
    inventory_items: List[Dict[str, Any]],
    *,
    dietary_prefs: Optional[List[str]] = None,
    allergies: Optional[List[str]] = None,
    max_cooking_time: Optional[int] = None,
    household_size: int = 2,
    cuisine_prefs: Optional[List[str]] = None,
    budget_preference: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Deterministic Kitchen Intelligence engine:
    - Excludes expired pantry items (never recommends expired stock).
    - Strictly excludes recipes matching declared allergies.
    - Scales ingredient quantities to household_size.
    - Ranks by: ingredient availability -> expiration urgency -> pantry utilization -> dietary compatibility -> cooking time.
    """
    dietary_list = dietary_prefs or []
    allergy_list = allergies or []
    cuisine_list = [c.strip().lower() for c in (cuisine_prefs or []) if c.strip()]
    target_servings = max(1, min(12, int(household_size or 2)))

    # Filter out expired inventory items strictly
    usable_inventory: List[Dict[str, Any]] = []
    for item in inventory_items:
        exp_date = item.get("expiry_date") or item.get("expiryDate") or ""
        exp_src = item.get("expiry_source") or item.get("expirySource")
        st = calculate_item_status(exp_date, expiry_source=exp_src)
        if st["status"] == "expired" or item.get("status") == "expired" or _canonical(str(item.get("name",""))).startswith("cooked "):
            continue
        usable_inventory.append({
            "name": str(item.get("name", "")).strip(),
            "norm_name": _canonical(str(item.get("name", ""))),
            "quantity": float(item.get("quantity") or 0),
            "unit": str(item.get("unit") or "pcs"),
            "status": st["status"],
            "days_remaining": st["days_remaining"],
        })

    if not usable_inventory:
        return []

    ranked: List[Dict[str, Any]] = []

    for rec in CURATED_RECIPES:
        allergy_hits = _detect_recipe_allergens(rec, allergy_list)
        if allergy_hits:
            # Never ignore declared allergies
            continue

        total_time = int(rec.get("prep_time_mins", 0)) + int(rec.get("cook_time_mins", 0))
        if max_cooking_time is not None and max_cooking_time > 0 and total_time > max_cooking_time:
            continue

        diet_ok = _dietary_compatible(rec, dietary_list)
        if dietary_list and not diet_ok:
            continue

        base_servings = int(rec.get("servings", 2))
        required_ingredients: List[Dict[str, Any]] = []
        available_ingredients: List[Dict[str, Any]] = []
        missing_ingredients: List[Dict[str, Any]] = []
        expiring_used: List[str] = []
        full_count=0
        remaining_stock=[i["quantity"] for i in usable_inventory]

        for ing in rec["ingredients"]:
            scaled_qty = _scale_qty(float(ing["quantity"]), base_servings, target_servings)
            qty_label = _format_qty(scaled_qty, ing["unit"])
            req_entry = {
                "name": ing["name"],
                "quantity": qty_label,
                "numeric_quantity": scaled_qty,
                "unit": ing["unit"],
            }
            required_ingredients.append(req_entry)

            if _canonical(ing["name"])=="water":continue
            remaining=scaled_qty
            best=None
            for idx in sorted(range(len(usable_inventory)),key=lambda k:usable_inventory[k]["days_remaining"] if usable_inventory[k]["days_remaining"] is not None else 999):
                inv=usable_inventory[idx]
                if not _ingredient_matches_inventory(ing,inv["norm_name"]):continue
                converted=_convert(ing["name"],remaining_stock[idx],inv["unit"],ing["unit"])
                if converted is None or converted<=0:continue
                take=min(remaining,converted)
                if take<=0:continue
                remaining_stock[idx]-=_convert(ing["name"],take,ing["unit"],inv["unit"])
                remaining-=take
                best=best or inv
                if inv["status"] in ("expiring_today","use_soon"):expiring_used.append(inv["name"])
                if remaining<1e-7:break
            consumed=scaled_qty-max(remaining,0)
            if consumed>1e-7 and best:
                available_ingredients.append({**req_entry,"numeric_quantity":consumed,"quantity":_format_qty(consumed,ing["unit"]),"pantry_item":best["name"],"pantry_quantity":_format_qty(best["quantity"],best["unit"]),"status":best["status"]})
            if remaining>1e-7:
                missing_ingredients.append({**req_entry,"numeric_quantity":remaining,"quantity":_format_qty(remaining,ing["unit"])})
            else:full_count+=1

        if not available_ingredients:
            continue

        total_ings = max(1, len([i for i in required_ingredients if _canonical(i["name"])!="water"]))
        availability_ratio = full_count / float(total_ings)
        pantry_utilization_pct = round(availability_ratio * 100)
        expiring_bonus = min(30, len(set(expiring_used)) * 15)
        cuisine_bonus = 6 if cuisine_list and rec["cuisine"].lower() in cuisine_list else 0
        budget_bonus = 4 if budget_preference and rec.get("budget_tier") == budget_preference else 0
        time_penalty = max(0, (total_time - 25) * 0.25)

        match_score = round(min(100, max(10, availability_ratio * 65 + expiring_bonus + cuisine_bonus + budget_bonus - time_penalty)))

        reasons: List[str] = [
            f"{full_count} of {total_ings} ingredients fully available"
        ]
        if expiring_used:
            reasons.append(f"Uses expiring stock: {', '.join(sorted(set(expiring_used)))}")
        if not missing_ingredients:
            reasons.append("Ready to cook with zero extra shopping")

        ranked.append({
            "id": rec["id"],
            "title": rec["title"],
            "description": rec["description"],
            "cuisine": rec["cuisine"],
            "region":rec.get("region"),"category":rec.get("category"),"source":rec.get("source"),"country":rec.get("country"),"resting_time_mins":rec.get("resting_time_mins",0),
            "meal_slots": rec["meal_slots"],
            "prep_time_mins": rec["prep_time_mins"],
            "cook_time_mins": rec["cook_time_mins"],
            "total_time_mins": total_time,
            "servings": target_servings,
            "dietary_type": rec["dietary_type"],
            "dietary_tags": rec["dietary_tags"],
            "budget_tier": rec.get("budget_tier", "balanced"),
            "primary_target_ingredient": rec["primary_target_ingredient"],
            "required_ingredients": required_ingredients,
            "used_ingredients": available_ingredients,
            "missing_ingredients": missing_ingredients,
            "instructions": rec["instructions"],
            "substitutions": rec.get("substitutions", []),
            "allergy_warnings": rec.get("allergens", []),
            "pantry_utilization_pct": pantry_utilization_pct,
            "expiring_items_used": sorted(set(expiring_used)),
            "ranking_reasons": reasons,
            "waste_reduction_score": match_score,
            "match_score": match_score,
            # Sort tuple keys
            "_sort_key": (
                round(availability_ratio, 4),
                len(set(expiring_used)),
                pantry_utilization_pct,
                1 if diet_ok else 0,
                -total_time,
            ),
        })

    ranked.sort(key=lambda r: r["_sort_key"], reverse=True)
    for r in ranked:
        r.pop("_sort_key", None)
    return ranked
