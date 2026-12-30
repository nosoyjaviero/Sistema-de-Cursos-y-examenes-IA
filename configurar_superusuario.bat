@echo off
setlocal enabledelayedexpansion
chcp 65001 > nul

cd /d "%~dp0"

set "EXAMINATOR_DATA_DIR=%LOCALAPPDATA%\Examinator"
set "MASTER_PASS_FILE=%EXAMINATOR_DATA_DIR%\master_backup_password.txt"

if not exist "%EXAMINATOR_DATA_DIR%" mkdir "%EXAMINATOR_DATA_DIR%"

echo ================================================================================
echo           EXAMINATOR - RESTAURAR CONTRASENA DEL SUPERUSUARIO (admin)
echo ================================================================================
echo.
echo El superusuario siempre es: admin
echo La contrasena debe tener al menos 8 caracteres.
echo.

:pedir_pass
set "EXAMINATOR_MASTER_BACKUP_PASSWORD="
set /p "EXAMINATOR_MASTER_BACKUP_PASSWORD=Nueva contrasena para admin: "
if not defined EXAMINATOR_MASTER_BACKUP_PASSWORD (
    echo [ERROR] La contrasena no puede estar vacia.
    goto :pedir_pass
)

if exist "venv\Scripts\python.exe" (
    "venv\Scripts\python.exe" -c "import os, sys; from account_store import AccountStore; pw=os.environ.get('EXAMINATOR_MASTER_BACKUP_PASSWORD',''); s=AccountStore(r'datos_persistentes\examinator_accounts.json'); (s.set_password_or_create('admin', pw, 'Administrador') if len(pw)>=8 else sys.exit(2))"
    if !errorlevel! equ 2 (
        echo [ERROR] La contrasena debe tener al menos 8 caracteres.
        goto :pedir_pass
    )
    if !errorlevel! neq 0 (
        echo [ERROR] No se pudo actualizar la cuenta admin.
        pause
        exit /b 1
    )
) else (
    echo [AVISO] No se encontro venv\Scripts\python.exe. Se guardara solo la contrasena maestra.
)

>"%MASTER_PASS_FILE%" echo(!EXAMINATOR_MASTER_BACKUP_PASSWORD!
echo.
echo [OK] Cuenta "admin" y contrasena maestra actualizadas.
echo      Guardado en "%MASTER_PASS_FILE%"
echo.
echo Cierra la ventana de "Examinator Backend" y vuelve a abrir iniciar.bat
echo para que los nuevos valores surtan efecto.
echo.
pause
