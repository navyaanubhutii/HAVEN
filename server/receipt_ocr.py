"""Local receipt OCR, with bounded image decoding and execution."""
import io

def read_receipt_image(content: bytes) -> str:
    from PIL import Image, ImageOps
    import pytesseract
    with Image.open(io.BytesIO(content)) as image:
        if image.format not in {"JPEG", "PNG", "WEBP"}:
            raise ValueError("Unsupported image format")
        if image.width * image.height > 16_000_000:
            raise ValueError("Image exceeds pixel limit")
        image = ImageOps.exif_transpose(image).convert("L")
        image.thumbnail((2400, 2400))
        image = ImageOps.autocontrast(image)
        return pytesseract.image_to_string(image, lang="eng", config="--psm 6", timeout=15)
