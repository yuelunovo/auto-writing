@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting Auto Writing...
npm run dev
pause
