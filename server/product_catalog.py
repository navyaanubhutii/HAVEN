"""Transparent, deterministic product categorization and normalization for HAVEN Vision.

Supports all Stage 1 categories and common Indian grocery terminology.
Always records *why* a category was chosen so inferred metadata is clearly
distinguished from values directly extracted off a receipt.
"""
import re
from typing import Dict, List, Optional, Tuple

CATEGORIES: List[str] = [
    "Dairy",
    "Vegetables",
    "Fruits",
    "Grains",
    "Pulses",
    "Bakery",
    "Snacks",
    "Beverages",
    "Spices",
    "Meat & Seafood",
    "Frozen Foods",
    "Household Essentials",
    "Other",
]

# Ordered from more specific product rules to broader category keywords.
# Tuples are (category, matched_reason_label, terms).
# Matching uses word boundaries so substrings like "rice" do not hit "price".
_CATEGORY_RULES: List[Tuple[str, Tuple[str, ...]]] = [
    (
        "Frozen Foods",
        (
            "frozen", "ice cream", "icecream", "kulfi", "popsicle",
            "french fries", "fries", "mccain", "green peas frozen",
            "frozen peas", "frozen corn", "nuggets", "smiles",
            "frozen paratha", "frozen momos", "frozen paneer",
        ),
    ),
    (
        "Spices",
        (
            "jeera", "cumin", "haldi", "turmeric", "mirch", "mirchi", "chilli",
            "chili", "garam masala", "masala", "coriander powder", "dhania powder",
            "dhaniya powder", "black pepper", "pepper", "elaichi", "cardamom",
            "laung", "clove", "cloves", "dalchini", "cinnamon", "ajwain", "carom",
            "saunf", "fennel", "rai", "mustard seed", "mustard seeds", "methi dana",
            "fenugreek seed", "hing", "asafoetida", "kasuri methi", "oregano",
            "chilli flakes", "spice", "spices", "salt", "kala namak", "rock salt",
            "sendha namak", "tata salt", "amchur", "chaat masala", "sambar powder",
            "rasam powder", "biryani masala", "pav bhaji masala", "curry powder",
            "bay leaf", "tej patta", "nutmeg", "jaiphal", "star anise", "saffron",
            "kesar", "tamarind", "imli",
        ),
    ),
    (
        "Pulses",
        (
            "dal", "dhal", "daal", "toor", "arhar", "moong", "mung", "urad",
            "masoor", "chana", "channa", "rajma", "kabuli", "lobia", "moth",
            "lentil", "lentils", "chickpea", "chickpeas", "kidney bean",
            "kidney beans", "black gram", "green gram", "split pea", "pulses",
            "besan", "sattu", "soyabean", "soya chunk", "soya chunks", "matar dry",
        ),
    ),
    (
        "Dairy",
        (
            "milk", "doodh", "taaza", "toned", "full cream", "double toned",
            "dahi", "curd", "yogurt", "yoghurt", "paneer", "cheese", "butter",
            "makhan", "ghee", "lassi", "chaas", "buttermilk", "khoya", "mawa",
            "shrikhand", "fresh cream", "whipping cream", "malai", "amul",
            "milkmaid", "condensed milk", "dairy", "margarine", "tofu",
        ),
    ),
    (
        "Meat & Seafood",
        (
            "chicken", "mutton", "lamb", "pork", "beef", "fish", "salmon",
            "rohu", "katla", "pomfret", "prawn", "prawns", "shrimp", "crab",
            "seafood", "meat", "sausage", "salami", "bacon", "keema", "mince",
            "egg", "eggs", "anda", "ande",
        ),
    ),
    (
        "Vegetables",
        (
            "palak", "spinach", "methi", "fenugreek", "tomato", "tomatoes",
            "tamatar", "potato", "potatoes", "aloo", "onion", "onions", "pyaz",
            "pyaaz", "garlic", "lahsun", "ginger", "adrak", "carrot", "carrots",
            "gajar", "cucumber", "kheera", "broccoli", "cabbage", "patta gobhi",
            "cauliflower", "gobi", "gobhi", "bhindi", "okra", "lady finger",
            "brinjal", "eggplant", "baingan", "capsicum", "bell pepper",
            "shimla mirch", "green chilli", "green chili", "beans", "french beans",
            "peas", "matar", "coriander", "dhaniya", "dhania", "mint", "pudina",
            "curry leaves", "kadi patta", "beetroot", "radish", "mooli",
            "bottle gourd", "lauki", "bitter gourd", "karela", "ridge gourd",
            "turai", "pumpkin", "kaddu", "lettuce", "mushroom", "mushrooms",
            "sweet corn", "corn", "spring onion", "celery", "zucchini",
            "green vegetable", "vegetable", "veggie", "sabzi", "drumstick",
            "lemon", "nimbu", "lime",
        ),
    ),
    (
        "Fruits",
        (
            "apple", "apples", "seb", "banana", "bananas", "kela", "orange",
            "oranges", "santra", "mango", "mangoes", "aam", "grape", "grapes",
            "angoor", "berry", "berries", "strawberry", "blueberry", "papaya",
            "papita", "pomegranate", "anar", "guava", "amrood", "watermelon",
            "tarbooz", "muskmelon", "kharbooja", "pineapple", "ananas", "kiwi",
            "pear", "nashpati", "peach", "plum", "avocado", "chiku", "sapota",
            "litchi", "lychee", "mosambi", "sweet lime", "coconut", "nariyal",
            "dates", "khajoor", "fruit", "fruits",
        ),
    ),
    (
        "Bakery",
        (
            "bread", "pav", "bun", "buns", "kulcha", "naan", "roti", "chapati",
            "paratha", "bagel", "croissant", "muffin", "cake", "pastry", "rusk",
            "toast", "khari", "bakarkhani", "bakery", "loaf", "whole wheat bread",
            "brown bread", "multigrain bread", "white bread", "burger bun",
            "pizza base", "tortilla", "wrap", "pita",
        ),
    ),
    (
        "Grains",
        (
            "atta", "wheat", "maida", "rava", "suji", "sooji", "semolina",
            "poha", "flattened rice", "rice", "basmati", "sona masoori",
            "brown rice", "idli rice", "dosa batter", "idli batter", "ragi",
            "jowar", "bajra", "millet", "quinoa", "oats", "oatmeal", "dalia",
            "broken wheat", "muesli", "cornflakes", "corn flakes", "cereal",
            "pasta", "spaghetti", "macaroni", "penne", "noodle", "noodles",
            "maggi", "vermicelli", "seviyan", "flour", "grain", "grains",
            "sabudana", "sago", "barley", "jau",
        ),
    ),
    (
        "Snacks",
        (
            "chip", "chips", "lays", "kurkure", "bingo", "biscuit", "biscuits",
            "cookie", "cookies", "parle", "hide & seek", "good day", "marie",
            "cracker", "crackers", "namkeen", "bhujia", "sev", "mixture",
            "haldiram", "bhel", "murmura", "popcorn", "chocolate", "cadbury",
            "dairy milk", "kitkat", "wafer", "wafers", "candy", "makhana",
            "peanut", "peanuts", "almond", "almonds", "badam", "cashew",
            "cashews", "kaju", "walnut", "akhrot", "pistachio", "pista",
            "raisin", "raisins", "kishmish", "dry fruit", "trail mix", "snack",
            "snacks", "energy bar", "protein bar", "khakhra", "mathri", "chakli",
        ),
    ),
    (
        "Beverages",
        (
            "juice", "real juice", "tropicana", "soda", "soft drink", "cola",
            "coke", "pepsi", "sprite", "thums up", "fanta", "water",
            "mineral water", "bisleri", "tea", "chai", "green tea", "coffee",
            "nescafe", "bru", "energy drink", "red bull", "squash", "syrup",
            "sharbat", "rooh afza", "coconut water", "cold drink", "beverage",
            "smoothie", "kombucha", "bournvita", "horlicks", "complan",
            "boost", "health drink", "cocoa",
        ),
    ),
    (
        "Household Essentials",
        (
            "detergent", "surf", "ariel", "tide", "rin", "dishwash", "vim",
            "pril", "soap", "handwash", "lifebuoy", "dettol", "savlon",
            "sanitizer", "cleaner", "harpic", "lizol", "colin", "floor cleaner",
            "toilet cleaner", "glass cleaner", "phenyl", "bleach", "tissue",
            "tissues", "napkin", "paper towel", "toilet paper", "aluminium foil",
            "aluminum foil", "foil", "cling film", "garbage bag", "trash bag",
            "sponge", "scrubber", "scotch brite", "toothpaste", "colgate",
            "pepsodent", "toothbrush", "shampoo", "conditioner", "body wash",
            "deodorant", "agarbatti", "incense", "matchbox", "candle",
            "battery", "batteries", "mosquito", "all out", "good knight",
            "hit spray", "fabric softener", "comfort", "ziploc", "zip lock",
        ),
    ),
]

