@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Installing bitrix24 into Codex CLI ===
echo.
node install-codex.mjs
echo.
echo Result saved to install-codex-output.txt
timeout /t 5 >nul
