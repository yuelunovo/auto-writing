@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Auto Writing 同步服务
echo 正在启动 Auto Writing 同步服务...
echo.
node sync-server\server.mjs
if errorlevel 1 (
  echo.
  echo 启动失败，请确认已安装 Node.js。
  pause
)
