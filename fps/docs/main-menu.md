# The way into the game: boot, title, main menu, settings, saves, licences

The kit starts on `boot.scn`, not on a level. A game that reaches the player through a title screen and a main menu gets there with the parts below; a project that wants to start straight on a level (the editor's Play on `main.scn`) needs none of them, and the service stays out of the way when the scenes it loads have no `GameFlowConfig`.

## The parts

| Part | What it does |
|---|---|
| `assets/scenes/boot/boot.scn` | The persistent scene (never unloaded): a `GameFlowConfig`, the entity that plays the menu music. The project starts on it (`project.json` > `build.scene.start`). |
| `assets/scenes/menu/menu.scn` | The backdrop behind the title and the main menu: a camera and an Audio Listener. Loaded on top of `boot` while the menu is up, unloaded when a level starts. |
| `GameFlowConfig` (`scripts/flow/`) | Says WHAT: the game's title, the menu scene, the first level (`main.scn`), the menu music, the interface sounds, how long the intro lasts. |
| `GameFlow` service | Says HOW: the phases `intro > title > menu > loading > entering > playing`, the screens `main`, `settings`, `saves`, `licenses`, the keyboard and pad focus, loading the level in the background, going back to the menu (`returnToMenu()`), resetting the services when a session ends (`onSessionReset`). |
| `GameInfo` | The version and copyright (Project Settings) and which optional pictures are in `ui/art/`. |
| `Credits` | Reads `ui/credits.json` every time the Licences page opens. |
| `GraphicsSettings` | The graphics choices the project lets the player make (Project Settings > Player Graphics), as rows. |
| `MenuInput` | Moves a gamepad's steps to the menu while a menu is open. |
| `UiSounds` | The interface sounds (`assets/audio/ui/`, placeholders made by `tools/sounds/ui.py`). |
| `PauseMenu`, `SaveGame` | Grew: the settings, the campaigns, the cards of Continue, deleting a save by holding. |
| `ui/menu.css`, `ui/menu.js`, `ui/menu-choice.js` | The page. `index.html` holds its markup (`#flow`). |
| `audio-mixer.json` | Master, Music, FX and Voice channels. `tools/set-audio-outputs.py` routes every Audio Source to one (run it again after adding sounds; `--check` only reports). |

## What the player sees

- **Intro**: black, then `ui/art/studio-logo.png` fades in and out. With no file there is no intro beat and the title comes at once.
- **Title**: the title (or `ui/art/title-logo.png`) large at the left, "Press any key" beneath, the version at the bottom right, the copyright at the bottom left.
- **Main menu**: Continue (off with no save), New Game, Settings, Quit (only where the game can quit), and a small Licences link at the bottom right.
- **Settings**: one page that scrolls, a section index at the left (Audio, Graphics, Game, Language, Controls). Rows are label left, control right. Up to three short values are a segmented control, a longer list is a dropdown, an amount is a slider. Each section has Restore defaults, which asks twice. Controls opens the kit's own Controls screen.
- **Continue**: a grid of three columns of cards (picture, name, campaign, date, health) and a delete button on each, held for a second.
- **Pause menu** (in a level): keeps its look, plus **Settings** (the same page, over the pause menu) and **Quit to main menu** (asks twice).

## Making it yours

- **Look**: the tokens at the top of `ui/menu.css` (colours, radius, font, edge). Nothing there reads `hud.css`.
- **Pictures**: `ui/art/` (see its README). A file that is not there is not drawn and not requested.
- **Title**: the `Title` field of the `GameFlowConfig` on the Game Flow entity of `boot.scn` (it ships as "Your Game"). Version and copyright come from Project Settings.
- **Music and sounds**: the `GameFlowConfig` on the `Game Flow` entity of `boot.scn`; Menu Music is an Audio Source on the entity beside it, with no clip in the kit.
- **Another first level**: `First Level` on the `GameFlowConfig`.
- **Credits and licences**: `ui/credits.json`: `{ "sections": [...], "licenses": [...] }`, each block `{ "heading", "lines", "rows": [[role, name]], "note" }`, `{{ keys }}` allowed. `sections` is the team (not drawn while empty), `licenses` is what the project owes to others. Keep the 100STYLE credit and link while the kit's animation is in the game.
- **Settings the player can change** are the game's own, kept in the Vault under `settings.*`; the graphics list is Project Settings > Player Graphics; the languages are the `.lang` files.
- **Keys and pad**: Up/Down/Left/Right move, Enter or A chooses, Esc or B goes back; the page stays usable by pointer alone.

## Things to know

- Anything that must be forgotten when a session ends (a service holding the game's state) listens to `GameFlow.onSessionReset` (`@Inject('GameFlow')` by name where the two services refer to each other).
- The HUD is hidden while the flow is up (`body.-flow`) and when no player is in the scenes that are on (`body.-empty`).
- The brightness calibration, the credits roll and an ending screen are not part of the kit.
