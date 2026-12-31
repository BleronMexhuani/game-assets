# game-assets

The offline game with all changes, ready to run on a Windows PC. **Private: for the owner of this repo only.** The game files belong to the maker of the original game, so do not make this repo public or share it.

## Play

1. On this page: **Code -> Download ZIP** (about 1.2 GB).
2. Right-click the ZIP -> **Extract All**. Use a short place, such as `C:\game`.
3. Double-click **Start game.bat**. The game opens in your browser at `http://127.0.0.1:8090/`.
4. To stop, close the black window.

Nothing needs to be installed. The game answers only to the PC it runs on, and plays without internet.

## Your character

`save/start.json` is a copy of your character. It is used the first time you start.
After that your save is `KodaAsset/server/characters.json` on that PC. Each PC has its own save.
To move it: close the game on both PCs, then copy that one file over.

## What is inside

- `KodaAsset/web` - the game files
- `KodaAsset/server` - the game's own server, with the fixes
- `ninja-saga-offline` - starts the game and adds the changes: New Year event, snow, resets, Shisui's Susanoo (3 versions), new gear
- `newgame` - the new game without Flash, with its converted pictures (see `newgame/README.md`)
- `node` - Node.js 24.12.0, the program that runs it (https://nodejs.org, MIT licence)
