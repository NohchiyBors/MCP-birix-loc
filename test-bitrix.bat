@echo off
chcp 65001 >nul
cd /d "%~dp0"
node test-bitrix.mjs
echo.
echo Output saved to test-bitrix-output.txt
timeout /t 3 >nul
