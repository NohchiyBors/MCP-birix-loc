@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo Bitrix24 MCP - re-auth + scope verify
echo ============================================
echo.
echo [1/4] Killing any node listening on 3000/3001 (running MCP holds old tokens)...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3001 ^| findstr LISTENING 2^>nul') do (
  echo   killing PID %%a
  taskkill /PID %%a /F >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3000 ^| findstr LISTENING 2^>nul') do (
  echo   killing PID %%a
  taskkill /PID %%a /F >nul 2>&1
)
echo.
echo [2/4] Deleting old token files to force fresh OAuth...
echo   - .tokens.json (shared mirror)
if exist .tokens.json del /F /Q .tokens.json
echo   - per-machine файлы .tokens-*.json (включая OneDrive conflict-copy)
del /F /Q ".tokens-*.json" >nul 2>&1
echo.
echo [3/4] Running OAuth flow (browser will open, confirm Bitrix permissions)...
node reauth.mjs
if errorlevel 1 (
  echo OAuth failed - see message above.
  pause
  exit /b 1
)
echo.
echo [4/4] Probing all scopes...
node test-bitrix.mjs
echo.
echo Result saved to test-bitrix-output.txt
timeout /t 5 >nul
