@echo off
chcp 65001 >nul
title Examinator - Instalar transcripciones (Whisper)
cd /d "%~dp0"

set "PY=venv\Scripts\python.exe"
if not exist "%PY%" set "PY=venv_ia\Scripts\python.exe"
if not exist "%PY%" (
    python -m venv venv_ia
    if errorlevel 1 (
        echo ERROR: Instala Python desde https://www.python.org/downloads/ y marca "Add to PATH".
        pause
        exit /b 1
    )
    set "PY=venv_ia\Scripts\python.exe"
)

echo Instalando el motor Whisper...
"%PY%" -m pip install "faster-whisper>=1.2" "av<19" "zeroconf>=0.131.0"
if errorlevel 1 goto :error

where nvidia-smi >nul 2>&1
if not errorlevel 1 (
    echo Tarjeta NVIDIA detectada: instalando CUDA para transcribir mucho mas rapido ^(aprox. 1.2 GB^)...
    "%PY%" -m pip install nvidia-cublas-cu12 "nvidia-cudnn-cu12==9.*"
    if errorlevel 1 echo AVISO: no se instalo CUDA; se transcribira con la CPU.
)

echo.
echo Listo. Cada modelo se descarga solo la primera vez que lo eliges.
pause
exit /b 0

:error
echo ERROR: No se pudo instalar. Revisa la conexion a internet.
pause
exit /b 1
