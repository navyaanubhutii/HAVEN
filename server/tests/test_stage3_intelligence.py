import os
import sys
import time
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import jwt
from fastapi.testclient import TestClient

SERVER_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = SERVER_DIR.parent
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from copilot_engine import answer_copilot_question  # noqa: E402
from main import app  # noqa: E402
from meal_planner import compute_meal_plan_shopping_diff  # noqa: E402
from prediction_engine import compute_replenishment_predictions  # noqa: E402
from recipe_engine import generate_recipe_suggestions  # noqa: E402

TEST_JWT_SECRET = "haven-stage3-unit-test-secret-minimum-32-bytes-long"
TEST_ISSUER = "https://example-project.supabase.co/auth/v1"


def make_hs256_token(sub: str = "22222222-2222-2222-2222-222222222222") -> str:
    return jwt.encode(
        {
            "sub": sub,
            "email": "navya@example.com",
            "role": "authenticated",
            "aud": "authenticated",
            "iss": TEST_ISSUER,
            "exp": int(time.time()) + 3600,
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )


class Stage3KitchenIntelligenceTests(unittest.TestCase):
    def setUp(self):
        self.today = date.today()
        self.sample_inventory = [
            {
                "name": "Fresh Baby Spinach",
                "quantity": 250,
                "unit": "g",
                "expiry_date": (self.today + timedelta(days=1)).isoformat(),
                "purchase_date": self.today.isoformat(),
            },
            {
                "name": "Amul Paneer",
                "quantity": 200,
                "unit": "g",
                "expiry_date": (self.today + timedelta(days=4)).isoformat(),
                "purchase_date": self.today.isoformat(),
            },
            {
                "name": "Hybrid Tomatoes",
                "quantity": 300,
                "unit": "g",
                "expiry_date": (self.today + timedelta(days=3)).isoformat(),
                "purchase_date": self.today.isoformat(),
            },
            {
                "name": "Expired Milk",
                "quantity": 1,
                "unit": "L",
                "expiry_date": (self.today - timedelta(days=2)).isoformat(),
                "purchase_date": (self.today - timedelta(days=8)).isoformat(),
            },
        ]

    def test_excludes_expired_items_and_ranks_expiring_recipes_high(self):
        recs = generate_recipe_suggestions(self.sample_inventory, household_size=2)
        self.assertGreater(len(recs), 0)
        # Palak Paneer uses Spinach + Paneer + Tomatoes (none expired)
        titles = [r["title"] for r in recs]
        self.assertIn("Homestyle Palak Paneer", titles)
        for r in recs:
            for used in r["used_ingredients"]:
                self.assertNotEqual(used.get("pantry_item"), "Expired Milk")

    def test_excludes_declared_allergies_and_respects_dietary_prefs(self):
        no_dairy = generate_recipe_suggestions(self.sample_inventory, allergies=["dairy"])
        for r in no_dairy:
            self.assertNotIn("dairy", r["allergy_warnings"])
            self.assertNotEqual(r["title"], "Homestyle Palak Paneer")

        veg_only = generate_recipe_suggestions(
            [{"name": "Eggs", "quantity": 6, "unit": "pcs", "expiry_date": (self.today + timedelta(days=5)).isoformat()}],
            dietary_prefs=["Vegetarian"],
        )
        for r in veg_only:
            self.assertNotEqual(r["dietary_type"], "Non-Veg")


class Stage3MealPlannerTests(unittest.TestCase):
    def test_shopping_diff_subtracts_pantry_and_avoids_duplicates(self):
        meal_items = [
            {
                "recipe_title": "Homestyle Palak Paneer",
                "servings": 3,
                "base_servings": 3,
                "ingredients": [
                    {"name": "Spinach", "numeric_quantity": 250, "unit": "g"},
                    {"name": "Paneer", "numeric_quantity": 200, "unit": "g"},
                    {"name": "Tomatoes", "numeric_quantity": 150, "unit": "g"},
                ],
            },
            {
                "recipe_title": "Yellow Dal Tadka",
                "servings": 3,
                "base_servings": 3,
                "ingredients": [
                    {"name": "Dal", "numeric_quantity": 200, "unit": "g"},
                    {"name": "Tomatoes", "numeric_quantity": 120, "unit": "g"},
                ],
            },
        ]
        inventory = [
            {"name": "Spinach", "quantity": 300, "unit": "g", "expiry_date": (date.today() + timedelta(days=2)).isoformat()},
            {"name": "Tomatoes", "quantity": 100, "unit": "g", "expiry_date": (date.today() + timedelta(days=3)).isoformat()},
        ]
        existing_shopping = [{"name": "Dal", "quantity": 1, "unit": "kg", "is_completed": False}]

        diff = compute_meal_plan_shopping_diff(meal_items, inventory, existing_shopping)
        self.assertEqual(diff["overlap_ingredients_count"], 1)  # Tomatoes overlaps
        self.assertTrue(any(p["name"] == "Spinach" for p in diff["already_in_pantry"]))
        self.assertTrue(any(s["name"] == "Dal" for s in diff["already_on_shopping_list"]))
        to_add_names = {i["name"]: i["quantity"] for i in diff["to_add"]}
        self.assertIn("Paneer", to_add_names)
        self.assertEqual(to_add_names["Tomatoes"], 170.0)  # 150 + 120 - 100 = 170g


class Stage3PredictionAndCopilotTests(unittest.TestCase):
    def test_predictions_handle_insufficient_data_honestly(self):
        empty = compute_replenishment_predictions([], [])
        self.assertEqual(empty["data_sufficiency"], "insufficient")
        self.assertEqual(empty["predictions"], [])

    def test_predictions_detect_consumption_rate_overbuying_and_waste(self):
        today = date.today()
        inventory = [
            {"name": "Amul Milk", "quantity": 1, "unit": "L", "expiry_date": (today + timedelta(days=3)).isoformat(), "purchase_date": today.isoformat()},
            {"name": "Amul Milk", "quantity": 1, "unit": "L", "expiry_date": (today + timedelta(days=5)).isoformat(), "purchase_date": (today - timedelta(days=2)).isoformat()},
        ]
        history = [
            {"item_name": "Amul Milk", "event_type": "consumed", "quantity": 1, "unit": "L", "occurred_at": (today - timedelta(days=6)).isoformat()},
            {"item_name": "Amul Milk", "event_type": "consumed", "quantity": 1, "unit": "L", "occurred_at": (today - timedelta(days=3)).isoformat()},
            {"item_name": "Amul Milk", "event_type": "wasted", "quantity": 0.5, "unit": "L", "occurred_at": (today - timedelta(days=1)).isoformat()},
        ]
        report = compute_replenishment_predictions(inventory, history, reference_date=today)
        self.assertGreater(len(report["predictions"]), 0)
        self.assertEqual(len(report["frequently_wasted"]), 1)
        self.assertEqual(len(report["overbuying_alerts"]), 1)

    def test_copilot_deterministic_fallback_and_failed_llm_recovery(self):
        today = date.today()
        inventory = [
            {"name": "Spinach", "quantity": 250, "unit": "g", "expiry_date": today.isoformat(), "storage_location": "Fridge"},
        ]
        res_exp = answer_copilot_question(
            "What is expiring this week?",
            inventory=inventory,
            shopping_list=[],
            meal_plan_items=[],
            history_events=[],
            preferences={},
        )
        self.assertFalse(res_exp["llm_active"])
        self.assertEqual(res_exp["claim_type"], "verified_household")
        self.assertIn("Spinach", res_exp["answer"])

        # Missing item triggers confirmable action suggestion
        res_buy = answer_copilot_question(
            "Do I need to buy milk?",
            inventory=inventory,
            shopping_list=[],
            meal_plan_items=[],
            history_events=[],
            preferences={},
        )
        self.assertIsNotNone(res_buy["action_suggestion"])
        self.assertTrue(res_buy["action_suggestion"]["requires_confirmation"])

        # If OPENAI_API_KEY is set but external call fails, deterministic fallback succeeds cleanly
        with patch.dict(os.environ, {"OPENAI_API_KEY": "sk-test-invalid"}, clear=False):
            with patch("copilot_engine.requests.post", side_effect=RuntimeError("network error")):
                res_fallback = answer_copilot_question(
                    "What is expiring this week?",
                    inventory=inventory,
                    shopping_list=[],
                    meal_plan_items=[],
                    history_events=[],
                    preferences={},
                )
                self.assertFalse(res_fallback["llm_active"])
                self.assertIn("Spinach", res_fallback["answer"])


class Stage3SecurityAndMigrationTests(unittest.TestCase):
    def test_intelligence_endpoints_reject_unauthenticated_and_accept_valid_jwt(self):
        client = TestClient(app)
        for path, body in [
            ("/api/kitchen/recommend", {"items": []}),
            ("/api/meals/shopping-diff", {"meal_items": [], "inventory_items": []}),
            ("/api/intelligence/predictions", {"inventory_items": []}),
            ("/api/copilot/ask", {"question": "What is expiring?"}),
        ]:
            unauth = client.post(path, json=body)
            self.assertEqual(unauth.status_code, 401, msg=f"{path} must require JWT auth")

        token = make_hs256_token()
        with patch.dict(
            os.environ,
            {
                "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
                "SUPABASE_JWT_ISSUER": TEST_ISSUER,
                "SUPABASE_JWT_AUDIENCE": "authenticated",
            },
            clear=False,
        ):
            res = client.post(
                "/api/copilot/ask",
                headers={"Authorization": f"Bearer {token}"},
                json={"question": "What is expiring this week?", "inventory_items": []},
            )
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["user_id"], "22222222-2222-2222-2222-222222222222")

    def test_stage3_migration_enforces_rls_on_all_new_tables(self):
        mig3 = (
            REPO_ROOT / "supabase" / "migrations" / "20261229_003_stage3_intelligence_and_planning.sql"
        ).read_text(encoding="utf-8")
        for table in [
            "meal_plans",
            "meal_plan_items",
            "consumption_events",
            "copilot_conversations",
            "copilot_messages",
        ]:
            self.assertIn(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;", mig3)
            self.assertIn("public.is_household_member(household_id)", mig3)


if __name__ == "__main__":
    unittest.main()
