import hashlib
import os
import shutil
import tempfile
from pathlib import Path

from account_store import AccountStore, validate_storage_username


def _digest(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.digest()


def _validate_target(root, relative):
    current = root
    for part in relative.parts:
        current = current / part
        if current.is_symlink() or (hasattr(current, "is_junction") and current.is_junction()):
            raise ValueError(f"El destino contiene un enlace: {relative}")
    if not current.resolve().is_relative_to(root):
        raise ValueError(f"El destino sale de la carpeta de la cuenta: {relative}")
    return current


def _raise_walk_error(error):
    raise error


def copy_existing_data(source_root, target_root):
    return _copy_existing_data(source_root, target_root)


def copy_shared_data_to_account(source_root, username):
    source_root = Path(source_root).resolve(strict=True)
    if not isinstance(username, str) or AccountStore._normalize_username(username) != username:
        raise ValueError("El usuario debe estar normalizado.")
    validate_storage_username(username)
    target_relative = Path("usuarios") / username
    target_root = _validate_target(source_root, target_relative)
    return _copy_existing_data(
        source_root, target_root, excluded_directory=source_root / "usuarios"
    )


def _copy_existing_data(source_root, target_root, excluded_directory=None):
    source_root = Path(source_root).resolve(strict=True)
    target_root = Path(target_root).resolve()
    if source_root == target_root or (
        source_root in target_root.parents and excluded_directory is None
    ):
        raise ValueError("El destino no puede estar dentro de los datos originales.")
    if target_root in source_root.parents:
        raise ValueError("El destino no puede contener los datos originales.")

    directories = []
    files = []
    for current, subdirs, names in os.walk(
        source_root, followlinks=False, onerror=_raise_walk_error
    ):
        current = Path(current)
        for name in subdirs + names:
            path = current / name
            if path.is_symlink() or (hasattr(path, "is_junction") and path.is_junction()):
                raise ValueError(f"No se puede copiar un enlace: {path.relative_to(source_root)}")
        if excluded_directory is not None and current == source_root:
            subdirs[:] = [
                name for name in subdirs if current / name != excluded_directory
            ]
        directories.append(current.relative_to(source_root))
        for name in names:
            source = current / name
            if not source.is_file():
                raise ValueError(f"No se puede copiar el elemento: {source.relative_to(source_root)}")
            relative = source.relative_to(source_root)
            target = _validate_target(target_root, relative)
            if target.exists():
                if not target.is_file() or _digest(source) != _digest(target):
                    raise ValueError(f"Ya existe otro archivo en la cuenta: {relative}")
            else:
                files.append((source, target))

    for relative in directories:
        target = _validate_target(target_root, relative)
        target.mkdir(parents=True, exist_ok=True)

    for source, target in files:
        _validate_target(target_root, target.relative_to(target_root))
        before = source.stat()
        temporary = None
        try:
            with source.open("rb") as reader, tempfile.NamedTemporaryFile(
                dir=target.parent, prefix=".examinator-copy-", delete=False
            ) as writer:
                temporary = Path(writer.name)
                shutil.copyfileobj(reader, writer)
            after = source.stat()
            if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                raise ValueError(f"El archivo cambió durante la copia: {source.name}")
            os.link(temporary, target)
        except FileExistsError as error:
            raise ValueError(f"El archivo apareció durante la copia: {target.name}") from error
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
    return len(files)
