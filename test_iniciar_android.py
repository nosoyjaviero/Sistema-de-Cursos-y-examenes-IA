import os
import subprocess
import unittest
from pathlib import Path


@unittest.skipUnless(os.name == "nt", "El lanzador es específico de Windows.")
class IniciarAndroidTests(unittest.TestCase):
    def test_puerto_ocupado_se_informa_sin_detener_procesos(self):
        script = Path(__file__).resolve().with_name("iniciar_android.ps1")
        command = (
            "function Get-NetTCPConnection { param($LocalPort, $State) return @{LocalPort = 8000} }; "
            "function Stop-Process { throw 'No debe detenerse ningún proceso' }; "
            f"try {{ & '{str(script).replace(chr(39), chr(39) * 2)}' }} "
            "catch { Write-Output $_.Exception.Message; exit 0 }; exit 1"
        )
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
            capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("puerto 8000", result.stdout)
        self.assertIn("Cierra manualmente", result.stdout)


if __name__ == "__main__":
    unittest.main()
