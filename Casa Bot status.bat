@echo off
REM Opens Casa Bot's stats page in your browser. The page runs on the AI server all the time,
REM so there is nothing to start: this only checks it answers, then opens it.
REM Double-click "Casa Bot status.lnk" (same thing, with the Casa Bot icon).
setlocal
set "URL=http://192.168.137.54:8790/"
curl -s -o nul -m 6 "%URL%"
if errorlevel 1 (
  echo.
  echo   The Casa Bot page did not answer at %URL%
  echo   Is the AI server on, and is this PC on the home network?
  echo   If both are fine, on the server run:  systemctl --user restart casa-bot-dashboard
  echo.
  pause
  exit /b 1
)
start "" "%URL%"
