$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$pythonExe = Join-Path $PSScriptRoot "venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    throw "No se encontró el Python del entorno virtual: $pythonExe"
}

Write-Host "Iniciando Examinator para conexiones desde Android en la red local."
Write-Host "Usa solo una red Wi-Fi privada de confianza; el servidor no tiene autenticación."
$direccionesLocales = @(
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notmatch '^(127|169\.254)\.'
        } |
        Select-Object -ExpandProperty IPAddress -Unique
)
if ($direccionesLocales.Count -gt 0) {
    Write-Host "En Configuración de la app, usa una de estas direcciones:"
    foreach ($direccion in $direccionesLocales) {
        Write-Host "  http://${direccion}:8000"
    }
}
else {
    Write-Host "No se detectó una dirección IPv4 activa; conecta esta PC a la misma Wi-Fi del teléfono."
}
$env:EXAMINATOR_HOST = "0.0.0.0"
& $pythonExe "api_server.py"
exit $LASTEXITCODE
