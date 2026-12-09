import { Signal } from '@brave/core';
import type { GameFlowConfig } from '../scripts/flow/game-flow-config';
import { Credits } from './credits.service';
import { GraphicsSettings } from './graphics-settings.service';
import { MenuInput } from './menu-input.service';
import { PauseMenu } from './pause-menu.service';
import { SaveGame } from './save-game.service';
import { UiSounds } from './ui-sounds.service';
/** Where the game is: the intro (black, then the studio logo when the project has one), the title ("press any key"), the main menu, a level being loaded, the screen fading out over a game that has begun, or the game itself. */
export type GameFlowPhase = 'intro' | 'title' | 'menu' | 'loading' | 'entering' | 'playing';
/** Which page is up: the main menu's list, the settings, the saves Continue offers, or the licences. */
export type GameFlowScreen = 'main' | 'settings' | 'saves' | 'licenses';
/** One row of the page that is up: what it is called (the page's words are its own, by this id) and whether it can be used now. */
export interface IGameFlowItem {
    id: string;
    enabled: boolean;
}
/** What the page shows: where the game is, the rows of the screen with the one the keyboard or the pad is on, and what the menu can do. */
export interface IGameFlowState {
    /** The game's title, from the `GameFlowConfig`. */
    title: string;
    phase: GameFlowPhase;
    screen: GameFlowScreen;
    items: IGameFlowItem[];
    /** The row the keyboard or the pad is on, an index into `items`. */
    focus: number;
    /** There is a save to continue from. */
    canContinue: boolean;
    /** A `GameFlowConfig` is in the scenes: the pause menu has a way back to the main menu. */
    canReturn: boolean;
    /** The settings page is up over the pause menu of a game that is being played (`openPauseSettings()`), not over the main menu. */
    pauseSettings: boolean;
    /** The Controls screen (the keys the player can change) is over the settings. */
    controls: boolean;
    /** A drop-down list of the settings is open: the keys and the pad are its own. */
    list: boolean;
    /** How many steps the keyboard and the pad have scrolled the licences (the page scrolls by the difference). */
    licensesScroll: number;
    /** Which opening of the licences this is: the page draws the data the `Credits` service has for it. */
    creditsVisit: number;
    /** The row that was asked once and waits for the second ask (Quit, a Restore defaults), or empty. */
    confirming: string;
    /** The first level is built and waiting, so New Game is at once. */
    levelReady: boolean;
    /** What the last thing that went wrong said ("The save could not be loaded"), or empty. */
    message: string;
    /** The seconds of the intro the page plays (the project's, from the `GameFlowConfig`). */
    introBlackSeconds: number;
    introLogoSeconds: number;
    /** The game has started (this service's own `onStart()`, once per Play). Until then the page shows no HUD: the editor keeps the page of the last Play on screen when a new Play begins, and its HUD would show for as long as the scenes take to start. */
    started: boolean;
    /** A player is in the scenes that are on (a root entity that is on with a `PlayerMovement`, as the pause menu finds it): there is a game to show. With none (the editor's Play with no scene open, a scene that is only a camera, a level that was unloaded) the page shows nothing of it. Taken from the scenes at every change of the state and at every frame, so a level that arrives later brings the HUD in by itself. */
    hasPlayer: boolean;
    /** The seconds the curtain keeps its black over a game that has begun (the menu's music goes down in them), and the seconds it takes to lift after. The page sets them on the curtain. */
    enterHoldSeconds: number;
    enterLiftSeconds: number;
}
/**
 * The way into the game and the way out of it: the intro, the title, the main menu, the level, and back to the menu. The PERSISTENT scene (`boot`, the project's start scene, never unloaded) holds a `GameFlowConfig` that says what
 * is what; this is how it is done. The menu's backdrop (`menu`) and a level (`main`) are scenes loaded on top of it and unloaded again, so a level brings its own player and with no level there is nothing to switch off.
 *
 * The phases, in order: `intro` (black, then the studio logo: the page plays it) -> `title` (the name of the game and "press any key") -> `menu` (Continue, New Game, Settings, Quit, and the small Licences link) -> `loading`
 * (only while the level is not ready yet) -> `entering` (the screen lifts off a game that has begun) -> `playing`. "Quit to main menu" of the pause menu takes `playing` back to `menu`: the level is unloaded, the backdrop and
 * the music come back, and the session is reset.
 *
 * Services live for the whole Play, so what they keep of one game would carry into the next: `onSessionReset` says "a new game starts or the game went back to the menu", and each service that keeps game state clears itself on it (the
 * Hud, the Inventory, the Journal, the pause menu and the saves' page).
 *
 * The title takes any key, a click or a pad button; the menu takes the arrows, Enter, Esc, the mouse, and the pad's D-pad, A and B (the project has no menu actions of its own, so these are fixed: see `docs/main-menu.md`).
 * A row of the settings that is a drop-down is changed with Left and Right and opened with Enter or A (`onListRequest`); while a list or the Controls screen is up the page moves through it itself (`MenuInput`).
 * On the saves screen the cards are a grid: Left and Right go from card to card, Up and Down from line to line, and the delete button of a card is reached with the key that goes down from it; a save is deleted by HOLDING its
 * button (Enter, A or the pointer: `SaveGame.holdDelete()`). The key that leaves the title is also the gesture that lets a browser tab play sound, so the music starts there (and earlier, where the engine allows).
 *
 * The settings page is also the pause menu's: `openPauseSettings()` shows it over a game that is paused, and the step back (Esc, B, its Back) returns to the pause menu.
 *
 * With no `GameFlowConfig` in the scenes (the editor's Play on a level, a project that does not use this) the service does nothing about the phases: the phase is `playing` from the start.
 */
