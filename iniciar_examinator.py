"""Start the local Examinator API and web app, then open the browser."""

import logging
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path


PROJECT_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = PROJECT_DIR / "examinator-web"
LOG_DIR = PROJECT_DIR / "logs"
LOG_PATH = LOG_DIR / "inicio_automatico.log"
API_PORT = 8000
FRONTEND_PORT = 5173


def _find_npm():
    npm = shutil.which("npm")
    if npm:
        return npm

    if sys.platform == "win32":
        candidates = [
            Path(os.environ.get("ProgramFiles", "C:/Program Files"))
            / "nodejs"
            / "npm.cmd"
        ]
        local_app_data = os.environ.get("LOCALAPPDATA")
        if local_app_data:
            candidates.append(
                Path(local_app_data) / "Programs" / "nodejs" / "npm.cmd"
            )
    elif sys.platform == "darwin":
        candidates = [
            Path("/opt/homebrew/bin/npm"),
            Path("/usr/local/bin/npm"),
            Path("/usr/bin/npm"),
        ]
    else:
        candidates = [Path("/usr/local/bin/npm"), Path("/usr/bin/npm")]

    return next((str(path) for path in candidates if path.is_file()), None)


def _port_is_open(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.5):
            return True
    except OSError:
        return False


def _http_service_is_available(url):
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            return response.status == 200
    except (OSError, urllib.error.URLError):
        return False


def _popen_options(log_file):
    options = {
        "cwd": str(PROJECT_DIR),
        "stdin": subprocess.DEVNULL,
        "stdout": log_file,
        "stderr": subprocess.STDOUT,
    }
    if sys.platform == "win32":
        options["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    else:
        options["start_new_session"] = True
    return options


def _start_api(log_file):
    if _port_is_open(API_PORT):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if _http_service_is_available("http://127.0.0.1:8000/api/health"):
                return
            time.sleep(1)
        raise OSError("El puerto 8000 está ocupado por otro servicio.")
    subprocess.Popen(
        [sys.executable, str(PROJECT_DIR / "api_server.py")],
        **_popen_options(log_file),
    )


def _start_frontend(log_file):
    if _port_is_open(FRONTEND_PORT):
        if not _http_service_is_available("http://127.0.0.1:5173/"):
            raise OSError("El puerto 5173 está ocupado por otro servicio.")
        return
    npm = _find_npm()
    if not npm:
        raise FileNotFoundError("No se encontró npm; instala Node.js para iniciar Examinator.")
    if not (FRONTEND_DIR / "node_modules").is_dir():
        raise FileNotFoundError(
            f"No se encontraron las dependencias web en {FRONTEND_DIR / 'node_modules'}."
        )

    options = _popen_options(log_file)
    options["cwd"] = str(FRONTEND_DIR)
    command = [npm, "run", "dev", "--", "--host", "127.0.0.1", "--strictPort"]
    if sys.platform == "win32":
        command = subprocess.list2cmdline(command)
        options["shell"] = True
    subprocess.Popen(command, **options)


def _wait_for_services():
    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        if _http_service_is_available(
            "http://127.0.0.1:8000/api/health"
        ) and _http_service_is_available("http://127.0.0.1:5173/"):
            return
        time.sleep(1)
    raise TimeoutError("Examinator no pudo iniciar en los puertos locales 8000 y 5173.")


def main():
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        filename=LOG_PATH,
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )
    try:
        with LOG_PATH.open("a", encoding="utf-8") as log_file:
            _start_api(log_file)
            _start_frontend(log_file)
            _wait_for_services()
        if not webbrowser.open("http://localhost:5173", new=2):
            raise RuntimeError("No se pudo abrir Examinator en el navegador predeterminado.")
    except Exception:
        logging.exception("No se pudo iniciar Examinator automáticamente.")
        raise


if __name__ == "__main__":
    main()
