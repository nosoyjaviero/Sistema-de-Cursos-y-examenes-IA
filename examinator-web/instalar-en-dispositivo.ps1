<#
Instala la app moderna en los teléfonos/tablets conectados por USB y copia los modelos
de IA, para que NPU y GPU funcionen desde la primera vez (también sin internet en el equipo).

  .\instalar-en-dispositivo.ps1                      # compila, instala y copia el modelo recomendado y el de NPU
  .\instalar-en-dispositivo.ps1 -Serie R52Y4017LVM   # solo un dispositivo
  .\instalar-en-dispositivo.ps1 -SinCompilar         # usa el APK ya generado
  .\instalar-en-dispositivo.ps1 -SinModelos          # solo la app
  .\instalar-en-dispositivo.ps1 -ModeloNpu C:\ruta\modelo.litertlm   # NPU importada (p. ej. Gemma 3 1B)
#>
[CmdletBinding()]
param(
    [string[]]$Serie,
    [switch]$SinCompilar,
    [switch]$SinModelos,
    [string]$ModeloNpu
)
$ErrorActionPreference = 'Stop'
$web = $PSScriptRoot
$android = Join-Path $web 'android'
$apk = Join-Path $android 'app\build\outputs\apk\moderno\debug\app-moderno-debug.apk'
$catalogo = Get-Content (Join-Path $android 'app\src\moderno\assets\modelos.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$cache = Join-Path $env:LOCALAPPDATA 'examinator-modelos'
$adb = (Get-Command adb -ErrorAction SilentlyContinue).Source
if (-not $adb) { $adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe' }
$paquete = 'com.examinator.mobile'

function Comprobar([string]$paso) {
    if ($LASTEXITCODE -ne 0) { throw "Falló: $paso (código $LASTEXITCODE)." }
}

function Obtener-Modelo($modelo) {
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $destino = Join-Path $cache $modelo.archivo
    if ((Test-Path $destino) -and (Get-Item $destino).Length -eq $modelo.bytes) { return $destino }
    $parcial = "$destino.download"
    Write-Host "Descargando en el PC: $($modelo.nombre) ($([math]::Round($modelo.bytes / 1e9, 1)) GB)..."
    $url = "https://huggingface.co/$($modelo.repositorio)/resolve/$($modelo.revision)/$($modelo.remoto)"
    if (-not (Test-Path $parcial) -or (Get-Item $parcial).Length -lt $modelo.bytes) {
        # Los cortes de conexión son habituales en descargas largas: cada intento reanuda con -C -.
        for ($intento = 1; $intento -le 30; $intento++) {
            curl.exe -L --fail --progress-bar -C - -o $parcial $url
            if ($LASTEXITCODE -eq 0) { break }
            Start-Sleep -Seconds 5
        }
        Comprobar "descarga de $($modelo.nombre)"
    }
    if ((Get-FileHash $parcial -Algorithm SHA256).Hash -ne $modelo.sha256) {
        Remove-Item $parcial
        throw "El modelo $($modelo.nombre) no coincide con la versión esperada."
    }
    Move-Item -Force $parcial $destino
    return $destino
}

# Copia por USB a la carpeta privada de la app (requiere el APK debug).
function Copiar-Modelo([string]$dispositivo, [string]$origen, [string]$archivo) {
    $bytes = (Get-Item $origen).Length
    $actual = & $adb -s $dispositivo shell "run-as $paquete stat -c %s no_backup/$archivo 2>/dev/null"
    if ("$actual".Trim() -eq "$bytes") { Write-Host "  $archivo ya está instalado."; return }
    $libre = [long]("$(& $adb -s $dispositivo shell "df -k /data/local/tmp | tail -1")" -split '\s+')[3] * 1024
    if ($libre -lt 2 * $bytes + 500MB) { throw "No hay espacio suficiente en $dispositivo para $archivo." }
    $temporal = "/data/local/tmp/$archivo"
    & $adb -s $dispositivo push $origen $temporal; Comprobar "copia de $archivo"
    & $adb -s $dispositivo shell "cat $temporal | run-as $paquete sh -c 'mkdir -p no_backup && cat > no_backup/$archivo.download && mv no_backup/$archivo.download no_backup/$archivo'"
    $copiado = & $adb -s $dispositivo shell "run-as $paquete stat -c %s no_backup/$archivo"
    & $adb -s $dispositivo shell rm -f $temporal
    if ("$copiado".Trim() -ne "$bytes") { throw "La copia de $archivo quedó incompleta en $dispositivo." }
}

if (-not $SinCompilar) {
    Push-Location $web
    try {
        npm run build; Comprobar 'compilación web'
        npx cap sync android; Comprobar 'sincronización de Capacitor'
        Set-Location $android
        .\gradlew.bat assembleModernoDebug --console=plain; Comprobar 'compilación del APK'
    } finally { Pop-Location }
}
if (-not (Test-Path $apk)) { throw "No existe el APK: $apk" }

$dispositivos = @(& $adb devices | Select-String '^(\S+)\s+device$' | ForEach-Object { $_.Matches[0].Groups[1].Value })
if ($Serie) { $dispositivos = @($dispositivos | Where-Object { $Serie -contains $_ }) }
if (-not $dispositivos) { throw 'No hay dispositivos autorizados. Activa la depuración USB y acepta el aviso en pantalla.' }

foreach ($dispositivo in $dispositivos) {
    $soc = "$(& $adb -s $dispositivo shell getprop ro.soc.model)".Trim().ToUpperInvariant()
    $ramKb = [long]((& $adb -s $dispositivo shell cat /proc/meminfo | Select-String 'MemTotal') -replace '\D', '')
    Write-Host "== $dispositivo · chip $soc · $([math]::Round($ramKb / 1e6, 1)) GB de RAM"
    & $adb -s $dispositivo install -r $apk; Comprobar "instalación en $dispositivo"
    if ($SinModelos) { continue }

    # Mismos umbrales que la app (NativeModelPlugin.recommended).
    $recomendado = if ($ramKb * 1024 -ge 10e9) { $catalogo.potente }
        elseif ($ramKb * 1024 -ge 5e9) { $catalogo.gpu } else { $catalogo.ligero }
    Copiar-Modelo $dispositivo (Obtener-Modelo $recomendado) $recomendado.archivo

    $npu = $catalogo.npu | Where-Object { $soc -match "^$($_.soc)$" } | Select-Object -First 1
    if ($ModeloNpu) {
        Copiar-Modelo $dispositivo (Resolve-Path $ModeloNpu).Path 'npu-importado.litertlm'
    } elseif ($npu) {
        Copiar-Modelo $dispositivo (Obtener-Modelo $npu) $npu.archivo
    } else {
        Write-Host "  Sin modelo NPU para $soc; se usará la GPU."
    }
    & $adb -s $dispositivo shell am start -n "$paquete/.MainActivity" | Out-Null
}
Write-Host 'Listo.'
