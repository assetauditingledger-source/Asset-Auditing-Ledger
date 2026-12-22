from fastapi import APIRouter, Depends, HTTPException, Query, Request
from starlette.concurrency import run_in_threadpool

from UTILS.ai_extraction import get_image_text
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


@router.post("/image/extract", dependencies=[Depends(get_current_user)])
async def extract_image(
    request: Request,
    text: str = Query(..., min_length=1, max_length=1000),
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

    requested_text = text.strip()
    if not requested_text:
        raise HTTPException(status_code=422, detail="Extraction text cannot be empty")

    result = await run_in_threadpool(
        get_image_text,
        requested_text,
        bytes(image_data),
        content_type,
    )

    return {
        "requested_text": requested_text,
        "result": result,
    }
