from functools import lru_cache
import os

from dotenv import load_dotenv
from google import genai


load_dotenv()



@lru_cache(maxsize=1)
def _get_client():
    api_key = os.getenv("AI_API_KEY")
    if not api_key:
        raise RuntimeError("AI_API_KEY must be configured")
    return genai.Client(api_key=api_key)


def get_text(text: str) -> str:
    if not text.strip():
        raise ValueError("Text to extract cannot be empty")

    response = _get_client().models.generate_content(
        model="gemini-3.8-flash",
        contents=text,
    )
    if not response.text:
        raise RuntimeError("AI extraction returned no text")
    return response.text