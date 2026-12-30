@echo off
REM List the houses nobody has ever played, so you can use them again on another date.
REM Copies of the same house count as one. It only reads the analytics sheet, it changes nothing.
setlocal
node "%~dp0scripts/unplayed-houses.mjs" %*
echo.
pause
