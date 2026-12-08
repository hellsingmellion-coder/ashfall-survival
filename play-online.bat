@echo off
rem Starts the game server AND a free Cloudflare tunnel, so friends on other
rem networks can join. The tunnel window prints the public link.
rem No account, no billing, no card.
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

if not exist tools\cloudflared.exe (
  echo Downloading cloudflared ^(free tunnel tool, about 50 MB^)...
  if not exist tools mkdir tools
  curl -L --max-time 600 -o tools\cloudflared.exe https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
  if not exist tools\cloudflared.exe (
    echo Download failed. Open https://github.com/cloudflare/cloudflared/releases/latest
    echo and save cloudflared-windows-amd64.exe into the tools folder.
    pause
    exit /b 1
  )
)

netstat -ano | findstr LISTENING | findstr ":8080 " >nul
if errorlevel 1 (
  echo Starting the game server...
  start "Ashfall Server" /min cmd /c "%PM% start"
  timeout /t 4 /nobreak >nul
)

echo Starting the public tunnel...
start "Ashfall Tunnel" cmd /c "tools\cloudflared.exe tunnel --url http://127.0.0.1:8080 --no-autoupdate"

echo.
echo Wait about 10 seconds, then read the https://....trycloudflare.com link
echo in the "Ashfall Tunnel" window.
echo.
echo 1. Open the game: http://127.0.0.1:8080
echo 2. Create a room and copy the invite link in the lobby.
echo 3. If the link starts with 192.168. or 127.0.0.1, use the tunnel link
echo    instead: your tunnel link plus /?room=YOURCODE
echo.
start "" "http://127.0.0.1:8080"
pause
