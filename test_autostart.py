import os
import plistlib
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import autostart


class AutostartTests(unittest.TestCase):
    def _exercise_platform(self, system_platform, platform_name):
        with tempfile.TemporaryDirectory(prefix="Examinator test ") as temporary:
            project_dir = Path(temporary) / "Proyecto Examinator"
            project_dir.mkdir()
            batch_path = project_dir / "iniciar.bat"
            marker_path = project_dir / "batch-started.txt"
            batch_path.write_text(
                f'@echo off\r\necho iniciado>"{marker_path}"\r\n',
                encoding="utf-8",
            )
            launcher_path = project_dir / "iniciar_examinator.py"
            launcher_path.write_text("# test launcher\n", encoding="utf-8")

            with (
                patch.object(autostart.sys, "platform", system_platform),
                patch.object(autostart, "PROJECT_DIR", project_dir),
                patch.object(autostart, "LAUNCHER_PATH", launcher_path),
                patch.object(Path, "home", return_value=Path(temporary)),
                patch.dict(
                    os.environ,
                    {
                        "APPDATA": temporary,
                        "XDG_CONFIG_HOME": str(Path(temporary) / "config"),
                    },
                ),
            ):
                estado = autostart.set_autostart_enabled(True)
                self.assertTrue(estado["enabled"])
                ruta_inicio = autostart._autostart_path(estado["platform"])
                self.assertTrue(ruta_inicio.is_file())

                if platform_name == "windows":
                    self.assertTrue(ruta_inicio.read_bytes().startswith(b"\xff\xfe"))
                    entrada = ruta_inicio.read_text(encoding="utf-16")
                    self.assertIn(str(batch_path), entrada)
                    self.assertIn("shell.Run command, 1, False", entrada)
                    resultado = subprocess.run(
                        ["cscript.exe", "//nologo", str(ruta_inicio)],
                        capture_output=True,
                        text=True,
                        timeout=10,
                    )
                    self.assertEqual(resultado.returncode, 0, resultado.stderr)
                    limite = time.monotonic() + 5
                    while time.monotonic() < limite and not marker_path.exists():
                        time.sleep(0.1)
                    self.assertTrue(
                        marker_path.is_file(),
                        "Windows Startup script did not launch iniciar.bat",
                    )
                elif platform_name == "macos":
                    entrada = plistlib.loads(ruta_inicio.read_bytes())
                    self.assertEqual(
                        entrada["Label"], "com.examinator.autostart"
                    )
                    self.assertEqual(entrada["ProgramArguments"][-1], str(launcher_path))
                else:
                    entrada = ruta_inicio.read_text(encoding="utf-8")
                    self.assertIn("[Desktop Entry]", entrada)
                    self.assertIn("Terminal=false", entrada)

                estado = autostart.set_autostart_enabled(False)
                self.assertFalse(estado["enabled"])
                self.assertFalse(ruta_inicio.exists())

    def test_windows_startup_registration(self):
        self._exercise_platform("win32", "windows")

    def test_macos_startup_registration(self):
        self._exercise_platform("darwin", "macos")

    def test_linux_startup_registration(self):
        self._exercise_platform("linux", "linux")


if __name__ == "__main__":
    unittest.main()
