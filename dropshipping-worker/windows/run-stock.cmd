@echo off
setlocal
set LOG_DIR=%~dp0logs
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"
set LOG=%LOG_DIR%\stock-%date:~-4,4%%date:~-10,2%%date:~-7,2%.log
cd /d "%~dp0..\.."
echo [%date% %time%] inicio stock >> "%LOG%"
call npx tsx scripts\fastrax\sync-stock-precio.ts --confirm >> "%LOG%" 2>&1
echo [%date% %time%] fin stock exit=%errorlevel% >> "%LOG%"
