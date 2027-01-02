# Instala lo que falte para compilar el APK (JDK 21, Node.js 22 y Android SDK)
# sin winget ni permisos de administrador. Lo ejecuta "generar apk.bat".
param(
    [Parameter(Mandatory = $true)][string]$ProyectoAndroid,
    # Archivo .cmd donde se dejan las variables para el .bat que llama
    [Parameter(Mandatory = $true)][string]$ArchivoEntorno
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression.FileSystem

$herramientas = Join-Path $env:LOCALAPPDATA 'Examinator\herramientas'
$urlJdk = 'https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse'
$urlNode = 'https://nodejs.org/dist/latest-v22.x'
$urlCmdline = 'https://dl.google.com/android/repository/commandlinetools-win-13114758_latest.zip'

function Descargar($url, $destino) {
    Write-Host "    Descargando $url"
    if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
        & curl.exe -L --fail --retry 3 --progress-bar -o $destino $url
        if ($LASTEXITCODE -ne 0) { throw "No se pudo descargar $url (revisa tu conexion a internet)." }
    } else {
        Invoke-WebRequest -Uri $url -OutFile $destino -UseBasicParsing
    }
}

# Extrae en una carpeta temporal y mueve al final, para no dejar instalaciones a medias
function Instalar-Zip($url, $destino) {
    New-Item -ItemType Directory -Force -Path (Split-Path $destino) | Out-Null
    $temporal = "$destino.tmp"
    $zip = "$destino.zip"
    if (Test-Path $temporal) { Remove-Item -Recurse -Force $temporal }
    Descargar $url $zip
    Write-Host '    Extrayendo...'
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $temporal)
    if (Test-Path $destino) { Remove-Item -Recurse -Force $destino }
    $raiz = Get-ChildItem $temporal -Directory | Select-Object -First 1
    Move-Item $raiz.FullName $destino
    Remove-Item -Recurse -Force $temporal, $zip
}

function Obtener-Version-Jdk($ruta) {
    if (-not $ruta -or -not (Test-Path "$ruta\bin\javac.exe") -or -not (Test-Path "$ruta\release")) { return $null }
    $linea = Select-String -Path "$ruta\release" -Pattern '^JAVA_VERSION="(\d+)' | Select-Object -First 1
    if (-not $linea) { return $null }
    return [int]$linea.Matches[0].Groups[1].Value
}

function Buscar-Jdks {
    $candidatos = @($env:JAVA_HOME, "$herramientas\jdk-21")
    $javac = Get-Command javac.exe -ErrorAction SilentlyContinue
    if ($javac) { $candidatos += Split-Path (Split-Path $javac.Source) }
    foreach ($patron in "$env:ProgramFiles\Eclipse Adoptium\jdk-*", "$env:ProgramFiles\Microsoft\jdk-*",
                        "$env:ProgramFiles\Java\jdk-*", "$env:ProgramFiles\Android\Android Studio\jbr",
                        "$env:LOCALAPPDATA\Programs\Eclipse Adoptium\jdk-*",
                        "$env:LOCALAPPDATA\Programs\Microsoft\jdk-*") {
        $candidatos += @(Get-Item $patron -ErrorAction SilentlyContinue | ForEach-Object FullName)
    }
    foreach ($base in 'HKLM:\SOFTWARE\JavaSoft\JDK', 'HKLM:\SOFTWARE\Eclipse Adoptium\JDK',
                      'HKCU:\SOFTWARE\JavaSoft\JDK', 'HKCU:\SOFTWARE\Eclipse Adoptium\JDK') {
        foreach ($clave in @(Get-ChildItem $base -ErrorAction SilentlyContinue)) {
            $propiedades = Get-ItemProperty $clave.PSPath -ErrorAction SilentlyContinue
            if ($propiedades.JavaHome) { $candidatos += $propiedades.JavaHome }
            if ($propiedades.Path) { $candidatos += $propiedades.Path }
            foreach ($subclave in @(Get-ChildItem $clave.PSPath -ErrorAction SilentlyContinue)) {
                $propiedades = Get-ItemProperty $subclave.PSPath -ErrorAction SilentlyContinue
                if ($propiedades.Path) { $candidatos += $propiedades.Path }
                if ($propiedades.JavaHome) { $candidatos += $propiedades.JavaHome }
            }
        }
    }
    foreach ($ruta in @($candidatos | Where-Object { $_ } | Select-Object -Unique)) {
        $version = Obtener-Version-Jdk $ruta
        if ($version) { [PSCustomObject]@{ Ruta = $ruta; Version = $version } }
    }
}

