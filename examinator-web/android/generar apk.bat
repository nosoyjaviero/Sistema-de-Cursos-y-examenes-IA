@echo off
chcp 65001 >nul
title Examinator - Instalacion completa (Moderno / Gemini Nano / AICore)

setlocal enabledelayedexpansion

:: ---------------------------------------------------------
:: 1. Localizar carpeta android del proyecto (contiene gradlew.bat)
:: ---------------------------------------------------------
echo [1/5] Localizando proyecto Android y Gradle Wrapper...
set "PROJECT_ANDROID=%~dp0"
if exist "%~dp0gradlew.bat" (
    set "PROJECT_ANDROID=%~dp0"
) else if exist "%~dp0android\gradlew.bat" (
    set "PROJECT_ANDROID=%~dp0android"
) else if exist "%~dp0examinator-web\android\gradlew.bat" (
    set "PROJECT_ANDROID=%~dp0examinator-web\android"
)

if "%PROJECT_ANDROID:~-1%"=="\" set "PROJECT_ANDROID=%PROJECT_ANDROID:~0,-1%"

if not exist "%PROJECT_ANDROID%\gradlew.bat" (
    echo [ERROR] No se encontro gradlew.bat en: %PROJECT_ANDROID%
    echo Coloca este .bat dentro de la carpeta del proyecto e intentalo de nuevo.
    pause
    exit /b 1
)
set "WEB_DIR=%PROJECT_ANDROID%\.."
echo [OK] Proyecto encontrado: %PROJECT_ANDROID%

:: ---------------------------------------------------------
:: 2. Instalar lo que falte (JDK 21, Node.js, Android SDK, npm)
:: ---------------------------------------------------------
echo.
echo [2/5] Verificando e instalando dependencias...
set "ENTORNO_CMD=%TEMP%\examinator-entorno-%RANDOM%.cmd"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar_dependencias.ps1" -ProyectoAndroid "%PROJECT_ANDROID%" -ArchivoEntorno "%ENTORNO_CMD%"
if errorlevel 1 (
    echo [ERROR] No se pudieron instalar las dependencias. Vuelve a ejecutar este archivo.
    pause
    exit /b 1
)
call "%ENTORNO_CMD%"
del "%ENTORNO_CMD%" >nul 2>&1

:: ---------------------------------------------------------
:: 3. Empaquetar certificado HTTPS y calcular huella SHA-256
:: ---------------------------------------------------------
echo.
echo [3/5]  Preparando certificado HTTPS y huella SHA-256 para esta PC...
set "CA_ORIGEN=%LOCALAPPDATA%\Examinator\tls\autoridad-publica.crt"
set "RAW_DIR=%PROJECT_ANDROID%\app\src\main\res\raw"
set "XML_DIR=%PROJECT_ANDROID%\app\src\main\res\xml"
set "CA_DESTINO=%RAW_DIR%\autoridad_publica.crt"
set "NSC_PATH=%XML_DIR%\network_security_config.xml"
set "ENV_PATH=%WEB_DIR%\.env.production.local"

if not exist "%CA_ORIGEN%" (
    echo [AVISO] No se encontro %CA_ORIGEN%. Ejecuta iniciar.bat primero para generarlo.
) else (
    if not exist "%RAW_DIR%" mkdir "%RAW_DIR%"
    if not exist "%XML_DIR%" mkdir "%XML_DIR%"
    copy /Y "%CA_ORIGEN%" "%CA_DESTINO%" >nul

    (
        echo ^<?xml version="1.0" encoding="utf-8"?^>
        echo ^<network-security-config^>
        echo     ^<base-config cleartextTrafficPermitted="true"^>
        echo         ^<trust-anchors^>
        echo             ^<certificates src="system" /^>
        echo             ^<certificates src="@raw/autoridad_publica" /^>
        echo         ^</trust-anchors^>
        echo     ^</base-config^>
        echo ^</network-security-config^>
    ) > "%NSC_PATH%"

    for /f "usebackq delims=" %%H in (`powershell -NoProfile -Command "$c=New-Object System.Security.Cryptography.X509Certificates.X509Certificate2('%CA_ORIGEN%'); $h=[System.Security.Cryptography.SHA256]::Create().ComputeHash($c.RawData); ([System.BitConverter]::ToString($h) -replace '-', ':').ToUpper()"`) do set "CERT_SHA256=%%H"

    if defined CERT_SHA256 (
        echo VITE_CERT_SHA256=!CERT_SHA256!> "%ENV_PATH%"
        echo [OK] Certificado copiado y huella inyectada: !CERT_SHA256!
    ) else (
        echo [AVISO] No se pudo calcular la huella SHA-256.
    )
)

:: ---------------------------------------------------------
:: 4. Compilar frontend y sincronizar Capacitor
:: ---------------------------------------------------------
echo.
echo [4/5]  Compilando web (npm run build) y sincronizando Android...
cd /d "%WEB_DIR%"
call npm run build
if %errorlevel% neq 0 (
    echo [ERROR] Fallo npm run build.
    pause
    exit /b 1
)
call npx cap sync android
if %errorlevel% neq 0 (
    echo [ERROR] Fallo npx cap sync android.
    pause
    exit /b 1
)

:: ---------------------------------------------------------
:: 5. Verificar si hay un telefono conectado por ADB y compilar APK
:: ---------------------------------------------------------
cd /d "%PROJECT_ANDROID%"
echo.
echo [5/5]  Buscando dispositivo Android conectado...
set "DEVICE_FOUND=0"
if not "%ADB_CMD%"=="" (
    for /f "skip=1 tokens=1,2" %%A in ('"%ADB_CMD%" devices 2^>nul') do (
        if "%%B"=="device" (
            set "DEVICE_FOUND=1"
            set "DEVICE_ID=%%A"
        )
    )
)

if "%DEVICE_FOUND%"=="1" (
    echo.
    echo [OK] Dispositivo detectado: !DEVICE_ID!
    echo Compilando e instalando variante MODERNO ^(Gemini Nano / AICore^)...
    echo.
    call gradlew.bat "-Dorg.gradle.java.home=%JAVA_HOME%" installModernoDebug
    if !errorlevel!==0 (
        echo.
        echo [LISTO] Examinator ^(moderno^) instalado correctamente en !DEVICE_ID!.
    ) else (
        echo.
        echo [AVISO] Fallo la instalacion por ADB. Generando el archivo APK...
        call :BUILD_APK
        if errorlevel 1 (
            pause
            exit /b 1
        )
    )
) else (
    echo.
    echo [INFO] No hay dispositivo conectado/autorizado por ADB.
    echo Generando APK variante MODERNO ^(Gemini Nano / AICore^)...
    echo.
    call :BUILD_APK
    if errorlevel 1 (
        pause
        exit /b 1
    )
)

echo.
pause
exit /b 0

:BUILD_APK
call gradlew.bat "-Dorg.gradle.java.home=%JAVA_HOME%" assembleModernoDebug
if %errorlevel%==0 (
    set "APK_DIR=%PROJECT_ANDROID%\app\build\outputs\apk\moderno\debug"
    echo.
    echo [LISTO] APK generado correctamente en:
    echo !APK_DIR!\app-moderno-debug.apk
    if exist "!APK_DIR!" start "" explorer "!APK_DIR!"
    exit /b 0
) else (
    echo.
    echo [ERROR] No se pudo compilar el APK. Revisa los errores de Gradle arriba.
    echo Las dependencias ya se verificaron; el fallo esta en la compilacion.
)
exit /b 1