@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================
echo   智体私教 · 企业级本地后端
echo ========================================
node server.cjs
pause
