@echo off
title Ninja Saga, the new game - close this window to stop
cd /d "%~dp0newgame"
if not exist "ninja.exe" goto missing
ninja.exe -open
pause
exit /b
:missing
echo ninja.exe is missing. Unpack the whole ZIP first, or run newgame\build.bat (needs Go from https://go.dev).
pause
