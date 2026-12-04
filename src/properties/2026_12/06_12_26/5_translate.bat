@echo off
REM Step 5: translate this house's clues into Italian and Spanish.
REM Only clues still missing a language are touched, so run it after you add or change a hint.
REM Changed the English of a clue that was already translated? Delete its "it"/"es" first,
REM or run this with --force. Needs the local AI server for clues you wrote yourself.
REM Forward slashes on purpose: Node accepts them on Windows and they survive copy-paste.
setlocal
set "HERE=%~dp0"
node "%~dp0../../../../scripts/translate-hints.mjs" "%HERE:~0,-1%" %*
echo.
pause
