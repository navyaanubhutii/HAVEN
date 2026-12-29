"""Modular grocery receipt parser optimized for Indian supermarket & quick-commerce formats.

Recognizes common patterns from DMart, Reliance Smart, More, BigBasket, Blinkit,
Zepto, Swiggy Instamart, and independent supermarkets — without claiming universal
compatibility.

Design principles:
  - Never fabricates missing products, prices, dates, or confidence scores.
  - Uses word-boundary checks so valid groceries ('Cashew', 'Cardamom', 'Total Corn Flakes')
    are not falsely excluded as metadata.
  - Separates extracted facts (name, qty, unit, price, merchant, date, total) from
    inferred suggestions (category, storage location, estimated expiry).
"""
from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

from expiry_engine import estimate_expiry_info, parse_iso_date
from product_catalog import classify_product, infer_unit, normalize_product_name

MAX_INPUT_LINES = 250
MAX_EXTRACTED_ITEMS = 60

# Known Indian grocery retailer adapters (pattern, canonical display name, style hint)
_RETAILER_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(?:d\s*[-–]?\s*mart|avenue\s+supermarts)\b", re.IGNORECASE), "DMart"),
    (re.compile(r"\b(?:reliance\s+smart|smart\s+bazaar|smart\s+point|reliance\s+fresh|reliance\s+retail)\b", re.IGNORECASE), "Reliance Smart"),
    (re.compile(r"\b(?:more\s+retail|more\s+megastore|more\s+supermarket|more\s+for\s+you)\b", re.IGNORECASE), "More Supermarket"),
    (re.compile(r"\b(?:big\s*basket|bigbasket|supermarket\s+grocery\s+supplies|bb\s*now)\b", re.IGNORECASE), "BigBasket"),
    (re.compile(r"\b(?:blinkit|grofers|blink\s+commerce)\b", re.IGNORECASE), "Blinkit"),
    (re.compile(r"\b(?:zepto|kiranakart)\b", re.IGNORECASE), "Zepto"),
    (re.compile(r"\b(?:swiggy\s+instamart|instamart|scootsy|bundl\s+technologies)\b", re.IGNORECASE), "Swiggy Instamart"),
]

# Unit normalization map
_UNIT_MAP: Dict[str, str] = {
    "kg": "kg", "kgs": "kg", "kilo": "kg", "kilogram": "kg", "kilograms": "kg",
    "g": "g", "gm": "g", "gms": "g", "gram": "g", "grams": "g",
    "l": "L", "ltr": "L", "ltrs": "L", "litre": "L", "litres": "L", "liter": "L", "liters": "L",
    "ml": "ml", "mls": "ml",
    "pkt": "pack", "pkts": "pack", "pack": "pack", "packs": "pack", "pouch": "pack", "packet": "pack", "packets": "pack",
    "pc": "pcs", "pcs": "pcs", "piece": "pcs", "pieces": "pcs", "no": "pcs", "nos": "pcs", "ea": "pcs", "unit": "pcs", "units": "pcs",
    "btl": "bottle", "bottle": "bottle", "bottles": "bottle",
    "box": "box", "boxes": "box",
    "can": "can", "cans": "can",
    "jar": "jar", "jars": "jar",
    "tin": "tin", "tins": "tin",
    "bag": "bag", "bags": "bag",
    "bunch": "bunch", "bunches": "bunch",
    "doz": "dozen", "dozen": "dozen",
    "tray": "tray", "trays": "tray",
    "sachet": "sachet", "sachets": "sachet",
}

_UNIT_TOKENS = "|".join(sorted(_UNIT_MAP.keys(), key=len, reverse=True))

# Currency detection
_CURRENCY_INR_RE = re.compile(r"(?:₹|\bINR\b|\bRs\.?(?=\s|\d|$)|\bRupees?\b|\bGST(?:IN)?\b|\bCGST\b|\bSGST\b|\bIGST\b|\bFSSAI\b)", re.IGNORECASE)
_CURRENCY_USD_RE = re.compile(r"(?:\$\s*\d|\bUSD\b)", re.IGNORECASE)
_CURRENCY_EUR_RE = re.compile(r"(?:€\s*\d|\bEUR\b)", re.IGNORECASE)
_CURRENCY_GBP_RE = re.compile(r"(?:£\s*\d|\bGBP\b)", re.IGNORECASE)

# Date patterns
_ISO_DATE_RE = re.compile(r"\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b")
_DMY_DATE_RE = re.compile(r"\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b")
_MONTH_NAMES = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
_NAMED_DATE_RE = re.compile(
    r"\b(\d{1,2})\s+(" + "|".join(_MONTH_NAMES.keys()) + r")[.,]?\s+(20\d{2}|\d{2})\b",
    re.IGNORECASE,
)

# Total extraction
_GRAND_TOTAL_RE = re.compile(
    r"\b(?:grand\s+total|net\s+total|net\s+amount|net\s+payable|total\s+payable|amount\s+payable|bill\s+total|order\s+total|total\s+amount|to\s+pay|total\s*\(?\s*(?:inr|rs\.?|₹)?\s*\)?)\b\s*[:=\-]?\s*(?:₹|Rs\.?|INR|\$|€|£)?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)",
    re.IGNORECASE,
)
_SIMPLE_TOTAL_RE = re.compile(
    r"^\s*total(?:\s+rs\.?|\s+inr|\s*₹)?\s*[:=\-]?\s*(?:₹|Rs\.?|INR|\$|€|£)?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)\s*$",
    re.IGNORECASE,
)
_INLINE_TOTAL_RE = re.compile(
    r"^\s*total\s+(?:items?\s*[:=]?\s*\d+\s+)?(?:₹|Rs\.?|INR|\$|€|£)?\s*(\d{1,6}(?:,\d{3})*\.\d{2})\s*$",
    re.IGNORECASE,
)