_COMPILED_RULES: List[Tuple[str, List[Tuple[str, re.Pattern[str]]]]] = [
    (
        cat,
        [
            (term, re.compile(rf"(?<![a-zA-Z]){re.escape(term)}(?![a-zA-Z])", re.IGNORECASE))
            for term in sorted(terms, key=len, reverse=True)
        ],
    )
    for cat, terms in _CATEGORY_RULES
]

_STORAGE_BY_CATEGORY: Dict[str, str] = {
    "Dairy": "Fridge",
    "Vegetables": "Fridge",
    "Fruits": "Fridge",
    "Meat & Seafood": "Fridge",
    "Frozen Foods": "Freezer",
    "Bakery": "Pantry",
    "Grains": "Pantry",
    "Pulses": "Pantry",
    "Snacks": "Pantry",
    "Beverages": "Pantry",
    "Spices": "Cabinet",
    "Household Essentials": "Cabinet",
    "Other": "Pantry",
}

# Product-specific storage overrides
_STORAGE_OVERRIDES: List[Tuple[str, str]] = [
    ("potato", "Pantry"),
    ("aloo", "Pantry"),
    ("onion", "Pantry"),
    ("pyaz", "Pantry"),
    ("garlic", "Pantry"),
    ("lahsun", "Pantry"),
    ("banana", "Pantry"),
    ("kela", "Pantry"),
    ("ghee", "Cabinet"),
    ("oil", "Cabinet"),
    ("milk powder", "Cabinet"),
    ("condensed milk", "Pantry"),
    ("salt", "Cabinet"),
    ("sugar", "Cabinet"),
    ("jaggery", "Cabinet"),
    ("gur", "Cabinet"),
    ("honey", "Cabinet"),
]


