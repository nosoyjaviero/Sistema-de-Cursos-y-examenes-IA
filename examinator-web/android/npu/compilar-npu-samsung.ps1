# Genera la librería de NPU Exynos dentro de Docker (tarda y descarga varios GB la primera vez).
$ErrorActionPreference = 'Stop'
$salida = Join-Path $PSScriptRoot '..\app\src\moderno\jniLibs\arm64-v8a'
New-Item -ItemType Directory -Force -Path $salida | Out-Null
$salida = (Resolve-Path $salida).Path

docker run --rm `
    -v "examinator-litert-build:/work" `
    -v "${PSScriptRoot}:/script:ro" `
    -v "${salida}:/salida" `
    ubuntu:24.04 bash -c "sed 's/\r$//' /script/build-samsung-dispatch.sh | bash"
if ($LASTEXITCODE -ne 0) { throw "Falló la compilación de la librería NPU (código $LASTEXITCODE)." }
