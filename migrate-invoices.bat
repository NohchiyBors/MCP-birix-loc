@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo Migrate crm.invoice -^> crm.item (entityTypeId=31)
echo ============================================
echo Estimated: ~141 records, ~30-45 seconds with 200ms throttle.
echo.
node migrate-invoices.mjs
echo.
echo Result saved to migration-output.txt
timeout /t 5 >nul