def classify_product(name: str) -> Dict[str, str]:
    """Deterministically categorize a grocery product with transparent reasoning.

    Returns:
      category: One of CATEGORIES
      category_source: "keyword_rule" | "default_other"
      category_reason: Short human-readable explanation
      storage_location: "Fridge" | "Freezer" | "Pantry" | "Cabinet"
      storage_source: "product_rule" | "category_default"
    """
    cleaned = (name or "").strip()
    if not cleaned:
        return {
            "category": "Other",
            "category_source": "default_other",
            "category_reason": "Empty product name",
            "storage_location": "Pantry",
            "storage_source": "category_default",
        }

    # Special guard: "butter" inside "peanut butter" or "butter biscuit" is not Dairy.
    lower = cleaned.lower()
    if any(p in lower for p in ("butter biscuit", "butter cookie", "butter popcorn", "butterscotch")):
        cat = "Snacks"
        reason = "Matched snack term"
        source = "keyword_rule"
    elif "peanut butter" in lower or "almond butter" in lower:
        cat = "Snacks"
        reason = "Matched nut butter spread"
        source = "keyword_rule"
    elif "coconut oil" in lower or "mustard oil" in lower or "olive oil" in lower or "cooking oil" in lower or "sunflower oil" in lower:
        cat = "Other"
        reason = "Cooking oil (pantry staple)"
        source = "default_other"
    elif any(p in lower for p in ("dry milk", "milk powder", "dairy whitener")):
        cat = "Dairy"
        reason = "Matched 'milk powder'"
        source = "keyword_rule"
    elif "ice tea" in lower or "iced tea" in lower:
        cat = "Beverages"
        reason = "Matched 'tea'"
        source = "keyword_rule"
    elif "milk chocolate" in lower or "milk biscuit" in lower:
        cat = "Snacks"
        reason = "Matched confectionery/snack term"
        source = "keyword_rule"
    else:
        cat = "Other"
        reason = "No deterministic grocery rule matched"
        source = "default_other"
        for category, patterns in _COMPILED_RULES:
            for term, pattern in patterns:
                if pattern.search(cleaned):
                    cat = category
                    reason = f"Matched '{term}'"
                    source = "keyword_rule"
                    break
            if source == "keyword_rule":
                break

    storage = _STORAGE_BY_CATEGORY.get(cat, "Pantry")
    storage_source = "category_default"
    for term, loc in _STORAGE_OVERRIDES:
        if re.search(rf"(?<![a-zA-Z]){re.escape(term)}(?![a-zA-Z])", lower):
            storage = loc
            storage_source = "product_rule"
            break

    return {
        "category": cat,
        "category_source": source,
        "category_reason": reason,
        "storage_location": storage,
        "storage_source": storage_source,
    }


def infer_category(name: str) -> str:
    return classify_product(name)["category"]


def infer_location(category: str, name: str = "") -> str:
    if name:
        lower = name.lower()
        for term, loc in _STORAGE_OVERRIDES:
            if re.search(rf"(?<![a-zA-Z]){re.escape(term)}(?![a-zA-Z])", lower):
                return loc
    return _STORAGE_BY_CATEGORY.get(category, "Pantry")


def infer_unit(name: str, category: str) -> str:
    lower = (name or "").lower()
    if any(w in lower for w in ("milk", "oil", "juice", "water", "lassi", "chaas", "buttermilk")):
        return "L"
    if category in ("Vegetables", "Fruits", "Pulses", "Grains"):
        return "kg"
    if category in ("Dairy", "Spices"):
        return "g"
    if category == "Bakery":
        return "pack"
    if category == "Meat & Seafood" and any(w in lower for w in ("egg", "eggs", "anda")):
        return "pcs"
    if category == "Meat & Seafood":
        return "g"
    return "pcs"


def normalize_product_name(name: str) -> str:
    """Normalize a product name for duplicate matching.

    Strips brand-neutral packaging noise, punctuation, and trailing size tokens
    while preserving core identity words (e.g. 'Amul Taaza Milk 1L' -> 'amul taaza milk').
    """
    text = (name or "").lower().strip()
    # Remove trailing pack sizes like "500g", "1 l", "250 ml", "1.5 kg"
    text = re.sub(r"\b\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|grams?|ml|l|ltr|ltrs|litres?|liters?|pkts?|packs?|pcs?|nos?)\b", " ", text)
    # Remove common filler adjectives used inconsistently on receipts
    text = re.sub(r"\b(?:fresh|organic|premium|classic|special|pack of \d+)\b", " ", text)
    # Keep alphanumeric characters and spaces only
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text
