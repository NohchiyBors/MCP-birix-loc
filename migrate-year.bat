@echo off
chcp 65001 >nul
cd /d "%~dp0"
setlocal

set "YEAR=%1"
if "%YEAR%"=="" (
  echo Usage: migrate-year.bat YYYY
  echo   example: migrate-year.bat 2025
  pause
  exit /b 1
)

echo ============================================
echo Year-batch migration: %YEAR%
echo ============================================
echo Steps: 1) migrate-invoices  2) fix-invoices  3) migrate-products
echo Token auto-refresh enabled. Idempotent.
echo.

set YEAR=%YEAR%

echo [Step 1/3] migrate-invoices.mjs (year %YEAR%)...
node migrate-invoices.mjs
echo.

echo [Step 2/3] fix-invoices.mjs (year %YEAR%)...
node fix-invoices.mjs
echo.

echo [Step 3/3] migrate-products.mjs (all xmlId='invoice-*', idempotent)...
node migrate-products.mjs
echo.

echo ============================================
echo Year %YEAR% migration done.
echo Logs: migration-output.txt, fix-output.txt, migrate-products-output.txt
echo ============================================
endlocal
timeout /t 5 >nul
