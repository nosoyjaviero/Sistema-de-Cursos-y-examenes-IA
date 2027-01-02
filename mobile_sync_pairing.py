import hashlib
import json
import os
import secrets
import socket
import threading
import time
import uuid
from pathlib import Path


class PairingLimitError(ValueError):
    pass


class MobilePairingStore:
    def __init__(self, path, request_ttl_seconds=300):
        self.path = Path(path)
        self.request_ttl_seconds = request_ttl_seconds
        self._lock = threading.RLock()
        self._pending = {}
        self._tokens = {}
        self._server_id = ""
        self._load()

    @staticmethod
    def _hash(value):
        return hashlib.sha256(value.encode("utf-8")).hexdigest()

    def _load(self):
        if not self.path.exists():
            self._server_id = str(uuid.uuid4())
            self._save()
            return

        data = json.loads(self.path.read_text(encoding="utf-8"))
        server_id = data.get("serverId")
        tokens = data.get("tokens")
        if not isinstance(server_id, str) or not isinstance(tokens, dict):
            raise ValueError("El archivo de emparejamientos móviles no es válido.")
        # Un archivo copiado de otra PC (Git, respaldo) no debe clonar su identidad:
        # dos servidores con el mismo serverId se ocultan entre sí en la red.
        if data.get("equipo") != socket.gethostname():
            self._server_id = str(uuid.uuid4())
            self._save()
            return
        self._server_id = server_id
        self._tokens = {
            token_hash: str(device_name)
            for token_hash, device_name in tokens.items()
            if isinstance(token_hash, str) and isinstance(device_name, str)
        }

    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary_path = self.path.with_suffix(f"{self.path.suffix}.tmp")
        temporary_path.write_text(
            json.dumps(
                {
                    "serverId": self._server_id,
                    "equipo": socket.gethostname(),
                    "tokens": self._tokens,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        os.replace(temporary_path, self.path)

    @property
    def server_id(self):
        return self._server_id

    def create_request(self, device_name, request_secret):
        if not isinstance(request_secret, str) or len(request_secret) < 32:
            raise ValueError("La solicitud de emparejamiento no es válida.")
        with self._lock:
            self._expire_pending()
            if sum(
                pairing["status"] == "pending"
                for pairing in self._pending.values()
            ) >= 10:
                raise PairingLimitError(
                    "Hay demasiadas solicitudes de emparejamiento pendientes."
                )
            request_id = str(uuid.uuid4())
            self._pending[request_id] = {
                "deviceName": str(device_name or "Dispositivo Android")[:80],
                "secretHash": self._hash(request_secret),
                "createdAt": time.time(),
                "status": "pending",
                "token": None,
            }
            return {"requestId": request_id, "serverId": self._server_id}

    def request_status(self, request_id, request_secret):
        with self._lock:
            self._expire_pending()
            pairing = self._pending.get(request_id)
            if (
                not pairing
                or not isinstance(request_secret, str)
                or not secrets.compare_digest(
                    pairing["secretHash"], self._hash(request_secret)
                )
            ):
                return None
            result = {"status": pairing["status"]}
            if pairing["status"] == "approved":
                pairing["deliveredAt"] = time.time()
                result.update({"token": pairing["token"], "serverId": self._server_id})
            return result

    def pending_requests(self):
        with self._lock:
            self._expire_pending()
            return [
                {
                    "id": request_id,
                    "deviceName": pairing["deviceName"],
                    "createdAt": pairing["createdAt"],
                }
                for request_id, pairing in self._pending.items()
                if pairing["status"] == "pending"
            ]

    def approve(self, request_id):
        with self._lock:
            self._expire_pending()
            pairing = self._pending.get(request_id)
            if not pairing or pairing["status"] != "pending":
                return False
            token = secrets.token_urlsafe(32)
            self._tokens[self._hash(token)] = pairing["deviceName"]
            pairing["status"] = "approved"
            pairing["token"] = token
            self._save()
            return True

    def reject(self, request_id):
        with self._lock:
            self._expire_pending()
            pairing = self._pending.get(request_id)
            if not pairing or pairing["status"] != "pending":
                return False
            pairing["status"] = "rejected"
            return True

    def is_authorized(self, token):
        if not isinstance(token, str) or not token:
            return False
        with self._lock:
            return self._hash(token) in self._tokens

    def _expire_pending(self):
        cutoff = time.time() - self.request_ttl_seconds
        expired = [
            request_id
            for request_id, pairing in self._pending.items()
            if pairing["createdAt"] < cutoff
        ]
        removed_undelivered_token = False
        for request_id in expired:
            pairing = self._pending.pop(request_id)
            if pairing["status"] == "approved" and not pairing.get("deliveredAt"):
                removed_undelivered_token = (
                    self._tokens.pop(self._hash(pairing["token"]), None) is not None
                    or removed_undelivered_token
                )
        if removed_undelivered_token:
            self._save()