# Price token at end of line (optional currency prefix)
_PRICE_NUM = r"(?:\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)"
_CURR_PREFIX = r"(?:₹|Rs\.?|INR|\$|€|£)?"

# Strict metadata line rejection (avoids false positives on Cashew, Cardamom, etc.)
_METADATA_LINE_PATTERNS: List[re.Pattern[str]] = [
    re.compile(r"^[\s\-_=*~#.:/|\\+]+$"),  # Separator lines
    re.compile(r"^(?:sub\s*total|subtotal|grand\s+total|net\s+total|net\s+amount|net\s+payable|bill\s+total|order\s+total|total\s+payable|amount\s+payable|total\s+savings?|total\s+discount|total\s+qty|total\s+items?|total\s+gst|total\s+tax|to\s+pay)\b", re.IGNORECASE),
    re.compile(r"^total(?:\s*[:=\-₹]|\s+rs\.?|\s+inr|\s+\d|\s*\(?\s*(?:incl|excl|inr|rs))", re.IGNORECASE),
    re.compile(r"\b(?:gstin|gst\s*no|cin\s*no|pan\s*no|fssai|hsn|sac\s*code|tax\s+invoice|cash\s+memo|retail\s+invoice|e\s*&?\s*o\.?e\.?|terms\s*&\s*conditions|jurisdiction)\b", re.IGNORECASE),
    re.compile(r"\b(?:cgst|sgst|igst|utgst|vat|cess)\b\s*[@:\d%]", re.IGNORECASE),
    re.compile(r"^\s*(?:cgst|sgst|igst|utgst|gst|tax|vat|cess)(?:\s+summary|\s+breakup|\s+amount|\s+@|\s*:|\s*\d)", re.IGNORECASE),
    re.compile(r"\b(?:invoice\s*(?:no|num|#|date)|bill\s*(?:no|num|#|date)|receipt\s*(?:no|num|#)|order\s*(?:no|id|#)|ref\s*(?:no|#)|token\s*(?:no|#)|memo\s*(?:no|#)|txn\s*(?:id|no)|utr\s*(?:no)?|rrn|auth\s*code|terminal\s*id|pos\s*id|counter\s*(?:no|#)?|cashier|operator|clerk|billed\s+by)\b", re.IGNORECASE),
    re.compile(r"\b(?:thank\s+you|thanks\s+for|visit\s+again|please\s+visit|have\s+a\s+nice|welcome\s+to|goods\s+once\s+sold|no\s+exchange|no\s+refund|subject\s+to|computer\s+generated|signature|authorized\s+signatory|customer\s+copy|merchant\s+copy|duplicate\s+copy|original\s+copy)\b", re.IGNORECASE),
    re.compile(r"\b(?:payment\s*(?:mode|method|type|summary)|paid\s+(?:by|via)|tendered|change\s+due|balance\s+due|cash\s+received|cash\s+paid|cash\s*:|card\s*(?:no|num|ending|payment|type)|credit\s+card|debit\s+card|visa|mastercard|rupay|maestro|amex|upi|gpay|google\s+pay|phonepe|paytm|bhim|net\s*banking|wallet|cod|cash\s+on\s+delivery|upi\s+ref)\b", re.IGNORECASE),
    re.compile(r"\b(?:you\s+saved|your\s+savings?|saved\s+today|mrp\s+savings?|total\s+mrp|promo\s+code|coupon|voucher|cashback|round(?:ed|ing)?\s*off|delivery\s+charge|delivery\s+fee|handling\s+charge|handling\s+fee|packaging\s+charge|platform\s+fee|small\s+cart\s+fee|surge\s+fee|bag\s+charge|carry\s+bag\s+fee|tip\s*:|convenience\s+fee|loyalty\s+points?|reward\s+points?)\b", re.IGNORECASE),
    re.compile(r"^(?:less\s*:?\s*)?(?:discount|disc\.?|offer|rebate|savings?)\b", re.IGNORECASE),
    re.compile(r"\b(?:tel(?:ephone)?|ph(?:one)?|mob(?:ile)?|helpline|customer\s+care|call\s+us|toll\s*free|fax|email|e-mail|website|www\.|https?://|@gmail|@yahoo|\.co\.in|\.com\b)", re.IGNORECASE),
    re.compile(r"\b(?:pvt\.?\s*ltd|private\s+limited|limited\s+liability|llp\b|supermarts?\s+ltd|retail\s+ltd|commerce\s+pvt)\b", re.IGNORECASE),
    re.compile(r"\b(?:pin\s*[:\-]?\s*\d{6}|pincode|sector\s*[-–]?\s*\d+|plot\s*(?:no\.?)?\s*\d+|shop\s*(?:no\.?)?\s*\d+|floor|road|street|marg|nagar|colony|layout|extension|main\s+rd|cross\s+rd|highway|near\s+metro|opp\.?|opposite)\b", re.IGNORECASE),
    re.compile(r"\b(?:branch|store\s*(?:no|id|code|#|:)|outlet|gst\s+summary|taxable\s+value|tax\s+rate|rate\s+amt|hsn\s+code|sl\.?\s*no|sr\.?\s*no|s\.?\s*no)\b", re.IGNORECASE),
    re.compile(r"^(?:date|time|dt|date\s*/\s*time)\s*[:=\-]", re.IGNORECASE),
    re.compile(r"^(?:particulars|description|item(?:\s+name)?|product(?:\s+name)?|items?)\s+(?:qty|quantity|mrp|rate|price|amt|amount|net|value|hsn)\b", re.IGNORECASE),
    re.compile(r"^(?:qty|rate|mrp|amt|amount|price|tax|gst|disc|hsn)\b(?:\s+(?:qty|rate|mrp|amt|amount|price|tax|gst|disc|net|val|value|hsn)\b)+", re.IGNORECASE),
    re.compile(r"^\+?\d[\d\s\-()]{8,15}$"),  # Bare phone numbers
    re.compile(r"^\d{6,}$"),  # Bare barcode/order numbers
    re.compile(r"^\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:am|pm)?$", re.IGNORECASE),  # Bare timestamp
    re.compile(r"^\d{1,2}[-/.]\d{1,2}[-/.](?:20\d{2}|\d{2})$"),  # Bare date line
]

