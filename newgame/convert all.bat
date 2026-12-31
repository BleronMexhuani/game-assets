@echo off
rem Turns all old pictures (jutsu, hair, weapons, clothes, enemies, pets, missions ...) into .json.gz files at once.
rem This is not needed to play: the game makes each picture when it is first used. After this nothing has to be made while you play.
title Converting all pictures - this takes some minutes and about 600 MB
cd /d "%~dp0"
for %%f in (scenes actions maps npc icons mission pets enemies skills items) do "..\node\node.exe" convert\convert.js %%f
echo Done.
pause
