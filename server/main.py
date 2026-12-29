import os
import uvicorn
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Dict, Any

from expiry_engine import calculate_item_status, compute_pantry_health, estimate_expiry_days
from scan_service import process_scan_file
from recipe_engine import generate_recipe_suggestions
from insights_engine import calculate_insights_summary

app = FastAPI(
    title="Haven AI Backend Engine",
    description="Home Intelligence, Deterministic Expiry Analysis, Vision OCR, and Recipe Suggestions API",
    version="1.0.0"
)

# CORS Middleware setup
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv("HAVEN_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if origin.strip()],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

class InventoryItemModel(BaseModel):
    name: str
    category: Optional[str] = "Other"
    quantity: Optional[float] = 1.0
    unit: Optional[str] = "pcs"
    expiry_date: str
    purchase_date: Optional[str] = None
    storage_location: Optional[str] = "Pantry"

class StatusRequestModel(BaseModel):
    expiry_date: str

class PantryHealthRequestModel(BaseModel):
    items: List[Dict[str, Any]]

@app.get("/")
def read_root():
    return {
        "status": "online",
        "app": "Haven — AI-Powered Home Intelligence Engine",
        "version": "1.0.0"
    }

@app.post("/api/expiry/calculate")
def api_calculate_expiry(req: StatusRequestModel):
    """
    Deterministically computes days remaining and risk status.
    """
    return calculate_item_status(req.expiry_date)

@app.post("/api/expiry/pantry-health")
def api_pantry_health(req: PantryHealthRequestModel):
    """
    Computes overall household pantry health percentage.
    """
    return compute_pantry_health(req.items)

@app.get("/api/expiry/estimate-days")
def api_estimate_days(name: str, category: str = "Other"):
    """
    Suggests shelf-life in days based on item name and category.
    """
    days = estimate_expiry_days(name, category)
    return {"name": name, "category": category, "estimated_days": days}

@app.post("/api/scan/extract")
async def api_scan_extract(
    scan_type: str = Form("receipt"),
    file: Optional[UploadFile] = File(None)
):
    """
    Processes receipt or product scan image into structured JSON items.
    Accepts multipart image/file upload for future OCR vision integration.
    """
    return await process_scan_file(file, scan_type)

@app.post("/api/recipes/suggest")
def api_suggest_recipes(req: PantryHealthRequestModel):
    """
    Generates recipes prioritizing items near expiration.
    """
    recipes = generate_recipe_suggestions(req.items)
    return {"recipes": recipes}

@app.post("/api/insights/summary")
def api_insights_summary(req: PantryHealthRequestModel):
    """
    Computes food waste analytics, financial savings, and environmental metrics.
    """
    insights = calculate_insights_summary(req.items)
    return {"insights": insights}

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
