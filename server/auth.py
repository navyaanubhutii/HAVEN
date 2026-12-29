import os
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Any, Deque, Dict, Optional

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import InvalidTokenError, PyJWKClient

_bearer_scheme = HTTPBearer(auto_error=False)
_jwks_clients: Dict[str, PyJWKClient] = {}
_jwks_lock = threading.Lock()


@dataclass
class AuthenticatedUser:
    user_id: str
    email: Optional[str]
    role: str
    claims: Dict[str, Any]


def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    with _jwks_lock:
        if jwks_url not in _jwks_clients:
            _jwks_clients[jwks_url] = PyJWKClient(jwks_url, cache_keys=True)
        return _jwks_clients[jwks_url]


def get_supabase_auth_settings() -> Dict[str, Optional[str]]:
    supabase_url = (os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL") or "").strip().rstrip("/")
    jwks_url = (os.getenv("SUPABASE_JWKS_URL") or "").strip()
    if not jwks_url and supabase_url:
        jwks_url = f"{supabase_url}/auth/v1/.well-known/jwks.json"
    jwt_secret = (os.getenv("SUPABASE_JWT_SECRET") or "").strip() or None
    expected_issuer = (os.getenv("SUPABASE_JWT_ISSUER") or "").strip()
    if not expected_issuer and supabase_url:
        expected_issuer = f"{supabase_url}/auth/v1"
    expected_audience = (os.getenv("SUPABASE_JWT_AUDIENCE") or "authenticated").strip()
    return {
        "supabase_url": supabase_url or None,
        "jwks_url": jwks_url or None,
        "jwt_secret": jwt_secret,
        "expected_issuer": expected_issuer or None,
        "expected_audience": expected_audience or None,
    }


def is_backend_auth_configured() -> bool:
    cfg = get_supabase_auth_settings()
    return bool(cfg["jwks_url"] or cfg["jwt_secret"])


def verify_supabase_jwt(
    token: str,
    *,
    jwt_secret: Optional[str] = None,
    jwks_url: Optional[str] = None,
    expected_issuer: Optional[str] = None,
    expected_audience: Optional[str] = "authenticated",
) -> AuthenticatedUser:
    """
    Verify a Supabase access JWT strictly:
    - Validates signature (HS256 secret or asymmetric JWKS RS256/ES256).
    - Validates exp, aud, iss (when configured), and non-empty sub.
    - Never trusts unverified payloads.
    """
    if not token or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing bearer token.",
        )

    cfg = get_supabase_auth_settings()
    resolved_secret = jwt_secret if jwt_secret is not None else cfg["jwt_secret"]
    resolved_jwks = jwks_url if jwks_url is not None else cfg["jwks_url"]
    resolved_issuer = expected_issuer if expected_issuer is not None else cfg["expected_issuer"]
    resolved_audience = expected_audience if expected_audience is not None else cfg["expected_audience"]

    if not resolved_secret and not resolved_jwks:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Backend JWT verification is not configured.",
        )

    try:
        header = jwt.get_unverified_header(token)
    except InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed authentication token.",
        ) from exc

    alg = str(header.get("alg") or "")
    decode_options = {"require": ["exp", "sub"]}
    decode_kwargs: Dict[str, Any] = {
        "options": decode_options,
    }
    if resolved_audience:
        decode_kwargs["audience"] = resolved_audience
    if resolved_issuer:
        decode_kwargs["issuer"] = resolved_issuer

    try:
        if alg.startswith("HS"):
            if not resolved_secret:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token signing algorithm is not accepted by this server.",
                )
            claims = jwt.decode(
                token,
                resolved_secret,
                algorithms=["HS256", "HS384", "HS512"],
                **decode_kwargs,
            )
        elif alg in {"RS256", "ES256", "EdDSA"}:
            if not resolved_jwks:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="JWKS verification is not configured for asymmetric tokens.",
                )
            signing_key = _get_jwks_client(resolved_jwks).get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                **decode_kwargs,
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unsupported token signing algorithm.",
            )
    except HTTPException:
        raise
    except InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token could not be verified.",
        ) from exc

    sub = str(claims.get("sub") or "").strip()
    if not sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token is missing subject.",
        )

    return AuthenticatedUser(
        user_id=sub,
        email=claims.get("email"),
        role=str(claims.get("role") or "authenticated"),
        claims=claims,
    )


def require_authenticated_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_supabase_jwt(credentials.credentials)


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> Optional[AuthenticatedUser]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    return verify_supabase_jwt(credentials.credentials)


class SlidingWindowRateLimiter:
    """Lightweight in-memory per-IP sliding-window rate limiter for scan endpoints."""

    def __init__(self, max_requests: int = 30, window_seconds: int = 60) -> None:
        self.max_requests = max(1, max_requests)
        self.window_seconds = max(1, window_seconds)
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, request: Request) -> None:
        client_host = request.client.host if request.client else "unknown"
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            dq = self._hits[client_host]
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= self.max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many receipt scan requests. Please wait a moment and try again.",
                )
            dq.append(now)
