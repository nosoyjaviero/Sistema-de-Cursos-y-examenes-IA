@echo off
chcp 65001 >nul
title Examinator - Instalar transcripciones (Whisper)
cd /d "%~dp0"

set "PY=venv\Scripts\python.exe"
if not exist "%PY%" (
    python -m venv venv
    if errorlevel 1 (
        echo ERROR: Instala Python desde https://www.python.org/downloads/ y marca "Add to PATH".
        pause
        exit /b 1
    )
)

echo Instalando dependencias de Whisper en el entorno de Examinator...
"%PY%" -m pip install "faster-whisper>=1.2" "av<19" "zeroconf>=0.131.0"
if errorlevel 1 goto :error

nvidia-smi -L >nul 2>&1
if not errorlevel 1 (
    echo GPU y controlador detectados:
    nvidia-smi --query-gpu=name,driver_version --format=csv
    echo Instalando bibliotecas CUDA 12 y cuDNN 9 para CTranslate2 ^(mas de 1 GB^).
    echo Se requiere un controlador NVIDIA compatible con CUDA 12.
    "%PY%" -m pip install nvidia-cublas-cu12 "nvidia-cudnn-cu12==9.*"
    if errorlevel 1 goto :error
    "%PY%" -c "import ctranslate2; print('Dispositivos CUDA detectados:', ctranslate2.get_cuda_device_count())"
    if errorlevel 1 echo AVISO: CUDA no se pudo detectar. Actualiza el controlador NVIDIA; se usara CPU.
) else (
    echo No se detecto NVIDIA. Faster-whisper usara la CPU ^(AMD e Intel no usan CUDA^).
)

echo.
echo Listo. Reinicia Examinator y descarga los modelos en Configuracion.
echo Los modelos tambien se descargan automaticamente al utilizarlos por primera vez.
pause
exit /b 0

:error
echo ERROR: No se pudo instalar. Revisa la conexion a internet.
pause
exit /b 1
