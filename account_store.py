import hashlib
import json
import os
import secrets
import threading
import uuid
from pathlib import Path


class AccountStore:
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

    def _save(self):
        temporary = self.path.with_suffix(f"{self.path.suffix}.tmp")
        temporary.write_text(
            json.dumps(
                {"accounts": self._accounts},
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
            self._sessions[token] = username
            return {
                "token": token,
                "username": username,
                "displayName": account["displayName"],
            }

    def logout(self, token):
        with self._lock:
            self._sessions.pop(str(token or ""), None)

    def username_from_token(self, token):
        with self._lock:
            return self._sessions.get(str(token or ""))

    def get_account(self, username):
        account = self._accounts.get(self._normalize_username(username))
        if not account:
            return None
        return {
            "id": account["id"],
            "username": self._normalize_username(username),
            "displayName": account["displayName"],
        }
