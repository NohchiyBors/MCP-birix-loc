@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==========================================
echo Bitrix24 MCP - OAuth authorization
echo ==========================================
echo.
echo Portal: asco.bitrix24.kz
echo Redirect URI: http://localhost:3000/oauth/callback
echo.
echo The browser will open for authorization.
echo After authorization, the server will keep running.
echo Press Ctrl+C to stop.
echo ==========================================
echo.
node dist\index.js
echo.
echo ==========================================
echo Server stopped. Press any key to close...
pause >nul