# Discount-line detection for receipt metadata accounting
_DISCOUNT_LINE_RE = re.compile(
    r"^(?:less\s*:?\s*)?(?:discount|disc\.?|promo|coupon|cashback|you\s+saved|savings?|instant\s+discount)\b.*?([\-+]?\s*(?:₹|Rs\.?|INR|\$)?\s*\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)",
    re.IGNORECASE,
)

# Standalone multiplication/quantity continuation line (DMart/Reliance style)
_CONTINUATION_QTY_PRICE_RE = re.compile(
    rf"^\s*(\d+(?:\.\d+)?)\s*({_UNIT_TOKENS})?\s*[@xX×*]\s*{_CURR_PREFIX}\s*({_PRICE_NUM})(?:/(?:{_UNIT_TOKENS}))?\s*(?:=|\s)?\s*{_CURR_PREFIX}\s*({_PRICE_NUM})?\s*$",
    re.IGNORECASE,
)

# Explicit inline quantity x unit_price (= total) at the end of an item line
_TRAILING_MULT_RE = re.compile(
    rf"(?:\s+(\d+(?:\.\d+)?)\s*({_UNIT_TOKENS})?\s*[@xX×*]\s*{_CURR_PREFIX}\s*({_PRICE_NUM})(?:/(?:{_UNIT_TOKENS}))?(?:\s*=\s*{_CURR_PREFIX}\s*({_PRICE_NUM})|\s+{_CURR_PREFIX}\s*({_PRICE_NUM}))?)\s*$",
    re.IGNORECASE,
)

# Inline "Name   Qty   Rate   Amount" table row (e.g. "Amul Milk 1L   2   66.00   132.00")
_TABLE_4COL_RE = re.compile(
    rf"^(.+?)\s{{1,}}(\d+(?:\.\d+)?)\s*({_UNIT_TOKENS})?\s+{_CURR_PREFIX}\s*({_PRICE_NUM})\s+{_CURR_PREFIX}\s*({_PRICE_NUM})\s*$",
    re.IGNORECASE,
)

# Inline "Name   MRP   Rate   Amount" or "Name   Qty   Amount"
_TRAILING_TWO_PRICES_RE = re.compile(
    rf"^(.+?)\s+{_CURR_PREFIX}\s*(\d{{1,6}}(?:,\d{{3}})*\.\d{{2}})\s+{_CURR_PREFIX}\s*(\d{{1,6}}(?:,\d{{3}})*\.\d{{2}})\s*$",
    re.IGNORECASE,
)

# Trailing single price (decimal OR currency-marked OR plain integer at end of spaced column)
_TRAILING_PRICE_RE = re.compile(
    rf"^(.+?)\s+(?:(₹|Rs\.?|INR|\$|€|£)\s*)?(\d{{1,6}}(?:,\d{{3}})*(?:\.\d{{1,2}})?)\s*$",
    re.IGNORECASE,
)

# Leading quantity like "2 x Amul Milk", "2x Amul Milk", "1.5 kg Tomatoes"
_LEADING_QTY_RE = re.compile(
    rf"^\s*(?:\d{{1,2}}[.)]\s+)?(\d+(?:\.\d+)?)\s*(?:({_UNIT_TOKENS})\s+|([xX×*])\s*)",
    re.IGNORECASE,
)
_LEADING_SERIAL_RE = re.compile(r"^\s*\d{1,2}[.)]\s+(?=[A-Za-z])")

# Embedded pack size inside name like "Aashirvaad Atta 5kg", "Milk 500 ml", "Dahi 400g"
_EMBEDDED_SIZE_RE = re.compile(
    rf"\b(\d+(?:\.\d+)?)\s*({_UNIT_TOKENS})\b",
    re.IGNORECASE,
)


def _to_float(raw: Optional[str]) -> Optional[float]:
    if not raw:
        return None
    cleaned = raw.replace(",", "").strip()
    try:
        val = float(cleaned)
        return round(val, 2) if val >= 0 else None
    except ValueError:
        return None


def _normalize_unit(raw_unit: Optional[str]) -> Optional[str]:
    if not raw_unit:
        return None
    return _UNIT_MAP.get(raw_unit.strip().lower())


