@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Installing bitrix24 into Claude Desktop ===
echo.
node install-claude-desktop.mjs
echo.
echo Result saved to install-output.txt
timeout /t 5 >nul
