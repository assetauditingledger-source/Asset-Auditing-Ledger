import base64
import binascii
import hashlib
import hmac
import json
import os
import time
from typing import Optional

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from DATABASE.Data_Base_confiq import get_db
from MODEL.Database import user as User


_bearer_scheme = HTTPBearer(auto_error=False)
ACCESS_TOKEN_TTL_SECONDS = 3600


def _jwt_secret() -> bytes:
    secret = os.getenv("JWT_SECRET_KEY")
    if secret is None or len(secret.encode("utf-8")) < 32:
        raise RuntimeError("JWT_SECRET_KEY must contain at least 32 bytes")
    return secret.encode("utf-8")


def _encode_segment(value: dict) -> str:
    encoded = base64.urlsafe_b64encode(
        json.dumps(value, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    return encoded.rstrip(b"=").decode("ascii")


def _decode_segment(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.b64decode(value + padding, altchars=b"-_", validate=True)


def create_access_token(user_id: int) -> str:
    header = _encode_segment({"alg": "HS256", "typ": "JWT"})
    payload = _encode_segment(
        {
            "sub": str(user_id),
            "exp": int(time.time()) + ACCESS_TOKEN_TTL_SECONDS,
        }
    )
    signing_input = f"{header}.{payload}"
    signature = hmac.new(
        _jwt_secret(), signing_input.encode("ascii"), hashlib.sha256
    ).digest()
    encoded_signature = base64.urlsafe_b64encode(signature).rstrip(b"=").decode("ascii")
    return f"{signing_input}.{encoded_signature}"


def decode_access_token(token: str) -> int:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid token")

    try:
        header = json.loads(_decode_segment(parts[0]))
        payload = json.loads(_decode_segment(parts[1]))
        signature = _decode_segment(parts[2])
    except (binascii.Error, UnicodeDecodeError, json.JSONDecodeError, TypeError) as error:
        raise ValueError("Invalid token") from error

    if not isinstance(header, dict) or header.get("alg") != "HS256":
        raise ValueError("Invalid token")
    if not isinstance(payload, dict):
        raise ValueError("Invalid token")

    signing_input = f"{parts[0]}.{parts[1]}"
    expected_signature = hmac.new(
        _jwt_secret(), signing_input.encode("ascii"), hashlib.sha256
    ).digest()
    if not hmac.compare_digest(signature, expected_signature):
        raise ValueError("Invalid token")

    expiration = payload.get("exp")
    subject = payload.get("sub")
    if type(expiration) is not int or expiration <= int(time.time()):
        raise ValueError("Invalid token")
    if not isinstance(subject, str) or not subject.isdecimal():
        raise ValueError("Invalid token")

    user_id = int(subject)
    if user_id <= 0:
        raise ValueError("Invalid token")
    return user_id


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
):
    unauthorized = HTTPException(
        status_code=401,
        detail="Valid bearer token required",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None or credentials.scheme.casefold() != "bearer":
        raise unauthorized

    try:
        user_id = decode_access_token(credentials.credentials)
    except ValueError:
        raise unauthorized

    current_user = db.query(User).filter(User.id == user_id).first()
    if current_user is None:
        raise unauthorized
    return current_user


def is_admin_user(current_user: User) -> bool:
    return (
        current_user.branch is not None
        and current_user.branch.branch_name.strip().casefold() == "admin"
    )


def require_admin(current_user: User = Depends(get_current_user)):
    if not is_admin_user(current_user):
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user