def detect_merchant(lines: List[str]) -> Optional[str]:
    header_sample = "\n".join(lines[:10])
    for pattern, merchant_name in _RETAILER_PATTERNS:
        if pattern.search(header_sample):
            return merchant_name

    # Generic fallback: first clean non-numeric short line in top 3 lines
    for line in lines[:3]:
        cleaned = line.strip(" -_=*#:")
        if 3 <= len(cleaned) <= 45 and re.search(r"[A-Za-z]{3}", cleaned):
            lower = cleaned.lower()
            if any(bad in lower for bad in ("invoice", "receipt", "bill", "gst", "date", "tel", "phone", "address", "cash memo")):
                continue
            if re.search(r"\d+\.\d{2}\s*$", cleaned):
                continue
            return cleaned
    return None


def detect_currency(raw_text: str, merchant: Optional[str] = None) -> Optional[str]:
    if _CURRENCY_INR_RE.search(raw_text):
        return "INR"
    if merchant in {"DMart", "Reliance Smart", "More Supermarket", "BigBasket", "Blinkit", "Zepto", "Swiggy Instamart"}:
        return "INR"
    if _CURRENCY_USD_RE.search(raw_text):
        return "USD"
    if _CURRENCY_EUR_RE.search(raw_text):
        return "EUR"
    if _CURRENCY_GBP_RE.search(raw_text):
        return "GBP"
    return None


def _validate_receipt_date(y: int, m: int, d: int) -> Optional[str]:
    if y < 100:
        y += 2000
    today = date.today()
    if y < 2015 or y > today.year + 1:
        return None
    try:
        parsed = date(y, m, d)
    except ValueError:
        return None
    # Reject dates far in the future (more than 7 days ahead)
    if parsed > today + timedelta(days=7):
        return None
    return parsed.strftime("%Y-%m-%d")


def extract_purchase_date(lines: List[str]) -> Optional[str]:
    # Prefer lines explicitly tagged with Date / Bill Date / Order Date
    prioritized = [l for l in lines[:20] if re.search(r"\b(?:date|dt|billed\s+on|ordered\s+on)\b", l, re.IGNORECASE)]
    search_order = prioritized + lines[:20]
    for line in search_order:
        # Skip expiry/best-before lines when hunting purchase date
        if re.search(r"\b(?:exp|expiry|best\s+before|use\s+by|mfd|pkd)\b", line, re.IGNORECASE):
            continue
        m_iso = _ISO_DATE_RE.search(line)
        if m_iso:
            valid = _validate_receipt_date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
            if valid:
                return valid
        m_named = _NAMED_DATE_RE.search(line)
        if m_named:
            month = _MONTH_NAMES.get(m_named.group(2).lower())
            if month:
                valid = _validate_receipt_date(int(m_named.group(3)), month, int(m_named.group(1)))
                if valid:
                    return valid
        m_dmy = _DMY_DATE_RE.search(line)
        if m_dmy:
            a, b, y = int(m_dmy.group(1)), int(m_dmy.group(2)), int(m_dmy.group(3))
            # Indian receipts predominantly use DD/MM/YYYY
            valid = _validate_receipt_date(y, b, a) or _validate_receipt_date(y, a, b)
            if valid:
                return valid
    return None


def extract_receipt_total(lines: List[str]) -> Optional[float]:
    # Scan from bottom up — final bill total is normally near the bottom
    for line in reversed(lines):
        if re.search(r"\bsub\s*total\b", line, re.IGNORECASE):
            continue
        if re.search(r"\b(?:savings?|saved|discount|qty|items?|gst|cgst|sgst|igst|tax)\b", line, re.IGNORECASE):
            # Allow "Total (Incl. GST)" if grand/net total keyword appears
            if not re.search(r"\b(?:grand\s+total|net\s+total|net\s+payable|amount\s+payable|bill\s+total|to\s+pay)\b", line, re.IGNORECASE):
                continue
        m = _GRAND_TOTAL_RE.search(line)
        if m:
            val = _to_float(m.group(1))
            if val is not None and val > 0:
                return val
        m2 = _SIMPLE_TOTAL_RE.match(line) or _INLINE_TOTAL_RE.match(line)
        if m2:
            val = _to_float(m2.group(1))
            if val is not None and val > 0:
                return val
    return None


def is_metadata_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped or len(stripped) < 3:
        return True
    if any(pat.search(stripped) for pat in _METADATA_LINE_PATTERNS):
        return True
    # Purely numeric / symbol lines
    if not re.search(r"[A-Za-z]{2,}", stripped):
        return True
    # Lines dominated by digits (e.g. phone/GST/order ID strings)
    letters = sum(1 for c in stripped if c.isalpha())
    digits = sum(1 for c in stripped if c.isdigit())
    if letters < 3 or (digits > 12 and letters < 8):
        return True
    # Percentage-only tax breakdown lines like "SGST 2.5% 12.50"
    if re.search(r"\b\d+(?:\.\d+)?%\b", stripped) and re.search(r"\b(?:tax|gst|disc|off)\b", stripped, re.IGNORECASE):
        return True
    return False


def _clean_product_name(raw_name: str) -> str:
    name = raw_name.strip(" -–—:|.,;/*#")
    # Strip trailing HSN codes (4-8 digits inside brackets or after separator)
    name = re.sub(r"\s*\[?\bHSN\s*:?\s*\d{4,8}\]?\s*$", "", name, flags=re.IGNORECASE)
    # Strip trailing lone currency markers or stray symbols
    name = re.sub(r"\s+(?:₹|Rs\.?|INR|MRP|@)\s*$", "", name, flags=re.IGNORECASE)
    name = re.sub(r"\s{2,}", " ", name).strip(" -–—:|.,;/*#")
    return name


