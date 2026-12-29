import hashlib
import json
from pathlib import Path, PurePosixPath


SYNC_CATEGORIES = ("examenes", "practicas", "flashcards", "notas")
SYNC_DOCUMENT_EXTENSIONS = {
    ".txt",
    ".md",
    ".json",
    ".html",
    ".htm",
    ".pdf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".odt",
    ".ods",
    ".odp",
    ".rtf",
    ".csv",
    ".zip",
    ".rar",
    ".7z",
    ".mp3",
    ".wav",
    ".mp4",
    ".mov",
    ".webm",
    ".bmp",
    ".ico",
    ".heic",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".svg",
}
SYNC_INTERNAL_DIRECTORIES = {
    "temp",
    "logs",
    "resultados",
    "resultados_examenes",
    "resultados_practicas",
    "examenes_progreso",
    "practicas_progreso",
    "__pycache__",
}
SYNC_INTERNAL_FILES = {"notas.json", "flashcards.json", "practicas.json", "practicasArchivos.json", "examenes.json"}


def is_sync_document_file(value):
    return PurePosixPath(str(value).replace("\\", "/")).suffix.lower() in SYNC_DOCUMENT_EXTENSIONS


def canonical_json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sync_version(value):
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def safe_relative_path(value):
    normalized = str(value or "").replace("\\", "/")
    if not normalized:
        return ""
    path = PurePosixPath(normalized)
    if path == PurePosixPath(".") or path.is_absolute() or any(part in ("", ".", "..") for part in path.parts):
        if normalized:
            raise ValueError("La ruta de sincronización no es válida.")
        return ""
    if any(":" in part for part in path.parts):
        raise ValueError("La ruta de sincronización no es válida.")
    return str(path)


def is_internal_path(value):
    parts = [
        part.lower()
        for part in PurePosixPath(str(value).replace("\\", "/")).parts
        if part not in ("/", "")
    ]
    if parts and parts[0] == "usuarios":
        return True
    return any(part in SYNC_INTERNAL_DIRECTORIES for part in parts)


def is_sync_category_file(value):
    path = PurePosixPath(str(value).replace("\\", "/"))
    name = path.name.lower()
    return (
        name in SYNC_INTERNAL_FILES
        or (name.startswith("examen_") and name.endswith(".json"))
        or (name.startswith("practica_") and name.endswith(".json"))
    )


def sync_entity_key(item, index):
    identifier = item.get("id")
    return str(identifier) if identifier is not None else f"sin-id-{index}"
