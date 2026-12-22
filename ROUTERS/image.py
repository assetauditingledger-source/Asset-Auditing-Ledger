import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from google.genai.errors import APIError
from starlette.concurrency import run_in_threadpool

from UTILS.ai_extraction import get_asset_image_fields
from UTILS.auth import get_current_user


router = APIRouter()
logger = logging.getLogger(__name__)
MAX_IMAGE_BYTES = 10 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {
    "image/bmp",
    "image/jpeg",
    "image/png",
    "image/tiff",
    "image/webp",
}


@router.post("/image/analyze", dependencies=[Depends(get_current_user)])
async def analyze_image(
    request: Request,
    image_purpose: Literal["device", "imei", "warranty"] = Query(...),
):
    content_type = (
        request.headers.get("content-type", "")
        .split(";", 1)[0]
        .strip()
        .lower()
    )
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=415, detail="Unsupported image type")

    image_data = bytearray()
    async for chunk in request.stream():
        image_data.extend(chunk)
        if len(image_data) > MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=413,
                detail=(
                    "Image must be no larger than "
                    f"{MAX_IMAGE_BYTES // (1024 * 1024)} MB"
                ),
            )

    if not image_data:
        raise HTTPException(status_code=400, detail="Image body is empty")

    try:
        result = await run_in_threadpool(
            get_asset_image_fields,
            bytes(image_data),
            content_type,
            image_purpose,
        )
    except APIError as exc:
        logger.exception("Gemini image analysis request failed")
        message = exc.message or "The AI provider returned no error details."
        raise HTTPException(
            status_code=502,
            detail=f"Gemini image analysis failed (provider error {exc.code}): {message}",
        ) from exc
    except RuntimeError as exc:
        logger.exception("Gemini image analysis could not be completed")
        if str(exc) == "AI_API_KEY must be configured":
            raise HTTPException(
                status_code=503,
                detail="AI image analysis is not configured on the server. Set AI_API_KEY.",
            ) from exc
        raise HTTPException(
            status_code=502,
            detail=f"AI image analysis could not process the response: {exc}",
        ) from exc

    return result
