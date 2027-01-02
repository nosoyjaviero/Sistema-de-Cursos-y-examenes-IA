@echo off
chcp 65001 >nul
title Examinator - Servidor de IA
cd /d "%~dp0"

set "PY=venv\Scripts\python.exe"
if not exist "%PY%" set "PY=venv_ia\Scripts\python.exe"
if not exist "%PY%" (
    echo Preparando el entorno del servidor de IA...
    python -m venv venv_ia
    if errorlevel 1 (
        echo ERROR: Instala Python desde https://www.python.org/downloads/ y marca "Add to PATH".
        pause
        exit /b 1
    )
)

"%PY%" -c "import zeroconf" >nul 2>&1
if errorlevel 1 (
    "%PY%" -m pip install "zeroconf>=0.131.0"
    if errorlevel 1 (
        echo ERROR: No se pudo instalar zeroconf. Revisa la conexion a internet.
        pause
        exit /b 1
    )
)

"%PY%" -c "import faster_whisper" >nul 2>&1
if errorlevel 1 (
    echo AVISO: para transcribir audio ejecuta antes instalar_transcripcion.bat
)

echo Si Windows pregunta por el firewall, permite el acceso en redes privadas.
"%PY%" servidor_ia.py %*
pause
