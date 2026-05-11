@echo off
setlocal
cd /d "%~dp0"
if not exist dist\index.js (
  echo dist\index.js not found, building...
  call npm run build || goto :err
)
set MCP_TRANSPORT=http
node dist\index.js
goto :eof
:err
echo build failed, see output above
pause
exit /b 1
