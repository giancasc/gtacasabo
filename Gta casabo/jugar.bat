@echo off
setlocal
cd /d "%~dp0"
title GTA Casabo - Servidor Local

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" %*
if errorlevel 1 (
    echo.
    echo [ERROR] No se pudo iniciar el servidor local.
    pause
)
exit /b %errorlevel%
