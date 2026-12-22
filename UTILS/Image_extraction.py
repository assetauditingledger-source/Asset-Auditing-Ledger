from threading import Lock

import cv2
import easyocr

_reader = None
_reader_lock = Lock()


def extract_text(image: bytes) -> str:
    if not image:
        raise ValueError("Image data cannot be empty")

    global _reader
    with _reader_lock:
        if _reader is None:
            _reader = easyocr.Reader(["en"])
        try:
            lines = _reader.readtext(image, detail=0, paragraph=True)
        except cv2.error as error:
            raise ValueError("Image data is invalid or unreadable") from error

    text = "\n".join(lines)
    return text
