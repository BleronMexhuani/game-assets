@echo off
rem Turns all old pictures (jutsu, hair, weapons, clothes, enemies, pets, missions ...) into .json.gz files at once.
rem This is not needed to play: the converted pictures are already in the folder assets, and the game makes a missing one by itself.
title Converting all pictures - this takes some minutes and up to 600 MB
cd /d "%~dp0"
for %%f in (scenes actions maps npc icons mission pets enemies skills items) do "..\node\node.exe" convert\convert.js %%f
echo Done.
pause