def _parse_product_line(
    line: str,
    purchase_date: str,
    ocr_confidence: Optional[float],
    currency: Optional[str],
    next_line_override: Optional[Tuple[Optional[float], Optional[str], Optional[float], Optional[float]]] = None,
) -> Optional[Dict[str, Any]]:
    raw = line.strip()
    if is_metadata_line(raw):
        return None

    quantity: Optional[float] = None
    unit: Optional[str] = None
    unit_price: Optional[float] = None
    total_price: Optional[float] = None
    name_part = raw
    has_explicit_qty = False
    has_explicit_price = False
    parse_notes: List[str] = []

    # Strip leading serial number ("1. ", "2) ")
    name_part = _LEADING_SERIAL_RE.sub("", name_part)

    # 1. Continuation line override (DMart / Reliance two-line format)
    if next_line_override is not None:
        n_qty, n_unit, n_unit_price, n_total = next_line_override
        if n_qty is not None:
            quantity = n_qty
            has_explicit_qty = True
        if n_unit is not None:
            unit = n_unit
        if n_unit_price is not None:
            unit_price = n_unit_price
            has_explicit_price = True
        if n_total is not None:
            total_price = n_total
            has_explicit_price = True
        parse_notes.append("Paired quantity/price from following line")
    else:
        # 2. Trailing multiplication pattern: "Amul Milk 2 x 66.00 = 132.00" or "Tomatoes 1.5 kg @ 40.00/kg 60.00"
        m_mult = _TRAILING_MULT_RE.search(name_part)
        if m_mult:
            q = _to_float(m_mult.group(1))
            u = _normalize_unit(m_mult.group(2))
            up = _to_float(m_mult.group(3))
            tp = _to_float(m_mult.group(4) or m_mult.group(5))
            if q and q > 0 and up is not None:
                quantity = q
                has_explicit_qty = True
                if u:
                    unit = u
                unit_price = up
                total_price = tp if tp is not None else round(q * up, 2)
                has_explicit_price = True
                name_part = name_part[: m_mult.start()].strip()
        else:
            # 3. 4-column table row: "Item Name   2 pcs   40.00   80.00"
            m_4col = _TABLE_4COL_RE.match(name_part)
            if m_4col:
                cand_name = _clean_product_name(m_4col.group(1))
                q = _to_float(m_4col.group(2))
                u = _normalize_unit(m_4col.group(3))
                up = _to_float(m_4col.group(4))
                tp = _to_float(m_4col.group(5))
                if len(cand_name) >= 3 and re.search(r"[A-Za-z]{2,}", cand_name) and q and q > 0 and up is not None and tp is not None:
                    # Distinguish "Qty UnitPrice Total" vs "Qty MRP Total"
                    if abs(q * up - tp) <= max(1.0, tp * 0.05) or u is not None:
                        name_part = cand_name
                        quantity = q
                        has_explicit_qty = True
                        if u:
                            unit = u
                        unit_price = up
                        total_price = tp
                        has_explicit_price = True
                    elif tp <= up:
                        # Likely MRP followed by discounted Selling Total
                        name_part = cand_name
                        quantity = q
                        has_explicit_qty = True
                        if u:
                            unit = u
                        total_price = tp
                        unit_price = round(tp / q, 2) if q > 0 else tp
                        has_explicit_price = True
            # 4. Trailing two decimal prices: "Item Name   70.00   65.00" (MRP, Rate/Amount)
            if not has_explicit_price:
                m_two = _TRAILING_TWO_PRICES_RE.match(name_part)
                if m_two:
                    cand_name = _clean_product_name(m_two.group(1))
                    if len(cand_name) >= 3 and re.search(r"[A-Za-z]{2,}", cand_name):
                        p1 = _to_float(m_two.group(2))
                        p2 = _to_float(m_two.group(3))
                        name_part = cand_name
                        total_price = p2 if p2 is not None else p1
                        has_explicit_price = total_price is not None
                        if p1 is not None and p2 is not None and p2 < p1:
                            parse_notes.append("Used lower trailing amount as final item price")

            # 5. Trailing single price
            if not has_explicit_price:
                m_price = _TRAILING_PRICE_RE.match(name_part)
                if m_price:
                    cand_name = _clean_product_name(m_price.group(1))
                    curr_marker = m_price.group(2)
                    price_str = m_price.group(3)
                    price_val = _to_float(price_str)
                    # Avoid treating trailing pack sizes like "Spinach 250" or bare years as prices
                    is_decimal = "." in price_str
                    spaced_col = bool(re.search(r"\s{2,}" + re.escape(price_str) + r"\s*$", name_part))
                    if (
                        len(cand_name) >= 3
                        and re.search(r"[A-Za-z]{2,}", cand_name)
                        and price_val is not None
                        and price_val > 0
                        and (is_decimal or curr_marker or spaced_col)
                        and not (price_val in (2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027) and not is_decimal and not curr_marker)
                    ):
                        name_part = cand_name
                        total_price = price_val
                        has_explicit_price = True

    # 6. Leading quantity ("2 x Amul Milk", "1.5 kg Tomatoes")
    if not has_explicit_qty:
        m_lead = _LEADING_QTY_RE.match(name_part)
        if m_lead:
            q = _to_float(m_lead.group(1))
            u = _normalize_unit(m_lead.group(2))
            if q and 0 < q <= 500:
                quantity = q
                has_explicit_qty = True
                if u:
                    unit = u
                name_part = name_part[m_lead.end():].strip()

    # Clean final product name
    clean_name = _clean_product_name(name_part)
    # Remove leading HSN/item codes like "10023456 - "
    clean_name = re.sub(r"^\d{4,10}\s*[-–:]?\s*", "", clean_name).strip()
    if len(clean_name) < 3 or not re.search(r"[A-Za-z]{3,}", clean_name):
        return None
    if len(clean_name) > 100:
        clean_name = clean_name[:100].strip()

    # Re-check metadata after stripping leading/trailing numbers
    if is_metadata_line(clean_name):
        return None

    # 7. Infer embedded unit/size if not explicitly parsed as purchase quantity (e.g. "Amul Taaza Milk 500ml")
    if unit is None:
        m_emb = _EMBEDDED_SIZE_RE.search(clean_name)
        if m_emb:
            emb_val = _to_float(m_emb.group(1))
            emb_unit = _normalize_unit(m_emb.group(2))
            if emb_val and emb_unit:
                if not has_explicit_qty:
                    # e.g. "Fresh Hybrid Tomatoes 1kg" -> qty 1.0, unit "kg"
                    # e.g. "Amul Masti Dahi 500g" -> qty 500.0, unit "g"
                    quantity = emb_val
                    unit = emb_unit
                    has_explicit_qty = True
                    parse_notes.append("Quantity/unit extracted from product label text")
                else:
                    # e.g. "2 x Amul Milk 500ml" -> keep qty 2, unit "pack" (don't confuse with 2 ml!)
                    if unit is None:
                        unit = "pack"

    classification = classify_product(clean_name)
    category = classification["category"]

    if quantity is None or quantity <= 0:
        quantity = 1.0
        parse_notes.append("Quantity defaulted to 1 (not shown on line)")
    if unit is None:
        unit = infer_unit(clean_name, category)
        parse_notes.append(f"Unit inferred as '{unit}'")

    if unit_price is None and total_price is not None and quantity > 0:
        if unit in ("g", "ml") and quantity >= 50:
            # For single pack labeled "500g" at ₹40, unit_price is ₹40 per pack, not ₹0.08/g
            unit_price = total_price
        else:
            unit_price = round(total_price / quantity, 2)

    # Honest expiry suggestion (NEVER marked manufacturer_verified from receipt alone!)
    expiry_info = estimate_expiry_info(clean_name, category, purchase_date=purchase_date)

    # Honest, transparent parse confidence level
    if has_explicit_price and has_explicit_qty and category != "Other":
        parse_confidence = "high"
    elif has_explicit_price or (has_explicit_qty and category != "Other"):
        parse_confidence = "medium"
    else:
        parse_confidence = "low"

    if not has_explicit_price:
        parse_notes.append("Price not found on this line")
    if classification["category_source"] == "default_other":
        parse_notes.append("Category could not be inferred automatically")
    if ocr_confidence is not None and ocr_confidence < 0.75:
        parse_notes.append("Low OCR recognition confidence on this line")

    needs_review = (
        parse_confidence != "high"
        or category == "Other"
        or (ocr_confidence is not None and ocr_confidence < 0.75)
        or not has_explicit_price
    )

    return {
        "name": clean_name,
        "normalized_name": normalize_product_name(clean_name),
        "category": category,
        "category_source": classification["category_source"],
        "category_reason": classification["category_reason"],
        "quantity": round(quantity, 3),
        "unit": unit,
        "unit_price": unit_price,
        "total_price": total_price,
        "currency": currency,
        "purchase_date": purchase_date,
        "expiry_date": expiry_info["expiry_date"],
        "expiry_source": expiry_info["expiry_source"],  # Always "estimated"
        "expiry_basis": expiry_info["expiry_basis"],
        "expiry_note": expiry_info["note"],
        "is_estimated_expiry": True,
        "storage_location": classification["storage_location"],
        "storage_source": classification["storage_source"],
        "ocr_confidence": ocr_confidence,  # None for text/CSV uploads; real Tesseract value for images
        "parse_confidence": parse_confidence,
        "parse_notes": parse_notes,
        "needs_review": needs_review,
        "raw_line": raw[:160],
    }


