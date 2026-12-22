import base64
import hashlib
import hmac
import secrets


def _hash_password(password: str) -> str:
    iterations = 600_000
    salt = secrets.token_bytes(16)
    password_hash = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, iterations
    )
    encoded_salt = base64.urlsafe_b64encode(salt).decode("ascii")
    encoded_hash = base64.urlsafe_b64encode(password_hash).decode("ascii")
    return f"pbkdf2_sha256${iterations}${encoded_salt}${encoded_hash}"


def _verify_password(password: str, stored_hash: str) -> bool:
    try:
        algorithm, iterations_text, encoded_salt, encoded_hash = stored_hash.split("$")
        iterations = int(iterations_text)
        salt = base64.b64decode(encoded_salt, altchars=b"-_", validate=True)
        expected_hash = base64.b64decode(encoded_hash, altchars=b"-_", validate=True)
    except (ValueError, TypeError):
        return False

    if algorithm != "pbkdf2_sha256" or not 100_000 <= iterations <= 2_000_000:
        return False
    if len(salt) != 16 or len(expected_hash) != hashlib.sha256().digest_size:
        return False

    actual_hash = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, iterations
    )
    return hmac.compare_digest(actual_hash, expected_hash)