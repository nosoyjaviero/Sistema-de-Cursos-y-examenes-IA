$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$ocupantes = @(Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue)
if ($ocupantes.Count -gt 0) {
    throw "El puerto 8000 ya está en uso. Cierra manualmente el servidor de Examinator anterior y vuelve a iniciar este lanzador; no se ha detenido ningún proceso."
}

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

$lanIp = (& $pythonExe -c "from examinator_discovery import obtener_ip_local_lan; print(obtener_ip_local_lan())" 2>$null | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or -not $lanIp) {
    throw "No se pudo detectar una IP de red local. HTTPS no se iniciará sin una dirección válida."
}

$tlsDirectory = Join-Path $env:LOCALAPPDATA "Examinator\tls"
& (Join-Path $PSScriptRoot "configurar_https_windows.ps1") -DireccionIP $lanIp
$env:EXAMINATOR_TLS_CERT = Join-Path $tlsDirectory "servidor-publico.pem"
$env:EXAMINATOR_TLS_KEY = Join-Path $tlsDirectory "servidor-privado.pem"
Write-Host "Dirección para Android: https://$($lanIp):8000" -ForegroundColor Green
Write-Host "En la interfaz de la PC selecciona https://localhost:8000."
Write-Host "En Android sigue la guía de conexión HTTPS y verifica la huella contra esta ventana."
Write-Host "No transfieras los archivos privados de la autoridad ni del servidor."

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
