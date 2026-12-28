@echo off
title Revision - Private Study Server (PC + Mobile)
cd /d "%~dp0"

if not exist ".env.local" (
  echo [!] .env.local not found!
  echo Create .env.local in this folder with:
  echo GEMINI_API_KEY=your_key_here
  echo.
  pause
  exit /b 1
)

echo Starting Revision privately on your local network (PC + Mobile)...
echo PC URL:     http://localhost:3000
echo Mobile URL: Open "Sync / Account" on PC to see your phone's Wi-Fi URL.
echo.
start "" http://localhost:3000
npm run host
