import os
import subprocess
import tempfile
import unittest
from pathlib import Path


@unittest.skipUnless(os.name == "nt", "El instalador de certificados es específico de Windows.")
class ConfigurarHttpsWindowsTests(unittest.TestCase):
    def test_denial_creates_public_certificate_without_installing_authority(self):
        script = Path(__file__).resolve().with_name("configurar_https_windows.ps1")
        with tempfile.TemporaryDirectory() as temporary:
            environment = os.environ.copy()
            environment["LOCALAPPDATA"] = temporary
            command = (
                "function Read-Host { param($Prompt) return 'n' }; "
                f"& '{str(script).replace(chr(39), chr(39) * 2)}' -DireccionIP '192.0.2.1'"
            )
            result = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
                env=environment, capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("No se instal", result.stdout)
            self.assertTrue((Path(temporary) / "Examinator" / "tls" / "autoridad-publica.crt").is_file())

    def test_android_guide_exposes_only_public_certificate_and_can_be_declined(self):
        script = Path(__file__).resolve().with_name("configurar_https_windows.ps1")
        with tempfile.TemporaryDirectory() as temporary:
            environment = os.environ.copy()
            environment["LOCALAPPDATA"] = temporary
            command = (
                "function Read-Host { param($Prompt) return 'n' }; "
                "function Start-Process { throw 'Explorer no debe abrirse sin confirmación' }; "
                f"& '{str(script).replace(chr(39), chr(39) * 2)}' -DireccionIP '192.0.2.1' -GuiaAndroid"
            )
            result = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
                env=environment, capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("USB", result.stdout)
            self.assertIn("autoridad-publica.crt", result.stdout)
            self.assertIn("SHA-256", result.stdout)
            self.assertTrue((Path(temporary) / "Examinator" / "tls" / "autoridad-publica.crt").read_text().startswith("-----BEGIN CERTIFICATE-----"))

    def test_android_guide_opens_public_certificate_only_after_confirmation(self):
        script = Path(__file__).resolve().with_name("configurar_https_windows.ps1")
        with tempfile.TemporaryDirectory() as temporary:
            environment = os.environ.copy()
            environment["LOCALAPPDATA"] = temporary
            command = (
                "function Read-Host { param($Prompt) if ($Prompt -like '*Explorador*') { 's' } else { 'n' } }; "
                "function Start-Process { param($FilePath, $ArgumentList) Write-Output \"OPEN:$FilePath $ArgumentList\" }; "
                f"& '{str(script).replace(chr(39), chr(39) * 2)}' -DireccionIP '192.0.2.1' -GuiaAndroid"
            )
            result = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
                env=environment, capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("OPEN:explorer.exe /select,", result.stdout)
            self.assertIn(str(Path(temporary) / "Examinator" / "tls" / "autoridad-publica.crt"), result.stdout)


if __name__ == "__main__":
    unittest.main()
