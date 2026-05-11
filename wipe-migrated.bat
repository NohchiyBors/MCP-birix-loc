@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo WIPE migrated smart-invoices (xmlId='invoice-*')
echo ============================================
echo Estimated: ~5 minutes for 643 records.
echo Old crm.invoice records are NOT touched.
echo.
node wipe-migrated.mjs
echo.
echo Result saved to wipe-output.txt
timeout /t 5 >nul
