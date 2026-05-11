@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo Fix smart-invoices: closedate +10d, stageId remap
echo ============================================
echo.
node fix-invoices.mjs
echo.
echo Result saved to fix-output.txt
timeout /t 5 >nul
