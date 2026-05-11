@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo Build via globally installed TypeScript
echo ============================================
echo.

where /q tsc
if errorlevel 1 (
  echo TypeScript globally not installed - installing...
  call npm install -g typescript@5.7.3 > tsc-install.log 2>&1
  if errorlevel 1 (
    echo Global TypeScript install FAILED. See tsc-install.log:
    type tsc-install.log
    pause
    exit /b 1
  )
  echo Installed.
  echo.
)

echo Compiling src/ to dist/ ...
call tsc > rebuild-stdout.log 2> rebuild-stderr.log
if errorlevel 1 (
  echo Build FAILED. stdout:
  type rebuild-stdout.log
  echo stderr:
  type rebuild-stderr.log
  pause
  exit /b 1
)
echo Build OK.
echo.

echo Killing leftover MCP processes (3000/3001)...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3001 ^| findstr LISTENING 2^>nul') do taskkill /PID %%a /F >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3000 ^| findstr LISTENING 2^>nul') do taskkill /PID %%a /F >nul 2>&1
echo.

echo Smoke test - initialize + tools/list...
node smoke-stdio.mjs > smoke-stdout.log 2> smoke-stderr.log
echo Exit code: %errorlevel%
echo.
echo Logs ready: rebuild-stdout.log rebuild-stderr.log smoke-stdout.log smoke-stderr.log
timeout /t 5 >nul
