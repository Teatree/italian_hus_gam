@echo off
REM Translate every house's clues into Italian and Spanish (only the ones still missing).
REM Uses the local AI server for clues you wrote yourself. Safe to run again any time.
REM Add --force to redo translations that already exist, --dry-run to only show the changes.
setlocal
node "%~dp0scripts/translate-hints.mjs" --all %*
echo.
pause
