@echo off
rem Starts Ashfall Survival: installs and builds on the first run, starts the
rem server in its own window, then opens the game in Chrome (or your browser).
rem Safe to run twice: if the server is already running it only opens the game.
setlocal
cd /d "%~dp0"

set "TOOL="
set "PM="
where bun >nul 2>nul && set "TOOL=bun" && set "PM=bun"
if not defined TOOL where npm >nul 2>nul && set "TOOL=node" && set "PM=npm"
if not defined TOOL (
  echo Node.js or Bun is needed to run the game server.
  echo Install Bun from https://bun.sh  ^(free, no account^)
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing packages for the first run...
  call %PM% install
)
if not exist dist\index.html (
  echo Building the game client for the first run...
  call %PM% run build
)

netstat -ano | findstr LISTENING | findstr ":8080 " >nul
if not errorlevel 1 goto open

echo Starting the Ashfall server in a separate window...
start "Ashfall Server" /min cmd /c "%PM% start"
timeout /t 3 /nobreak >nul

:open
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "http://127.0.0.1:8080"
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "http://127.0.0.1:8080"
) else (
  start "" "http://127.0.0.1:8080"
)
