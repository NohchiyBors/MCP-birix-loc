@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Copying fresh Claude Desktop bitrix24 log to project folder...
copy /Y "%APPDATA%\Claude\logs\mcp-server-bitrix24.log" "claude-bitrix-log-fresh.log" >nul 2>&1
if exist claude-bitrix-log-fresh.log (
  echo OK - copied claude-bitrix-log-fresh.log
  powershell -NoProfile -Command "$c = Get-Content claude-bitrix-log-fresh.log -Tail 80; $c | Out-File -FilePath claude-bitrix-log-fresh-tail.log -Encoding UTF8"
  echo Tail saved to claude-bitrix-log-fresh-tail.log
) else (
  echo FAIL - log not found at %APPDATA%\Claude\logs\mcp-server-bitrix24.log
)
timeout /t 3 >nul
