import os
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import jwt
from fastapi import HTTPException
from fastapi.testclient import TestClient

SERVER_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = SERVER_DIR.parent
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from auth import verify_supabase_jwt  # noqa: E402
from main import app  # noqa: E402


TEST_JWT_SECRET = "haven-stage2-unit-test-secret-minimum-32-bytes-long"
TEST_ISSUER = "https://example-project.supabase.co/auth/v1"


def make_hs256_token(
    *,
    sub: str = "11111111-1111-1111-1111-111111111111",
    aud: str = "authenticated",
    iss: str = TEST_ISSUER,
    exp_offset: int = 3600,
    secret: str = TEST_JWT_SECRET,
) -> str:
    payload = {
        "sub": sub,
        "email": "navya@example.com",
        "role": "authenticated",
        "aud": aud,
        "iss": iss,
        "exp": int(time.time()) + exp_offset,
    }
    return jwt.encode(payload, secret, algorithm="HS256")


class Stage2JwtVerificationTests(unittest.TestCase):
    def test_valid_hs256_jwt_returns_authenticated_user(self):
        token = make_hs256_token()
        user = verify_supabase_jwt(
            token,
            jwt_secret=TEST_JWT_SECRET,
            jwks_url="",
            expected_issuer=TEST_ISSUER,
            expected_audience="authenticated",
        )
        self.assertEqual(user.user_id, "11111111-1111-1111-1111-111111111111")
        self.assertEqual(user.email, "navya@example.com")
        self.assertEqual(user.role, "authenticated")

    def test_expired_jwt_is_rejected(self):
        token = make_hs256_token(exp_offset=-60)
        with self.assertRaises(HTTPException) as ctx:
            verify_supabase_jwt(
                token,
                jwt_secret=TEST_JWT_SECRET,
                jwks_url="",
                expected_issuer=TEST_ISSUER,
                expected_audience="authenticated",
            )
        self.assertEqual(ctx.exception.status_code, 401)

    def test_tampered_signature_is_rejected(self):
        token = make_hs256_token(secret="wrong-secret-key-at-least-32-bytes-long")
        with self.assertRaises(HTTPException) as ctx:
            verify_supabase_jwt(
                token,
                jwt_secret=TEST_JWT_SECRET,
                jwks_url="",
                expected_issuer=TEST_ISSUER,
                expected_audience="authenticated",
            )
        self.assertEqual(ctx.exception.status_code, 401)

    def test_wrong_audience_and_issuer_are_rejected(self):
        bad_aud = make_hs256_token(aud="anon")
        with self.assertRaises(HTTPException) as ctx1:
            verify_supabase_jwt(
                bad_aud,
                jwt_secret=TEST_JWT_SECRET,
                jwks_url="",
                expected_issuer=TEST_ISSUER,
                expected_audience="authenticated",
            )
        self.assertEqual(ctx1.exception.status_code, 401)

        bad_iss = make_hs256_token(iss="https://evil.example.com/auth/v1")
        with self.assertRaises(HTTPException) as ctx2:
            verify_supabase_jwt(
                bad_iss,
                jwt_secret=TEST_JWT_SECRET,
                jwks_url="",
                expected_issuer=TEST_ISSUER,
                expected_audience="authenticated",
            )
        self.assertEqual(ctx2.exception.status_code, 401)

    def test_auth_me_endpoint_enforces_bearer_jwt(self):
        client = TestClient(app)
        unauth = client.get("/api/auth/me")
        self.assertEqual(unauth.status_code, 401)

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
            ok_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
            self.assertEqual(ok_res.status_code, 200)
            self.assertEqual(ok_res.json()["user_id"], "11111111-1111-1111-1111-111111111111")

            bad_res = client.get("/api/auth/me", headers={"Authorization": "Bearer invalid.jwt.token"})
            self.assertEqual(bad_res.status_code, 401)


class Stage2SqlMigrationsStructuralTests(unittest.TestCase):
    def test_migrations_enforce_rls_policies_and_definer_search_path(self):
        mig1 = (REPO_ROOT / "supabase" / "migrations" / "20261229_001_stage2_identity_households_rls.sql").read_text(encoding="utf-8")
        mig2 = (REPO_ROOT / "supabase" / "migrations" / "20261229_002_stage2_transactional_rpcs.sql").read_text(encoding="utf-8")

        for table in [
            "profiles",
            "households",
            "household_memberships",
            "user_preferences",
            "inventory_items",
            "shopping_lists",
            "shopping_list_items",
            "waste_history",
            "migration_records",
        ]:
            self.assertIn(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;", mig1)

        self.assertIn("SET search_path = public, auth", mig1)
        self.assertIn("REVOKE ALL ON FUNCTION public.is_household_member(UUID) FROM PUBLIC;", mig1)
        self.assertIn("FOR SELECT", mig1)
        self.assertIn("FOR INSERT", mig1)
        self.assertIn("FOR UPDATE", mig1)
        self.assertIn("FOR DELETE", mig1)

        self.assertIn("pg_advisory_xact_lock", mig2)
        self.assertIn("CREATE OR REPLACE FUNCTION public.initialize_household", mig2)
        self.assertIn("CREATE OR REPLACE FUNCTION public.commit_inventory_operations", mig2)
        self.assertIn("CREATE OR REPLACE FUNCTION public.migrate_guest_data", mig2)
        self.assertIn("auth.uid()", mig2)


if __name__ == "__main__":
    unittest.main()
