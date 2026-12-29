from __future__ import annotations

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


CURATED_RECIPES: List[Dict[str, Any]] = [
    {
        "id": "recipe-palak-paneer",
        "title": "Homestyle Palak Paneer",
        "description": "Velvety spiced spinach gravy with soft paneer cubes, ideal for rescuing fresh greens and dairy.",
        "cuisine": "Indian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Vegetarian",
        "dietary_tags": ["Vegetarian", "Gluten-Free"],
        "allergens": ["dairy"],
        "prep_time_mins": 15,
        "cook_time_mins": 20,
        "servings": 3,
        "budget_tier": "balanced",
        "primary_target_ingredient": "spinach",
        "ingredients": [
            {"name": "Spinach", "aliases": ["palak", "baby spinach"], "quantity": 250, "unit": "g"},
            {"name": "Paneer", "aliases": ["cottage cheese"], "quantity": 200, "unit": "g"},
            {"name": "Tomatoes", "aliases": ["tomato"], "quantity": 150, "unit": "g"},
            {"name": "Garlic", "aliases": ["garlic cloves"], "quantity": 15, "unit": "g"},
            {"name": "Cumin", "aliases": ["jeera"], "quantity": 1, "unit": "tsp"},
        ],
        "substitutions": [
            {"ingredient": "Paneer", "alternative": "Firm tofu (for a dairy-free option)"},
            {"ingredient": "Spinach", "alternative": "Methi or mustard greens"},
        ],
        "instructions": [
            "Blanch washed spinach leaves in boiling water for 2 minutes, then blend into a smooth puree.",
            "Sauté cumin and minced garlic in a pan, then cook chopped tomatoes until soft.",
            "Stir in the spinach puree with turmeric and salt, simmering gently for 5 minutes.",
            "Fold in paneer cubes and simmer for 3 minutes before serving with roti or rice.",
        ],
    },
    {
        "id": "recipe-dal-tadka",
        "title": "Yellow Dal Tadka",
        "description": "Comforting tempered toor/moong dal with garlic, cumin, and tomatoes.",
        "cuisine": "Indian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Vegan",
        "dietary_tags": ["Vegan", "Vegetarian", "Gluten-Free", "Jain"],
        "allergens": [],
        "prep_time_mins": 10,
        "cook_time_mins": 20,
        "servings": 3,
        "budget_tier": "budget",
        "primary_target_ingredient": "dal",
        "ingredients": [
            {"name": "Dal", "aliases": ["toor dal", "moong dal", "lentils"], "quantity": 200, "unit": "g"},
            {"name": "Tomatoes", "aliases": ["tomato"], "quantity": 120, "unit": "g"},
            {"name": "Garlic", "aliases": ["garlic cloves"], "quantity": 10, "unit": "g"},
            {"name": "Turmeric", "aliases": ["haldi"], "quantity": 0.5, "unit": "tsp"},
            {"name": "Cumin", "aliases": ["jeera"], "quantity": 1, "unit": "tsp"},
        ],
        "substitutions": [
            {"ingredient": "Toor Dal", "alternative": "Yellow moong dal or masoor dal"},
        ],
        "instructions": [
            "Rinse dal thoroughly and pressure-cook with turmeric and water until soft.",
            "Prepare a tempering of cumin seeds, garlic, and chopped tomatoes in oil or ghee.",
            "Pour the tempering over the cooked dal, simmer 3 minutes, and serve with steamed rice.",
        ],
    },
    {
        "id": "recipe-veg-pulao",
        "title": "Aromatic Vegetable Pulao",
        "description": "One-pot basmati rice simmered with seasonal vegetables and whole spices.",
        "cuisine": "Indian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Vegan",
        "dietary_tags": ["Vegan", "Vegetarian", "Gluten-Free"],
        "allergens": [],
        "prep_time_mins": 15,
        "cook_time_mins": 20,
        "servings": 3,
        "budget_tier": "budget",
        "primary_target_ingredient": "rice",
        "ingredients": [
            {"name": "Rice", "aliases": ["basmati rice", "sona masoori"], "quantity": 250, "unit": "g"},
            {"name": "Tomatoes", "aliases": ["tomato"], "quantity": 100, "unit": "g"},
            {"name": "Peas", "aliases": ["green peas", "matar"], "quantity": 100, "unit": "g"},
            {"name": "Onions", "aliases": ["onion", "pyaz"], "quantity": 100, "unit": "g"},
            {"name": "Cumin", "aliases": ["jeera"], "quantity": 1, "unit": "tsp"},
        ],
        "substitutions": [
            {"ingredient": "Green Peas", "alternative": "Chopped carrots, beans, or potatoes"},
        ],
        "instructions": [
            "Rinse and soak rice for 15 minutes.",
            "Sauté cumin and sliced onions until golden, then add tomatoes and vegetables.",
            "Stir in drained rice with 2x water, cover, and cook on low heat for 12 minutes.",
        ],
    },
    {
        "id": "recipe-masala-poha",
        "title": "Kanda Batata Poha",
        "description": "Light, quick flattened-rice breakfast tempered with mustard seeds, onions, and turmeric.",
        "cuisine": "Indian",
        "meal_slots": ["breakfast", "snacks"],
        "dietary_type": "Vegan",
        "dietary_tags": ["Vegan", "Vegetarian", "Gluten-Free"],
        "allergens": ["peanuts"],
        "prep_time_mins": 10,
        "cook_time_mins": 10,
        "servings": 2,
        "budget_tier": "budget",
        "primary_target_ingredient": "poha",
        "ingredients": [
            {"name": "Poha", "aliases": ["flattened rice"], "quantity": 150, "unit": "g"},
            {"name": "Onions", "aliases": ["onion"], "quantity": 80, "unit": "g"},
            {"name": "Potatoes", "aliases": ["potato", "aloo"], "quantity": 100, "unit": "g"},
            {"name": "Turmeric", "aliases": ["haldi"], "quantity": 0.5, "unit": "tsp"},
            {"name": "Peanuts", "aliases": ["groundnut"], "quantity": 30, "unit": "g"},
        ],
        "substitutions": [
            {"ingredient": "Peanuts", "alternative": "Omit peanuts or use roasted chana dal"},
        ],
        "instructions": [
            "Rinse poha gently in a colander and set aside for 5 minutes.",
            "Sauté peanuts, diced potatoes, and onions with turmeric until tender.",
            "Fold in the poha, steam covered for 2 minutes, and finish with lemon juice.",
        ],
    },
    {
        "id": "recipe-curd-rice",
        "title": "Classic South Indian Curd Rice",
        "description": "Cooling probiotic rice bowl perfect for rescuing curd and milk before expiry.",
        "cuisine": "Indian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Vegetarian",
        "dietary_tags": ["Vegetarian", "Gluten-Free"],
        "allergens": ["dairy"],
        "prep_time_mins": 10,
        "cook_time_mins": 5,
        "servings": 2,
        "budget_tier": "budget",
        "primary_target_ingredient": "curd",
        "ingredients": [
            {"name": "Curd", "aliases": ["dahi", "yogurt"], "quantity": 300, "unit": "g"},
            {"name": "Rice", "aliases": ["cooked rice"], "quantity": 200, "unit": "g"},
            {"name": "Milk", "aliases": ["toned milk"], "quantity": 50, "unit": "ml"},
        ],
        "substitutions": [
            {"ingredient": "Milk", "alternative": "Use extra curd with a splash of water"},
        ],
        "instructions": [
            "Mash warm cooked rice gently and let it cool slightly.",
            "Stir in fresh curd, milk, and salt until creamy.",
            "Top with a tempering of mustard seeds and curry leaves, then serve.",
        ],
    },
    {
        "id": "recipe-paneer-bhurji",
        "title": "Quick Masala Paneer Bhurji",
        "description": "Spiced scrambled paneer with tomatoes and onions — ready in 15 minutes.",
        "cuisine": "Indian",
        "meal_slots": ["breakfast", "lunch", "dinner"],
        "dietary_type": "Vegetarian",
        "dietary_tags": ["Vegetarian", "Gluten-Free"],
        "allergens": ["dairy"],
        "prep_time_mins": 5,
        "cook_time_mins": 10,
        "servings": 2,
        "budget_tier": "balanced",
        "primary_target_ingredient": "paneer",
        "ingredients": [
            {"name": "Paneer", "aliases": ["cottage cheese"], "quantity": 200, "unit": "g"},
            {"name": "Tomatoes", "aliases": ["tomato"], "quantity": 100, "unit": "g"},
            {"name": "Onions", "aliases": ["onion"], "quantity": 80, "unit": "g"},
            {"name": "Turmeric", "aliases": ["haldi"], "quantity": 0.5, "unit": "tsp"},
        ],
        "substitutions": [
            {"ingredient": "Paneer", "alternative": "Crumbled tofu or boiled eggs"},
        ],
        "instructions": [
            "Sauté chopped onions and tomatoes with turmeric and cumin.",
            "Crumble paneer directly into the pan and cook 4 minutes.",
            "Serve hot with bread toast or chapati.",
        ],
    },
    {
        "id": "recipe-rajma-chawal",
        "title": "Punjabi Rajma Chawal",
        "description": "Slow-simmered red kidney beans in a rich tomato-garlic masala over steamed rice.",
        "cuisine": "Indian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Vegan",
        "dietary_tags": ["Vegan", "Vegetarian", "Gluten-Free"],
        "allergens": [],
        "prep_time_mins": 15,
        "cook_time_mins": 30,
        "servings": 4,
        "budget_tier": "budget",
        "primary_target_ingredient": "rajma",
        "ingredients": [
            {"name": "Rajma", "aliases": ["kidney beans"], "quantity": 200, "unit": "g"},
            {"name": "Rice", "aliases": ["basmati rice"], "quantity": 250, "unit": "g"},
            {"name": "Tomatoes", "aliases": ["tomato"], "quantity": 200, "unit": "g"},
            {"name": "Onions", "aliases": ["onion"], "quantity": 100, "unit": "g"},
            {"name": "Garlic", "aliases": ["garlic cloves"], "quantity": 15, "unit": "g"},
        ],
        "substitutions": [
            {"ingredient": "Rajma", "alternative": "Kabuli chana (chickpeas)"},
        ],
        "instructions": [
            "Pressure-cook soaked rajma until tender.",
            "Simmer onions, garlic, and pureed tomatoes into a thick masala.",
            "Add cooked rajma with broth, simmer 10 minutes, and serve over rice.",
        ],
    },
    {
        "id": "recipe-egg-curry",
        "title": "Homestyle Indian Egg Curry",
        "description": "Boiled eggs simmered in a fragrant tomato, onion, and garlic gravy.",
        "cuisine": "Indian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Non-Veg",
        "dietary_tags": ["Non-Veg", "Gluten-Free"],
        "allergens": ["egg"],
        "prep_time_mins": 10,
        "cook_time_mins": 20,
        "servings": 2,
        "budget_tier": "budget",
        "primary_target_ingredient": "eggs",
        "ingredients": [
            {"name": "Eggs", "aliases": ["egg", "brown eggs"], "quantity": 4, "unit": "pcs"},
            {"name": "Tomatoes", "aliases": ["tomato"], "quantity": 150, "unit": "g"},
            {"name": "Onions", "aliases": ["onion"], "quantity": 100, "unit": "g"},
            {"name": "Garlic", "aliases": ["garlic cloves"], "quantity": 10, "unit": "g"},
            {"name": "Turmeric", "aliases": ["haldi"], "quantity": 0.5, "unit": "tsp"},
        ],
        "substitutions": [
            {"ingredient": "Eggs", "alternative": "Roasted paneer cubes or potatoes"},
        ],
        "instructions": [
            "Boil and peel eggs, then lightly sear with a pinch of turmeric.",
            "Cook sautéed onions, garlic, and tomatoes into a smooth spiced gravy.",
            "Simmer eggs in the gravy for 5 minutes and serve with rice or roti.",
        ],
    },
    {
        "id": "recipe-chicken-tikka-bowl",
        "title": "Spiced Chicken & Rice Bowl",
        "description": "Pan-seared marinated chicken served over rice with curd-mint dressing.",
        "cuisine": "Indian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Non-Veg",
        "dietary_tags": ["Non-Veg", "Gluten-Free"],
        "allergens": ["dairy"],
        "prep_time_mins": 15,
        "cook_time_mins": 20,
        "servings": 2,
        "budget_tier": "premium",
        "primary_target_ingredient": "chicken",
        "ingredients": [
            {"name": "Chicken", "aliases": ["chicken breast", "chicken boneless"], "quantity": 300, "unit": "g"},
            {"name": "Curd", "aliases": ["yogurt", "dahi"], "quantity": 100, "unit": "g"},
            {"name": "Rice", "aliases": ["basmati rice"], "quantity": 180, "unit": "g"},
            {"name": "Garlic", "aliases": ["garlic cloves"], "quantity": 10, "unit": "g"},
        ],
        "substitutions": [
            {"ingredient": "Chicken", "alternative": "Paneer or soya chunks"},
        ],
        "instructions": [
            "Marinate chicken in curd, garlic, turmeric, and spices for 15 minutes.",
            "Sear in a hot skillet until cooked through and golden.",
            "Serve over steamed rice.",
        ],
    },
    {
        "id": "recipe-spinach-pasta",
        "title": "Creamy Garlic Spinach Pasta",
        "description": "A 20-minute comfort pasta designed to use fresh spinach and milk before they expire.",
        "cuisine": "Italian",
        "meal_slots": ["lunch", "dinner"],
        "dietary_type": "Vegetarian",
        "dietary_tags": ["Vegetarian"],
        "allergens": ["dairy", "gluten"],
        "prep_time_mins": 10,
        "cook_time_mins": 12,
        "servings": 2,
        "budget_tier": "balanced",
        "primary_target_ingredient": "spinach",
        "ingredients": [
            {"name": "Spinach", "aliases": ["baby spinach", "palak"], "quantity": 100, "unit": "g"},
            {"name": "Milk", "aliases": ["amul milk", "toned milk"], "quantity": 250, "unit": "ml"},
            {"name": "Garlic", "aliases": ["garlic cloves"], "quantity": 15, "unit": "g"},
            {"name": "Pasta", "aliases": ["spaghetti", "penne"], "quantity": 200, "unit": "g"},
        ],
        "substitutions": [
            {"ingredient": "Pasta", "alternative": "Gluten-free rice pasta"},
            {"ingredient": "Milk", "alternative": "Oat or soy milk"},
        ],
        "instructions": [
            "Boil pasta in salted water until al dente (8-10 mins).",
            "Sauté minced garlic in olive oil until fragrant, then wilt spinach leaves.",
            "Pour in milk, simmer gently, and toss with cooked pasta and black pepper.",
        ],
    },
    {
        "id": "recipe-tomato-soup",
        "title": "Roasted Tomato & Garlic Soup",
        "description": "Rich, comforting soup that rescues ripe tomatoes and bread before they soften.",
        "cuisine": "Continental",
        "meal_slots": ["lunch", "dinner", "snacks"],
        "dietary_type": "Vegan",
        "dietary_tags": ["Vegan", "Vegetarian"],
        "allergens": ["gluten"],
        "prep_time_mins": 10,
        "cook_time_mins": 20,
        "servings": 2,
        "budget_tier": "budget",
        "primary_target_ingredient": "tomatoes",
        "ingredients": [
            {"name": "Tomatoes", "aliases": ["hybrid tomatoes", "tomato"], "quantity": 400, "unit": "g"},
            {"name": "Garlic", "aliases": ["garlic cloves"], "quantity": 20, "unit": "g"},
            {"name": "Bread", "aliases": ["whole wheat bread"], "quantity": 2, "unit": "pcs"},
        ],
        "substitutions": [
            {"ingredient": "Bread", "alternative": "Omit croutons for a gluten-free soup"},
        ],
        "instructions": [
            "Simmer or roast halved tomatoes and garlic until soft.",
            "Blend until smooth and season with black pepper and salt.",
            "Serve warm with toasted bread cubes.",
        ],
    },
    {
        "id": "recipe-masala-omelette",
        "title": "Indian Masala Omelette & Toast",
        "description": "Protein-rich 10-minute breakfast using eggs, onions, tomatoes, and bread.",
        "cuisine": "Indian",
        "meal_slots": ["breakfast", "snacks"],
        "dietary_type": "Non-Veg",
        "dietary_tags": ["Non-Veg"],
        "allergens": ["egg", "gluten"],
        "prep_time_mins": 5,
        "cook_time_mins": 5,
        "servings": 1,
        "budget_tier": "budget",
        "primary_target_ingredient": "eggs",
        "ingredients": [
            {"name": "Eggs", "aliases": ["egg"], "quantity": 2, "unit": "pcs"},
            {"name": "Onions", "aliases": ["onion"], "quantity": 40, "unit": "g"},
            {"name": "Tomatoes", "aliases": ["tomato"], "quantity": 40, "unit": "g"},
            {"name": "Bread", "aliases": ["whole wheat bread"], "quantity": 2, "unit": "pcs"},
        ],
        "substitutions": [
            {"ingredient": "Bread", "alternative": "Serve with left-over roti or omit for gluten-free"},
        ],
        "instructions": [
            "Whisk eggs with finely chopped onions, tomatoes, turmeric, and salt.",
            "Cook in a lightly oiled skillet for 2-3 minutes per side.",
            "Serve alongside toasted bread.",
        ],
    },
]


