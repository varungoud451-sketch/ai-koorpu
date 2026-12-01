@echo off
rem Double-click to start AI Koorpu. Close this window to stop it.
cd /d "%~dp0"
if not exist node_modules call npm install
start "" http://localhost:3000
call npm start
pause
