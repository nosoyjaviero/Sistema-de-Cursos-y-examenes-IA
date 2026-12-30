@echo off
chcp 65001 >nul
title Examinator - Instalacion completa (Moderno / Gemini Nano / AICore)

setlocal enabledelayedexpansion

:: ---------------------------------------------------------
:: 1. Verificar / Instalar Java JDK 17 (necesario para Gradle)
:: ---------------------------------------------------------
echo [1/6] Verificando Java (JDK)...
where java >nul 2>&1
if %errorlevel% neq 0 (
    echo [AVISO] Java no esta instalado. Intentando instalar OpenJDK 17 via winget...
    where winget >nul 2>&1
    if %errorlevel%==0 (
        winget install --id Microsoft.OpenJDK.17 -e --silent --accept-package-agreements --accept-source-agreements
        set "JAVA_HOME=C:\Program Files\Microsoft\jdk-17"
        for /d %%D in ("C:\Program Files\Microsoft\jdk-17*") do set "JAVA_HOME=%%D"
        set "PATH=!JAVA_HOME!\bin;!PATH!"
        echo [OK] Java instalado en: !JAVA_HOME!
    ) else (
        echo [ERROR] No se encontro winget para instalar Java automaticamente.
        echo Instala OpenJDK 17 manualmente y vuelve a ejecutar este archivo.
        pause
        exit /b 1
    )
) else (
    echo [OK] Java encontrado.
)

:: ---------------------------------------------------------
:: 2. Verificar / Instalar Android SDK y ADB (platform-tools)
:: ---------------------------------------------------------
echo.
echo [2/6] Verificando Android SDK y ADB...
set "SDK_ROOT=%LOCALAPPDATA%\Android\Sdk"
set "ADB_CMD="

where adb >nul 2>&1
if %errorlevel%==0 (
    set "ADB_CMD=adb"
) else if exist "%SDK_ROOT%\platform-tools\adb.exe" (
    set "ADB_CMD=%SDK_ROOT%\platform-tools\adb.exe"
) else if exist "C:\Users\Fela\AppData\Local\Android\Sdk\platform-tools\adb.exe" (
    set "SDK_ROOT=C:\Users\Fela\AppData\Local\Android\Sdk"
    set "ADB_CMD=C:\Users\Fela\AppData\Local\Android\Sdk\platform-tools\adb.exe"
)

if "%ADB_CMD%"=="" (
    echo [AVISO] No se encontro ADB / platform-tools. Intentando instalar con winget...
    where winget >nul 2>&1
    if %errorlevel%==0 (
        winget install --id Google.PlatformTools -e --silent --accept-package-agreements --accept-source-agreements
        set "ADB_CMD=adb"
        if exist "%LOCALAPPDATA%\Microsoft\WinGet\Packages\Google.PlatformTools*\platform-tools\adb.exe" (
            for /d %%P in ("%LOCALAPPDATA%\Microsoft\WinGet\Packages\Google.PlatformTools*") do (
                set "ADB_CMD=%%P\platform-tools\adb.exe"
                set "PATH=%%P\platform-tools;!PATH!"
            )
        )
    ) else (
        echo [AVISO] No se pudo instalar ADB automaticamente ^(winget no disponible^).
    )
) else (
    echo [OK] ADB encontrado: %ADB_CMD%
)

:: Asegurar variable ANDROID_HOME si existe el SDK estandar
if exist "%SDK_ROOT%" (
    set "ANDROID_HOME=%SDK_ROOT%"
    set "ANDROID_SDK_ROOT=%SDK_ROOT%"
)

:: ---------------------------------------------------------
:: 3. Localizar carpeta android del proyecto (contiene gradlew.bat)
:: ---------------------------------------------------------
echo.
echo [3/6] Localizando proyecto Android y Gradle Wrapper...
set "PROJECT_ANDROID=C:\Users\Fela\Documents\Proyectos\Examinator\Sistema-de-Cursos-y-examenes-IA\examinator-web\android"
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
:: 4. Empaquetar certificado HTTPS y calcular huella SHA-256
:: ---------------------------------------------------------
echo.
echo [4/6] Preparando certificado HTTPS y huella SHA-256 para esta PC...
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
        echo     ^<base-config cleartextTrafficPermitted="false"^>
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
:: 5. Compilar frontend y sincronizar Capacitor
:: ---------------------------------------------------------
echo.
echo [5/6] Compilando web (npm run build) y sincronizando Android...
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
:: 6. Verificar si hay un telefono conectado por ADB y compilar APK
:: ---------------------------------------------------------
cd /d "%PROJECT_ANDROID%"
echo.
echo [6/6] Buscando dispositivo Android conectado...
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
    call gradlew.bat installModernoDebug
    if %errorlevel%==0 (
        echo.
        echo [LISTO] Examinator ^(moderno^) instalado correctamente en !DEVICE_ID!.
    ) else (
        echo.
        echo [AVISO] Fallo la instalacion por ADB. Generando el archivo APK...
        call :BUILD_APK
    )
) else (
    echo.
    echo [INFO] No hay dispositivo conectado/autorizado por ADB.
    echo Generando APK variante MODERNO ^(Gemini Nano / AICore^)...
    echo.
    call :BUILD_APK
)

echo.
pause
exit /b 0

:BUILD_APK
call gradlew.bat assembleModernoDebug
if %errorlevel%==0 (
    set "APK_DIR=%PROJECT_ANDROID%\app\build\outputs\apk\moderno\debug"
    echo.
    echo [LISTO] APK generado correctamente en:
    echo !APK_DIR!\app-moderno-debug.apk
    if exist "!APK_DIR!" start "" explorer "!APK_DIR!"
) else (
    echo.
    echo [ERROR] No se pudo compilar el APK. Revisa los errores de Gradle arriba.
    echo Si es una PC nueva sin Android SDK completo, instala Android Studio o el Command Line Tools.
)
exit /b %errorlevel%