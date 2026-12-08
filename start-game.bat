@echo off
rem One-click start for Windows: installs (first run), builds (first run), starts the server,
rem then opens the game in your browser.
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
  echo Installing packages...
  call %PM% install
)
if not exist dist\index.html (
  echo Building the game client...
  call %PM% run build
)

echo Starting Ashfall Survival on http://127.0.0.1:8080
start "" http://127.0.0.1:8080
call %TOOL% start
pause
