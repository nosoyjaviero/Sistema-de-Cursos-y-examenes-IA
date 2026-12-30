import hashlib
import json
import math
import os
import secrets
import threading
import time
import uuid
from pathlib import Path


def validate_storage_username(username):
    safe = "".join(
        character
        for character in username
        if character.isalnum() or character in "-_."
    )
    reserved = {"con", "prn", "aux", "nul"} | {
        f"{prefix}{number}"
        for prefix in ("com", "lpt")
        for number in range(1, 10)
    }
    if (
        safe != username
        or username.endswith(".")
        or username.split(".", 1)[0].casefold() in reserved
    ):
        raise ValueError("El usuario no es válido como nombre de carpeta.")
    return safe


class AccountStore:
    SESSION_LIFETIME_SECONDS = 30 * 24 * 60 * 60

    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._accounts = {}
        self._sessions = {}
        self._load()

    @staticmethod
    def _hash(password, salt):
        return hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            200_000,
        ).hex()

    def _load(self):
        if not self.path.exists():
            self._save()
            return
        data = json.loads(self.path.read_text(encoding="utf-8"))
        accounts = data.get("accounts")
        if not isinstance(accounts, dict):
            raise ValueError("El archivo de cuentas no es válido.")
        self._accounts = accounts
        sessions = data.get("sessions", {})
        if not isinstance(sessions, dict) or any(
            not isinstance(key, str)
            or not isinstance(session, dict)
            or not isinstance(session.get("username"), str)
            or not isinstance(session.get("expiresAt"), (int, float))
            or not math.isfinite(session["expiresAt"])
            for key, session in sessions.items()
        ):
            raise ValueError("Las sesiones guardadas no son válidas.")
        self._sessions = sessions

    def _save(self):
        temporary = self.path.with_suffix(f"{self.path.suffix}.tmp")
        temporary.write_text(
            json.dumps(
                {"accounts": self._accounts, "sessions": self._sessions},
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        os.replace(temporary, self.path)

    @staticmethod
    def _normalize_username(username):
        normalized = str(username or "").strip()
        if len(normalized) < 3 or len(normalized) > 40:
            raise ValueError("El usuario debe tener entre 3 y 40 caracteres.")
        if any(character.isspace() for character in normalized):
            raise ValueError("El usuario no puede contener espacios.")
        return normalized.lower()

    def register(self, username, password, display_name=""):
        username = self._normalize_username(username)
        password = str(password or "")
        if len(password) < 8:
            raise ValueError("La contraseña debe tener al menos 8 caracteres.")
        with self._lock:
            if username in self._accounts:
                raise ValueError("Ese usuario ya existe.")
            self._validate_storage_username(username)
            salt = secrets.token_hex(16)
            account_id = str(uuid.uuid4())
            self._accounts[username] = {
                "id": account_id,
                "displayName": str(display_name or username).strip()[:80],
                "salt": salt,
                "passwordHash": self._hash(password, salt),
            }
            self._save()
            return account_id

    def set_password_or_create(self, username, password, display_name=""):
        username = self._normalize_username(username)
        password = str(password or "")
        if len(password) < 8:
            raise ValueError("La contraseña debe tener al menos 8 caracteres.")
        with self._lock:
            salt = secrets.token_hex(16)
            password_hash = self._hash(password, salt)
            if username in self._accounts:
                self._accounts[username]["salt"] = salt
                self._accounts[username]["passwordHash"] = password_hash
                if display_name:
                    self._accounts[username]["displayName"] = str(display_name).strip()[:80]
                self._sessions = {
                    token: session
                    for token, session in self._sessions.items()
                    if session.get("username") != username
                }
                self._save()
                return self._accounts[username]["id"]
            self._validate_storage_username(username)
            account_id = str(uuid.uuid4())
            self._accounts[username] = {
                "id": account_id,
                "displayName": str(display_name or username).strip()[:80],
                "salt": salt,
                "passwordHash": password_hash,
            }
            self._save()
            return account_id

    def list_accounts(self):
        with self._lock:
            return [
                {
                    "username": username,
                    "displayName": info.get("displayName", username),
                }
                for username, info in sorted(self._accounts.items())
            ]

    def reset_password(self, username, password):
        username = self._normalize_username(username)
        password = str(password or "")
        if len(password) < 8:
            raise ValueError("La contraseña debe tener al menos 8 caracteres.")
        with self._lock:
            if username not in self._accounts:
                raise KeyError("Ese usuario no existe.")
            salt = secrets.token_hex(16)
            self._accounts[username]["salt"] = salt
            self._accounts[username]["passwordHash"] = self._hash(password, salt)
            self._sessions = {
                token: session
                for token, session in self._sessions.items()
                if session.get("username") != username
            }
            self._save()
            return self._accounts[username]["id"]

    def _validate_storage_username(self, username):
        safe = validate_storage_username(username)
        for existing in self._accounts:
            if existing == username:
                continue
            existing_safe = "".join(
                character
                for character in existing
                if character.isalnum() or character in "-_."
            )
            if existing_safe.casefold() == safe.casefold():
                raise ValueError("El nombre de carpeta de ese usuario ya está en uso.")
        return safe

    def storage_username(self, username):
        username = self._normalize_username(username)
        with self._lock:
            if username not in self._accounts:
                raise ValueError("La cuenta no existe.")
            return self._validate_storage_username(username)

    def login(self, username, password):
        username = self._normalize_username(username)
        password = str(password or "")
        with self._lock:
            account = self._accounts.get(username)
            if not account:
                return None
            candidate = self._hash(password, account["salt"])
            if not secrets.compare_digest(candidate, account["passwordHash"]):
                return None
            token = secrets.token_urlsafe(32)
            token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
            now = time.time()
            self._sessions = {
                key: session
                for key, session in self._sessions.items()
                if isinstance(session, dict) and session.get("expiresAt", 0) > now
            }
            self._sessions[token_hash] = {
                "username": username,
                "expiresAt": now + self.SESSION_LIFETIME_SECONDS,
            }
            self._save()
            return {
                "token": token,
                "username": username,
                "accountId": account["id"],
                "displayName": account["displayName"],
            }

    def logout(self, token):
        with self._lock:
            token_hash = hashlib.sha256(str(token or "").encode("utf-8")).hexdigest()
            if self._sessions.pop(token_hash, None) is not None:
                self._save()

    def username_from_token(self, token):
        with self._lock:
            token_hash = hashlib.sha256(str(token or "").encode("utf-8")).hexdigest()
            session = self._sessions.get(token_hash)
            if not isinstance(session, dict):
                return None
            if session.get("expiresAt", 0) <= time.time():
                del self._sessions[token_hash]
                self._save()
                return None
            username = session.get("username")
            return username if username in self._accounts else None

    def get_account(self, username):
        account = self._accounts.get(self._normalize_username(username))
        if not account:
            return None
        return {
            "id": account["id"],
            "username": self._normalize_username(username),
            "displayName": account["displayName"],
        }
