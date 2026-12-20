import io
import logging
import re
import sys
import threading
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener
from starlette.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_IMAGE_PIXELS = 32_000_000
MAX_BATCH_FILES = 20
MAX_BATCH_BYTES = 80 * 1024 * 1024
MAX_BATCH_PIXELS = 80_000_000
MAX_PREVIEW_DIMENSION = 1600
SUPPORTED_FORMATS = {"JPEG", "PNG", "WEBP", "HEIF", "HEIC"}
HEAVY_ENDPOINTS = {
    "/api/apply-mask",
    "/api/convert",
    "/api/preview",
    "/api/remove-background",
    "/api/smart-select",
    "/api/upscale",
    "/api/vectorize",
}
_processing_slot = threading.BoundedSemaphore(1)

register_heif_opener()

app = FastAPI(title="PBG Background Remover", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "X-Image-Width", "X-Image-Height"],
)


@app.middleware("http")
async def limit_processing_concurrency(request: Request, call_next):
    if request.method != "POST" or request.url.path not in HEAVY_ENDPOINTS:
        return await call_next(request)
    if not _processing_slot.acquire(blocking=False):
        return JSONResponse(
            status_code=503,
            content={"detail": "PBG verwerkt al een taak. Wacht even en probeer het opnieuw."},
            headers={"Retry-After": "2"},
        )
    try:
        return await call_next(request)
    finally:
        _processing_slot.release()


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


def validate_image(content: bytes, supported_formats: set[str]) -> tuple[str, int, int]:
    try:
        with Image.open(io.BytesIO(content)) as image:
            image_format = image.format
            width, height = image.size
            image.verify()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(status_code=400, detail="Dit bestand is geen geldige afbeelding.")

    if image_format not in supported_formats:
        if supported_formats == {"PNG"}:
            detail = "Gebruik een PNG-afbeelding."
        else:
            detail = "Gebruik een JPEG-, PNG- of WebP-afbeelding."
        raise HTTPException(status_code=415, detail=detail)
    if width * height > MAX_IMAGE_PIXELS:
        max_megapixels = MAX_IMAGE_PIXELS // 1_000_000
        raise HTTPException(
            status_code=413,
            detail=f"Afbeeldingen mogen maximaal {max_megapixels} megapixels zijn.",
        )
    return image_format, width, height


def normalize_image_orientation(content: bytes) -> tuple[bytes, tuple[int, int]]:
    with Image.open(io.BytesIO(content)) as image:
        oriented = ImageOps.exif_transpose(image)
        mode = "RGBA" if "A" in oriented.getbands() or "transparency" in oriented.info else "RGB"
        normalized = oriented.convert(mode)
        size = normalized.size
        output = io.BytesIO()
        normalized.save(output, format="PNG")
    return output.getvalue(), size


