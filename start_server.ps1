# Script para iniciar el servidor FastAPI de forma permanente
$env:PYTHONIOENCODING='utf-8'

# Obtener el directorio del script
$scriptDir = $PSScriptRoot
if (-not $scriptDir) { $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
Set-Location $scriptDir

Write-Host "=== Iniciando Examinator API Server ===" -ForegroundColor Green
Write-Host "Puerto: 8000"
Write-Host "Codificación: UTF-8"
Write-Host "Directorio: $scriptDir"
Write-Host ""

# Buscar Python dinámicamente
$pythonExe = "$scriptDir\venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    # Intentar con python del sistema
    $pythonExe = (Get-Command python -ErrorAction SilentlyContinue).Source
    if (-not $pythonExe) {
        Write-Host "❌ Python no encontrado. Instala Python o crea el entorno virtual." -ForegroundColor Red
        exit 1
    }
}

Write-Host "Usando Python: $pythonExe" -ForegroundColor Cyan

& $pythonExe -c "import httpx" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Instalando cliente HTTP para la red de transcripcion..." -ForegroundColor Yellow
    & $pythonExe -m pip install "httpx>=0.24.0"
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo instalar httpx."
    }
}

& $pythonExe -c "import zeroconf" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Instalando descubrimiento automático de Examinator..." -ForegroundColor Yellow
    & $pythonExe -m pip install "zeroconf>=0.131.0"
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo instalar zeroconf."
    }
}

# Iniciar el servidor
& $pythonExe -m uvicorn api_server:app --host 0.0.0.0 --port 8000 --log-level info
