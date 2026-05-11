@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Fixing claude_desktop_config + diagnostic run ===
echo.
echo [1/3] Updating Claude Desktop config (adding cwd)...
node install-claude-desktop.mjs
echo.
echo [2/3] Killing standalone MCP (3000/3001) to avoid token-race with Claude Desktop's MCP...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3001 ^| findstr LISTENING 2^>nul') do (
  echo   killing PID %%a
  taskkill /PID %%a /F >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3000 ^| findstr LISTENING 2^>nul') do (
  echo   killing PID %%a
  taskkill /PID %%a /F >nul 2>&1
)
echo.
echo [3/3] Smoke-test: запускаем dist/index.js со stdio в той же среде, что Claude Desktop, и шлём initialize...
echo (если процесс падает - увидим stderr; если живой - увидим JSON-ответ initialize)
echo.
node smoke-stdio.mjs > smoke-stdout.log 2> smoke-stderr.log
echo Exit code: %errorlevel%
echo.
echo Stdout:
type smoke-stdout.log
echo.
echo Stderr:
type smoke-stderr.log
echo.
echo ============================================
echo Все логи в smoke-stdout.log / smoke-stderr.log / install-output.txt
echo Дальше: полностью закрой Claude Desktop через трей (Quit) и открой снова.
echo ============================================
timeout /t 10 >nul
