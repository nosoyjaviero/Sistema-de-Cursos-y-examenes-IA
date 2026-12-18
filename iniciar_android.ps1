$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$pythonExe = Join-Path $PSScriptRoot "venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    throw "No se encontró el Python del entorno virtual: $pythonExe"
}

& $pythonExe -c "import zeroconf" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Instalando descubrimiento automático de Examinator..." -ForegroundColor Yellow
    & $pythonExe -m pip install "zeroconf>=0.131.0"
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo instalar zeroconf."
    }
}

Write-Host "Iniciando Examinator para sincronizar automáticamente con Android en la misma red."
Write-Host "La app encontrará este servidor y solicitará aprobación la primera vez."

$lanIp = (& $pythonExe -c "from examinator_discovery import obtener_ip_local_lan; print(obtener_ip_local_lan())" 2>$null | Out-String).Trim()
if ($LASTEXITCODE -eq 0 -and $lanIp) {
    Write-Host "IP de esta PC en la red local: $lanIp" -ForegroundColor Cyan
    Write-Host "Dirección para Android (si usas conexión manual): http://$($lanIp):8000" -ForegroundColor Green
}
else {
    Write-Warning "No se pudo detectar una IP de red local. Verifica tu conexión Wi-Fi o Ethernet."
}

$frontendDir = Join-Path $PSScriptRoot "examinator-web"
$frontendProcess = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue
if (-not $frontendProcess -and (Test-Path (Join-Path $frontendDir "node_modules\.bin\vite.cmd"))) {
    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($npm) {
        Start-Process `
            -FilePath $env:ComSpec `
            -ArgumentList @("/c", "npm run dev -- --host 127.0.0.1 --strictPort") `
            -WorkingDirectory $frontendDir `
            -WindowStyle Hidden
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            Start-Sleep -Seconds 1
            $frontendProcess = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue
            if ($frontendProcess) { break }
        }
    }
}
if ($frontendProcess) {
    Start-Process "http://localhost:5173"
}
else {
    Write-Warning "No se pudo abrir la interfaz de la PC; sin ella no aparecerá la aprobación inicial del teléfono."
}

$env:EXAMINATOR_HOST = "0.0.0.0"
& $pythonExe "api_server.py"
exit $LASTEXITCODE
