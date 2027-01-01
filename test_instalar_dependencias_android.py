import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path


@unittest.skipUnless(os.name == "nt", "El instalador es específico de Windows.")
class DeteccionJdkTests(unittest.TestCase):
    def test_detecta_17_y_21_y_descarta_instalacion_incompleta(self):
        script = Path(__file__).resolve().parent / "examinator-web" / "android" / "instalar_dependencias.ps1"
        with tempfile.TemporaryDirectory() as carpeta:
            raiz = Path(carpeta)
            java17 = raiz / "Microsoft" / "jdk-17"
            java21 = raiz / "Microsoft" / "jdk-21"
            incompleto = raiz / "Microsoft" / "jdk-22"
            for ruta, version in ((java17, 17), (java21, 21), (incompleto, 22)):
                (ruta / "bin").mkdir(parents=True)
                (ruta / "release").write_text(f'JAVA_VERSION="{version}.0.1"\n')
                if ruta != incompleto:
                    (ruta / "bin" / "javac.exe").touch()

            comando = r"""
$ErrorActionPreference = 'Stop'
$script = $env:EXAMINATOR_TEST_SCRIPT
$raiz = $env:EXAMINATOR_TEST_ROOT
$ast = [System.Management.Automation.Language.Parser]::ParseFile($script, [ref]$null, [ref]$null)
foreach ($nombre in @('Obtener-Version-Jdk', 'Buscar-Jdks')) {
    $fn = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $nombre }, $true)
    Invoke-Expression $fn.Extent.Text
}
$env:JAVA_HOME = Join-Path $raiz 'Microsoft\jdk-17'
$env:ProgramFiles = $raiz
$env:LOCALAPPDATA = $raiz
$env:PATH = ''
$herramientas = Join-Path $raiz 'herramientas'
@(Buscar-Jdks) | ConvertTo-Json -Compress
"""
            resultado = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", comando],
                capture_output=True,
                text=True,
                timeout=30,
                env={**os.environ, "EXAMINATOR_TEST_SCRIPT": str(script), "EXAMINATOR_TEST_ROOT": carpeta},
            )
            self.assertEqual(resultado.returncode, 0, resultado.stderr)
            jdks = json.loads(resultado.stdout)
            rutas = {Path(jdk["Ruta"]): jdk["Version"] for jdk in jdks}
            self.assertEqual(rutas[java17], 17)
            self.assertEqual(rutas[java21], 21)
            self.assertNotIn(incompleto, rutas)


if __name__ == "__main__":
    unittest.main()
