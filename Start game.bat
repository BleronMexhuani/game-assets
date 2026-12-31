@echo off
title Offline game - close this window to stop
cd /d "%~dp0"
if not exist "node\node.exe" goto unpack
if not exist "KodaAsset\web\koda.swf" goto unpack
if not exist "KodaAsset\server\characters.json" copy /y "save\start.json" "KodaAsset\server\characters.json" >nul
cd ninja-saga-offline
"..\node\node.exe" relay.js --web %*
pause
exit /b
:unpack
echo Some files are missing. Unpack the whole ZIP first (right-click, Extract All), then start this file from the new folder.
pause
