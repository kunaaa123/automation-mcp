@echo off
echo Starting Lark Gateway...
start "Lark Gateway" /min cmd /c "node C:\Users\Gnis_ha\Desktop\AG\lark-gateway\dist\index.js"
timeout /t 4 >nul
echo Starting Ngrok Tunnel...
start "Ngrok Tunnel" cmd /c "ngrok http 3000"
echo.
echo Done! Check the Ngrok window for your public URL.
echo Add /webhook to the URL and update Lark Event Subscriptions.
pause