def parse_receipt_text(
    raw_text: str,
    line_confidences: Optional[List[Optional[float]]] = None,
) -> Dict[str, Any]:
    """Parse raw receipt text (from OCR or .txt upload) into structured items + metadata."""
    source_lines = raw_text.splitlines()[:MAX_INPUT_LINES]
    # Keep paired confidence aligned with non-empty lines
    paired: List[Tuple[str, Optional[float]]] = []
    for idx, line in enumerate(source_lines):
        stripped = line.strip()
        if not stripped:
            continue
        conf = line_confidences[idx] if (line_confidences and idx < len(line_confidences)) else None
        paired.append((stripped, conf))

    lines_only = [l for l, _ in paired]
    merchant = detect_merchant(lines_only)
    currency = detect_currency(raw_text, merchant=merchant)
    purchase_date_detected = extract_purchase_date(lines_only)
    effective_purchase_date = purchase_date_detected or str(date.today())
    receipt_total = extract_receipt_total(lines_only)

    items: List[Dict[str, Any]] = []
    discounts_detected: List[float] = []
    skipped_metadata_count = 0

    # Locate top header boundary only if a table header line exists near the top
    start_idx = 0
    for idx, line in enumerate(lines_only[:15]):
        if re.search(r"^(?:particulars|description|item(?:\s+name)?|product(?:\s+name)?)\b", line, re.IGNORECASE) and re.search(r"\b(?:qty|mrp|rate|price|amt|amount)\b", line, re.IGNORECASE):
            start_idx = idx + 1
            break

    i = start_idx
    while i < len(paired) and len(items) < MAX_EXTRACTED_ITEMS:
        line_text, line_conf = paired[i]

        # Capture discount amounts separately without adding as groceries
        m_disc = _DISCOUNT_LINE_RE.match(line_text)
        if m_disc:
            val = _to_float(re.sub(r"[^\d.,]", "", m_disc.group(1)))
            if val and val > 0:
                discounts_detected.append(val)
            skipped_metadata_count += 1
            i += 1
            continue

        # Check if merchant header line appears before items
        if i < 4 and merchant and merchant.lower() in line_text.lower() and not re.search(r"\d+\.\d{2}\s*$", line_text):
            skipped_metadata_count += 1
            i += 1
            continue

        # Skip standalone continuation lines
        if _CONTINUATION_QTY_PRICE_RE.match(line_text):
            skipped_metadata_count += 1
            i += 1
            continue

        # Peek next line for two-line DMart/Reliance style: Name \n 2 x 66.00 = 132.00
        next_override = None
        consumed_next = False
        if i + 1 < len(paired):
            m_next = _CONTINUATION_QTY_PRICE_RE.match(paired[i + 1][0])
            if m_next:
                nq = _to_float(m_next.group(1))
                nu = _normalize_unit(m_next.group(2))
                nup = _to_float(m_next.group(3))
                ntp = _to_float(m_next.group(4))
                if nq and nup is not None:
                    next_override = (nq, nu, nup, ntp if ntp is not None else round(nq * nup, 2))
                    consumed_next = True

        parsed = _parse_product_line(
            line_text,
            purchase_date=effective_purchase_date,
            ocr_confidence=line_conf,
            currency=currency,
            next_line_override=next_override,
        )
        if parsed is None:
            skipped_metadata_count += 1
            i += 1
            continue

        # If next line was paired, fold its OCR confidence in honestly if both present
        if consumed_next:
            next_conf = paired[i + 1][1]
            if line_conf is not None and next_conf is not None:
                parsed["ocr_confidence"] = round((line_conf + next_conf) / 2.0, 3)
            i += 2
        else:
            i += 1

        items.append(parsed)

    warnings: List[str] = []
    if not purchase_date_detected:
        warnings.append("Purchase date was not found on the receipt; defaulted to today for shelf-life estimation.")
    if currency is None:
        warnings.append("Currency was not explicitly detected on the receipt.")
    if receipt_total is not None and items:
        item_sum = round(sum(float(it["total_price"]) for it in items if it.get("total_price") is not None), 2)
        if item_sum > 0 and abs(item_sum - receipt_total) > max(5.0, receipt_total * 0.15):
            warnings.append(
                f"Sum of parsed item prices ({item_sum:.2f}) differs from receipt total ({receipt_total:.2f}). "
                "Check for taxes, discounts, or missed items."
            )

    return {
        "detected_items": items,
        "receipt_meta": {
            "merchant_name": merchant,
            "purchase_date": purchase_date_detected,
            "effective_purchase_date": effective_purchase_date,
            "currency": currency,
            "receipt_total": receipt_total,
            "total_discount_detected": round(sum(discounts_detected), 2) if discounts_detected else None,
            "lines_processed": len(paired),
            "metadata_lines_skipped": skipped_metadata_count,
        },
        "warnings": warnings,
    }


