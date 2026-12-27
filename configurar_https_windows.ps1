param([string]$DireccionIP, [switch]$GuiaAndroid)

$ErrorActionPreference = "Stop"
$pythonExe = Join-Path $PSScriptRoot "venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $pythonExe)) {
    throw "No se encontró el entorno virtual Python."
}
if (-not $DireccionIP) {
    $DireccionIP = (& $pythonExe -c "from examinator_discovery import obtener_ip_local_lan; print(obtener_ip_local_lan())" | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $DireccionIP) {
        throw "Conecta la PC a la red local para preparar HTTPS."
    }
}

$directory = Join-Path $env:LOCALAPPDATA "Examinator\tls"
& $pythonExe (Join-Path $PSScriptRoot "preparar_https.py") --ip $DireccionIP --directorio $directory
if ($LASTEXITCODE -ne 0) {
    throw "No se pudo preparar la autoridad local. Comprueba las dependencias y el mensaje anterior."
}

$certPath = Join-Path $directory "autoridad-publica.crt"
$certificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($certPath)
$storePath = "Cert:\CurrentUser\Root\$($certificate.Thumbprint)"
if (Test-Path -LiteralPath $storePath) {
    Write-Host "La autoridad pública ya está instalada para este usuario de Windows." -ForegroundColor Green
} else {
    Write-Warning "Instalar una autoridad raíz amplía la confianza de Windows. La clave privada permanece en esta PC."
    $answer = Read-Host "¿Instalar esta autoridad pública solo para el usuario actual? (s/N)"
    if ($answer -notmatch '^(s|si|sí)$') {
        Write-Warning "No se instaló la autoridad en Windows. HTTPS local no funcionará en el navegador hasta instalarla."
    } else {
        & certutil.exe -user -addstore Root $certPath
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $storePath)) {
            throw "No se pudo instalar o verificar la autoridad pública en Windows."
        }
        Write-Host "Autoridad pública instalada para el usuario actual." -ForegroundColor Green
    }
}

if ($GuiaAndroid) {
    Write-Host "`nPara preparar HTTPS en Android:" -ForegroundColor Cyan
    Write-Host "1. Desbloquea el teléfono, conecta el cable USB y permite la transferencia de archivos."
    Write-Host "2. Copia SOLO este archivo público a Descargas del teléfono:"
    Write-Host "   $certPath"
    Write-Host "3. En Examinator para Android abre Configuración > Sincronización > Preparar conexión HTTPS."
    Write-Host "4. Selecciona el archivo, compara la huella SHA-256 mostrada arriba y sigue la guía de instalación."
    Write-Host "No copies ni compartas los archivos privados de esta carpeta." -ForegroundColor Yellow
    $open = Read-Host "¿Mostrar el archivo público en el Explorador de Windows? (s/N)"
    if ($open -match '^(s|si|sí)$') {
        Start-Process explorer.exe -ArgumentList "/select,`"$certPath`""
    }
}
