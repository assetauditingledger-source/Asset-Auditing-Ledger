from fastapi import APIRouter, Depends, HTTPException, Query, Request
from starlette.concurrency import run_in_threadpool
from typing import Literal

from UTILS.ai_extraction import get_asset_image_fields
from UTILS.auth import get_current_user


router = APIRouter()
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

    result = await run_in_threadpool(
        get_asset_image_fields,
        bytes(image_data),
        content_type,
        image_purpose,
    )

    return result
