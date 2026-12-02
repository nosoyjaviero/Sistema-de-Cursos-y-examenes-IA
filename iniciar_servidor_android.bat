@echo off
setlocal
cd /d "%~dp0"
title Examinator - Servidor para Android

echo Iniciando Examinator para conectar el telefono en la misma red...
echo No cierres esta ventana mientras uses la sincronizacion.
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar_android.ps1"
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
    echo.
    echo No se pudo iniciar Examinator. Revisa el mensaje de error anterior.
)

echo.
pause
exit /b %EXIT_CODE%
