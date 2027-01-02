@echo off
"%~1" -c "import httpx" >nul 2>&1
if not errorlevel 1 exit /b 0

echo Instalando httpx en el entorno del servidor...
"%~1" -m pip install "httpx>=0.24.0"
if errorlevel 1 (
    echo ERROR: No se pudo instalar httpx. Revisa la conexion a internet.
    exit /b 1
)
"%~1" -c "import httpx" >nul 2>&1
if errorlevel 1 (
    echo ERROR: httpx se instalo, pero no se puede importar.
    exit /b 1
)
exit /b 0