# Vite 7 necesita Node 20.19+ o 22.12+
function Es-Node-Valido($exe) {
    if (-not $exe -or -not (Test-Path $exe)) { return $false }
    $version = [version]((& $exe --version).TrimStart('v'))
    return (($version.Major -eq 20 -and $version.Minor -ge 19) -or
            ($version.Major -eq 22 -and $version.Minor -ge 12) -or $version.Major -ge 23)
}

try {
    Write-Host '  - Java (buscando JDK 17 y 21)'
    $jdks = @(Buscar-Jdks)
    foreach ($version in 17, 21) {
        $encontrado = $jdks | Where-Object { $_.Version -eq $version } | Select-Object -First 1
        if ($encontrado) { Write-Host "    [OK] JDK ${version}: $($encontrado.Ruta)" }
        else {
            Write-Host "    [INFO] JDK ${version}: no detectado en ubicaciones habituales."
            Write-Host "    Descarga: https://adoptium.net/temurin/releases/?version=$version"
        }
    }
    # Capacitor 7 requiere JDK 21; Gradle 8.11 admite hasta JDK 23.
    $jdk = ($jdks | Where-Object { $_.Version -ge 21 -and $_.Version -le 23 } | Select-Object -First 1).Ruta
    if (-not $jdk) {
        Write-Host '    JDK 17 por si solo no permite compilar este proyecto; se necesita JDK 21.'
        Write-Host '    No encontrado. Instalando OpenJDK 21 (Temurin, unos 200 MB)...'
        $jdk = "$herramientas\jdk-21"
        Instalar-Zip $urlJdk $jdk
        $versionJdk = Obtener-Version-Jdk $jdk
        if (-not $versionJdk -or $versionJdk -lt 21 -or $versionJdk -gt 23) { throw "El JDK descargado en $jdk no es valido." }
    }
    $jdk = $jdk.TrimEnd('\', '/')
    Write-Host "    [OK] $jdk"

    Write-Host '  - Node.js'
    $enPath = Get-Command node.exe -ErrorAction SilentlyContinue
    $node = @($(if ($enPath) { $enPath.Source }), "$herramientas\node-22\node.exe") |
        Where-Object { Es-Node-Valido $_ } | Select-Object -First 1
    if (-not $node) {
        Write-Host '    No encontrado o demasiado antiguo. Instalando Node.js 22...'
        $sumas = "$env:TEMP\examinator-node-sumas.txt"
        Descargar "$urlNode/SHASUMS256.txt" $sumas
        $nombre = (Select-String -Path $sumas -Pattern 'node-v[\d.]+-win-x64\.zip').Matches[0].Value
        Remove-Item $sumas
        Instalar-Zip "$urlNode/$nombre" "$herramientas\node-22"
        $node = "$herramientas\node-22\node.exe"
    }
    Write-Host "    [OK] $node"

    $env:JAVA_HOME = $jdk
    $env:Path = "$jdk\bin;$(Split-Path $node);$env:Path"

    Write-Host '  - Android SDK'
    $variables = Get-Content "$ProyectoAndroid\variables.gradle" -Raw
    $api = [regex]::Match($variables, 'compileSdkVersion\s*=\s*(\d+)').Groups[1].Value
    $ndk = [regex]::Match($variables, "ndkVersion\s*=\s*'([\d.]+)'").Groups[1].Value
    # build-tools 34.0.0 es la version por defecto del plugin de Android 8.7
    # NDK y CMake compilan whisper.cpp (transcripciones)
    $paquetes = [ordered]@{
        "ndk;$ndk"             = "ndk\$ndk\source.properties"
        'cmake;3.22.1'         = 'cmake\3.22.1\bin\cmake.exe'
        'platform-tools'       = 'platform-tools\adb.exe'
        "platforms;android-$api" = "platforms\android-$api\android.jar"
        'build-tools;34.0.0'   = 'build-tools\34.0.0\aapt2.exe'
    }

    $predeterminado = "$env:LOCALAPPDATA\Android\Sdk"
    $candidatos = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, $predeterminado, 'C:\Android\Sdk') |
        Where-Object { $_ -and (Test-Path $_) }
    $sdk = $candidatos | Where-Object { Test-Path "$_\platforms\android-$api\android.jar" } | Select-Object -First 1
    if (-not $sdk) { $sdk = $candidatos | Select-Object -First 1 }
    if (-not $sdk) { $sdk = $predeterminado }

    $faltan = @($paquetes.Keys | Where-Object { -not (Test-Path (Join-Path $sdk $paquetes[$_])) })
    if ($faltan.Count) {
        Write-Host "    Faltan: $($faltan -join ', ')"
        $sdkmanager = Get-Item "$sdk\cmdline-tools\*\bin\sdkmanager.bat" -ErrorAction SilentlyContinue |
            Sort-Object { $_.FullName -notlike '*\latest\*' } | Select-Object -First 1 -ExpandProperty FullName
        if (-not $sdkmanager) {
            Write-Host '    Instalando Android Command Line Tools (unos 150 MB)...'
            Instalar-Zip $urlCmdline "$sdk\cmdline-tools\latest"
            $sdkmanager = "$sdk\cmdline-tools\latest\bin\sdkmanager.bat"
        }

        Write-Host '    Aceptando las licencias del Android SDK...'
        $respuestas = "$env:TEMP\examinator-licencias.txt"
        Set-Content -Path $respuestas -Value (@('y') * 100) -Encoding ASCII
        & $env:ComSpec /d /c "`"`"$sdkmanager`" `"--sdk_root=$sdk`" --licenses < `"$respuestas`" >nul`""
        Remove-Item $respuestas

        Write-Host '    Instalando paquetes (puede tardar varios minutos)...'
        & $sdkmanager "--sdk_root=$sdk" @faltan
        $faltan = @($paquetes.Keys | Where-Object { -not (Test-Path (Join-Path $sdk $paquetes[$_])) })
        if ($faltan.Count) { throw "No se pudieron instalar: $($faltan -join ', ')" }
    }
    Write-Host "    [OK] $sdk"

    # local.properties tiene prioridad sobre ANDROID_HOME, asi que debe apuntar al mismo SDK
    $propiedades = "$ProyectoAndroid\local.properties"
    $lineas = @()
    if (Test-Path $propiedades) { $lineas = @(Get-Content $propiedades | Where-Object { $_ -notmatch '^\s*sdk\.dir\s*=' }) }
    $rutaSdk = [regex]::Replace($sdk.Replace('\', '/'), '[^\x20-\x7E]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
    Set-Content -Path $propiedades -Value ($lineas + "sdk.dir=$rutaSdk") -Encoding ASCII

    Write-Host '  - Dependencias web (npm)'
    $web = Split-Path $ProyectoAndroid
    if (-not (Test-Path "$web\node_modules\.bin\vite.cmd") -or -not (Test-Path "$web\node_modules\.bin\cap.cmd")) {
        $npm = Join-Path (Split-Path $node) 'npm.cmd'
        Push-Location $web
        try {
            & $npm ci
            if ($LASTEXITCODE -ne 0) { & $npm install }
            if ($LASTEXITCODE -ne 0) { throw 'Fallo npm install.' }
        } finally { Pop-Location }
    }
    Write-Host '    [OK] node_modules'

    $entorno = @(
        "set `"JAVA_HOME=$jdk`""
        "set `"ANDROID_HOME=$sdk`""
        "set `"ANDROID_SDK_ROOT=$sdk`""
        "set `"ADB_CMD=$sdk\platform-tools\adb.exe`""
        "set `"PATH=$jdk\bin;$(Split-Path $node);$sdk\platform-tools;%PATH%`""
    )
    # Sin BOM: el .bat trabaja con chcp 65001
    [IO.File]::WriteAllLines($ArchivoEntorno, [string[]]$entorno, (New-Object Text.UTF8Encoding($false)))
} catch {
    Write-Host "[ERROR] $($_.Exception.Message)" -ForegroundColor Red
    Write-Host '  Descargas manuales (Windows x64):'
    Write-Host '  JDK 21: https://adoptium.net/temurin/releases/?version=21'
    Write-Host '  JDK 21 MSI: https://adoptium.net/download?link=https%3A%2F%2Fgithub.com%2Fadoptium%2Ftemurin21-binaries%2Freleases%2Fdownload%2Fjdk-21.0.13.1%252B2%2FOpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.msi&vendor=Adoptium&checksum=24742e4539f122f0427e33b195c96c93a5369da1f5da95f642825ce3813ff815'
    Write-Host '  JDK 17 (opcional): https://adoptium.net/temurin/releases/?version=17&os=any&arch=any'
    Write-Host '  JDK 17 MSI: https://adoptium.net/download?link=https%3A%2F%2Fgithub.com%2Fadoptium%2Ftemurin17-binaries%2Freleases%2Fdownload%2Fjdk-17.0.21.1%252B2%2FOpenJDK17U-jdk_x64_windows_hotspot_17.0.21.1_2.msi&vendor=Adoptium&checksum=28ef9ba7e252c9b16534694a070e0810fdcc7cdb26b72e7b1663c42f6453d45d'
    Write-Host '  Android Studio: https://developer.android.com/studio?hl=es-419'
    Write-Host '  Instalador Android Studio: https://edgedl.me.gvt1.com/android/studio/install/2026.2.3.7/android-studio-rabbit3-patch1-windows.exe'
    Write-Host '  Android Command Line Tools: https://dl.google.com/android/repository/commandlinetools-win_latest.zip?hl=es-419'
    exit 1
}
