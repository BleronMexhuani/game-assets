# The new game

The old game without Flash: a small server (`server`, Go) that plays the original rules, and a page (`web`) that draws the original pictures.
Start it with `Start new game.bat` in the folder above. It runs at `http://127.0.0.1:8100` and needs no internet.

## What is there

- Characters, elements, ranks and level caps; the Academy, the Shop and the Style Shop
- Fights with the original rules: practice, Hunting House, Arena, Events
- **Mission Room**: all 232 missions of the old table, with the Chunin, Jounin, Special Jounin and Ninja Tutor exams, daily missions and festivals
- Admin (F2): change or make jutsu, enemies, gear, items, hairstyles and events, and set the difficulty

## Missions

`server/mission.go` runs the original code of each mission (`mission_*.swf`) together with the original class `Mission`.
They decide what comes next, and the page (`web/mission.js`) shows it: talking, a map to walk on, the run through the forest, a film, a fight.
Rewards, levels and what must be done first come from the original table. A lost or abandoned mission can be started again.

The mini games of the old missions were Flash programs of their own. `web/games.js` has eight new ones in their place
(written test, hand seals, pairs, seal code, odd one out, targets, balance, trap field). The written test asks the original questions.

Eight files of the Special Jounin exam (msn209-212, msn235-238) have lost the list of where their doors lead. `mend` in `mission.go` puts it back.

## Pictures

The browser cannot read `.swf`. `convert/convert.js` turns each one into a `.json.gz` in `assets`. The game does this by itself when a
picture is first used. `convert all.bat` makes all of them at once (some minutes, about 600 MB). `assets` is not uploaded: every PC makes its own.

## After a change in `server`

`build.bat` makes `ninja.exe` again (needs Go). Tests: `go test ./...` in `server`. `TestAllMissions` plays every mission from start to end.
