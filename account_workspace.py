import os
from pathlib import Path

from account_migration import copy_existing_data, copy_shared_data_to_account
from account_store import AccountStore, validate_storage_username


READY_MARKER = ".examinator-cuenta-lista"
MIGRATION_MARKER = ".examinator-cuenta-migracion"


def _reject_link(path):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return
    attributes = getattr(info, "st_file_attributes", 0)
    if path.is_symlink() or attributes & 0x400:
        raise ValueError(f"No se admiten enlaces en la carpeta de cuenta: {path.name}")


class AccountWorkspace:
    def __init__(self, extractions, old_users):
        self.extractions = Path(extractions).resolve()
        self.old_users = Path(old_users).resolve()

    def _paths(self, username):
        if not isinstance(username, str) or AccountStore._normalize_username(username) != username:
            raise ValueError("El usuario debe estar normalizado.")
        validate_storage_username(username)
        parent = self.extractions / "usuarios"
        target = parent / username
        old = self.old_users / username / "extracciones"
        for path in (parent, target, self.old_users / username, old):
            _reject_link(path)
        if not target.resolve().is_relative_to(self.extractions):
            raise ValueError("La carpeta de cuenta sale de extracciones.")
        if not old.resolve().is_relative_to(self.old_users):
            raise ValueError("La carpeta anterior sale de usuarios.")
        return target, old

    def status(self, username):
        target, old = self._paths(username)
        if target.exists() and not target.is_dir():
            raise ValueError("La carpeta de destino de la cuenta no es un directorio.")
        if old.exists() and not old.is_dir():
            raise ValueError("La ubicación anterior de la cuenta no es un directorio.")
        marker = target / READY_MARKER
        _reject_link(marker)
        if marker.exists() and (not marker.is_file() or marker.read_text(encoding="utf-8") != "1"):
            raise ValueError("El marcador de la cuenta no es válido.")
        return {
            "ready": marker.is_file(),
            "legacyExists": old.is_dir(),
            "targetExists": target.exists(),
        }

    def root(self, username):
        target, _ = self._paths(username)
        if not self.status(username)["ready"]:
            raise ValueError("Prepara la carpeta de esta cuenta en la PC antes de sincronizar.")
        self.validate_tree(target)
        return target

    @staticmethod
    def validate_tree(root):
        def raise_error(error):
            raise error
        for current, dirs, files in os.walk(root, followlinks=False, onerror=raise_error):
            for name in dirs + files:
                _reject_link(Path(current) / name)

    def prepare(self, username):
        target, old = self._paths(username)
        if self.status(username)["ready"]:
            return 0
        marker = target / MIGRATION_MARKER
        _reject_link(marker)
        if target.exists() and not marker.exists() and any(target.iterdir()):
            raise ValueError("La carpeta de destino ya contiene datos que no fueron preparados por Examinator.")
        target.mkdir(parents=True, exist_ok=True)
        marker.touch(exist_ok=True)
        copied = copy_existing_data(old, target) if old.is_dir() else 0
        (target / READY_MARKER).write_text("1", encoding="utf-8")
        marker.unlink()
        return copied

    def copy_shared(self, username):
        self.root(username)
        return copy_shared_data_to_account(self.extractions, username)
