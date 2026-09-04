@echo off
setlocal
cd /d "%~dp0..\.."

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js wurde nicht gefunden. Bitte Node.js 24 LTS oder neuer installieren:
  echo https://nodejs.org/
  pause
  exit /b 1
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
)

start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:4173"
npm start
pause
