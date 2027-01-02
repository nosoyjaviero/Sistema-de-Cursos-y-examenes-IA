"""
API Backend para Examinator Web
"""
from fastapi import FastAPI, UploadFile, File, HTTPException, Form, Request, Query, Header, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pathlib import Path, PurePosixPath
from urllib.parse import unquote
from typing import List, Optional
import base64
import hashlib
import hmac
import ipaddress
import json
import mimetypes
import os
import re
import shutil
import stat
import threading
import tempfile
from datetime import datetime, timedelta
import asyncio
import uuid
import requests
import subprocess
import sys
import io
import zipfile
from pydantic import BaseModel


from autostart import get_autostart_status, set_autostart_enabled
from mobile_sync import (
    SYNC_CATEGORIES,
    is_internal_path,
    is_sync_category_file,
    is_sync_document_file,
    safe_relative_path,
    sync_entity_key,
    sync_version,
)
from mobile_sync_pairing import MobilePairingStore, PairingLimitError
from account_store import AccountStore
from account_workspace import AccountWorkspace
from examinator_discovery import ExaminatorDiscovery, obtener_ip_local_lan
from practica_imagenes import reubicar_imagenes_practica

from examinator import obtener_texto
from generador_dos_pasos import GeneradorDosPasos, PreguntaExamen
from generador_unificado import GeneradorUnificado
from generador_examenes import guardar_examen
from cursos_db import CursosDatabase
from busqueda_web import buscar_y_resumir
from fastapi.staticfiles import StaticFiles
from zeroconf import EventLoopBlocked
from starlette.concurrency import run_in_threadpool
from generacion_bloques import OLLAMA_NUM_CTX, generar_por_bloques
import ia_remota
from ia_remota import url_ollama
import transcripcion

# ============================================================
# CONFIGURACIÓN DE TIMEOUTS PARA GENERACIÓN CON IA
# ============================================================
# Aumenta estos valores si tu PC es lenta o no tiene GPU
# Para PCs sin GPU, la generación puede tomar 10-20 minutos
TIMEOUT_GENERACION_OLLAMA = 3600  # 60 minutos - generación de exámenes/preguntas
TIMEOUT_GENERACION_RAPIDA = 3600  # 60 minutos - generación de flashcards simples
TIMEOUT_EVALUACION = 3600         # 60 minutos - evaluación de respuestas
# ============================================================

app = FastAPI(title="Examinator API", docs_url="/api/docs", openapi_url="/api/openapi.json")
MOBILE_PAIRING_STORE = None
ACCOUNT_STORE = None
MOBILE_DISCOVERY = ExaminatorDiscovery()
app.include_router(transcripcion.crear_router(transcripcion.GestorTranscripciones()))
app.include_router(transcripcion.crear_router_red(url_ollama))
IMAGE_FILE_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".svg",
    ".bmp",
    ".ico",
    ".heic",
    ".avif",
    ".tif",
}

MAX_BACKUP_ZIP_BYTES = 200 * 1024 * 1024        # 200 MB comprimido
MAX_BACKUP_EXTRACTED_BYTES = 500 * 1024 * 1024  # 500 MB descomprimido
MAX_BACKUP_FILES = 10_000
MAX_MANIFEST_BYTES = 1024 * 1024

PATRON_IMAGEN_REFERENCIADA = re.compile(
    r"""(?:/api/imagen/|extracciones/)([^"'<>\n\r?#]*?\.(?:"""
    + "|".join(sorted(e.lstrip(".") for e in IMAGE_FILE_EXTENSIONS))
    + r"""))(?![\w.])""",
    re.IGNORECASE,
)


def _imagenes_referenciadas_faltantes(raiz: Path) -> list[str]:
    """Imágenes citadas por los datos de una carpeta que no existen en ella."""
    referencias: set[str] = set()
    pendientes: list = []
    for archivo in raiz.rglob("*.json"):
        partes = archivo.relative_to(raiz).parts
        # Cada cuenta dentro de la carpeta compartida se revisa por separado.
        if partes[0] == "usuarios" or archivo.is_symlink() or not archivo.is_file():
            continue
        try:
            pendientes.append(json.loads(archivo.read_text(encoding="utf-8-sig")))
        except (OSError, ValueError):
            continue
    while pendientes:
        valor = pendientes.pop()
        if isinstance(valor, dict):
            pendientes.extend(valor.values())
        elif isinstance(valor, list):
            pendientes.extend(valor)
        elif isinstance(valor, str) and not valor.startswith("data:"):
            referencias.update(
                unquote(ruta).replace("\\", "/")
                for ruta in PATRON_IMAGEN_REFERENCIADA.findall(valor)
            )
    return sorted(ruta for ruta in referencias if not (raiz / ruta).is_file())


def _es_superusuario(username: str) -> bool:
    """Devuelve True solo si la cuenta está configurada como superusuario."""
    if not username:
        return False
    # Define la variable de entorno EXAMINATOR_SUPERUSERS="usuario1,usuario2"
    # o cambia "" por tu usuario exacto (ej. "javier").
    configurados = os.environ.get("EXAMINATOR_SUPERUSERS", "").strip()
    superusers = {u.strip().lower() for u in configurados.split(",") if u.strip()}
    superusers.add("admin")
    try:
        storage_name = _account_store().storage_username(username)
    except (ValueError, OSError):
        storage_name = username
    return (
        username.strip().lower() in superusers
        or storage_name.strip().lower() in superusers
    )
def _resolver_raiz_respaldo_usuario(username: str) -> tuple[str, Path]:
    """Resuelve y valida la carpeta propia de una cuenta."""
    base_dir = Path(__file__).resolve().parent
    try:
        safe_username = _account_store().storage_username(username)
        user_root = Path(_account_workspace().root(safe_username)).resolve()
    except (ValueError, OSError) as error:
        raise HTTPException(
            status_code=409,
            detail=f"Prepara tu espacio de trabajo antes de respaldar/importar: {error}",
        ) from error

    datos_dir = (base_dir / "datos_persistentes").resolve()
    users_dir = (datos_dir / "users").resolve()
    if user_root in (base_dir, datos_dir, users_dir):
        raise HTTPException(
            status_code=500,
            detail="Ruta de usuario inválida para respaldo individual.",
        )
    try:
        user_root.relative_to(base_dir)
    except ValueError as error:
        raise HTTPException(
            status_code=500,
            detail="La carpeta del usuario está fuera del directorio del servidor.",
        ) from error

    return safe_username, user_root


def _tiene_symlink_en_ruta(raiz: Path, destino: Path) -> bool:
    actual = destino
    while True:
        if actual.is_symlink():
            return True
        if actual == raiz:
            return False
        if actual.parent == actual:
            return True
        actual = actual.parent






def _mobile_pairings():
    global MOBILE_PAIRING_STORE
    if MOBILE_PAIRING_STORE is None:
        MOBILE_PAIRING_STORE = MobilePairingStore(
            Path("datos_persistentes") / "mobile_sync_pairings.json"
        )
    return MOBILE_PAIRING_STORE


def _account_store():
    global ACCOUNT_STORE
    if ACCOUNT_STORE is None:
        ACCOUNT_STORE = AccountStore(
            Path("datos_persistentes") / "examinator_accounts.json"
        )
    return ACCOUNT_STORE


def _request_is_local(request):
    client = request.client
    if client is None:
        return False
    if client.host == "testclient":
        return True
    try:
        return ipaddress.ip_address(client.host).is_loopback
    except ValueError:
        return False


_inicio_servidor_ia_lock = threading.Lock()
_servidor_ia_pausado = False
_reinicio_android_lock = threading.Lock()
_reinicio_android_solicitado = False


def _exigir_control_local(request: Request):
    if not _request_is_local(request):
        raise HTTPException(status_code=403, detail="Esta acción solo está disponible en la PC del servidor.")
    if request.headers.get("origin") not in {"http://localhost:5173", "http://127.0.0.1:5173"}:
        raise HTTPException(status_code=403, detail="Abre Examinator desde la interfaz local de esta PC.")
    if request.headers.get("x-examinator-control") != "android":
        raise HTTPException(status_code=403, detail="Falta la confirmación de la interfaz local.")


@app.get("/api/android/estado-servidor")
def estado_servidor_android(request: Request):
    _exigir_control_local(request)
    info = MOBILE_DISCOVERY._service_info
    activo = request.url.scheme == "https" and info is not None and info.properties.get(b"scheme") == b"https"
    return {"activo": activo}


@app.post("/api/android/iniciar-servidor")
def iniciar_servidor_android(request: Request):
    global _reinicio_android_solicitado
    _exigir_control_local(request)
    if os.name != "nt":
        raise HTTPException(status_code=503, detail="El iniciador Android está disponible solo en Windows.")
    with _reinicio_android_lock:
        if _reinicio_android_solicitado:
            raise HTTPException(status_code=409, detail="Ya se solicitó el reinicio del servidor.")
        script = Path(__file__).resolve().parent / "iniciar_android.ps1"
        try:
            subprocess.Popen(
                ["powershell.exe", "-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                 str(script), "-ReiniciarPID", str(os.getpid())],
                cwd=str(script.parent),
                creationflags=subprocess.CREATE_NEW_CONSOLE,
            )
        except OSError as error:
            raise HTTPException(status_code=503, detail=f"No se pudo abrir el iniciador: {error}") from error
        _reinicio_android_solicitado = True
    return {"iniciando": True}


def _servidor_ia_disponible():
    try:
        respuesta = requests.get("http://127.0.0.1:11500/api/transcripcion/salud", timeout=1)
        return respuesta.ok and respuesta.json().get("servicio") == "examinator-ia"
    except (requests.RequestException, ValueError):
        return False


@app.get("/api/servidor-ia/estado")
def estado_servidor_ia(request: Request):
    _exigir_control_local(request)
    with _inicio_servidor_ia_lock:
        return {"activo": _servidor_ia_disponible(), "pausado": _servidor_ia_pausado}


@app.get("/api/servidor-ia/conexion")
def obtener_conexion_ia(request: Request):
    _exigir_control_local(request)
    config = ia_remota.cargar_configuracion()
    return {**config, "variable_activa": bool(os.environ.get("EXAMINATOR_IA_URL", "").strip())}


@app.post("/api/servidor-ia/conexion")
def configurar_conexion_ia(request: Request, config: dict):
    _exigir_control_local(request)
    try:
        guardada = ia_remota.guardar_configuracion(config.get("modo"), config.get("url", ""))
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return {**guardada, "variable_activa": bool(os.environ.get("EXAMINATOR_IA_URL", "").strip())}


@app.get("/api/servidor-ia/comprobar-conexion")
def comprobar_conexion_ia(request: Request):
    _exigir_control_local(request)
    url = url_ollama()
    try:
        respuesta = requests.get(f"{url}/api/tags", timeout=5)
        respuesta.raise_for_status()
        modelos = respuesta.json()["models"]
        if not isinstance(modelos, list):
            raise ValueError("Lista de modelos inválida")
    except (requests.RequestException, ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=503, detail=f"No se pudo consultar la IA en {url}: {error}") from error
    return {"url": url, "modelos": len(modelos)}


@app.get("/api/servidor-ia/destino-transcripcion")
def destino_transcripcion():
    url = url_ollama()
    return {"remoto": url != ia_remota.OLLAMA_LOCAL, "url": url}


@app.post("/api/servidor-ia/pausar")
def pausar_servidor_ia(request: Request):
    global _servidor_ia_pausado
    _exigir_control_local(request)
    with _inicio_servidor_ia_lock:
        if _servidor_ia_disponible():
            try:
                respuesta = requests.post(
                    "http://127.0.0.1:11500/api/control/detener",
                    headers={"X-Examinator-Control": "detener-ia"}, timeout=5,
                )
                respuesta.raise_for_status()
            except requests.RequestException as error:
                raise HTTPException(
                    status_code=503,
                    detail="No se pudo detener el servidor de IA. Si se inició con una versión anterior, cierra su ventana y vuelve a iniciarlo.",
                ) from error
            import time
            for _ in range(50):
                if not _servidor_ia_disponible():
                    break
                time.sleep(0.1)
            else:
                raise HTTPException(status_code=503, detail="El servidor de IA no se detuvo.")
        _servidor_ia_pausado = True
        return {"activo": False, "pausado": True}


@app.post("/api/transcripcion/iniciar-servidor")
def iniciar_servidor_transcripcion(request: Request, automatico: bool = False):
    global _servidor_ia_pausado
    if not _request_is_local(request):
        raise HTTPException(status_code=403, detail="El servidor solo se puede iniciar desde esta PC.")

    with _inicio_servidor_ia_lock:
        if automatico and _servidor_ia_pausado:
            return {"pausado": True, "iniciado": False}
        if _servidor_ia_disponible():
            _servidor_ia_pausado = False
            return {"url": "http://localhost:11500", "iniciado": False}
        try:
            import faster_whisper  # noqa: F401
        except ImportError as error:
            raise HTTPException(
                status_code=503,
                detail="Falta Whisper. Ejecuta instalar_transcripcion.bat y reinicia Examinator.",
            ) from error
        ejecutable = Path(sys.executable)
        if os.name == "nt" and ejecutable.name.lower() == "pythonw.exe":
            ejecutable = ejecutable.with_name("python.exe")
        try:
            proceso = subprocess.Popen(
                [str(ejecutable), "-u", str(Path(__file__).resolve().parent / "servidor_ia.py")],
                cwd=str(Path(__file__).resolve().parent),
                creationflags=subprocess.CREATE_NEW_CONSOLE if os.name == "nt" else 0,
            )
        except OSError as error:
            raise HTTPException(status_code=503, detail=f"No se pudo iniciar el servidor: {error}") from error
        import time
        for _ in range(50):
            if _servidor_ia_disponible():
                _servidor_ia_pausado = False
                return {"url": "http://localhost:11500", "iniciado": True}
            if proceso.poll() is not None:
                break
            time.sleep(0.5)
        raise HTTPException(
            status_code=503,
            detail="El servidor LAN no arrancó. Comprueba el puerto 11500 y la ventana del servidor.",
        )


@app.middleware("http")
async def require_pairing_for_lan_requests(request: Request, call_next):
    path = request.url.path
    is_pairing_handshake = (
        path == "/api/mobile-sync/pair/request"
        or path.startswith("/api/mobile-sync/pair/status/")
    )
    if (
        request.method == "OPTIONS"
        or path == "/api/health"
        or is_pairing_handshake
        or path in (
            "/api/accounts/register",
            "/api/accounts/login",
            "/api/backup/bootstrap-import",
            "/api/setup/status",
            "/api/setup/init-admin",
        )
    ):
        return await call_next(request)

    authorization = request.headers.get("authorization", "")
    token = (
        authorization[7:].strip()
        if authorization.lower().startswith("bearer ")
        else ""
    )
    if (
        not token
        and request.method == "GET"
        and (path.startswith("/api/imagen/") or path.startswith("/extracciones/"))
        and PurePosixPath(path).suffix.lower() in IMAGE_FILE_EXTENSIONS
    ):
        token = request.cookies.get("examinator_cuenta_token", "")
    username = _account_store().username_from_token(token) if token else None
    if not username:
        return JSONResponse(
            status_code=401,
            content={"detail": "Inicia sesión con una cuenta para acceder a los datos."},
        )
    permitted = {
        "/api/accounts/logout",
        "/api/accounts/workspace-status",
        "/api/accounts/prepare-workspace",
        "/api/accounts/copy-javier-data",
        "/api/accounts/workspace-data",
        "/api/mobile-sync/snapshot",
        "/api/mobile-sync/apply",
        "/api/mobile-sync/pair/pending",
        "/api/backup/export",
        "/api/backup/import",
    }
    user_root = None
    if path not in permitted and not path.startswith("/api/mobile-sync/pair/pending/"):
        try:
            user_root = _account_workspace().root(username)
        except (ValueError, OSError) as error:
            return JSONResponse(
                status_code=409,
                content={"detail": str(error)},
            )
    user_token = _USUARIO_ACTIVO.set(username)
    root_token = _EXTRACCIONES_USUARIO.set(user_root)
    try:
        return await call_next(request)
    finally:
        _EXTRACCIONES_USUARIO.reset(root_token)
        _USUARIO_ACTIVO.reset(user_token)
# Inicializar gestor de carpetas
try:
    cursos_db = CursosDatabase("extracciones")
except Exception as e:
    print(f"⚠️  Error inicializando base de datos: {e}")
    cursos_db = None

# Configurar CORS para permitir peticiones desde React
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost",
        "https://localhost",
        "capacitor://localhost",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

# 🖼️ Montar archivos estáticos de extracciones para servir imágenes
# Esto permite acceder a imágenes directamente con URLs como /extracciones/carpeta/imagen.png
@app.get("/extracciones/{ruta:path}")
async def servir_extraccion_usuario(ruta: str):
    return await obtener_imagen(ruta)

# Estado global
config_path = Path("config.json")
generador_actual = None
generador_unificado = None  # GeneradorUnificado para GPU/CPU
progreso_generacion = {}  # {session_id: {progreso, mensaje, completado}}


def normalizar_examen_completo(examen: dict) -> dict:
    """
    Normaliza un examen completo después de generarlo y antes de guardarlo.

    Contrato real aplicado:
    1. Rutas (`carpeta_ruta` y `carpeta`): convierte `\\` → `/`.
    2. `preguntas` y `resultados`: normaliza cada elemento con
       `normalizar_pregunta_spaced_repetition`, dejando los tipos en el estándar
       del sistema (`mcq`, `true_false`, `short_answer`, `open_question` y, si
       aparece, `case_study`), respuestas de `true_false` como booleanos,
       opciones de `mcq` sin prefijos (A), B), etc.) y campos SM-2 en español
       (`facilidad`, `intervalo`, `repeticiones`, `ultimaRevision`,
       `proximaRevision`, `estadoRevision`).
    3. `intervalo` del examen raíz: si es numérico, lo redondea a entero (mínimo 1).
    """
    # Normalizar carpeta_ruta y carpeta (Windows → Unix)
    if "carpeta_ruta" in examen and examen["carpeta_ruta"]:
        examen["carpeta_ruta"] = examen["carpeta_ruta"].replace("\\", "/")
    if "carpeta" in examen and examen["carpeta"]:
        examen["carpeta"] = examen["carpeta"].replace("\\", "/")

    # Normalizar preguntas
    if "preguntas" in examen and isinstance(examen["preguntas"], list):
        examen["preguntas"] = [
            normalizar_pregunta_spaced_repetition(p) if isinstance(p, dict) else p
            for p in examen["preguntas"]
        ]

    # Normalizar resultados (si existen)
    if "resultados" in examen and isinstance(examen["resultados"], list):
        examen["resultados"] = [
            normalizar_pregunta_spaced_repetition(r) if isinstance(r, dict) else r
            for r in examen["resultados"]
        ]

    # Asegurar intervalo entero (mínimo 1) en el examen raíz
    intervalo = examen.get("intervalo")
    if isinstance(intervalo, (int, float)) and not isinstance(intervalo, bool):
        examen["intervalo"] = max(1, int(round(intervalo)))

    return examen

def normalizar_pregunta_spaced_repetition(pregunta_dict: dict) -> dict:
    """
    Normaliza una pregunta para incluir todos los campos necesarios para Spaced Repetition.
    
    Correcciones aplicadas:
1. Tipos de pregunta normalizados al estándar del sistema
2. Respuestas de true/false normalizadas
3. Intervalos: decimales → enteros, mínimo 1 día
4. Campos SM-2: asegura todos los campos requeridos
    """
    import math
    import re

    # 🔥 CORRECCIÓN 1: Normalizar tipo de pregunta al ESTÁNDAR
    tipo_mapa = {
        "verdadero-falso": "true_false",
        "verdadero_falso": "true_false",
        "true-false": "true_false",
        "vf": "true_false",
        "multiple": "mcq",
        "opcion_multiple": "mcq",
        "multiple_choice": "mcq",
        "corta": "short_answer",
        "short-answer": "short_answer",
        "desarrollo": "open_question",
        "abierta": "open_question",
        "caso_estudio": "case_study",
        "case-study": "case_study",
    }

    if "tipo" in pregunta_dict:
        tipo_original = pregunta_dict["tipo"]
        if isinstance(tipo_original, str):
            tipo_clave = tipo_original.strip().lower()
            pregunta_dict["tipo"] = tipo_mapa.get(tipo_clave, tipo_clave)

    # 🔥 CORRECCIÓN 2: Normalizar respuestas de true/false
    tipo = pregunta_dict.get("tipo", "")
    if tipo == "true_false":
        resp = pregunta_dict.get("respuesta_correcta", "")
        if isinstance(resp, str):
            resp_lower = resp.lower().strip()
            if resp_lower in ["verdadero", "true", "v", "sí", "si", "1"]:
                pregunta_dict["respuesta_correcta"] = True
            elif resp_lower in ["falso", "false", "f", "no", "0"]:
                pregunta_dict["respuesta_correcta"] = False
        elif isinstance(resp, bool):
            pregunta_dict["respuesta_correcta"] = resp

    # 🔥 CORRECCIÓN 3: Limpiar opciones de MCQ (quitar A), B), etc.)
    if tipo == "mcq" and isinstance(pregunta_dict.get("opciones"), list):
        pregunta_dict["opciones"] = [
            re.sub(r"^\s*[A-Z0-9]+[).]\s*", "", opcion)
            if isinstance(opcion, str)
            else opcion
            for opcion in pregunta_dict["opciones"]
        ]

    # 🔥 CORRECCIÓN 4: Asegurar campos SM-2 e intervalo entero (mínimo 1 día)
    pregunta_dict["facilidad"] = pregunta_dict.get(
        "facilidad", pregunta_dict.get("ease_factor", 2.5)
    )
    intervalo_raw = pregunta_dict.get(
        "intervalo", pregunta_dict.get("interval", 1)
    )
    if isinstance(intervalo_raw, bool) or not isinstance(intervalo_raw, (int, float)):
        try:
            intervalo_num = float(intervalo_raw)
        except (TypeError, ValueError):
            intervalo_num = 1
    else:
        intervalo_num = intervalo_raw
    if not math.isfinite(intervalo_num):
        intervalo_num = 1
    pregunta_dict["intervalo"] = max(1, int(round(intervalo_num)))

    pregunta_dict["repeticiones"] = pregunta_dict.get(
        "repeticiones", pregunta_dict.get("repetitions", 0)
    )
    pregunta_dict["ultimaRevision"] = pregunta_dict.get(
        "ultimaRevision", pregunta_dict.get("last_review")
    )
    pregunta_dict["proximaRevision"] = pregunta_dict.get(
        "proximaRevision", pregunta_dict.get("next_review")
    )
    pregunta_dict["estadoRevision"] = pregunta_dict.get(
        "estadoRevision", pregunta_dict.get("review_state", "nueva")
    )
    for campo_ingles in (
        "ease_factor",
        "interval",
        "repetitions",
        "last_review",
        "next_review",
        "review_state",
    ):
        pregunta_dict.pop(campo_ingles, None)

    return pregunta_dict
def cargar_config():
    """Carga la configuración guardada"""
    if config_path.exists():
        with open(config_path, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {
        "modelo_path": None,
        "ajustes_avanzados": {
            "n_ctx": 4096,
            "temperature": 0.7,
            "max_tokens": 512,
            "top_p": 0.9,
            "repeat_penalty": 1.15,
            "n_gpu_layers": 35
        }
    }


def guardar_config(config: dict):
    """Guarda la configuración"""
    with open(config_path, 'w', encoding='utf-8') as f:
        json.dump(config, f, ensure_ascii=False, indent=2)


# Variable global para saber si Ollama está disponible
OLLAMA_DISPONIBLE = False
MODELOS_OLLAMA_DISPONIBLES = []  # Lista de modelos instalados en Ollama
GPU_DISPONIBLE = False  # Si hay GPU NVIDIA disponible

def detectar_gpu():
    """Detecta si hay GPU NVIDIA disponible"""
    global GPU_DISPONIBLE
    try:
        # Intentar con nvidia-smi
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            capture_output=True, text=True, timeout=5
        )
        if result.returncode == 0 and result.stdout.strip():
            GPU_DISPONIBLE = True
            print(f"✅ GPU detectada: {result.stdout.strip()}")
            return True
    except:
        pass
    
    # Intentar con PyTorch
    try:
        import torch
        if torch.cuda.is_available():
            GPU_DISPONIBLE = True
            gpu_name = torch.cuda.get_device_name(0)
            print(f"✅ GPU detectada (PyTorch): {gpu_name}")
            return True
    except:
        pass
    
    GPU_DISPONIBLE = False
    print("ℹ️ No se detectó GPU - usando CPU")
    return False

def obtener_modelos_ollama():
    """Obtiene la lista de modelos instalados en Ollama"""
    global MODELOS_OLLAMA_DISPONIBLES
    try:
        response = requests.get(f"{url_ollama()}/api/tags", timeout=3)
        if response.status_code == 200:
            data = response.json()
            modelos = [m.get("name", "") for m in data.get("models", [])]
            MODELOS_OLLAMA_DISPONIBLES = modelos
            return modelos
    except:
        pass
    MODELOS_OLLAMA_DISPONIBLES = []
    return []

def obtener_modelo_ollama_activo():
    """
    Obtiene el modelo de Ollama a usar:
    1. Si el modelo configurado existe, usarlo
    2. Si no, usar el primer modelo disponible
    3. Si no hay modelos, retornar None
    """
    config = cargar_config()
    modelo_configurado = config.get("modelo_ollama_activo", "")
    
    # Obtener modelos disponibles
    modelos = obtener_modelos_ollama()
    
    if not modelos:
        print("⚠️ No hay modelos instalados en Ollama")
        return None
    
    # Verificar si el modelo configurado existe
    if modelo_configurado:
        # Buscar match exacto o parcial
        for m in modelos:
            if m == modelo_configurado or m.startswith(modelo_configurado) or modelo_configurado in m:
                return m
        print(f"⚠️ Modelo '{modelo_configurado}' no encontrado")
        print(f"   Modelos disponibles: {', '.join(modelos)}")
    
    # Usar el primer modelo disponible
    primer_modelo = modelos[0]
    print(f"✅ Usando modelo disponible: {primer_modelo}")
    
    # Actualizar config con el modelo real
    config["modelo_ollama_activo"] = primer_modelo
    guardar_config(config)
    
    return primer_modelo

def _capas_gpu_para_motor(usar_ollama, ajustes):
    if GPU_DISPONIBLE or (usar_ollama and url_ollama() != ia_remota.OLLAMA_LOCAL):
        return ajustes.get('n_gpu_layers', 35)
    return 0


def inicializar_modelo():
    """Carga automáticamente el modelo configurado al iniciar el servidor"""
    global generador_actual, OLLAMA_DISPONIBLE, GPU_DISPONIBLE
    try:
        config = cargar_config()
        modelo_path = config.get("modelo_path")
        usar_ollama = config.get("usar_ollama", True)
        
        print(f"\n{'='*60}")
        print(f"🚀 Iniciando Examinator API...")
        print(f"{'='*60}\n")
        
        # Detectar GPU
        detectar_gpu()
        
        # Determinar GPU layers según disponibilidad
        ajustes = config.get("ajustes_avanzados", {})
        gpu_layers = _capas_gpu_para_motor(usar_ollama, ajustes)
        
        # Intentar usar Ollama primero - SOLO si está disponible
        if usar_ollama and OLLAMA_DISPONIBLE:
            # Obtener modelo dinámicamente (el configurado o el primer disponible)
            modelo_ollama = obtener_modelo_ollama_activo()
            
            if modelo_ollama:
                try:
                    generador_actual = GeneradorUnificado(
                        usar_ollama=True,
                        modelo_ollama=modelo_ollama,
                        modelo_path_gguf=modelo_path,
                        n_gpu_layers=gpu_layers
                    )
                    print(f"✅ Ollama cargado" + (" (GPU)" if GPU_DISPONIBLE else " (CPU)"))
                    print(f"🎮 Modelo activo: {modelo_ollama}")
                    print(f"{'='*60}\n")
                    
                    # Guardar el modelo activo en config.json para que el frontend lo reconozca
                    config["modelo_ollama_activo"] = modelo_ollama
                    config["modelo_path"] = modelo_ollama  # Para compatibilidad con frontend
                    config["usar_ollama"] = True
                    config["gpu_activa"] = GPU_DISPONIBLE
                    config["n_gpu_layers"] = gpu_layers
                    guardar_config(config)
                    
                except Exception as e:
                    print(f"⚠️  Error con Ollama: {e}")
                    OLLAMA_DISPONIBLE = False
            else:
                print("⚠️ No hay modelos en Ollama - funcionando sin IA")
                
        elif usar_ollama and not OLLAMA_DISPONIBLE:
            print("⚠️ Ollama no está disponible")
            # Intentar GGUF como fallback
            if modelo_path and Path(modelo_path).exists():
                generador_actual = GeneradorDosPasos(modelo_path=modelo_path, n_gpu_layers=gpu_layers)
                print(f"✅ Usando modelo GGUF alternativo: {modelo_path}")
            else:
                print("💡 El servidor funcionará sin IA generativa")
                print("   Para generar exámenes, instala Ollama desde: https://ollama.com/download\n")
        else:
            # Usar modelo GGUF explícitamente
            if modelo_path and Path(modelo_path).exists():
                generador_actual = GeneradorUnificado(
                    usar_ollama=False,
                    modelo_path_gguf=modelo_path,
                    n_gpu_layers=gpu_layers
                )
                print(f"✅ Modelo GGUF cargado: {modelo_path}")
                print(f"{'='*60}\n")
                
                # Guardar en config
                config["modelo_path"] = modelo_path
                config["usar_ollama"] = False
                guardar_config(config)
            else:
                print("\n⚠️ No hay modelo configurado")
                print("💡 El servidor funcionará sin IA generativa\n")
    except Exception as e:
        print(f"\n❌ Error al cargar modelo inicial: {e}")
        print("💡 El servidor funcionará sin IA generativa\n")


# Función para verificar y arrancar Ollama
def verificar_y_arrancar_ollama():
    """Verifica si Ollama está corriendo y lo arranca si no lo está"""
    global OLLAMA_DISPONIBLE
    import subprocess
    import platform
    import os
    import shutil
    
    url = url_ollama()
    if url != ia_remota.OLLAMA_LOCAL:
        try:
            response = requests.get(f"{url}/api/tags", timeout=5)
            response.raise_for_status()
            OLLAMA_DISPONIBLE = True
            print(f"✅ Servidor de IA disponible: {url}")
            return True
        except requests.RequestException as error:
            print(f"⚠️ No se pudo conectar al servidor de IA {url}: {error}")
            OLLAMA_DISPONIBLE = False
            return False

    try:
        # Verificar si Ollama responde
        response = requests.get("http://localhost:11434/api/tags", timeout=2)
        if response.status_code == 200:
            print("✅ Ollama ya está corriendo")
            OLLAMA_DISPONIBLE = True
            return True
    except:
        print("⚠️ Ollama no está corriendo, intentando iniciar...")
    
    # Buscar el ejecutable de Ollama
    ollama_exe = None
    
    # 1. Verificar si está en PATH
    ollama_in_path = shutil.which("ollama")
    if ollama_in_path:
        ollama_exe = ollama_in_path
    else:
        # 2. Buscar en ubicaciones comunes de Windows
        possible_paths = [
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Ollama", "ollama.exe"),
            os.path.join(os.environ.get("PROGRAMFILES", ""), "Ollama", "ollama.exe"),
            os.path.join(os.environ.get("USERPROFILE", ""), "AppData", "Local", "Programs", "Ollama", "ollama.exe"),
            r"C:\Program Files\Ollama\ollama.exe",
            r"C:\Ollama\ollama.exe",
        ]
        
        for path in possible_paths:
            if path and os.path.exists(path):
                ollama_exe = path
                break
    
    if not ollama_exe:
        print("⚠️ Ollama no encontrado. El servidor funcionará sin IA generativa.")
        print("   Para usar IA, instala Ollama desde: https://ollama.com/download")
        OLLAMA_DISPONIBLE = False
        return False
        
    try:
        print(f"   Usando: {ollama_exe}")
        # Arrancar Ollama en segundo plano
        if platform.system() == "Windows":
            subprocess.Popen(
                [ollama_exe, "serve"],
                creationflags=subprocess.CREATE_NO_WINDOW,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL
            )
        else:
            subprocess.Popen(
                [ollama_exe, "serve"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL
            )
        
        # Esperar a que Ollama arranque
        import time
        for i in range(10):
            time.sleep(1)
            try:
                response = requests.get("http://localhost:11434/api/tags", timeout=1)
                if response.status_code == 200:
                    print("✅ Ollama iniciado correctamente")
                    OLLAMA_DISPONIBLE = True
                    return True
            except:
                continue
        
        print("⚠️ Ollama no pudo iniciarse automáticamente")
        OLLAMA_DISPONIBLE = False
        return False
    except Exception as e:
        print(f"❌ Error al iniciar Ollama: {e}")
        OLLAMA_DISPONIBLE = False
        return False


# Inicializar modelo al arrancar
@app.on_event("startup")
async def startup_event():
    """Se ejecuta cuando arranca el servidor"""
    print("\n" + "="*60)
    print("🚀 INICIANDO EXAMINATOR API SERVER")
    print("="*60)

    try:
        await asyncio.to_thread(
            MOBILE_DISCOVERY.start,
            _mobile_pairings().server_id,
            os.environ.get("EXAMINATOR_DISCOVERY_SCHEME", "http"),
        )
        print("📡 Examinator se anuncia para sincronización automática en la red local.")
    except (EventLoopBlocked, OSError, RuntimeError, ValueError) as error:
        print(
            "⚠️ No se pudo anunciar Examinator en la red local; "
            f"el servidor seguirá disponible para conexión manual: {error!r}"
        )
    
    # Verificar y arrancar Ollama automáticamente
    verificar_y_arrancar_ollama()
    
    # Inicializar modelo
    inicializar_modelo()
    
    print("="*60)
    print("✅ Servidor listo en http://localhost:8000")
    try:
        ip_lan = await asyncio.to_thread(obtener_ip_local_lan)
        print(f"📱 Red local (Android): http://{ip_lan}:8000")
    except OSError:
        print("⚠️ Red local (Android): no se detectó IP de red local")
    print("="*60 + "\n")


@app.on_event("shutdown")
async def shutdown_discovery():
    await asyncio.to_thread(MOBILE_DISCOVERY.stop)


@app.get("/api/prompt-template")
async def obtener_prompt_template():
    """Obtiene el template del prompt predeterminado"""
    from generador_examenes import GeneradorExamenes
    return {
        "template": GeneradorExamenes.obtener_prompt_template()
    }


@app.get("/api/prompt-personalizado")
async def obtener_prompt_personalizado():
    """Obtiene el prompt personalizado guardado"""
    config = cargar_config()
    return {
        "prompt": config.get("prompt_personalizado", "")
    }


@app.post("/api/prompt-personalizado")
async def guardar_prompt_personalizado(datos: dict):
    """Guarda el prompt personalizado"""
    prompt = datos.get("prompt", "")
    config = cargar_config()
    config["prompt_personalizado"] = prompt
    guardar_config(config)
    return {
        "success": True,
        "message": "Prompt guardado exitosamente"
    }


@app.get("/")
async def root():
    return {"message": "Examinator API", "version": "1.0"}


@app.get("/api/modelos")
async def listar_modelos():
    """Lista todos los modelos disponibles con información detallada"""
    modelos_dir = Path("modelos")
    modelos_dir.mkdir(exist_ok=True)
    
    # Información sobre diferentes tipos de modelos
    info_modelos = {
        "3B": {
            "parametros": "3 mil millones",
            "velocidad": "Muy rápida",
            "calidad": "Buena para tareas básicas",
            "ram_necesaria": "4-6 GB",
            "descripcion": "Ideal para respuestas rápidas y preguntas simples. Perfecto para equipos con recursos limitados."
        },
        "7B": {
            "parametros": "7 mil millones",
            "velocidad": "Rápida",
            "calidad": "Excelente balance calidad/velocidad",
            "ram_necesaria": "8-12 GB",
            "descripcion": "Mejor opción para uso general. Genera preguntas más elaboradas manteniendo buena velocidad."
        },
        "13B": {
            "parametros": "13 mil millones",
            "velocidad": "Media",
            "calidad": "Muy buena calidad",
            "ram_necesaria": "16-20 GB",
            "descripcion": "Para exámenes complejos que requieren razonamiento profundo y preguntas más sofisticadas."
        },
        "70B": {
            "parametros": "70 mil millones",
            "velocidad": "Lenta",
            "calidad": "Máxima calidad",
            "ram_necesaria": "32+ GB",
            "descripcion": "Calidad profesional para evaluaciones críticas. Requiere hardware potente."
        }
    }
    
    modelos = []
    for archivo in modelos_dir.glob("*.gguf"):
        tamaño = archivo.stat().st_size / (1024 * 1024 * 1024)  # GB
        nombre = archivo.stem
        
        # Detectar tamaño del modelo
        tamaño_modelo = "3B"
        for key in ["70B", "13B", "7B", "3B"]:
            if key in nombre.upper():
                tamaño_modelo = key
                break
        
        info = info_modelos.get(tamaño_modelo, {
            "parametros": "Desconocido",
            "velocidad": "Variable",
            "calidad": "A evaluar",
            "ram_necesaria": "Variable",
            "descripcion": "Modelo personalizado"
        })
        
        modelos.append({
            "nombre": nombre,
            "ruta": str(archivo),
            "tamaño_gb": round(tamaño, 2),
            "tamaño_modelo": tamaño_modelo,
            **info
        })
    
    return {"modelos": modelos}


@app.get("/api/modelos/disponibles")
async def listar_modelos_disponibles():
    """Lista modelos disponibles para descargar"""
    modelos_disponibles = [
        {
            "id": "llama-3.2-3b",
            "nombre": "Llama 3.2 3B Instruct",
            "archivo": "Llama-3.2-3B-Instruct-Q4_K_M.gguf",
            "url": "https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf",
            "tamaño_gb": 1.88,
            "tamaño_modelo": "3B",
            "parametros": "3 mil millones",
            "velocidad": "Muy rápida",
            "calidad": "Buena para tareas básicas",
            "ram_necesaria": "4-6 GB",
            "descripcion": "Modelo pequeño y rápido, ideal para generar preguntas y evaluar respuestas. Perfecto para equipos con recursos limitados.",
            "recomendado": True,
            "requiere_auth": False
        },
        {
            "id": "llama-3.3-70b",
            "nombre": "Llama 3.3 70B Instruct",
            "archivo": "Llama-3.3-70B-Instruct-Q4_K_M.gguf",
            "url": "https://huggingface.co/bartowski/Llama-3.3-70B-Instruct-GGUF/resolve/main/Llama-3.3-70B-Instruct-Q4_K_M.gguf",
            "tamaño_gb": 40.2,
            "tamaño_modelo": "70B",
            "parametros": "70 mil millones",
            "velocidad": "Lenta",
            "calidad": "Calidad excepcional",
            "ram_necesaria": "48-64 GB",
            "descripcion": "El modelo más avanzado de Meta, liberado en diciembre 2024. Excelente razonamiento y generación de contenido educativo de la más alta calidad.",
            "recomendado": False,
            "requiere_auth": False
        },
        {
            "id": "qwen-2.5-7b",
            "nombre": "Qwen 2.5 7B Instruct",
            "archivo": "qwen2.5-7b-instruct-q4_k_m.gguf",
            "url": "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/main/qwen2.5-7b-instruct-q4_k_m.gguf",
            "tamaño_gb": 4.4,
            "tamaño_modelo": "7B",
            "parametros": "7 mil millones",
            "velocidad": "Rápida",
            "calidad": "Excelente, especialmente multilingüe",
            "ram_necesaria": "8-12 GB",
            "descripcion": "De Alibaba Cloud, septiembre 2024. Excelente en español y múltiples idiomas. Muy bueno para contenido educativo y razonamiento.",
            "recomendado": True,
            "requiere_auth": False
        },
        {
            "id": "mistral-7b-v0.3",
            "nombre": "Mistral 7B Instruct v0.3",
            "archivo": "Mistral-7B-Instruct-v0.3-Q4_K_M.gguf",
            "url": "https://huggingface.co/bartowski/Mistral-7B-Instruct-v0.3-GGUF/resolve/main/Mistral-7B-Instruct-v0.3-Q4_K_M.gguf",
            "tamaño_gb": 4.4,
            "tamaño_modelo": "7B",
            "parametros": "7 mil millones",
            "velocidad": "Rápida",
            "calidad": "Excelente balance",
            "ram_necesaria": "8-12 GB",
            "descripcion": "De Mistral AI, 2024. Modelo europeo con excelente rendimiento general y seguimiento de instrucciones precisas.",
            "recomendado": False,
            "requiere_auth": False
        },
        {
            "id": "phi-3-mini",
            "nombre": "Phi-3 Mini 3.8B Instruct",
            "archivo": "Phi-3-mini-4k-instruct-q4.gguf",
            "url": "https://huggingface.co/microsoft/Phi-3-mini-4k-instruct-gguf/resolve/main/Phi-3-mini-4k-instruct-q4.gguf",
            "tamaño_gb": 2.2,
            "tamaño_modelo": "3.8B",
            "parametros": "3.8 mil millones",
            "velocidad": "Muy rápida",
            "calidad": "Sorprendentemente buena para su tamaño",
            "ram_necesaria": "4-6 GB",
            "descripcion": "De Microsoft, mayo 2024. Modelo pequeño pero muy capaz, entrenado con datos de alta calidad. Ideal para equipos limitados.",
            "recomendado": False,
            "requiere_auth": False
        },
        {
            "id": "gemma-2-9b",
            "nombre": "Gemma 2 9B Instruct",
            "archivo": "gemma-2-9b-it-Q4_K_M.gguf",
            "url": "https://huggingface.co/bartowski/gemma-2-9b-it-GGUF/resolve/main/gemma-2-9b-it-Q4_K_M.gguf",
            "tamaño_gb": 5.4,
            "tamaño_modelo": "9B",
            "parametros": "9 mil millones",
            "velocidad": "Rápida",
            "calidad": "Excelente calidad",
            "ram_necesaria": "10-14 GB",
            "descripcion": "De Google DeepMind, junio 2024. Rendimiento excepcional y seguro. Excelente para tareas educativas complejas.",
            "recomendado": False,
            "requiere_auth": False
        },
        {
            "id": "llama-3.1-8b",
            "nombre": "Llama 3.1 8B Instruct",
            "archivo": "Llama-3.1-8B-Instruct-Q4_K_M.gguf",
            "url": "https://huggingface.co/bartowski/Llama-3.1-8B-Instruct-GGUF/resolve/main/Llama-3.1-8B-Instruct-Q4_K_M.gguf",
            "tamaño_gb": 4.92,
            "tamaño_modelo": "8B",
            "parametros": "8 mil millones",
            "velocidad": "Rápida",
            "calidad": "Excelente balance calidad/velocidad",
            "ram_necesaria": "8-12 GB",
            "descripcion": "De Meta, julio 2024. Modelo equilibrado con buen rendimiento general y capacidad de razonamiento.",
            "recomendado": False,
            "requiere_auth": False
        },
        {
            "id": "qwen-2.5-14b",
            "nombre": "Qwen 2.5 14B Instruct",
            "archivo": "qwen2.5-14b-instruct-q4_k_m.gguf",
            "url": "https://huggingface.co/Qwen/Qwen2.5-14B-Instruct-GGUF/resolve/main/qwen2.5-14b-instruct-q4_k_m.gguf",
            "tamaño_gb": 8.7,
            "tamaño_modelo": "14B",
            "parametros": "14 mil millones",
            "velocidad": "Media",
            "calidad": "Muy alta, excelente en español",
            "ram_necesaria": "16-20 GB",
            "descripcion": "De Alibaba Cloud, septiembre 2024. Versión más potente de Qwen 2.5, sobresaliente en múltiples idiomas y razonamiento complejo.",
            "recomendado": False,
            "requiere_auth": False
        }
    ]
    
    # Verificar cuáles ya están descargados
    modelos_dir = Path("modelos")
    modelos_dir.mkdir(exist_ok=True)
    
    archivos_descargados = {f.name for f in modelos_dir.glob("*.gguf")}
    
    for modelo in modelos_disponibles:
        modelo["descargado"] = modelo["archivo"] in archivos_descargados
    
    return {"modelos": modelos_disponibles}


@app.get("/api/config")
async def obtener_config():
    """Obtiene la configuración actual"""
    config = cargar_config()
    
    # Añadir información del modelo cargado en memoria
    global generador_actual
    if generador_actual:
        if hasattr(generador_actual, 'modelo_ollama') and generador_actual.usar_ollama:
            config["modelo_cargado"] = generador_actual.modelo_ollama
            config["modelo_activo"] = True
            config["tipo_motor"] = "ollama"
            config["usar_ollama"] = True
            # Para Ollama, modelo_path debe ser el modelo de Ollama (para que el frontend lo reconozca)
            config["modelo_path"] = generador_actual.modelo_ollama
            # Para Ollama, gpu_activa depende de n_gpu_layers
            gpu_layers = generador_actual.n_gpu_layers if hasattr(generador_actual, 'n_gpu_layers') else 35
            config["gpu_activa"] = gpu_layers > 0
            print(f"📊 GET /api/config - Ollama detectado:")
            print(f"   usar_ollama={config['usar_ollama']}, gpu_activa={config['gpu_activa']}, n_gpu_layers={gpu_layers}")
            print(f"   modelo_path={config['modelo_path']}, modelo_activo={config['modelo_activo']}")
        elif hasattr(generador_actual, 'modelo_path_gguf') and generador_actual.modelo_path_gguf:
            config["modelo_cargado"] = generador_actual.modelo_path_gguf
            config["modelo_activo"] = True
            config["tipo_motor"] = "gguf"
            config["usar_ollama"] = False
            config["modelo_path"] = generador_actual.modelo_path_gguf
            gpu_layers = generador_actual.n_gpu_layers if hasattr(generador_actual, 'n_gpu_layers') else 0
            config["gpu_activa"] = gpu_layers > 0
        else:
            config["modelo_cargado"] = None
            config["modelo_activo"] = False
            config["tipo_motor"] = None
            config["usar_ollama"] = False
            config["gpu_activa"] = False
    else:
        # No hay generador cargado, pero puede que haya modelo configurado
        # Intentar detectar modelo disponible para primera instalación
        if OLLAMA_DISPONIBLE and MODELOS_OLLAMA_DISPONIBLES:
            # Hay Ollama con modelos disponibles
            modelo_ollama = config.get("modelo_ollama_activo") or MODELOS_OLLAMA_DISPONIBLES[0]
            config["modelo_path"] = modelo_ollama
            config["modelo_activo"] = False  # Aún no cargado pero hay modelo disponible
            config["tipo_motor"] = "ollama"
            config["usar_ollama"] = True
            config["modelo_pendiente"] = modelo_ollama  # Indica que hay modelo por cargar
            print(f"📊 GET /api/config - Modelo Ollama disponible pero no cargado: {modelo_ollama}")
        else:
            config["modelo_cargado"] = None
            config["modelo_activo"] = False
            config["tipo_motor"] = None
            config["usar_ollama"] = False
            config["gpu_activa"] = False
    
    return config


@app.post("/api/config")
async def actualizar_config(config: dict):
    """Actualiza la configuración"""
    guardar_config(config)
    
    # Recargar generador con nuevo modelo
    global generador_actual
    if config.get("modelo_path"):
        try:
            # Liberar modelo anterior si existe
            if generador_actual and generador_actual.llm:
                print("🔄 Liberando modelo anterior...")
                del generador_actual.llm
                generador_actual.llm = None
                del generador_actual
                generador_actual = None
                
                # Forzar garbage collection
                import gc
                gc.collect()
                print("✅ Modelo anterior liberado")
            
            # Cargar nuevo modelo
            print(f"🔄 Cargando nuevo modelo: {config['modelo_path']}")
            generador_actual = GeneradorDosPasos(modelo_path=config["modelo_path"])
            print("✅ Nuevo modelo cargado exitosamente")
            return {"message": "Configuración actualizada y modelo cargado", "success": True}
        except Exception as e:
            print(f"❌ Error al cargar modelo: {e}")
            return {"message": f"Error al cargar modelo: {str(e)}", "success": False}
    
    return {"message": "Configuración actualizada", "success": True}


@app.get("/api/auto-inicio")
async def obtener_estado_auto_inicio():
    try:
        return get_autostart_status()
    except (OSError, RuntimeError) as error:
        raise HTTPException(status_code=500, detail=str(error)) from error


@app.get("/api/health")
async def health_check():
    return {"status": "ok", "serverId": _mobile_pairings().server_id}


@app.post("/api/accounts/register")
async def register_account(request: Request):
    try:
        payload = await request.json()
        _account_store().register(
            payload.get("username"),
            payload.get("password"),
            payload.get("displayName"),
        )
        return {"ok": True}
    except (ValueError, TypeError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/api/accounts/login")
async def login_account(request: Request, response: Response):
    try:
        payload = await request.json()
        result = _account_store().login(
            payload.get("username"),
            payload.get("password"),
        )
    except (ValueError, TypeError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    if not result:
        raise HTTPException(
            status_code=401,
            detail="Usuario o contraseña incorrectos.",
        )
    is_https = request.url.scheme == "https"
    response.set_cookie(
        key="examinator_cuenta_token",
        value=result["token"],
        max_age=AccountStore.SESSION_LIFETIME_SECONDS,
        httponly=True,
        secure=is_https,
        samesite="none" if is_https else "lax",
        path="/",
    )
    return result


@app.post("/api/accounts/logout")
async def logout_account(request: Request, response: Response):
    authorization = request.headers.get("authorization", "")
    token = (
        authorization[7:].strip()
        if authorization.lower().startswith("bearer ")
        else ""
    )
    _account_store().logout(token)
    is_https = request.url.scheme == "https"
    response.delete_cookie(
        key="examinator_cuenta_token",
        httponly=True,
        secure=is_https,
        samesite="none" if is_https else "lax",
        path="/",
    )
    return {"ok": True}


@app.post("/api/auto-inicio")
async def actualizar_auto_inicio(config: dict):
    enabled = config.get("enabled")
    if not isinstance(enabled, bool):
        raise HTTPException(
            status_code=400,
            detail="El campo 'enabled' debe ser verdadero o falso.",
        )
    try:
        return set_autostart_enabled(enabled)
    except (OSError, RuntimeError) as error:
        raise HTTPException(status_code=500, detail=str(error)) from error


@app.get("/api/diagnostico/ollama")
async def diagnostico_ollama():
    """Verifica el estado de Ollama y devuelve información de diagnóstico"""
    try:
        response = requests.get(f"{url_ollama()}/api/tags", timeout=2)
        if response.status_code == 200:
            modelos = response.json()
            return {
                "estado": "ok",
                "corriendo": True,
                "mensaje": "Ollama está funcionando correctamente",
                "modelos_disponibles": len(modelos.get("models", [])),
                "puerto": 11434
            }
        else:
            return {
                "estado": "error",
                "corriendo": False,
                "mensaje": f"Ollama responde pero con error (código {response.status_code})",
                "puerto": 11434
            }
    except requests.exceptions.ConnectionError:
        return {
            "estado": "error",
            "corriendo": False,
            "mensaje": "Ollama no está corriendo. Usa el botón 'Reparar' para iniciarlo.",
            "puerto": 11434
        }
    except Exception as e:
        return {
            "estado": "error",
            "corriendo": False,
            "mensaje": f"Error al verificar Ollama: {str(e)}",
            "puerto": 11434
        }


@app.post("/api/diagnostico/reparar-ollama")
async def reparar_ollama():
    """Intenta reparar Ollama arrancándolo automáticamente"""
    import subprocess
    import platform
    import time
    
    # Primero verificar si ya está corriendo
    try:
        response = requests.get("http://localhost:11434/api/tags", timeout=2)
        if response.status_code == 200:
            return {
                "success": True,
                "mensaje": "✅ Ollama ya está funcionando correctamente",
                "accion": "ninguna"
            }
    except:
        pass
    
    # Intentar arrancar Ollama
    try:
        print("\n🔧 Intentando reparar Ollama...")
        
        if platform.system() == "Windows":
            subprocess.Popen(
                ["ollama", "serve"],
                creationflags=subprocess.CREATE_NO_WINDOW,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL
            )
        else:
            subprocess.Popen(
                ["ollama", "serve"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL
            )
        
        # Esperar a que Ollama arranque (máximo 15 segundos)
        for i in range(15):
            time.sleep(1)
            try:
                response = requests.get("http://localhost:11434/api/tags", timeout=1)
                if response.status_code == 200:
                    print("✅ Ollama reparado exitosamente")
                    return {
                        "success": True,
                        "mensaje": "✅ Ollama iniciado correctamente. El chatbot ya está disponible.",
                        "accion": "iniciado",
                        "tiempo_arranque": f"{i+1} segundos"
                    }
            except:
                continue
        
        # Si llegamos aquí, no arrancó
        return {
            "success": False,
            "mensaje": "⚠️ Ollama no pudo iniciarse automáticamente. Intenta manualmente: ollama serve",
            "accion": "fallido"
        }
        
    except FileNotFoundError:
        return {
            "success": False,
            "mensaje": "❌ Ollama no está instalado en el sistema. Descárgalo de https://ollama.ai",
            "accion": "no_instalado"
        }
    except Exception as e:
        print(f"❌ Error al reparar Ollama: {e}")
        return {
            "success": False,
            "mensaje": f"❌ Error al iniciar Ollama: {str(e)}",
            "accion": "error"
        }


@app.post("/api/chat")
async def chat_con_modelo(data: dict):
    """Endpoint para chatear con el modelo (soporta Ollama y GGUF con fallback automático)"""
    global generador_actual
    
    mensaje = data.get("mensaje", "").strip()
    if not mensaje:
        raise HTTPException(status_code=400, detail="El mensaje no puede estar vacío")
    
    print(f"\n{'='*70}")
    print(f"💬 CHAT REQUEST RECIBIDA")
    print(f"{'='*70}")
    print(f"📝 Mensaje: {mensaje[:100]}...")
    print(f"🔍 DEBUG - Datos recibidos: {list(data.keys())}")
    print(f"🔍 DEBUG - buscar_web en data: {'buscar_web' in data}")
    if 'buscar_web' in data:
        print(f"🔍 DEBUG - Valor buscar_web: {data['buscar_web']} (tipo: {type(data['buscar_web'])})")
    
    # Verificar si hay modelo cargado
    if generador_actual is None:
        print("❌ generador_actual es None")
        return {"respuesta": "❌ No hay modelo inicializado. Ve a Configuración para seleccionar uno."}
    
    print(f"✅ Generador actual existe")
    print(f"🔧 Tipo configurado: {'Ollama' if generador_actual.usar_ollama else 'GGUF'}")
    
    # Si está configurado para Ollama, intentar usarlo con fallback a GGUF
    usar_ollama_exitoso = False
    if generador_actual.usar_ollama:
        try:
            # Verificar si Ollama está disponible
            url = url_ollama()
            response = requests.get(f"{url}/api/tags", timeout=2)
            if response.status_code == 200:
                usar_ollama_exitoso = True
                print(f"✅ Ollama disponible en {url}")
            else:
                print(f"⚠️ Ollama no responde (status {response.status_code}) - fallback a GGUF")
        except requests.RequestException as e:
            print(f"⚠️ Ollama no disponible ({str(e)}) - fallback a GGUF")
    
    # Si no usa Ollama o falló, verificar GGUF
    if not usar_ollama_exitoso:
        if generador_actual.llm is None:
            return {"respuesta": "❌ La IA configurada no está disponible y no hay modelo GGUF cargado. Comprueba la conexión al servidor de IA en Configuración o inicia Ollama en esta PC."}
        print(f"✅ LLM GGUF cargado correctamente - usando fallback")
    
    try:
        # Obtener ajustes avanzados del frontend
        ajustes = data.get("ajustes", {})
        temperature = ajustes.get("temperature", 0.7)
        max_tokens = ajustes.get("max_tokens", 768)
        
        print(f"\n{'='*60}")
        print(f"💬 Solicitud de chat")
        print(f"⚙️ Temperatura: {temperature} | Max tokens: {max_tokens}")
        print(f"{'='*60}\n")
        
        # Preparar el contexto si existe
        contexto = data.get("contexto", None)
        
        # Obtener buscar_web del data principal o del último mensaje del historial
        buscar_web = data.get("buscar_web", False)
        historial_temp = data.get("historial", [])
        if not buscar_web and historial_temp:
            # Buscar en el último mensaje del usuario
            ultimo_msg = historial_temp[-1] if historial_temp else {}
            if ultimo_msg.get("tipo") == "usuario":
                buscar_web = ultimo_msg.get("busqueda_web", False)
        
        mensaje_completo = mensaje
        system_prompt = "Eres un asistente educativo útil y respondes de manera clara y concisa en español. IMPORTANTE: Mantén el contexto completo de toda la conversación y recuerda toda la información que el usuario te ha compartido previamente."
        
        # Debug: Verificar si se recibió la solicitud de búsqueda web
        print(f"🔍 DEBUG - buscar_web detectado: {buscar_web} (tipo: {type(buscar_web)})")
        
        # Si se solicita búsqueda web
        if buscar_web:
            try:
                print(f"🌐 Realizando búsqueda web para: {mensaje}")
                resultado_busqueda = buscar_y_resumir(mensaje, max_resultados=3)
                
                print(f"📊 Resultado búsqueda - Éxito: {resultado_busqueda.get('exito')}, Num resultados: {len(resultado_busqueda.get('resultados', []))}")
                
                if resultado_busqueda.get('exito', False) and resultado_busqueda.get('resultados'):
                    contexto_web = resultado_busqueda['resumen']
                    system_prompt = """Eres un asistente que SOLO puede usar información de búsquedas web actuales.

⛔ PROHIBICIONES ABSOLUTAS:
- NO uses NINGÚN conocimiento de tu entrenamiento
- NO menciones fechas, eventos o datos que NO estén en los resultados web
- NO hagas suposiciones ni deducciones
- NO completes información faltante con tu conocimiento

✅ INSTRUCCIONES:
- Lee CUIDADOSAMENTE la información de internet proporcionada
- Usa SOLAMENTE lo que aparece en esos resultados
- Si la información no está en los resultados web, di: "Los resultados de búsqueda no contienen esa información específica"
- Cita textualmente lo que encuentres en los resultados web"""
                    
                    mensaje_completo = f"""═══════════════════════════════════════════════════════════
🌐 RESULTADOS DE BÚSQUEDA WEB (actualizados hoy, {data.get('fecha', '24 de noviembre de 2025')}):
═══════════════════════════════════════════════════════════

{contexto_web}

═══════════════════════════════════════════════════════════

❓ PREGUNTA DEL USUARIO: {mensaje}

⚠️ RECORDATORIO CRÍTICO: Responde ÚNICAMENTE usando la información de los resultados web de arriba. NO uses tu base de conocimientos. Si los resultados no tienen la información, dilo claramente."""
                    print(f"✅ Búsqueda web exitosa, contexto web agregado ({len(contexto_web)} caracteres)")
                else:
                    print(f"⚠️ Búsqueda web sin resultados")
                    return {"respuesta": "🌐 No pude encontrar información actualizada en internet sobre ese tema."}
            except Exception as e:
                print(f"❌ Error en búsqueda web: {e}")
                import traceback
                traceback.print_exc()
                return {"respuesta": f"🌐 Error al buscar en internet: {str(e)}"}
        
        # Si hay contexto de archivo
        elif contexto:
            contexto_limitado = contexto[:4000] if len(contexto) > 4000 else contexto
            system_prompt = "Eres un asistente que analiza documentos. Responde basándote ÚNICAMENTE en el contenido del documento proporcionado."
            mensaje_completo = f"""DOCUMENTO:\n\n---\n{contexto_limitado}\n---\n\nPREGUNTA: {mensaje}\n\nResponde usando SOLO la información del documento."""
        
        # Construir historial de mensajes
        historial = data.get("historial", [])
        messages = [{"role": "system", "content": system_prompt}]
        
        print(f"\n{'='*70}")
        print(f"📥 HISTORIAL RECIBIDO DEL FRONTEND")
        print(f"{'='*70}")
        print(f"📊 Total mensajes recibidos: {len(historial)}")
        
        # Agregar historial previo
        if historial:
            # Tomar más mensajes del historial para mejor contexto
            historial_reciente = historial[-30:]  # Últimos 30 mensajes (15 intercambios)
            if buscar_web:
                # NO incluir historial para búsqueda web - solo la pregunta actual
                # Esto evita que el modelo se confunda con conocimiento de conversaciones previas
                historial_reciente = []
                # Bajar temperatura para búsqueda web (más precisa)
                temperature = min(temperature, 0.2)
            elif contexto:
                historial_reciente = historial[-12:]  # 6 intercambios con contexto
            
            print(f"📌 Mensajes a procesar: {len(historial_reciente)} (filtrados de {len(historial)} totales)")
            print(f"\n🔍 CONSTRUYENDO CONTEXTO PARA EL MODELO:")
            print(f"1. [SYSTEM] {system_prompt[:80]}...")
            
            # Procesar TODOS los mensajes del historial
            for i, msg in enumerate(historial_reciente):
                tipo = msg.get('tipo', 'unknown')
                texto = msg.get('texto', '')
                preview = texto[:100] if len(texto) > 100 else texto
                
                if tipo == 'usuario':
                    messages.append({"role": "user", "content": texto})
                    print(f"{len(messages)}. [USER] {preview}...")
                elif tipo == 'asistente':
                    messages.append({"role": "assistant", "content": texto})
                    print(f"{len(messages)}. [ASSISTANT] {preview}...")
            
            # SIEMPRE agregar el mensaje actual (con búsqueda web o contexto si aplica)
            messages.append({"role": "user", "content": mensaje_completo})
            print(f"{len(messages)}. [USER - ACTUAL] {mensaje_completo[:100]}...")
        else:
            # Si no hay historial, agregar mensaje actual
            messages.append({"role": "user", "content": mensaje_completo})
            print(f"{len(messages)}. [USER - ACTUAL] {mensaje_completo[:100]}...")
        
        print(f"\n📨 TOTAL MENSAJES ENVIADOS AL MODELO: {len(messages)}")
        if historial:
            print(f"   └─ 1 system + {len(messages)-1} historial (incluyendo mensaje actual)")
        else:
            print(f"   └─ 1 system + 1 mensaje actual")
        
        if buscar_web:
            print(f"   └─ ⚠️ MODO BÚSQUEDA WEB ACTIVO: Sin historial, solo información fresca de internet")
        
        print(f"{'='*70}\n")
        
        # Generar respuesta usando GeneradorUnificado con fallback
        print(f"🤖 Generando respuesta con temperatura={temperature}, max_tokens={max_tokens}")
        print(f"🔧 Usando {'Ollama' if usar_ollama_exitoso else 'GGUF/GPU (fallback)'}")
        
        if usar_ollama_exitoso:
            # Usar Ollama API de chat con historial completo
            respuesta_texto = generador_actual._generar_ollama_chat(
                messages=messages,
                max_tokens=max_tokens,
                temperature=temperature
            )
            if not respuesta_texto:
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "Ollama no pudo generar una respuesta incluso después de "
                        "reducir el contexto y el uso de GPU. Revisa la consola del "
                        "servidor; si muestra falta de memoria, instala un modelo más "
                        "pequeño con `ollama pull llama3.2:3b` y selecciónalo en el "
                        "menú del chatbot."
                    ),
                )
        else:
            # Usar GGUF/llama-cpp (GPU o CPU)
            respuesta = generador_actual.llm.create_chat_completion(
                messages=messages,
                max_tokens=max_tokens,
                temperature=temperature,
                top_p=ajustes.get('top_p', 0.9),
                repeat_penalty=ajustes.get('repeat_penalty', 1.15),
                stop=["\n\nHuman:", "\n\nUser:", "</s>"]
            )
            respuesta_texto = respuesta['choices'][0]['message']['content'].strip()
        
        if not respuesta_texto:
            respuesta_texto = "Lo siento, no pude generar una respuesta. Intenta de nuevo."
        
        # Agregar prefijo si se usó búsqueda web
        if buscar_web:
            respuesta_texto = f"🌐 *Información actualizada de Internet:*\n\n{respuesta_texto}"
        
        print(f"✅ Respuesta generada: {len(respuesta_texto)} caracteres")
        print(f"📝 Preview: {respuesta_texto[:100]}...\n")
        
        return {"respuesta": respuesta_texto}
        
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error en chat: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error generando respuesta: {str(e)}")


@app.post("/api/guardar-nota-txt")
async def guardar_nota_txt(datos: dict):
    """Guarda una nota como archivo TXT en la carpeta especificada"""
    try:
        carpeta = datos.get("carpeta", "")
        nombre_archivo = datos.get("nombreArchivo", "nota.txt")
        contenido = datos.get("contenido", "")
        
        # Construir ruta completa
        if carpeta:
            ruta_completa = _resolver_ruta_usuario(nombre_archivo, subcarpeta=carpeta)
        else:
            ruta_completa = _resolver_ruta_usuario(nombre_archivo)
        
        # Crear carpeta si no existe
        ruta_completa.parent.mkdir(parents=True, exist_ok=True)
        
        # Guardar archivo
        with open(ruta_completa, 'w', encoding='utf-8') as f:
            f.write(contenido)
        
        return {"success": True, "message": f"Nota guardada en {ruta_completa}"}
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error guardando nota: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/subir-imagen-nota")
async def subir_imagen_nota(file: UploadFile = File(...), carpeta: str = Form("")):
    """Sube una imagen y la guarda en la carpeta de la nota"""
    try:
        import base64
        
        # Crear carpeta de imágenes dentro de la carpeta de la nota
        if carpeta:
            carpeta_imagenes = _resolver_ruta_usuario("imagenes", subcarpeta=carpeta)
        else:
            carpeta_imagenes = _resolver_ruta_usuario("imagenes")
        
        carpeta_imagenes.mkdir(parents=True, exist_ok=True)
        
        # Generar nombre único para la imagen
        extension = Path(file.filename).suffix or ".png"
        nombre_imagen = f"img_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:8]}{extension}"
        ruta_imagen = _resolver_ruta_usuario(nombre_imagen, subcarpeta=str(carpeta_imagenes.relative_to(_extracciones_usuario().resolve())))
        
        # Guardar imagen
        contenido = await file.read()
        with open(ruta_imagen, 'wb') as f:
            f.write(contenido)
        
        # Retornar ruta relativa para usar en el frontend
        ruta_relativa = str(ruta_imagen.relative_to(_extracciones_usuario().resolve()))
        
        print(f"✅ Imagen guardada: {ruta_imagen}")
        
        return {
            "success": True,
            "ruta": ruta_relativa,
            "url": f"/api/imagen/{ruta_relativa.replace(chr(92), '/')}",
            "nombre": nombre_imagen
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error subiendo imagen: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


def _resolver_imagen_usuario(ruta: str) -> Path:
    base = _extracciones_usuario().resolve()
    limpia = (ruta or "").replace("\\", "/")
    if not limpia or limpia.startswith("/") or "\x00" in limpia:
        raise HTTPException(status_code=400, detail="Ruta de imagen no valida.")
    partes = [part for part in limpia.split("/") if part]
    if not partes or any(part in (".", "..") or ":" in part for part in partes):
        raise HTTPException(status_code=400, detail="Ruta de imagen no valida.")
    candidata = (base / Path(*partes)).resolve()
    if candidata == base or not candidata.is_relative_to(base):
        raise HTTPException(status_code=400, detail="Ruta de imagen fuera de la cuenta.")
    if any(part.startswith(".examinator-") for part in partes) or candidata.name.startswith(".examinator-"):
        raise HTTPException(status_code=404, detail="Imagen no encontrada")
    return candidata


@app.get("/api/imagen/{ruta:path}")
async def obtener_imagen(ruta: str):
    """Sirve una imagen guardada"""
    try:
        from fastapi.responses import FileResponse
        
        ruta_imagen = _resolver_imagen_usuario(ruta)
        
        if not ruta_imagen.is_file():
            raise HTTPException(status_code=404, detail="Imagen no encontrada")
        
        # Determinar tipo MIME
        extension = ruta_imagen.suffix.lower()
        mimes = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.svg': 'image/svg+xml',
            '.bmp': 'image/bmp',
            '.ico': 'image/x-icon',
            '.heic': 'image/heic',
            '.avif': 'image/avif',
            '.tif': 'image/tiff',
            '.tiff': 'image/tiff',
        }
        mime = mimes.get(extension)
        if not mime:
            raise HTTPException(status_code=404, detail="Archivo no es una imagen valida.")
        
        headers = {"X-Content-Type-Options": "nosniff"}
        if extension == '.svg':
            headers["Content-Security-Policy"] = "sandbox"
        return FileResponse(ruta_imagen, media_type=mime, headers=headers)
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error sirviendo imagen: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/imagen/{ruta:path}")
async def eliminar_imagen(ruta: str):
    """Elimina una imagen del servidor"""
    try:
        ruta_imagen = _resolver_imagen_usuario(ruta)
        
        if not ruta_imagen.exists():
            # Si no existe, igual retornamos éxito (ya fue eliminada)
            return {"success": True, "mensaje": "Imagen ya eliminada o no encontrada"}
        
        # Eliminar el archivo
        if not ruta_imagen.is_file():
            raise HTTPException(status_code=400, detail="La ruta no es un archivo valido.")
        ruta_imagen.unlink()
        print(f"🗑️ Imagen eliminada: {ruta_imagen}")
        
        return {"success": True, "mensaje": "Imagen eliminada correctamente"}
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error eliminando imagen: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/guardar_contexto_ejercicio")
async def guardar_contexto_ejercicio(datos: dict):
    """Guarda el contenido de una nota como contexto TXT para generar ejercicios"""
    try:
        carpeta = datos.get("carpeta", "contexto_ejercicios")
        titulo = datos.get("titulo", f"contexto_{datetime.now().strftime('%Y%m%d_%H%M%S')}")
        contenido = datos.get("contenido", "")
        tags = datos.get("tags", "")
        
        # Limpiar nombre de archivo
        nombre_archivo = f"{titulo}.txt"
        nombre_archivo = nombre_archivo.replace('/', '_').replace('\\', '_')
        
        # Construir ruta completa
        ruta_completa = _resolver_ruta_usuario(nombre_archivo, subcarpeta=carpeta, crear_padre=True)
        
        # Preparar contenido con metadatos
        contenido_completo = f"""# {titulo}
# Tags: {tags}
# Fecha: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}

{contenido}
"""
        
        # Guardar archivo
        with open(ruta_completa, 'w', encoding='utf-8') as f:
            f.write(contenido_completo)
        
        print(f"✅ Contexto guardado: {ruta_completa}")
        
        return {
            "success": True,
            "message": f"Contexto guardado exitosamente",
            "ruta": str(ruta_completa.relative_to(_extracciones_usuario().resolve())),
            "archivo": nombre_archivo
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error guardando contexto: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/chat_anterior")
async def chat_con_modelo_anterior(data: dict):
    """Endpoint para chatear con el modelo (soporta Ollama y GGUF)"""
    global generador_actual
    
    mensaje = data.get("mensaje", "").strip()
    if not mensaje:
        raise HTTPException(status_code=400, detail="El mensaje no puede estar vacío")
    
    print(f"\n{'='*70}")
    print(f"💬 CHAT REQUEST RECIBIDA")
    print(f"{'='*70}")
    print(f"📝 Mensaje: {mensaje[:100]}...")
    
    # Verificar si hay modelo cargado
    if generador_actual is None:
        print("❌ generador_actual es None")
        return {"respuesta": "❌ No hay modelo inicializado. Ve a Configuración para seleccionar uno."}
    
    print(f"✅ Generador actual existe")
    print(f"🔧 Tipo: {'Ollama' if generador_actual.usar_ollama else 'GGUF'}")
    
    if not generador_actual.usar_ollama:
        if generador_actual.llm is None:
            print("❌ generador_actual.llm es None (GGUF no cargado)")
            return {"respuesta": "❌ Modelo GGUF no está cargado. Ve a Configuración y carga un modelo."}
        print(f"✅ LLM cargado correctamente")
    
    try:
        # Obtener ajustes avanzados del frontend
        ajustes = data.get("ajustes", {})
        temperature = ajustes.get("temperature", 0.7)
        max_tokens = ajustes.get("max_tokens", 768)
        
        print(f"\n{'='*60}")
        print(f"💬 Solicitud de chat")
        print(f"⚙️ Temperatura: {temperature} | Max tokens: {max_tokens}")
        print(f"{'='*60}\n")
        
        # Preparar el contexto si existe
        contexto = data.get("contexto", None)
        buscar_web = data.get("buscar_web", False)
        mensaje_completo = mensaje
        system_prompt = "Eres un asistente educativo útil y respondes de manera clara y concisa en español."
        
        # Si se solicita búsqueda web
        if buscar_web:
            try:
                print(f"🌐 Realizando búsqueda web para: {mensaje}")
                resultado_busqueda = buscar_y_resumir(mensaje, max_resultados=3)
                
                if resultado_busqueda.get('exito', False) and resultado_busqueda.get('resultados'):
                    contexto_web = resultado_busqueda['resumen']
                    system_prompt = "Eres un asistente que tiene acceso a información de internet. DEBES usar ÚNICAMENTE la información proporcionada de las búsquedas web para responder."
                    mensaje_completo = f"""INFORMACIÓN DE BÚSQUEDA WEB:\n\n{contexto_web}\n\n---\n\nPREGUNTA DEL USUARIO: {mensaje}\n\nResponde usando SOLO la información de búsqueda web proporcionada."""
                else:
                    return {"respuesta": "🌐 No pude encontrar información actualizada en internet sobre ese tema."}
            except Exception as e:
                print(f"❌ Error en búsqueda web: {e}")
                return {"respuesta": f"🌐 Error al buscar en internet: {str(e)}"}
        
        # Si hay contexto de archivo
        elif contexto:
            contexto_limitado = contexto[:4000] if len(contexto) > 4000 else contexto
            system_prompt = "Eres un asistente que analiza documentos. Responde basándote ÚNICAMENTE en el contenido del documento proporcionado."
            mensaje_completo = f"""DOCUMENTO:\n\n---\n{contexto_limitado}\n---\n\nPREGUNTA: {mensaje}\n\nResponde usando SOLO la información del documento."""
        
        # Construir historial de mensajes
        historial = data.get("historial", [])
        messages = [{"role": "system", "content": system_prompt}]
        
        # Agregar historial previo
        if historial:
            historial_reciente = historial[-10:]  # Últimos 10 mensajes
            if buscar_web:
                historial_reciente = historial[-6:]
            elif contexto:
                historial_reciente = historial[-4:]
            
            for msg in historial_reciente:
                if msg.get('tipo') == 'usuario':
                    messages.append({"role": "user", "content": msg.get('texto', '')})
                elif msg.get('tipo') == 'asistente':
                    messages.append({"role": "assistant", "content": msg.get('texto', '')})
        
        # Agregar mensaje actual
        messages.append({"role": "user", "content": mensaje_completo})
        
        # Generar respuesta usando GeneradorUnificado (soporta Ollama y GGUF)
        print(f"🤖 Generando respuesta con temperatura={temperature}, max_tokens={max_tokens}")
        print(f"🔧 Usando {'Ollama' if generador_actual.usar_ollama else 'GGUF/GPU'}")
        
        if generador_actual.usar_ollama:
            # Usar Ollama para chat
            respuesta_texto = generador_actual._generar_ollama(
                prompt=mensaje_completo,
                max_tokens=max_tokens,
                temperature=temperature
            )
        else:
            # Usar GGUF/llama-cpp (GPU o CPU)
            if generador_actual.llm is None:
                return {"respuesta": "❌ Modelo GGUF no está cargado. Ve a Configuración y carga un modelo."}
            
            respuesta = generador_actual.llm.create_chat_completion(
                messages=messages,
                max_tokens=max_tokens,
                temperature=temperature,
                top_p=ajustes.get('top_p', 0.9),
                repeat_penalty=ajustes.get('repeat_penalty', 1.15),
                stop=["\n\nHuman:", "\n\nUser:", "</s>"]
            )
            respuesta_texto = respuesta['choices'][0]['message']['content'].strip()
        
        if not respuesta_texto:
            respuesta_texto = "Lo siento, no pude generar una respuesta. Intenta de nuevo."
        
        print(f"✅ Respuesta generada: {len(respuesta_texto)} caracteres")
        print(f"📝 Preview: {respuesta_texto[:100]}...\n")
        return {"respuesta": respuesta_texto}
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        return {"respuesta": f"❌ Error al generar respuesta: {str(e)}"}


@app.post("/api/buscar-web")
async def buscar_web_endpoint(data: dict):
    """Endpoint para realizar búsquedas en internet"""
    query = data.get("query", "").strip()
    max_resultados = data.get("max_resultados", 3)
    
    if not query:
        raise HTTPException(status_code=400, detail="Se requiere un término de búsqueda")
    
    try:
        resultado = buscar_y_resumir(query, max_resultados)
        return resultado
    except Exception as e:
        return {
            "exito": False,
            "mensaje": f"Error al buscar: {str(e)}",
            "resultados": []
        }


@app.post("/api/extraer-texto-simple")
async def extraer_texto_simple(file: UploadFile = File(...)):
    """Extrae texto de un PDF para usar como contexto en el chat"""
    if not file.filename.endswith('.pdf'):
        raise HTTPException(status_code=400, detail="Solo se permiten archivos PDF")
    
    # Guardar archivo temporalmente
    temp_dir = Path("temp")
    temp_dir.mkdir(exist_ok=True)
    temp_path = temp_dir / file.filename
    
    with open(temp_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    
    try:
        # Extraer texto
        texto = obtener_texto(str(temp_path), sin_limpiar=False, agresivo=False, verbose=False)
        
        # Limpiar archivo temporal
        temp_path.unlink()
        
        return {
            "texto": texto,
            "caracteres": len(texto),
            "nombre_archivo": file.filename
        }
    except Exception as e:
        if temp_path.exists():
            temp_path.unlink()
        raise HTTPException(status_code=500, detail=f"Error al extraer texto: {str(e)}")


@app.post("/api/extraer-pdf")
async def extraer_pdf(file: UploadFile = File(...), carpeta: str = Form("")):
    """Extrae texto de un PDF subido y lo guarda en la carpeta especificada"""
    print(f"📄 Procesando archivo: {file.filename}")
    print(f"   Tipo de contenido: {file.content_type}")
    print(f"   Carpeta destino: {carpeta or 'raíz'}")
    
    if not file.filename.endswith('.pdf') and not file.filename.endswith('.txt'):
        raise HTTPException(
            status_code=400, 
            detail=f"Solo se permiten archivos PDF o TXT. Archivo recibido: {file.filename}"
        )
    
    # Guardar archivo temporalmente
    temp_dir = Path("temp")
    temp_dir.mkdir(exist_ok=True)
    temp_path = temp_dir / file.filename
    
    print(f"   Guardando temporalmente en: {temp_path}")
    
    with open(temp_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    
    try:
        # Extraer texto
        if file.filename.endswith('.pdf'):
            print(f"   Extrayendo texto del PDF...")
            texto = obtener_texto(str(temp_path), sin_limpiar=False, agresivo=False, verbose=False)
        else:  # .txt
            print(f"   Leyendo archivo TXT...")
            texto = temp_path.read_text(encoding='utf-8')
        
        print(f"   ✅ Texto extraído: {len(texto)} caracteres")
        
        # Determinar carpeta de destino
        carpeta_destino = _resolver_ruta_usuario(carpeta or "", permitir_raiz=True)
        
        carpeta_destino.mkdir(parents=True, exist_ok=True)
        
        nombre_limpio = temp_path.stem.replace(' ', '_')
        archivo_salida = carpeta_destino / f"{nombre_limpio}.txt"
        
        # Si ya existe, agregar número
        contador = 1
        while archivo_salida.exists():
            archivo_salida = carpeta_destino / f"{nombre_limpio}_{contador}.txt"
            contador += 1
        
        archivo_salida.write_text(texto, encoding='utf-8')
        
        print(f"   💾 Guardado en: {archivo_salida}")
        
        return {
            "success": True,
            "mensaje": "Archivo procesado exitosamente",
            "archivo": str(archivo_salida.relative_to(_extracciones_usuario().resolve())),
            "ruta_completa": str(archivo_salida),
            "caracteres": len(texto),
            "palabras": len(texto.split()),
            "carpeta": carpeta or "raíz"
        }
    
    except HTTPException:
        raise
    except Exception as e:
        print(f"   ❌ Error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error al procesar archivo: {str(e)}")
    
    finally:
        # Limpiar archivo temporal
        if temp_path.exists():
            temp_path.unlink()
            print(f"   🗑️ Archivo temporal eliminado")


@app.get("/api/documentos")
async def listar_documentos():
    """Lista todos los documentos extraídos"""
    extracciones_dir = _extracciones_usuario()
    if not extracciones_dir.exists():
        return {"documentos": []}
    
    documentos = []
    for carpeta_fecha in sorted(extracciones_dir.iterdir(), reverse=True):
        if carpeta_fecha.is_dir():
            for archivo in carpeta_fecha.glob("*.txt"):
                if archivo.parent.name == "resultados":
                    continue
                
                documentos.append({
                    "nombre": archivo.stem,
                    "ruta": str(archivo),
                    "fecha": carpeta_fecha.name,
                    "tamaño_kb": round(archivo.stat().st_size / 1024, 2)
                })
    
    return {"documentos": documentos}


@app.get("/api/archivos/recientes")
async def obtener_archivos_recientes(limite: int = 30):
    """Obtiene los archivos más recientes de todas las carpetas del sistema (cursos, notas, exámenes, prácticas)"""
    try:
        archivos = []
        
        # 1. Obtener archivos de cursos recursivamente
        def obtener_archivos_recursivo(ruta_relativa: str = ""):
            datos = _cursos_db_usuario().listar_documentos(ruta_relativa)
            
            for doc in datos:
                ruta_completa = _cursos_db_usuario().base_path / doc['ruta']
                if ruta_completa.exists() and ruta_completa.is_file():
                    stat = ruta_completa.stat()
                    archivos.append({
                        'nombre': doc['nombre'],
                        'ruta_completa': doc['ruta'],
                        'tipo': doc.get('tipo', 'Documento'),
                        'extension': ruta_completa.suffix,
                        'tamaño': stat.st_size,
                        'modificado': stat.st_mtime,
                        'carpeta': ruta_relativa or 'Cursos'
                    })
            
            # Buscar en subcarpetas
            carpetas = _cursos_db_usuario().listar_carpetas(ruta_relativa)
            for carpeta in carpetas:
                obtener_archivos_recursivo(carpeta['ruta'])
        
        # Iniciar búsqueda recursiva desde la raíz de cursos
        obtener_archivos_recursivo()
        
        # 2. Obtener notas desde extracciones/*/notas.json
        # extracciones_base = EXTRACCIONES_PATH
        extracciones_base = _extracciones_usuario()

        if extracciones_base.exists():
            for carpeta in extracciones_base.iterdir():
                if carpeta.is_dir():
                    notas_json = carpeta / 'notas.json'
                    if notas_json.exists():
                        try:
                            with open(notas_json, 'r', encoding='utf-8') as f:
                                notas = json.load(f)
                            for idx, nota in enumerate(notas):
                                titulo = nota.get('titulo', f'Nota {idx+1}')
                                contenido = nota.get('contenido', '')
                                fecha_modificacion = nota.get('fechaModificacion', nota.get('fecha', ''))
                                try:
                                    if isinstance(fecha_modificacion, str) and fecha_modificacion:
                                        from datetime import datetime
                                        dt = datetime.fromisoformat(fecha_modificacion.replace('Z', '+00:00'))
                                        timestamp = dt.timestamp()
                                    else:
                                        timestamp = notas_json.stat().st_mtime
                                except:
                                    timestamp = notas_json.stat().st_mtime
                                
                                archivos.append({
                                    'nombre': f"{titulo}.json",
                                    'ruta_completa': f"extracciones/{carpeta.name}/notas/{idx}",
                                    'tipo': 'Nota',
                                    'extension': '.json',
                                    'tamaño': len(contenido.encode('utf-8')),
                                    'modificado': timestamp,
                                    'carpeta': carpeta.name
                                })
                        except Exception as e:
                            print(f"⚠️ Error leyendo notas de {carpeta.name}: {e}")
        
        # 3. Obtener exámenes desde examenes/*.json
        examenes_path = Path("examenes")
        if examenes_path.exists():
            for archivo_examen in examenes_path.glob("*.json"):
                stat = archivo_examen.stat()
                archivos.append({
                    'nombre': archivo_examen.name,
                    'ruta_completa': str(archivo_examen),
                    'tipo': 'Examen',
                    'extension': '.json',
                    'tamaño': stat.st_size,
                    'modificado': stat.st_mtime,
                    'carpeta': 'Exámenes'
                })
        
        # 4. Obtener prácticas desde extracciones/*/resultados_practicas/*.json
        # extracciones_base = EXTRACCIONES_PATH
        extracciones_base = _extracciones_usuario()
        if extracciones_base.exists():
            practicas_encontradas = 0
            for carpeta in extracciones_base.iterdir():
                if carpeta.is_dir():
                    practicas_path = carpeta / 'resultados_practicas'
                    if practicas_path.exists():
                        for archivo_practica in practicas_path.glob("*.json"):
                            try:
                                stat = archivo_practica.stat()
                                # Leer el archivo para obtener el título y verificar que es una práctica
                                with open(archivo_practica, 'r', encoding='utf-8') as f:
                                    practica_data = json.load(f)
                                
                                # Verificar que tiene es_practica=true
                                if practica_data.get('es_practica', False):
                                    practicas_encontradas += 1
                                    titulo = practica_data.get('titulo', practica_data.get('carpeta_nombre', archivo_practica.stem))
                                    archivos.append({
                                        'nombre': f"{titulo}.json",
                                        'ruta_completa': str(archivo_practica.relative_to(Path.cwd())),
                                        'tipo': 'Práctica',
                                        'extension': '.json',
                                        'tamaño': stat.st_size,
                                        'modificado': stat.st_mtime,
                                        'carpeta': carpeta.name
                                    })
                            except Exception as e:
                                print(f"⚠️ Error leyendo práctica {archivo_practica}: {e}")
            print(f"✅ Prácticas encontradas en recientes: {practicas_encontradas}")
        
        # Ordenar por fecha de modificación (más recientes primero)
        archivos.sort(key=lambda x: x['modificado'], reverse=True)
        
        # Limitar cantidad
        archivos = archivos[:limite]
        
        return {'archivos': archivos}
    except Exception as e:
        print(f"❌ Error obteniendo archivos recientes: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/archivos/listar_documentos")
async def listar_documentos_carpeta(carpeta: str = "", recursivo: bool = False):
    """
    Lista documentos de una carpeta específica
    Si recursivo=True, incluye subcarpetas
    """
    try:
        print(f"📂 LISTAR DOCUMENTOS: carpeta='{carpeta}', recursivo={recursivo}")
        documentos = []
        
        # Base path
        carpeta_base = _resolver_ruta_usuario(carpeta or "", permitir_raiz=True)
        
        if not carpeta_base.exists():
            return {"documentos": []}
        
        def procesar_carpeta(ruta_carpeta: Path, ruta_relativa: str = ""):
            """Procesa una carpeta y retorna sus documentos"""
            docs_encontrados = []
            
            # Buscar archivos .txt (documentos extraídos)
            for archivo in ruta_carpeta.glob("*.txt"):
                # Ignorar carpetas de resultados
                if 'resultados' in archivo.parts or 'resultado' in archivo.parts:
                    continue
                
                try:
                    stat = archivo.stat()
                    nombre_relativo = str(archivo.relative_to(_extracciones_usuario()))
                    
                    docs_encontrados.append({
                        'nombre': archivo.name,
                        'ruta': nombre_relativo,
                        'ruta_completa': str(archivo),
                        'tamaño_kb': round(stat.st_size / 1024, 2),
                        'carpeta': ruta_relativa or carpeta
                    })
                except Exception as e:
                    print(f"⚠️ Error procesando {archivo}: {e}")
            
            # Si es recursivo, procesar subcarpetas
            if recursivo:
                for subcarpeta in ruta_carpeta.iterdir():
                    if subcarpeta.is_dir():
                        # Ignorar carpetas de resultados
                        if 'resultados' in subcarpeta.name or 'resultado' in subcarpeta.name:
                            continue
                        
                        subruta_relativa = str(subcarpeta.relative_to(carpeta_base))
                        docs_subcarpeta = procesar_carpeta(subcarpeta, subruta_relativa)
                        docs_encontrados.extend(docs_subcarpeta)
            
            return docs_encontrados
        
        # Procesar carpeta
        documentos = procesar_carpeta(carpeta_base, "")
        
        print(f"✅ Documentos encontrados: {len(documentos)}")
        return {"documentos": documentos}
    
    except Exception as e:
        print(f"❌ Error listando documentos: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/archivos/explorar")
async def explorar_archivos_por_tipo(tipo: str, ruta: str = ""):
    """Explora archivos filtrados por tipo (notas, examenes, practicas, cursos)"""
    try:
        print(f"🔍 EXPLORAR: tipo='{tipo}', ruta='{ruta}', len={len(ruta)}, bool={bool(ruta)}")
        carpetas = []
        archivos = []
        
        # Para notas y flashcards, leer desde extracciones/*/
        if tipo in ['notas', 'flashcards']:

            # extracciones_base = EXTRACCIONES_PATH
            extracciones_base = _extracciones_usuario()
            
            if not extracciones_base.exists():
                return {
                    'carpetas': [],
                    'archivos': [],
                    'ruta_actual': ruta,
                    'tipo': tipo
                }
            
            # Si ruta está vacía o es None, mostrar carpetas disponibles
            if not ruta:
                carpetas_disponibles = []
                for carpeta in extracciones_base.iterdir():
                    if carpeta.is_dir():
                        archivo_json = carpeta / f"{tipo}.json"
                        if archivo_json.exists():
                            try:
                                with open(archivo_json, 'r', encoding='utf-8') as f:
                                    datos = json.load(f)
                                num_items = len(datos) if isinstance(datos, list) else 0
                                if num_items > 0:
                                    carpetas_disponibles.append({
                                        'nombre': carpeta.name,
                                        'ruta': carpeta.name,
                                        'num_archivos': num_items
                                    })
                            except Exception as e:
                                print(f"⚠️ Error leyendo {archivo_json}: {e}")
                
                return {
                    'carpetas': carpetas_disponibles,
                    'archivos': [],
                    'ruta_actual': '',
                    'tipo': tipo
                }
            
            # Si hay ruta específica, listar items de esa carpeta
            else:
                archivos = []
                carpeta_seleccionada = _resolver_ruta_usuario(ruta, permitir_raiz=True)
                archivo_json = carpeta_seleccionada / f"{tipo}.json"
                if archivo_json.exists():
                    try:
                        with open(archivo_json, "r", encoding="utf-8") as f:
                            datos = json.load(f)
                        
                        # Crear un "archivo virtual" por cada nota/flashcard
                        for idx, item in enumerate(datos):
                            if tipo == 'notas':
                                titulo = item.get('titulo', f'Nota {idx+1}')
                                contenido = item.get('contenido', '')
                                # Obtener fecha de modificación de la nota
                                fecha_modificacion = item.get('fechaModificacion', item.get('fecha', ''))
                            else:  # flashcards
                                # Manejar diferentes formatos de flashcards
                                pregunta = item.get('pregunta', item.get('titulo', f'Flashcard {idx+1}'))
                                respuesta = item.get('respuesta', item.get('respuestaCorrecta', item.get('contenido', '')))
                                titulo = pregunta[:50] if pregunta else f'Flashcard {idx+1}'
                                contenido = f"Pregunta: {pregunta}\nRespuesta: {respuesta}"
                                # Obtener fecha de modificación de la flashcard
                                fecha_modificacion = item.get('fechaRevision', item.get('fechaModificacion', item.get('fecha', '')))
                            
                            # Convertir fecha a timestamp si es string
                            try:
                                if isinstance(fecha_modificacion, str) and fecha_modificacion:
                                    from datetime import datetime
                                    dt = datetime.fromisoformat(fecha_modificacion.replace('Z', '+00:00'))
                                    timestamp = dt.timestamp()
                                else:
                                    timestamp = archivo_json.stat().st_mtime
                            except:
                                timestamp = archivo_json.stat().st_mtime
                            
                            archivos.append({
                                'nombre': f"{titulo}.json",
                                'ruta_completa': f"extracciones/{ruta}/{tipo}/{idx}",  # Ruta virtual
                                'tipo': 'Nota' if tipo == 'notas' else 'Flashcard',
                                'extension': '.json',
                                'tamaño': len(contenido.encode('utf-8')),
                                'modificado': timestamp,
                                'contenido': contenido,  # Incluir contenido directamente
                                'item_original': item  # Para leer después
                            })
                    except Exception as e:
                        print(f"⚠️ Error leyendo {archivo_json}: {e}")
                
                # Ordenar por fecha de modificación descendente (más recientes primero)
                archivos.sort(key=lambda x: x.get('modificado', 0), reverse=True)
                
                return {
                    'carpetas': [],
                    'archivos': archivos,
                    'ruta_actual': ruta,
                    'tipo': tipo
                }
        
        # Para examenes, buscar en carpeta examenes/
        if tipo == 'examenes':
            examenes_base = EXAMENES_PATH  # Path("examenes")
            
            if not examenes_base.exists():
                return {
                    'carpetas': [],
                    'archivos': [],
                    'ruta_actual': ruta,
                    'tipo': tipo
                }
            
            # Si ruta está vacía, mostrar carpetas disponibles
            if not ruta:
                carpetas_examenes = []
                for carpeta in examenes_base.iterdir():
                    if carpeta.is_dir():
                        # Contar exámenes en esta carpeta (archivos examen_*.json)
                        num_examenes = len(list(carpeta.glob("examen_*.json")))
                        if num_examenes > 0:
                            carpetas_examenes.append({
                                'nombre': carpeta.name,
                                'ruta': carpeta.name,
                                'num_archivos': num_examenes
                            })
                
                return {
                    'carpetas': carpetas_examenes,
                    'archivos': [],
                    'ruta_actual': '',
                    'tipo': tipo
                }
            
            # Si hay ruta específica, listar exámenes de esa carpeta
            else:
                carpeta_seleccionada = examenes_base / ruta
                print(f"📂 Buscando exámenes en: {carpeta_seleccionada}")
                print(f"📂 ¿Existe?: {carpeta_seleccionada.exists()}")
                
                if carpeta_seleccionada.exists() and carpeta_seleccionada.is_dir():
                    for archivo_examen in carpeta_seleccionada.glob("examen_*.json"):
                        try:
                            stat = archivo_examen.stat()
                            
                            # Leer examen para obtener metadatos
                            with open(archivo_examen, 'r', encoding='utf-8') as f:
                                examen_data = json.load(f)
                            
                            # Generar título descriptivo
                            titulo = examen_data.get('titulo', archivo_examen.stem)
                            porcentaje = examen_data.get('resultado', {}).get('porcentaje', 
                                                        examen_data.get('porcentaje', 0))
                            
                            # Obtener fecha de completado
                            fecha_completado = examen_data.get('fecha_completado', '')
                            try:
                                if fecha_completado:
                                    from datetime import datetime
                                    dt = datetime.fromisoformat(fecha_completado.replace('Z', '+00:00'))
                                    timestamp = dt.timestamp()
                                else:
                                    timestamp = stat.st_mtime
                            except:
                                timestamp = stat.st_mtime
                            
                            archivos.append({
                                'nombre': f"{titulo}.json",
                                'ruta_completa': str(archivo_examen),
                                'tipo': 'Examen',
                                'extension': '.json',
                                'tamaño': stat.st_size,
                                'modificado': timestamp,
                                'carpeta': ruta,
                                'item_original': examen_data
                            })
                            print(f"✅ Examen encontrado: {titulo}")
                        except Exception as e:
                            print(f"⚠️ Error leyendo {archivo_examen}: {e}")
                
                # Ordenar por fecha de modificación descendente (más recientes primero)
                archivos.sort(key=lambda x: x.get('modificado', 0), reverse=True)
                
                print(f"📊 Total exámenes encontrados: {len(archivos)}")
                
                return {
                    'carpetas': [],
                    'archivos': archivos,
                    'ruta_actual': ruta,
                    'tipo': tipo
                }

        
        # Para prácticas, buscar en extracciones/*/practicas.json
        if tipo == 'practicas':
            extracciones_base = _extracciones_usuario()
            carpetas_practicas = []
            
            if extracciones_base.exists():
                # Si no hay ruta específica, mostrar carpetas disponibles
                if not ruta:
                    for carpeta in extracciones_base.iterdir():
                        if carpeta.is_dir():
                            practicas_json = carpeta / 'practicas.json'
                            if practicas_json.exists():
                                try:
                                    with open(practicas_json, 'r', encoding='utf-8') as f:
                                        practicas_list = json.load(f)
                                    num_practicas = len(practicas_list) if isinstance(practicas_list, list) else 0
                                    if num_practicas > 0:
                                        carpetas_practicas.append({
                                            'nombre': carpeta.name,
                                            'ruta': carpeta.name,
                                            'num_archivos': num_practicas
                                        })
                                except Exception as e:
                                    print(f"⚠️ Error leyendo {practicas_json}: {e}")
                else:
                    # Listar prácticas de la carpeta específica desde practicas.json
                    carpeta_seleccionada = _resolver_ruta_usuario(ruta, permitir_raiz=True)
                    practicas_json = carpeta_seleccionada / 'practicas.json'
                    print(f"📂 Buscando prácticas en: {practicas_json}")
                    print(f"📂 ¿Existe?: {practicas_json.exists()}")
                    
                    if practicas_json.exists():
                        try:
                            with open(practicas_json, 'r', encoding='utf-8') as f:
                                practicas_list = json.load(f)
                            
                            print(f"📄 Prácticas encontradas: {len(practicas_list)}")
                            stat = practicas_json.stat()
                            
                            # Crear un archivo virtual por cada práctica
                            for idx, practica_data in enumerate(practicas_list):
                                # Generar título descriptivo
                                if 'titulo' in practica_data and practica_data['titulo']:
                                    titulo = practica_data['titulo']
                                elif 'ruta' in practica_data:
                                    # Extraer nombre del archivo de la ruta
                                    ruta_archivo = practica_data['ruta']
                                    nombre_archivo = Path(ruta_archivo).stem  # Sin extensión
                                    titulo = f"Práctica: {nombre_archivo}"
                                else:
                                    titulo = f'Práctica {idx+1}'
                                
                                print(f"🔍 Práctica {idx+1}: {titulo}")
                                
                                # Obtener fecha de modificación
                                fecha_completado = practica_data.get('fecha_completado', '')
                                try:
                                    if fecha_completado:
                                        from datetime import datetime
                                        # Intentar parsear diferentes formatos de fecha
                                        if 'T' in fecha_completado:
                                            dt = datetime.fromisoformat(fecha_completado.replace('Z', '+00:00'))
                                        else:
                                            dt = datetime.strptime(fecha_completado, '%d/%m/%Y %H:%M:%S')
                                        timestamp = dt.timestamp()
                                    else:
                                        timestamp = stat.st_mtime
                                except:
                                    timestamp = stat.st_mtime
                                
                                # Formatear el contenido de la práctica
                                porcentaje = practica_data.get('porcentaje', 0)
                                
                                archivos.append({
                                    'nombre': f"{titulo}.json",
                                    'ruta_completa': f"extracciones/{ruta}/practicas/{idx}",  # Ruta virtual
                                    'tipo': 'Práctica',
                                    'extension': '.json',
                                    'tamaño': len(json.dumps(practica_data).encode('utf-8')),
                                    'modificado': timestamp,
                                    'item_original': practica_data,  # Para leer después
                                    'carpeta': ruta
                                })
                        except Exception as e:
                            print(f"⚠️ Error leyendo practicas.json: {e}")
                            import traceback
                            traceback.print_exc()
            
            # Ordenar archivos por fecha de modificación descendente (más recientes primero)
            archivos.sort(key=lambda x: x.get('modificado', 0), reverse=True)
            
            return {
                'carpetas': carpetas_practicas,
                'archivos': archivos,
                'ruta_actual': ruta,
                'tipo': tipo
            }
        
        # Para cursos, usar el sistema normal de cursos_db
        if tipo == 'cursos':
            extensiones_permitidas = ['.pdf', '.html', '.txt', '.md']
            
            # Obtener contenido de la carpeta
            datos_carpetas = _cursos_db_usuario().listar_carpetas(ruta)
            datos_docs = _cursos_db_usuario().listar_documentos(ruta)
            
            # Filtrar archivos por extensión
            for doc in datos_docs:
                ruta_completa = _cursos_db_usuario().base_path / doc['ruta']
                if ruta_completa.suffix in extensiones_permitidas:
                    stat = ruta_completa.stat()
                    archivos.append({
                        'nombre': doc['nombre'],
                        'ruta_completa': doc['ruta'],
                        'tipo': doc.get('tipo', 'Documento'),
                        'extension': ruta_completa.suffix,
                        'tamaño': stat.st_size,
                        'modificado': stat.st_mtime
                    })
            
            # Agregar información de carpetas (para navegar)
            for carpeta in datos_carpetas:
                carpetas.append({
                    'nombre': carpeta['nombre'],
                    'ruta': carpeta['ruta'],
                    'num_archivos': carpeta.get('archivos', 0)
                })
            
            # Ordenar archivos por fecha de modificación descendente (más recientes primero)
            archivos.sort(key=lambda x: x.get('modificado', 0), reverse=True)
            
            return {
                'carpetas': carpetas,
                'archivos': archivos,
                'ruta_actual': ruta,
                'tipo': tipo
            }
        
        raise HTTPException(status_code=400, detail=f"Tipo '{tipo}' no válido. Usa: notas, examenes, practicas, cursos")
        
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error explorando archivos por tipo: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/archivos/leer-contenido")
async def leer_contenido_archivo(data: dict):
    """Lee el contenido de un archivo"""
    try:
        ruta = data.get('ruta', '')
        if not ruta:
            raise HTTPException(status_code=400, detail="Ruta no proporcionada")
        
        print(f"📖 Leyendo contenido de: {ruta}")
        
        # Normalizar separadores de ruta (convertir \ a /)
        ruta_normalizada = ruta.replace('\\', '/')
        
        # Verificar si es una ruta virtual (notas/flashcards/practicas)
        if 'extracciones/' in ruta_normalizada and ('/notas/' in ruta_normalizada or '/flashcards/' in ruta_normalizada or '/practicas/' in ruta_normalizada):
            partes = ruta_normalizada.split('/')
            carpeta_nombre = partes[1]  # nombre de la carpeta (ej: 'Platzi', 'Sin carpeta')
            tipo = partes[2]  # 'notas', 'flashcards' o 'practicas'
            idx = int(partes[3])  # índice del item
            if tipo not in ('notas', 'flashcards', 'practicas'):
                raise HTTPException(status_code=400, detail="Tipo de recurso inválido.")
            
            archivo_json = _resolver_ruta_usuario(f"{tipo}.json", subcarpeta=carpeta_nombre)
            if archivo_json.exists():
                with open(archivo_json, "r", encoding="utf-8") as f:
                    datos = json.load(f)
                
                if idx < len(datos):
                    item = datos[idx]
                    
                    if tipo == 'notas':
                        contenido = f"# {item.get('titulo', 'Sin título')}\n\n{item.get('contenido', '')}"
                    elif tipo == 'flashcards':
                        # Manejar diferentes formatos
                        pregunta = item.get('pregunta', item.get('titulo', 'Sin pregunta'))
                        respuesta = item.get('respuesta', item.get('respuestaCorrecta', item.get('contenido', 'Sin respuesta')))
                        contenido = f"**Pregunta:**\n{pregunta}\n\n**Respuesta:**\n{respuesta}"
                        if item.get('categoria') or item.get('carpeta'):
                            cat = item.get('categoria', item.get('carpeta', ''))
                            if cat:
                                contenido = f"**Categoría:** {cat}\n\n" + contenido
                    elif tipo == 'practicas':
                        # Verificar si es práctica completada o en progreso
                        if 'resultados' in item and item['resultados']:
                            # Práctica completada
                            titulo = item.get('titulo', item.get('carpeta_nombre', 'Sin título'))
                            porcentaje = item.get('porcentaje', 0)
                            fecha = item.get('fecha_completado', item.get('fecha', 'Sin fecha'))
                            
                            contenido = f"# Práctica: {titulo}\n\n"
                            contenido += f"**Estado:** ✅ Completada\n"
                            contenido += f"**Fecha:** {fecha}\n"
                            contenido += f"**Puntuación:** {porcentaje:.1f}%\n\n"
                            contenido += f"## Preguntas\n\n"
                            
                            # Agregar preguntas y respuestas
                            resultados = item.get('resultados', [])
                            preguntas_correctas = []
                            preguntas_incorrectas = []
                            
                            for idx_res, resultado in enumerate(resultados, 1):
                                pregunta = resultado.get('pregunta', 'Sin pregunta')
                                respuesta_usuario = resultado.get('respuesta_usuario', 'Sin respuesta')
                                respuesta_correcta = resultado.get('respuesta_correcta', 'Sin respuesta correcta')
                                puntos = resultado.get('puntos', 0)
                                puntos_maximos = resultado.get('puntos_maximos', 0)
                                
                                # Determinar si fue correcta o incorrecta
                                es_correcta = puntos == puntos_maximos and puntos > 0
                                estado = "✅ CORRECTA" if es_correcta else "❌ INCORRECTA"
                                
                                # Clasificar
                                if es_correcta:
                                    preguntas_correctas.append(f"{idx_res}. {pregunta}")
                                else:
                                    preguntas_incorrectas.append(f"{idx_res}. {pregunta}")
                                
                                contenido += f"### {idx_res}. {pregunta} [{estado}]\n\n"
                                contenido += f"**Tu respuesta:** {respuesta_usuario}\n\n"
                                contenido += f"**Respuesta correcta:** {respuesta_correcta}\n\n"
                                contenido += f"**Puntos obtenidos:** {puntos}/{puntos_maximos}\n\n"
                                
                                if resultado.get('feedback'):
                                    contenido += f"**Feedback:**\n{resultado['feedback']}\n\n"
                                
                                contenido += "---\n\n"
                            
                            # Agregar resumen al final
                            contenido += "## 📊 Resumen\n\n"
                            contenido += f"**Preguntas correctas ({len(preguntas_correctas)}):**\n"
                            if preguntas_correctas:
                                for preg in preguntas_correctas:
                                    contenido += f"- {preg}\n"
                            else:
                                contenido += "- Ninguna\n"
                            
                            contenido += f"\n**Preguntas incorrectas ({len(preguntas_incorrectas)}):**\n"
                            if preguntas_incorrectas:
                                for preg in preguntas_incorrectas:
                                    contenido += f"- {preg}\n"
                            else:
                                contenido += "- Ninguna\n"
                        else:
                            # Práctica en progreso (sin completar)
                            ruta_origen = item.get('ruta', '')
                            nombre_archivo = Path(ruta_origen).stem if ruta_origen else 'Sin título'
                            titulo = item.get('titulo', f'Práctica: {nombre_archivo}')
                            fecha = item.get('fecha', 'Sin fecha')
                            
                            contenido = f"# {titulo}\n\n"
                            contenido += f"**Estado:** ⏳ En progreso (no completada)\n"
                            contenido += f"**Fecha creación:** {fecha}\n"
                            contenido += f"**Archivo origen:** {ruta_origen}\n\n"
                            
                            # Mostrar preguntas disponibles
                            preguntas = item.get('preguntas', [])
                            if preguntas:
                                contenido += f"## Preguntas ({len(preguntas)})\n\n"
                                for idx_preg, pregunta in enumerate(preguntas, 1):
                                    tipo_preg = pregunta.get('tipo', 'desconocido')
                                    texto_preg = pregunta.get('pregunta', 'Sin texto')
                                    puntos = pregunta.get('puntos', 0)
                                    respuesta_correcta = pregunta.get('respuesta_correcta', '')
                                    opciones = pregunta.get('opciones', [])
                                    metadata = pregunta.get('metadata', {})
                                    
                                    contenido += f"### {idx_preg}. [{tipo_preg.upper()}] - {puntos} puntos\n\n"
                                    contenido += f"**Pregunta:** {texto_preg}\n\n"
                                    
                                    # Mostrar opciones si existen (MCQ, True/False)
                                    if opciones:
                                        contenido += f"**Opciones:**\n"
                                        for opt in opciones:
                                            contenido += f"- {opt}\n"
                                        contenido += "\n"
                                    
                                    # Mostrar respuesta correcta
                                    if respuesta_correcta:
                                        contenido += f"**Respuesta correcta:** {respuesta_correcta}\n\n"
                                    
                                    # Información adicional del metadata
                                    if metadata:
                                        if metadata.get('answers'):
                                            contenido += f"**Respuestas esperadas:** {', '.join(metadata['answers'])}\n\n"
                                        if metadata.get('hint'):
                                            contenido += f"**Pista:** {metadata['hint']}\n\n"
                                        if metadata.get('key_points'):
                                            contenido += f"**Puntos clave a incluir:**\n"
                                            for kp in metadata['key_points']:
                                                contenido += f"- {kp}\n"
                                            contenido += "\n"
                                    
                                    contenido += "---\n\n"
                            else:
                                contenido += "No hay preguntas generadas.\n\n"
                            
                            contenido += f"\n💡 **Nota:** Esta práctica aún no ha sido completada. Ve a la sección de Prácticas para responderla.\n"
                    
                    return {
                        'success': True,
                        'contenido': contenido,
                        'ruta': ruta,
                        'tamaño': len(contenido)
                    }
            
            raise HTTPException(status_code=404, detail="Nota/Flashcard no encontrada")
        
        # Verificar si es un examen
        if ruta_normalizada.startswith('examenes/'):
            rel_examen = ruta_normalizada[len('examenes/'):]
            examenes_root = EXAMENES_PATH.resolve()
            examen_path = (examenes_root / rel_examen).resolve()
            if not examen_path.is_relative_to(examenes_root):
                raise HTTPException(status_code=403, detail="Acceso denegado: ruta fuera de examenes/.")
            if examen_path.is_file():
                with open(examen_path, 'r', encoding='utf-8') as f:
                    contenido = f.read()
                return {
                    'success': True,
                    'contenido': contenido,
                    'ruta': ruta,
                    'tamaño': len(contenido)
                }
            raise HTTPException(status_code=404, detail="Examen no encontrado")
        
        # Verificar si es una práctica
        if ruta_normalizada.startswith('extracciones/') and 'resultados_practicas' in ruta_normalizada:
            rel_practica = ruta_normalizada[len('extracciones/'):]
            practica_path = _resolver_ruta_usuario(rel_practica)
            print(f"📂 Buscando práctica en: {practica_path}")
            print(f"📂 Existe: {practica_path.exists()}")
            
            if practica_path.is_file():
                with open(practica_path, 'r', encoding='utf-8') as f:
                    practica_data = json.load(f)
                
                # Formatear el contenido de la práctica de forma legible
                titulo = practica_data.get('titulo', practica_data.get('carpeta_nombre', 'Sin título'))
                porcentaje = practica_data.get('porcentaje', 0)
                fecha = practica_data.get('fecha_completado', 'Sin fecha')
                
                contenido = f"# Práctica: {titulo}\n\n"
                contenido += f"**Fecha:** {fecha}\n"
                contenido += f"**Puntuación:** {porcentaje:.1f}%\n\n"
                contenido += f"## Preguntas\n\n"
                
                # Agregar preguntas y respuestas
                resultados = practica_data.get('resultados', [])
                preguntas_correctas = []
                preguntas_incorrectas = []
                
                for idx, resultado in enumerate(resultados, 1):
                    pregunta = resultado.get('pregunta', 'Sin pregunta')
                    respuesta_usuario = resultado.get('respuesta_usuario', 'Sin respuesta')
                    respuesta_correcta = resultado.get('respuesta_correcta', 'Sin respuesta correcta')
                    puntos = resultado.get('puntos', 0)
                    puntos_maximos = resultado.get('puntos_maximos', 0)
                    
                    # Determinar si fue correcta o incorrecta
                    es_correcta = puntos == puntos_maximos and puntos > 0
                    estado = "✅ CORRECTA" if es_correcta else "❌ INCORRECTA"
                    
                    # Clasificar
                    if es_correcta:
                        preguntas_correctas.append(f"{idx}. {pregunta}")
                    else:
                        preguntas_incorrectas.append(f"{idx}. {pregunta}")
                    
                    contenido += f"### {idx}. {pregunta} [{estado}]\n\n"
                    contenido += f"**Tu respuesta:** {respuesta_usuario}\n\n"
                    contenido += f"**Respuesta correcta:** {respuesta_correcta}\n\n"
                    contenido += f"**Puntos obtenidos:** {puntos}/{puntos_maximos}\n\n"
                    
                    if resultado.get('feedback'):
                        contenido += f"**Feedback:**\n{resultado['feedback']}\n\n"
                    
                    contenido += "---\n\n"
                
                # Agregar resumen al final
                contenido += "## 📊 Resumen\n\n"
                contenido += f"**Preguntas correctas ({len(preguntas_correctas)}):**\n"
                if preguntas_correctas:
                    for preg in preguntas_correctas:
                        contenido += f"- {preg}\n"
                else:
                    contenido += "- Ninguna\n"
                
                contenido += f"\n**Preguntas incorrectas ({len(preguntas_incorrectas)}):**\n"
                if preguntas_incorrectas:
                    for preg in preguntas_incorrectas:
                        contenido += f"- {preg}\n"
                else:
                    contenido += "- Ninguna\n"
                
                return {
                    'success': True,
                    'contenido': contenido,
                    'ruta': ruta,
                    'tamaño': len(contenido)
                }
            raise HTTPException(status_code=404, detail="Práctica no encontrada")
        
        # Ruta normal del sistema de archivos
        if "\x00" in str(ruta or ""):
            raise HTTPException(status_code=400, detail="Ruta de archivo no valida.")
        try:
            rel_ruta, ruta_completa = _mobile_sync_path(ruta)
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        if not rel_ruta or ruta_completa == _extracciones_usuario().resolve():
            raise HTTPException(status_code=400, detail="Ruta de archivo no valida.")
        if any(part.startswith(".examinator-") for part in rel_ruta.split("/")) or ruta_completa.name.startswith(".examinator-"):
            raise HTTPException(status_code=404, detail="Archivo no encontrado")
        
        if not ruta_completa.exists():
            raise HTTPException(status_code=404, detail="Archivo no encontrado")
        
        if not ruta_completa.is_file():
            raise HTTPException(status_code=400, detail="La ruta no es un archivo")
        
        # Leer contenido según extensión
        try:
            if ruta_completa.suffix == '.pdf':
                contenido = obtener_texto(str(ruta_completa))
            elif ruta_completa.suffix in ['.txt', '.md', '.html', '.json']:
                with open(ruta_completa, 'r', encoding='utf-8') as f:
                    contenido = f.read()
            else:
                with open(ruta_completa, 'r', encoding='utf-8', errors='ignore') as f:
                    contenido = f.read()
            
            return {
                'success': True,
                'contenido': contenido,
                'ruta': ruta,
                'tamaño': len(contenido)
            }
        except Exception as e:
            print(f"❌ Error leyendo archivo {ruta}: {e}")
            raise HTTPException(status_code=500, detail=f"Error al leer archivo: {str(e)}")
            
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error en leer-contenido: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ========== ENDPOINTS DE NAVEGACIÓN DE CARPETAS ==========

@app.get("/api/carpetas")
async def listar_carpetas(ruta: str = ""):
    """Lista todas las carpetas en una ruta específica"""
    try:
        carpetas = _cursos_db_usuario().listar_carpetas(ruta)
        documentos = _cursos_db_usuario().listar_documentos(ruta)
        return {
            "ruta_actual": ruta,
            "carpetas": carpetas,
            "documentos": documentos
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/cursos/carpetas")
async def listar_carpetas_cursos(ruta: str = ""):
    """Lista carpetas de cursos (alias de /api/carpetas)"""
    result = await listar_carpetas(ruta)
    # Agregar num_archivos como alias de num_documentos para compatibilidad
    for carpeta in result.get('carpetas', []):
        if 'num_documentos' in carpeta and 'num_archivos' not in carpeta:
            carpeta['num_archivos'] = carpeta['num_documentos']
    return result


@app.post("/api/carpetas")
async def crear_carpeta(datos: dict):
    """Crea una nueva carpeta"""
    ruta_padre = datos.get("ruta_padre", "")
    nombre = datos.get("nombre")
    
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre de la carpeta es requerido")
    
    try:
        resultado = _cursos_db_usuario().crear_carpeta(ruta_padre, nombre)
        return {"success": True, **resultado}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/carpetas")
async def eliminar_carpeta(ruta: str, forzar: bool = False):
    """Elimina una carpeta (forzar=true elimina con contenido)"""
    try:
        if _cursos_db_usuario().eliminar_carpeta(ruta, forzar=forzar):
            return {"success": True, "mensaje": "Carpeta eliminada"}
        raise HTTPException(status_code=404, detail="Carpeta no encontrada")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.put("/api/carpetas/renombrar")
async def renombrar_carpeta(data: dict):
    """Renombra una carpeta de cursos"""
    ruta_actual = data.get("ruta_actual", "").strip()
    nuevo_nombre = data.get("nuevo_nombre", "").strip()
    
    if not ruta_actual:
        raise HTTPException(status_code=400, detail="La ruta actual no puede estar vacía")
    
    if not nuevo_nombre:
        raise HTTPException(status_code=400, detail="El nuevo nombre no puede estar vacío")
    
    try:
        # Usar el método de base de datos para renombrar
        resultado = _cursos_db_usuario().renombrar_carpeta(ruta_actual, nuevo_nombre)
        return {"success": True, **resultado}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/carpetas/mover")
async def mover_carpeta(datos: dict):
    """Mueve una carpeta a otra ubicación"""
    ruta_origen = datos.get("ruta_origen")
    ruta_destino = datos.get("ruta_destino", "")
    
    if not ruta_origen:
        raise HTTPException(status_code=400, detail="La ruta de origen es requerida")
    
    try:
        resultado = _cursos_db_usuario().mover_carpeta(ruta_origen, ruta_destino)
        return {"success": True, **resultado}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/documentos")
async def eliminar_documento(ruta: str):
    """Elimina un documento"""
    try:
        if _cursos_db_usuario().eliminar_documento(ruta):
            return {"success": True, "mensaje": "Documento eliminado"}
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.put("/api/documentos/renombrar")
async def renombrar_documento(data: dict):
    """Renombra un documento"""
    ruta_actual = data.get("ruta_actual", "").strip()
    nuevo_nombre = data.get("nuevo_nombre", "").strip()
    
    print(f"🔄 Renombrar documento:")
    print(f"   Ruta actual: {ruta_actual}")
    print(f"   Nuevo nombre: {nuevo_nombre}")
    
    if not ruta_actual:
        raise HTTPException(status_code=400, detail="La ruta actual no puede estar vacía")
    
    if not nuevo_nombre:
        raise HTTPException(status_code=400, detail="El nuevo nombre no puede estar vacío")
    
    try:
        resultado = _cursos_db_usuario().renombrar_documento(ruta_actual, nuevo_nombre)
        print(f"   ✅ Resultado: {resultado}")
        return {"success": True, **resultado}
    except ValueError as e:
        print(f"   ❌ Error: {e}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/arbol")
async def obtener_arbol():
    """Obtiene el árbol completo de carpetas"""
    try:
        return _cursos_db_usuario().obtener_arbol()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/carpetas/info")
async def obtener_info_carpeta(ruta: str = ""):
    """Obtiene información detallada de una carpeta específica"""
    try:
        # listar_carpetas retorna una lista de dicts, listar_documentos otra lista
        subcarpetas = _cursos_db_usuario().listar_carpetas(ruta)
        documentos = _cursos_db_usuario().listar_documentos(ruta)
        
        return {
            "num_documentos": len(documentos),
            "num_subcarpetas": len(subcarpetas),
            "ruta": ruta
        }
    except Exception as e:
        print(f"❌ Error obteniendo info de carpeta: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/carpetas/archivos-recursivos")
async def obtener_archivos_recursivos(ruta: str = ""):
    """Obtiene todos los archivos .txt recursivamente de una carpeta y sus subcarpetas"""
    try:
        print(f"\n{'='*70}")
        print(f"📂 OBTENER ARCHIVOS RECURSIVOS")
        print(f"{'='*70}")
        print(f"📁 Ruta: {ruta}")
        
        archivos = _cursos_db_usuario().listar_documentos_recursivo(ruta)
        print(f"📚 Archivos encontrados: {len(archivos)}")
        
        return {
            "archivos": archivos,
            "total": len(archivos)
        }
    except Exception as e:
        print(f"❌ Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/generar_examen_bloque")
async def generar_examen_bloque(datos: dict):
    """Genera preguntas para un bloque de archivos"""
    print(f"\n{'='*70}")
    print(f"📝 GENERAR EXAMEN POR BLOQUE")
    print(f"{'='*70}")
    
    archivos = datos.get("archivos", [])
    config = datos.get("config", {})
    
    num_multiple = config.get("num_multiple", 2)
    num_corta = config.get("num_corta", 1)
    num_vf = config.get("num_vf", 1)
    num_desarrollo = config.get("num_desarrollo", 1)
    
    print(f"📚 Archivos en bloque: {len(archivos)}")
    print(f"📊 Config: M={num_multiple}, C={num_corta}, VF={num_vf}, D={num_desarrollo}")
    
    if not archivos:
        raise HTTPException(status_code=400, detail="No se especificaron archivos")
    
    if generador_actual is None:
        raise HTTPException(status_code=500, detail="Modelo no inicializado")
    
    try:
        # ESTRATEGIA: Generar preguntas por archivo individualmente
        # Esto evita que el modelo se quede sin tokens con exámenes grandes
        
        # Leer contenido de cada archivo
        archivos_contenido = []
        for archivo_obj in archivos:
            try:
                if isinstance(archivo_obj, dict):
                    ruta_archivo = archivo_obj.get('ruta', archivo_obj.get('nombre', ''))
                else:
                    ruta_archivo = archivo_obj
                
                resultado = _cursos_db_usuario().obtener_contenido_documento(ruta_archivo)
                if resultado and 'contenido' in resultado:
                    contenido_texto = resultado['contenido']
                    nombre_archivo = Path(ruta_archivo).stem
                    archivos_contenido.append({
                        'nombre': nombre_archivo,
                        'ruta': ruta_archivo,
                        'contenido': contenido_texto,
                        'chars': len(contenido_texto)
                    })
                    print(f"  ✅ Leído: {nombre_archivo} ({len(contenido_texto)} chars)")
            except Exception as e:
                print(f"  ⚠️  Error leyendo {archivo_obj}: {e}")
        
        if not archivos_contenido:
            raise HTTPException(status_code=404, detail="No se pudo leer el contenido de los archivos")
        
        # Calcular total de caracteres
        total_chars = sum(a['chars'] for a in archivos_contenido)
        print(f"📄 Contenido total: {total_chars} caracteres en {len(archivos_contenido)} archivos")
        
        # Calcular distribución proporcional de preguntas por archivo
        total_preguntas = num_multiple + num_corta + num_vf + num_desarrollo
        
        print(f"\n🎯 Estrategia: Generar {total_preguntas} preguntas desde {len(archivos_contenido)} archivos")
        
        todas_preguntas = []
        
        for idx, archivo_info in enumerate(archivos_contenido, 1):
            # Calcular proporción de preguntas para este archivo
            proporcion = archivo_info['chars'] / total_chars
            preguntas_este_archivo = max(3, round(total_preguntas * proporcion * 2.0))  # Generar 100% más (x2)
            
            # Distribuir tipos de preguntas proporcionalmente
            num_preguntas_archivo = {
                'mcq': max(0, round(preguntas_este_archivo * 0.5)),  # 50% MCQ
                'short_answer': max(0, round(preguntas_este_archivo * 0.2)),  # 20% cortas
                'true_false': max(0, round(preguntas_este_archivo * 0.2)),  # 20% V/F
                'open_question': max(0, round(preguntas_este_archivo * 0.1))  # 10% desarrollo
            }
            
            total_calculado = sum(num_preguntas_archivo.values())
            if total_calculado < preguntas_este_archivo:
                num_preguntas_archivo['mcq'] += (preguntas_este_archivo - total_calculado)
            
            print(f"\n  📝 Archivo {idx}/{len(archivos_contenido)}: {archivo_info['nombre']}")
            print(f"     Proporción: {proporcion*100:.1f}% ({archivo_info['chars']} chars)")
            print(f"     Generando ~{sum(num_preguntas_archivo.values())} preguntas (variedad de tipos)")
            
            # Generar preguntas para este archivo
            contenido_formateado = f"=== {archivo_info['nombre']} ===\n{archivo_info['contenido']}"
            preguntas_archivo = generador_actual.generar_examen(contenido_formateado, num_preguntas_archivo)
            
            print(f"     ✅ Obtenidas: {len(preguntas_archivo)} preguntas")
            todas_preguntas.extend(preguntas_archivo)
        
        # Mezclar todas las preguntas para variedad
        import random
        random.shuffle(todas_preguntas)
        
        print(f"\n📊 Resumen de generación:")
        print(f"   Total obtenido: {len(todas_preguntas)} preguntas")
        print(f"   Total solicitado: {total_preguntas}")
        
        # Contar por tipo lo que tenemos
        contador_tipos = {}
        for p in todas_preguntas:
            tipo = p.tipo
            contador_tipos[tipo] = contador_tipos.get(tipo, 0) + 1
        
        print(f"   Distribución obtenida: {contador_tipos}")
        
        # Seleccionar las necesarias respetando proporción solicitada
        preguntas_finales = []
        tipos_necesarios = {
            'mcq': num_multiple,
            'short_answer': num_corta,
            'true_false': num_vf,
            'open_question': num_desarrollo
        }
        
        # Separar por tipo con normalización
        preguntas_por_tipo = {
            'mcq': [],
            'short_answer': [],
            'true_false': [],
            'open_question': []
        }
        
        # Mapeo de tipos para normalizar
        mapeo_tipos = {
            'mcq': 'mcq',
            'multiple': 'mcq',
            'true_false': 'true_false',
            'verdadero_falso': 'true_false',
            'verdadero-falso': 'true_false',
            'short_answer': 'short_answer',
            'corta': 'short_answer',
            'respuesta_corta': 'short_answer',
            'open_question': 'open_question',
            'desarrollo': 'open_question'
        }
        
        for p in todas_preguntas:
            tipo_normalizado = mapeo_tipos.get(p.tipo, p.tipo)
            if tipo_normalizado in preguntas_por_tipo:
                preguntas_por_tipo[tipo_normalizado].append(p)
            else:
                print(f"   ⚠️  Tipo desconocido ignorado: '{p.tipo}' (no está en el mapeo)")
        
        print(f"\n📋 Preguntas por tipo (normalizadas):")
        for tipo, lista in preguntas_por_tipo.items():
            if lista:
                print(f"   {tipo}: {len(lista)} disponibles")
        
        # Tomar las necesarias de cada tipo
        for tipo, cantidad in tipos_necesarios.items():
            disponibles = preguntas_por_tipo.get(tipo, [])
            random.shuffle(disponibles)  # Aleatorizar dentro del tipo
            tomadas = disponibles[:cantidad]
            preguntas_finales.extend(tomadas)
            print(f"   {tipo}: tomadas {len(tomadas)}/{cantidad} (disponibles: {len(disponibles)})")
            if len(tomadas) < cantidad:
                print(f"      ⚠️  Faltan {cantidad - len(tomadas)} preguntas de tipo '{tipo}'")
        
        # Si aún faltan, completar con las que sobran
        if len(preguntas_finales) < total_preguntas:
            faltantes = total_preguntas - len(preguntas_finales)
            print(f"\n  🔄 Completando {faltantes} preguntas faltantes...")
            
            # Tomar de las que sobraron
            usadas = set(id(p) for p in preguntas_finales)
            sobrantes = [p for p in todas_preguntas if id(p) not in usadas]
            random.shuffle(sobrantes)
            preguntas_finales.extend(sobrantes[:faltantes])
        
        # Mezclar resultado final
        random.shuffle(preguntas_finales)
        
        # Limitar al total solicitado
        preguntas = preguntas_finales[:total_preguntas]
        
        print(f"\n✅ Total final: {len(preguntas)} preguntas generadas")
        
        # Mapear tipos de pregunta al formato esperado por la UI
        tipo_map = {
            'mcq': 'multiple',
            'short_answer': 'corta',
            'true_false': 'verdadero-falso',
            'open_question': 'desarrollo'
        }
        
        preguntas_dict = []
        for p in preguntas:
            pregunta_dict = p.to_dict()
            # Mapear el tipo al formato de la UI
            if pregunta_dict['tipo'] in tipo_map:
                pregunta_dict['tipo'] = tipo_map[pregunta_dict['tipo']]
            preguntas_dict.append(pregunta_dict)
        
        return {
            "preguntas": preguntas_dict,
            "total": len(preguntas_dict)
        }
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error generando examen: {str(e)}")


@app.get("/api/arbol_antiguo")
async def obtener_arbol_antiguo(ruta: str = "", profundidad: int = 3):
    """Obtiene el árbol completo de carpetas y documentos"""
    try:
        arbol = _cursos_db_usuario().obtener_arbol(ruta, max_depth=profundidad)
        return arbol
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/buscar")
async def buscar_documentos(q: str):
    """Busca documentos por nombre"""
    if not q or len(q) < 2:
        raise HTTPException(status_code=400, detail="La búsqueda debe tener al menos 2 caracteres")
    
    try:
        resultados = _cursos_db_usuario().buscar_documentos(q)
        return {"query": q, "resultados": resultados, "total": len(resultados)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# =============================================================================
# 🔍 CONTROL DEL BUSCADOR IA (Lazy Load)
# =============================================================================

# Variable global para rastrear el proceso del buscador
_buscador_proceso = None

def _detectar_gpu_sistema():
    """Detecta si hay GPU NVIDIA disponible en el sistema"""
    try:
        resultado = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=5
        )
        if resultado.returncode == 0 and resultado.stdout.strip():
            return {"gpu_disponible": True, "nombre": resultado.stdout.strip()}
    except:
        pass
    return {"gpu_disponible": False, "nombre": None}

def _verificar_buscador_corriendo():
    """Verifica si el buscador está corriendo haciendo ping al endpoint de estado"""
    try:
        resp = requests.get("http://localhost:5001/api/estado", timeout=2)
        if resp.status_code == 200:
            return resp.json()
    except:
        pass
    return None

def _verificar_dependencias_buscador():
    """Verifica si las dependencias del buscador están instaladas"""
    try:
        import sentence_transformers
        import faiss
        import rank_bm25
        return True
    except ImportError:
        return False

def _instalar_dependencias_buscador(con_gpu: bool = False):
    """Instala las dependencias necesarias para el buscador"""
    base_dir = Path(__file__).parent
    venv_python = base_dir / "venv" / "Scripts" / "python.exe"
    
    if not venv_python.exists():
        venv_python = sys.executable
    
    # Dependencias base (CPU)
    deps_base = ["sentence-transformers", "faiss-cpu", "rank-bm25", "PyPDF2"]
    
    try:
        for dep in deps_base:
            subprocess.run(
                [str(venv_python), "-m", "pip", "install", dep, "-q"],
                capture_output=True,
                timeout=300
            )
        
        # Si con GPU y hay GPU disponible, instalar faiss-gpu y torch con CUDA
        if con_gpu:
            gpu_info = _detectar_gpu_sistema()
            if gpu_info["gpu_disponible"]:
                subprocess.run(
                    [str(venv_python), "-m", "pip", "install", "torch", "--index-url", 
                     "https://download.pytorch.org/whl/cu121", "-q"],
                    capture_output=True,
                    timeout=600
                )
        
        return True
    except Exception as e:
        print(f"❌ Error instalando dependencias: {e}")
        return False


@app.get("/api/buscador/estado")
async def estado_buscador():
    """
    Verifica el estado del buscador IA.
    Retorna si está corriendo, si hay GPU, y si las dependencias están instaladas.
    """
    estado_servidor = _verificar_buscador_corriendo()
    deps_instaladas = _verificar_dependencias_buscador()
    gpu_info = _detectar_gpu_sistema()
    
    if estado_servidor:
        return {
            "corriendo": True,
            "dependencias_instaladas": deps_instaladas,
            "gpu_disponible": gpu_info["gpu_disponible"],
            "gpu_nombre": gpu_info.get("nombre"),
            "servidor": estado_servidor
        }
    else:
        return {
            "corriendo": False,
            "dependencias_instaladas": deps_instaladas,
            "gpu_disponible": gpu_info["gpu_disponible"],
            "gpu_nombre": gpu_info.get("nombre"),
            "servidor": None
        }


@app.post("/api/buscador/iniciar")
async def iniciar_buscador(datos: dict = None):
    """
    Inicia el buscador IA si no está corriendo.
    
    Parámetros opcionales:
    - instalar_deps: bool - si True, instala dependencias si faltan
    - con_gpu: bool - si True, intenta instalar con soporte GPU
    """
    global _buscador_proceso
    
    datos = datos or {}
    instalar_deps = datos.get("instalar_deps", True)
    con_gpu = datos.get("con_gpu", False)
    
    # Verificar si ya está corriendo
    estado = _verificar_buscador_corriendo()
    if estado:
        return {
            "success": True,
            "mensaje": "El buscador ya estaba corriendo",
            "servidor": estado
        }
    
    # Verificar dependencias
    if not _verificar_dependencias_buscador():
        if instalar_deps:
            print("📦 Instalando dependencias del buscador...")
            if not _instalar_dependencias_buscador(con_gpu=con_gpu):
                raise HTTPException(
                    status_code=500, 
                    detail="No se pudieron instalar las dependencias. Instala manualmente: pip install sentence-transformers faiss-cpu rank-bm25"
                )
        else:
            raise HTTPException(
                status_code=400,
                detail="Las dependencias del buscador no están instaladas. Usa instalar_deps=True para instalarlas automáticamente."
            )
    
    # Iniciar el buscador como subproceso
    base_dir = Path(__file__).parent
    venv_python = base_dir / "venv" / "Scripts" / "python.exe"
    buscador_script = base_dir / "api_buscador.py"
    
    if not venv_python.exists():
        venv_python = sys.executable
    
    if not buscador_script.exists():
        raise HTTPException(status_code=500, detail="No se encontró api_buscador.py")
    
    try:
        # Iniciar en segundo plano (sin ventana en Windows)
        startupinfo = None
        if sys.platform == "win32":
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            startupinfo.wShowWindow = subprocess.SW_HIDE
        
        _buscador_proceso = subprocess.Popen(
            [str(venv_python), str(buscador_script)],
            cwd=str(base_dir),
            startupinfo=startupinfo,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL
        )
        
        # Esperar con reintentos progresivos - el modelo puede tardar en cargar
        intentos_maximos = 10
        segundos_entre_intentos = 2
        
        for intento in range(intentos_maximos):
            await asyncio.sleep(segundos_entre_intentos)
            estado_nuevo = _verificar_buscador_corriendo()
            if estado_nuevo:
                return {
                    "success": True,
                    "mensaje": f"Buscador iniciado correctamente (tardó ~{(intento+1)*segundos_entre_intentos}s)",
                    "servidor": estado_nuevo
                }
            # Aumentar tiempo de espera progresivamente
            if intento > 3:
                segundos_entre_intentos = 3
        
        # Si llegamos aquí, el buscador no respondió pero puede estar cargando
        return {
            "success": True,
            "mensaje": "⏳ Buscador iniciándose... El modelo puede tardar 30-60 segundos en cargar. Intenta buscar en unos segundos.",
            "servidor": {"status": "starting", "url": "http://localhost:5001"},
            "warning": "El buscador está cargando el modelo de embeddings. Esto puede tardar la primera vez."
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error al iniciar buscador: {str(e)}")


def _terminar_puerto_windows(puerto: int) -> None:
    res = subprocess.run(
        ["netstat", "-ano", "-p", "TCP"],
        capture_output=True,
        text=True,
        check=False,
    )
    pids = set()
    sufijo = f":{puerto}"
    for linea in res.stdout.splitlines():
        partes = linea.split()
        if (
            len(partes) >= 5
            and partes[3].upper() == "LISTENING"
            and partes[1].endswith(sufijo)
            and partes[4].isdigit()
        ):
            pid = partes[4]
            if int(pid) > 0:
                pids.add(pid)

    for pid in pids:
        subprocess.run(
            ["taskkill", "/PID", pid, "/T", "/F"],
            capture_output=True,
            check=False,
        )


@app.post("/api/buscador/detener")
async def detener_buscador():
    """Detiene el buscador IA si está corriendo"""
    global _buscador_proceso

    # Verificar si está corriendo
    if not _verificar_buscador_corriendo():
        return {"success": True, "mensaje": "El buscador no estaba corriendo"}

    try:
        # 1. Intentar terminar primero el proceso hijo directo
        if _buscador_proceso is not None:
            if _buscador_proceso.poll() is None:
                _buscador_proceso.terminate()
                try:
                    _buscador_proceso.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    _buscador_proceso.kill()
                    _buscador_proceso.wait(timeout=2)
            _buscador_proceso = None

        # 2. Respaldo en Windows solo si el puerto 5001 sigue activo
        if sys.platform == "win32" and _verificar_buscador_corriendo():
            _terminar_puerto_windows(5001)

        await asyncio.sleep(1)

        # Verificar que se detuvo
        if not _verificar_buscador_corriendo():
            return {"success": True, "mensaje": "Buscador detenido correctamente"}
        else:
            return {"success": False, "mensaje": "El buscador sigue corriendo"}

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error al detener buscador: {str(e)}")


@app.get("/api/documentos/contenido")
async def obtener_contenido_documento(ruta: str):
    """Obtiene el contenido de un documento"""
    try:
        # Obtener solo el nombre del archivo
        nombre_archivo = Path(ruta).name
        print(f"📄 Cargando: {nombre_archivo}")
        
        contenido = _cursos_db_usuario().obtener_contenido_documento(ruta)
        return contenido
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/documentos/descargar")
async def descargar_documento(ruta: str):
    try:
        _, target = _mobile_sync_path(ruta)
        if not target.is_file():
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        return FileResponse(target, filename=target.name)
    except HTTPException:
        raise
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.put("/api/documentos/contenido")
async def actualizar_contenido_documento(data: dict):
    """Actualiza el contenido de un documento"""
    ruta = data.get("ruta", "").strip()
    contenido = data.get("contenido", "")
    
    if not ruta:
        raise HTTPException(status_code=400, detail="La ruta no puede estar vacía")
    
    try:
        resultado = _cursos_db_usuario().actualizar_contenido_documento(ruta, contenido)
        return {"success": True, **resultado}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/generar-examen")
async def generar_examen(datos: dict):
    """Genera un examen basado en contenido de documentos"""
    global generador_actual, progreso_generacion
    
    # DEBUG: Imprimir datos recibidos
    print(f"\n{'='*60}")
    print(f"🔍 DEBUG - Datos recibidos en /api/generar-examen:")
    print(f"   Keys: {list(datos.keys())}")
    print(f"   num_multiple: {datos.get('num_multiple')} (tipo: {type(datos.get('num_multiple'))})")
    print(f"   num_corta: {datos.get('num_corta')} (tipo: {type(datos.get('num_corta'))})")
    print(f"   num_desarrollo: {datos.get('num_desarrollo')} (tipo: {type(datos.get('num_desarrollo'))})")
    print(f"   num_verdadero_falso: {datos.get('num_verdadero_falso')} (tipo: {type(datos.get('num_verdadero_falso'))})")
    print(f"{'='*60}\n")
    
    contenido = datos.get("contenido")
    if not contenido:
        raise HTTPException(status_code=400, detail="Falta el contenido para generar el examen")

    prompt_personalizado = datos.get("prompt_personalizado", "")
    prompt_sistema = datos.get("prompt_sistema", None)  # Prompt completo del sistema si se proporciona
    num_multiple = datos.get("num_multiple", 5)
    num_corta = datos.get("num_corta", 3)
    num_desarrollo = datos.get("num_desarrollo", 2)
    num_verdadero_falso = datos.get("num_verdadero_falso", 0)
    session_id = datos.get("session_id", str(uuid.uuid4()))
    
    # Cargar ajustes avanzados desde config
    config = cargar_config()
    ajustes = config.get("ajustes_avanzados", {
        "n_ctx": 4096,
        "temperature": 0.7,
        "max_tokens": 512
    })
    
    # Extraer nombres de archivos del contenido
    import re
    archivos = re.findall(r'=== (.+?) ===', contenido)
    
    print(f"\n{'='*60}")
    print(f"📝 Solicitud de generación de examen (Session: {session_id})")
    print(f"📊 Configuración de preguntas:")
    if num_multiple > 0:
        print(f"   • Opción múltiple: {num_multiple}")
    if num_verdadero_falso > 0:
        print(f"   • Verdadero/Falso: {num_verdadero_falso}")
    if num_corta > 0:
        print(f"   • Corta: {num_corta}")
    if num_desarrollo > 0:
        print(f"   • Desarrollo: {num_desarrollo}")
    print(f"\n🎮 Motor de IA:")
    if generador_actual and hasattr(generador_actual, 'usar_ollama') and generador_actual.usar_ollama:
        print(f"   ✅ USANDO GPU - Ollama")
        print(f"   🎯 Modelo: {generador_actual.modelo_ollama}")
        print(f"   💡 GPU activada automáticamente")
    else:
        print(f"   ⚠️  Usando llama-cpp-python")
    print(f"\n⚙️ Configuración del modelo:")
    print(f"   • Temperatura: {ajustes.get('temperature', 0.7)}")
    print(f"   • Tokens máximos: {ajustes.get('max_tokens', 512)}")
    print(f"   • Contexto (n_ctx): {ajustes.get('n_ctx', 4096)} tokens")
    print(f"   • Top P: 0.9")
    print(f"   • Repetición: 1.15")
    print(f"\n📄 Longitud del contenido: {len(contenido)} caracteres")
    if archivos:
        print(f"📚 Archivos cargados en contexto ({len(archivos)}):")
        for i, archivo in enumerate(archivos, 1):
            print(f"   {i}. 📄 {archivo}")
    if prompt_personalizado:
        print(f"💬 Prompt personalizado: {prompt_personalizado[:100]}...")
    if prompt_sistema:
        print(f"🎨 Prompt sistema personalizado recibido: {len(prompt_sistema)} caracteres")
        print(f"   Primeros 100 caracteres: {prompt_sistema[:100]}...")
    else:
        print(f"📋 Usando prompt del sistema predeterminado")
    print(f"{'='*60}\n")
    
    # Inicializar progreso
    progreso_generacion[session_id] = {
        'progreso': 0,
        'mensaje': 'Iniciando generación...',
        'completado': False,
        'error': None
    }
    
    def callback_progreso(progreso: int, mensaje: str):
        """Callback para actualizar el progreso"""
        progreso_generacion[session_id] = {
            'progreso': progreso,
            'mensaje': mensaje,
            'completado': False,
            'error': None
        }
        print(f"📊 Progreso {progreso}%: {mensaje}")
    
    try:
        # Recargar generador con la configuración actual
        callback_progreso(5, "Cargando modelo de IA...")
        config = cargar_config()
        modelo_ollama = obtener_modelo_ollama_activo()  # Dinámico
        usar_ollama = config.get("usar_ollama", True)
        modelo_path = config.get("modelo_path")
        gpu_layers = _capas_gpu_para_motor(usar_ollama, ajustes)
        
        print(f"📦 Configuración actual:")
        print(f"   • Usar Ollama: {usar_ollama}")
        if usar_ollama:
            print(f"   • Modelo Ollama: {modelo_ollama}")
        else:
            print(f"   • Modelo GGUF: {modelo_path}")
            print(f"   • GPU Layers: {gpu_layers}")
        
        # Crear generador con la configuración actual
        if usar_ollama:
            print(f"🔄 Cargando modelo Ollama: {modelo_ollama}")
            generador_actual = GeneradorUnificado(
                usar_ollama=True,
                modelo_ollama=modelo_ollama,
                n_gpu_layers=gpu_layers
            )
        else:
            print(f"🔄 Cargando modelo GGUF: {modelo_path}")
            generador_actual = GeneradorUnificado(
                usar_ollama=False,
                modelo_path_gguf=modelo_path,
                n_gpu_layers=gpu_layers
            )
        
        # Generar preguntas (claves normalizadas para coincidir con el generador)
        num_preguntas = {
            'mcq': num_multiple,
            'true_false': num_verdadero_falso,
            'short_answer': num_corta,
            'open_question': num_desarrollo
        }
        
        callback_progreso(10, "Preparando generación de preguntas...")
        print("🤖 Generando preguntas con IA en DOS PASOS...")
        preguntas = generador_actual.generar_examen(
            contenido, 
            num_preguntas,
            ajustes_modelo=ajustes,
            callback_progreso=callback_progreso,
            archivos=archivos,  # Pasar lista de archivos
            session_id=session_id  # Pasar session_id para el log
        )
        print(f"✅ Generadas {len(preguntas)} preguntas exitosamente")
        
        # Convertir a JSON y normalizar directamente al estándar de Spaced Repetition
        callback_progreso(95, "Finalizando...")
        print(f"🔄 Normalizando {len(preguntas)} preguntas para Spaced Repetition...")
        preguntas_json = [
            normalizar_pregunta_spaced_repetition(p.to_dict())
            for p in preguntas
        ]
        print(f"✅ Preguntas normalizadas con campos de repetición espaciada")
        
        # Marcar como completado
        progreso_generacion[session_id] = {
            'progreso': 100,
            'mensaje': 'Examen generado exitosamente',
            'completado': True,
            'error': None
        }
        
        resultado = {
            "success": True,
            "session_id": session_id,
            "preguntas": preguntas_json,
            "total_preguntas": len(preguntas),
            "puntos_totales": sum(p['puntos'] for p in preguntas_json)
        }
        
        print(f"✅ Examen generado: {resultado['total_preguntas']} preguntas, {resultado['puntos_totales']} puntos totales\n")
        return resultado
        
    except Exception as e:
        import traceback
        print(f"\n❌ ERROR generando examen:")
        print(f"   Tipo: {type(e).__name__}")
        print(f"   Mensaje: {str(e)}")
        print(f"   Traceback:")
        traceback.print_exc()
        print(f"{'='*60}\n")
        
        # Marcar progreso como error
        if session_id in progreso_generacion:
            progreso_generacion[session_id] = {
                'progreso': 0,
                'mensaje': f'Error: {str(e)}',
                'completado': True,
                'error': str(e)
            }
        
        raise HTTPException(status_code=500, detail=f"Error al generar examen: {str(e)}")

@app.get("/api/progreso-examen/{session_id}")
async def obtener_progreso_examen(session_id: str):
    """Endpoint SSE para streaming de progreso de generación de examen"""
    async def event_generator():
        try:
            while True:
                # Obtener progreso actual
                if session_id in progreso_generacion:
                    progreso = progreso_generacion[session_id]
                    
                    # Enviar evento SSE
                    data = json.dumps({
                        'progreso': progreso['progreso'],
                        'mensaje': progreso['mensaje'],
                        'completado': progreso['completado'],
                        'error': progreso['error']
                    })
                    yield f"data: {data}\n\n"
                    
                    # Si está completado (exitoso o error), terminar stream
                    if progreso['completado']:
                        # Limpiar progreso después de 5 segundos
                        await asyncio.sleep(5)
                        if session_id in progreso_generacion:
                            del progreso_generacion[session_id]
                        break
                else:
                    # Si no existe la sesión, enviar progreso inicial
                    data = json.dumps({
                        'progreso': 0,
                        'mensaje': 'Esperando inicio...',
                        'completado': False,
                        'error': None
                    })
                    yield f"data: {data}\n\n"
                
                # Esperar un poco antes de la siguiente actualización
                await asyncio.sleep(0.5)
                
        except asyncio.CancelledError:
            # Cliente desconectó
            print(f"🔌 Cliente desconectado del stream de progreso: {session_id}")
            if session_id in progreso_generacion:
                del progreso_generacion[session_id]
    
    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )


@app.post("/api/generar_practica")
async def generar_practica(datos: dict):
    """Genera flashcards/prácticas basadas en contenido de documentos"""
    global generador_actual, progreso_generacion
    
    print(f"\n{'='*60}")
    print(f"🎯 DEBUG - Datos recibidos en /api/generar_practica:")
    print(f"   Keys: {list(datos.keys())}")
    print(f"{'='*60}\n")
    
    # Extraer parámetros
    ruta = datos.get("ruta")
    prompt = datos.get("prompt", "")
    tipo_flashcard = datos.get("tipo_flashcard", "respuesta_corta")
    tipo_caso = datos.get("tipo_caso", "decision")
    session_id = datos.get("session_id", str(uuid.uuid4()))
    
    # 🔥 NUEVOS PARÁMETROS PARA MÚLTIPLES DOCUMENTOS
    documentos = datos.get("documentos", [])  # Array de rutas de documentos
    tipo_fuente = datos.get("tipo_fuente", "carpeta")  # 'carpeta' o 'documento'
    
    print(f"📚 Tipo de fuente: {tipo_fuente}")
    print(f"📄 Documentos recibidos: {documentos}")
    print(f"📄 Cantidad de documentos: {len(documentos)}")
    print(f"🔍 Tipo de documentos: {type(documentos)}")
    if documentos:
        print(f"   Primer documento: {documentos[0] if len(documentos) > 0 else 'N/A'}")
    
    # Contadores de tipos de preguntas
    num_flashcards = datos.get("num_flashcards", 0)
    num_mcq = datos.get("num_mcq", 0)
    num_verdadero_falso = datos.get("num_verdadero_falso", 0)
    num_cloze = datos.get("num_cloze", 0)
    cloze_transferencia_conceptual = datos.get("cloze_transferencia_conceptual", False)  # 🧠 Modo transferencia conceptual
    num_respuesta_corta = datos.get("num_respuesta_corta", 0)
    num_open_question = datos.get("num_open_question", 0)
    num_caso_estudio = datos.get("num_caso_estudio", 0)
    
    # Reading types
    num_reading_comprehension = datos.get("num_reading_comprehension", 0)
    num_reading_true_false = datos.get("num_reading_true_false", 0)
    num_reading_cloze = datos.get("num_reading_cloze", 0)
    num_reading_skill = datos.get("num_reading_skill", 0)
    num_reading_matching = datos.get("num_reading_matching", 0)
    num_reading_sequence = datos.get("num_reading_sequence", 0)
    
    # Writing types
    num_writing_short = datos.get("num_writing_short", 0)
    num_writing_paraphrase = datos.get("num_writing_paraphrase", 0)
    num_writing_correction = datos.get("num_writing_correction", 0)
    num_writing_transformation = datos.get("num_writing_transformation", 0)
    num_writing_essay = datos.get("num_writing_essay", 0)
    num_writing_sentence_builder = datos.get("num_writing_sentence_builder", 0)
    num_writing_picture_description = datos.get("num_writing_picture_description", 0)
    num_writing_email = datos.get("num_writing_email", 0)
    
    # Cargar contenido desde la ruta o múltiples documentos
    contenido = ""
    
    # 🔥 PRIORIDAD: Si hay lista de documentos, cargar todos
    if documentos and len(documentos) > 0:
        print(f"📚 Cargando {len(documentos)} documentos...")
        contenidos_documentos = []
        
        for idx, ruta_doc in enumerate(documentos, 1):
            try:
                ruta_path = Path(ruta_doc)
                print(f"   📄 {idx}/{len(documentos)}: {ruta_path.name}")
                
                # Validar que la ruta pertenezca a la carpeta del usuario
                if ruta_path.is_absolute():
                    raiz_usuario = _extracciones_usuario().resolve()
                    try:
                        ruta_path = ruta_path.resolve()
                        ruta_path.relative_to(raiz_usuario)
                    except ValueError:
                        print(f"      ⛔ Ruta absoluta fuera del espacio del usuario: {ruta_doc}")
                        continue
                else:
                    ruta_path = _resolver_ruta_usuario(ruta_doc)
                
                if ruta_path.exists():
                    texto_doc = obtener_texto(str(ruta_path))
                    if texto_doc:
                        # Agregar separador con nombre del documento
                        contenidos_documentos.append(f"\n\n{'='*60}\n")
                        contenidos_documentos.append(f"DOCUMENTO: {ruta_path.name}\n")
                        contenidos_documentos.append(f"{'='*60}\n\n")
                        contenidos_documentos.append(texto_doc)
                        print(f"      ✅ Cargado: {len(texto_doc)} caracteres")
                else:
                    print(f"      ⚠️ No encontrado: {ruta_doc}")
            except Exception as e:
                print(f"      ❌ Error cargando {ruta_doc}: {e}")
        
        if contenidos_documentos:
            contenido = "".join(contenidos_documentos)
            print(f"✅ Total contenido cargado: {len(contenido)} caracteres de {len(documentos)} documentos")
    
    # 🔥 FALLBACK: Si es tipo carpeta pero no hay documentos cargados, buscar archivos en la carpeta
    elif tipo_fuente == "carpeta" and ruta:
        print(f"⚠️ No se recibieron documentos pero es tipo carpeta. Buscando archivos en: {ruta}")
        try:
            carpeta_path = _resolver_ruta_usuario(ruta, permitir_raiz=True)
            print(f"   📂 Carpeta completa: {carpeta_path}")
            
            if carpeta_path.exists() and carpeta_path.is_dir():
                # Buscar todos los .txt recursivamente
                archivos_txt = list(carpeta_path.glob('**/*.txt'))
                print(f"   📄 Encontrados {len(archivos_txt)} archivos .txt")
                
                contenidos_documentos = []
                for idx, archivo in enumerate(archivos_txt, 1):
                    try:
                        texto_doc = obtener_texto(str(archivo))
                        if texto_doc:
                            contenidos_documentos.append(f"\n\n{'='*60}\n")
                            contenidos_documentos.append(f"DOCUMENTO: {archivo.name}\n")
                            contenidos_documentos.append(f"{'='*60}\n\n")
                            contenidos_documentos.append(texto_doc)
                            print(f"      ✅ {idx}/{len(archivos_txt)}: {archivo.name} ({len(texto_doc)} chars)")
                    except Exception as e:
                        print(f"      ❌ Error con {archivo.name}: {e}")
                
                if contenidos_documentos:
                    contenido = "".join(contenidos_documentos)
                    print(f"✅ FALLBACK exitoso: {len(contenido)} caracteres de {len(archivos_txt)} archivos")
                else:
                    print(f"⚠️ No se pudo cargar ningún archivo de la carpeta")
            else:
                print(f"❌ La carpeta no existe: {carpeta_path}")
        except Exception as e:
            print(f"❌ Error en fallback de carpeta: {e}")
            import traceback
            traceback.print_exc()
    
    # Fallback: Cargar desde ruta única (comportamiento original)
    elif ruta:
        try:
            ruta_path = Path(ruta)
            print(f"🔍 DEBUG - Ruta recibida: {ruta}")
            print(f"   Path object: {ruta_path}")
            print(f"   Existe? {ruta_path.exists()}")
            print(f"   Es absoluta? {ruta_path.is_absolute()}")
            
            # Si la ruta es absoluta, validar que pertenezca al usuario; si es relativa, resolver con _resolver_ruta_usuario
            if ruta_path.is_absolute():
                raiz_usuario = _extracciones_usuario().resolve()
                try:
                    ruta_path = ruta_path.resolve()
                    ruta_path.relative_to(raiz_usuario)
                except ValueError:
                    print(f"   ⛔ Ruta absoluta fuera del espacio del usuario: {ruta}")
                    ruta_path = None
            else:
                ruta_path = _resolver_ruta_usuario(ruta)
            
            if ruta_path and ruta_path.exists():
                contenido = obtener_texto(str(ruta_path))
                print(f"✅ Contenido cargado: {len(contenido)} caracteres")
                print(f"   Primeros 150 chars: {contenido[:150]}...")
            else:
                print(f"❌ ERROR: La ruta no existe ni en absoluto ni en extracciones/")
        except Exception as e:
            print(f"⚠️ No se pudo cargar contenido de ruta: {e}")
            import traceback
            traceback.print_exc()
    
    # Si no hay contenido, usar el prompt directamente
    if not contenido and not prompt:
        raise HTTPException(status_code=400, detail="Se requiere contenido o prompt para generar la práctica")
    
    # Cargar configuración
    config = cargar_config()
    ajustes = config.get("ajustes_avanzados", {
        "n_ctx": 4096,
        "temperature": 0.7,
        "max_tokens": 512
    })
    
    print(f"\n{'='*60}")
    print(f"📝 Solicitud de generación de práctica (Session: {session_id})")
    print(f"📊 Tipos de preguntas solicitadas:")
    if num_flashcards > 0:
        print(f"   • Flashcards: {num_flashcards}")
    if num_mcq > 0:
        print(f"   • Opción múltiple: {num_mcq}")
    if num_verdadero_falso > 0:
        print(f"   • Verdadero/Falso: {num_verdadero_falso}")
    if num_cloze > 0:
        print(f"   • Cloze (completar): {num_cloze}")
    if num_respuesta_corta > 0:
        print(f"   • Respuesta corta: {num_respuesta_corta}")
    if num_open_question > 0:
        print(f"   • Pregunta abierta: {num_open_question}")
    if num_caso_estudio > 0:
        print(f"   • Caso de estudio: {num_caso_estudio}")
    
    # Reading types logging
    if num_reading_comprehension > 0:
        print(f"   • Reading comprehension: {num_reading_comprehension}")
    if num_reading_true_false > 0:
        print(f"   • Reading true/false: {num_reading_true_false}")
    if num_reading_cloze > 0:
        print(f"   • Reading cloze: {num_reading_cloze}")
    if num_reading_skill > 0:
        print(f"   • Reading skill: {num_reading_skill}")
    if num_reading_matching > 0:
        print(f"   • Reading matching: {num_reading_matching}")
    if num_reading_sequence > 0:
        print(f"   • Reading sequence: {num_reading_sequence}")
    
    # Writing types logging
    if num_writing_short > 0:
        print(f"   • Writing short: {num_writing_short}")
    if num_writing_paraphrase > 0:
        print(f"   • Writing paraphrase: {num_writing_paraphrase}")
    if num_writing_correction > 0:
        print(f"   • Writing correction: {num_writing_correction}")
    if num_writing_transformation > 0:
        print(f"   • Writing transformation: {num_writing_transformation}")
    if num_writing_essay > 0:
        print(f"   • Writing essay: {num_writing_essay}")
    if num_writing_sentence_builder > 0:
        print(f"   • Writing sentence builder: {num_writing_sentence_builder}")
    if num_writing_picture_description > 0:
        print(f"   • Writing picture description: {num_writing_picture_description}")
    if num_writing_email > 0:
        print(f"   • Writing email: {num_writing_email}")
    
    print(f"\n🎮 Motor de IA:")
    if generador_actual and hasattr(generador_actual, 'usar_ollama') and generador_actual.usar_ollama:
        print(f"   ✅ USANDO GPU - Ollama")
        print(f"   🎯 Modelo: {generador_actual.modelo_ollama}")
    else:
        print(f"   ⚠️  Usando llama-cpp-python")
    print(f"{'='*60}\n")
    
    # Inicializar progreso
    progreso_generacion[session_id] = {
        'progreso': 0,
        'mensaje': 'Iniciando generación de práctica...',
        'completado': False,
        'error': None
    }
    
    def callback_progreso(progreso: int, mensaje: str):
        """Callback para actualizar el progreso"""
        progreso_generacion[session_id] = {
            'progreso': progreso,
            'mensaje': mensaje,
            'completado': False,
            'error': None
        }
        print(f"📊 Progreso {progreso}%: {mensaje}")
    
    try:
        # Recargar generador con la configuración actual
        callback_progreso(5, "Cargando modelo de IA...")
        modelo_ollama = obtener_modelo_ollama_activo()  # Dinámico
        usar_ollama = config.get("usar_ollama", True)
        modelo_path = config.get("modelo_path")
        gpu_layers = _capas_gpu_para_motor(usar_ollama, ajustes)
        
        # Crear generador con la configuración actual
        if usar_ollama:
            generador_actual = GeneradorUnificado(
                usar_ollama=True,
                modelo_ollama=modelo_ollama,
                n_gpu_layers=gpu_layers
            )
        else:
            generador_actual = GeneradorUnificado(
                usar_ollama=False,
                modelo_path_gguf=modelo_path,
                n_gpu_layers=gpu_layers
            )
        
        # Mapear tipos de pregunta (usar los mismos tipos que generar-examen)
        num_preguntas = {}
        
        # Mapeo de tipos de práctica a tipos de examen
        if num_flashcards > 0 or num_respuesta_corta > 0:
            num_preguntas['short_answer'] = num_flashcards + num_respuesta_corta
        if num_mcq > 0:
            num_preguntas['mcq'] = num_mcq
        if num_verdadero_falso > 0:
            num_preguntas['true_false'] = num_verdadero_falso
        if num_cloze > 0:
            num_preguntas['cloze'] = num_cloze
        if num_open_question > 0:
            num_preguntas['open_question'] = num_open_question
        if num_caso_estudio > 0:
            num_preguntas['case_study'] = num_caso_estudio
        
        # Por ahora, los demás tipos se tratan como short_answer
        tipos_adicionales = (num_reading_comprehension + num_reading_true_false + num_reading_cloze +
                           num_reading_skill + num_reading_matching + num_reading_sequence +
                           num_writing_short + num_writing_paraphrase + num_writing_correction +
                           num_writing_transformation + num_writing_essay + num_writing_sentence_builder +
                           num_writing_picture_description + num_writing_email)
        
        if tipos_adicionales > 0:
            num_preguntas['short_answer'] = num_preguntas.get('short_answer', 0) + tipos_adicionales
        
        # Si no se especificó ningún tipo, generar 5 flashcards por defecto
        if not num_preguntas:
            num_preguntas['short_answer'] = 5
        
        callback_progreso(10, "Preparando generación de flashcards...")
        print("🤖 Generando flashcards con IA...")
        
        # Usar el contenido del documento (cargado desde la ruta)
        # El generador_actual.generar_examen() se encarga de crear el prompt internamente
        contexto = contenido if contenido else prompt
        
        preguntas = generador_actual.generar_examen(
            contexto, 
            num_preguntas,
            ajustes_modelo=ajustes,
            callback_progreso=callback_progreso,
            session_id=session_id,
            tipo_caso=tipo_caso,  # Pasar el tipo de caso de estudio seleccionado
            cloze_transferencia=cloze_transferencia_conceptual  # 🧠 Modo transferencia conceptual
        )
        print(f"✅ Generadas {len(preguntas)} preguntas exitosamente")
        
        # Convertir a formato JSON
        callback_progreso(95, "Finalizando...")
        preguntas_json = [p.to_dict() for p in preguntas]
        
        # Post-procesar preguntas tipo cloze para aplanar metadata
        for pregunta_json in preguntas_json:
            try:
                # CLOZE: Aplanar metadata anidada
                if pregunta_json.get('tipo') == 'cloze' and 'metadata' in pregunta_json:
                    # Si metadata tiene metadata anidada, aplanar
                    if isinstance(pregunta_json['metadata'], dict) and 'metadata' in pregunta_json['metadata']:
                        metadata_interna = pregunta_json['metadata']['metadata']
                        if isinstance(metadata_interna, dict):
                            # Mover los campos importantes al nivel superior de metadata
                            if 'text_with_gaps' in metadata_interna:
                                pregunta_json['metadata']['text_with_gaps'] = metadata_interna['text_with_gaps']
                            if 'answers' in metadata_interna:
                                pregunta_json['metadata']['answers'] = metadata_interna['answers']
                            if 'hint' in metadata_interna:
                                pregunta_json['metadata']['hint'] = metadata_interna['hint']
                            # Eliminar la metadata duplicada
                            del pregunta_json['metadata']['metadata']
                
                # OPEN_QUESTION: Aplanar metadata anidada
                elif pregunta_json.get('tipo') == 'open_question' and 'metadata' in pregunta_json:
                    if isinstance(pregunta_json['metadata'], dict) and 'metadata' in pregunta_json['metadata']:
                        metadata_interna = pregunta_json['metadata']['metadata']
                        if isinstance(metadata_interna, dict):
                            # Mover campos importantes
                            if 'key_points' in metadata_interna:
                                pregunta_json['metadata']['key_points'] = metadata_interna['key_points']
                            if 'expected_length' in metadata_interna:
                                pregunta_json['metadata']['expected_length'] = metadata_interna['expected_length']
                            if 'evaluation_criteria' in metadata_interna:
                                pregunta_json['metadata']['evaluation_criteria'] = metadata_interna['evaluation_criteria']
                            # Eliminar metadata duplicada
                            del pregunta_json['metadata']['metadata']
            except Exception as e:
                print(f"⚠️ Error al aplanar metadata de pregunta {pregunta_json.get('tipo')}: {e}")
                continue
        
        # 🔥 NORMALIZAR TODAS LAS PREGUNTAS PARA SPACED REPETITION
        print(f"🔄 Normalizando {len(preguntas_json)} preguntas para Spaced Repetition...")
        preguntas_json = [normalizar_pregunta_spaced_repetition(p) for p in preguntas_json]
        print(f"✅ Preguntas normalizadas con campos de repetición espaciada")
        
        # Marcar como completado
        progreso_generacion[session_id] = {
            'progreso': 100,
            'mensaje': 'Práctica generada exitosamente',
            'completado': True,
            'error': None
        }
        
        resultado = {
            "success": True,
            "session_id": session_id,
            "preguntas": preguntas_json,
            "total_preguntas": len(preguntas),
        }
        
        print(f"✅ Práctica generada: {resultado['total_preguntas']} preguntas\n")
        return resultado
        
    except Exception as e:
        import traceback
        print(f"\n❌ ERROR generando práctica:")
        print(f"   Tipo: {type(e).__name__}")
        print(f"   Mensaje: {str(e)}")
        print(f"   Traceback:")
        traceback.print_exc()
        print(f"{'='*60}\n")
        
        # Marcar progreso como error
        if session_id in progreso_generacion:
            progreso_generacion[session_id] = {
                'progreso': 0,
                'mensaje': f'Error: {str(e)}',
                'completado': True,
                'error': str(e)
            }
        
        raise HTTPException(status_code=500, detail=f"Error al generar práctica: {str(e)}")


@app.post("/api/generar_con_prompt_chatgpt")
async def generar_con_prompt_chatgpt(datos: dict):
    """
    Genera ejercicios usando Ollama con un prompt estilo ChatGPT.
    Versión simplificada y robusta con validación de cantidades.
    """
    
    try:
        prompt = datos.get("prompt", "")
        total_preguntas = datos.get("total_preguntas", 5)
        cantidades_por_tipo = datos.get("cantidades_por_tipo", {})
        material = str(datos.get("material") or "").strip()
        
        if not prompt and not material:
            raise HTTPException(status_code=400, detail="Se requiere un prompt")
        
        print(f"\n{'='*60}")
        print(f"🤖 GENERACIÓN CON OLLAMA")
        print(f"📝 Prompt: {len(prompt)} caracteres")
        print(f"📊 Preguntas solicitadas: {total_preguntas}")
        print(f"📋 Cantidades por tipo: {cantidades_por_tipo}")
        print(f"{'='*60}\n")
        
        # Configuración
        config = cargar_config()
        modelo_ollama = datos.get("modelo") or obtener_modelo_ollama_activo()  # Dinámico
        ajustes = config.get("ajustes_avanzados", {})
        temperature = ajustes.get("temperature", 0.5)  # Más bajo para JSON más estable
        
        if not modelo_ollama:
            raise HTTPException(status_code=500, detail="No hay modelos de Ollama disponibles")
        
        print(f"🎯 Modelo: {modelo_ollama}")
        
        if material and cantidades_por_tipo:
            def llamar(prompt_bloque, num_predict):
                respuesta = requests.post(
                    f"{url_ollama()}/api/generate",
                    json={
                        "model": modelo_ollama,
                        "prompt": prompt_bloque,
                        "stream": False,
                        "think": False,
                        "options": {
                            "temperature": temperature,
                            "num_predict": num_predict,
                            "num_ctx": OLLAMA_NUM_CTX,
                        },
                    },
                    timeout=TIMEOUT_GENERACION_OLLAMA,
                )
                if respuesta.status_code != 200:
                    raise HTTPException(status_code=500, detail=f"Error Ollama: {respuesta.text[:300]}")
                return respuesta.json().get("response", "")

            resultado = await run_in_threadpool(
                generar_por_bloques,
                material,
                cantidades_por_tipo,
                llamar,
                _extraer_json_robusto,
                datos.get("dificultad") or "media",
                datos.get("prompt") or "",
            )
            if resultado["pendientes"]:
                faltantes = ", ".join(
                    f'{cantidad} de tipo {tipo}'
                    for tipo, cantidad in resultado["pendientes"].items()
                )
                raise HTTPException(
                    status_code=502,
                    detail=f"Ollama no completó la práctica tras varios bloques. Faltan: {faltantes}. No se guardó una práctica incompleta.",
                )
            if not resultado["preguntas"]:
                raise HTTPException(status_code=500, detail="No se pudo generar JSON válido. Prueba otro modelo.")
            preguntas = [normalizar_pregunta_spaced_repetition(p) for p in resultado["preguntas"]]
            return {
                "success": True,
                "preguntas": preguntas,
                "total_preguntas": len(preguntas),
                "nombre_practica": resultado["nombre_practica"],
                "bloques": resultado["bloques"],
            }
        
        # Prompt simplificado para mejor generación de JSON
        prompt_sistema = f"""Eres un generador de ejercicios educativos.
RESPONDE SOLO CON JSON VÁLIDO. Sin explicaciones, sin markdown, solo el array JSON.

{prompt}

FORMATOS DE EJEMPLO SEGÚN TIPO:

1. MCQ (opcion_multiple):
{{"tipo": "mcq", "pregunta": "¿Qué es X?", "opciones": ["Opción A", "Opción B", "Opción C", "Opción D"], "respuesta_correcta": "A", "explicacion": "Porque..."}}

2. TRUE_FALSE (verdadero/falso):
{{"tipo": "true_false", "pregunta": "¿Es verdad que X?", "respuesta_correcta": true, "explicacion": "Porque..."}}

3. CLOZE (rellenar huecos):
{{"tipo": "cloze", "pregunta": "El {{{{}}}} es un concepto que...", "answers": ["término"], "respuesta_correcta": "término"}}

4. SHORT_ANSWER (respuesta corta):
{{"tipo": "short_answer", "pregunta": "¿Qué significa X?", "respuesta_esperada": "X significa...", "palabras_clave": ["keyword1", "keyword2"], "explicacion": "Puntos clave..."}}

5. OPEN_QUESTION (explicación/desarrollo):
{{"tipo": "open_question", "pregunta": "Explica detalladamente el concepto X", "metadata": {{"key_points": ["Punto 1", "Punto 2", "Punto 3"]}}, "respuesta_esperada": "Una explicación completa debe incluir..."}}

6. CASE_STUDY (caso de estudio):
{{"tipo": "case_study", "pregunta": "¿Cómo resolverías esta situación?", "metadata": {{"titulo": "Título del caso", "subtipo": "diagnostico", "contexto": "Contexto inicial...", "descripcion": "Descripción detallada del caso...", "scenario": "Escenario específico...", "datos_clave": ["Dato 1", "Dato 2"]}}, "respuesta_esperada": "Análisis y solución propuesta..."}}

GENERA EL JSON SEGÚN LOS TIPOS SOLICITADOS EN EL PROMPT ANTERIOR.
RESPONDE ÚNICAMENTE EL JSON (un array que empieza con [ y termina con ]):"""

        response = requests.post(
            f"{url_ollama()}/api/generate",
            json={
                "model": modelo_ollama,
                "prompt": prompt_sistema,
                "stream": False,
                "think": False,
                "options": {
                    "temperature": temperature,
                    "num_predict": 4096,
                    "num_ctx": OLLAMA_NUM_CTX,
                    "stop": ["```", "Explicación:", "Nota:"]
                }
            },
            timeout=TIMEOUT_GENERACION_OLLAMA  # 15 min para PCs lentas
        )
        
        if response.status_code != 200:
            print(f"❌ Ollama error: {response.status_code}")
            raise HTTPException(status_code=500, detail=f"Error Ollama: {response.status_code}")
        
        respuesta_texto = response.json().get('response', '')
        print(f"📬 Respuesta: {len(respuesta_texto)} caracteres")
        print(f"📄 Primeros 500: {respuesta_texto[:500]}")
        
        # Extraer JSON con múltiples estrategias
        preguntas = _extraer_json_robusto(respuesta_texto)
        
        if not preguntas:
            print(f"⚠️ No se pudo extraer JSON válido")
            print(f"📄 Respuesta completa:\n{respuesta_texto}")
            raise HTTPException(status_code=500, detail="No se pudo generar JSON válido. Intenta con menos preguntas.")
        
        print(f"✅ Preguntas extraídas: {len(preguntas)}")
        
        # 🎯 FILTRAR Y AJUSTAR CANTIDADES POR TIPO
        if cantidades_por_tipo:
            preguntas_filtradas = _filtrar_por_cantidades(preguntas, cantidades_por_tipo)
            print(f"📊 Después de filtrar: {len(preguntas_filtradas)} preguntas")
        else:
            preguntas_filtradas = preguntas
        
        # Normalizar
        preguntas_normalizadas = []
        for p in preguntas_filtradas:
            try:
                pn = normalizar_pregunta_spaced_repetition(p)
                preguntas_normalizadas.append(pn)
            except Exception as e:
                print(f"⚠️ Error normalizando: {e}")
                preguntas_normalizadas.append(p)
        
        return {
            "success": True,
            "preguntas": preguntas_normalizadas,
            "total_preguntas": len(preguntas_normalizadas)
        }
        
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        print(f"❌ Error: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


def _filtrar_por_cantidades(preguntas: list, cantidades_por_tipo: dict) -> list:
    """
    Filtra las preguntas generadas para respetar las cantidades solicitadas por tipo.
    Si Ollama generó más de lo pedido, recorta. Si generó menos, mantiene lo que hay.
    """
    resultado = []
    
    # Agrupar preguntas por tipo
    por_tipo = {}
    for p in preguntas:
        tipo = p.get("tipo", "unknown")
        if tipo not in por_tipo:
            por_tipo[tipo] = []
        por_tipo[tipo].append(p)
    
    print(f"📊 Preguntas agrupadas por tipo: {[(t, len(ps)) for t, ps in por_tipo.items()]}")
    
    # Para cada tipo solicitado, tomar la cantidad exacta
    for tipo, cantidad_solicitada in cantidades_por_tipo.items():
        if cantidad_solicitada > 0:
            preguntas_de_tipo = por_tipo.get(tipo, [])
            
            if len(preguntas_de_tipo) > cantidad_solicitada:
                # Ollama generó de más - recortar
                print(f"✂️ {tipo}: Recortando de {len(preguntas_de_tipo)} a {cantidad_solicitada}")
                resultado.extend(preguntas_de_tipo[:cantidad_solicitada])
            elif len(preguntas_de_tipo) < cantidad_solicitada:
                # Ollama generó de menos - usar lo que hay y avisar
                print(f"⚠️ {tipo}: Solicitado {cantidad_solicitada}, generado solo {len(preguntas_de_tipo)}")
                resultado.extend(preguntas_de_tipo)
            else:
                # Cantidad exacta
                print(f"✅ {tipo}: {cantidad_solicitada} preguntas (exacto)")
                resultado.extend(preguntas_de_tipo)
    
    # Si hay preguntas de tipos no solicitados explícitamente, no incluirlas
    tipos_solicitados = [t for t, c in cantidades_por_tipo.items() if c > 0]
    tipos_no_solicitados = [t for t in por_tipo.keys() if t not in tipos_solicitados]
    if tipos_no_solicitados:
        print(f"🚫 Descartando tipos no solicitados: {tipos_no_solicitados}")
    
    return resultado


def _extraer_json_robusto(texto: str) -> list:
    """Extrae JSON de la respuesta con múltiples estrategias"""
    import re
    
    if not texto:
        return []
    
    # Limpiar texto
    texto = texto.strip()
    
    # Estrategia 1: Si empieza y termina con [ ]
    if texto.startswith('[') and ']' in texto:
        try:
            # Encontrar el último ]
            ultimo_bracket = texto.rfind(']')
            json_str = texto[:ultimo_bracket + 1]
            return json.loads(json_str)
        except:
            pass
    
    # Estrategia 2: Buscar array JSON con regex más robusto
    patterns = [
        r'\[\s*\{[^]]*\}\s*\]',  # Array simple
        r'\[[\s\S]*?\{[\s\S]*?"tipo"[\s\S]*?\}[\s\S]*?\]',  # Con tipo
        r'```json\s*(\[[\s\S]*?\])\s*```',  # En bloque de código
        r'```\s*(\[[\s\S]*?\])\s*```',
    ]
    
    for pattern in patterns:
        match = re.search(pattern, texto, re.DOTALL)
        if match:
            try:
                json_str = match.group(1) if match.lastindex else match.group(0)
                return json.loads(json_str)
            except:
                continue
    
    # Estrategia 3: Encontrar [ y ] y limpiar
    start = texto.find('[')
    end = texto.rfind(']')
    if start != -1 and end != -1 and end > start:
        try:
            json_str = texto[start:end + 1]
            # Limpiar caracteres problemáticos
            json_str = re.sub(r',\s*]', ']', json_str)  # Trailing comma
            json_str = re.sub(r',\s*}', '}', json_str)
            return json.loads(json_str)
        except Exception as e:
            print(f"⚠️ Error parseando JSON extraído: {e}")
    
    # Estrategia 4: Intentar reparar JSON
    try:
        start = texto.find('[')
        if start != -1:
            json_str = texto[start:]
            # Contar brackets
            count = 0
            end_pos = 0
            for i, c in enumerate(json_str):
                if c == '[':
                    count += 1
                elif c == ']':
                    count -= 1
                    if count == 0:
                        end_pos = i
                        break
            if end_pos > 0:
                json_str = json_str[:end_pos + 1]
                return json.loads(json_str)
    except:
        pass
    
    return []


def _ajustar_prompt_bloque(prompt_original: str, cantidad: int, bloque_actual: int, total_bloques: int) -> str:
    """Ajusta el prompt para un bloque específico"""
    # Buscar y reemplazar cantidades en el prompt
    import re
    
    # Añadir instrucciones anti-repetición
    instrucciones_extra = f"""
BLOQUE {bloque_actual} de {total_bloques}:
- Genera EXACTAMENTE {cantidad} preguntas en este bloque
- PRIORIZA preguntas sobre conceptos CLAVE y DETERMINANTES
- Enfócate en lo que un estudiante DEBE saber para aprobar
- NO repitas conceptos similares
"""
    
    return instrucciones_extra + "\n" + prompt_original


async def _generar_bloque_ollama(prompt: str, modelo: str, temperature: float, 
                                  bloques_previos: list, es_ultimo: bool) -> list:
    """Genera un bloque de preguntas con Ollama"""
    import requests
    
    # Si hay preguntas previas, añadir contexto para evitar repetición
    contexto_previo = ""
    if bloques_previos:
        temas_previos = []
        for p in bloques_previos[-10:]:  # Últimas 10 como contexto
            if isinstance(p, dict):
                pregunta_texto = p.get('pregunta', p.get('question', ''))[:80]
                if pregunta_texto:
                    temas_previos.append(f"- {pregunta_texto}")
        
        if temas_previos:
            contexto_previo = f"""
⚠️ PREGUNTAS YA GENERADAS (NO REPETIR estos temas):
{chr(10).join(temas_previos)}

GENERA PREGUNTAS SOBRE TEMAS DIFERENTES a los anteriores.
"""
    
    prompt_final = f"""Eres un generador de ejercicios educativos profesional. 
{contexto_previo}

REGLAS OBLIGATORIAS:
1. Responde ÚNICAMENTE con un array JSON válido
2. NO repitas preguntas ni conceptos similares
3. Prioriza preguntas DETERMINANTES (las más importantes del tema)
4. Cada pregunta debe evaluar un concepto DIFERENTE
5. El JSON debe comenzar con [ y terminar con ]

{prompt}

IMPORTANTE: Tu respuesta debe ser SOLO el array JSON, sin texto adicional."""

    try:
        response = requests.post(
            f"{url_ollama()}/api/generate",
            json={
                "model": modelo,
                "prompt": prompt_final,
                "stream": False,
                "think": False,
                "options": {
                    "temperature": temperature,
                    "num_predict": 4096,
                    "num_ctx": OLLAMA_NUM_CTX
                }
            },
            timeout=TIMEOUT_GENERACION_RAPIDA  # 10 min para PCs lentas
        )
        
        if response.status_code != 200:
            print(f"❌ Error Ollama: {response.status_code}")
            return []
        
        respuesta_texto = response.json().get('response', '')
        
        # Extraer JSON
        import re
        json_match = re.search(r'\[\s*\{.*\}\s*\]', respuesta_texto, re.DOTALL)
        
        if json_match:
            return json.loads(json_match.group())
        
        # Intentar objeto con preguntas
        json_match = re.search(r'\{[^{}]*"preguntas"\s*:\s*(\[.*\])\s*\}', respuesta_texto, re.DOTALL)
        if json_match:
            return json.loads(json_match.group(1))
        
        print(f"⚠️ No se encontró JSON válido")
        return []
        
    except requests.exceptions.Timeout:
        print(f"⏱️ Timeout en bloque")
        return []
    except Exception as e:
        print(f"❌ Error en bloque: {e}")
        return []


def _eliminar_duplicados(preguntas: list) -> list:
    """Elimina preguntas duplicadas o muy similares"""
    if not preguntas:
        return []
    
    unicas = []
    textos_vistos = set()
    
    for p in preguntas:
        if not isinstance(p, dict):
            continue
            
        # Obtener texto de la pregunta
        texto = p.get('pregunta', p.get('question', p.get('texto', ''))).lower().strip()
        
        if not texto:
            unicas.append(p)
            continue
        
        # Normalizar para comparación
        texto_norm = ''.join(c for c in texto if c.isalnum() or c.isspace())[:100]
        
        # Verificar si es similar a alguna ya vista
        es_duplicado = False
        for visto in textos_vistos:
            # Similitud simple: primeras palabras
            if texto_norm[:50] == visto[:50]:
                es_duplicado = True
                break
        
        if not es_duplicado:
            unicas.append(p)
            textos_vistos.add(texto_norm)
    
    return unicas


@app.post("/api/evaluar-examen")
async def evaluar_examen(datos: dict):
    """Evalúa las respuestas de un examen"""
    global generador_unificado
    
    try:
        # Usar GeneradorUnificado (con GPU/CPU según configuración)
        if generador_unificado is None:
            config = cargar_config()
            usar_ollama = config.get("usar_ollama", True)
            modelo_ollama = obtener_modelo_ollama_activo()  # Dinámico
            modelo_path_gguf = config.get("modelo_path")
            ajustes = config.get("ajustes_avanzados", {})
            n_gpu_layers = ajustes.get("n_gpu_layers", 35) if GPU_DISPONIBLE else 0
            
            generador_unificado = GeneradorUnificado(
                usar_ollama=usar_ollama,
                modelo_ollama=modelo_ollama,
                modelo_path_gguf=modelo_path_gguf,
                n_gpu_layers=n_gpu_layers
            )
        
        try:
            # Validar que los datos requeridos estén presentes
            if not isinstance(datos, dict):
                raise HTTPException(status_code=400, detail="El cuerpo de la solicitud debe ser un diccionario JSON válido.")

            preguntas_data = datos.get("preguntas")
            respuestas = datos.get("respuestas")
            carpeta_path = datos.get("carpeta_path", "")
            es_practica = datos.get("es_practica", False)  # Nuevo parámetro

            # 🔥 LIMPIAR CARPETA_PATH: Eliminar prefijos no deseados
            if carpeta_path:
                print(f"\n🔍 DEBUG - carpeta_path original: '{carpeta_path}'")
                # Normalizar separadores a /
                carpeta_path_limpia = carpeta_path.replace("\\", "/")
                
                # Eliminar prefijos problemáticos
                prefijos_eliminar = ["extracciones/", "Practicas/", "practicas/"]
                for prefijo in prefijos_eliminar:
                    if carpeta_path_limpia.startswith(prefijo):
                        carpeta_path_limpia = carpeta_path_limpia[len(prefijo):]
                        print(f"   🧹 Eliminado prefijo '{prefijo}'")
                
                # Convertir de vuelta a backslashes para Windows
                carpeta_path = carpeta_path_limpia.replace("/", "\\")
                print(f"   ✅ carpeta_path limpia: '{carpeta_path}'\n")

            if not preguntas_data:
                raise HTTPException(status_code=400, detail="El campo 'preguntas' es obligatorio y no puede estar vacío.")

            if not isinstance(respuestas, dict):
                raise HTTPException(status_code=400, detail="El campo 'respuestas' debe ser un diccionario.")

            # Validar que cada respuesta sea una cadena válida o array (para cloze)
            for key, value in respuestas.items():
                if value is None:
                    respuestas[key] = ""
                elif isinstance(value, list):
                    # Para tipo cloze, puede ser array de respuestas
                    # Convertir a string separado por comas para procesamiento
                    respuestas[key] = ", ".join(str(v) for v in value)
                elif isinstance(value, str) and '|||' in value:
                    # Frontend envía respuestas cloze separadas por |||, convertir a comas
                    respuestas[key] = value.replace('|||', ', ')
                elif not isinstance(value, str):
                    respuestas[key] = str(value)

            # Continuar con la lógica existente
            resultados = []
            puntos_obtenidos = 0
            puntos_totales = 0

            for i, pregunta_dict in enumerate(preguntas_data):
                pregunta = PreguntaExamen.from_dict(pregunta_dict)
                respuesta_usuario = respuestas.get(str(i), "")
                if respuesta_usuario is None:
                    respuesta_usuario = ""
                elif isinstance(respuesta_usuario, list):
                    # Para tipo cloze, convertir array a string
                    respuesta_usuario = ", ".join(str(v) for v in respuesta_usuario)
                elif isinstance(respuesta_usuario, str) and '|||' in respuesta_usuario:
                    # Frontend envía respuestas cloze separadas por |||, convertir a comas
                    respuesta_usuario = respuesta_usuario.replace('|||', ', ')
                elif not isinstance(respuesta_usuario, str):
                    respuesta_usuario = str(respuesta_usuario)

                # Evaluar respuesta
                resultado_eval = generador_unificado.evaluar_respuesta(pregunta, respuesta_usuario)
                puntos = resultado_eval["puntos_obtenidos"]
                feedback = resultado_eval["feedback"]

                puntos_obtenidos += puntos
                puntos_totales += pregunta.puntos
                
                # Calcular porcentaje individual de esta pregunta
                porcentaje_pregunta = (puntos / pregunta.puntos * 100) if pregunta.puntos > 0 else 0
                
                # Calcular repetición espaciada individual según rendimiento
                ahora = datetime.now()
                repeticiones = pregunta_dict.get('repeticiones', 0)
                facilidad = pregunta_dict.get('facilidad', 2.5)
                # SM-2 clásico
                # NOTA: La evaluación inicial NO incrementa repeticiones.
                # Las repeticiones las lleva el sistema de repaso (aciertos/errores).
                # El backend solo calcula el intervalo inicial.
                if porcentaje_pregunta >= 90:
                    if repeticiones == 0:
                        intervalo_dias = 1
                    elif repeticiones == 1:
                        intervalo_dias = 6
                    else:
                        intervalo_dias = int(round(pregunta_dict.get('intervalo', 1) * facilidad))
                    intervalo_dias = min(intervalo_dias, 90)  # Máximo 90 días para repaso perpetuo
                    facilidad = min(3.0, facilidad + 0.15)
                    # NO incrementar repeticiones aquí — lo hace el sistema de repaso del frontend
                else:
                    intervalo_dias = 1
                    facilidad = max(1.3, facilidad - 0.2)
                    repeticiones = 0
                proxima_revision_pregunta = (ahora + timedelta(days=intervalo_dias)).isoformat()

                # 🔥 Obtener opciones del dict original o del objeto pregunta
                opciones_finales = pregunta.opciones or pregunta_dict.get('opciones') or pregunta_dict.get('options') or []
                
                # 🔥 Obtener ID único de la pregunta para identificación en repetición espaciada
                pregunta_id = pregunta_dict.get('id') or pregunta_dict.get('pregunta_id') or f"q_{i}"
                
                # 🔥 Obtener metadata completa (crucial para case_study con titulo, scenario, contexto, etc.)
                metadata_original = pregunta_dict.get('metadata') or {}
                
                resultados.append({
                    # 🔥 ID ÚNICO: Crucial para identificar preguntas en case_study donde el texto es igual
                    "id": pregunta_id,
                    "indice_original": i,
                    "pregunta": pregunta.pregunta,
                    "tipo": pregunta.tipo,
                    # 🔥 SIEMPRE guardar opciones si existen (del objeto o del dict original)
                    "opciones": opciones_finales,
                    "respuesta_usuario": respuesta_usuario,
                    "respuesta_correcta": pregunta.respuesta_correcta,
                    "puntos": puntos,
                    "puntos_maximos": pregunta.puntos,
                    "feedback": feedback,
                    # 🔥 METADATA: Esencial para case_study (titulo, scenario, contexto, descripcion, datos_clave)
                    "metadata": metadata_original,
                    # 🔥 CAMPOS ADICIONALES PARA CASE_STUDY - Extracción directa para facilitar acceso
                    "titulo": pregunta_dict.get('titulo') or metadata_original.get('titulo'),
                    "scenario": pregunta_dict.get('scenario') or metadata_original.get('scenario'),
                    "contexto": pregunta_dict.get('contexto') or metadata_original.get('contexto'),
                    "descripcion": pregunta_dict.get('descripcion') or metadata_original.get('descripcion'),
                    "datos_clave": pregunta_dict.get('datos_clave') or metadata_original.get('datos_clave'),
                    "subtipo": pregunta_dict.get('subtipo') or metadata_original.get('subtipo'),
                    # Repetición espaciada individual
                    "porcentaje": porcentaje_pregunta,
                    "proximaRevision": proxima_revision_pregunta,
                    "ultimaRevision": ahora.isoformat(),
                    "intervalo": intervalo_dias,
                    "repeticiones": repeticiones,
                    "facilidad": facilidad,
                    "estadoRevision": "nueva"
                })
            
            porcentaje = (puntos_obtenidos / puntos_totales * 100) if puntos_totales > 0 else 0
            
            # 🔥 NO GUARDAR ARCHIVO NUEVO SI ES UNA PRÁCTICA EXISTENTE
            # Buscar archivo existente (original o pausado) para reutilizarlo
            guardar_archivo_nuevo = True
            archivo_existente = None
            if es_practica and carpeta_path:
                carpeta_destino = _resolver_ruta_usuario(carpeta_path, permitir_raiz=True)
                # Buscar archivos de práctica (pausados o normales)
                archivos_practica = list(carpeta_destino.glob("practica_*.json"))
                if archivos_practica:
                    # Usar el más reciente
                    archivo_existente = max(archivos_practica, key=lambda p: p.stat().st_mtime)
                    guardar_archivo_nuevo = False
                    print(f"♻️ Práctica existente encontrada - Reutilizando: {archivo_existente.name}")
            
            # Guardar resultados SIEMPRE (con o sin carpeta)
            if guardar_archivo_nuevo:
                try:
                    # 🔥 GUARDAR EN extracciones/{carpeta}/examen.json
                    if not carpeta_path:
                        # Sin carpeta: usar carpeta por defecto en extracciones
                        carpeta_path = "Examenes_Generales"
                        carpeta_nombre = "Exámenes Generales"
                        carpeta_destino = _resolver_ruta_usuario(carpeta_path)
                        print(f"💾 Guardando en carpeta por defecto: {carpeta_destino}")
                    else:
                        # 🔥 GUARDAR EN LA MISMA CARPETA DE EXTRACCIONES (NUNCA en Practicas/)
                        print(f"💾 Guardando resultados para carpeta: {carpeta_path}")
                        print(f"🔥 es_practica = {es_practica}")
                        
                        # Extraer el nombre de la carpeta
                        carpeta_nombre = carpeta_path.split('/')[-1] if '/' in carpeta_path else carpeta_path.split('\\')[-1]
                        
                        # 🔥 GUARDAR DIRECTAMENTE EN extracciones/{carpeta}/ (NO en Practicas/)
                        carpeta_destino = _resolver_ruta_usuario(carpeta_path, permitir_raiz=True)
                        print(f"🔥 CARPETA DESTINO FINAL = {carpeta_destino}")
                    
                    # Crear estructura de carpetas
                    carpeta_destino.mkdir(parents=True, exist_ok=True)

                    fecha = datetime.now().strftime("%Y%m%d_%H%M%S")
                    
                    # 🔥 NOMBRE DE ARCHIVO: Reutilizar existente o crear nuevo
                    if archivo_existente:
                        # Reutilizar archivo existente de práctica
                        archivo_resultado = archivo_existente
                        # Extraer ID del nombre del archivo existente
                        fecha = archivo_existente.stem.replace("practica_", "").replace("practica_progreso_", "")
                    elif es_practica:
                        archivo_resultado = carpeta_destino / f"practica_{fecha}.json"
                    else:
                        archivo_resultado = carpeta_destino / f"examen_{fecha}.json"

                    # Calcular próxima revisión (SM-2 algorithm inicial)
                    ahora = datetime.now()
                    proxima_revision = (ahora + timedelta(days=1)).isoformat()  # Primer repaso mañana
                    
                    resultado_completo = {
                        "id": fecha,
                        "archivo": archivo_resultado.name,  # 🔥 Usar nombre real del archivo
                        "fecha_completado": datetime.now().isoformat(),
                        "carpeta_ruta": carpeta_path.replace("\\", "/"),  # 🔥 Normalizar rutas
                        "carpeta_nombre": carpeta_nombre,
                        "puntos_obtenidos": puntos_obtenidos,
                        "puntos_totales": puntos_totales,
                        "porcentaje": porcentaje,
                        "preguntas": preguntas_data,  # 🔥 Guardar preguntas originales para el frontend
                        "resultados": resultados,
                        "tipo": "completado",
                        "es_practica": es_practica,
                        # Campos para repetición espaciada (SM-2)
                        "proximaRevision": proxima_revision,
                        "ultimaRevision": ahora.isoformat(),
                        "intervalo": 1,  # 🔥 Entero, no decimal
                        "repeticiones": 0,
                        "facilidad": 2.5,
                        "estadoRevision": "nueva",
                        "titulo": carpeta_nombre
                    }
                    
                    # 🔥 NORMALIZAR ANTES DE GUARDAR
                    resultado_completo = normalizar_examen_completo(resultado_completo)

                    with open(archivo_resultado, 'w', encoding='utf-8') as f:
                        json.dump(resultado_completo, f, ensure_ascii=False, indent=2)

                    print(f"✅ Resultados guardados en: {archivo_resultado}")

                    # Limpiar exámenes/prácticas en progreso de esta carpeta
                    # La carpeta de progreso está en el mismo nivel que resultados
                    carpeta_progreso_base = carpeta_destino.parent / "examenes_progreso"
                    if carpeta_progreso_base.exists():
                        for archivo in carpeta_progreso_base.glob("examen_progreso_*.json"):
                            archivo.unlink()
                            print(f"🗑️ Examen en progreso eliminado: {archivo.name}")
                except Exception as e:
                    print(f"❌ Error guardando resultados: {e}")
                    import traceback
                    traceback.print_exc()

            return {
                "success": True,
                "puntos_obtenidos": puntos_obtenidos,
                "puntos_totales": puntos_totales,
                "porcentaje": porcentaje,
                "resultados": resultados
            }
        except Exception as e:
            print(f"Error evaluando examen: {e}")
            raise HTTPException(status_code=500, detail=f"Error al evaluar examen: {str(e)}")
    except Exception as e:
        print(f"Error evaluando examen: {e}")
        raise HTTPException(status_code=500, detail=f"Error al evaluar examen: {str(e)}")


@app.post("/api/evaluar-respuesta-textual")
async def evaluar_respuesta_textual(datos: dict):
    """Evalúa una respuesta de texto usando el modelo seleccionado por el usuario"""
    try:
        # Extraer parámetros
        pregunta = datos.get("pregunta", "")
        respuesta_usuario = datos.get("respuesta_usuario", "")
        respuesta_correcta = datos.get("respuesta_correcta", "")
        respuesta_esperada = datos.get("respuesta_esperada", "") or respuesta_correcta
        palabras_clave = datos.get("palabras_clave", []) or []
        contexto_y_criterios = datos.get("contexto_y_criterios", {}) or {}
        tipo_pregunta = datos.get("tipo_pregunta", "")
        modelo = datos.get("modelo")  # Modelo seleccionado por el usuario
        
        if not modelo:
            raise HTTPException(status_code=400, detail="Debe especificar un modelo")
        
        if not pregunta or not respuesta_usuario:
            raise HTTPException(status_code=400, detail="Faltan datos requeridos: pregunta y respuesta_usuario")
        
        print(f"🤖 Evaluando respuesta con modelo: {modelo} | tipo: {tipo_pregunta or 'n/a'}")
        print(f"   📝 Pregunta: {pregunta[:100]}...")
        print(f"   💭 Respuesta usuario: {respuesta_usuario[:100]}...")
        
        seccion_palabras_clave = ""
        if palabras_clave:
            seccion_palabras_clave = f"\nIDEAS DE REFERENCIA:\n{', '.join(str(kw) for kw in palabras_clave)}\n"
        
        respuesta_ref = respuesta_esperada or respuesta_correcta
        
        prompt = f"""Eres un evaluador de respuestas académicas. Evalúa la siguiente respuesta de manera objetiva y constructiva.

PREGUNTA:
{pregunta}

RESPUESTA ESPERADA:
{respuesta_ref}
{seccion_palabras_clave}
CONTEXTO Y CRITERIOS:
{json.dumps(contexto_y_criterios, ensure_ascii=False)}

RESPUESTA DEL ESTUDIANTE:
{respuesta_usuario}

Evalúa la respuesta actual según las instrucciones y criterios explícitos de la pregunta:
1. Compara el significado y acepta sinónimos, paráfrasis y diferencias de acentos o mayúsculas que no cambien el sentido.
2. Exige solo los puntos necesarios para cumplir la pregunta. Una respuesta breve puede ser completa; no inventes requisitos de longitud, contexto o generalidad. Un ejemplo específico es válido si cumple la instrucción y esta no exige generalidad.
3. La respuesta esperada y las ideas clave son referencias, no plantillas obligatorias. Acepta ejemplos y alternativas que cumplan la consigna aunque traten de otro objeto o tema.
4. Juzga el intento actual por sí mismo: los fallos o comentarios anteriores no justifican reducir su puntuación.
5. En ejercicios de idiomas comprueba la estructura y gramática solicitadas. Un sustantivo concreto no es un error y no hay que repetir el ejemplo. No ignores errores reales ni requisitos explícitos; respeta acentos y mayúsculas cuando sean parte de lo evaluado.
6. Ejemplo orientativo: si se pide una oración negativa con there aren't, any y un plural, "There aren't any cars" cumple; "There are any cars" no cumple la negación.

Puntúa 10 si cumple todos los requisitos, aunque sea breve o distinta del ejemplo. Si es menor que 10, identifica en el feedback y en "sugerencias" el requisito concreto incumplido y el error de la respuesta.

IMPORTANTE: Responde ÚNICAMENTE con un JSON válido en este formato exacto:
{{
  "puntuacion": <número del 0 al 10>,
  "feedback": "<explicación constructiva de 2-3 líneas>",
  "aprobada": <true o false>,
  "sugerencias": "<sugerencias específicas para mejorar (si aplica)>"
}}

NO incluyas texto adicional fuera del JSON. NO uses markdown. Solo el JSON puro."""

        # Llamar a Ollama con el modelo especificado
        try:
            import httpx
            async with httpx.AsyncClient(timeout=float(TIMEOUT_EVALUACION)) as client:  # Timeout configurable
                response = await client.post(
                    f'{url_ollama()}/api/generate',
                    json={
                        'model': modelo,
                        'prompt': prompt,
                        'stream': False,
                        'think': False,
                        'options': {
                            'temperature': 0.3,
                            'top_p': 0.9,
                            'num_predict': 500,
                            'num_ctx': OLLAMA_NUM_CTX
                        }
                    }
                )
                
                if response.status_code != 200:
                    raise HTTPException(
                        status_code=500,
                        detail=f"Error de Ollama: {response.status_code} - {response.text}"
                    )
                
                resultado = response.json()
                respuesta_ia = resultado.get('response', '').strip()
                
                print(f"   🤖 Respuesta IA: {respuesta_ia[:200]}...")
                
                # Extraer JSON de la respuesta
                import re
                json_match = re.search(r'\{[\s\S]*\}', respuesta_ia)
                if not json_match:
                    raise HTTPException(
                        status_code=502,
                        detail="El modelo no devolvió una evaluación JSON válida. Intenta de nuevo.",
                    )
                evaluacion = json.loads(json_match.group())
                
                # La aprobación la decide la puntuación, no el modelo.
                try:
                    valor = evaluacion["puntuacion"]
                    if isinstance(valor, bool):
                        raise ValueError("puntuación booleana")
                    puntuacion = float(str(valor).replace(",", "."))
                    if not 0 <= puntuacion <= 10:
                        raise ValueError("puntuación fuera de rango")
                except (KeyError, TypeError, ValueError):
                    raise HTTPException(
                        status_code=502,
                        detail="El modelo no devolvió una puntuación válida. Intenta de nuevo.",
                    )
                evaluacion["aprobada"] = puntuacion >= 9

                print(f"   ✅ Evaluación: {evaluacion.get('puntuacion')}/10 - Aprobada: {evaluacion.get('aprobada')}")
                
                return {
                    "success": True,
                    "evaluacion": evaluacion
                }
                
        except httpx.RequestError as e:
            print(f"❌ Error conectando con Ollama: {e}")
            raise HTTPException(
                status_code=503,
                detail=f"No se pudo conectar con Ollama. Asegúrate de que esté ejecutándose: {str(e)}"
            )
        except json.JSONDecodeError as e:
            print(f"❌ Error parseando JSON de la respuesta IA: {e}")
            raise HTTPException(
                status_code=500,
                detail=f"La respuesta del modelo no tiene el formato esperado: {str(e)}"
            )
            
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error en evaluar_respuesta_textual: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error al evaluar respuesta: {str(e)}")


# ============================================================================
# 🎯 READING COMPREHENSION - Generación y Evaluación Inteligente
# ============================================================================

@app.post("/api/generar-reading-comprehension")
async def generar_reading_comprehension(datos: dict):
    """
    Genera un ejercicio de Reading Comprehension completo:
    - Texto de 100-200 palabras basado en el material del curso
    - 3-5 preguntas mixtas (MCQ, True/False, Short Answer)
    """
    try:
        # Extraer parámetros
        contenido_material = datos.get("contenido", "")
        idioma = datos.get("idioma", "ingles")
        modelo = datos.get("modelo")
        dificultad = datos.get("dificultad", "medium")
        tema_especifico = datos.get("tema", "")
        
        if not modelo:
            raise HTTPException(status_code=400, detail="Debe especificar un modelo de Ollama")
        
        if not contenido_material:
            raise HTTPException(status_code=400, detail="Se requiere contenido del material para generar el ejercicio")
        
        # Mapear idioma a nombre completo
        idiomas_map = {
            "ingles": "English",
            "frances": "French", 
            "aleman": "German",
            "italiano": "Italian",
            "portugues": "Portuguese",
            "espanol": "Spanish"
        }
        idioma_completo = idiomas_map.get(idioma, "English")
        
        print(f"\n{'='*60}")
        print(f"📖 GENERANDO READING COMPREHENSION")
        print(f"   🌍 Idioma: {idioma_completo}")
        print(f"   🎯 Dificultad: {dificultad}")
        print(f"   🤖 Modelo: {modelo}")
        print(f"   📚 Material: {len(contenido_material)} caracteres")
        print(f"{'='*60}\n")
        
        # Construir prompt específico para Reading Comprehension
        prompt = f"""You are an expert language teacher creating a Reading Comprehension exercise.

INSTRUCTIONS:
1. Read the provided study material carefully
2. Create an original text of 100-200 words in {idioma_completo} based on the material's topic
3. The text should be coherent, educational, and appropriate for {dificultad} level
4. Generate 3-5 questions about the text, mixing:
   - At least 1 Multiple Choice Question (MCQ) with 4 options
   - At least 1 True/False question
   - At least 1 Short Answer question

STUDY MATERIAL (use this as the topic/context):
{contenido_material[:3000]}

{"SPECIFIC FOCUS: " + tema_especifico if tema_especifico else ""}

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{{
  "title": "Title of the reading passage",
  "text": "The reading passage text in {idioma_completo} (100-200 words)",
  "topic": "Main topic of the text",
  "difficulty": "{dificultad}",
  "questions": [
    {{
      "id": 1,
      "type": "mcq",
      "question": "Question text in {idioma_completo}",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": 0,
      "explanation": "Why this is correct"
    }},
    {{
      "id": 2,
      "type": "true_false",
      "statement": "Statement to evaluate in {idioma_completo}",
      "correct_answer": true,
      "explanation": "Evidence from the text"
    }},
    {{
      "id": 3,
      "type": "short_answer",
      "question": "Question requiring a brief written response in {idioma_completo}",
      "expected_answer": "The expected key points",
      "keywords": ["key", "terms", "expected"]
    }}
  ]
}}

Generate at least 3 questions with varied types. Make the questions test different comprehension skills:
- MCQ: Test main ideas or specific details
- True/False: Test critical understanding of statements
- Short Answer: Test ability to express understanding in writing

Respond ONLY with the JSON, no additional text."""

        # Llamar a Ollama
        import httpx
        async with httpx.AsyncClient(timeout=float(TIMEOUT_GENERACION_RAPIDA)) as client:  # Timeout configurable para PCs lentas
            response = await client.post(
                f'{url_ollama()}/api/generate',
                json={
                    'model': modelo,
                    'prompt': prompt,
                    'stream': False,
                    'think': False,
                    'options': {
                        'temperature': 0.7,
                        'top_p': 0.9,
                        'num_predict': 2000,
                        'num_ctx': OLLAMA_NUM_CTX
                    }
                }
            )
            
            if response.status_code != 200:
                raise HTTPException(
                    status_code=500,
                    detail=f"Error de Ollama: {response.status_code}"
                )
            
            resultado = response.json()
            respuesta_ia = resultado.get('response', '').strip()
            
            print(f"📝 Respuesta IA recibida: {len(respuesta_ia)} caracteres")
            
            # Extraer JSON de la respuesta
            import re
            json_match = re.search(r'\{[\s\S]*\}', respuesta_ia)
            if json_match:
                ejercicio = json.loads(json_match.group())
                
                # Validar estructura mínima
                if 'text' not in ejercicio or 'questions' not in ejercicio:
                    raise ValueError("JSON incompleto: falta text o questions")
                
                if len(ejercicio.get('questions', [])) < 3:
                    print("⚠️ Menos de 3 preguntas generadas, pero continuando...")
                
                # Añadir metadata
                ejercicio['idioma'] = idioma
                ejercicio['idioma_completo'] = idioma_completo
                ejercicio['modelo_usado'] = modelo
                ejercicio['timestamp'] = datetime.now().isoformat()
                
                print(f"✅ Ejercicio generado exitosamente:")
                print(f"   📖 Título: {ejercicio.get('title', 'Sin título')}")
                print(f"   📝 Texto: {len(ejercicio.get('text', ''))} caracteres")
                print(f"   ❓ Preguntas: {len(ejercicio.get('questions', []))}")
                
                return {
                    "success": True,
                    "ejercicio": ejercicio
                }
            else:
                raise ValueError("No se pudo extraer JSON válido de la respuesta")
                
    except json.JSONDecodeError as e:
        print(f"❌ Error parseando JSON: {e}")
        raise HTTPException(status_code=500, detail=f"Error en formato de respuesta: {str(e)}")
    except Exception as e:
        print(f"❌ Error generando reading comprehension: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error al generar ejercicio: {str(e)}")


@app.post("/api/evaluar-reading-comprehension")
async def evaluar_reading_comprehension(datos: dict):
    """
    Evalúa las respuestas del usuario en un ejercicio de Reading Comprehension
    y proporciona análisis inteligente de fortalezas/debilidades
    """
    try:
        ejercicio = datos.get("ejercicio", {})
        respuestas_usuario = datos.get("respuestas", {})
        modelo = datos.get("modelo")
        
        if not modelo:
            raise HTTPException(status_code=400, detail="Debe especificar un modelo")
        
        if not ejercicio or not respuestas_usuario:
            raise HTTPException(status_code=400, detail="Faltan datos: ejercicio y respuestas")
        
        texto = ejercicio.get("text", "")
        preguntas = ejercicio.get("questions", [])
        idioma = ejercicio.get("idioma_completo", "English")
        
        print(f"\n{'='*60}")
        print(f"🎯 EVALUANDO READING COMPREHENSION")
        print(f"   ❓ Preguntas: {len(preguntas)}")
        print(f"   💬 Respuestas: {len(respuestas_usuario)}")
        print(f"{'='*60}\n")
        
        # Evaluar cada pregunta y recopilar resultados
        resultados_por_pregunta = []
        puntaje_total = 0
        puntaje_maximo = 0
        
        # Contadores por tipo de pregunta
        stats = {
            "mcq": {"correct": 0, "total": 0},
            "true_false": {"correct": 0, "total": 0},
            "short_answer": {"correct": 0, "total": 0, "scores": []}
        }
        
        for pregunta in preguntas:
            pregunta_id = str(pregunta.get("id", ""))
            tipo = pregunta.get("type", "")
            respuesta_usuario = respuestas_usuario.get(pregunta_id, "")
            
            resultado = {
                "id": pregunta_id,
                "type": tipo,
                "question": pregunta.get("question") or pregunta.get("statement", ""),
                "user_answer": respuesta_usuario,
                "correct": False,
                "points": 0,
                "max_points": 10,
                "feedback": ""
            }
            
            puntaje_maximo += 10
            
            if tipo == "mcq":
                stats["mcq"]["total"] += 1
                correct_idx = pregunta.get("correct_answer", 0)
                try:
                    user_idx = int(respuesta_usuario) if respuesta_usuario else -1
                except:
                    user_idx = -1
                
                if user_idx == correct_idx:
                    resultado["correct"] = True
                    resultado["points"] = 10
                    resultado["feedback"] = "¡Correcto! " + pregunta.get("explanation", "")
                    stats["mcq"]["correct"] += 1
                    puntaje_total += 10
                else:
                    resultado["feedback"] = f"Incorrecto. La respuesta correcta era: {pregunta.get('options', [])[correct_idx] if correct_idx < len(pregunta.get('options', [])) else 'N/A'}. {pregunta.get('explanation', '')}"
                    
            elif tipo == "true_false":
                stats["true_false"]["total"] += 1
                correct_answer = pregunta.get("correct_answer", True)
                user_answer = str(respuesta_usuario).lower() in ["true", "verdadero", "1", "si", "sí"]
                
                if user_answer == correct_answer:
                    resultado["correct"] = True
                    resultado["points"] = 10
                    resultado["feedback"] = "¡Correcto! " + pregunta.get("explanation", "")
                    stats["true_false"]["correct"] += 1
                    puntaje_total += 10
                else:
                    resultado["feedback"] = f"Incorrecto. La afirmación es {'verdadera' if correct_answer else 'falsa'}. {pregunta.get('explanation', '')}"
                    
            elif tipo == "short_answer":
                stats["short_answer"]["total"] += 1
                # Evaluar respuesta corta con IA
                expected = pregunta.get("expected_answer", "")
                keywords = pregunta.get("keywords", [])
                
                # Verificar keywords primero (evaluación rápida)
                keywords_found = sum(1 for kw in keywords if kw.lower() in str(respuesta_usuario).lower())
                keyword_score = (keywords_found / len(keywords)) * 10 if keywords else 5
                
                # Si hay keywords y la respuesta las contiene, dar puntuación base
                if keyword_score >= 6:
                    resultado["correct"] = True
                    resultado["points"] = int(keyword_score)
                    resultado["feedback"] = f"Buena respuesta. Incluiste {keywords_found}/{len(keywords)} conceptos clave."
                    puntaje_total += resultado["points"]
                    stats["short_answer"]["correct"] += 1
                    stats["short_answer"]["scores"].append(keyword_score)
                else:
                    # Evaluación más detallada con IA si no hay suficientes keywords
                    resultado["points"] = int(keyword_score)
                    resultado["feedback"] = f"Respuesta parcial. Esperado: {expected}. Palabras clave faltantes: {[kw for kw in keywords if kw.lower() not in str(respuesta_usuario).lower()]}"
                    puntaje_total += resultado["points"]
                    stats["short_answer"]["scores"].append(keyword_score)
            
            resultados_por_pregunta.append(resultado)
        
        # Calcular porcentaje general
        porcentaje = (puntaje_total / puntaje_maximo * 100) if puntaje_maximo > 0 else 0
        
        # Construir prompt para análisis inteligente
        resumen_respuestas = "\n".join([
            f"- {r['type'].upper()}: {'✓' if r['correct'] else '✗'} ({r['points']}/10) - {r['question'][:50]}..."
            for r in resultados_por_pregunta
        ])
        
        prompt_analisis = f"""You are an expert language teacher analyzing a student's Reading Comprehension performance.

EXERCISE DETAILS:
- Language: {idioma}
- Text topic: {ejercicio.get('topic', 'General')}
- Total score: {puntaje_total}/{puntaje_maximo} ({porcentaje:.1f}%)

RESULTS BY QUESTION:
{resumen_respuestas}

STATISTICS:
- MCQ: {stats['mcq']['correct']}/{stats['mcq']['total']} correct
- True/False: {stats['true_false']['correct']}/{stats['true_false']['total']} correct  
- Short Answer: {len([s for s in stats['short_answer']['scores'] if s >= 6])}/{stats['short_answer']['total']} satisfactory

Provide a brief but insightful analysis in Spanish. Include:
1. What comprehension skills the student DOMINATES (be specific)
2. What areas need IMPROVEMENT (be specific)
3. Recommended PRACTICE areas (actionable suggestions)

Respond ONLY with valid JSON:
{{
  "fortalezas": ["Fortaleza 1", "Fortaleza 2"],
  "debilidades": ["Debilidad 1", "Debilidad 2"],
  "recomendaciones": ["Recomendación práctica 1", "Recomendación práctica 2"],
  "mensaje_general": "Mensaje motivador y constructivo de 2-3 líneas",
  "nivel_comprension": "basico|intermedio|avanzado"
}}"""

        # Llamar a Ollama para análisis
        import httpx
        async with httpx.AsyncClient(timeout=float(TIMEOUT_EVALUACION)) as client:  # Timeout configurable
            response = await client.post(
                f'{url_ollama()}/api/generate',
                json={
                    'model': modelo,
                    'prompt': prompt_analisis,
                    'stream': False,
                    'think': False,
                    'options': {
                        'temperature': 0.5,
                        'num_predict': 500,
                        'num_ctx': OLLAMA_NUM_CTX
                    }
                }
            )
            
            analisis = {
                "fortalezas": [],
                "debilidades": [],
                "recomendaciones": [],
                "mensaje_general": "",
                "nivel_comprension": "intermedio"
            }
            
            if response.status_code == 200:
                resultado_ia = response.json()
                respuesta_ia = resultado_ia.get('response', '').strip()
                
                import re
                json_match = re.search(r'\{[\s\S]*\}', respuesta_ia)
                if json_match:
                    try:
                        analisis = json.loads(json_match.group())
                    except:
                        pass
        
        # Determinar nivel basado en porcentaje si no lo dio la IA
        if porcentaje >= 80:
            nivel_por_puntaje = "avanzado"
        elif porcentaje >= 50:
            nivel_por_puntaje = "intermedio"
        else:
            nivel_por_puntaje = "basico"
        
        # Generar fortalezas/debilidades automáticas si la IA no las dio
        if not analisis.get("fortalezas"):
            fortalezas = []
            if stats["mcq"]["total"] > 0 and stats["mcq"]["correct"] / stats["mcq"]["total"] >= 0.7:
                fortalezas.append("Buena comprensión de ideas principales y detalles específicos (MCQ)")
            if stats["true_false"]["total"] > 0 and stats["true_false"]["correct"] / stats["true_false"]["total"] >= 0.7:
                fortalezas.append("Habilidad para evaluar afirmaciones críticamente (True/False)")
            if stats["short_answer"]["scores"] and sum(stats["short_answer"]["scores"]) / len(stats["short_answer"]["scores"]) >= 6:
                fortalezas.append("Capacidad de expresar comprensión por escrito (Short Answer)")
            if not fortalezas:
                fortalezas.append("Participación activa en el ejercicio")
            analisis["fortalezas"] = fortalezas
        
        if not analisis.get("debilidades"):
            debilidades = []
            if stats["mcq"]["total"] > 0 and stats["mcq"]["correct"] / stats["mcq"]["total"] < 0.5:
                debilidades.append("Necesita mejorar identificación de ideas principales (MCQ)")
            if stats["true_false"]["total"] > 0 and stats["true_false"]["correct"] / stats["true_false"]["total"] < 0.5:
                debilidades.append("Dificultad para evaluar veracidad de afirmaciones (True/False)")
            if stats["short_answer"]["scores"] and sum(stats["short_answer"]["scores"]) / len(stats["short_answer"]["scores"]) < 5:
                debilidades.append("Expresión escrita de conceptos puede mejorar (Short Answer)")
            if not debilidades:
                debilidades.append("Sigue practicando para consolidar conocimientos")
            analisis["debilidades"] = debilidades
        
        if not analisis.get("recomendaciones"):
            analisis["recomendaciones"] = [
                "Practica lectura de textos similares y subraya ideas principales",
                "Antes de responder, relee el fragmento relevante del texto",
                "Para respuestas escritas, incluye siempre las palabras clave del tema"
            ]
        
        print(f"✅ Evaluación completada:")
        print(f"   📊 Puntaje: {puntaje_total}/{puntaje_maximo} ({porcentaje:.1f}%)")
        print(f"   🎯 Nivel: {analisis.get('nivel_comprension', nivel_por_puntaje)}")
        
        return {
            "success": True,
            "evaluacion": {
                "puntaje_total": puntaje_total,
                "puntaje_maximo": puntaje_maximo,
                "porcentaje": round(porcentaje, 1),
                "aprobado": porcentaje >= 60,
                "resultados_por_pregunta": resultados_por_pregunta,
                "estadisticas": {
                    "mcq": stats["mcq"],
                    "true_false": stats["true_false"],
                    "short_answer": {
                        "total": stats["short_answer"]["total"],
                        "satisfactory": len([s for s in stats["short_answer"]["scores"] if s >= 6])
                    }
                },
                "analisis_inteligente": analisis
            }
        }
        
    except Exception as e:
        print(f"❌ Error evaluando reading comprehension: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error al evaluar: {str(e)}")


@app.post("/api/examenes/pausar")
async def pausar_examen(datos: dict):
    """Guarda el progreso de un examen o práctica para continuarlo después"""
    try:
        es_practica = datos.get("es_practica", False)
        carpeta_ruta = datos.get("carpeta_ruta")
        if es_practica and (
            not carpeta_ruta
            or carpeta_ruta in ["Examenes_Generales", "Practicas_Generales"]
        ):
            return JSONResponse(
                content={
                    "success": False,
                    "error": "No se puede pausar una práctica sin la carpeta del curso.",
                },
                status_code=400,
            )
        carpeta_ruta = carpeta_ruta or "Examenes_Generales"
        if es_practica and str(carpeta_ruta).replace("\\", "/").strip("/") == "practicas":
            return JSONResponse(
                content={
                    "success": False,
                    "error": "Las prácticas no se pueden guardar en la carpeta central 'extracciones/practicas'.",
                },
                status_code=400,
            )
        carpeta_nombre = datos.get("carpeta_nombre") or "Exámenes Generales"
        preguntas = datos.get("preguntas", [])
        respuestas = datos.get("respuestas", {})
        fecha_inicio = datos.get("fecha_inicio")
        practica_id = datos.get("practica_id")
        archivo_original = datos.get("archivo_original")
        archivo_en_progreso = datos.get("archivo_en_progreso")
        
        # 🔥 LIMPIAR CARPETA_RUTA: Eliminar prefijos no deseados
        if carpeta_ruta and carpeta_ruta not in ["Examenes_Generales", "Practicas_Generales"]:
            print(f"\n🔍 DEBUG pausar - carpeta_ruta original: '{carpeta_ruta}'")
            carpeta_ruta_limpia = carpeta_ruta.replace("\\", "/")
            prefijos_eliminar = ["extracciones/", "Practicas/", "practicas/"]
            for prefijo in prefijos_eliminar:
                if carpeta_ruta_limpia.startswith(prefijo):
                    carpeta_ruta_limpia = carpeta_ruta_limpia[len(prefijo):]
                    print(f"   🧹 Eliminado prefijo '{prefijo}'")
            carpeta_ruta = carpeta_ruta_limpia.replace("/", "\\")
            if es_practica and (
                not carpeta_ruta.strip("\\")
                or carpeta_ruta.replace("\\", "/").strip("/") == "practicas"
            ):
                return JSONResponse(
                    content={
                        "success": False,
                        "error": "No se encontró una carpeta de curso válida para guardar esta práctica.",
                    },
                    status_code=400,
                )
            print(f"   ✅ carpeta_ruta limpia: '{carpeta_ruta}'\n")
        
        print(f"⏸️ Pausando {'práctica' if es_practica else 'examen'} para carpeta: {carpeta_ruta}")
        
        # Determinar carpeta de destino
        if carpeta_ruta in ["Examenes_Generales", "Practicas_Generales"]:
            # Carpetas por defecto: usar estructura antigua con subcarpetas
            tipo_carpeta = "practicas" if es_practica else "examenes"
            carpeta_examenes_base = Path(tipo_carpeta) / carpeta_ruta
            # Para carpetas generales, usar subcarpeta
            nombre_subcarpeta = "practicas_progreso" if es_practica else "examenes_progreso"
            carpeta_destino = carpeta_examenes_base / nombre_subcarpeta
        else:
            # 🔥 Carpetas de extracciones: guardar DIRECTAMENTE en la carpeta del documento
            _, carpeta_destino = _mobile_sync_path(carpeta_ruta)
        
        carpeta_destino.mkdir(parents=True, exist_ok=True)
        
        print(f"   📁 Guardando en: {carpeta_destino}")
        
        # Replace both the original item and any previous paused snapshot.
        for nombre_archivo in (archivo_original, archivo_en_progreso):
            if not nombre_archivo:
                continue
            if Path(nombre_archivo).name != nombre_archivo:
                raise HTTPException(status_code=400, detail="Nombre de archivo de práctica no válido.")
            candidatos = [carpeta_destino / nombre_archivo]
            if es_practica and carpeta_destino.resolve().is_relative_to(
                _extracciones_usuario().resolve()
            ):
                candidatos.extend(_extracciones_usuario().rglob(nombre_archivo))
            for archivo_existente in dict.fromkeys(candidatos):
                if not archivo_existente.is_file():
                    continue
                if practica_id:
                    try:
                        existente = json.loads(
                            archivo_existente.read_text(encoding="utf-8")
                        )
                    except (OSError, json.JSONDecodeError):
                        continue
                    if not isinstance(existente, dict) or str(
                        existente.get("id")
                    ) != str(practica_id):
                        continue
                archivo_existente.unlink()
                print(f"🗑️ Archivo anterior eliminado temporalmente: {archivo_existente}")
        
        # Crear nuevo archivo de progreso con timestamp nuevo
        fecha = datetime.now().strftime("%Y%m%d_%H%M%S")
        prefijo_archivo = "practica_progreso" if es_practica else "examen_progreso"
        archivo_progreso = carpeta_destino / f"{prefijo_archivo}_{fecha}.json"
        if archivo_progreso.exists():
            archivo_progreso = carpeta_destino / (
                f"{prefijo_archivo}_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}.json"
            )
        timestamp = fecha
        
        datos_progreso = {
            "id": str(practica_id) if es_practica and practica_id else timestamp,
            "archivo": archivo_progreso.name,
            "archivo_original": archivo_original,  # 🔥 GUARDAR NOMBRE ORIGINAL
            "carpeta_ruta": carpeta_ruta,
            "carpeta_nombre": carpeta_nombre,
            "carpeta": carpeta_ruta,  # 🔥 Campo que espera el frontend
            "ruta": carpeta_ruta,  # 🔥 Campo que espera el frontend
            "preguntas": preguntas,
            "respuestas": respuestas,
            "fecha_inicio": fecha_inicio,
            "fecha": fecha_inicio or datetime.now().isoformat(),  # 🔥 Campo que espera el frontend
            "fecha_pausa": datetime.now().isoformat(),
            "tipo": "en_progreso",
            "completada": False,  # 🔥 Para que aparezca en "sin completar"
            "estado": "pausada" if es_practica else "en_progreso",
            "en_progreso": True,
            "es_practica": es_practica  # 🔥 CAMPO CRÍTICO para distinguir tipo
        }
        
        with open(archivo_progreso, 'w', encoding='utf-8') as f:
            json.dump(datos_progreso, f, ensure_ascii=False, indent=2)
        
        print(f"✅ Examen pausado guardado en: {archivo_progreso}")
        
        return {
            "success": True,
            "message": "Examen pausado correctamente",
            "archivo": archivo_progreso.name,
            "practica_id": datos_progreso["id"] if es_practica else None,
        }
    except Exception as e:
        print(f"❌ Error pausando examen: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error al pausar examen: {str(e)}")


@app.post("/api/examenes/guardar-temporal")
async def guardar_examen_temporal(datos: dict):
    """Guarda el examen en curso aislado por cuenta para recuperarlo después"""
    try:
        archivo_temp = _resolver_ruta_usuario("temp_examenes/examen_en_curso.json", crear_padre=True)
        
        datos_examen = {
            "preguntas": datos.get("preguntas", []),
            "respuestas": datos.get("respuestas", {}),
            "carpeta": datos.get("carpeta"),
            "fecha_guardado": datetime.now().isoformat()
        }
        
        with open(archivo_temp, 'w', encoding='utf-8') as f:
            json.dump(datos_examen, f, ensure_ascii=False, indent=2)
        
        print(f"💾 Examen temporal guardado en: {archivo_temp}")
        
        return {"success": True, "message": "Guardado automático completado"}
    except Exception as e:
        print(f"❌ Error guardando examen temporal: {e}")
        # No lanzar error para que no interrumpa al usuario
        return {"success": False, "message": str(e)}


@app.get("/api/examenes/cargar-temporal")
async def cargar_examen_temporal():
    """Carga el examen temporal de la cuenta si existe"""
    try:
        archivo_temp = _resolver_ruta_usuario("temp_examenes/examen_en_curso.json")
        
        if not archivo_temp.exists():
            return {"success": False, "message": "No hay examen temporal guardado"}
        
        with open(archivo_temp, 'r', encoding='utf-8') as f:
            datos = json.load(f)
        
        print(f"📂 Examen temporal cargado desde: {archivo_temp}")
        
        return {
            "success": True,
            "examen": datos
        }
    except Exception as e:
        print(f"❌ Error cargando examen temporal: {e}")
        return {"success": False, "message": str(e)}


@app.delete("/api/examenes/limpiar-temporal")
async def limpiar_examen_temporal():
    """Elimina el examen temporal de la cuenta"""
    try:
        archivo_temp = _resolver_ruta_usuario("temp_examenes/examen_en_curso.json")
        
        if archivo_temp.exists():
            archivo_temp.unlink()
            print(f"🗑️ Examen temporal eliminado")
        
        return {"success": True, "message": "Examen temporal eliminado"}
    except Exception as e:
        print(f"❌ Error eliminando examen temporal: {e}")
        return {"success": False, "message": str(e)}


@app.delete("/api/examenes/carpeta")
async def eliminar_carpeta_examenes(ruta: str, forzar: bool = False):
    """Elimina una carpeta de exámenes (forzar=true elimina con contenido)"""
    try:
        base_examenes = Path("examenes")
        ruta_completa = base_examenes / ruta if ruta else None
        
        if not ruta_completa or not ruta_completa.exists():
            raise HTTPException(status_code=404, detail="Carpeta no encontrada")
        
        # Verificar si tiene contenido
        tiene_contenido = any(ruta_completa.iterdir())
        
        if tiene_contenido and not forzar:
            raise HTTPException(
                status_code=400, 
                detail="La carpeta contiene archivos. Use forzar=true para eliminar con contenido"
            )
        
        # Eliminar carpeta
        import shutil
        shutil.rmtree(ruta_completa)
        print(f"🗑️ Carpeta de exámenes eliminada: {ruta}")
        
        return {"success": True, "mensaje": "Carpeta eliminada"}
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error eliminando carpeta de exámenes: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/examenes/examen")
async def eliminar_examen(ruta: str, archivo: str):
    """Elimina un examen específico (completado o en progreso) - busca en TODAS las ubicaciones posibles"""
    try:
        print(f"\n🗑️ DELETE /api/examenes/examen")
        print(f"   Ruta recibida: '{ruta}'")
        print(f"   Archivo recibido: '{archivo}'")
        
        archivos_eliminados = 0
        ubicaciones_busqueda = []
        
        # 🔥 BUSCAR EN TODAS LAS UBICACIONES POSIBLES (eliminar duplicados)
        if not archivo or Path(archivo).name != archivo or ".." in archivo:
            raise HTTPException(status_code=400, detail="Nombre de archivo inválido.")
        carpeta_examen = _resolver_ruta_usuario(ruta, permitir_raiz=True)
        
        # 1. extracciones/{ruta}/archivo
        ubicaciones_busqueda.append(_resolver_ruta_usuario(archivo, subcarpeta=ruta))
        
        # 2. extracciones/{ruta}/examenes_progreso/archivo
        ubicaciones_busqueda.append(_resolver_ruta_usuario(f"examenes_progreso/{archivo}", subcarpeta=ruta))
        
        # 3. extracciones/{ruta}/resultados_examenes/archivo (legacy)
        ubicaciones_busqueda.append(_resolver_ruta_usuario(f"resultados_examenes/{archivo}", subcarpeta=ruta))
        
        # 4. examenes/{ruta}/archivo (vieja estructura) - validado dentro de examenes/
        old_base = Path("examenes").resolve()
        rel_examen = carpeta_examen.relative_to(_extracciones_usuario().resolve())
        for old_candidate in (old_base / rel_examen / archivo, old_base / rel_examen / "examenes_progreso" / archivo):
            old_resolved = old_candidate.resolve()
            if old_resolved.is_relative_to(old_base):
                ubicaciones_busqueda.append(old_resolved)
        
        # 5. extracciones/Practicas/{ruta}/archivo (por si hay copias mal ubicadas)
        ubicaciones_busqueda.append(_resolver_ruta_usuario(f"{rel_examen.as_posix()}/{archivo}" if str(rel_examen) != "." else archivo, subcarpeta="Practicas"))
        
        print(f"   Buscando en {len(ubicaciones_busqueda)} ubicaciones posibles...")
        
        # Eliminar de TODAS las ubicaciones donde exista
        for ubicacion in ubicaciones_busqueda:
            if ubicacion.exists():
                print(f"   🗑️ Eliminando: {ubicacion}")
                ubicacion.unlink()
                archivos_eliminados += 1
        
        if archivos_eliminados == 0:
            print(f"   ❌ Archivo no encontrado en ninguna ubicación")
            raise HTTPException(status_code=404, detail="Examen no encontrado")
        
        print(f"   ✅ {archivos_eliminados} archivo(s) eliminado(s)")
        
        return {"success": True, "mensaje": f"Examen eliminado ({archivos_eliminados} copias)", "archivos_eliminados": archivos_eliminados}
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error eliminando examen: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/examenes/carpetas")
async def listar_carpetas_examenes(ruta: str = ""):
    """Lista carpetas y exámenes en una ruta de extracciones/ (donde se guardan los ExamenGeneral.json)"""
    try:
        print(f"\n{'='*60}")
        print(f"🔍 GET /api/examenes/carpetas - ruta: '{ruta}'")
        print(f"{'='*60}")
        
        # Construir ruta completa
        base_examenes = _extracciones_usuario()
        ruta_completa = _resolver_ruta_usuario(ruta or "", permitir_raiz=True)
        
        print(f"📁 Ruta completa: {ruta_completa}")
        print(f"   Existe: {ruta_completa.exists()}")
        
        if not ruta_completa.exists():
            raise HTTPException(status_code=404, detail="Ruta no encontrada")
        
        carpetas = []
        examenes_completados = []
        examenes_progreso = []
        examenes_progreso_global = []
        
        # Si estamos en la raíz, buscar TODOS los exámenes en progreso recursivamente
        if not ruta:
            print("📊 Buscando todos los exámenes en progreso en extracciones/...")
            # Buscar ExamenGeneral.json sin completar
            for archivo in base_examenes.rglob("ExamenGeneral.json"):
                try:
                    with open(archivo, 'r', encoding='utf-8') as f:
                        examen = json.load(f)
                        # Tratar null como False (no completado)
                        if examen.get("completado") is not True:
                            # 🔥 AGREGAR información de ruta y archivo para poder eliminar
                            carpeta_relativa = archivo.parent.relative_to(base_examenes)
                            examen["carpeta_ruta"] = str(carpeta_relativa).replace("\\", "/")
                            examen["archivo"] = "ExamenGeneral.json"
                            examenes_progreso_global.append(examen)
                except Exception as e:
                    print(f"Error leyendo {archivo}: {e}")
            print(f"   ✅ Encontrados {len(examenes_progreso_global)} exámenes en progreso")
        
        # Listar carpetas
        for item in sorted(ruta_completa.iterdir()):
            if item.is_dir():
                # Contar exámenes en la carpeta
                num_completados = 0
                num_progreso = 0
                
                # 🔥 Verificar ExamenGeneral.json (nuevo formato)
                examen_general = item / "ExamenGeneral.json"
                if examen_general.exists():
                    try:
                        with open(examen_general, 'r', encoding='utf-8') as f:
                            examen = json.load(f)
                            if examen.get("completado", False):
                                num_completados += 1
                            else:
                                num_progreso += 1
                    except Exception as e:
                        print(f"Error leyendo {examen_general}: {e}")
                
                # 🔥 También contar archivos legacy (examen_*.json) para no ignorarlos
                for archivo_legacy in item.glob("examen_*.json"):
                    try:
                        with open(archivo_legacy, 'r', encoding='utf-8') as f:
                            examen = json.load(f)
                            # Verificar que NO sea práctica
                            if not examen.get("es_practica", False):
                                # 🔥 Verificar completado: usar campo "completado" O campo "tipo"
                                esta_completado = (
                                    examen.get("completado") is True or 
                                    examen.get("tipo") == "completado"
                                )
                                if esta_completado:
                                    num_completados += 1
                                else:
                                    num_progreso += 1
                    except Exception as e:
                        print(f"Error leyendo {archivo_legacy}: {e}")
                
                carpetas.append({
                    "nombre": item.name,
                    "ruta": str(item.relative_to(base_examenes)) if ruta else item.name,
                    "num_completados": num_completados,
                    "num_progreso": num_progreso,
                    "total_examenes": num_completados + num_progreso
                })
        
        # Listar exámenes completados en esta carpeta
        # 🔥 Buscar ExamenGeneral.json
        examen_general = ruta_completa / "ExamenGeneral.json"
        if examen_general.exists():
            try:
                with open(examen_general, 'r', encoding='utf-8') as f:
                    examen = json.load(f)
                    # Tratar null como False
                    if examen.get("completado") is True:
                        # 🔥 AGREGAR metadatos de ruta y archivo
                        carpeta_relativa = ruta_completa.relative_to(base_examenes) if ruta else Path(".")
                        examen["carpeta_ruta"] = str(carpeta_relativa).replace("\\", "/")
                        examen["archivo"] = "ExamenGeneral.json"
                        examenes_completados.append(examen)
            except Exception as e:
                print(f"Error leyendo {examen_general}: {e}")
        
        # 🔥 También buscar archivos legacy (examen_*.json)
        for archivo_legacy in sorted(ruta_completa.glob("examen_*.json"), reverse=True):
            try:
                with open(archivo_legacy, 'r', encoding='utf-8') as f:
                    examen = json.load(f)
                    # Verificar que NO sea práctica y esté completado
                    # 🔥 Usar campo "completado" O campo "tipo"
                    esta_completado = (
                        examen.get("completado") is True or 
                        examen.get("tipo") == "completado"
                    )
                    if not examen.get("es_practica", False) and esta_completado:
                        # 🔥 AGREGAR metadatos de ruta y archivo (solo si no existen)
                        if ruta:
                            carpeta_relativa = ruta_completa.relative_to(base_examenes)
                            if not examen.get("carpeta_ruta"):
                                examen["carpeta_ruta"] = str(carpeta_relativa).replace("\\", "/")
                        if not examen.get("archivo"):
                            examen["archivo"] = archivo_legacy.name
                        examenes_completados.append(examen)
            except Exception as e:
                print(f"Error leyendo {archivo_legacy}: {e}")
        
        # Listar exámenes en progreso en esta carpeta específica (solo si no es raíz)
        if ruta:
            # 🔥 Buscar ExamenGeneral.json sin completar
            examen_general = ruta_completa / "ExamenGeneral.json"
            if examen_general.exists():
                try:
                    with open(examen_general, 'r', encoding='utf-8') as f:
                        examen = json.load(f)
                        # Tratar null como False (no completado)
                        if examen.get("completado") is not True:
                            # 🔥 AGREGAR metadatos de ruta y archivo
                            carpeta_relativa = ruta_completa.relative_to(base_examenes)
                            examen["carpeta_ruta"] = str(carpeta_relativa).replace("\\", "/")
                            examen["archivo"] = "ExamenGeneral.json"
                            examenes_progreso.append(examen)
                except Exception as e:
                    print(f"Error leyendo {examen_general}: {e}")
            
            # 🔥 También buscar archivos legacy sin completar
            for archivo_legacy in sorted(ruta_completa.glob("examen_*.json"), reverse=True):
                try:
                    with open(archivo_legacy, 'r', encoding='utf-8') as f:
                        examen = json.load(f)
                        # Verificar que NO sea práctica y NO esté completado
                        # 🔥 Usar campo "completado" O campo "tipo"
                        esta_completado = (
                            examen.get("completado") is True or 
                            examen.get("tipo") == "completado"
                        )
                        if not examen.get("es_practica", False) and not esta_completado:
                            # 🔥 AGREGAR metadatos de ruta y archivo
                            carpeta_relativa = ruta_completa.relative_to(base_examenes)
                            examen["carpeta_ruta"] = str(carpeta_relativa).replace("\\", "/")
                            examen["archivo"] = archivo_legacy.name
                            examenes_progreso.append(examen)
                except Exception as e:
                    print(f"Error leyendo {archivo_legacy}: {e}")
        
        print(f"\n📊 RESULTADOS:")
        print(f"   Carpetas: {len(carpetas)}")
        print(f"   Exámenes completados: {len(examenes_completados)}")
        print(f"   Exámenes en progreso: {len(examenes_progreso)}")
        print(f"   Exámenes progreso global: {len(examenes_progreso_global)}")
        print(f"{'='*60}\n")
        
        return {
            "ruta_actual": ruta,
            "carpetas": carpetas,
            "examenes_completados": examenes_completados,
            "examenes_progreso": examenes_progreso,
            "examenes_progreso_global": examenes_progreso_global  # Solo lleno en raíz
        }
    except Exception as e:
        print(f"Error listando carpetas de exámenes: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/examenes/listar")
async def listar_examenes():
    """Lista todos los exámenes guardados (completados y en progreso) - DEPRECATED"""
    try:
        # Buscar en la carpeta examenes/ con estructura paralela
        carpeta_examenes = Path("examenes")
        completados = []
        en_progreso = []
        
        if carpeta_examenes.exists():
            # Buscar recursivamente en todas las carpetas de examenes/
            for carpeta in carpeta_examenes.rglob("*"):
                if not carpeta.is_dir():
                    continue
                
                # Buscar exámenes completados directamente en la carpeta
                for archivo in sorted(carpeta.glob("examen_*.json"), reverse=True):
                    try:
                        with open(archivo, 'r', encoding='utf-8') as f:
                            examen = json.load(f)
                            if examen.get("tipo") == "completado":
                                completados.append(examen)
                    except Exception as e:
                        print(f"Error leyendo examen completado {archivo}: {e}")
                
                # Buscar exámenes en progreso
                carpeta_progreso = carpeta / "examenes_progreso"
                if carpeta_progreso.exists():
                    for archivo in sorted(carpeta_progreso.glob("examen_progreso_*.json"), reverse=True):
                        try:
                            with open(archivo, 'r', encoding='utf-8') as f:
                                examen = json.load(f)
                                en_progreso.append(examen)
                        except Exception as e:
                            print(f"Error leyendo examen en progreso {archivo}: {e}")
        
        print(f"📊 Exámenes encontrados: {len(completados)} completados, {len(en_progreso)} en progreso")
        
        return {
            "success": True,
            "completados": completados,
            "enProgreso": en_progreso
        }
    except Exception as e:
        print(f"Error listando exámenes: {e}")
        raise HTTPException(status_code=500, detail=f"Error al listar exámenes: {str(e)}")


@app.post("/api/examenes/actualizar")
async def actualizar_examen(datos: dict):
    """Actualiza un examen existente (por ejemplo, marcar preguntas como corregidas)"""
    try:
        carpeta_ruta = datos.get("carpeta_ruta")
        tipo_carpeta = datos.get("tipo_carpeta", "examenes")  # "examenes" o "practicas"
        archivo_nombre = datos.get("archivo")
        datos_examen = datos.get("datos")
        
        if not carpeta_ruta or not archivo_nombre or not datos_examen:
            raise HTTPException(status_code=400, detail="Faltan parámetros requeridos")
        
        # Construir ruta al archivo
        carpeta_destino = Path(tipo_carpeta) / carpeta_ruta
        archivo_path = carpeta_destino / archivo_nombre
        
        if not archivo_path.exists():
            raise HTTPException(status_code=404, detail=f"Examen no encontrado: {archivo_path}")
        
        # Guardar examen actualizado
        with open(archivo_path, 'w', encoding='utf-8') as f:
            json.dump(datos_examen, f, ensure_ascii=False, indent=2)
        
        print(f"✅ Examen actualizado: {archivo_path}")
        
        return {
            "success": True,
            "message": "Examen actualizado correctamente"
        }
    except Exception as e:
        print(f"❌ Error actualizando examen: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error al actualizar examen: {str(e)}")


# =============================
# TIMER SYNC ENDPOINTS
# =============================
# Timer sync removido - Los contadores se ejecutan localmente en el navegador
# y los datos se envían al servidor solo cuando es necesario




# =============================
# GESTIÓN DE DATOS PERSISTENTES (NOTAS, FLASHCARDS, PRÁCTICAS)
# =============================
EXTRACCIONES_PATH = Path("extracciones")

from contextvars import ContextVar

_USUARIO_ACTIVO: ContextVar[Optional[str]] = ContextVar("usuario_activo", default=None)
_EXTRACCIONES_USUARIO: ContextVar[Optional[Path]] = ContextVar("extracciones_usuario", default=None)


def _extracciones_usuario() -> Path:
    ruta = _EXTRACCIONES_USUARIO.get()
    if ruta is None:
        raise HTTPException(
            status_code=409,
            detail="Prepara la carpeta de esta cuenta en la PC antes de acceder a los datos.",
        )
    return ruta


def _cursos_db_usuario() -> CursosDatabase:
    return CursosDatabase(str(_extracciones_usuario()))

def _resolver_ruta_usuario(
    ruta_relativa: str,
    subcarpeta: str | None = None,
    *,
    permitir_raiz: bool = False,
    crear_padre: bool = False,
) -> Path:
    if not isinstance(ruta_relativa, str) or "\x00" in ruta_relativa:
        raise HTTPException(status_code=400, detail="Ruta inválida.")

    texto = ruta_relativa.strip()
    limpia = texto.replace("\\", "/")

    # Bloquea rutas absolutas POSIX, Windows (C:\...), UNC (\\servidor\...) y relativas a unidad (C:foo)
    if (
        limpia.startswith("/")
        or Path(texto).is_absolute()
        or bool(Path(texto).drive)
        or (len(limpia) >= 2 and limpia[1] == ":")
    ):
        raise HTTPException(status_code=400, detail="No se permiten rutas absolutas.")

    if not limpia or limpia == ".":
        if not permitir_raiz:
            raise HTTPException(status_code=400, detail="Ruta vacía no permitida.")
        limpia = ""

    raiz_usuario = Path(_extracciones_usuario()).resolve()
    base = raiz_usuario

    if subcarpeta is not None:
        if not isinstance(subcarpeta, str) or "\x00" in subcarpeta:
            raise HTTPException(status_code=400, detail="Subcarpeta inválida.")
        sub_texto = subcarpeta.strip()
        sub_limpia = sub_texto.replace("\\", "/")
        if sub_limpia:
            if (
                sub_limpia.startswith("/")
                or Path(sub_texto).is_absolute()
                or bool(Path(sub_texto).drive)
                or (len(sub_limpia) >= 2 and sub_limpia[1] == ":")
            ):
                raise HTTPException(status_code=400, detail="Subcarpeta inválida.")
            base = (raiz_usuario / sub_limpia).resolve()
            try:
                base.relative_to(raiz_usuario)
            except ValueError:
                raise HTTPException(status_code=400, detail="Subcarpeta inválida.")

    destino = (base / limpia).resolve() if limpia else base
    try:
        destino.relative_to(base)
    except ValueError:
        raise HTTPException(
            status_code=403,
            detail="Acceso denegado: la ruta sale del directorio de la cuenta.",
        )

    if not permitir_raiz and destino == base:
        raise HTTPException(status_code=400, detail="Ruta vacía no permitida.")

    if crear_padre and destino != base:
        destino.parent.mkdir(parents=True, exist_ok=True)
    return destino
EXAMENES_PATH = Path("examenes")  # 🔥 NUEVA RUTA PARA EXÁMENES (paralela a extracciones/)
PRACTICAS_PATH = Path("practicas")  # 🔥 NUEVA RUTA PARA PRÁCTICAS (paralela a extracciones/)

def get_datos(tipo: str):
    """Lee notas, flashcards o prácticas desde archivos JSON"""
    try:
        # Si es flashcards, agregar todas las flashcards de todas las carpetas
        if tipo == "flashcards":
            flashcards_por_id = {}  # Diccionario para deduplicar por ID
            archivos_modificados = []  # Archivos que necesitan actualización
            
            # Leer flashcards.json central (legacy)
            archivo_central = _extracciones_usuario() / tipo / f"{tipo}.json"
            if archivo_central.exists():
                with open(archivo_central, "r", encoding="utf-8") as f:
                    flashcards_central = json.load(f)
                    for fc in flashcards_central:
                        flashcards_por_id[str(fc.get("id"))] = fc
            
            # Leer flashcards.json de cada carpeta recursivamente
            for archivo_flashcard in _extracciones_usuario().rglob("flashcards.json"):
                # Saltar el archivo central
                if archivo_flashcard == archivo_central:
                    continue
                try:
                    # Calcular la carpeta real basada en la ubicación física
                    carpeta_real = str(archivo_flashcard.parent.relative_to(_extracciones_usuario())).replace("\\", "/")
                    if carpeta_real == ".":
                        carpeta_real = ""
                    
                    with open(archivo_flashcard, "r", encoding="utf-8") as f:
                        flashcards_carpeta = json.load(f)
                    
                    flashcards_actualizadas = False
                    for fc in flashcards_carpeta:
                        fc_id = str(fc.get("id"))
                        carpeta_en_fc = (fc.get("carpeta", "") or "").replace("\\", "/")
                        
                        # Si la carpeta guardada no coincide con la ubicación física, actualizar
                        if carpeta_en_fc != carpeta_real:
                            print(f"📍 Corrigiendo flashcard: '{carpeta_en_fc}' -> '{carpeta_real}'")
                            fc["carpeta"] = carpeta_real
                            flashcards_actualizadas = True
                        
                        # Deduplicar: priorizar versión de ubicación física
                        if fc_id in flashcards_por_id:
                            print(f"⚠️ Flashcard duplicada ID={fc_id}, usando: {archivo_flashcard}")
                        flashcards_por_id[fc_id] = fc
                    
                    # Si hubo cambios, guardar el archivo actualizado
                    if flashcards_actualizadas:
                        archivos_modificados.append((archivo_flashcard, flashcards_carpeta))
                except Exception as e:
                    print(f"⚠️ Error leyendo {archivo_flashcard}: {e}")
            
            # Guardar archivos que fueron modificados
            for archivo, flashcards in archivos_modificados:
                try:
                    with open(archivo, "w", encoding="utf-8") as f:
                        json.dump(flashcards, f, indent=2, ensure_ascii=False)
                    print(f"✅ Flashcards actualizado: {archivo}")
                except Exception as e:
                    print(f"❌ Error actualizando {archivo}: {e}")
            
            todas_flashcards = list(flashcards_por_id.values())
            print(f"📚 Flashcards cargadas: {len(todas_flashcards)} (deduplicadas)")
            return JSONResponse(content=todas_flashcards)
        
        # Si es practicas, agregar todas las prácticas de todas las carpetas
        elif tipo == "practicas":
            todas_practicas = []
            
            # Solo leer el espacio de archivos de la cuenta activa.
            carpetas_busqueda = [_extracciones_usuario()]
            
            # Leer practicas.json central (legacy)
            archivo_central = _extracciones_usuario() / tipo / f"{tipo}.json"
            if archivo_central.exists():
                with open(archivo_central, "r", encoding="utf-8") as f:
                    practicas_central = json.load(f)
                    todas_practicas.extend(practicas_central)
            
            # Leer practicas.json de cada carpeta recursivamente EN TODAS LAS UBICACIONES
            for carpeta_raiz in carpetas_busqueda:
                if not carpeta_raiz.exists():
                    continue
                    
                for archivo_practica in carpeta_raiz.rglob("practica*.json"):
                    # Saltar el archivo central
                    if archivo_practica == archivo_central:
                        continue
                    try:
                        with open(archivo_practica, "r", encoding="utf-8") as f:
                            contenido = json.load(f)
                            # Puede ser una sola práctica o una lista
                            if isinstance(contenido, list):
                                todas_practicas.extend(contenido)
                            elif isinstance(contenido, dict):
                                todas_practicas.append(contenido)
                    except Exception as e:
                        print(f"⚠️ Error leyendo {archivo_practica}: {e}")
            
            print(f"🎯 Prácticas cargadas: {len(todas_practicas)} total")
            return JSONResponse(content=todas_practicas)
        
        # Si es examenes, agregar todos los exámenes de todas las carpetas
        elif tipo == "examenes":
            todos_examenes = []
            
            # Solo leer el espacio de archivos de la cuenta activa.
            carpetas_busqueda = [_extracciones_usuario()]
            
            # Leer examenes.json central (legacy)
            archivo_central = _extracciones_usuario() / tipo / f"{tipo}.json"
            if archivo_central.exists():
                with open(archivo_central, "r", encoding="utf-8") as f:
                    examenes_central = json.load(f)
                    todos_examenes.extend(examenes_central)
            
            # Leer examenes.json de cada carpeta recursivamente EN TODAS LAS UBICACIONES
            for carpeta_raiz in carpetas_busqueda:
                if not carpeta_raiz.exists():
                    continue
                    
                for archivo_examen in carpeta_raiz.rglob("examen*.json"):
                    # Saltar el archivo central
                    if archivo_examen == archivo_central:
                        continue
                    try:
                        with open(archivo_examen, "r", encoding="utf-8") as f:
                            contenido = json.load(f)
                            # Puede ser un solo examen o una lista
                            if isinstance(contenido, list):
                                todos_examenes.extend(contenido)
                            elif isinstance(contenido, dict):
                                todos_examenes.append(contenido)
                    except Exception as e:
                        print(f"⚠️ Error leyendo {archivo_examen}: {e}")
            
            print(f"📋 Exámenes cargados: {len(todos_examenes)} total")
            return JSONResponse(content=todos_examenes)
        
        # Si es notas, agregar todas las notas de todas las carpetas
        elif tipo == "notas":
            notas_por_id = {}  # Diccionario para deduplicar por ID
            archivos_modificados = []  # Archivos que necesitan actualización
            
            # Leer notas.json central (legacy)
            archivo_central = _extracciones_usuario() / tipo / f"{tipo}.json"
            if archivo_central.exists():
                with open(archivo_central, "r", encoding="utf-8") as f:
                    notas_central = json.load(f)
                    for nota in notas_central:
                        notas_por_id[str(nota.get("id"))] = nota
            
            # Leer notas.json de cada carpeta recursivamente
            for archivo_nota in _extracciones_usuario().rglob("notas.json"):
                # Saltar el archivo central
                if archivo_nota == archivo_central:
                    continue
                try:
                    # Calcular la carpeta real basada en la ubicación física
                    carpeta_real = str(archivo_nota.parent.relative_to(_extracciones_usuario()))
                    if carpeta_real == ".":
                        carpeta_real = ""
                    
                    with open(archivo_nota, "r", encoding="utf-8") as f:
                        notas_carpeta = json.load(f)
                    
                    notas_actualizadas = False
                    for nota in notas_carpeta:
                        nota_id = str(nota.get("id"))
                        carpeta_en_nota = nota.get("carpeta", "")
                        
                        # Si la carpeta guardada no coincide con la ubicación física, actualizar
                        if carpeta_en_nota != carpeta_real:
                            print(f"📍 Corrigiendo ubicación: '{carpeta_en_nota}' -> '{carpeta_real}'")
                            nota["carpeta"] = carpeta_real
                            notas_actualizadas = True
                        
                        # Deduplicar: priorizar versión de ubicación física
                        if nota_id in notas_por_id:
                            print(f"⚠️ Duplicado ID={nota_id}, usando: {archivo_nota}")
                        notas_por_id[nota_id] = nota
                    
                    # Si hubo cambios, guardar el archivo actualizado
                    if notas_actualizadas:
                        archivos_modificados.append((archivo_nota, notas_carpeta))
                except Exception as e:
                    print(f"⚠️ Error leyendo {archivo_nota}: {e}")
            
            # Guardar archivos que fueron modificados
            for archivo, notas in archivos_modificados:
                try:
                    with open(archivo, "w", encoding="utf-8") as f:
                        json.dump(notas, f, indent=2, ensure_ascii=False)
                    print(f"✅ Actualizado: {archivo}")
                except Exception as e:
                    print(f"❌ Error actualizando {archivo}: {e}")
            
            todas_notas = list(notas_por_id.values())
            print(f"📝 Notas cargadas: {len(todas_notas)} (deduplicadas)")
            return JSONResponse(content=todas_notas)
        
        # Si es errores, leer desde el banco de errores global
        elif tipo == "errores":
            todos_errores = []
            
            # Ruta principal del banco de errores
            banco_errores_path = Path("examenes/error_bank/banco_errores_global.json")
            if banco_errores_path.exists():
                try:
                    with open(banco_errores_path, "r", encoding="utf-8") as f:
                        errores_banco = json.load(f)
                        if isinstance(errores_banco, list):
                            todos_errores.extend(errores_banco)
                        elif isinstance(errores_banco, dict) and "errores" in errores_banco:
                            todos_errores.extend(errores_banco["errores"])
                except Exception as e:
                    print(f"⚠️ Error leyendo banco de errores: {e}")
            
            # También buscar errores.json en extracciones (legacy)
            archivo_legacy = _extracciones_usuario() / "errores" / "errores.json"
            if archivo_legacy.exists():
                try:
                    with open(archivo_legacy, "r", encoding="utf-8") as f:
                        errores_legacy = json.load(f)
                        if isinstance(errores_legacy, list):
                            todos_errores.extend(errores_legacy)
                except Exception as e:
                    print(f"⚠️ Error leyendo errores legacy: {e}")
            
            # Buscar errores.json en cada carpeta
            for archivo_error in _extracciones_usuario().rglob("errores.json"):
                if archivo_error == archivo_legacy:
                    continue
                try:
                    with open(archivo_error, "r", encoding="utf-8") as f:
                        errores_carpeta = json.load(f)
                        if isinstance(errores_carpeta, list):
                            todos_errores.extend(errores_carpeta)
                except Exception as e:
                    print(f"⚠️ Error leyendo {archivo_error}: {e}")
            
            print(f"❌ Errores cargados: {len(todos_errores)} total")
            return JSONResponse(content=todos_errores)
        
        else:
            # Para otros tipos, usar el archivo central
            if not re.fullmatch(r"[a-zA-Z0-9_-]+", tipo or ""):
                raise HTTPException(status_code=400, detail="Tipo inválido.")
            archivo = _resolver_ruta_usuario(f"{tipo}.json", subcarpeta=tipo)
            if archivo.exists():
                with open(archivo, "r", encoding="utf-8") as f:
                    data = json.load(f)
                return JSONResponse(content=data)
            return JSONResponse(content=[])
    except HTTPException:
        raise
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/{tipo}")
async def set_datos(tipo: str, request: Request):
    """Guarda notas, flashcards o prácticas en archivos JSON"""
    try:
        data = await request.json()
        if tipo == "practicas":
            return JSONResponse(
                content={
                    "error": "Las prácticas deben guardarse en la carpeta de su curso.",
                    "detail": "Use /datos/practicas/carpeta con una ruta de carpeta válida.",
                },
                status_code=400,
            )
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", tipo or ""):
            raise HTTPException(status_code=400, detail="Tipo inválido.")
        carpeta = _resolver_ruta_usuario(tipo)
        carpeta.mkdir(parents=True, exist_ok=True)
        archivo = _resolver_ruta_usuario(f"{tipo}.json", subcarpeta=tipo)
        with open(archivo, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return JSONResponse(content={"ok": True, "count": len(data) if isinstance(data, list) else 1})
    except HTTPException:
        raise
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/flashcards/carpeta")
async def guardar_flashcard_carpeta(request: Request):
    """Guarda una flashcard en el archivo flashcards.json de su carpeta específica"""
    try:
        data = await request.json()
        flashcard = data.get("flashcard")
        carpeta_ruta = data.get("carpeta", "")
        
        if not flashcard:
            raise HTTPException(status_code=400, detail="Falta flashcard en los datos")
        
        # Determinar ruta del archivo
        if carpeta_ruta:
            carpeta_destino = _resolver_ruta_usuario(carpeta_ruta, permitir_raiz=True)
        else:
            # Si no hay carpeta, usar carpeta central de flashcards
            carpeta_destino = _resolver_ruta_usuario("flashcards")
        
        carpeta_destino.mkdir(parents=True, exist_ok=True)
        archivo_flashcards = carpeta_destino / "flashcards.json"
        
        # Leer flashcards existentes de esta carpeta
        flashcards_existentes = []
        if archivo_flashcards.exists():
            with open(archivo_flashcards, "r", encoding="utf-8") as f:
                flashcards_existentes = json.load(f)
        
        # Buscar si ya existe (por ID)
        flashcard_id = flashcard.get("id")
        if flashcard_id:
            # Actualizar existente
            encontrada = False
            for i, f in enumerate(flashcards_existentes):
                if f.get("id") == flashcard_id:
                    flashcards_existentes[i] = flashcard
                    encontrada = True
                    break
            if not encontrada:
                flashcards_existentes.append(flashcard)
        else:
            # Nueva flashcard
            flashcards_existentes.append(flashcard)
        
        # Guardar
        with open(archivo_flashcards, "w", encoding="utf-8") as f:
            json.dump(flashcards_existentes, f, ensure_ascii=False, indent=2)
        
        print(f"💾 Flashcard guardada en: {archivo_flashcards}")
        print(f"   Total flashcards en carpeta: {len(flashcards_existentes)}")
        
        return JSONResponse(content={
            "ok": True,
            "count": len(flashcards_existentes),
            "archivo": str(archivo_flashcards)
        })
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error guardando flashcard: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/datos/flashcards/carpeta/{carpeta_ruta:path}")
def get_flashcards_carpeta(carpeta_ruta: str):
    """Obtiene flashcards de una carpeta específica"""
    try:
        if carpeta_ruta:
            archivo = _resolver_ruta_usuario("flashcards.json", subcarpeta=carpeta_ruta)
        else:
            archivo = _resolver_ruta_usuario("flashcards/flashcards.json")
        
        if archivo.exists():
            with open(archivo, "r", encoding="utf-8") as f:
                flashcards = json.load(f)
            return JSONResponse(content=flashcards)
        return JSONResponse(content=[])
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error leyendo flashcards de {carpeta_ruta}: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.delete("/datos/flashcards/{flashcard_id}")
def delete_flashcard(flashcard_id: str, carpeta: str = ""):
    """Elimina una flashcard de su carpeta"""
    try:
        print(f"🗑️ Intentando eliminar flashcard ID: {flashcard_id} (tipo: {type(flashcard_id)})")
        print(f"   Carpeta especificada: '{carpeta}'")
        
        if carpeta:
            archivo = _resolver_ruta_usuario("flashcards.json", subcarpeta=carpeta)
            print(f"   Buscando en: {archivo}")
        else:
            # Buscar en todas las carpetas
            print(f"   Buscando en todas las carpetas...")
            archivo = None
            for carpeta_path in _extracciones_usuario().rglob("flashcards.json"):
                with open(carpeta_path, "r", encoding="utf-8") as f:
                    flashcards = json.load(f)
                
                # Comparar tanto string como int
                flashcard_encontrada = any(
                    str(f.get("id")) == str(flashcard_id) for f in flashcards
                )
                if flashcard_encontrada:
                    archivo = carpeta_path
                    print(f"   ✅ Flashcard encontrada en: {archivo}")
                    break
            
            if not archivo:
                print(f"   ❌ Flashcard {flashcard_id} no encontrada en ninguna carpeta")
                return JSONResponse(content={"error": "Flashcard no encontrada"}, status_code=404)
        
        if not archivo.exists():
            print(f"   ❌ Archivo no existe: {archivo}")
            return JSONResponse(content={"error": "Archivo no encontrado"}, status_code=404)
        
        # Leer, eliminar y guardar
        with open(archivo, "r", encoding="utf-8") as f:
            flashcards = json.load(f)
        
        print(f"   📋 Total flashcards antes: {len(flashcards)}")
        
        # Comparar como string para evitar problemas de tipo
        flashcards_filtradas = [f for f in flashcards if str(f.get("id")) != str(flashcard_id)]
        
        print(f"   📋 Total flashcards después: {len(flashcards_filtradas)}")
        
        if len(flashcards_filtradas) == len(flashcards):
            print(f"   ⚠️ Flashcard {flashcard_id} no encontrada en esta carpeta")
            return JSONResponse(content={"error": "Flashcard no encontrada en esta carpeta"}, status_code=404)
        
        with open(archivo, "w", encoding="utf-8") as f:
            json.dump(flashcards_filtradas, f, indent=2, ensure_ascii=False)
        
        print(f"✅ Flashcard {flashcard_id} eliminada de {archivo.parent.name}")
        return JSONResponse(content={
            "success": True,
            "count": len(flashcards_filtradas),
            "carpeta": str(archivo.parent.name)
        })
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error eliminando flashcard {flashcard_id}: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)


@app.post("/datos/flashcards/mover-carpeta")
async def mover_carpeta_flashcards(request: Request):
    """Mueve una carpeta de flashcards a otra ubicación dentro de extracciones/"""
    try:
        data = await request.json()
        ruta_origen = data.get("ruta_origen", "").strip()
        ruta_destino = data.get("ruta_destino", "").strip()

        if not ruta_origen:
            raise HTTPException(status_code=400, detail="La ruta de origen es requerida")

        # Normalizar separadores
        ruta_origen = ruta_origen.replace("\\", "/")
        ruta_destino = ruta_destino.replace("\\", "/")

        carpeta_origen = _resolver_ruta_usuario(ruta_origen)
        if not carpeta_origen.exists():
            raise HTTPException(status_code=404, detail=f"La carpeta origen no existe: {ruta_origen}")

        nombre_carpeta = carpeta_origen.name

        # Construir ruta de destino final
        if ruta_destino:
            carpeta_destino_final = _resolver_ruta_usuario(nombre_carpeta, subcarpeta=ruta_destino)
        else:
            carpeta_destino_final = _resolver_ruta_usuario(nombre_carpeta)

        # Validar que no se mueva a sí misma
        if carpeta_origen.resolve() == carpeta_destino_final.resolve():
            raise HTTPException(status_code=400, detail="No puedes mover una carpeta a su misma ubicación")

        # Validar que no se mueva dentro de sí misma
        try:
            carpeta_destino_final.resolve().relative_to(carpeta_origen.resolve())
            raise HTTPException(status_code=400, detail="No puedes mover una carpeta dentro de sí misma")
        except ValueError:
            pass  # OK, no es subdirectorio

        # Validar que el destino no exista ya
        if carpeta_destino_final.exists():
            raise HTTPException(status_code=400, detail=f"Ya existe una carpeta con ese nombre en el destino: {carpeta_destino_final.relative_to(_extracciones_usuario())}")

        # Crear directorio padre del destino si no existe
        carpeta_destino_final.parent.mkdir(parents=True, exist_ok=True)

        # Mover la carpeta
        shutil.move(str(carpeta_origen), str(carpeta_destino_final))
        print(f"📁 Carpeta movida: {carpeta_origen} → {carpeta_destino_final}")

        # Actualizar campo 'carpeta' en todos los flashcards.json dentro de la carpeta movida
        nueva_ruta_relativa = str(carpeta_destino_final.relative_to(_extracciones_usuario())).replace("\\", "/")
        archivos_actualizados = 0

        for archivo_fc in carpeta_destino_final.rglob("flashcards.json"):
            try:
                carpeta_real = str(archivo_fc.parent.relative_to(_extracciones_usuario())).replace("\\", "/")
                with open(archivo_fc, "r", encoding="utf-8") as f:
                    flashcards = json.load(f)

                modificado = False
                for fc in flashcards:
                    if fc.get("carpeta") != carpeta_real:
                        fc["carpeta"] = carpeta_real
                        modificado = True

                if modificado:
                    with open(archivo_fc, "w", encoding="utf-8") as f:
                        json.dump(flashcards, f, indent=2, ensure_ascii=False)
                    archivos_actualizados += 1
                    print(f"   ✅ Actualizado: {archivo_fc}")
            except Exception as e:
                print(f"   ⚠️ Error actualizando {archivo_fc}: {e}")

        print(f"✅ Movimiento completado. Archivos actualizados: {archivos_actualizados}")

        return JSONResponse(content={
            "success": True,
            "ruta_nueva": nueva_ruta_relativa,
            "archivos_actualizados": archivos_actualizados
        })
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error moviendo carpeta de flashcards: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


# ============================================
# ENDPOINTS PARA EXÁMENES Y PRÁCTICAS POR CARPETA
# ============================================

@app.post("/datos/examenes/carpeta")
async def guardar_examen_carpeta(request: Request):
    """
    🚫 ENDPOINT DESHABILITADO - YA NO GUARDA DUPLICADOS
    
    Los exámenes ya se guardan en /api/evaluar_examen como examen_TIMESTAMP.json
    Este endpoint causaba duplicados al guardar el mismo examen como ExamenGeneral.json
    
    Ahora solo retorna éxito sin guardar nada (el examen ya fue guardado en evaluar_examen)
    """
    try:
        data = await request.json()
        examen = data.get("examen")
        carpeta = data.get("carpeta", "")
        
        print(f"\n{'='*70}")
        print(f"⚠️ ENDPOINT /datos/examenes/carpeta LLAMADO (DESHABILITADO)")
        print(f"{'='*70}")
        print(f"📦 Examen ID: {examen.get('id') if examen else 'N/A'}")
        print(f"📁 Carpeta: {carpeta}")
        print(f"✅ El examen YA fue guardado en /api/evaluar_examen")
        print(f"   No se creará archivo duplicado ExamenGeneral.json")
        print(f"{'='*70}\n")
        
        # Retornar éxito sin guardar (el examen ya existe como examen_TIMESTAMP.json)
        return JSONResponse(content={
            "success": True,
            "archivo": examen.get('archivo', 'examen_existente.json'),
            "carpeta": carpeta,
            "message": "Examen ya guardado previamente (sin duplicado)"
        })
    except Exception as e:
        print(f"❌ Error: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.get("/datos/examenes")
def get_examenes():
    """Obtiene todos los exámenes de todas las carpetas (examenes.json y archivos individuales)"""
    try:
        todos_examenes = []
        
        # 🔥 BUSCAR EN extracciones/{carpeta}/examen_*.json
        if _extracciones_usuario().exists():
            # 🚫 YA NO BUSCAR ExamenGeneral.json (causaba duplicados)
            # El endpoint /datos/examenes/carpeta fue deshabilitado
            # Solo se guardan archivos examen_TIMESTAMP.json en /api/evaluar_examen
            
            # Las prácticas se cargan desde /datos/practicas para aplicar sus
            # propias reglas de carpeta en la sesión de repaso.
            for archivo in _extracciones_usuario().rglob("examen_*.json"):
                try:
                    ruta_str = str(archivo).replace("\\", "/")
                    if "/Practicas/" in ruta_str or ruta_str.startswith("Practicas/"):
                        print(f"⏭️  Saltando (carpeta Practicas legacy): {archivo}")
                        continue

                    with open(archivo, "r", encoding="utf-8") as f:
                        todos_examenes.append(json.load(f))
                except Exception as e:
                    print(f"Error leyendo {archivo}: {e}")
        
        # 1. LEGACY: Buscar recursivamente todos los examenes.json en extracciones/
        for archivo in _extracciones_usuario().rglob("examenes.json"):
            try:
                with open(archivo, "r", encoding="utf-8") as f:
                    examenes = json.load(f)
                    # Filtrar prácticas
                    examenes_filtrados = [e for e in examenes if not e.get("es_practica")]
                    todos_examenes.extend(examenes_filtrados)
            except Exception as e:
                print(f"Error leyendo {archivo}: {e}")
        
        # 2. LEGACY: Buscar en resultados_examenes/*.json (archivos individuales en extracciones/)
        for carpeta in _extracciones_usuario().iterdir():
            if carpeta.is_dir():
                resultados_path = carpeta / "resultados_examenes"
                if resultados_path.exists() and resultados_path.is_dir():
                    for archivo in resultados_path.glob("*.json"):
                        try:
                            with open(archivo, "r", encoding="utf-8") as f:
                                examen = json.load(f)
                                # Verificar que NO sea práctica
                                if not examen.get("es_practica"):
                                    todos_examenes.append(examen)
                        except Exception as e:
                            print(f"Error leyendo {archivo}: {e}")
        
        print(f"📊 Total archivos de exámenes encontrados: {len(todos_examenes)}")
        
        # 🔥 NORMALIZAR TODOS LOS EXÁMENES AL CARGAR
        print(f"🔄 Normalizando {len(todos_examenes)} exámenes completos...")
        for examen in todos_examenes:
            # Normalizar el examen completo (rutas, intervalos, tipos)
            examen = normalizar_examen_completo(examen)
        print(f"✅ Todos los exámenes normalizados")
        
        # 🔥 DEDUPLICAR EXÁMENES POR ID (más confiable)
        print(f"\n🔍 DEDUPLICACIÓN DE EXÁMENES:")
        examenes_unicos = {}
        for idx, examen in enumerate(todos_examenes):
            # Usar ID del examen como clave principal (más confiable)
            carpeta = examen.get('carpeta_ruta', 'sin-carpeta')
            fecha = examen.get('fecha_completado', 'sin-fecha')
            examen_id = examen.get('id', 'sin-id')
            archivo = examen.get('archivo', 'sin-archivo')
            
            print(f"   Examen #{idx + 1}: carpeta={carpeta}, fecha={fecha}, id={examen_id}, archivo={archivo}")
            
            # 🔥 CLAVE ÚNICA: ID del examen (único garantizado)
            # Si no tiene ID, usar carpeta + fecha + archivo como fallback
            if examen_id and examen_id != 'sin-id':
                clave_unica = str(examen_id)
            else:
                clave_unica = f"{carpeta}|{fecha}|{archivo}"
            
            print(f"      → Clave única: {clave_unica}")
            
            if clave_unica not in examenes_unicos:
                examenes_unicos[clave_unica] = examen
                print(f"      ✅ AGREGADO (nuevo)")
            else:
                print(f"      ⏭️  DUPLICADO (ya existe)")
                # Si ya existe, mantener el que tenga más datos completos
                examen_existente = examenes_unicos[clave_unica]
                
                # Preferencias de reemplazo:
                # 1. Preferir el que tenga preguntas
                # 2. Preferir el que tenga más resultados
                # 3. Preferir el que sea más reciente (por nombre de archivo)
                
                debe_reemplazar = False
                
                if not examen_existente.get('preguntas') and examen.get('preguntas'):
                    debe_reemplazar = True
                    print(f"      🔄 REEMPLAZAR: tiene preguntas")
                elif len(examen_existente.get('resultados', [])) < len(examen.get('resultados', [])):
                    debe_reemplazar = True
                    print(f"      🔄 REEMPLAZAR: más resultados ({len(examen.get('resultados', []))} vs {len(examen_existente.get('resultados', []))})")
                elif examen.get('archivo', '') > examen_existente.get('archivo', ''):
                    # Archivo más reciente (orden alfabético de timestamps)
                    debe_reemplazar = True
                    print(f"      🔄 REEMPLAZAR: archivo más reciente")
                
                if debe_reemplazar:
                    examenes_unicos[clave_unica] = examen
        
        todos_examenes = list(examenes_unicos.values())
        print(f"📋 Exámenes cargados: {len(todos_examenes)} total (únicos después de deduplicar)\n")
        
        return JSONResponse(content=todos_examenes)
    except Exception as e:
        print(f"❌ Error obteniendo exámenes: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/examenes/normalizar")
async def normalizar_todos_examenes():
    """
    Normaliza TODOS los exámenes en examenes.json y archivos individuales
    Aplica:
    1. Tipos: "verdadero-falso" → "verdadero_falso"
    2. Intervalos: 0.5 → 1 (enteros >= 1)
    3. Rutas: "Platzi\\Prueba" → "Platzi/Prueba"
    """
    try:
        print(f"\n{'='*70}")
        print(f"🔧 NORMALIZACIÓN MASIVA DE EXÁMENES")
        print(f"{'='*70}")
        
        archivos_normalizados = 0
        examenes_normalizados = 0
        
        # 1️⃣ Normalizar archivos individuales en extracciones/
        if _extracciones_usuario().exists():
            # Normalizar ExamenGeneral.json
            for archivo in _extracciones_usuario().rglob("ExamenGeneral.json"):
                try:
                    with open(archivo, "r", encoding="utf-8") as f:
                        examen = json.load(f)
                    
                    # Normalizar
                    examen_normalizado = normalizar_examen_completo(examen)
                    
                    # Guardar
                    with open(archivo, "w", encoding="utf-8") as f:
                        json.dump(examen_normalizado, f, ensure_ascii=False, indent=2)
                    
                    archivos_normalizados += 1
                    examenes_normalizados += 1
                    print(f"   ✅ {archivo.relative_to(_extracciones_usuario())}")
                except Exception as e:
                    print(f"   ❌ Error en {archivo}: {e}")
            
            # Normalizar examen_*.json (legacy)
            for archivo in _extracciones_usuario().rglob("examen_*.json"):
                try:
                    with open(archivo, "r", encoding="utf-8") as f:
                        examen = json.load(f)
                    
                    # Normalizar
                    examen_normalizado = normalizar_examen_completo(examen)
                    
                    # Guardar
                    with open(archivo, "w", encoding="utf-8") as f:
                        json.dump(examen_normalizado, f, ensure_ascii=False, indent=2)
                    
                    archivos_normalizados += 1
                    examenes_normalizados += 1
                    print(f"   ✅ {archivo.relative_to(_extracciones_usuario())}")
                except Exception as e:
                    print(f"   ❌ Error en {archivo}: {e}")
        
        # 2️⃣ Normalizar examenes.json (legacy)
        for archivo in _extracciones_usuario().rglob("examenes.json"):
            try:
                with open(archivo, "r", encoding="utf-8") as f:
                    examenes = json.load(f)
                
                # Normalizar cada examen
                examenes_normalizados_en_archivo = [
                    normalizar_examen_completo(e) for e in examenes
                ]
                
                # Guardar
                with open(archivo, "w", encoding="utf-8") as f:
                    json.dump(examenes_normalizados_en_archivo, f, ensure_ascii=False, indent=2)
                
                archivos_normalizados += 1
                examenes_normalizados += len(examenes_normalizados_en_archivo)
                print(f"   ✅ {archivo.relative_to(_extracciones_usuario())} ({len(examenes)} exámenes)")
            except Exception as e:
                print(f"   ❌ Error en {archivo}: {e}")
        
        print(f"\n{'='*70}")
        print(f"📊 RESUMEN DE NORMALIZACIÓN")
        print(f"{'='*70}")
        print(f"✅ Archivos procesados: {archivos_normalizados}")
        print(f"✅ Exámenes normalizados: {examenes_normalizados}")
        print(f"{'='*70}\n")
        
        return JSONResponse(content={
            "success": True,
            "archivos_normalizados": archivos_normalizados,
            "examenes_normalizados": examenes_normalizados
        })
    except Exception as e:
        print(f"❌ Error en normalización masiva: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/practicas/guardar_individual")
async def guardar_practica_individual(request: Request):
    """Guarda una práctica como archivo individual practica_TIMESTAMP.json en la carpeta de origen"""
    try:
        data = await request.json()
        practica = data.get("practica")
        carpeta_ruta = data.get("carpeta_ruta", "")
        
        print(f"\n{'='*60}")
        print(f"📥 GUARDAR PRÁCTICA INDIVIDUAL - DEBUG")
        print(f"{'='*60}")
        print(f"📁 carpeta_ruta recibida: '{carpeta_ruta}'")
        print(f"🆔 practica.id: {practica.get('id') if practica else 'N/A'}")
        print(f"📂 practica.carpeta: {practica.get('carpeta') if practica else 'N/A'}")
        print(f"📂 practica.carpeta_ruta: {practica.get('carpeta_ruta') if practica else 'N/A'}")
        print(f"{'='*60}\n")
        
        if not practica:
            return JSONResponse(content={"error": "No se proporcionó práctica"}, status_code=400)
        
        if not carpeta_ruta:
            return JSONResponse(content={"error": "No se especificó carpeta_ruta"}, status_code=400)
        
        # 🔥 LIMPIAR CARPETA_RUTA: Eliminar prefijos no deseados
        # Normalizar separadores a /
        carpeta_ruta_limpia = carpeta_ruta.replace("\\", "/")
        
        # Eliminar prefijos problemáticos
        prefijos_eliminar = ["extracciones/", "Practicas/", "practicas/"]
        for prefijo in prefijos_eliminar:
            if carpeta_ruta_limpia.startswith(prefijo):
                carpeta_ruta_limpia = carpeta_ruta_limpia[len(prefijo):]
        
        # Convertir de vuelta a backslashes para Windows
        carpeta_ruta_limpia = carpeta_ruta_limpia.replace("/", "\\")
        if not carpeta_ruta_limpia.strip("\\"):
            return JSONResponse(
                content={
                    "error": "La carpeta indicada no corresponde a un curso válido."
                },
                status_code=400,
            )
        
        print(f"🔧 Carpeta limpia: '{carpeta_ruta_limpia}' (original: '{carpeta_ruta}')")
        
        # Usar la carpeta limpia
        carpeta_ruta = carpeta_ruta_limpia
        
        # 🔥 NORMALIZAR PREGUNTAS ANTES DE GUARDAR
        if 'preguntas' in practica and isinstance(practica['preguntas'], list):
            print(f"🔄 Normalizando {len(practica['preguntas'])} preguntas de la práctica...")
            practica['preguntas'] = [
                normalizar_pregunta_spaced_repetition(p) 
                for p in practica['preguntas']
            ]
            print(f"✅ Preguntas normalizadas para Spaced Repetition")
        
        # Construir ruta de carpeta destino (la misma donde está el documento de origen)
        carpeta_destino = _resolver_ruta_usuario(carpeta_ruta, permitir_raiz=True)
        carpeta_destino.mkdir(parents=True, exist_ok=True)
        
        # Generar nombre de archivo con timestamp
        from datetime import datetime
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        archivo_nombre = f"practica_{timestamp}.json"
        archivo_path = carpeta_destino / archivo_nombre
        
        # Marcar como práctica
        practica["es_practica"] = True
        practica["carpeta_ruta"] = carpeta_ruta
        practica["carpeta"] = carpeta_ruta
        practica["archivo"] = archivo_nombre
        
        # Guardar archivo
        with open(archivo_path, "w", encoding="utf-8") as f:
            json.dump(practica, f, indent=2, ensure_ascii=False)
        
        print(f"✅ Práctica guardada en: {archivo_path}")
        print(f"   📁 Carpeta: {carpeta_ruta}")
        print(f"   📄 Archivo: {archivo_nombre}")
        print(f"   ✅ es_practica: {practica.get('es_practica')}")
        
        return JSONResponse(content={
            "success": True,
            "archivo": archivo_nombre,
            "carpeta": carpeta_ruta,
            "ruta_completa": str(archivo_path),
            "practica": practica,
        })
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error guardando práctica individual: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/practicas/carpeta")
async def guardar_practica_carpeta(request: Request):
    """Guarda una práctica en su carpeta correspondiente"""
    try:
        data = await request.json()
        practica = data.get("practica")
        carpeta = data.get("carpeta", "")
        
        if not practica:
            return JSONResponse(content={"error": "No se proporcionó práctica"}, status_code=400)

        if not isinstance(carpeta, str) or not carpeta.strip():
            return JSONResponse(
                content={
                    "error": "No se especificó la carpeta del curso para guardar la práctica."
                },
                status_code=400,
            )
        carpeta = carpeta.replace("\\", "/").strip("/")
        if carpeta.startswith("extracciones/"):
            carpeta = carpeta[len("extracciones/"):]
        if carpeta == "practicas":
            return JSONResponse(
                content={
                    "error": "No se pueden guardar prácticas en la carpeta central 'extracciones/practicas'."
                },
                status_code=400,
            )
        
        carpeta, carpeta_destino = _mobile_sync_path(carpeta)
        practica["carpeta"] = carpeta
        practica["carpeta_ruta"] = carpeta
        practica["es_practica"] = True
        practica["archivo_contenedor"] = "practicasArchivos.json"

        # 🔥 NORMALIZAR PREGUNTAS DE LA PRÁCTICA ANTES DE GUARDAR
        if 'preguntas' in practica and isinstance(practica['preguntas'], list):
            print(f"🔄 Normalizando {len(practica['preguntas'])} preguntas de la práctica...")
            practica['preguntas'] = [
                normalizar_pregunta_spaced_repetition(p) 
                for p in practica['preguntas']
            ]
            print(f"✅ Preguntas normalizadas para Spaced Repetition")
        
        carpeta_destino.mkdir(parents=True, exist_ok=True)
        archivo = carpeta_destino / "practicasArchivos.json"

        practica_id = str(practica.get("id", ""))
        practicas = []
        for patron in ("practicas.json", "practicasArchivos.json"):
            for origen in _extracciones_usuario().rglob(patron):
                try:
                    actuales = json.loads(origen.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    continue
                if not isinstance(actuales, list):
                    continue
                restantes = [
                    item
                    for item in actuales
                    if not isinstance(item, dict)
                    or not practica_id
                    or str(item.get("id")) != practica_id
                ]
                if origen.resolve() == archivo.resolve():
                    practicas = restantes
                elif len(restantes) != len(actuales):
                    origen.write_text(
                        json.dumps(restantes, indent=2, ensure_ascii=False),
                        encoding="utf-8",
                    )

        if practica_id:
            for origen in _extracciones_usuario().rglob("practica_*.json"):
                try:
                    existente = json.loads(origen.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    continue
                if (
                    isinstance(existente, dict)
                    and str(existente.get("id")) == practica_id
                ):
                    origen.unlink(missing_ok=True)

        practica, imagenes_origen, imagenes_copiadas = reubicar_imagenes_practica(
            practica,
            _extracciones_usuario(),
            carpeta_destino,
        )
        practicas.append(practica)
        try:
            archivo.write_text(
                json.dumps(practicas, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
        except Exception:
            for imagen in imagenes_copiadas:
                imagen.unlink(missing_ok=True)
            raise
        for imagen in imagenes_origen:
            imagen.unlink(missing_ok=True)
        
        print(f"✅ Práctica guardada en: {archivo}")
        return JSONResponse(content={
            "success": True,
            "count": len(practicas),
            "carpeta": str(carpeta_destino.name),
            "imagenes_movidas": len(imagenes_origen),
            "practica": practica,
        })
    except Exception as e:
        print(f"❌ Error guardando práctica: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.get("/datos/practicas")
def get_practicas():
    """Obtiene todas las prácticas de todas las carpetas (practicas.json y resultados_practicas/*.json)"""
    print("\n" + "="*60)
    print("🔍 GET /datos/practicas - INICIANDO")
    print("="*60)
    try:
        todas_practicas = []
        prioridades_practicas = {}

        def agregar_practica(practica, prioridad):
            todas_practicas.append(practica)
            prioridades_practicas[id(practica)] = prioridad
        
        # 1. Buscar recursivamente todos los practicas.json y practicasArchivos.json
        practicas_json_count = 0
        print(f"📁 Buscando practicas.json y practicasArchivos.json en: {_extracciones_usuario().absolute()}")
        for patron in ["practicas.json", "practicasArchivos.json"]:
            for archivo in _extracciones_usuario().rglob(patron):
                try:
                    print(f"   Encontrado: {archivo}")
                    with open(archivo, "r", encoding="utf-8") as f:
                        practicas = json.load(f)
                        if not isinstance(practicas, list):
                            print(f"   ⚠️ ADVERTENCIA: {archivo} no contiene un array, saltando...")
                            continue
                        carpeta_origen = archivo.parent.relative_to(
                            _extracciones_usuario()
                        ).as_posix()
                        for practica in practicas:
                            if not isinstance(practica, dict):
                                continue
                            practica.setdefault(
                                "carpeta_ruta",
                                "" if carpeta_origen == "practicas" else carpeta_origen,
                            )
                            practica.setdefault("carpeta", practica["carpeta_ruta"])
                            practica.setdefault("archivo_contenedor", archivo.name)
                            agregar_practica(practica, 1)
                        practicas_json_count += len(practicas)
                except json.JSONDecodeError as je:
                    print(f"   ❌ JSON CORRUPTO en {archivo}: {je}")
                    print(f"      Este archivo tiene formato JSON inválido, saltando...")
                except Exception as e:
                    print(f"   ❌ Error leyendo {archivo}: {e}")
        
        print(f"📁 Prácticas desde practicas.json: {practicas_json_count}")
        
        # 2. 🔥 BUSCAR practica_*.json EN TODAS LAS CARPETAS (nuevo formato)
        practicas_individuales_nuevas = 0
        print(f"🔍 Buscando archivos practica_*.json...")
        for archivo in _extracciones_usuario().rglob("practica_*.json"):
            try:
                if archivo.name.startswith("practica_progreso_"):
                    continue
                # Excluir carpeta Practicas legacy
                ruta_str = str(archivo).replace("\\", "/")
                if "/Practicas/" in ruta_str or ruta_str.startswith("Practicas/"):
                    print(f"   ⏭️ Saltando (carpeta Practicas legacy): {archivo}")
                    continue
                
                with open(archivo, "r", encoding="utf-8") as f:
                    practica = json.load(f)
                    
                    # Verificar que sea un diccionario válido
                    if not isinstance(practica, dict):
                        print(f"   ⚠️ {archivo} no es un objeto JSON válido, saltando...")
                        continue
                    
                    # Verificar que tenga es_practica=true
                    if practica.get("es_practica"):
                        carpeta_archivo = (
                            archivo.parent.parent
                            if archivo.parent.name == "resultados_practicas"
                            else archivo.parent
                        )
                        carpeta_relativa = carpeta_archivo.relative_to(
                            _extracciones_usuario()
                        ).as_posix()
                        practica.setdefault("archivo", archivo.name)
                        practica.setdefault("carpeta_ruta", carpeta_relativa)
                        practica.setdefault("carpeta", carpeta_relativa)
                        agregar_practica(practica, 3)
                        practicas_individuales_nuevas += 1
                        print(f"   ✅ Cargada: {archivo} (id: {practica.get('id')})")
                    else:
                        print(f"   ⏭️ Archivo practica_*.json sin flag es_practica: {archivo}")
            except json.JSONDecodeError as je:
                print(f"   ❌ JSON CORRUPTO: {archivo}")
                print(f"      Error: {je}")
            except Exception as e:
                print(f"   ❌ Error leyendo {archivo}: {e}")
        
        print(f"📁 Archivos practica_*.json encontrados: {practicas_individuales_nuevas}")
        
        # 4. 🔥 BUSCAR PRÁCTICAS EN PROGRESO (pausadas) - DIRECTAMENTE EN CARPETAS
        practicas_progreso_count = 0
        print(f"🔍 Buscando prácticas en progreso (practica_progreso_*.json)...")
        for archivo in _extracciones_usuario().rglob("practica_progreso_*.json"):
            try:
                # Excluir si está en subcarpeta legacy practicas_progreso/
                ruta_str = str(archivo).replace("\\", "/")
                if "/practicas_progreso/" in ruta_str:
                    print(f"   ⏭️ Saltando (subcarpeta legacy): {archivo}")
                    continue
                    
                with open(archivo, "r", encoding="utf-8") as f:
                    practica = json.load(f)
                    
                    # Verificar que sea un diccionario válido
                    if not isinstance(practica, dict):
                        print(f"   ⚠️ {archivo} no es un objeto JSON válido, saltando...")
                        continue
                    
                    # Agregar marcador de que está en progreso
                    practica["completada"] = False
                    practica["es_practica"] = True
                    practica["en_progreso"] = True
                    practica["estado"] = "pausada"
                    practica["tipo"] = "en_progreso"
                    agregar_practica(practica, 4)
                    practicas_progreso_count += 1
                    print(f"   ✅ Práctica en progreso: {archivo.name}")
            except json.JSONDecodeError as je:
                print(f"   ❌ JSON CORRUPTO: {archivo}")
                print(f"      Error: {je}")
            except Exception as e:
                print(f"   ❌ Error leyendo {archivo}: {e}")
        
        print(f"📁 Prácticas en progreso: {practicas_progreso_count}")
        
        # 3. 🔥 BUSCAR TAMBIÉN EN resultados_practicas/*.json (archivos individuales legacy)
        practicas_individuales_count = 0
        print(f"🔍 Buscando en resultados_practicas/...")
        
        for carpeta in _extracciones_usuario().iterdir():
            if carpeta.is_dir():
                resultados_path = carpeta / "resultados_practicas"
                if resultados_path.exists() and resultados_path.is_dir():
                    archivos = list(resultados_path.glob("*.json"))
                    for archivo in archivos:
                        try:
                            with open(archivo, "r", encoding="utf-8") as f:
                                practica = json.load(f)
                                
                                # Verificar que sea un diccionario válido
                                if not isinstance(practica, dict):
                                    print(f"   ⚠️ {archivo.name} no es un objeto JSON válido, saltando...")
                                    continue
                                
                                # Verificar que tenga es_practica=true
                                if practica.get("es_practica"):
                                    agregar_practica(practica, 2)
                                    practicas_individuales_count += 1
                                    print(f"   ✅ Cargada (legacy): {archivo.name} (id: {practica.get('id')})")
                        except json.JSONDecodeError as je:
                            print(f"   ❌ JSON CORRUPTO: {archivo.name}")
                            print(f"      Error: {je}")
                        except Exception as e:
                            print(f"   ❌ Error leyendo {archivo}: {e}")
        
        print(f"\n📊 RESUMEN:")
        print(f"   📁 practicas.json: {practicas_json_count}")
        print(f"   📄 practica_*.json (nuevo): {practicas_individuales_nuevas}")
        print(f"   ⏸️ practicas_progreso/ (pausadas): {practicas_progreso_count}")
        print(f"   📂 resultados_practicas/ (legacy): {practicas_individuales_count}")
        print(f"   🎯 Total: {len(todas_practicas)}")
        
        # 🔥 NORMALIZAR PREGUNTAS DE TODAS LAS PRÁCTICAS AL CARGAR
        practicas_validas = [
            (prioridades_practicas.get(id(practica), 1), practica)
            for practica in todas_practicas
            if isinstance(practica, dict)
        ]
        practicas_invalidas = len(todas_practicas) - len(practicas_validas)
        if practicas_invalidas:
            print(f"⚠️ Omitiendo {practicas_invalidas} registros de práctica inválidos")

        preguntas_invalidas = 0
        print(f"🔄 Normalizando preguntas en {len(practicas_validas)} prácticas...")
        for _, practica in practicas_validas:
            preguntas = practica.get('preguntas')
            if isinstance(preguntas, list):
                preguntas_validas = [
                    pregunta for pregunta in preguntas
                    if isinstance(pregunta, dict)
                ]
                preguntas_invalidas += len(preguntas) - len(preguntas_validas)
                practica['preguntas'] = [
                    normalizar_pregunta_spaced_repetition(pregunta)
                    for pregunta in preguntas_validas
                ]
        if preguntas_invalidas:
            print(f"⚠️ Omitiendo {preguntas_invalidas} preguntas inválidas en prácticas")
        print(f"✅ Todas las prácticas normalizadas para Spaced Repetition")

        todas_practicas = practicas_validas
        
        # 🔥 DEDUPLICAR PRÁCTICAS POR ID (evitar duplicados)
        practicas_unicas = {}
        for prioridad, practica in practicas_validas:
            practica_id = practica.get('id')
            if not practica_id:
                continue
            clave_id = str(practica_id)
            existente = practicas_unicas.get(clave_id)
            if existente is None or prioridad >= existente[0]:
                practicas_unicas[clave_id] = (prioridad, practica)
        
        todas_practicas = [
            practica for _, practica in practicas_unicas.values()
        ]
        print(f"🎯 Prácticas cargadas: {len(todas_practicas)} total (únicas después de deduplicar)")
        
        return JSONResponse(content=todas_practicas)
    except Exception as e:
        print(f"❌ Error obteniendo prácticas: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.delete("/datos/practicas/{practica_id}")
def delete_practica(practica_id: str, carpeta: str = ""):
    """Elimina una práctica de su carpeta"""
    try:
        print(f"\n🔍 DELETE práctica: ID={practica_id}, carpeta={carpeta}")
        archivo = None
        
        # 1. Si se especifica carpeta, buscar primero ahí (en ambos archivos)
        if carpeta:
            for nombre_archivo in ["practicas.json", "practicasArchivos.json"]:
                archivo_carpeta = _resolver_ruta_usuario(nombre_archivo, subcarpeta=carpeta)
                print(f"   Buscando en: {archivo_carpeta}")
                if archivo_carpeta.exists():
                    with open(archivo_carpeta, "r", encoding="utf-8") as f:
                        practicas = json.load(f)
                    print(f"   Prácticas en {carpeta}/{nombre_archivo}: {len(practicas)}")
                    # Verificar si está en esta carpeta
                    if any(str(p.get("id")) == str(practica_id) for p in practicas):
                        archivo = archivo_carpeta
                        print(f"   ✓ Encontrada en carpeta especificada: {nombre_archivo}")
                        break
            if archivo:
                pass  # Ya encontrada, salir del if
        
        # 2. Si no se encontró, buscar en TODAS las carpetas (incluyendo legacy)
        if archivo is None:
            print(f"   No encontrada en carpeta especificada, buscando en todas...")
            for patron in ["practicas.json", "practicasArchivos.json"]:
                for carpeta_path in _extracciones_usuario().rglob(patron):
                    try:
                        with open(carpeta_path, "r", encoding="utf-8") as f:
                            practicas = json.load(f)
                        
                        print(f"   Revisando {carpeta_path}: {len(practicas)} prácticas")
                        if practicas:
                            print(f"      IDs: {[str(p.get('id')) for p in practicas[:3]]}")
                        
                        # Comparar tanto string como int
                        practica_encontrada = any(
                            str(p.get("id")) == str(practica_id) for p in practicas
                        )
                        if practica_encontrada:
                            archivo = carpeta_path
                            print(f"   ✓✓ Práctica encontrada en: {archivo}")
                            break
                    except Exception as e:
                        print(f"   Error leyendo {carpeta_path}: {e}")
                if archivo:  # Si ya encontró, salir del loop de patrones
                    break
        
        if archivo is None:
            print(f"   ❌ No encontrada en ninguna carpeta")
            return JSONResponse(content={"error": "Práctica no encontrada en ninguna carpeta"}, status_code=404)
        
        # Leer, eliminar y guardar
        with open(archivo, "r", encoding="utf-8") as f:
            practicas = json.load(f)
        
        print(f"   Total antes de eliminar: {len(practicas)}")
        
        # Comparar como string para evitar problemas de tipo
        practicas_filtradas = [p for p in practicas if str(p.get("id")) != str(practica_id)]
        
        print(f"   Total después de filtrar: {len(practicas_filtradas)}")
        
        if len(practicas_filtradas) == len(practicas):
            print(f"   ❌ No se eliminó nada (ID no coincide)")
            return JSONResponse(content={"error": "Práctica no encontrada en esta carpeta"}, status_code=404)
        
        with open(archivo, "w", encoding="utf-8") as f:
            json.dump(practicas_filtradas, f, indent=2, ensure_ascii=False)
        
        print(f"   ✅ Práctica {practica_id} eliminada de {archivo.parent.name}")
        return JSONResponse(content={
            "success": True,
            "count": len(practicas_filtradas),
            "carpeta": str(archivo.parent.name)
        })
    except Exception as e:
        print(f"❌ Error eliminando práctica {practica_id}: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/practicas/actualizar_archivo")
async def actualizar_archivo_practica(request: Request):
    """Actualiza un archivo individual de práctica (practica_*.json en carpeta raíz o legacy en resultados_practicas/)"""
    try:
        data = await request.json()
        practica = data.get("practica")
        
        if not practica:
            return JSONResponse(content={"error": "No se proporcionó práctica"}, status_code=400)
        
        practica_id = practica.get("id")
        carpeta_ruta = practica.get("carpeta_ruta") or practica.get("carpeta") or practica.get("ruta")
        archivo_nombre = practica.get("archivo")
        archivo_original = practica.get("archivo_original")  # 🔥 NOMBRE ORIGINAL
        
        print(f"\n{'='*60}")
        print(f"📝 POST /datos/practicas/actualizar_archivo")
        print(f"{'='*60}")
        print(f"   ID: {practica_id}")
        print(f"   carpeta_ruta: {carpeta_ruta}")
        print(f"   archivo: {archivo_nombre}")
        print(f"   archivo_original: {archivo_original}")
        print(f"   Campos disponibles: {list(practica.keys())}")
        
        if not carpeta_ruta:
            print(f"❌ ERROR: No se especificó carpeta_ruta")
            return JSONResponse(content={"error": "No se especificó carpeta_ruta"}, status_code=400)
        
        try:
            carpeta_relativa, carpeta_destino = _mobile_sync_path(carpeta_ruta)
        except ValueError as error:
            return JSONResponse(content={"error": str(error)}, status_code=400)
        if not carpeta_relativa or carpeta_relativa == "practicas":
            return JSONResponse(
                content={"error": "La práctica debe guardarse dentro de una carpeta de curso."},
                status_code=400,
            )

        for nombre in (archivo_nombre, archivo_original):
            if nombre and Path(nombre).name != nombre:
                return JSONResponse(
                    content={"error": "Nombre de archivo de práctica no válido."},
                    status_code=400,
                )

        archivo_path = None
        candidatos = []
        if archivo_nombre:
            candidatos.append(carpeta_destino / archivo_nombre)
        if archivo_original:
            candidatos.append(carpeta_destino / archivo_original)
        candidatos.append(carpeta_destino / "resultados_practicas" / (archivo_nombre or ""))
        for candidato in candidatos:
            if candidato.is_file():
                try:
                    existente = json.loads(candidato.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    continue
                if isinstance(existente, dict) and str(existente.get("id")) == str(practica_id):
                    archivo_path = candidato
                    break

        if archivo_path is None and practica_id is not None:
            for candidato in _extracciones_usuario().rglob("practica_*.json"):
                try:
                    existente = json.loads(candidato.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    continue
                if isinstance(existente, dict) and str(existente.get("id")) == str(practica_id):
                    archivo_path = candidato
                    break

        nombre_final = archivo_nombre or (
            archivo_path.name if archivo_path else f"practica_sync_{practica_id}.json"
        )
        if nombre_final.startswith("practica_progreso_") and (
            practica.get("completada") or practica.get("estado") == "completada"
        ):
            nombre_final = archivo_original or nombre_final.replace(
                "practica_progreso_", "practica_", 1
            )
            practica.pop("archivo_original", None)
        if Path(nombre_final).name != nombre_final:
            return JSONResponse(
                content={"error": "Nombre de archivo de práctica no válido."},
                status_code=400,
            )

        destino = carpeta_destino
        if (
            archivo_path
            and archivo_path.parent.name == "resultados_practicas"
            and archivo_path.parent.parent.resolve() == carpeta_destino.resolve()
        ):
            destino = archivo_path.parent
        archivo_final = destino / nombre_final
        if archivo_final.exists() and archivo_final != archivo_path:
            try:
                existente = json.loads(archivo_final.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                existente = None
            if not isinstance(existente, dict) or str(existente.get("id")) != str(practica_id):
                return JSONResponse(
                    content={"error": "Ya existe otro archivo con ese nombre en la carpeta destino."},
                    status_code=409,
                )

        carpeta_origen_imagenes = archivo_path.parent if archivo_path else None
        if (
            carpeta_origen_imagenes
            and carpeta_origen_imagenes.name == "resultados_practicas"
        ):
            carpeta_origen_imagenes = carpeta_origen_imagenes.parent
        practica, imagenes_movidas, imagenes_copiadas = reubicar_imagenes_practica(
            practica,
            _extracciones_usuario(),
            carpeta_destino,
            carpeta_origen_imagenes,
        )

        practica["carpeta"] = carpeta_relativa
        practica["carpeta_ruta"] = carpeta_relativa
        practica["es_practica"] = True
        practica["archivo"] = nombre_final
        practica.pop("archivo_contenedor", None)
        archivo_final.parent.mkdir(parents=True, exist_ok=True)
        try:
            archivo_final.write_text(
                json.dumps(practica, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
        except Exception:
            for imagen_copiada in imagenes_copiadas:
                imagen_copiada.unlink(missing_ok=True)
            raise
        if archivo_path and archivo_path.resolve() != archivo_final.resolve():
            archivo_path.unlink(missing_ok=True)
        for imagen_origen in imagenes_movidas:
            imagen_origen.unlink(missing_ok=True)
        print(f"✅ Práctica actualizada en: {archivo_final}")
        
        return JSONResponse(content={
            "success": True,
            "archivo": archivo_final.name,
            "carpeta": carpeta_relativa,
            "imagenes_movidas": len(imagenes_movidas),
            "practica": practica,
        })
    except Exception as e:
        print(f"❌ Error actualizando archivo de práctica: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/practicas/eliminar-pregunta")
async def eliminar_pregunta_practica(request: Request):
    """Elimina una pregunta específica de una práctica por su índice"""
    try:
        data = await request.json()
        practica_id = data.get("practica_id")
        pregunta_index = data.get("pregunta_index")
        archivo = data.get("archivo")
        carpeta_ruta = data.get("carpeta_ruta")
        
        print(f"\n{'='*60}")
        print(f"🗑️ DELETE /datos/practicas/eliminar-pregunta")
        print(f"{'='*60}")
        print(f"   practica_id: {practica_id}")
        print(f"   pregunta_index: {pregunta_index}")
        print(f"   archivo: {archivo}")
        print(f"   carpeta_ruta: {carpeta_ruta}")
        
        if pregunta_index is None or pregunta_index < 0:
            return JSONResponse(content={"error": "Índice de pregunta inválido"}, status_code=400)
        
        archivo_encontrado = None
        practica_data = None
        
        # MÉTODO 1: Buscar por archivo y carpeta_ruta
        if archivo and carpeta_ruta:
            archivo_path = _resolver_ruta_usuario(archivo, subcarpeta=carpeta_ruta)
            
            print(f"   🔍 Buscando en ruta exacta: {archivo_path}")
            if archivo_path.exists():
                archivo_encontrado = archivo_path
        
        # MÉTODO 2: Buscar por nombre de archivo en todas las carpetas
        if not archivo_encontrado and archivo:
            if Path(archivo).name != archivo or ".." in archivo:
                raise HTTPException(status_code=400, detail="Nombre de archivo inválido.")
            for archivo_json in _extracciones_usuario().rglob(archivo):
                archivo_encontrado = archivo_json
                print(f"   ✅ Encontrado por nombre: {archivo_encontrado}")
                break
        
        # MÉTODO 3: Buscar practica_*.json por ID
        if not archivo_encontrado and practica_id:
            print(f"   🔍 Buscando por ID: {practica_id}")
            for archivo_json in _extracciones_usuario().rglob("practica_*.json"):
                try:
                    with open(archivo_json, "r", encoding="utf-8") as f:
                        temp_data = json.load(f)
                    if isinstance(temp_data, dict) and temp_data.get("id") == practica_id:
                        archivo_encontrado = archivo_json
                        print(f"   ✅ Encontrado por ID: {archivo_encontrado}")
                        break
                except:
                    continue
        
        if not archivo_encontrado:
            return JSONResponse(content={"error": "Práctica no encontrada"}, status_code=404)
        
        # Leer la práctica
        with open(archivo_encontrado, "r", encoding="utf-8") as f:
            practica_data = json.load(f)
        
        # Verificar que sea un dict (práctica individual)
        if not isinstance(practica_data, dict):
            return JSONResponse(content={"error": "Formato de práctica inválido"}, status_code=400)
        
        # Verificar que existan las preguntas
        preguntas = practica_data.get("preguntas", [])
        resultados = practica_data.get("resultados", [])
        
        if pregunta_index >= len(preguntas):
            return JSONResponse(content={"error": f"Índice {pregunta_index} fuera de rango (máx: {len(preguntas)-1})"}, status_code=400)
        
        # Obtener info de la pregunta a eliminar para el log
        pregunta_eliminada = preguntas[pregunta_index]
        print(f"   🗑️ Eliminando pregunta {pregunta_index + 1}: {str(pregunta_eliminada.get('pregunta', ''))[:50]}...")
        
        # Eliminar la pregunta del array
        preguntas.pop(pregunta_index)
        practica_data["preguntas"] = preguntas
        
        # Eliminar el resultado correspondiente si existe
        if pregunta_index < len(resultados):
            resultados.pop(pregunta_index)
            practica_data["resultados"] = resultados
        
        # Recalcular puntos totales
        puntos_totales = sum(p.get("puntos", 10) for p in preguntas)
        puntos_obtenidos = sum(r.get("puntos", 0) for r in resultados)
        practica_data["puntos_totales"] = puntos_totales
        practica_data["puntos_obtenidos"] = puntos_obtenidos
        if puntos_totales > 0:
            practica_data["porcentaje"] = round((puntos_obtenidos / puntos_totales) * 100, 2)
        
        # Si no quedan preguntas, eliminar el archivo completo
        if len(preguntas) == 0:
            archivo_encontrado.unlink()
            print(f"   ✅ Práctica vacía, archivo eliminado: {archivo_encontrado}")
            return JSONResponse(content={
                "mensaje": "Práctica eliminada completamente (no quedaban preguntas)",
                "practica_eliminada": True
            })
        
        # Guardar archivo actualizado
        with open(archivo_encontrado, "w", encoding="utf-8") as f:
            json.dump(practica_data, f, ensure_ascii=False, indent=2)
        
        print(f"   ✅ Pregunta eliminada. Quedan {len(preguntas)} preguntas")
        
        return JSONResponse(content={
            "mensaje": f"Pregunta {pregunta_index + 1} eliminada correctamente",
            "preguntas_restantes": len(preguntas),
            "practica_actualizada": practica_data
        })
        
    except Exception as e:
        print(f"❌ Error eliminando pregunta: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/practicas/regenerar-pregunta")
async def regenerar_pregunta_practica(request: Request):
    """Regenera una pregunta específica de una práctica con instrucciones opcionales"""
    global generador_actual
    
    try:
        data = await request.json()
        practica_id = data.get("practica_id")
        pregunta_index = data.get("pregunta_index")
        archivo = data.get("archivo")
        carpeta_ruta = data.get("carpeta_ruta")
        instrucciones = data.get("instrucciones", "")  # Prompt personalizado del usuario
        pregunta_actual = data.get("pregunta_actual", {})  # La pregunta a regenerar
        
        print(f"\n{'='*60}")
        print(f"🔄 POST /datos/practicas/regenerar-pregunta")
        print(f"{'='*60}")
        print(f"   practica_id: {practica_id}")
        print(f"   pregunta_index: {pregunta_index}")
        print(f"   tipo: {pregunta_actual.get('tipo', 'desconocido')}")
        print(f"   instrucciones: {instrucciones[:100] if instrucciones else 'ninguna'}...")
        
        if pregunta_index is None or pregunta_index < 0:
            return JSONResponse(content={"error": "Índice de pregunta inválido"}, status_code=400)
        
        # Buscar el archivo de práctica
        archivo_encontrado = None
        
        if archivo and carpeta_ruta:
            archivo_path = _resolver_ruta_usuario(archivo, subcarpeta=carpeta_ruta)
            if archivo_path.exists():
                archivo_encontrado = archivo_path
        
        if not archivo_encontrado and archivo:
            if Path(archivo).name != archivo or ".." in archivo:
                raise HTTPException(status_code=400, detail="Nombre de archivo inválido.")
            for archivo_json in _extracciones_usuario().rglob(archivo):
                archivo_encontrado = archivo_json
                break
        
        if not archivo_encontrado and practica_id:
            for archivo_json in _extracciones_usuario().rglob("practica_*.json"):
                try:
                    with open(archivo_json, "r", encoding="utf-8") as f:
                        temp_data = json.load(f)
                    if isinstance(temp_data, dict) and temp_data.get("id") == practica_id:
                        archivo_encontrado = archivo_json
                        break
                except:
                    continue
        
        if not archivo_encontrado:
            return JSONResponse(content={"error": "Práctica no encontrada"}, status_code=404)
        
        # Leer la práctica
        with open(archivo_encontrado, "r", encoding="utf-8") as f:
            practica_data = json.load(f)
        
        preguntas = practica_data.get("preguntas", [])
        if pregunta_index >= len(preguntas):
            return JSONResponse(content={"error": f"Índice {pregunta_index} fuera de rango"}, status_code=400)
        
        pregunta_original = preguntas[pregunta_index]
        tipo_pregunta = pregunta_original.get("tipo", "mcq")
        
        # Obtener contexto del documento si está disponible
        contexto = ""
        carpeta_path = practica_data.get("carpeta_ruta", "")
        if carpeta_path:
            # Intentar cargar contenido del documento original
            try:
                carpeta_completa = _resolver_ruta_usuario(carpeta_path, permitir_raiz=True)
                for ext in [".txt", ".md", ".pdf"]:
                    for doc in carpeta_completa.glob(f"*{ext}"):
                        texto = obtener_texto(str(doc))
                        if texto:
                            contexto = texto[:4000]  # Limitar contexto
                            break
                    if contexto:
                        break
            except Exception as e:
                print(f"   ⚠️ No se pudo cargar contexto: {e}")
        
        # Construir prompt para regenerar la pregunta
        tipo_instrucciones = {
            "mcq": "una pregunta de opción múltiple con 4 opciones (A, B, C, D) donde solo una es correcta",
            "verdadero_falso": "una pregunta de Verdadero/Falso",
            "true_false": "una pregunta de Verdadero/Falso", 
            "cloze": "una pregunta de completar espacios en blanco (cloze)",
            "short_answer": "una pregunta de respuesta corta",
            "corta": "una pregunta de respuesta corta",
            "open_question": "una pregunta abierta de desarrollo",
            "desarrollo": "una pregunta abierta de desarrollo",
            "flashcard": "una flashcard con pregunta y respuesta"
        }
        
        tipo_desc = tipo_instrucciones.get(tipo_pregunta, "una pregunta educativa")
        
        prompt_sistema = f"""Eres un experto creador de material educativo. Tu tarea es regenerar {tipo_desc}.

INSTRUCCIONES IMPORTANTES:
1. La pregunta debe ser DIFERENTE a la original pero del mismo tipo ({tipo_pregunta})
2. Debe ser clara, precisa y educativa
3. La respuesta correcta debe ser inequívoca
4. {"INSTRUCCIONES DEL USUARIO: " + instrucciones if instrucciones else "Mejora la calidad y claridad de la pregunta"}

PREGUNTA ORIGINAL (para referencia de qué NO repetir):
{json.dumps(pregunta_original, ensure_ascii=False, indent=2)}

{"CONTEXTO DEL DOCUMENTO:" + chr(10) + contexto[:2000] if contexto else ""}

FORMATO DE RESPUESTA (JSON válido):
"""

        # Añadir formato específico según el tipo
        if tipo_pregunta in ["mcq", "multiple"]:
            prompt_sistema += """{
  "pregunta": "La pregunta aquí",
  "opciones": ["A) Primera opción", "B) Segunda opción", "C) Tercera opción", "D) Cuarta opción"],
  "respuesta_correcta": "A",
  "explicacion": "Explicación de por qué es correcta"
}"""
        elif tipo_pregunta in ["verdadero_falso", "true_false"]:
            prompt_sistema += """{
  "pregunta": "Afirmación aquí",
  "opciones": ["Verdadero", "Falso"],
  "respuesta_correcta": "Verdadero",
  "explicacion": "Explicación"
}"""
        elif tipo_pregunta == "cloze":
            prompt_sistema += """{
  "pregunta": "El texto con _____ para completar",
  "respuesta_correcta": "palabra que va en el hueco",
  "explicacion": "Explicación"
}"""
        else:
            prompt_sistema += """{
  "pregunta": "La pregunta aquí",
  "respuesta_correcta": "La respuesta esperada",
  "explicacion": "Explicación detallada"
}"""

        prompt_sistema += "\n\nResponde SOLO con el JSON, sin texto adicional."

        # Generar nueva pregunta con el modelo
        print(f"🤖 Generando nueva pregunta tipo {tipo_pregunta}...")
        
        if generador_actual and hasattr(generador_actual, '_generar_ollama_chat'):
            messages = [
                {"role": "system", "content": prompt_sistema},
                {"role": "user", "content": f"Genera una nueva pregunta de tipo {tipo_pregunta}. {instrucciones if instrucciones else 'Hazla clara y educativa.'}"}
            ]
            
            respuesta_texto = generador_actual._generar_ollama_chat(
                messages=messages,
                max_tokens=1000,
                temperature=0.8
            )
        else:
            return JSONResponse(content={"error": "Generador no disponible"}, status_code=500)
        
        print(f"📝 Respuesta del modelo: {respuesta_texto[:200]}...")
        
        # Parsear la respuesta JSON
        try:
            # Limpiar la respuesta
            respuesta_limpia = respuesta_texto.strip()
            if respuesta_limpia.startswith("```json"):
                respuesta_limpia = respuesta_limpia[7:]
            if respuesta_limpia.startswith("```"):
                respuesta_limpia = respuesta_limpia[3:]
            if respuesta_limpia.endswith("```"):
                respuesta_limpia = respuesta_limpia[:-3]
            respuesta_limpia = respuesta_limpia.strip()
            
            nueva_pregunta = json.loads(respuesta_limpia)
            
            # Mantener campos originales que no cambian
            nueva_pregunta["tipo"] = tipo_pregunta
            nueva_pregunta["puntos"] = pregunta_original.get("puntos", 10)
            if "id" in pregunta_original:
                nueva_pregunta["id"] = pregunta_original["id"]
            
            # Actualizar la pregunta en el array
            preguntas[pregunta_index] = nueva_pregunta
            practica_data["preguntas"] = preguntas
            
            # Si hay resultados, actualizar también
            resultados = practica_data.get("resultados", [])
            if pregunta_index < len(resultados):
                resultados[pregunta_index]["pregunta"] = nueva_pregunta.get("pregunta", "")
                resultados[pregunta_index]["respuesta_correcta"] = nueva_pregunta.get("respuesta_correcta", "")
                if "opciones" in nueva_pregunta:
                    resultados[pregunta_index]["opciones"] = nueva_pregunta["opciones"]
                practica_data["resultados"] = resultados
            
            # Guardar archivo actualizado
            with open(archivo_encontrado, "w", encoding="utf-8") as f:
                json.dump(practica_data, f, ensure_ascii=False, indent=2)
            
            print(f"✅ Pregunta {pregunta_index + 1} regenerada exitosamente")
            
            return JSONResponse(content={
                "mensaje": f"Pregunta {pregunta_index + 1} regenerada correctamente",
                "pregunta_nueva": nueva_pregunta,
                "practica_actualizada": practica_data
            })
            
        except json.JSONDecodeError as e:
            print(f"❌ Error parseando JSON: {e}")
            print(f"   Respuesta recibida: {respuesta_texto}")
            return JSONResponse(content={
                "error": "El modelo no generó un JSON válido",
                "respuesta_raw": respuesta_texto
            }, status_code=500)
        
    except Exception as e:
        print(f"❌ Error regenerando pregunta: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/practicas/apelar-respuesta")
async def apelar_respuesta_practica(request: Request):
    """Apela una respuesta para recalificarla usando IA"""
    global generador_actual
    
    try:
        data = await request.json()
        practica_id = data.get("practica_id")
        pregunta_index = data.get("pregunta_index")
        archivo = data.get("archivo")
        carpeta_ruta = data.get("carpeta_ruta")
        argumento = data.get("argumento", "")
        respuesta_usuario = data.get("respuesta_usuario", "")
        respuesta_correcta = data.get("respuesta_correcta", "")
        pregunta_texto = data.get("pregunta", "")
        
        print(f"\n{'='*60}")
        print(f"⚖️ POST /datos/practicas/apelar-respuesta")
        print(f"{'='*60}")
        print(f"   practica_id: {practica_id}")
        print(f"   pregunta_index: {pregunta_index}")
        print(f"   pregunta: {pregunta_texto[:50]}...")
        print(f"   respuesta_usuario: {respuesta_usuario[:50] if respuesta_usuario else 'N/A'}...")
        print(f"   respuesta_correcta: {respuesta_correcta[:50] if respuesta_correcta else 'N/A'}...")
        print(f"   argumento: {argumento[:100] if argumento else 'ninguno'}...")
        
        if pregunta_index is None or pregunta_index < 0:
            return JSONResponse(content={"error": "Índice de pregunta inválido"}, status_code=400)
        
        # Buscar el archivo de práctica
        archivo_encontrado = None
        
        if archivo and carpeta_ruta:
            archivo_path = _resolver_ruta_usuario(archivo, subcarpeta=carpeta_ruta)
            if archivo_path.exists():
                archivo_encontrado = archivo_path
        
        if not archivo_encontrado and archivo:
            if Path(archivo).name != archivo or ".." in archivo:
                raise HTTPException(status_code=400, detail="Nombre de archivo inválido.")
            for archivo_json in _extracciones_usuario().rglob(archivo):
                archivo_encontrado = archivo_json
                break
        
        if not archivo_encontrado and practica_id:
            for archivo_json in _extracciones_usuario().rglob("practica_*.json"):
                try:
                    with open(archivo_json, "r", encoding="utf-8") as f:
                        temp_data = json.load(f)
                    if isinstance(temp_data, dict) and temp_data.get("id") == practica_id:
                        archivo_encontrado = archivo_json
                        break
                except:
                    continue
        
        if not archivo_encontrado:
            return JSONResponse(content={"error": "Práctica no encontrada"}, status_code=404)
        
        # Leer la práctica
        with open(archivo_encontrado, "r", encoding="utf-8") as f:
            practica_data = json.load(f)
        
        resultados = practica_data.get("resultados", [])
        if pregunta_index >= len(resultados):
            return JSONResponse(content={"error": f"Índice {pregunta_index} fuera de rango"}, status_code=400)
        
        resultado_actual = resultados[pregunta_index]
        
        # Si ya tiene puntos máximos, no hay nada que apelar
        if resultado_actual.get("puntos", 0) >= resultado_actual.get("puntos_maximos", 10):
            return JSONResponse(content={
                "apelacion_aceptada": False,
                "razon": "Esta respuesta ya tiene la puntuación máxima."
            })
        
        # Usar IA para evaluar la apelación
        prompt_sistema = f"""Eres un evaluador educativo justo y objetivo. Tu tarea es determinar si la respuesta del estudiante es equivalente o aceptable comparada con la respuesta correcta esperada.

PREGUNTA: {pregunta_texto}

RESPUESTA CORRECTA ESPERADA: {respuesta_correcta}

RESPUESTA DEL ESTUDIANTE: {respuesta_usuario}

{"ARGUMENTO DEL ESTUDIANTE: " + argumento if argumento else ""}

CRITERIOS DE EVALUACIÓN:
1. ¿La respuesta del estudiante transmite el mismo significado que la respuesta correcta?
2. ¿Contiene los conceptos clave necesarios?
3. ¿Es una forma válida alternativa de expresar la misma idea?
4. Acepta variaciones razonables (sinónimos, parafraseo, abreviaciones comunes)
5. NO penalices por errores ortográficos menores si el contenido es correcto
6. Para preguntas de opción múltiple, la respuesta debe coincidir exactamente

Responde SOLO con un JSON válido:
{{
  "aceptada": true/false,
  "razon": "Explicación breve de la decisión",
  "confianza": 0.0-1.0
}}"""

        print(f"🤖 Evaluando apelación con IA...")
        
        if generador_actual and hasattr(generador_actual, '_generar_ollama_chat'):
            messages = [
                {"role": "system", "content": prompt_sistema},
                {"role": "user", "content": "Evalúa si la respuesta del estudiante es correcta o equivalente a la respuesta esperada."}
            ]
            
            respuesta_texto = generador_actual._generar_ollama_chat(
                messages=messages,
                max_tokens=500,
                temperature=0.3
            )
        else:
            return JSONResponse(content={"error": "Generador no disponible"}, status_code=500)
        
        print(f"📝 Respuesta del modelo: {respuesta_texto[:200]}...")
        
        # Parsear la respuesta
        try:
            respuesta_limpia = respuesta_texto.strip()
            if respuesta_limpia.startswith("```json"):
                respuesta_limpia = respuesta_limpia[7:]
            if respuesta_limpia.startswith("```"):
                respuesta_limpia = respuesta_limpia[3:]
            if respuesta_limpia.endswith("```"):
                respuesta_limpia = respuesta_limpia[:-3]
            respuesta_limpia = respuesta_limpia.strip()
            
            evaluacion = json.loads(respuesta_limpia)
            apelacion_aceptada = evaluacion.get("aceptada", False)
            razon = evaluacion.get("razon", "")
            confianza = evaluacion.get("confianza", 0.5)
            
        except json.JSONDecodeError:
            # Si no puede parsear, buscar palabras clave
            texto_lower = respuesta_texto.lower()
            apelacion_aceptada = "true" in texto_lower or "aceptada" in texto_lower or "correcta" in texto_lower
            razon = respuesta_texto[:200]
            confianza = 0.5
        
        print(f"⚖️ Resultado: {'ACEPTADA' if apelacion_aceptada else 'RECHAZADA'} (confianza: {confianza})")
        
        if apelacion_aceptada:
            # Actualizar puntos y calcular nuevo intervalo
            puntos_maximos = resultado_actual.get("puntos_maximos", 10)
            
            # Calcular nuevo intervalo (como si hubiera acertado)
            ahora = datetime.now()
            intervalo_actual = resultado_actual.get("intervalo", 1)
            repeticiones = resultado_actual.get("repeticiones", 0)
            facilidad = resultado_actual.get("facilidad", 2.5)
            
            # SM-2: Como acertó fácilmente (apelación exitosa = sabía la respuesta)
            nuevo_intervalo = min(90, max(1, int(intervalo_actual * facilidad * 1.2)))  # Bonus por apelación, máx 90 días
            nueva_facilidad = min(2.5, facilidad + 0.1)
            nuevas_repeticiones = repeticiones + 1
            
            proxima_revision = (ahora + timedelta(days=nuevo_intervalo)).isoformat()
            
            # Actualizar resultado
            resultados[pregunta_index] = {
                **resultado_actual,
                "puntos": puntos_maximos,
                "feedback": f"✅ Apelación aceptada: {razon}",
                "apelacion_aceptada": True,
                "fecha_apelacion": ahora.isoformat(),
                "proximaRevision": proxima_revision,
                "intervalo": nuevo_intervalo,
                "repeticiones": nuevas_repeticiones,
                "facilidad": nueva_facilidad
            }
            
            practica_data["resultados"] = resultados
            
            # Recalcular puntos totales
            puntos_obtenidos = sum(r.get("puntos", 0) for r in resultados)
            puntos_totales = sum(r.get("puntos_maximos", 10) for r in resultados)
            practica_data["puntos_obtenidos"] = puntos_obtenidos
            practica_data["porcentaje"] = round((puntos_obtenidos / puntos_totales) * 100, 2) if puntos_totales > 0 else 0
            
            # Guardar archivo actualizado
            with open(archivo_encontrado, "w", encoding="utf-8") as f:
                json.dump(practica_data, f, ensure_ascii=False, indent=2)
            
            print(f"✅ Apelación aceptada. Nuevo intervalo: {nuevo_intervalo} días")
            
            return JSONResponse(content={
                "apelacion_aceptada": True,
                "razon": razon,
                "nuevos_puntos": puntos_maximos,
                "nuevo_feedback": f"✅ Apelación aceptada: {razon}",
                "proximaRevision": proxima_revision,
                "intervalo": nuevo_intervalo,
                "confianza": confianza
            })
        else:
            print(f"❌ Apelación rechazada: {razon}")
            return JSONResponse(content={
                "apelacion_aceptada": False,
                "razon": razon,
                "confianza": confianza
            })
        
    except Exception as e:
        print(f"❌ Error en apelación: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/practicas/eliminar")
async def eliminar_practica(request: Request):
    """Elimina un archivo de práctica (individual o de archivo centralizado)"""
    try:
        data = await request.json()
        archivo = data.get("archivo")
        carpeta_ruta = data.get("carpeta_ruta")
        practica_id = data.get("id")  # También aceptar ID para eliminar de archivos centralizados
        
        print(f"\n{'='*60}")
        print(f"🗑️ DELETE /datos/practicas/eliminar")
        print(f"{'='*60}")
        print(f"   archivo: {archivo}")
        print(f"   carpeta_ruta: {carpeta_ruta}")
        print(f"   id: {practica_id}")
        
        eliminado = False
        imagenes_eliminadas = []
        
        # 🖼️ Función auxiliar para eliminar imágenes de una práctica
        def eliminar_imagenes_practica(practica_data, carpeta_base=None):
            """Busca y elimina imágenes asociadas a las preguntas de la práctica"""
            imagenes_borradas = []
            if not isinstance(practica_data, dict):
                return imagenes_borradas
            
            preguntas = practica_data.get("preguntas", [])
            rutas_vistas = set()

            def resolver_ruta_imagen(valor):
                if isinstance(valor, dict):
                    valor = (
                        valor.get("url")
                        or valor.get("ruta")
                        or valor.get("path")
                        or valor.get("src")
                    )
                if not isinstance(valor, str) or not valor.strip():
                    return None

                ruta_normalizada = valor.replace("\\", "/").strip()
                indice_extracciones = ruta_normalizada.rfind("extracciones/")
                if indice_extracciones >= 0:
                    ruta_relativa = ruta_normalizada[
                        indice_extracciones + len("extracciones/"):
                    ].lstrip("/")
                    try:
                        return _resolver_ruta_usuario(ruta_relativa)
                    except HTTPException:
                        return None
                else:
                    if ruta_normalizada.startswith(("data:", "http://", "https://")):
                        return None
                    ruta = Path(ruta_normalizada)
                    if not ruta.is_absolute() and carpeta_base:
                        candidata = (Path(carpeta_base) / ruta.name).resolve()
                        try:
                            candidata.relative_to(_extracciones_usuario().resolve())
                        except ValueError:
                            return None
                        return candidata
                    else:
                        try:
                            return _resolver_ruta_usuario(ruta_normalizada)
                        except HTTPException:
                            return None

            def expandir_referencias(valor):
                if isinstance(valor, (list, tuple)):
                    for elemento in valor:
                        yield from expandir_referencias(elemento)
                elif valor is not None:
                    yield valor

            for pregunta in preguntas:
                if not isinstance(pregunta, dict):
                    continue
                metadata = pregunta.get("metadata")
                metadata = metadata if isinstance(metadata, dict) else {}
                referencias = (
                    metadata.get("imagenes"),
                    metadata.get("images"),
                    metadata.get("imagen_archivo"),
                    metadata.get("imagen_general"),
                    metadata.get("imagen"),
                    metadata.get("imagen_url"),
                    metadata.get("image_file"),
                    metadata.get("image"),
                    metadata.get("image_url"),
                    pregunta.get("imagen_archivo"),
                    pregunta.get("imagen"),
                    pregunta.get("imagen_url"),
                    pregunta.get("imagenes"),
                    pregunta.get("images"),
                    pregunta.get("image_file"),
                    pregunta.get("image"),
                    pregunta.get("image_url"),
                )
                for referencia in expandir_referencias(referencias):
                    imagen_path = resolver_ruta_imagen(referencia)
                    if not imagen_path or imagen_path in rutas_vistas:
                        continue
                    rutas_vistas.add(imagen_path)
                    try:
                        if imagen_path.is_file():
                            imagen_path.unlink()
                            imagenes_borradas.append(str(imagen_path))
                            print(f"   🖼️ Imagen eliminada: {imagen_path}")
                    except OSError as error:
                        print(f"   ⚠️ Error eliminando imagen {imagen_path}: {error}")
            
            return imagenes_borradas
        
        # MÉTODO 1: Intentar eliminar archivo individual en la ruta exacta
        if archivo and carpeta_ruta:
            carpeta_destino = _resolver_ruta_usuario(carpeta_ruta, permitir_raiz=True)
            archivo_path = _resolver_ruta_usuario(archivo, subcarpeta=carpeta_ruta)
            
            print(f"   🔍 Buscando en ruta exacta: {archivo_path}")
            if archivo_path.exists():
                # 🖼️ Leer práctica y eliminar imágenes antes de borrar el archivo
                try:
                    with open(archivo_path, "r", encoding="utf-8") as f:
                        practica_data = json.load(f)
                    imagenes_eliminadas = eliminar_imagenes_practica(practica_data, carpeta_destino)
                except:
                    pass
                
                archivo_path.unlink()
                print(f"✅ Archivo individual eliminado: {archivo_path}")
                eliminado = True
        
        # MÉTODO 2: Buscar archivo practica_*.json por nombre en todas las carpetas
        if not eliminado and archivo:
            if Path(archivo).name != archivo or ".." in archivo:
                raise HTTPException(status_code=400, detail="Nombre de archivo inválido.")
            print(f"🔍 Buscando archivo {archivo} en todas las carpetas...")
            for archivo_encontrado in _extracciones_usuario().rglob(archivo):
                try:
                    # 🖼️ Leer práctica y eliminar imágenes antes de borrar
                    try:
                        with open(archivo_encontrado, "r", encoding="utf-8") as f:
                            practica_data = json.load(f)
                        imagenes_eliminadas = eliminar_imagenes_practica(practica_data, archivo_encontrado.parent)
                    except:
                        pass
                    
                    archivo_encontrado.unlink()
                    print(f"   ✅ Archivo eliminado: {archivo_encontrado}")
                    eliminado = True
                    break
                except Exception as e:
                    print(f"   ⚠️ Error eliminando {archivo_encontrado}: {e}")
        
        # MÉTODO 3: Buscar archivos practica_*.json por ID
        if not eliminado and practica_id:
            print(f"🔍 Buscando práctica por ID: {practica_id}")
            for archivo_json in _extracciones_usuario().rglob("practica_*.json"):
                try:
                    with open(archivo_json, "r", encoding="utf-8") as f:
                        practica_data = json.load(f)
                    
                    # Verificar si el ID coincide
                    if isinstance(practica_data, dict) and str(practica_data.get("id")) == str(practica_id):
                        # 🖼️ Eliminar imágenes asociadas
                        imagenes_eliminadas = eliminar_imagenes_practica(practica_data, archivo_json.parent)
                        
                        archivo_json.unlink()
                        print(f"   ✅ Archivo eliminado por ID: {archivo_json}")
                        eliminado = True
                        break
                except Exception as e:
                    print(f"   ⚠️ Error leyendo {archivo_json}: {e}")
                    continue
        
        # MÉTODO 4: Buscar y eliminar de archivos centralizados (practicas.json, practicasArchivos.json)
        if not eliminado:
            print(f"🔍 Buscando en archivos centralizados...")
            
            # Buscar en todos los archivos practicas.json y practicasArchivos.json
            for patron in ["practicas.json", "practicasArchivos.json"]:
                for archivo_json in _extracciones_usuario().rglob(patron):
                    try:
                        with open(archivo_json, "r", encoding="utf-8") as f:
                            practicas = json.load(f)
                        
                        if not isinstance(practicas, list):
                            continue
                        
                        # Buscar la práctica por ID o por archivo
                        practicas_filtradas = []
                        encontrada = False
                        practica_eliminada = None
                        
                        for p in practicas:
                            if practica_id and str(p.get("id")) == str(practica_id):
                                encontrada = True
                                practica_eliminada = p
                                print(f"   ✅ Encontrada por ID: {practica_id}")
                                continue  # No agregar a la lista filtrada (eliminar)
                            elif archivo and p.get("archivo") == archivo:
                                encontrada = True
                                practica_eliminada = p
                                print(f"   ✅ Encontrada por archivo: {archivo}")
                                continue  # No agregar a la lista filtrada (eliminar)
                            else:
                                practicas_filtradas.append(p)
                        
                        if encontrada:
                            # 🖼️ Eliminar imágenes asociadas antes de guardar
                            if practica_eliminada:
                                imagenes_eliminadas = eliminar_imagenes_practica(practica_eliminada, archivo_json.parent)
                            
                            # Guardar archivo sin la práctica eliminada
                            with open(archivo_json, "w", encoding="utf-8") as f:
                                json.dump(practicas_filtradas, f, indent=2, ensure_ascii=False)
                            print(f"   ✅ Práctica eliminada de: {archivo_json}")
                            eliminado = True
                            break  # Ya encontramos y eliminamos, salir
                            
                    except Exception as e:
                        print(f"   ⚠️ Error procesando {archivo_json}: {e}")
                        continue
                
                if eliminado:
                    break
        
        if not eliminado:
            print(f"⚠️ Práctica no encontrada en ninguna ubicación")
            return JSONResponse(content={"error": "Práctica no encontrada"}, status_code=404)

        if practica_id:
            for archivo_json in _extracciones_usuario().rglob("practica_*.json"):
                try:
                    practica_data = json.loads(
                        archivo_json.read_text(encoding="utf-8")
                    )
                except (OSError, json.JSONDecodeError):
                    continue
                if (
                    isinstance(practica_data, dict)
                    and str(practica_data.get("id")) == str(practica_id)
                ):
                    archivo_json.unlink(missing_ok=True)

            for patron in ("practicas.json", "practicasArchivos.json"):
                for archivo_json in _extracciones_usuario().rglob(patron):
                    try:
                        actuales = json.loads(
                            archivo_json.read_text(encoding="utf-8")
                        )
                    except (OSError, json.JSONDecodeError):
                        continue
                    if not isinstance(actuales, list):
                        continue
                    restantes = [
                        item
                        for item in actuales
                        if not isinstance(item, dict)
                        or str(item.get("id")) != str(practica_id)
                    ]
                    if len(restantes) != len(actuales):
                        archivo_json.write_text(
                            json.dumps(restantes, indent=2, ensure_ascii=False),
                            encoding="utf-8",
                        )
        
        return JSONResponse(content={
            "success": True,
            "archivo": archivo,
            "imagenes_eliminadas": imagenes_eliminadas
        })
    except Exception as e:
        print(f"❌ Error eliminando práctica: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/examenes/actualizar_archivo")
async def actualizar_archivo_examen(request: Request):
    """Actualiza un archivo individual de examen"""
    try:
        data = await request.json()
        examen = data.get("examen")
        
        if not examen:
            return JSONResponse(content={"error": "No se proporcionó examen"}, status_code=400)
        
        examen_id = examen.get("id")
        carpeta_ruta = examen.get("carpeta_ruta") or examen.get("carpeta")
        archivo_nombre = examen.get("archivo")
        
        if not carpeta_ruta:
            return JSONResponse(content={"error": "No se especificó carpeta_ruta"}, status_code=400)
        
        # LEGACY: También buscar en extracciones/{carpeta}/resultados_examenes/
        carpeta_destino_legacy = _resolver_ruta_usuario("resultados_examenes", subcarpeta=carpeta_ruta)
        rel_examen = carpeta_destino_legacy.parent.relative_to(_extracciones_usuario().resolve())
        examenes_root = EXAMENES_PATH.resolve()
        carpeta_destino_nueva = (examenes_root / rel_examen).resolve()
        if not carpeta_destino_nueva.is_relative_to(examenes_root):
            raise HTTPException(status_code=400, detail="Ruta de examen inválida.")
        if archivo_nombre and (Path(archivo_nombre).name != archivo_nombre or ".." in archivo_nombre):
            raise HTTPException(status_code=400, detail="Nombre de archivo de examen inválido.")
        
        archivo_path = None
        
        # 1. Buscar primero en nueva estructura (examenes/)
        if archivo_nombre and carpeta_destino_nueva.exists():
            archivo_candidato = carpeta_destino_nueva / archivo_nombre
            if archivo_candidato.exists():
                archivo_path = archivo_candidato
        
        # 2. Si no se encontró y no hay nombre específico, buscar por ID en nueva estructura
        if not archivo_path and carpeta_destino_nueva.exists():
            for archivo in carpeta_destino_nueva.glob("examen_*.json"):
                try:
                    with open(archivo, "r", encoding="utf-8") as f:
                        data_existente = json.load(f)
                        if data_existente.get("id") == examen_id:
                            archivo_path = archivo
                            break
                except:
                    continue
        
        # 3. LEGACY: Buscar en resultados_examenes/ (estructura antigua)
        if not archivo_path:
            if archivo_nombre and carpeta_destino_legacy.exists():
                archivo_candidato = carpeta_destino_legacy / archivo_nombre
                if archivo_candidato.exists():
                    archivo_path = archivo_candidato
            
            # Buscar por ID en legacy
            if not archivo_path and carpeta_destino_legacy.exists():
                for archivo in carpeta_destino_legacy.glob("*.json"):
                    try:
                        with open(archivo, "r", encoding="utf-8") as f:
                            data_existente = json.load(f)
                            if data_existente.get("id") == examen_id:
                                archivo_path = archivo
                                break
                    except:
                        continue
        
        if not archivo_path:
            return JSONResponse(content={"error": f"No se encontró archivo de examen con ID {examen_id}"}, status_code=404)
        
        # Guardar archivo actualizado
        archivo_path.parent.mkdir(parents=True, exist_ok=True)
        with open(archivo_path, "w", encoding="utf-8") as f:
            json.dump(examen, f, indent=2, ensure_ascii=False)
        
        print(f"✅ Examen actualizado en: {archivo_path}")
        return JSONResponse(content={
            "success": True,
            "archivo": str(archivo_path.name),
            "carpeta": carpeta_ruta
        })
    except Exception as e:
        print(f"❌ Error actualizando archivo de examen: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/notas/carpeta")
async def guardar_nota_carpeta(request: Request):
    """Guarda una nota en su carpeta correspondiente"""
    try:
        data = await request.json()
        nota = data.get("nota")
        carpeta = data.get("carpeta", "")
        
        if not nota:
            return JSONResponse(content={"error": "No se proporcionó nota"}, status_code=400)
        
        # Determinar carpeta destino en extracciones/
        carpeta_destino = _resolver_ruta_usuario(carpeta or "", permitir_raiz=True)
        
        carpeta_destino.mkdir(parents=True, exist_ok=True)
        archivo = carpeta_destino / "notas.json"
        
        # Leer notas existentes
        notas = []
        if archivo.exists():
            with open(archivo, "r", encoding="utf-8") as f:
                notas = json.load(f)
        
        # Buscar si ya existe por ID y actualizar, o agregar nuevo
        nota_id = nota.get("id")
        encontrado = False
        for i, n in enumerate(notas):
            if n.get("id") == nota_id:
                notas[i] = nota
                encontrado = True
                break
        
        if not encontrado:
            notas.append(nota)
        
        # Guardar
        with open(archivo, "w", encoding="utf-8") as f:
            json.dump(notas, f, indent=2, ensure_ascii=False)
        
        print(f"✅ Nota guardada en: {archivo}")
        return JSONResponse(content={
            "success": True,
            "count": len(notas),
            "carpeta": str(carpeta_destino.name)
        })
    except Exception as e:
        print(f"❌ Error guardando nota: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)


def _write_note_json_atomic(path, value):
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=path.parent, delete=False,
            prefix=".examinator-notas-", suffix=".tmp",
        ) as file:
            temporary = Path(file.name)
            json.dump(value, file, indent=2, ensure_ascii=False)
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


@app.post("/datos/notas/mover")
async def mover_nota(request: Request):
    try:
        data = await request.json()
    except (ValueError, TypeError) as error:
        raise HTTPException(status_code=400, detail="Los datos de la nota no son válidos.") from error
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Los datos de la nota no son válidos.")
    nota_id = data.get("id")
    if nota_id is None:
        raise HTTPException(status_code=400, detail="Falta el identificador de la nota.")
    try:
        origen, carpeta_origen = _mobile_sync_path(data.get("origen", ""))
        destino, carpeta_destino = _mobile_sync_path(data.get("destino", ""))
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    if origen == destino:
        raise HTTPException(status_code=400, detail="La nota ya está en esa carpeta.")

    archivo_origen = carpeta_origen / "notas.json"
    archivo_destino = carpeta_destino / "notas.json"
    try:
        with MOBILE_SYNC_LOCK:
            if not archivo_origen.is_file():
                raise HTTPException(status_code=404, detail="No se encontró la carpeta de origen de la nota.")
            notas_origen = json.loads(archivo_origen.read_text(encoding="utf-8"))
            if not isinstance(notas_origen, list):
                raise ValueError("El archivo de notas de origen no es válido.")
            coincidencias = [
                nota for nota in notas_origen
                if isinstance(nota, dict) and str(nota.get("id")) == str(nota_id)
            ]
            if len(coincidencias) != 1:
                raise HTTPException(status_code=409, detail="La nota no existe o está duplicada en la carpeta de origen.")
            notas_destino = (
                json.loads(archivo_destino.read_text(encoding="utf-8"))
                if archivo_destino.exists() else []
            )
            if not isinstance(notas_destino, list):
                raise ValueError("El archivo de notas de destino no es válido.")
            if any(
                isinstance(nota, dict) and str(nota.get("id")) == str(nota_id)
                for nota in notas_destino
            ):
                raise HTTPException(status_code=409, detail="Ya existe una nota con ese ID en la carpeta de destino.")
            nota_actualizada = {
                **coincidencias[0],
                "carpeta": destino.replace("/", os.sep),
                "fechaModificacion": datetime.now().isoformat(),
            }
            if "carpeta_ruta" in nota_actualizada:
                nota_actualizada["carpeta_ruta"] = nota_actualizada["carpeta"]
            carpeta_destino.mkdir(parents=True, exist_ok=True)
            _write_note_json_atomic(archivo_destino, [*notas_destino, nota_actualizada])
            _write_note_json_atomic(
                archivo_origen,
                [nota for nota in notas_origen if nota is not coincidencias[0]],
            )
        return {"success": True, "nota": nota_actualizada}
    except HTTPException:
        raise
    except (OSError, ValueError, json.JSONDecodeError) as error:
        raise HTTPException(
            status_code=500,
            detail=f"No se pudo completar el movimiento; comprueba ambas carpetas: {error}",
        ) from error


@app.get("/datos/notas")
def get_notas():
    """Obtiene todas las notas de todas las carpetas"""
    try:
        notas_por_id = {}  # Diccionario para deduplicar por ID
        archivos_modificados = []  # Archivos que necesitan actualización
        
        # Buscar recursivamente todos los notas.json
        for archivo in _extracciones_usuario().rglob("notas.json"):
            try:
                # Calcular la carpeta real basada en la ubicación física
                carpeta_real = str(archivo.parent.relative_to(_extracciones_usuario()))
                if carpeta_real == ".":
                    carpeta_real = ""
                
                with open(archivo, "r", encoding="utf-8") as f:
                    notas = json.load(f)
                
                notas_actualizadas = False
                for nota in notas:
                    nota_id = str(nota.get("id"))
                    carpeta_en_nota = nota.get("carpeta", "")
                    
                    # Si la carpeta guardada no coincide con la ubicación física, actualizar
                    if carpeta_en_nota != carpeta_real:
                        print(f"📍 Corrigiendo ubicación de nota {nota_id}: '{carpeta_en_nota}' -> '{carpeta_real}'")
                        nota["carpeta"] = carpeta_real
                        notas_actualizadas = True
                    
                    # 🔥 AGREGAR CAMPOS SM-2 POR DEFECTO SI NO EXISTEN
                    if "proximaRevision" not in nota:
                        nota["proximaRevision"] = nota.get("fecha", datetime.now().isoformat())
                        notas_actualizadas = True
                    if "intervalo" not in nota and "intervaloActual" not in nota:
                        nota["intervalo"] = 1
                        notas_actualizadas = True
                    # Convertir intervaloActual a intervalo si existe
                    if "intervaloActual" in nota and "intervalo" not in nota:
                        nota["intervalo"] = nota.pop("intervaloActual")
                        notas_actualizadas = True
                    if "repeticiones" not in nota:
                        nota["repeticiones"] = 0
                        notas_actualizadas = True
                    if "facilidad" not in nota:
                        nota["facilidad"] = 2.5
                        notas_actualizadas = True
                    if "estadoRevision" not in nota:
                        nota["estadoRevision"] = "nueva"
                        notas_actualizadas = True
                    
                    # Deduplicar: si ya existe, priorizar esta versión (ubicación física correcta)
                    if nota_id in notas_por_id:
                        print(f"⚠️ Nota duplicada detectada ID={nota_id}, usando versión de: {archivo}")
                    notas_por_id[nota_id] = nota
                
                # Si hubo cambios, guardar el archivo actualizado
                if notas_actualizadas:
                    archivos_modificados.append((archivo, notas))
            except Exception as e:
                print(f"Error leyendo {archivo}: {e}")
        
        # Guardar archivos que fueron modificados (actualizar carpeta en el JSON)
        for archivo, notas in archivos_modificados:
            try:
                with open(archivo, "w", encoding="utf-8") as f:
                    json.dump(notas, f, indent=2, ensure_ascii=False)
                print(f"✅ Actualizado: {archivo}")
            except Exception as e:
                print(f"❌ Error actualizando {archivo}: {e}")
        
        todas_notas = list(notas_por_id.values())
        print(f"📝 Notas cargadas: {len(todas_notas)} (deduplicadas)")
        return JSONResponse(content=todas_notas)
    except Exception as e:
        print(f"❌ Error obteniendo notas: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)


@app.get("/datos/notas/carpetas")
def listar_carpetas_notas():
    try:
        rutas = {""}
        for archivo in _extracciones_usuario().rglob("notas.json"):
            ruta = archivo.parent.relative_to(_extracciones_usuario()).as_posix()
            if ruta == ".":
                ruta = ""
            if ruta:
                rutas.add(ruta)
                for index in range(1, len(ruta.split("/"))):
                    rutas.add("/".join(ruta.split("/")[:index]))
        carpetas = [
            {
                "nombre": ruta.split("/")[-1] if ruta else "Raíz",
                "ruta": ruta,
            }
            for ruta in sorted(rutas, key=lambda value: value.lower())
        ]
        return JSONResponse(content=carpetas)
    except (OSError, ValueError) as error:
        return JSONResponse(
            content={"error": str(error)},
            status_code=500,
        )

@app.delete("/datos/notas/{nota_id}")
def delete_nota(nota_id: str, carpeta: str = ""):
    """Elimina una nota de su carpeta"""
    try:
        archivo = None
        
        if carpeta:
            archivo = _resolver_ruta_usuario("notas.json", subcarpeta=carpeta)
            if not archivo.exists():
                # Intentar buscar en subcarpetas
                for carpeta_path in _extracciones_usuario().rglob("notas.json"):
                    if carpeta in str(carpeta_path):
                        with open(carpeta_path, "r", encoding="utf-8") as f:
                            notas = json.load(f)
                        if any(str(n.get("id")) == str(nota_id) for n in notas):
                            archivo = carpeta_path
                            break
        
        if not archivo or not archivo.exists():
            # Buscar en todas las carpetas
            for carpeta_path in _extracciones_usuario().rglob("notas.json"):
                with open(carpeta_path, "r", encoding="utf-8") as f:
                    notas = json.load(f)
                
                # Comparar tanto string como int
                nota_encontrada = any(
                    str(n.get("id")) == str(nota_id) for n in notas
                )
                if nota_encontrada:
                    archivo = carpeta_path
                    break
            else:
                return JSONResponse(content={"error": "Nota no encontrada"}, status_code=404)
        
        if not archivo.exists():
            return JSONResponse(content={"error": "Archivo no encontrado"}, status_code=404)
        
        # Leer, eliminar y guardar
        with open(archivo, "r", encoding="utf-8") as f:
            notas = json.load(f)
        
        # Comparar como string para evitar problemas de tipo
        notas_filtradas = [n for n in notas if str(n.get("id")) != str(nota_id)]
        
        if len(notas_filtradas) == len(notas):
            return JSONResponse(content={"error": "Nota no encontrada en esta carpeta"}, status_code=404)
        
        with open(archivo, "w", encoding="utf-8") as f:
            json.dump(notas_filtradas, f, indent=2, ensure_ascii=False)
        
        print(f"🗑️ Nota {nota_id} eliminada de {archivo.parent.name}")
        return JSONResponse(content={
            "success": True,
            "count": len(notas_filtradas),
            "carpeta": str(archivo.parent.name)
        })
    except Exception as e:
        print(f"❌ Error eliminando nota {nota_id}: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.get("/datos/sesiones/completadas")
def get_sesiones_completadas():
    """Lee sesiones completadas"""
    try:
        archivo = _extracciones_usuario() / "sesiones" / "completadas.json"
        if archivo.exists():
            with open(archivo, "r", encoding="utf-8") as f:
                data = json.load(f)
            return JSONResponse(content=data)
        return JSONResponse(content=[])
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)

# ============================================================
# RESPALDO Y RESTAURACIÓN EN .ZIP (PC)
# ============================================================
CARPETAS_RESPALDO = [
    "datos_persistentes",
    "chats",
    "chats_historial",
    "extracciones",
    "examenes_de_archivos",
    "logs_practicas_detallado",
    "indice_busqueda",
    "md",
    "imagenes",
]
TLS_BACKUP_PREFIX = "_examinator_tls"


def _tls_dir_local() -> Optional[Path]:
    local_appdata = os.environ.get("LOCALAPPDATA")
    if not local_appdata:
        return None
    return (Path(local_appdata) / "Examinator" / "tls").resolve()


class VerificarMaestraPayload(BaseModel):
    password: str
    username: Optional[str] = None


def exigir_password_maestra(password_recibida: str | None) -> None:
    password_maestra = os.environ.get("EXAMINATOR_MASTER_BACKUP_PASSWORD", "")
    if not password_maestra:
        raise HTTPException(
            status_code=503,
            detail="La contraseña maestra no está configurada en el servidor.",
        )
    if not password_recibida or not hmac.compare_digest(
        password_recibida.encode("utf-8"),
        password_maestra.encode("utf-8"),
    ):
        raise HTTPException(
            status_code=403,
            detail="Contraseña maestra incorrecta.",
        )


def _exigir_superusuario_respaldo(username: str, request: Request, accion: str = "realizar esta operación") -> None:
    """Permite respaldo/restauración global si la sesión es superusuario o si se envían credenciales maestras válidas."""
    if username and _es_superusuario(username):
        return
    master_user = (request.headers.get("X-Master-Backup-User") or "").strip()
    master_pass = request.headers.get("X-Master-Backup-Password") or ""
    if master_user and master_pass:
        if not _es_superusuario(master_user):
            raise HTTPException(
                status_code=403,
                detail="Usuario superusuario incorrecto.",
            )
        exigir_password_maestra(master_pass)
        return
    raise HTTPException(
        status_code=403,
        detail=f"Solo el superusuario puede {accion}.",
    )


class ResetPasswordPayload(BaseModel):
    username: str
    new_password: str


@app.post("/api/backup/verify-master")
def verify_master_backup_password(payload: VerificarMaestraPayload):
    if payload.username is not None and payload.username.strip():
        if not _es_superusuario(payload.username.strip()):
            raise HTTPException(
                status_code=403,
                detail="Usuario superusuario incorrecto.",
            )
    exigir_password_maestra(payload.password)
    return {"ok": True}


@app.get("/api/admin/accounts")
def admin_list_accounts(request: Request):
    username = _account_username_from_request(request)
    _exigir_superusuario_respaldo(username or "", request, "listar las cuentas")
    return {"accounts": _account_store().list_accounts()}


@app.post("/api/admin/reset-password")
def admin_reset_password(payload: ResetPasswordPayload, request: Request):
    requester = _account_username_from_request(request)
    _exigir_superusuario_respaldo(requester or "", request, "restablecer contraseñas")
    try:
        _account_store().reset_password(payload.username, payload.new_password)
        return {"ok": True, "username": payload.username.strip().lower()}
    except KeyError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


def _iterar_archivo_temporal(archivo_tmp, chunk_size: int = 1024 * 1024):
    try:
        while True:
            bloque = archivo_tmp.read(chunk_size)
            if not bloque:
                break
            yield bloque
    finally:
        archivo_tmp.close()

class SetupAdminPayload(BaseModel):
    password: str


def _necesita_configuracion_inicial() -> bool:
    if os.environ.get("EXAMINATOR_MASTER_BACKUP_PASSWORD", "").strip():
        return False
    cuentas = {c["username"] for c in _account_store().list_accounts()}
    return "admin" not in cuentas


@app.get("/api/setup/status")
def setup_status(request: Request):
    if not _request_is_local(request):
        return {"needsSetup": False}
    return {"needsSetup": _necesita_configuracion_inicial()}


@app.post("/api/setup/init-admin")
def setup_init_admin(payload: SetupAdminPayload, request: Request):
    """Configura la contraseña inicial del superusuario admin desde la web (solo primera vez, solo local)."""
    if not _request_is_local(request):
        raise HTTPException(
            status_code=403,
            detail="La configuración inicial debe realizarse desde la misma PC.",
        )
    if not _necesita_configuracion_inicial():
        raise HTTPException(
            status_code=403,
            detail="El superusuario ya está configurado. Usa configurar_superusuario.bat para cambiar la contraseña.",
        )
    pw = str(payload.password or "")
    if len(pw) < 8:
        raise HTTPException(
            status_code=400,
            detail="La contraseña debe tener al menos 8 caracteres.",
        )
    _account_store().set_password_or_create("admin", pw, "Administrador")
    os.environ["EXAMINATOR_SUPERUSERS"] = "admin"
    os.environ["EXAMINATOR_MASTER_BACKUP_PASSWORD"] = pw

    local_appdata = os.environ.get("LOCALAPPDATA")
    if local_appdata:
        try:
            examinator_dir = Path(local_appdata) / "Examinator"
            examinator_dir.mkdir(parents=True, exist_ok=True)
            (examinator_dir / "superusers.txt").write_text("admin\n", encoding="utf-8")
            (examinator_dir / "master_backup_password.txt").write_text(pw + "\n", encoding="utf-8")
        except OSError:
            pass

    return {"ok": True, "username": "admin"}


@app.post("/api/backup/bootstrap-import")
async def bootstrap_importar_respaldo_zip(
    request: Request,
    file: UploadFile = File(...),
    username: str = Form(...),
    password: str = Form(...),
):
    """Permite importar un respaldo global (.zip) desde la pantalla de inicio de sesión
    validando el superusuario y contraseña guardados DENTRO del propio .zip."""
    if not _request_is_local(request):
        raise HTTPException(
            status_code=403,
            detail="La restauración inicial debe realizarse desde la misma PC.",
        )

    username_norm = str(username or "").strip().lower()
    password_val = str(password or "")
    if not username_norm or not password_val:
        raise HTTPException(
            status_code=400,
            detail="Ingresa el superusuario y la contraseña del respaldo.",
        )

    base_dir = Path(__file__).resolve().parent
    tmp = tempfile.TemporaryFile()
    total_bytes = 0
    restaurados = 0
    bytes_extraidos = 0
    procesados = 0

    try:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            total_bytes += len(chunk)
            if total_bytes > MAX_BACKUP_ZIP_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="El archivo .zip supera el tamaño máximo permitido (200 MB).",
                )
            tmp.write(chunk)

        if total_bytes == 0:
            raise HTTPException(status_code=400, detail="El archivo .zip está vacío.")

        tmp.seek(0)
        with zipfile.ZipFile(tmp, "r") as zf:
            if "manifest.json" not in zf.namelist():
                raise HTTPException(
                    status_code=400,
                    detail="El archivo .zip no es un respaldo válido de Examinator.",
                )
            manifest_info = zf.getinfo("manifest.json")
            if manifest_info.file_size > MAX_MANIFEST_BYTES:
                raise HTTPException(
                    status_code=400,
                    detail="El manifest.json es demasiado grande.",
                )
            with zf.open(manifest_info) as mf:
                manifest = json.loads(mf.read(MAX_MANIFEST_BYTES + 1).decode("utf-8"))
            if not isinstance(manifest, dict) or manifest.get("app") != "Examinator":
                raise HTTPException(
                    status_code=400,
                    detail="El archivo no pertenece a Examinator.",
                )
            scope = manifest.get("scope")
            if scope is None:
                scope = "global"
            if scope != "global":
                raise HTTPException(
                    status_code=400,
                    detail="Para la restauración inicial se requiere un respaldo global.",
                )

            # Validar superusuario y contraseña contra las cuentas DENTRO del .zip
            accounts_zip_path = "datos_persistentes/examinator_accounts.json"
            if accounts_zip_path not in zf.namelist():
                raise HTTPException(
                    status_code=400,
                    detail="El respaldo .zip no contiene cuentas de usuario (examinator_accounts.json).",
                )
            accounts_info = zf.getinfo(accounts_zip_path)
            if accounts_info.file_size > 10 * 1024 * 1024:
                raise HTTPException(
                    status_code=400,
                    detail="El archivo de cuentas del respaldo es demasiado grande.",
                )
            with zf.open(accounts_info) as af:
                accounts_data = json.loads(af.read(10 * 1024 * 1024 + 1).decode("utf-8"))
            accounts_map = accounts_data.get("accounts") if isinstance(accounts_data, dict) else None
            if not isinstance(accounts_map, dict) or username_norm not in accounts_map:
                raise HTTPException(
                    status_code=403,
                    detail="Usuario o contraseña incorrectos para este respaldo.",
                )
            cuenta = accounts_map[username_norm]
            salt = cuenta.get("salt", "") if isinstance(cuenta, dict) else ""
            expected_hash = cuenta.get("passwordHash", "") if isinstance(cuenta, dict) else ""
            actual_hash = AccountStore._hash(password_val, salt)
            if not expected_hash or not hmac.compare_digest(actual_hash, expected_hash):
                raise HTTPException(
                    status_code=403,
                    detail="Usuario o contraseña incorrectos para este respaldo.",
                )

            # Credenciales válidas: extraer archivos de CARPETAS_RESPALDO y certificados TLS de forma segura
            tls_dir = _tls_dir_local()
            tls_restaurados = 0
            for info in zf.infolist():
                if info.is_dir() or info.filename == "manifest.json":
                    continue
                procesados += 1
                if procesados > MAX_BACKUP_FILES:
                    raise HTTPException(
                        status_code=400,
                        detail="El respaldo contiene demasiados archivos.",
                    )
                if stat.S_ISLNK(info.external_attr >> 16):
                    continue
                nombre_norm = info.filename.replace("\\", "/")
                ruta_zip = PurePosixPath(nombre_norm)
                if (
                    ruta_zip.is_absolute()
                    or not ruta_zip.parts
                    or any(p in ("", ".", "..") or ":" in p for p in ruta_zip.parts)
                    or len(ruta_zip.parts) < 2
                ):
                    continue
                es_tls = ruta_zip.parts[0] == TLS_BACKUP_PREFIX
                if es_tls:
                    if tls_dir is None:
                        continue
                    raiz_actual = tls_dir
                    partes_destino = ruta_zip.parts[1:]
                elif ruta_zip.parts[0] in CARPETAS_RESPALDO:
                    raiz_actual = base_dir
                    partes_destino = ruta_zip.parts
                else:
                    continue
                destino_bruto = raiz_actual.joinpath(*partes_destino)
                if _tiene_symlink_en_ruta(raiz_actual, destino_bruto):
                    continue
                destino = destino_bruto.resolve()
                try:
                    destino.relative_to(raiz_actual)
                except ValueError:
                    continue
                if destino == raiz_actual or (destino.exists() and destino.is_dir()):
                    continue
                destino.parent.mkdir(parents=True, exist_ok=True)
                excede_limite = False
                with zf.open(info) as src, open(destino, "wb") as dst:
                    while True:
                        bloque = src.read(65536)
                        if not bloque:
                            break
                        bytes_extraidos += len(bloque)
                        if bytes_extraidos > MAX_BACKUP_EXTRACTED_BYTES:
                            excede_limite = True
                            break
                        dst.write(bloque)
                if excede_limite:
                    destino.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=400,
                        detail="El contenido descomprimido supera el límite permitido (500 MB).",
                    )
                restaurados += 1
                if es_tls:
                    tls_restaurados += 1
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="El archivo .zip está dañado.")
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise HTTPException(status_code=400, detail="El archivo .zip contiene metadatos dañados.")
    finally:
        tmp.close()

    # Recargar almacenes en memoria y activar al usuario del respaldo como superusuario
    global ACCOUNT_STORE, MOBILE_PAIRING_STORE
    ACCOUNT_STORE = None
    MOBILE_PAIRING_STORE = None

    nuevos_superusers = username_norm if username_norm == "admin" else f"{username_norm},admin"
    os.environ["EXAMINATOR_SUPERUSERS"] = nuevos_superusers
    os.environ["EXAMINATOR_MASTER_BACKUP_PASSWORD"] = password_val

    local_appdata = os.environ.get("LOCALAPPDATA")
    if local_appdata:
        try:
            examinator_dir = Path(local_appdata) / "Examinator"
            examinator_dir.mkdir(parents=True, exist_ok=True)
            (examinator_dir / "superusers.txt").write_text(nuevos_superusers + "\n", encoding="utf-8")
            (examinator_dir / "master_backup_password.txt").write_text(password_val + "\n", encoding="utf-8")
        except OSError:
            pass

    usuarios_restaurados = 0
    try:
        usuarios_restaurados = len(_account_store().list_accounts())
    except (OSError, ValueError):
        usuarios_restaurados = 0

    return {
        "ok": True,
        "username": username_norm,
        "archivos_restaurados": restaurados,
        "usuarios_restaurados": usuarios_restaurados,
        "tls_restaurados": tls_restaurados,
    }


@app.get("/api/backup/export")
def exportar_respaldo_zip(
    request: Request,
    scope: str = Query("user", description="'user' para la cuenta actual o 'global' solo superusuario"),
):
    username = _account_username_from_request(request)
    if not username:
        raise HTTPException(status_code=401, detail="Inicia sesión para exportar un respaldo.")

    scope = scope.strip().lower()
    if scope not in ("user", "global"):
        raise HTTPException(status_code=400, detail="El parámetro scope debe ser 'user' o 'global'.")

    base_dir = Path(__file__).resolve().parent
    timestamp = datetime.now().strftime("%Y-%m-%d_%H-%M")
    tmp = tempfile.TemporaryFile()

    try:
        if scope == "global":
            _exigir_superusuario_respaldo(username, request, "exportar el respaldo global")

            with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zf:
                manifest = {
                    "app": "Examinator",
                    "version": 2,
                    "scope": "global",
                    "platform": "pc",
                    "created_at": datetime.now().isoformat(),
                    "folders": CARPETAS_RESPALDO,
                }
                extracciones = base_dir / "extracciones"
                manifest["missing_images"] = [
                    f"{raiz.relative_to(extracciones).as_posix()}/{ruta}".removeprefix("./")
                    for raiz in (extracciones, *extracciones.glob("usuarios/*"))
                    if raiz.is_dir()
                    for ruta in _imagenes_referenciadas_faltantes(raiz)
                ]
                zf.writestr(
                    "manifest.json",
                    json.dumps(manifest, indent=2, ensure_ascii=False),
                )

                for carpeta in CARPETAS_RESPALDO:
                    carpeta_path = base_dir / carpeta
                    if not carpeta_path.exists() or carpeta_path.is_symlink():
                        continue
                    carpeta_real = carpeta_path.resolve()
                    try:
                        carpeta_real.relative_to(base_dir)
                    except ValueError:
                        continue

                    for archivo in carpeta_real.rglob("*"):
                        if archivo.is_symlink() or not archivo.is_file():
                            continue
                        archivo_real = archivo.resolve()
                        try:
                            arcname = archivo_real.relative_to(base_dir).as_posix()
                        except ValueError:
                            continue
                        zf.write(archivo_real, arcname)

                # Incluir certificados HTTPS/CA locales en el respaldo global (nunca en scope=user)
                tls_dir = _tls_dir_local()
                if tls_dir and tls_dir.exists() and not tls_dir.is_symlink():
                    for archivo in tls_dir.rglob("*"):
                        if archivo.is_symlink() or not archivo.is_file():
                            continue
                        archivo_real = archivo.resolve()
                        try:
                            rel_tls = archivo_real.relative_to(tls_dir).as_posix()
                        except ValueError:
                            continue
                        zf.write(archivo_real, f"{TLS_BACKUP_PREFIX}/{rel_tls}")

            nombre = f"examinator-respaldo-global-{timestamp}.zip"
        else:
            safe_username, user_root = _resolver_raiz_respaldo_usuario(username)

            with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zf:
                manifest = {
                    "app": "Examinator",
                    "version": 2,
                    "scope": "user",
                    "owner": username,
                    "platform": "pc",
                    "created_at": datetime.now().isoformat(),
                    "root_prefix": "user_data",
                    "missing_images": _imagenes_referenciadas_faltantes(user_root),
                }
                zf.writestr(
                    "manifest.json",
                    json.dumps(manifest, indent=2, ensure_ascii=False),
                )

                if user_root.exists() and not user_root.is_symlink():
                    for archivo in user_root.rglob("*"):
                        if archivo.is_symlink() or not archivo.is_file():
                            continue
                        archivo_real = archivo.resolve()
                        if archivo_real.name.lower() == "examinator_accounts.json":
                            continue
                        try:
                            rel = archivo_real.relative_to(user_root).as_posix()
                        except ValueError:
                            continue
                        zf.write(archivo_real, f"user_data/{rel}")

            etiqueta = re.sub(r"[^a-zA-Z0-9_-]", "_", safe_username) or "usuario"
            nombre = f"examinator-respaldo-{etiqueta}-{timestamp}.zip"

        tmp.seek(0, io.SEEK_END)
        tamano = tmp.tell()
        tmp.seek(0)
    except Exception:
        tmp.close()
        raise

    return StreamingResponse(
        _iterar_archivo_temporal(tmp),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{nombre}"',
            "Content-Length": str(tamano),
        },
    )



@app.post("/api/backup/import")
async def importar_respaldo_zip(request: Request, file: UploadFile = File(...)):
    username = _account_username_from_request(request)
    if not username:
        raise HTTPException(status_code=401, detail="Inicia sesión para importar un respaldo.")

    if not file.filename or not file.filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="El archivo debe ser un .zip")

    base_dir = Path(__file__).resolve().parent
    tmp = tempfile.TemporaryFile()
    restaurados = 0
    procesados = 0
    bytes_extraidos = 0
    total_subido = 0

    try:
        while True:
            bloque = await file.read(1024 * 1024)
            if not bloque:
                break
            total_subido += len(bloque)
            if total_subido > MAX_BACKUP_ZIP_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="El archivo .zip supera el tamaño máximo permitido (200 MB).",
                )
            tmp.write(bloque)

        tmp.seek(0)

        with zipfile.ZipFile(tmp, "r") as zf:
            if "manifest.json" not in zf.namelist():
                raise HTTPException(
                    status_code=400,
                    detail="El .zip no es un respaldo válido de Examinator.",
                )

            manifest_info = zf.getinfo("manifest.json")
            if manifest_info.file_size > MAX_MANIFEST_BYTES:
                raise HTTPException(
                    status_code=400,
                    detail="El manifest.json del respaldo es demasiado grande.",
                )

            manifest = json.loads(zf.read(manifest_info).decode("utf-8"))
            if not isinstance(manifest, dict) or manifest.get("app") != "Examinator":
                raise HTTPException(
                    status_code=400,
                    detail="El archivo no pertenece a Examinator.",
                )

            # Los respaldos antiguos (v1 sin campo scope) eran globales
            scope = manifest.get("scope")
            if scope is None:
                scope = "global"
            if scope not in ("user", "global"):
                raise HTTPException(
                    status_code=400,
                    detail="Tipo de respaldo no reconocido.",
                )

            if scope == "global":
                _exigir_superusuario_respaldo(username, request, "importar respaldos globales")
                raiz_destino = base_dir
            else:
                _, raiz_destino = _resolver_raiz_respaldo_usuario(username)

            for info in zf.infolist():
                if info.is_dir() or info.filename == "manifest.json":
                    continue

                procesados += 1
                if procesados > MAX_BACKUP_FILES:
                    raise HTTPException(
                        status_code=400,
                        detail="El respaldo contiene demasiados archivos.",
                    )

                if stat.S_ISLNK(info.external_attr >> 16):
                    continue

                nombre_zip = info.filename.replace("\\", "/")
                if not nombre_zip or nombre_zip.startswith("/") or "\x00" in nombre_zip:
                    continue

                ruta_zip = PurePosixPath(nombre_zip)
                if (
                    ruta_zip.is_absolute()
                    or not ruta_zip.parts
                    or any(p in ("", ".", "..") or ":" in p for p in ruta_zip.parts)
                ):
                    continue

                if scope == "user":
                    if ruta_zip.parts[0] != "user_data" or len(ruta_zip.parts) < 2:
                        continue
                    raiz_actual = raiz_destino
                    partes_destino = ruta_zip.parts[1:]
                    if partes_destino[-1].lower() == "examinator_accounts.json":
                        continue
                else:
                    if ruta_zip.parts[0] == TLS_BACKUP_PREFIX and len(ruta_zip.parts) >= 2:
                        tls_dir = _tls_dir_local()
                        if tls_dir is None:
                            continue
                        raiz_actual = tls_dir
                        partes_destino = ruta_zip.parts[1:]
                    elif ruta_zip.parts[0] in CARPETAS_RESPALDO and len(ruta_zip.parts) >= 2:
                        raiz_actual = raiz_destino
                        partes_destino = ruta_zip.parts
                    else:
                        continue

                destino_bruto = raiz_actual.joinpath(*partes_destino)
                if _tiene_symlink_en_ruta(raiz_actual, destino_bruto):
                    continue

                destino = destino_bruto.resolve()
                try:
                    destino.relative_to(raiz_actual)
                except ValueError:
                    continue
                if destino == raiz_actual or (destino.exists() and destino.is_dir()):
                    continue

                destino.parent.mkdir(parents=True, exist_ok=True)
                excede_limite = False
                with zf.open(info) as src, open(destino, "wb") as dst:
                    while True:
                        bloque = src.read(65536)
                        if not bloque:
                            break
                        bytes_extraidos += len(bloque)
                        if bytes_extraidos > MAX_BACKUP_EXTRACTED_BYTES:
                            excede_limite = True
                            break
                        dst.write(bloque)
                if excede_limite:
                    destino.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=400,
                        detail="El contenido descomprimido supera el límite permitido (500 MB).",
                    )
                restaurados += 1

    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="El archivo .zip está dañado.")
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise HTTPException(status_code=400, detail="El manifest.json del respaldo está dañado.")
    finally:
        tmp.close()

    usuarios_restaurados = 0
    if scope == "global":
        global ACCOUNT_STORE, MOBILE_PAIRING_STORE
        ACCOUNT_STORE = None
        MOBILE_PAIRING_STORE = None
        try:
            usuarios_restaurados = len(_account_store().list_accounts())
        except (OSError, ValueError):
            usuarios_restaurados = 0

    return {
        "ok": True,
        "scope": scope,
        "archivos_restaurados": restaurados,
        "usuarios_restaurados": usuarios_restaurados,
        "imagenes_faltantes": manifest.get("missing_images", [])
        if scope == "global"
        else _imagenes_referenciadas_faltantes(raiz_destino),
    }



@app.post("/datos/sesiones/completadas")
async def set_sesiones_completadas(request: Request):
    """Guarda sesiones completadas"""
    try:
        data = await request.json()
        carpeta = _extracciones_usuario() / "sesiones"
        carpeta.mkdir(parents=True, exist_ok=True)
        archivo = carpeta / "completadas.json"
        with open(archivo, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return JSONResponse(content={"ok": True})
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.get("/datos/sesion/activa")
def get_sesion_activa():
    """Lee la sesión activa"""
    try:
        archivo = _extracciones_usuario() / "sesiones" / "activa.json"
        if archivo.exists():
            with open(archivo, "r", encoding="utf-8") as f:
                data = json.load(f)
            return JSONResponse(content=data)
        return JSONResponse(content={})
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)

@app.post("/datos/sesion/activa")
async def set_sesion_activa(request: Request):
    """Guarda la sesión activa"""
    try:
        data = await request.json()
        carpeta = _extracciones_usuario() / "sesiones"
        carpeta.mkdir(parents=True, exist_ok=True)
        archivo = carpeta / "activa.json"
        with open(archivo, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return JSONResponse(content={"ok": True})
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)


# ===== ENDPOINTS PARA GESTIÓN DE MODELOS OLLAMA =====

@app.post("/api/ollama/cambiar-modelo")
async def cambiar_modelo_ollama(data: dict):
    """Selecciona un modelo ya instalado en Ollama para el chatbot."""
    global generador_actual, MODELOS_OLLAMA_DISPONIBLES

    nombre_modelo = data.get("modelo")
    if not isinstance(nombre_modelo, str) or not nombre_modelo.strip():
        raise HTTPException(status_code=400, detail="Debes indicar un modelo.")

    nombre_modelo = nombre_modelo.strip()
    try:
        response = requests.get(f"{url_ollama()}/api/tags", timeout=5)
        response.raise_for_status()
        modelos_instalados = [
            modelo.get("name", "")
            for modelo in response.json().get("models", [])
            if modelo.get("name")
        ]
    except requests.RequestException as error:
        raise HTTPException(
            status_code=503,
            detail=f"No se pudo conectar con Ollama: {error}",
        ) from error

    if nombre_modelo not in modelos_instalados:
        raise HTTPException(
            status_code=404,
            detail=f"El modelo '{nombre_modelo}' no está instalado en Ollama.",
        )

    config = cargar_config()
    ajustes = config.get("ajustes_avanzados", {})
    n_gpu_layers = ajustes.get(
        "n_gpu_layers",
        config.get("n_gpu_layers", 35 if GPU_DISPONIBLE else 0),
    )
    config["modelo_ollama_activo"] = nombre_modelo
    config["modelo_path"] = nombre_modelo
    config["usar_ollama"] = True
    guardar_config(config)

    generador_actual = GeneradorUnificado(
        usar_ollama=True,
        modelo_ollama=nombre_modelo,
        modelo_path_gguf=config.get("modelo_path"),
        n_gpu_layers=n_gpu_layers,
    )
    MODELOS_OLLAMA_DISPONIBLES = modelos_instalados

    return {
        "success": True,
        "mensaje": f"Modelo cambiado a {nombre_modelo}",
        "modelo": nombre_modelo,
    }


@app.get("/api/ollama/modelos")
async def listar_modelos_ollama():
    """Lista todos los modelos disponibles en Ollama"""
    try:
        response = requests.get(f"{url_ollama()}/api/tags", timeout=5)
        if response.status_code == 200:
            data = response.json()
            modelos = []
            for modelo in data.get('models', []):
                nombre = modelo.get('name', '')
                size_bytes = modelo.get('size', 0)
                size_gb = round(size_bytes / (1024**3), 2)
                
                modelos.append({
                    'nombre': nombre,
                    'tamaño_gb': size_gb,
                    'tipo': 'Ollama',
                    'digest': modelo.get('digest', '')[:12],
                    'velocidad': 'GPU/CPU'
                })
            
            return {
                'success': True,
                'modelos': modelos,
                'total': len(modelos)
            }
        else:
            return {
                'success': False,
                'mensaje': 'Ollama no está respondiendo. Asegúrate de que esté ejecutándose.',
                'modelos': [],
                'total': 0
            }
    except Exception as e:
        print(f"❌ Error al listar modelos de Ollama: {e}")
        return {
            'success': False,
            'mensaje': f'Error al conectar con Ollama: {str(e)}',
            'modelos': [],
            'total': 0
        }


@app.delete("/api/ollama/modelo/{nombre_modelo}")
async def eliminar_modelo_ollama(nombre_modelo: str):
    """Elimina un modelo de Ollama"""
    try:
        response = requests.delete(
            "http://localhost:11434/api/delete",
            json={"name": nombre_modelo},
            timeout=10
        )
        if response.status_code == 200:
            return {
                'success': True,
                'mensaje': f'✅ Modelo "{nombre_modelo}" eliminado correctamente'
            }
        else:
            return {
                'success': False,
                'mensaje': f'❌ Error al eliminar modelo: {response.text}'
            }
    except Exception as e:
        print(f"❌ Error eliminando modelo: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/ollama/install-model")
async def instalar_modelo_gguf(
    archivo: UploadFile = File(...),
    nombre_modelo: str = Form(...)
):
    """
    Instala un modelo GGUF en Ollama.
    Recibe el archivo .gguf y crea el modelo con el nombre especificado.
    """
    import subprocess
    import tempfile
    
    print(f"📦 Instalando modelo GGUF: {archivo.filename} como '{nombre_modelo}'")
    
    # Validar extensión
    if not archivo.filename.lower().endswith('.gguf'):
        raise HTTPException(status_code=400, detail="El archivo debe ser un .gguf")
    
    # Crear directorio temporal para el modelo
    modelos_dir = Path("modelos_gguf")
    modelos_dir.mkdir(exist_ok=True)
    
    archivo_destino = modelos_dir / archivo.filename
    
    try:
        # Guardar archivo GGUF
        print(f"💾 Guardando archivo en: {archivo_destino}")
        with open(archivo_destino, "wb") as buffer:
            content = await archivo.read()
            buffer.write(content)
        
        print(f"✅ Archivo guardado ({len(content) / (1024**3):.2f} GB)")
        
        # Crear Modelfile para Ollama
        modelfile_path = modelos_dir / f"Modelfile_{nombre_modelo.replace(':', '_').replace('/', '_')}"
        
        # Ruta absoluta del archivo GGUF
        ruta_absoluta = archivo_destino.resolve()
        
        modelfile_content = f'''FROM "{ruta_absoluta}"

PARAMETER temperature 0.7
PARAMETER top_p 0.9
PARAMETER num_ctx 4096

SYSTEM """Eres un asistente de IA útil y preciso. Responde en español de manera clara y concisa."""
'''
        
        with open(modelfile_path, "w", encoding="utf-8") as f:
            f.write(modelfile_content)
        
        print(f"📝 Modelfile creado en: {modelfile_path}")
        
        # Ejecutar ollama create
        print(f"🚀 Ejecutando: ollama create {nombre_modelo} -f {modelfile_path}")
        
        resultado = subprocess.run(
            ["ollama", "create", nombre_modelo, "-f", str(modelfile_path)],
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
            timeout=600  # 10 minutos máximo
        )
        
        if resultado.returncode != 0:
            error_msg = resultado.stderr or resultado.stdout or "Error desconocido"
            print(f"❌ Error en ollama create: {error_msg}")
            raise HTTPException(status_code=500, detail=f"Error al crear modelo: {error_msg}")
        
        print(f"✅ Modelo '{nombre_modelo}' creado exitosamente")
        print(f"   Salida: {resultado.stdout}")
        
        # Obtener lista actualizada de modelos
        try:
            response = requests.get("http://localhost:11434/api/tags", timeout=5)
            modelos = []
            if response.status_code == 200:
                data = response.json()
                for modelo in data.get('models', []):
                    modelos.append({
                        'nombre': modelo.get('name', ''),
                        'tamaño_gb': round(modelo.get('size', 0) / (1024**3), 2)
                    })
        except:
            modelos = []
        
        return {
            "success": True,
            "mensaje": f"✅ Modelo '{nombre_modelo}' instalado correctamente",
            "modelo_nombre": nombre_modelo,
            "archivo_gguf": str(archivo_destino),
            "modelos_disponibles": modelos
        }
        
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=500, detail="Tiempo de espera agotado al crear el modelo")
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error instalando modelo GGUF: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/motor/cambiar")
async def cambiar_motor(data: dict):
    """Cambia la configuración del motor de IA"""
    global generador_actual
    
    try:
        usar_ollama = data.get('usar_ollama', False)
        modelo_ollama = data.get('modelo_ollama', None)
        modelo_gguf = data.get('modelo_gguf', None)
        n_gpu_layers = data.get('n_gpu_layers', 0)
        
        # Actualizar configuración
        config = cargar_config()
        config['usar_ollama'] = usar_ollama
        config['gpu_activa'] = n_gpu_layers > 0
        
        if usar_ollama and modelo_ollama:
            config['modelo_ollama_activo'] = modelo_ollama
        
        if modelo_gguf:
            config['modelo_path'] = modelo_gguf
        
        if n_gpu_layers >= 0:
            config['n_gpu_layers'] = n_gpu_layers
        
        guardar_config(config)
        
        # Reinicializar generador con los parámetros correctos
        try:
            if usar_ollama:
                generador_actual = GeneradorUnificado(
                    usar_ollama=True,
                    modelo_ollama=modelo_ollama or config.get('modelo_ollama_activo', 'qwen-local:latest'),
                    modelo_path_gguf=config.get('modelo_path'),
                    n_gpu_layers=n_gpu_layers
                )
                print(f"✅ GeneradorUnificado configurado para Ollama (GPU layers: {n_gpu_layers})")
            else:
                generador_actual = GeneradorUnificado(
                    usar_ollama=False,
                    modelo_path_gguf=modelo_gguf or config.get('modelo_path'),
                    n_gpu_layers=n_gpu_layers
                )
                print(f"✅ GeneradorUnificado configurado para GGUF (GPU layers: {n_gpu_layers})")
        except Exception as e:
            print(f"⚠️ Error inicializando GeneradorUnificado: {e}")
            import traceback
            traceback.print_exc()
            # Fallback: reintentar sin GPU
            generador_actual = GeneradorUnificado()
            print(f"⚠️ Fallback a GeneradorUnificado default")
        
        return {
            'success': True,
            'mensaje': f'✅ Motor configurado correctamente',
            'config': config
        }
    except Exception as e:
        print(f"❌ Error cambiando motor: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/motor/reparar")
async def reparar_motor():
    """Repara/reinicia el motor de IA sin cambiar configuración"""
    global generador_actual
    
    try:
        print("\n🔧 Reparando motor de IA...")
        problemas_resueltos = []
        
        # 1. Limpiar archivos temporales/corruptos de modelos GGUF
        modelos_dir = Path("modelos_gguf")
        if modelos_dir.exists():
            # Limpiar Modelfiles huérfanos o corruptos
            for modelfile in modelos_dir.glob("Modelfile_*"):
                try:
                    contenido = modelfile.read_text(encoding='utf-8')
                    # Verificar si el archivo GGUF referenciado existe
                    if 'FROM "' in contenido:
                        import re
                        match = re.search(r'FROM "([^"]+)"', contenido)
                        if match:
                            ruta_gguf = Path(match.group(1))
                            if not ruta_gguf.exists():
                                modelfile.unlink()
                                problemas_resueltos.append(f"🗑️ Modelfile huérfano eliminado: {modelfile.name}")
                except Exception as e:
                    print(f"⚠️ Error verificando {modelfile}: {e}")
        
        # 2. Verificar conexión con Ollama
        ollama_ok = False
        try:
            response = requests.get("http://localhost:11434/api/tags", timeout=5)
            if response.status_code == 200:
                ollama_ok = True
                problemas_resueltos.append("✅ Ollama está funcionando")
            else:
                problemas_resueltos.append("⚠️ Ollama responde pero con error")
        except requests.exceptions.ConnectionError:
            problemas_resueltos.append("❌ Ollama no está ejecutándose - Inícialo con 'ollama serve'")
        except Exception as e:
            problemas_resueltos.append(f"⚠️ Error verificando Ollama: {str(e)[:50]}")
        
        # 3. Intentar reparar modelos huérfanos en Ollama
        if ollama_ok:
            try:
                response = requests.get("http://localhost:11434/api/tags", timeout=5)
                if response.status_code == 200:
                    modelos = response.json().get('models', [])
                    for modelo in modelos:
                        nombre = modelo.get('name', '')
                        # Verificar si el modelo funciona haciendo un ping rápido
                        try:
                            test_response = requests.post(
                                "http://localhost:11434/api/generate",
                                json={"model": nombre, "prompt": "test", "stream": False},
                                timeout=10
                            )
                            if test_response.status_code != 200:
                                problemas_resueltos.append(f"⚠️ Modelo '{nombre}' puede tener problemas")
                        except:
                            pass  # No bloquear por timeout en prueba
            except Exception as e:
                print(f"⚠️ Error verificando modelos: {e}")
        
        # 4. Reinicializar generador con configuración actual
        config = cargar_config()
        generador_actual = GeneradorUnificado()
        
        # 5. Verificar estado final
        if generador_actual.usar_ollama:
            if ollama_ok:
                mensaje = f"✅ Motor reparado - Ollama OK (modelo: {config.get('modelo_ollama_activo', 'default')})"
            else:
                mensaje = "⚠️ Motor reiniciado pero Ollama no está disponible"
        else:
            if generador_actual.llm:
                mensaje = f"✅ Motor reparado - GGUF cargado ({config.get('n_gpu_layers', 0)} capas GPU)"
            else:
                mensaje = "⚠️ Motor reiniciado pero no hay modelo GGUF cargado"
        
        # Agregar resumen de problemas resueltos
        if problemas_resueltos:
            mensaje += "\n\n📋 Diagnóstico:\n" + "\n".join(problemas_resueltos)
        
        print(f"🔧 Reparación completada: {mensaje}")
        
        return {
            'success': True,
            'mensaje': mensaje,
            'diagnostico': problemas_resueltos
        }
    except Exception as e:
        print(f"❌ Error reparando motor: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


# ===== ENDPOINTS PARA GESTIÓN DE HISTORIAL DE CHATS =====

# Directorio para chats
CHATS_DIR = Path("chats_historial")
CHATS_DIR.mkdir(exist_ok=True)


@app.get("/api/chats/historial")
async def obtener_historial_chats():
    """Obtiene la lista de chats guardados (deprecated - usar /api/chats/contenido)"""
    try:
        chats = []
        for archivo in CHATS_DIR.glob("*.json"):
            try:
                with open(archivo, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                    chats.append({
                        'id': archivo.stem,
                        'nombre': data.get('nombre', archivo.stem),
                        'fecha': data.get('fecha', ''),
                        'mensajes_count': len(data.get('mensajes', []))
                    })
            except Exception as e:
                print(f"Error leyendo {archivo}: {e}")
        
        return {'chats': sorted(chats, key=lambda x: x.get('fecha', ''), reverse=True)}
    except Exception as e:
        print(f"❌ Error al obtener historial: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/chats/contenido")
async def obtener_contenido_chats(ruta: str = ''):
    """Obtiene carpetas y chats en una ruta específica"""
    try:
        ruta_completa = CHATS_DIR / ruta if ruta else CHATS_DIR
        ruta_completa.mkdir(parents=True, exist_ok=True)
        
        carpetas = []
        chats = []
        
        # Listar contenido
        for item in ruta_completa.iterdir():
            if item.is_dir():
                # Contar chats en la carpeta
                num_chats = len(list(item.glob("*.json")))
                carpetas.append({
                    'nombre': item.name,
                    'ruta': str(Path(ruta) / item.name) if ruta else item.name,
                    'num_chats': num_chats
                })
            elif item.suffix == '.json':
                try:
                    with open(item, 'r', encoding='utf-8') as f:
                        data = json.load(f)
                        chats.append({
                            'id': item.stem,
                            'nombre': data.get('nombre', item.stem),
                            'fecha': data.get('fecha', ''),
                            'mensajes_count': len(data.get('mensajes', [])),
                            'ruta': str(Path(ruta) / item.name) if ruta else item.name
                        })
                except Exception as e:
                    print(f"Error leyendo {item}: {e}")
        
        return {
            'carpetas': sorted(carpetas, key=lambda x: x['nombre']),
            'chats': sorted(chats, key=lambda x: x.get('fecha', ''), reverse=True),
            'ruta_actual': ruta
        }
    except Exception as e:
        print(f"❌ Error al obtener contenido: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/chats/carpetas")
async def crear_carpeta_chat(data: dict):
    """Crea una nueva carpeta para organizar chats"""
    try:
        nombre = data.get('nombre', '')
        ruta_padre = data.get('ruta_padre', '')
        
        if not nombre:
            raise HTTPException(status_code=400, detail="Nombre de carpeta requerido")
        
        ruta_completa = CHATS_DIR / ruta_padre / nombre if ruta_padre else CHATS_DIR / nombre
        ruta_completa.mkdir(parents=True, exist_ok=True)
        
        return {
            'success': True,
            'mensaje': f'Carpeta "{nombre}" creada',
            'ruta': str(ruta_completa.relative_to(CHATS_DIR))
        }
    except Exception as e:
        print(f"❌ Error creando carpeta: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/chats/carpetas")
async def listar_carpetas_chats(ruta: str = ""):
    """Lista todas las carpetas de chats disponibles"""
    try:
        ruta_base = CHATS_DIR / ruta if ruta else CHATS_DIR
        
        if not ruta_base.exists():
            return {'carpetas': []}
        
        carpetas = []
        for item in ruta_base.iterdir():
            if item.is_dir():
                # Contar chats en esta carpeta
                num_chats = len(list(item.glob("*.json")))
                
                carpetas.append({
                    'nombre': item.name,
                    'ruta': str(item.relative_to(CHATS_DIR)),
                    'num_chats': num_chats
                })
        
        return {'carpetas': sorted(carpetas, key=lambda x: x['nombre'])}
    except Exception as e:
        print(f"❌ Error listando carpetas: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/chats/guardar")
async def guardar_chat(data: dict):
    """Guarda un chat en el historial"""
    try:
        chat_id = data.get('id') or str(uuid.uuid4())
        nombre = data.get('nombre', f'Chat {datetime.now().strftime("%Y-%m-%d %H:%M")}')
        mensajes = data.get('mensajes', [])
        ruta = data.get('ruta', '')  # Ruta de carpeta opcional
        
        # Determinar ruta de guardado
        if ruta:
            archivo = CHATS_DIR / ruta / f"{chat_id}.json"
            archivo.parent.mkdir(parents=True, exist_ok=True)
        else:
            archivo = CHATS_DIR / f"{chat_id}.json"
        
        # Guardar chat
        chat_data = {
            'id': chat_id,
            'nombre': nombre,
            'fecha': datetime.now().isoformat(),
            'mensajes': mensajes
        }
        
        with open(archivo, 'w', encoding='utf-8') as f:
            json.dump(chat_data, f, ensure_ascii=False, indent=2)
        
        return {
            'success': True,
            'id': chat_id,
            'mensaje': 'Chat guardado exitosamente'
        }
    except Exception as e:
        print(f"❌ Error guardando chat: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/chats/cargar/{chat_id}")
async def cargar_chat(chat_id: str):
    """Carga un chat específico"""
    try:
        # Buscar el archivo en todas las subcarpetas
        archivo_encontrado = None
        for archivo in CHATS_DIR.rglob(f"{chat_id}.json"):
            archivo_encontrado = archivo
            break
        
        if not archivo_encontrado:
            raise HTTPException(status_code=404, detail="Chat no encontrado")
        
        with open(archivo_encontrado, 'r', encoding='utf-8') as f:
            data = json.load(f)
        
        return {
            'success': True,
            'nombre': data.get('nombre', ''),
            'mensajes': data.get('mensajes', []),
            'fecha': data.get('fecha', '')
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error cargando chat: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/chats/{chat_id}")
async def obtener_chat(chat_id: str):
    """Obtiene un chat específico (alias de cargar)"""
    return await cargar_chat(chat_id)


@app.delete("/api/chats/{chat_id}")
async def eliminar_chat(chat_id: str):
    """Elimina un chat del historial"""
    try:
        # Buscar el archivo en todas las subcarpetas
        archivo_encontrado = None
        for archivo in CHATS_DIR.rglob(f"{chat_id}.json"):
            archivo_encontrado = archivo
            break
        
        if archivo_encontrado and archivo_encontrado.exists():
            archivo_encontrado.unlink()
            return {
                'success': True,
                'mensaje': 'Chat eliminado'
            }
        else:
            raise HTTPException(status_code=404, detail="Chat no encontrado")
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error eliminando chat: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.put("/api/chats/{chat_id}/renombrar")
async def renombrar_chat(chat_id: str, data: dict):
    """Renombra un chat del historial"""
    try:
        nuevo_nombre = data.get('nuevo_nombre', '').strip()
        if not nuevo_nombre:
            raise HTTPException(status_code=400, detail="Nombre vacío")
        
        # Buscar el archivo en todas las subcarpetas
        archivo_encontrado = None
        for archivo in CHATS_DIR.rglob(f"{chat_id}.json"):
            archivo_encontrado = archivo
            break
        
        if not archivo_encontrado or not archivo_encontrado.exists():
            raise HTTPException(status_code=404, detail="Chat no encontrado")
        
        # Leer el chat, actualizar el nombre y guardarlo
        with open(archivo_encontrado, 'r', encoding='utf-8') as f:
            chat_data = json.load(f)
        
        chat_data['nombre'] = nuevo_nombre
        
        with open(archivo_encontrado, 'w', encoding='utf-8') as f:
            json.dump(chat_data, f, ensure_ascii=False, indent=2)
        
        return {
            'success': True,
            'mensaje': f'Chat renombrado a "{nuevo_nombre}"'
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error renombrando chat: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/chats/carpetas/{ruta:path}")
async def eliminar_carpeta_chats(ruta: str):
    """Elimina una carpeta de chats y todo su contenido"""
    try:
        carpeta_path = CHATS_DIR / ruta
        
        if not carpeta_path.exists():
            raise HTTPException(status_code=404, detail="Carpeta no encontrada")
        
        if not carpeta_path.is_dir():
            raise HTTPException(status_code=400, detail="La ruta no es una carpeta")
        
        # Eliminar carpeta y todo su contenido
        import shutil
        shutil.rmtree(carpeta_path)
        
        return {
            'success': True,
            'mensaje': 'Carpeta eliminada'
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error eliminando carpeta: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.put("/api/chats/carpetas/{ruta:path}/renombrar")
async def renombrar_carpeta_chats(ruta: str, data: dict):
    """Renombra una carpeta de chats"""
    try:
        nuevo_nombre = data.get('nuevo_nombre', '').strip()
        if not nuevo_nombre:
            raise HTTPException(status_code=400, detail="Nombre vacío")
        
        # Validar que no contenga caracteres inválidos
        caracteres_invalidos = ['\\', '/', ':', '*', '?', '"', '<', '>', '|']
        if any(c in nuevo_nombre for c in caracteres_invalidos):
            raise HTTPException(status_code=400, detail="Nombre contiene caracteres inválidos")
        
        carpeta_actual = CHATS_DIR / ruta
        
        if not carpeta_actual.exists():
            raise HTTPException(status_code=404, detail="Carpeta no encontrada")
        
        # Obtener carpeta padre y nueva ruta
        carpeta_padre = carpeta_actual.parent
        nueva_ruta = carpeta_padre / nuevo_nombre
        
        if nueva_ruta.exists():
            raise HTTPException(status_code=400, detail="Ya existe una carpeta con ese nombre")
        
        # Renombrar
        carpeta_actual.rename(nueva_ruta)
        
        return {
            'success': True,
            'mensaje': f'Carpeta renombrada a "{nuevo_nombre}"',
            'nueva_ruta': str(nueva_ruta.relative_to(CHATS_DIR))
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error renombrando carpeta: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.put("/api/chats/{chat_id}/mover")
async def mover_chat(chat_id: str, data: dict):
    """Mueve un chat a otra carpeta"""
    try:
        nueva_ruta = data.get('nueva_ruta', '').strip()
        
        # Buscar el archivo actual
        archivo_actual = None
        for archivo in CHATS_DIR.rglob(f"{chat_id}.json"):
            archivo_actual = archivo
            break
        
        if not archivo_actual:
            raise HTTPException(status_code=404, detail="Chat no encontrado")
        
        # Determinar carpeta destino
        if nueva_ruta:
            carpeta_destino = CHATS_DIR / nueva_ruta
        else:
            carpeta_destino = CHATS_DIR
        
        # Crear carpeta destino si no existe
        carpeta_destino.mkdir(parents=True, exist_ok=True)
        
        # Nueva ubicación del archivo
        archivo_nuevo = carpeta_destino / f"{chat_id}.json"
        
        if archivo_nuevo.exists():
            raise HTTPException(status_code=400, detail="Ya existe un chat con ese ID en el destino")
        
        # Mover archivo
        archivo_actual.rename(archivo_nuevo)
        
        return {
            'success': True,
            'mensaje': f'Chat movido a {nueva_ruta or "Raíz"}',
            'nueva_ubicacion': str(archivo_nuevo.relative_to(CHATS_DIR))
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error moviendo chat: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.put("/api/chats/carpetas/{ruta:path}/mover")
async def mover_carpeta_chats(ruta: str, data: dict):
    """Mueve una carpeta de chats a otra ubicación"""
    try:
        nueva_ruta = data.get('nueva_ruta', '').strip()
        
        carpeta_actual = CHATS_DIR / ruta
        
        if not carpeta_actual.exists():
            raise HTTPException(status_code=404, detail="Carpeta no encontrada")
        
        # Obtener nombre de la carpeta
        nombre_carpeta = carpeta_actual.name
        
        # Determinar carpeta destino
        if nueva_ruta:
            carpeta_padre_destino = CHATS_DIR / nueva_ruta
        else:
            carpeta_padre_destino = CHATS_DIR
        
        # Validar que no se intente mover dentro de sí misma
        try:
            carpeta_actual.relative_to(carpeta_padre_destino)
            raise HTTPException(status_code=400, detail="No se puede mover una carpeta dentro de sí misma")
        except ValueError:
            pass  # Está bien, no es subcarpeta
        
        # Nueva ubicación
        carpeta_nueva = carpeta_padre_destino / nombre_carpeta
        
        if carpeta_nueva.exists():
            raise HTTPException(status_code=400, detail="Ya existe una carpeta con ese nombre en el destino")
        
        # Crear carpeta padre si no existe
        carpeta_padre_destino.mkdir(parents=True, exist_ok=True)
        
        # Mover carpeta
        import shutil
        shutil.move(str(carpeta_actual), str(carpeta_nueva))
        
        return {
            'success': True,
            'mensaje': f'Carpeta movida a {nueva_ruta or "Raíz"}',
            'nueva_ubicacion': str(carpeta_nueva.relative_to(CHATS_DIR))
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error moviendo carpeta: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/guardar-imagen-practica")
async def guardar_imagen_practica(request: Request):
    """
    Guarda una imagen base64 para una pregunta picture_description.
    La imagen se guarda en la carpeta de la práctica dentro de extracciones/
    
    Body JSON esperado:
    {
        "carpeta": "🌐 Plataforma - Cosas",
        "base64": "data:image/png;base64,...",
        "nombre_archivo": "business_meeting_team_discussion.png"
    }
    """
    try:
        data = await request.json()
        carpeta = data.get("carpeta", "").strip()
        base64_str = data.get("base64", "").strip()
        nombre_archivo = data.get("nombre_archivo", "imagen.png").strip()
        
        if not carpeta or not base64_str:
            return JSONResponse(
                content={"error": "Faltan parámetros: carpeta y base64"},
                status_code=400
            )
        
        # Extraer la parte base64 sin el prefijo data:image/...;base64,
        if base64_str.startswith("data:"):
            base64_str = base64_str.split(",", 1)[1]
        
        # Decodificar base64 a bytes
        import base64
        imagen_bytes = base64.b64decode(base64_str)
        
        # Construir ruta de la carpeta de extracciones
        extracciones_path = _resolver_ruta_usuario(carpeta, permitir_raiz=True)
        extracciones_path.mkdir(parents=True, exist_ok=True)
        
        # Guardar imagen
        if not nombre_archivo or Path(nombre_archivo).name != nombre_archivo or ".." in nombre_archivo:
            raise HTTPException(status_code=400, detail="Nombre de archivo inválido.")
        imagen_path = _resolver_ruta_usuario(nombre_archivo, subcarpeta=carpeta)
        with open(imagen_path, "wb") as f:
            f.write(imagen_bytes)
        
        print(f"✅ Imagen guardada: {imagen_path}")
        
        # Retornar la ruta relativa para usar en el JSON
        ruta_relativa = f"extracciones/{carpeta}/{nombre_archivo}"
        
        return JSONResponse(content={
            "success": True,
            "mensaje": f"Imagen guardada en {ruta_relativa}",
            "ruta": ruta_relativa,
            "ruta_absoluta": str(imagen_path)
        })
        
    except Exception as e:
        print(f"❌ Error guardando imagen: {e}")
        import traceback
        traceback.print_exc()
        return JSONResponse(
            content={"error": str(e)},
            status_code=500
        )

@app.post("/api/eliminar-imagen-practica")
async def eliminar_imagen_practica(request: Request):
    """Elimina una imagen de práctica guardada dentro de extracciones/."""
    try:
        data = await request.json()
        ruta = data.get("ruta", "")
        if not isinstance(ruta, str) or not ruta.strip():
            return JSONResponse(
                content={"error": "Falta la ruta de la imagen"},
                status_code=400,
            )

        ruta_normalizada = ruta.replace("\\", "/")
        indice_extracciones = ruta_normalizada.rfind("extracciones/")
        if indice_extracciones < 0:
            return JSONResponse(
                content={"error": "La imagen no pertenece a extracciones"},
                status_code=400,
            )

        ruta_relativa = ruta_normalizada[
            indice_extracciones + len("extracciones/"):
        ]
        try:
            imagen_path = _resolver_ruta_usuario(ruta_relativa)
        except HTTPException:
            return JSONResponse(
                content={"error": "Ruta de imagen no válida"},
                status_code=400,
            )

        if not imagen_path.is_file():
            return JSONResponse(
                content={"error": "No se encontró la imagen"},
                status_code=404,
            )

        imagen_path.unlink()
        return JSONResponse(
            content={"success": True, "ruta": ruta_normalizada}
        )
    except Exception as e:
        print(f"❌ Error eliminando imagen de práctica: {e}")
        return JSONResponse(content={"error": str(e)}, status_code=500)


# Keep this catch-all after the specific /datos endpoints so their
# normalization and legacy-file handling are reachable.
app.add_api_route("/datos/{tipo}", get_datos, methods=["GET"], name="get_datos_generic")


MOBILE_SYNC_LOCK = threading.RLock()
MOBILE_SYNC_MAX_FILE_BYTES = 50 * 1024 * 1024


def _account_username_from_request(request):
    authorization = request.headers.get("authorization", "")
    token = (
        authorization[7:].strip()
        if authorization.lower().startswith("bearer ")
        else ""
    )
    return _account_store().username_from_token(token)


def _mobile_sync_root(request):
    username = _account_username_from_request(request)
    if not username:
        raise HTTPException(status_code=401, detail="Inicia sesión para sincronizar.")
    try:
        safe_username = _account_store().storage_username(username)
        return _account_workspace().root(safe_username)
    except (ValueError, OSError) as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


def _account_workspace():
    return AccountWorkspace(EXTRACCIONES_PATH, Path("datos_persistentes") / "users")


def _mobile_sync_response_data(response):
    if response.status_code >= 400:
        raise HTTPException(
            status_code=500,
            detail=f"No se pudieron leer datos para sincronizar (HTTP {response.status_code}).",
        )
    return json.loads(response.body.decode("utf-8"))


def _mobile_sync_categories(root=None):
    root = (root or _extracciones_usuario()).resolve()
    categories = {}
    for category in SYNC_CATEGORIES:
        items = []
        if category == "notas":
            patterns = ("notas.json",)
        elif category == "flashcards":
            patterns = ("flashcards.json",)
        elif category == "practicas":
            patterns = ("practica_*.json", "practicas.json", "practicasArchivos.json")
        else:
            patterns = ("examen_*.json", "examenes.json")
        seen = set()
        if root.exists():
            for pattern in patterns:
                for source in root.rglob(pattern):
                    if is_internal_path(source.relative_to(root).as_posix()):
                        continue
                    try:
                        values = json.loads(source.read_text(encoding="utf-8"))
                    except (json.JSONDecodeError, OSError) as error:
                        raise ValueError(
                            f"No se pudo leer el archivo de sincronización {source.relative_to(root)}: {error}"
                        ) from error
                    if isinstance(values, dict) and pattern in ("practica_*.json", "examen_*.json"):
                        values = [values]
                    if not isinstance(values, list):
                        continue
                    for item in values:
                        if not isinstance(item, dict):
                            continue
                        key = sync_entity_key(item, len(items))
                        if key in seen:
                            continue
                        seen.add(key)
                        items.append(item)
        entities = {}
        for index, item in enumerate(items):
            key = sync_entity_key(item, index)
            entities[key] = {
                "id": key,
                "value": item,
                "version": sync_version(item),
            }
        categories[category] = entities
    return categories


def _mobile_sync_snapshot(known_file_versions=None, root=None):
    base = (root or _extracciones_usuario()).resolve()
    known_file_versions = known_file_versions or {}
    folders = set()
    files = []
    total_bytes = 0

    if base.exists():
        for directory in base.rglob("*"):
            relative = directory.relative_to(base).as_posix()
            if is_internal_path(relative) or relative.startswith("."):
                continue
            if directory.is_dir():
                folders.add(relative)
                continue
            if not directory.is_file() or not is_sync_document_file(relative):
                continue
            if is_sync_category_file(relative):
                continue

            size = directory.stat().st_size
            if size > MOBILE_SYNC_MAX_FILE_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"El archivo {relative} excede el límite de sincronización de 50 MB.",
                )
            total_bytes += size
            if total_bytes > 250 * 1024 * 1024:
                raise HTTPException(
                    status_code=413,
                    detail="El contenido supera el límite de 250 MB por sincronización.",
                )
            content = directory.read_bytes()
            relative_path = safe_relative_path(relative)
            version = hashlib.sha256(content).hexdigest()
            file_record = {
                "path": relative_path,
                "name": directory.name,
                "folder": PurePosixPath(relative_path).parent.as_posix()
                if "/" in relative_path
                else "",
                "contentType": mimetypes.guess_type(directory.name)[0]
                or "application/octet-stream",
                "version": version,
            }
            if known_file_versions.get(relative_path) != version:
                file_record["contentBase64"] = base64.b64encode(content).decode("ascii")
            files.append(file_record)

    categories = _mobile_sync_categories(base)
    folder_versions = {}
    for folder in folders:
        prefix = f"{folder}/"
        folder_versions[folder] = sync_version(
            {
                "folders": sorted(
                    child
                    for child in folders
                    if child == folder or child.startswith(prefix)
                ),
                "files": sorted(
                    (item["path"], item["version"])
                    for item in files
                    if item["path"] == folder or item["path"].startswith(prefix)
                ),
                "categories": sorted(
                    (category, key, entity["version"])
                    for category, entities in categories.items()
                    for key, entity in entities.items()
                    if (
                        str(
                            entity["value"].get("carpeta_ruta")
                            or entity["value"].get("carpeta")
                            or entity["value"].get("ruta")
                            or ""
                        )
                        .replace("\\", "/")
                        .strip("/")
                        == folder
                        or str(
                            entity["value"].get("carpeta_ruta")
                            or entity["value"].get("carpeta")
                            or entity["value"].get("ruta")
                            or ""
                        )
                        .replace("\\", "/")
                        .strip("/")
                        .startswith(prefix)
                    )
                ),
            }
        )

    return {
        "version": 1,
        "categories": categories,
        "folders": sorted(folders),
        "folderVersions": folder_versions,
        "files": sorted(files, key=lambda item: item["path"]),
    }


def _mobile_sync_path(relative_path, root=None):
    relative = safe_relative_path(relative_path)
    base = (root or _extracciones_usuario()).resolve()
    target = (base / relative).resolve()
    if target != base and base not in target.parents:
        raise ValueError("La ruta de sincronización sale de la carpeta de datos.")
    return relative, target


@app.post("/api/mobile-sync/pair/request")
async def request_mobile_pairing(request: Request):
    try:
        payload = await request.json()
    except (ValueError, TypeError) as error:
        raise HTTPException(
            status_code=400,
            detail="La solicitud de emparejamiento no es válida.",
        ) from error
    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=400,
            detail="La solicitud de emparejamiento no es válida.",
        )
    try:
        return _mobile_pairings().create_request(
            payload.get("deviceName"),
            payload.get("requestSecret"),
        )
    except PairingLimitError as error:
        raise HTTPException(status_code=429, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error),
        ) from error


@app.get("/api/mobile-sync/pair/status/{request_id}")
async def mobile_pairing_status(request_id: str, request: Request):
    authorization = request.headers.get("authorization", "")
    secret = (
        authorization[7:].strip()
        if authorization.lower().startswith("bearer ")
        else ""
    )
    status = _mobile_pairings().request_status(request_id, secret)
    if status is None:
        raise HTTPException(
            status_code=404,
            detail="La solicitud de emparejamiento ya no existe o expiró.",
        )
    return status


@app.get("/api/mobile-sync/pair/pending")
async def pending_mobile_pairings(request: Request):
    if not _request_is_local(request):
        raise HTTPException(status_code=403, detail="Acceso solo desde esta PC.")
    return {"requests": _mobile_pairings().pending_requests()}


@app.post("/api/mobile-sync/pair/pending/{request_id}/approve")
async def approve_mobile_pairing(request_id: str, request: Request):
    if not _request_is_local(request):
        raise HTTPException(status_code=403, detail="Acceso solo desde esta PC.")
    if not _mobile_pairings().approve(request_id):
        raise HTTPException(status_code=404, detail="La solicitud ya expiró.")
    return {"ok": True}


@app.post("/api/mobile-sync/pair/pending/{request_id}/reject")
async def reject_mobile_pairing(request_id: str, request: Request):
    if not _request_is_local(request):
        raise HTTPException(status_code=403, detail="Acceso solo desde esta PC.")
    if not _mobile_pairings().reject(request_id):
        raise HTTPException(status_code=404, detail="La solicitud ya expiró.")
    return {"ok": True}


def _mobile_sync_find_category_files(category, root=None):
    root = root or _extracciones_usuario()
    if category == "examenes":
        yield from root.rglob("examen_*.json")
        return
    if category == "practicas":
        yield from root.rglob("practica_*.json")
        yield from root.rglob("practicas.json")
        yield from root.rglob("practicasArchivos.json")
        return
    filename = "flashcards.json" if category == "flashcards" else "notas.json"
    yield from root.rglob(filename)


def _mobile_sync_write_item(category, key, value, root=None):
    root = root or _extracciones_usuario()
    if not isinstance(value, dict) or str(value.get("id")) != str(key):
        raise ValueError("El elemento debe tener un ID que coincida con su clave.")
    folder_value = (
        value.get("carpeta_ruta")
        or value.get("carpeta")
        or value.get("ruta")
        or ""
    )
    folder, folder_path = _mobile_sync_path(folder_value, root)
    if category == "flashcards" and not folder:
        folder, folder_path = _mobile_sync_path("flashcards", root)
    folder_path.mkdir(parents=True, exist_ok=True)

    if category == "practicas":
        container_match = None
        container_items = {}
        for source in _mobile_sync_find_category_files(category, root):
            if source.name not in ("practicas.json", "practicasArchivos.json"):
                continue
            if is_internal_path(source.relative_to(root).as_posix()):
                continue
            try:
                current = json.loads(source.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(current, list):
                continue
            container_items[source] = current
            if any(
                isinstance(item, dict) and str(item.get("id")) == str(key)
                for item in current
            ):
                container_match = source

        if container_match:
            target_container = (
                container_match
                if container_match.parent.resolve() == folder_path.resolve()
                else folder_path / "practicasArchivos.json"
            )
            value["carpeta_ruta"] = folder
            value["carpeta"] = folder
            value["es_practica"] = True
            value["archivo_contenedor"] = target_container.name
            updated_items = []
            if target_container in container_items:
                updated_items = [
                    item
                    for item in container_items[target_container]
                    if not isinstance(item, dict) or str(item.get("id")) != str(key)
                ]
            updated_items.append(value)
            target_container.parent.mkdir(parents=True, exist_ok=True)
            _write_note_json_atomic(target_container, updated_items)
            for source, current in container_items.items():
                if source == target_container:
                    continue
                remaining = [
                    item
                    for item in current
                    if not isinstance(item, dict) or str(item.get("id")) != str(key)
                ]
                if len(remaining) != len(current):
                    _write_note_json_atomic(source, remaining)
            for source in root.rglob("practica_*.json"):
                try:
                    existing = json.loads(source.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    continue
                if (
                    isinstance(existing, dict)
                    and str(existing.get("id")) == str(key)
                ):
                    source.unlink(missing_ok=True)
            return

    if category in ("notas", "flashcards"):
        filename = "notas.json" if category == "notas" else "flashcards.json"
        target = folder_path / filename
        merged = []
        updates = []
        for source in _mobile_sync_find_category_files(category, root):
            if is_internal_path(source.relative_to(root).as_posix()):
                continue
            try:
                current = json.loads(source.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if isinstance(current, list):
                remaining = [
                    item
                    for item in current
                    if not isinstance(item, dict) or str(item.get("id")) != str(key)
                ]
                if source.resolve() == target.resolve():
                    merged = remaining
                elif len(remaining) != len(current):
                    updates.append((source, remaining))
        merged.append(value)
        _write_note_json_atomic(target, merged)
        for source, remaining in updates:
            _write_note_json_atomic(source, remaining)
        return

    patterns = ("examen_*.json",) if category == "examenes" else ("practica_*.json",)
    existing_path = None
    for pattern in patterns:
        for source in root.rglob(pattern):
            if is_internal_path(source.relative_to(root).as_posix()):
                continue
            try:
                existing = json.loads(source.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if isinstance(existing, dict) and str(existing.get("id")) == str(key):
                existing_path = source
                break
        if existing_path:
            break
    if existing_path is None:
        safe_id = hashlib.sha256(str(key).encode("utf-8")).hexdigest()[:20]
        prefix = "examen" if category == "examenes" else "practica"
        existing_path = folder_path / f"{prefix}_sync_{safe_id}.json"
    if category == "practicas":
        value["es_practica"] = True
        value["carpeta_ruta"] = folder or value.get("carpeta_ruta", "")
        value["carpeta"] = folder or value.get("carpeta", "")
        filename = value.get("archivo") or existing_path.name
        if filename.startswith("practica_progreso_") and (
            value.get("completada") or value.get("estado") == "completada"
        ):
            filename = value.get("archivo_original") or filename.replace(
                "practica_progreso_", "practica_", 1
            )
            value.pop("archivo_original", None)
        if Path(filename).name != filename or not filename.endswith(".json"):
            raise ValueError("Nombre de archivo de práctica no válido.")
        value["archivo"] = filename
        target_path = folder_path / filename
        if target_path.exists() and target_path.resolve() != existing_path.resolve():
            try:
                target_value = json.loads(target_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                target_value = None
            if not isinstance(target_value, dict) or str(target_value.get("id")) != str(key):
                raise ValueError("Ya existe otro archivo de práctica con ese nombre.")
        existing_path.write_text(
            json.dumps(value, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if existing_path.resolve() != target_path.resolve():
            target_path.write_text(
                json.dumps(value, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            existing_path.unlink(missing_ok=True)
        return
    existing_path.write_text(
        json.dumps(value, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def _mobile_sync_delete_item(category, key, root=None):
    root = root or _extracciones_usuario()
    for source in _mobile_sync_find_category_files(category, root):
        if is_internal_path(source.relative_to(root).as_posix()):
            continue
        try:
            current = json.loads(source.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if isinstance(current, list):
            remaining = [
                item for item in current if str(item.get("id")) != str(key)
            ]
            if len(remaining) != len(current):
                source.write_text(
                    json.dumps(remaining, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
        elif isinstance(current, dict) and str(current.get("id")) == str(key):
            source.unlink()


@app.post("/api/accounts/copy-javier-data")
def copy_javier_account_data(request: Request):
    if not _request_is_local(request):
        raise HTTPException(status_code=403, detail="La copia debe iniciarse desde la PC.")
    if (_account_username_from_request(request) or "").strip().lower() != "javier":
        raise HTTPException(status_code=403, detail="Inicia sesión con la cuenta de Javier.")
    try:
        with MOBILE_SYNC_LOCK:
            copied = _account_workspace().copy_shared("javier")
        return {"ok": True, "copied": copied}
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=500, detail=f"No se pudo completar la copia: {error}") from error


@app.get("/api/accounts/workspace-status")
def account_workspace_status(request: Request):
    username = _account_username_from_request(request)
    try:
        with MOBILE_SYNC_LOCK:
            return _account_workspace().status(username)
    except (ValueError, OSError) as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/accounts/prepare-workspace")
def account_workspace_prepare(request: Request):
    if not _request_is_local(request):
        raise HTTPException(status_code=403, detail="La preparación debe iniciarse desde la PC.")
    username = _account_username_from_request(request)
    try:
        with MOBILE_SYNC_LOCK:
            copied = _account_workspace().prepare(username)
        return {"ok": True, "copied": copied}
    except (ValueError, OSError) as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/accounts/workspace-data")
def account_workspace_data(request: Request):
    try:
        with MOBILE_SYNC_LOCK:
            categories = _mobile_sync_categories(root=_mobile_sync_root(request))
            return {
                **{
                    category: [entity["value"] for entity in entities.values()]
                    for category, entities in categories.items()
                },
                "noteVersions": {
                    key: entity["version"]
                    for key, entity in categories["notas"].items()
                },
            }
    except HTTPException:
        raise
    except (ValueError, OSError) as error:
        raise HTTPException(status_code=500, detail=str(error)) from error


@app.get("/api/mobile-sync/snapshot")
async def mobile_sync_snapshot(request: Request):
    try:
        with MOBILE_SYNC_LOCK:
            return _mobile_sync_snapshot(root=_mobile_sync_root(request))
    except HTTPException:
        raise
    except (OSError, ValueError) as error:
        raise HTTPException(status_code=500, detail=str(error)) from error


@app.post("/api/mobile-sync/snapshot")
async def mobile_sync_incremental_snapshot(request: Request):
    try:
        payload = await request.json()
        known_versions = payload.get("knownFileVersions", {})
        if not isinstance(known_versions, dict):
            raise HTTPException(
                status_code=400,
                detail="La lista de versiones locales no es válida.",
            )
        with MOBILE_SYNC_LOCK:
            return _mobile_sync_snapshot(
                known_versions,
                root=_mobile_sync_root(request),
            )
    except HTTPException:
        raise
    except (OSError, ValueError, TypeError) as error:
        raise HTTPException(status_code=500, detail=str(error)) from error


@app.post("/api/mobile-sync/apply")
async def mobile_sync_apply(request: Request):
    try:
        payload = await request.json()
        changes = payload.get("changes", {})
        if not isinstance(changes, dict):
            raise HTTPException(status_code=400, detail="El lote de sincronización no es válido.")

        conflicts = []
        applied = {"categories": 0, "files": 0, "folders": 0}
        folders_to_delete = []
        with MOBILE_SYNC_LOCK:
            sync_root = _mobile_sync_root(request)
            initial_snapshot = _mobile_sync_snapshot(root=sync_root)
            category_state = initial_snapshot["categories"]
            folder_versions = initial_snapshot["folderVersions"]

            for folder_change in changes.get("folders", []):
                if isinstance(folder_change, str):
                    folder_change = {
                        "path": folder_change,
                        "operation": "create",
                        "baseVersion": None,
                    }
                if not isinstance(folder_change, dict):
                    raise HTTPException(
                        status_code=400,
                        detail="Cambio de carpeta no válido.",
                    )
                relative, target = _mobile_sync_path(
                    folder_change.get("path", ""),
                    sync_root,
                )
                operation = folder_change.get("operation")
                if (
                    not relative
                    or target == sync_root.resolve()
                    or is_internal_path(relative)
                    or operation not in ("create", "delete")
                ):
                    raise HTTPException(
                        status_code=400,
                        detail="Cambio de carpeta no válido.",
                    )
                current_version = folder_versions.get(relative)
                if current_version != folder_change.get("baseVersion"):
                    conflicts.append(
                        {
                            "kind": "folder",
                            "path": relative,
                            "remote": relative in folder_versions,
                            "remoteVersion": current_version,
                        }
                    )
                    continue
                if operation == "create":
                    target.mkdir(parents=True, exist_ok=True)
                    applied["folders"] += 1
                else:
                    folders_to_delete.append((relative, target))

            for change in changes.get("categories", []):
                if not isinstance(change, dict):
                    raise HTTPException(
                        status_code=400,
                        detail="Cambio de categoría no válido.",
                    )
                category = change.get("category")
                key = str(change.get("id", ""))
                if category not in SYNC_CATEGORIES or not key:
                    raise HTTPException(status_code=400, detail="Elemento de sincronización no válido.")
                current = category_state[category].get(key)
                current_version = current["version"] if current else None
                if current_version != change.get("baseVersion"):
                    conflicts.append(
                        {
                            "kind": "category",
                            "category": category,
                            "id": key,
                            "remote": current,
                            "remoteVersion": current_version,
                        }
                    )
                    continue
                if change.get("operation") == "delete":
                    _mobile_sync_delete_item(category, key, sync_root)
                    category_state[category].pop(key, None)
                elif change.get("operation") == "upsert":
                    _mobile_sync_write_item(
                        category,
                        key,
                        change.get("value"),
                        sync_root,
                    )
                    value = change["value"]
                    category_state[category][key] = {
                        "id": key,
                        "value": value,
                        "version": sync_version(value),
                    }
                else:
                    raise HTTPException(status_code=400, detail="Operación de sincronización no válida.")
                applied["categories"] += 1

            for change in changes.get("files", []):
                if not isinstance(change, dict):
                    raise HTTPException(
                        status_code=400,
                        detail="Cambio de archivo no válido.",
                    )
                relative, target = _mobile_sync_path(
                    change.get("path", ""),
                    sync_root,
                )
                if (
                    is_internal_path(relative)
                    or is_sync_category_file(relative)
                    or not is_sync_document_file(relative)
                ):
                    raise HTTPException(status_code=400, detail="El archivo no pertenece al contenido sincronizable.")
                current_version = (
                    hashlib.sha256(target.read_bytes()).hexdigest()
                    if target.is_file()
                    else None
                )
                if current_version != change.get("baseVersion"):
                    conflicts.append(
                        {
                            "kind": "file",
                            "path": relative,
                            "remoteVersion": current_version,
                        }
                    )
                    continue
                if change.get("operation") == "delete":
                    if target.is_file():
                        target.unlink()
                elif change.get("operation") == "upsert":
                    try:
                        content = base64.b64decode(
                            change.get("contentBase64", ""), validate=True
                        )
                    except (ValueError, TypeError) as error:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Contenido inválido en {relative}.",
                        ) from error
                    if len(content) > MOBILE_SYNC_MAX_FILE_BYTES:
                        raise HTTPException(
                            status_code=413,
                            detail=f"El archivo {relative} excede el límite de 50 MB.",
                        )
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(content)
                else:
                    raise HTTPException(status_code=400, detail="Operación de sincronización no válida.")
                applied["files"] += 1

            for relative, target in folders_to_delete:
                if target.is_dir():
                    shutil.rmtree(target)
                applied["folders"] += 1

        return {"ok": True, "applied": applied, "conflicts": conflicts}
    except HTTPException:
        raise
    except (OSError, ValueError, TypeError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


if __name__ == "__main__":
    import uvicorn
    certificado = os.environ.get("EXAMINATOR_TLS_CERT")
    clave = os.environ.get("EXAMINATOR_TLS_KEY")
    if bool(certificado) != bool(clave):
        raise RuntimeError("HTTPS requiere tanto EXAMINATOR_TLS_CERT como EXAMINATOR_TLS_KEY.")
    app.state.mobile_https = bool(certificado)
    os.environ["EXAMINATOR_DISCOVERY_SCHEME"] = "https" if certificado else "http"
    uvicorn.run(
        app,
        host=os.environ.get("EXAMINATOR_HOST", "0.0.0.0"),
        port=8000,
        log_level="info",
        ssl_certfile=certificado,
        ssl_keyfile=clave,
    )
