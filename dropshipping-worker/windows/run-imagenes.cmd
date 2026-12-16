@echo off
setlocal
set LOG_DIR=%~dp0logs
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"
set LOG=%LOG_DIR%\imagenes-%date:~-4,4%%date:~-10,2%%date:~-7,2%.log
cd /d "%~dp0..\.."
echo [%date% %time%] inicio imagenes >> "%LOG%"
call npx tsx scripts\fastrax\sync-imagenes-full.ts --confirm --concurrency=6 --img-max=10 >> "%LOG%" 2>&1
echo [%date% %time%] fin imagenes exit=%errorlevel% >> "%LOG%"
