@echo off
setlocal

set "PORT=4178"
set "APP_URL=http://localhost:%PORT%"

cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado no PATH.
  pause
  exit /b 1
)

echo Iniciando Gabriel OS Airbnb Control em %APP_URL%

powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing '%APP_URL%/api/state' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
if errorlevel 1 (
  start "Gabriel OS Airbnb Control Server" /min cmd /c "set PORT=%PORT% && node run-server.js"
  timeout /t 2 /nobreak >nul
) else (
  echo Servidor ja esta rodando.
)

start "" "%APP_URL%"

echo.
echo Sistema aberto em: %APP_URL%
pause
