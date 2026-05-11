@echo off
chcp 65001 >nul
cd /d "%~dp0"
set OUT=final-diagnose-output.txt
echo === Final diagnose === > %OUT%
echo. >> %OUT%

echo [1/4] Current claude_desktop_config.json (bitrix24 section): >> %OUT%
echo. >> %OUT%
powershell -NoProfile -Command "$cfg = Get-Content -Raw '%APPDATA%\Claude\claude_desktop_config.json' -Encoding UTF8 | ConvertFrom-Json; $cfg.mcpServers.bitrix24 | ConvertTo-Json -Depth 5" >> %OUT% 2>&1
echo. >> %OUT%

echo [2/4] Last 80 lines of mcp-server-bitrix24.log: >> %OUT%
echo. >> %OUT%
powershell -NoProfile -Command "Get-Content '%APPDATA%\Claude\logs\mcp-server-bitrix24.log' -Tail 80 -Encoding UTF8" >> %OUT% 2>&1
echo. >> %OUT%

echo [3/4] Verify .env exists in project folder: >> %OUT%
if exist .env ( echo .env: present, size: & for %%I in (.env) do echo   %%~zI bytes ) >> %OUT%
if not exist .env echo .env: MISSING - this would break dotenv >> %OUT%
echo. >> %OUT%

echo [4/4] Verify .tokens.json exists: >> %OUT%
if exist .tokens.json ( for %%I in (.tokens.json) do echo .tokens.json: present, size %%~zI bytes ) >> %OUT%
if not exist .tokens.json echo .tokens.json: MISSING - server would try to OAuth interactively >> %OUT%
echo. >> %OUT%

echo Done. Output saved to %OUT%
type %OUT%
echo.
timeout /t 8 >nul
