@echo off
rem Makes ninja.exe again after a change in the folder server. Needs Go: https://go.dev
cd /d "%~dp0server"
go build -trimpath -ldflags "-s -w" -o ..\ninja.exe . && echo Done: newgame\ninja.exe
pause
