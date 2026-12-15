@echo off
REM Step 3: put Tassos into some of this house's photos with Codex, then pick which to keep.
REM Which photos: "tassos": [1, 3] in config.json. What he does: tassos-prompt.txt here
REM (made from the default the first time). A page opens with a Swap button per photo.
REM Add --only 2 to redo one photo, --pick to reopen the page, --dry-run to send nothing.
REM Forward slashes on purpose: Node accepts them on Windows and they survive copy-paste.
setlocal
set "HERE=%~dp0"
node "%~dp0../../../../scripts/add-tassos.mjs" "%HERE:~0,-1%" %*
echo.
pause
