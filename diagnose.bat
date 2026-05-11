@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Bitrix24 MCP diagnostics ===
echo.

echo [1/3] Killing leftover MCP processes (3000/3001)...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3001 ^| findstr LISTENING 2^>nul') do (
  echo   killing PID %%a
  taskkill /PID %%a /F >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3000 ^| findstr LISTENING 2^>nul') do (
  echo   killing PID %%a
  taskkill /PID %%a /F >nul 2>&1
)
echo.

echo [2/3] Copying Claude Desktop's bitrix24 log to project folder...
copy /Y "%APPDATA%\Claude\logs\mcp-server-bitrix24.log" "claude-bitrix-log-tail.log" >nul 2>&1
if exist claude-bitrix-log-tail.log (
  echo   copied: claude-bitrix-log-tail.log (last 60 lines below)
  powershell -NoProfile -Command "Get-Content claude-bitrix-log-tail.log -Tail 60 | Set-Content claude-bitrix-log-tail.log -Encoding UTF8"
) else (
  echo   no log found - Claude Desktop may not have spawned MCP yet
)
echo.

echo [3/3] Running smoke-stdio test (2 sec init + 2 sec tools/list + 1 sec)...
node smoke-stdio.mjs > smoke-stdout.log 2> smoke-stderr.log
echo Exit code: %errorlevel%
echo.
echo --- smoke-stdout (truncated) ---
powershell -NoProfile -Command "if ((Test-Path 'smoke-stdout.log')) { Get-Content smoke-stdout.log | Select-Object -First 60 }"
echo.
echo --- smoke-stderr (truncated) ---
powershell -NoProfile -Command "if ((Test-Path 'smoke-stderr.log')) { Get-Content smoke-stderr.log | Select-Object -First 60 }"
echo.

echo ============================================
echo Files: claude-bitrix-log-tail.log, smoke-stdout.log, smoke-stderr.log
echo ============================================
timeout /t 8 >nul