def parse_receipt_csv(raw_text: str) -> Dict[str, Any]:
    """Parse structured CSV receipts; falls back to line-based parsing if headerless."""
    sample = raw_text.lstrip("\ufeff")
    reader = csv.reader(io.StringIO(sample))
    rows = [row for row in reader if any(cell.strip() for cell in row)][:MAX_INPUT_LINES]
    if not rows:
        return parse_receipt_text("")

    header = [c.strip().lower() for c in rows[0]]
    name_aliases = {"name", "item", "item name", "item_name", "product", "product name", "product_name", "description", "particulars"}
    qty_aliases = {"qty", "quantity", "count"}
    unit_aliases = {"unit", "uom", "measure"}
    price_aliases = {"price", "unit_price", "unit price", "rate"}
    total_aliases = {"total", "total_price", "total price", "amount", "line_total"}
    category_aliases = {"category", "dept", "department"}
    date_aliases = {"date", "purchase_date", "purchase date", "order_date"}
    expiry_aliases = {"expiry", "expiry_date", "expiry date", "best_before"}
    currency_aliases = {"currency"}

    def find_col(aliases: set[str]) -> Optional[int]:
        for idx, col in enumerate(header):
            if col in aliases:
                return idx
        return None

    name_col = find_col(name_aliases)
    if name_col is None:
        # Headerless CSV -> treat as receipt lines
        return parse_receipt_text("\n".join("  ".join(r) for r in rows))

    qty_col = find_col(qty_aliases)
    unit_col = find_col(unit_aliases)
    price_col = find_col(price_aliases)
    total_col = find_col(total_aliases)
    cat_col = find_col(category_aliases)
    date_col = find_col(date_aliases)
    exp_col = find_col(expiry_aliases)
    curr_col = find_col(currency_aliases)

    items: List[Dict[str, Any]] = []
    warnings: List[str] = []
    detected_purchase_date: Optional[str] = None
    detected_currency: Optional[str] = detect_currency(sample)

    for row in rows[1 : MAX_EXTRACTED_ITEMS + 1]:
        if name_col >= len(row):
            continue
        name = _clean_product_name(row[name_col])
        if not name or is_metadata_line(name):
            continue

        qty_raw = row[qty_col].strip() if qty_col is not None and qty_col < len(row) else ""
        qty = _to_float(qty_raw) if qty_raw else None
        has_explicit_qty = qty is not None and qty > 0
        if not has_explicit_qty:
            qty = 1.0

        unit_raw = row[unit_col].strip() if unit_col is not None and unit_col < len(row) else ""
        unit = _normalize_unit(unit_raw) if unit_raw else None

        unit_price_raw = row[price_col].strip() if price_col is not None and price_col < len(row) else ""
        total_raw = row[total_col].strip() if total_col is not None and total_col < len(row) else ""
        unit_price = _to_float(re.sub(r"[^\d.,]", "", unit_price_raw)) if unit_price_raw else None
        total_price = _to_float(re.sub(r"[^\d.,]", "", total_raw)) if total_raw else None
        if total_price is None and unit_price is not None:
            total_price = round(unit_price * qty, 2)
        if unit_price is None and total_price is not None and qty > 0:
            unit_price = round(total_price / qty, 2)

        row_date_raw = row[date_col].strip() if date_col is not None and date_col < len(row) else ""
        row_purchase_date = str(date.today())
        if row_date_raw:
            try:
                row_purchase_date = parse_iso_date(row_date_raw).strftime("%Y-%m-%d")
                detected_purchase_date = detected_purchase_date or row_purchase_date
            except ValueError:
                parsed_d = extract_purchase_date([row_date_raw])
                if parsed_d:
                    row_purchase_date = parsed_d
                    detected_purchase_date = detected_purchase_date or parsed_d

        classification = classify_product(name)
        csv_cat = row[cat_col].strip() if cat_col is not None and cat_col < len(row) else ""
        category = csv_cat if csv_cat else classification["category"]
        category_source = "csv_column" if csv_cat else classification["category_source"]
        if unit is None:
            unit = infer_unit(name, category)

        # Respect explicit expiry column from CSV as user_entered (never manufacturer_verified)
        row_exp_raw = row[exp_col].strip() if exp_col is not None and exp_col < len(row) else ""
        expiry_info = estimate_expiry_info(name, category, purchase_date=row_purchase_date)
        expiry_date = expiry_info["expiry_date"]
        expiry_source = expiry_info["expiry_source"]
        expiry_basis = expiry_info["expiry_basis"]
        expiry_note = expiry_info["note"]
        is_estimated_expiry = True
        if row_exp_raw:
            try:
                expiry_date = parse_iso_date(row_exp_raw).strftime("%Y-%m-%d")
                expiry_source = "user_entered"
                expiry_basis = "csv_column"
                expiry_note = "Imported from CSV expiry column. Confirm against package label."
                is_estimated_expiry = False
            except ValueError:
                warnings.append(f"Ignored invalid expiry date '{row_exp_raw}' for '{name}'.")

        row_curr = row[curr_col].strip().upper() if curr_col is not None and curr_col < len(row) else ""
        currency = row_curr or detected_currency
        if row_curr and not detected_currency:
            detected_currency = row_curr

        parse_notes: List[str] = []
        if total_price is None:
            parse_notes.append("Price not provided in CSV")
        if not has_explicit_qty:
            parse_notes.append("Quantity defaulted to 1")
        if category_source == "default_other":
            parse_notes.append("Category could not be inferred automatically")

        parse_confidence = "high" if (has_explicit_qty and total_price is not None) else ("medium" if (has_explicit_qty or total_price is not None) else "low")

        items.append({
            "name": name[:100],
            "normalized_name": normalize_product_name(name),
            "category": category,
            "category_source": category_source,
            "category_reason": "Provided in CSV" if csv_cat else classification["category_reason"],
            "quantity": round(qty, 3),
            "unit": unit,
            "unit_price": unit_price,
            "total_price": total_price,
            "currency": currency,
            "purchase_date": row_purchase_date,
            "expiry_date": expiry_date,
            "expiry_source": expiry_source,
            "expiry_basis": expiry_basis,
            "expiry_note": expiry_note,
            "is_estimated_expiry": is_estimated_expiry,
            "storage_location": classification["storage_location"],
            "storage_source": classification["storage_source"],
            "ocr_confidence": None,
            "parse_confidence": parse_confidence,
            "parse_notes": parse_notes,
            "needs_review": parse_confidence != "high" or category == "Other" or total_price is None,
            "raw_line": ", ".join(row)[:160],
        })

    if not detected_purchase_date:
        warnings.append("Purchase date was not found in the CSV; defaulted to today for shelf-life estimation.")

    total_sum = round(sum(float(it["total_price"]) for it in items if it.get("total_price") is not None), 2)
    return {
        "detected_items": items,
        "receipt_meta": {
            "merchant_name": None,
            "purchase_date": detected_purchase_date,
            "effective_purchase_date": detected_purchase_date or str(date.today()),
            "currency": detected_currency,
            "receipt_total": total_sum if total_sum > 0 else None,
            "total_discount_detected": None,
            "lines_processed": len(rows) - 1,
            "metadata_lines_skipped": 0,
        },
        "warnings": warnings,
    }


def extract_items_from_receipt_text(raw_text: str) -> List[Dict[str, Any]]:
    """Convenience helper returning only the list of structured items."""
    return parse_receipt_text(raw_text)["detected_items"]
