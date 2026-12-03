@echo off
rem Double-click to put AI Koorpu online for the judges (free Cloudflare link, no account needed).
rem It starts the app in its own window, then opens the public link here.
rem Look for the line "https://....trycloudflare.com" below: that is the website address to share.
rem Close both windows to take the site offline. The address is new every time.
cd /d "%~dp0"
if not exist node_modules call npm install
start "AI Koorpu app" cmd /c "npm start"
echo Starting the app, please wait...
timeout /t 15 /nobreak >nul
echo.
echo ================================================================
echo   Your website address is the https://....trycloudflare.com line
echo   below. Wait about 20 seconds after it appears, then open it.
echo ================================================================
echo.
"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --no-autoupdate --protocol http2 --url http://localhost:3000
pause
