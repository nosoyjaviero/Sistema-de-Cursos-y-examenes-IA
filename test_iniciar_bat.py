import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


@unittest.skipUnless(os.name == "nt", "El lanzador es específico de Windows.")
class IniciarBatHttpsTests(unittest.TestCase):
    def run_https_section(self, exit_code):
        source = Path(__file__).resolve().with_name("iniciar.bat").read_text(encoding="utf-8")
        section = source.split("REM PREPARAR HTTPS PARA LA DIRECCION ACTUAL DE LA RED", 1)[1]
        section = section.split("REM PREPARAR CERTIFICADO EN ANDROID", 1)[0]

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            tls = root / "Examinator" / "tls"
            tls.mkdir(parents=True)
            for name in ("autoridad-publica.crt", "servidor-publico.pem", "servidor-privado.pem"):
                (tls / name).write_text("existing", encoding="utf-8")
            (root / "configurar_https_windows.ps1").write_text(
                f"Set-Content -LiteralPath 'configured.txt' -Value 'called'\nexit {exit_code}\n",
                encoding="utf-8",
            )
            launcher = root / "test-launcher.bat"
            launcher.write_text(
                f'@echo off\nsetlocal enabledelayedexpansion\nset "PYTHON_VENV={sys.executable}"\n'
                + section
                + "\nexit /b 0\n",
                encoding="utf-8",
            )
            environment = os.environ.copy()
            environment["LOCALAPPDATA"] = str(root)
            result = subprocess.run(
                [os.environ["COMSPEC"], "/d", "/c", str(launcher)],
                cwd=root, env=environment, capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue((root / "configured.txt").is_file())
            return result.stdout

    def test_existing_certificates_are_prepared_again(self):
        self.assertIn("Certificados HTTPS preparados", self.run_https_section(0))

    def test_configuration_failure_warns_about_sync(self):
        self.assertIn("La sincronizacion puede no funcionar", self.run_https_section(1))


if __name__ == "__main__":
    unittest.main()