def _ingredient_matches_inventory(ing: Dict[str, Any], inv_name_norm: str) -> bool:
    candidates = [normalize_product_name(ing["name"])] + [
        normalize_product_name(alias) for alias in ing.get("aliases", [])
    ]
    for cand in candidates:
        if not cand:
            continue
        if cand == inv_name_norm or cand in inv_name_norm or inv_name_norm in cand:
            return True
    return False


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
    if not dietary_prefs:
        return True
    prefs = {p.strip().lower() for p in dietary_prefs if p.strip()}
    if not prefs or "non-veg" in prefs:
        return True
    tags = {t.lower() for t in recipe.get("dietary_tags", [])}
    r_type = str(recipe.get("dietary_type", "")).lower()

    if "vegan" in prefs and "vegan" not in tags and r_type != "vegan":
        return False
    if "vegetarian" in prefs and r_type == "non-veg":
        return False
    if "jain" in prefs and "jain" not in tags:
        return False
    if "gluten-free" in prefs and "gluten-free" not in tags:
        return False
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
        if st["status"] == "expired":
            continue
        usable_inventory.append({
            "name": str(item.get("name", "")).strip(),
            "norm_name": normalize_product_name(str(item.get("name", ""))),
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

            matched = [
                inv for inv in usable_inventory
                if _ingredient_matches_inventory(ing, inv["norm_name"]) and inv["quantity"] > 0
            ]
            if matched:
                # Prefer most urgent non-expired batch first
                matched.sort(key=lambda m: (m["days_remaining"] if m["days_remaining"] is not None else 999))
                best = matched[0]
                available_ingredients.append({
                    **req_entry,
                    "pantry_item": best["name"],
                    "pantry_quantity": _format_qty(best["quantity"], best["unit"]),
                    "status": best["status"],
                })
                if best["status"] in ("expiring_today", "use_soon"):
                    expiring_used.append(best["name"])
            else:
                missing_ingredients.append(req_entry)

        if not available_ingredients:
            continue

        total_ings = max(1, len(required_ingredients))
        availability_ratio = len(available_ingredients) / float(total_ings)
        pantry_utilization_pct = round(availability_ratio * 100)
        expiring_bonus = min(30, len(set(expiring_used)) * 15)
        cuisine_bonus = 6 if cuisine_list and rec["cuisine"].lower() in cuisine_list else 0
        budget_bonus = 4 if budget_preference and rec.get("budget_tier") == budget_preference else 0
        time_penalty = max(0, (total_time - 25) * 0.25)

        match_score = round(min(100, max(10, availability_ratio * 65 + expiring_bonus + cuisine_bonus + budget_bonus - time_penalty)))

        reasons: List[str] = [
            f"{len(available_ingredients)} of {total_ings} ingredients in pantry"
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
