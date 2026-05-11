@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo Migrate PRODUCT_ROWS: crm.invoice -^> smart-invoice
echo ============================================
echo Estimated: ~152 smart-invoices, 2-3 calls each, ~60-90 seconds
echo.
node migrate-products.mjs
echo.
echo Result saved to migrate-products-output.txt
timeout /t 5 >nul