export declare class GameFlow {
    pauseMenu: PauseMenu;
    graphics: GraphicsSettings;
    saveGame: SaveGame;
    input: MenuInput;
    sounds: UiSounds;
    credits: Credits;
    state: IGameFlowState;
    /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
    onChange: Signal<IGameFlowState>;
    /** Enter or the pad's A on a row that is a drop-down: the page opens its list. */
    onListRequest: Signal<{
        id: string;
    }>;
    /** A new game starts, or the game went back to the menu: every service that keeps what one game did clears it. */
    onSessionReset: Signal<any>;
    private config;
    private persistentScene;
    private bringingBack;
    private began;
    private busy;
    private musicFade?;
    private musicRest?;
    private musicGainTimer;
    private musicStopTimer;
    private carried?;
    private menuMusicAuthored;
    private levelLoad;
    private confirmTimer;
    private introTimer;
    private leftSettingsAt;
    private saved;
    private keyListener?;
    private keyUpListener?;
    private padListeners;
    onStart(): void;
    onUpdate(): void;
    onDestroy(): void;
    /** What a `GameFlowConfig` says. Called when the scenes start and again when a load builds them again (the new component replaces the one that went). */
    configure(config: GameFlowConfig): void;
    /** A `GameFlowConfig` went (its scene was unloaded): the service lets go of it, unless a newer one already took its place. */
    release(config: GameFlowConfig): void;
    /** The game is being played: the page shows its HUD, the pause menu may open. */
    isPlaying(): boolean;
    /** The settings page is the pause menu's, or was a moment ago: the pause menu leaves its Esc to it (`PauseMenu`). */
    ownsPause(): boolean;
    /** The intro is over (the page played it, or the player skipped it). */
    introDone(): void;
    /** A key, a click or a button on the title gives way to the menu. On the intro it is not a skip (the studio's intro is played whole): it is only the gesture that lets a browser tab play sound. */
    skip(): void;
    /** A row was asked for (a click, Enter, the pad's A). Quit and a Restore defaults ask twice; a drop-down row has its list opened. A delete button is not asked for but held, so a click on one does nothing here. */
    activate(id: string): void;
    /** The row under the pointer is the one the keyboard is on too. */
    setFocus(index: number): void;
    /** The step back: an open list closes (the page does it), the Controls screen closes, the settings, the saves and the licences give way to the main page (the settings of the pause menu, to the pause menu). */
    back(): void;
    /** The pause menu's Settings: the settings page opens over the paused game, and its step back returns to the pause menu. */
    openPauseSettings(): void;
    /** The settings of the pause menu are left (`back()`, or the pause menu closed under them). */
    closePauseSettings(toPause: boolean): void;
    /** "Quit to main menu" of the pause menu: the level is left for the menu. Asked twice by the page. */
    returnToMenu(): Promise<void>;
    /** The Controls screen (the page has it, in the pause menu's panel) opens or closes; the pad and the arrows are the page's meanwhile (`MenuInput`), so they do not move the rows under it. */
    openControls(open: boolean): void;
    /** The page opened or closed a drop-down list of the settings: while it is open the pad and the arrows are its own, as on the Controls screen. */
    openList(open: boolean): void;
    /** A key of the keyboard, by its `KeyboardEvent.code`: the page sends the ones it hears while it holds the focus, the game hears the rest (`onStart()`). */
    key(code: string): void;
    /** Starts a new game: the session is reset and the first level is brought up (it is already built when it had the time) and activated. */
    newGame(): Promise<void>;
    /**
     * Loads a save and plays it: the slot the player chose on the saves screen, or the most recent of any slot when none is named. The scenes are the save's: the preloaded level and the backdrop go with the swap. A save that
     * cannot be loaded leaves the player on the saves screen, with what went wrong said, to choose another.
     */
    continueGame(slot?: string): Promise<void>;
    private bringBackPersistentScene;
    private leaveLevel;
    private openLicenses;
    private checkMenuMusic;
    private begin;
    private listen;
    private act;
    private menuStep;
    private inMenu;
    private enterMenu;
    private refreshContinue;
    private afterRemove;
    private openSaves;
    private level;
    private holdBackCameras;
    private play;
    private settled;
    private after;
    private grabPointer;
    private curtainDown;
    private fadeMusic;
    private silenceMusic;
    private carryMusic;
    private putMusicBack;
    private releaseCarried;
    private giveBackMusicGain;
    private cancelMusicFade;
    private bringMusicBack;
    private showBackdrop;
    private refreshBackdrop;
    private removeBackdrop;
    private backdrop;
    private levels;
    private resetSession;
    private startMusic;
    private silenceRestoredMusic;
    private keepMenuMusicAsAuthored;
    private stopMusic;
    private setPhase;
    private show;
    private rebuild;
    private rows;
    private move;
    private moveSaves;
    private confirm;
    private adjust;
    private isList;
    private isToggle;
    private cycle;
    private isSecond;
    private graphicsOption;
    private valueOf;
    private change;
    private restoreDefaults;
    private nextLanguage;
    private ask;
    private clearConfirm;
    private changed;
}