def png_download_response(content: bytes, original_filename: str) -> Response:
    original_name = Path(original_filename.replace("\\", "/")).stem
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "-", original_name).strip(".-_") or "afbeelding"
    filename = quote(f"{safe_name}-zonder-achtergrond.png")
    return Response(
        content=content,
        media_type="image/png",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


def download_response(content: bytes, media_type: str, filename: str) -> Response:
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


def safe_download_stem(filename: str) -> str:
    stem = Path(filename.replace("\\", "/")).stem
    return re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip(".-_") or "afbeelding"


def apply_mask(image_content: bytes, mask_content: bytes) -> bytes:
    with Image.open(io.BytesIO(image_content)) as image:
        result = ImageOps.exif_transpose(image).convert("RGBA")
    with Image.open(io.BytesIO(mask_content)) as mask:
        alpha = mask.convert("RGBA").getchannel("A")
    if alpha.size != result.size:
        alpha = alpha.resize(result.size, Image.Resampling.LANCZOS)
    result.putalpha(alpha)
    output = io.BytesIO()
    result.save(output, format="PNG")
    return output.getvalue()


@app.post("/api/remove-background")
async def remove_background_endpoint(file: UploadFile = File(...)) -> Response:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Afbeeldingen mogen maximaal 20 MB zijn.")

    validate_image(content, SUPPORTED_FORMATS)
    normalized_content, expected_size = normalize_image_orientation(content)

    try:
        from app.removal import remove_background

        result = await run_in_threadpool(remove_background, normalized_content)
    except Exception as error:
        logger.exception("Achtergrond verwijderen is mislukt")
        raise HTTPException(
            status_code=500,
            detail="Verwerken is mislukt. Controleer of het model beschikbaar is en bekijk de backendlog.",
        ) from error

    try:
        with Image.open(io.BytesIO(result)) as result_image:
            result_size = result_image.size
            if result_size == (expected_size[1], expected_size[0]) and expected_size[0] != expected_size[1]:
                corrected = result_image.transpose(Image.Transpose.ROTATE_270)
                output = io.BytesIO()
                corrected.save(output, format="PNG")
                result = output.getvalue()
                result_size = corrected.size
                logger.warning("Het model draaide de afbeelding; de uitvoer is naar de invoeroriëntatie teruggedraaid.")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        logger.exception("Het model heeft een ongeldige afbeelding teruggegeven")
        raise HTTPException(status_code=500, detail="Het verwerkte afbeeldingsbestand is ongeldig.") from error
    if result_size != expected_size:
        logger.error("Modeloutput heeft afmetingen %s; verwachtte %s", result_size, expected_size)
        raise HTTPException(
            status_code=500,
            detail="De afmetingen van de verwerkte afbeelding komen niet overeen met het origineel.",
        )

    return png_download_response(result, file.filename or "afbeelding")


@app.post("/api/apply-mask")
async def apply_mask_endpoint(
    file: UploadFile = File(...),
    mask: UploadFile = File(...),
) -> Response:
    image_content = await file.read(MAX_UPLOAD_BYTES + 1)
    mask_content = await mask.read(MAX_UPLOAD_BYTES + 1)
    if len(image_content) > MAX_UPLOAD_BYTES or len(mask_content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Bestanden mogen maximaal 20 MB zijn.")

    validate_image(image_content, SUPPORTED_FORMATS)
    validate_image(mask_content, {"PNG"})

    try:
        result = await run_in_threadpool(apply_mask, image_content, mask_content)
    except Exception as error:
        logger.exception("Aangepast selectiemasker toepassen is mislukt")
        raise HTTPException(
            status_code=500,
            detail="De aangepaste selectie opslaan is mislukt.",
        ) from error

    return png_download_response(result, file.filename or "afbeelding")


@app.post("/api/preview")
async def preview_endpoint(file: UploadFile = File(...)) -> Response:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Afbeeldingen mogen maximaal 20 MB zijn.")
    validate_image(content, SUPPORTED_FORMATS)

    with Image.open(io.BytesIO(content)) as image:
        preview = ImageOps.exif_transpose(image).copy()
    original_width, original_height = preview.size
    preview.thumbnail((MAX_PREVIEW_DIMENSION, MAX_PREVIEW_DIMENSION), Image.Resampling.LANCZOS)
    output = io.BytesIO()
    preview.save(output, format="PNG", optimize=True)
    return Response(
        content=output.getvalue(),
        media_type="image/png",
        headers={
            "X-Image-Width": str(original_width),
            "X-Image-Height": str(original_height),
        },
    )


@app.post("/api/smart-select")
async def smart_select_endpoint(
    file: UploadFile = File(...),
    x: float = Form(...),
    y: float = Form(...),
    width: float = Form(...),
    height: float = Form(...),
) -> Response:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Afbeeldingen mogen maximaal 20 MB zijn.")
    validate_image(content, SUPPORTED_FORMATS)
    if (
        x < 0
        or y < 0
        or width <= 0
        or height <= 0
        or x + width > 1
        or y + height > 1
    ):
        raise HTTPException(status_code=422, detail="Selecteer een geldig kader binnen de afbeelding.")

    normalized_content, _ = normalize_image_orientation(content)
    try:
        from app.selection import select_foreground

        result = await run_in_threadpool(
            select_foreground,
            normalized_content,
            (x, y, width, height),
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except Exception as error:
        logger.exception("Smart-select is mislukt")
        raise HTTPException(status_code=500, detail="Smart-select is mislukt.") from error

    return png_download_response(result, file.filename or "afbeelding")


@app.post("/api/upscale")
async def upscale_endpoint(
    file: UploadFile = File(...),
    print_width_cm: float = Form(...),
    output_format: str = Form("tiff"),
    method: str = Form("lanczos"),
) -> Response:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Afbeeldingen mogen maximaal 20 MB zijn.")
    validate_image(content, SUPPORTED_FORMATS)
    if output_format not in {"tiff", "jpg"}:
        raise HTTPException(status_code=422, detail="Kies TIFF of JPG als rasteruitvoer.")
    if method not in {"lanczos", "ai"}:
        raise HTTPException(status_code=422, detail="Kies Lanczos of AI-upscaling.")

    try:
        from app.upscaling import upscale_image

        result, media_type = await run_in_threadpool(
            upscale_image,
            content,
            print_width_cm,
            output_format,
            method,
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except RuntimeError as error:
        logger.exception("Logo-upscaling is mislukt")
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        logger.exception("Logo-upscaling is mislukt")
        raise HTTPException(status_code=500, detail="Logo-upscaling is mislukt.") from error

    filename = f"{safe_download_stem(file.filename or 'afbeelding')}-300dpi.{output_format}"
    return download_response(result, media_type, filename)


@app.post("/api/vectorize")
async def vectorize_endpoint(
    file: UploadFile = File(...),
    output_format: str = Form(...),
) -> Response:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Afbeeldingen mogen maximaal 20 MB zijn.")
    validate_image(content, SUPPORTED_FORMATS)
    if output_format not in {"svg", "pdf", "eps"}:
        raise HTTPException(status_code=422, detail="Kies SVG, PDF of EPS als vectoruitvoer.")

    try:
        from app.vectorization import vectorize_image

        result, media_type = await run_in_threadpool(vectorize_image, content, output_format)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except Exception as error:
        logger.exception("Afbeelding vectoriseren is mislukt")
        raise HTTPException(status_code=500, detail="Afbeelding vectoriseren is mislukt.") from error

    filename = f"{safe_download_stem(file.filename or 'afbeelding')}-vector.{output_format}"
    return download_response(result, media_type, filename)


@app.post("/api/convert")
async def convert_endpoint(
    files: list[UploadFile] = File(...),
    output_format: str = Form(...),
    pdf_mode: str = Form("combined"),
    grayscale: bool = Form(False),
) -> Response:
    if not files:
        raise HTTPException(status_code=400, detail="Voeg eerst een of meer foto's toe.")
    if len(files) > MAX_BATCH_FILES:
        raise HTTPException(status_code=413, detail=f"Je kunt maximaal {MAX_BATCH_FILES} foto's tegelijk verwerken.")
    if output_format not in {"png", "jpg", "pdf"}:
        raise HTTPException(status_code=422, detail="Kies PNG, JPG of PDF als uitvoerformaat.")
    if pdf_mode not in {"combined", "separate"}:
        raise HTTPException(status_code=422, detail="Kies een geldige PDF-uitvoer.")

    uploads = []
    total_bytes = 0
    total_pixels = 0
    for upload in files:
        content = await upload.read(MAX_UPLOAD_BYTES + 1)
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=f"{upload.filename or 'Afbeelding'} is groter dan 20 MB.")
        total_bytes += len(content)
        if total_bytes > MAX_BATCH_BYTES:
            max_batch_mb = MAX_BATCH_BYTES // (1024 * 1024)
            raise HTTPException(
                status_code=413,
                detail=f"Een batch mag maximaal {max_batch_mb} MB aan foto's bevatten.",
            )
        _, width, height = validate_image(content, SUPPORTED_FORMATS)
        total_pixels += width * height
        if total_pixels > MAX_BATCH_PIXELS:
            max_batch_megapixels = MAX_BATCH_PIXELS // 1_000_000
            raise HTTPException(
                status_code=413,
                detail=f"Een batch mag maximaal {max_batch_megapixels} megapixels bevatten.",
            )
        uploads.append((upload.filename or "afbeelding", content))

    try:
        from app.conversion import convert_batch

        content, media_type, filename = await run_in_threadpool(
            convert_batch,
            uploads,
            output_format,
            pdf_mode,
            grayscale,
        )
    except Exception as error:
        logger.exception("Afbeeldingen converteren is mislukt")
        raise HTTPException(status_code=500, detail="Afbeeldingen converteren is mislukt.") from error
    return download_response(content, media_type, filename)


if getattr(sys, "frozen", False):
    frontend_dist = Path(sys._MEIPASS) / "frontend" / "dist"
else:
    frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"

if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
