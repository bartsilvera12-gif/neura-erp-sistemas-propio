@echo off
setlocal
set LOG_DIR=%~dp0logs
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"
set LOG=%LOG_DIR%\catalogo-%date:~-4,4%%date:~-10,2%%date:~-7,2%.log
cd /d "%~dp0..\.."
echo [%date% %time%] inicio catalogo >> "%LOG%"
call npx tsx scripts\fastrax\sync-productos.ts --confirm --page-size=200 --detail-batch=100 >> "%LOG%" 2>&1
call npx tsx scripts\fastrax\set-categorias-fotos.ts --confirm >> "%LOG%" 2>&1
echo [%date% %time%] fin catalogo exit=%errorlevel% >> "%LOG%"
