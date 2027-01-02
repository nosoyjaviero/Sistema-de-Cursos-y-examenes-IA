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


@unittest.skipUnless(os.name == "nt", "El instalador es específico de Windows.")
class DockerAndroidTests(unittest.TestCase):
    def ejecutar(self, prueba):
        script = Path(__file__).resolve().parent / "examinator-web" / "android" / "instalar_dependencias.ps1"
        comando = r"""
$ErrorActionPreference = 'Stop'
$ast = [System.Management.Automation.Language.Parser]::ParseFile($env:EXAMINATOR_TEST_SCRIPT, [ref]$null, [ref]$null)
foreach ($nombre in @('Buscar-Docker', 'Buscar-DockerDesktop', 'Obtener-SistemaDocker', 'Preparar-Docker')) {
    $fn = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $nombre }, $true)
    if (-not $fn) { throw "Falta la funcion $nombre" }
    Invoke-Expression $fn.Extent.Text
}
""" + prueba
        return subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", comando],
            capture_output=True,
            text=True,
            timeout=30,
            env={**os.environ, "EXAMINATOR_TEST_SCRIPT": str(script)},
        )

    def test_detecta_docker_desktop_fuera_del_path(self):
        resultado = self.ejecutar(r"""
$raiz = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
try {
    $env:LOCALAPPDATA = $raiz
    $env:ProgramFiles = $raiz
    $env:Path = ''
    $bin = Join-Path $raiz 'Programs\DockerDesktop\resources\bin'
    New-Item -ItemType Directory -Force $bin | Out-Null
    New-Item -ItemType File (Join-Path $bin 'docker.exe') | Out-Null
    New-Item -ItemType File (Join-Path $raiz 'Programs\DockerDesktop\Docker Desktop.exe') | Out-Null
    if ((Buscar-Docker) -ne (Join-Path $bin 'docker.exe')) { throw 'No detecto docker.exe' }
    if (-not (Buscar-DockerDesktop)) { throw 'No detecto Docker Desktop' }
} finally { Remove-Item -Recurse -Force $raiz }
""")
        self.assertEqual(resultado.returncode, 0, resultado.stderr)

    def test_inicia_docker_instalado_y_espera_al_motor_linux(self):
        resultado = self.ejecutar(r"""
$script:intentos = 0
$script:inicios = 0
function Buscar-Docker { 'C:\Docker\bin\docker.exe' }
function Buscar-DockerDesktop { 'C:\Docker\Docker Desktop.exe' }
function Obtener-SistemaDocker {
    $script:intentos++
    if ($script:intentos -ge 3) { return 'linux' }
    return $null
}
function Start-Process { $script:inicios++ }
function Start-Sleep {}
$bin = Preparar-Docker
if ($bin -ne 'C:\Docker\bin' -or $script:inicios -ne 1 -or $script:intentos -ne 3) { throw 'No inicio o no espero a Docker' }
if (-not $env:Path.StartsWith('C:\Docker\bin;')) { throw 'Falta Docker en PATH' }
""")
        self.assertEqual(resultado.returncode, 0, resultado.stderr)

    def test_comprueba_motor_y_sistema_con_el_cli(self):
        resultado = self.ejecutar(r"""
$raiz = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
try {
    New-Item -ItemType Directory $raiz | Out-Null
    Set-Content (Join-Path $raiz 'docker.cmd') '@echo off
if not "%~1 %~2 %~3"=="info --format {{.OSType}}" exit /b 3
if "%DOCKER_TEST_FAIL%"=="1" exit /b 1
echo linux' -Encoding ASCII
    $env:Path = "$raiz;$env:Path"
    if ((Obtener-SistemaDocker) -ne 'linux') { throw 'No detecto el motor Linux' }
    $env:DOCKER_TEST_FAIL = '1'
    if ($null -ne (Obtener-SistemaDocker)) { throw 'No detecto el fallo del motor' }
} finally { Remove-Item -Recurse -Force $raiz }
Write-Output 'OK'
""")
        self.assertEqual(resultado.returncode, 0, resultado.stderr)

    def test_instala_docker_si_no_existe(self):
        resultado = self.ejecutar(r"""
$script:instalado = $false
function Buscar-Docker { if ($script:instalado) { 'C:\Docker\bin\docker.exe' } }
function Buscar-DockerDesktop { if ($script:instalado) { 'C:\Docker\Docker Desktop.exe' } }
function Obtener-SistemaDocker { 'linux' }
function Descargar($url, $destino) {
    if ($url -notlike 'https://desktop.docker.com/*') { throw 'URL incorrecta' }
}
function Start-Process {
    param($FilePath, $ArgumentList, [switch]$Wait, [switch]$PassThru)
    if ($Wait) {
        if ($ArgumentList -notcontains '--user' -or $ArgumentList -notcontains '--backend=wsl-2') { throw 'Opciones incorrectas' }
        $script:instalado = $true
        return [PSCustomObject]@{ ExitCode = 0 }
    }
}
$bin = Preparar-Docker
if (-not $script:instalado -or $bin -ne 'C:\Docker\bin') { throw 'No se instalo Docker' }
""")
        self.assertEqual(resultado.returncode, 0, resultado.stderr)

    def test_rechaza_contenedores_windows_y_motor_externo_inactivo(self):
        for sistema in ("windows", "inactivo"):
            with self.subTest(sistema=sistema):
                resultado = self.ejecutar(r"""
function Buscar-Docker { 'C:\Docker\bin\docker.exe' }
function Buscar-DockerDesktop { $null }
function Obtener-SistemaDocker { '%s' }
try { Preparar-Docker; throw 'No se detecto el error' }
catch {
    if ($_.Exception.Message -eq 'No se detecto el error') { throw }
    if ($_.Exception.Message -notmatch 'contenedores Windows|motor no responde') { throw }
}
Write-Output 'OK'
""" % sistema)
                self.assertEqual(resultado.returncode, 0, resultado.stderr)

    def test_falla_si_el_instalador_no_termina_correctamente(self):
        resultado = self.ejecutar(r"""
function Buscar-Docker { $null }
function Buscar-DockerDesktop { $null }
function Descargar($url, $destino) {}
function Start-Process { [PSCustomObject]@{ ExitCode = 3010 } }
try { Preparar-Docker; throw 'No se detecto el error' }
catch {
    if ($_.Exception.Message -notmatch '3010.*reinicia') { throw }
}
Write-Output 'OK'
""")
        self.assertEqual(resultado.returncode, 0, resultado.stderr)


if __name__ == "__main__":
    unittest.main()
