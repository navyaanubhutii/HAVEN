import logging
import os
from typing import Any, Dict, List, Optional

import uvicorn
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

# Load .env configuration (never commits real credentials)
load_dotenv()

from auth import (
    AuthenticatedUser,
    SlidingWindowRateLimiter,
    is_backend_auth_configured,
    require_authenticated_user,
)
from expiry_engine import calculate_item_status, compute_pantry_health, estimate_expiry_info
from insights_engine import calculate_insights_summary
from product_catalog import CATEGORIES, classify_product
from receipt_ocr import get_ocr_status
from recipe_engine import generate_recipe_suggestions
from scan_service import MAX_SCAN_BYTES, process_scan_file

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

app = FastAPI(
    title="HAVEN Vision & Household Intelligence API",
    description="Local-first receipt OCR (Tesseract), deterministic expiry classification, and household intelligence API",
    version="1.1.0",
)

# Tightened CORS configuration — never unrestricted in production
_allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "HAVEN_ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization"],
)

_scan_rate_limiter = SlidingWindowRateLimiter(
    max_requests=int(os.getenv("SCAN_RATE_LIMIT_PER_MIN", "30")),
    window_seconds=60,
)


class StatusRequestModel(BaseModel):
    expiry_date: Optional[str] = None
    expiry_source: Optional[str] = None


class PantryHealthRequestModel(BaseModel):
    items: List[Dict[str, Any]]


@app.get("/")
def read_root():
    return {
        "status": "online",
        "app": "HAVEN — Your home, remembered.",
        "version": "1.2.0",
        "ocr_available": get_ocr_status().get("available", False),
        "auth_configured": is_backend_auth_configured(),
    }


@app.get("/api/auth/me")
def api_auth_me(current_user: AuthenticatedUser = Depends(require_authenticated_user)):
    """Verify Supabase JWT and return authenticated user identity derived from verified claims."""
    return {
        "user_id": current_user.user_id,
        "email": current_user.email,
        "role": current_user.role,
    }


@app.get("/api/health")
def api_health():
    ocr = get_ocr_status()
    return {
        "status": "online",
        "version": "1.1.0",
        "max_scan_bytes": MAX_SCAN_BYTES,
        "supported_formats": ["image/jpeg", "image/png", "image/webp", "text/plain", "text/csv"],
        "categories": CATEGORIES,
        "ocr": ocr,
    }


@app.get("/api/scan/status")
def api_scan_status():
    return {
        "max_scan_bytes": MAX_SCAN_BYTES,
        "supported_formats": ["JPEG", "PNG", "WebP", "TXT", "CSV"],
        "ocr": get_ocr_status(),
    }


@app.post("/api/expiry/calculate")
def api_calculate_expiry(req: StatusRequestModel):
    """Deterministically compute calendar-day expiry status without fabricating invalid dates."""
    return calculate_item_status(req.expiry_date, expiry_source=req.expiry_source)


@app.post("/api/expiry/pantry-health")
def api_pantry_health(req: PantryHealthRequestModel):
    """Compute overall household pantry health percentage."""
    return compute_pantry_health(req.items)


@app.get("/api/expiry/estimate-days")
def api_estimate_days(name: str = "", category: str = "Other", purchase_date: Optional[str] = None):
    """Suggest editable shelf-life days and date based on product name and category."""
    info = estimate_expiry_info(name, category, purchase_date=purchase_date)
    return {
        "name": name,
        "category": category,
        **info,
    }


@app.get("/api/catalog/classify")
def api_classify_product(name: str):
    """Deterministically suggest category and storage location with reasoning."""
    if not name.strip():
        raise HTTPException(status_code=400, detail="Product name is required.")
    return {"name": name.strip(), **classify_product(name)}


@app.post("/api/scan/extract")
async def api_scan_extract(
    request: Request,
    scan_type: str = Form("receipt"),
    rotation: int = Form(0),
    language: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
):
    """Process a grocery receipt (JPEG, PNG, WebP, TXT, CSV) locally with Tesseract OCR."""
    _scan_rate_limiter.check(request)
    result = await process_scan_file(
        file,
        scan_type=scan_type or "receipt",
        rotation=rotation,
        language=language,
    )
    status_code = int(result.pop("http_status", 200))
    return JSONResponse(status_code=status_code, content=result)


@app.post("/api/recipes/suggest")
def api_suggest_recipes(req: PantryHealthRequestModel):
    """Generate rule-based recipes prioritizing items near expiration."""
    recipes = generate_recipe_suggestions(req.items)
    return {"recipes": recipes}


@app.post("/api/insights/summary")
def api_insights_summary(req: PantryHealthRequestModel):
    """Compute food waste analytics from explicitly logged events."""
    insights = calculate_insights_summary(req.items)
    return {"insights": insights}


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
