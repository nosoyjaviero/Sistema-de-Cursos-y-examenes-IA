"""Register Examinator to start when the current user logs in."""

import os
import plistlib
import sys
from pathlib import Path


PROJECT_DIR = Path(__file__).resolve().parent
LAUNCHER_PATH = PROJECT_DIR / "iniciar_examinator.py"


def _platform_name():
    if sys.platform == "win32":
        return "windows"
    if sys.platform == "darwin":
        return "macos"
    if sys.platform.startswith("linux"):
        return "linux"
    return "unsupported"


def _autostart_path(platform_name):
    if platform_name == "windows":
        app_data = os.environ.get("APPDATA")
        if not app_data:
            raise RuntimeError("No se encontró la carpeta de inicio de Windows.")
        return (
            Path(app_data)
            / "Microsoft"
            / "Windows"
            / "Start Menu"
            / "Programs"
            / "Startup"
            / "Examinator.vbs"
        )
    if platform_name == "macos":
        return Path.home() / "Library" / "LaunchAgents" / "com.examinator.autostart.plist"
    if platform_name == "linux":
        config_home = Path(
            os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config"
        )
        return config_home / "autostart" / "examinator.desktop"
    return None


def get_autostart_status():
    platform_name = _platform_name()
    autostart_path = _autostart_path(platform_name)
    return {
        "supported": autostart_path is not None,
        "enabled": autostart_path is not None and autostart_path.is_file(),
        "platform": platform_name,
    }


def _vbs_string(value):
    return '"' + str(value).replace('"', '""') + '"'


def _desktop_exec_argument(value):
    escaped = (
        str(value)
        .replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("`", "\\`")
        .replace("$", "\\$")
    )
    return f'"{escaped}"'


def _windows_startup_script():
    batch_path = PROJECT_DIR / "iniciar.bat"
    return (
        'Set shell = CreateObject("WScript.Shell")\n'
        'Set fileSystem = CreateObject("Scripting.FileSystemObject")\n'
        f"projectPath = {_vbs_string(PROJECT_DIR)}\n"
        f"batchPath = {_vbs_string(batch_path)}\n"
        "If Not fileSystem.FileExists(batchPath) Then\n"
        '    MsgBox "No se encontro iniciar.bat:" & vbCrLf & batchPath, vbCritical, "Examinator"\n'
        "    WScript.Quit 1\n"
        "End If\n"
        "shell.CurrentDirectory = projectPath\n"
        'command = Chr(34) & shell.ExpandEnvironmentStrings("%ComSpec%") & Chr(34) & " /c call " & Chr(34) & batchPath & Chr(34)\n'
        "shell.Run command, 1, False\n"
    )


def _autostart_contents(platform_name):
    python_executable = Path(sys.executable)
    if platform_name == "windows":
        return _windows_startup_script()
    if platform_name == "macos":
        log_path = PROJECT_DIR / "logs" / "inicio_automatico.log"
        return plistlib.dumps(
            {
                "Label": "com.examinator.autostart",
                "ProgramArguments": [str(python_executable), str(LAUNCHER_PATH)],
                "WorkingDirectory": str(PROJECT_DIR),
                "RunAtLoad": True,
                "StandardOutPath": str(log_path),
                "StandardErrorPath": str(log_path),
            }
        )
    if platform_name == "linux":
        return (
            "[Desktop Entry]\n"
            "Type=Application\n"
            "Name=Examinator\n"
            "Comment=Iniciar Examinator al iniciar sesión\n"
            f"Exec={_desktop_exec_argument(python_executable)} "
            f"{_desktop_exec_argument(LAUNCHER_PATH)}\n"
            "Terminal=false\n"
            "X-GNOME-Autostart-enabled=true\n"
        )
    raise RuntimeError("El inicio automático no está disponible en este sistema.")


def set_autostart_enabled(enabled):
    status = get_autostart_status()
    autostart_path = _autostart_path(status["platform"])
    if autostart_path is None:
        raise RuntimeError("El inicio automático no está disponible en este sistema.")

    if enabled:
        startup_target = (
            PROJECT_DIR / "iniciar.bat"
            if status["platform"] == "windows"
            else LAUNCHER_PATH
        )
        if not startup_target.is_file():
            raise FileNotFoundError(f"No se encontró el lanzador: {startup_target}")
        autostart_path.parent.mkdir(parents=True, exist_ok=True)
        (PROJECT_DIR / "logs").mkdir(parents=True, exist_ok=True)
        contents = _autostart_contents(status["platform"])
        if isinstance(contents, bytes):
            autostart_path.write_bytes(contents)
        else:
            # Windows Script Host reads Unicode VBS as UTF-16LE; UTF-8 BOM is
            # treated as an invalid character at the start of the script.
            encoding = "utf-16" if status["platform"] == "windows" else "utf-8"
            autostart_path.write_text(contents, encoding=encoding)
    elif autostart_path.exists():
        autostart_path.unlink()

    return get_autostart_status()
