import { Signal } from '@brave/core';
import type { GameFlow } from './game-flow.service';
import { GraphicsSettings } from './graphics-settings.service';
/** The groups of settings a "Restore defaults" button puts back: the tabs of the pause menu and the sections of the main menu's settings (Controls has its own reset, on its screen). */
export type SettingsSection = 'game' | 'audio' | 'graphics' | 'language';
/** What the menu page shows: whether it is open, the settings the player can change, and whether the game can be closed from here. */
export interface IPauseMenuState {
    open: boolean;
    /** How much the mouse turns the view, as a multiple of what the camera was made with (1: as it is). */
    sensitivity: number;
    /** The vertical field of view of the camera, in degrees. */
    fieldOfView: number;
    /** Mouse (or stick) up looks down. */
    invertY: boolean;
    /** The size of the subtitles, as a multiple of the page's own (1: as it is). */
    subtitleSize: number;
    /** The window is fullscreen now: read from the engine's `Screen`, so that it follows whatever changed it (Esc, the system, the editor). */
    fullscreen: boolean;
    /** The player can choose fullscreen or window here: not in the editor's Play, where the window is the editor's. */
    canChooseDisplay: boolean;
    /** The master volume, 0 to 1. */
    volume: number;
    /** The music's volume, 0 to 1: the mixer's `Music` channel, which sits under the master. */
    musicVolume: number;
    /** The sound effects' volume, 0 to 1: the mixer's `FX` channel, which sits under the master. */
    fxVolume: number;
    /** The voices' volume, 0 to 1: the mixer's `Voice` channel, which sits under the master. */
    voiceVolume: number;
    /** The player changed the language and the voices of the new one are being loaded: the menu says Loading and keeps Continue off until they are ready, so the game is given back already speaking it. */
    languageBusy: boolean;
    /** The game can be closed from the menu: in the editor's Play (it stops the Play) and in an installed build (the app quits), not in a browser tab, which a page cannot close. */
    canQuit: boolean;
}
/**
 * The pause menu and the player's settings. The game holds the pointer while it is played, and the browser takes it back when the player presses Esc: that is when the menu opens (once the pointer has been
 * held at least once, so that it does not open before the first click), the game pauses, and the page in `ui/` shows the three settings and a Resume button. Clicking anywhere outside the panel holds the pointer
 * again, which closes it; so does the button, and so does Esc again (the browser does not count Esc as a gesture, and is still handling that key when the game asks, so the pointer is asked for after it: see `leave()`). The page only reads `state` and calls the methods.
 * Esc is the default of the `pause` action (the pad's Start too): the player can give it another key in the page's Controls screen, and the menu then opens and closes by that one (the browser's own Esc still lets go of the pointer, which opens it).
 * A pad never holds the pointer, so nothing is let go for the menu to hear of: its Start opens the menu by itself (`openFromPad()`), once the game runs and no other menu has the screen.
 * A rebinding that waits for a key silences the actions, so the Esc that cancels it does not close the menu; and one still waiting when the menu closes is ended with it (`close()`).
 * That hand-back is for a build (`holdPointer()`). In the editor's Play closing the menu leaves the pointer free (a screenshot, a look at the editor, with the game running and no menu): the next click on the game holds it.
 * In the editor's Play (a window) Shift+Esc is the developer asking for the mouse, not the player pausing: the menu does not open and the game goes on (`Cursor.releasedForEditor`).
 *
 * The settings are what a player chooses, so they are the game's own, kept in the Vault (`@Store`, under `settings.`) and applied when the game starts and at every change: the language (the engine's `Translate`: what
 * the player chose, else the one their system asks for when the game has it, else the project's default), the subtitles (the engine's `Subtitles`: on unless the player turned them off), the sensitivity and the field of view
 * go to the camera of the player that is on (the weapon reads them again at rest, so aiming scales from what the player chose), the volume to the master fader of the mixer (for that run only: the mixer file is
 * not written). `pausesGame` off keeps the game running behind the menu.
 *
 * Quit ends the game by where it runs, and is offered only where it can (`state.canQuit`): in the editor's Play it stops the Play and leaves fullscreen, as the editor's own Stop does (the editor itself stays open), in an
 * installed build under NW.js the app quits, and in a browser tab there is nothing a page may close, so the page does not show it. The page asks twice before it calls `quit()`, and before the `SaveGame` service's `restart()`.
 *
 * Invert Y and the field of view go to the same camera as the sensitivity. What the camera was made with is kept the first time it is seen and saved with the game (`onSave()`): a save holds the camera as the player had
 * made it, and a load that took that for the scene's own multiplied the sensitivity once more at every Continue. The player's choices are put on it, and with no choice it keeps its own.
 *
 * Display (fullscreen or window) is the engine's `Screen`: in an installed build the choice is kept and put back at the next start; in a browser tab it is only asked for when the player chooses (the browser wants a
 * gesture for it, which a start has not); in the editor's Play the window is the editor's and the choice is off (`state.canChooseDisplay`). `restoreDefaults()` forgets the player's choices of one group, so that the
 * project's own come back: the mix as it is, the camera's own values, the project's graphics and the window it opens in, the language of the system or of the project.
 *
 * The page takes the mouse and the keyboard only while a menu is open (`UISystem.interactive`): closing one hands the keyboard back to the game, which a button or a slider that was clicked would otherwise keep inside
 * the page (the mouse still reached the game through the page's pointer bridging, the keys did not: the player could aim and shoot but not walk).
 */
export declare class PauseMenu {
    flow: GameFlow;
    graphics: GraphicsSettings;
    state: IPauseMenuState;
    /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
    onChange: Signal<IPauseMenuState>;
    /** On: the game stands still while the menu is open. Off: it goes on behind it. */
    pausesGame: boolean;
    savedSensitivity?: number;
    savedFieldOfView?: number;
    savedVolume?: number;
    savedMusicVolume?: number;
    savedFxVolume?: number;
    savedVoiceVolume?: number;
    savedLanguage?: string;
    savedSubtitles?: boolean;
    savedInvertY?: boolean;
    savedSubtitleSize?: number;
    savedFullscreen?: boolean;
    private baseSensitivity;
    private baseInvertY;
    private baseFieldOfView;
    private defaultFullscreen;
    private baseGains;
    private armed;
    private pausedByMenu;
    private releaseExpected;
    private otherMenuOpen;
    private otherMenuClosedAt;
    private lockedAt;
    private lastPause;
    private listener;
    private pauseListener?;
    onStart(): void;
    onDestroy(): void;
    /** What a save keeps of this menu: what the cameras were made with (the settings themselves are the player's, in the Vault). */
    onSave(): ICameraBases;
    onRestore(data: ICameraBases): void;
    /** Another menu (the journal) has the screen: this one does not open when the pointer is let go (that is the other menu's doing, not the player's Esc) until the pointer is held again. It stays so for as many events as the browser sends, not for one. A pad's Start does not wait for the pointer (a pad may never hold it): it waits for `otherMenuClosed()`. */
    expectRelease(): void;
    /** The other menu (the journal) gave the screen back. The Start that closed it is still being heard by this menu too, whichever of the two hears it first: it does not open for it (`PAUSE_DEBOUNCE_MS`). */
    otherMenuClosed(): void;
    /** A new game starts, or the game ended and the main menu is back (`GameFlow.onSessionReset`): nothing of the last game is open, held or armed. */
    reset(): void;
    /** Opens the menu (and pauses the game, when `pausesGame`). Not while the main menu has the screen: there is no game to pause. */
    open(): void;
    /**
     * Esc closes the menu, gives the game back and takes the pointer again (the player pressed it to come back to the game). Not inside the key: the browser is still handling that Esc as the one that lets go of the
     * pointer, and gives it and drops it at once, so `Cursor.lockAfterEscape()` asks after the key, watches, asks again, and when the browser will not give a pointer that no click made, the next key that is not Esc
     * or the next click holds it. A pointer let go within a blink of being taken (`BLINK_MS`) is not taken for the player pausing, so the drops do not open the menu again. The keyboard goes back to the game with
     * `UISystem.interactive` off.
     */
    leave(): void;
    /** The Resume button: asks for the pointer again (the click that made this call counts as the player's) and closes the menu either way, so that it never traps the player: if the pointer was not given, the next click on the game gives it. */
    resume(): void;
    /**
     * A menu (this one, the journal) has closed: the pointer goes back to the game, in a build only. In the editor's Play the pointer stays free, so that the developer can take a screenshot, use the editor or look at
     * something with the game running and no menu in front: the next click on the game holds it (`Cursor.autoLockOnClick`) and Esc with it free opens the menu again. `afterEscape` is for a close made by the Esc key,
     * which the browser does not count as a gesture and is still handling: the pointer is asked for after it (`Cursor.lockAfterEscape()`).
     */
    holdPointer(afterEscape?: boolean): void;
    /** Ends the game, by where it runs: the editor's Play is stopped (and fullscreen left), an installed build quits. Nothing happens in a browser tab (`state.canQuit` is false there). The page asks the player to confirm first. */
    quit(): void;
    /**
     * The player chose a language (the menu's list, each in its own words): the game uses it at once, the pages hear of it through `Translate`, and the next start begins with it. The voices of the new language
     * are loaded before the game is given back (`AudioSource.whenLanguageReady()`): `state.languageBusy` is on meanwhile, and Continue and Esc do nothing.
     */
    setLanguage(code: string): Promise<void>;
    /** The player turned the subtitles on or off: the engine shows or hides them at once and the next start begins the same way. */
    setSubtitles(enabled: boolean): void;
    setInvertY(invert: boolean): void;
    /** The size of the subtitles, 0.8 to 1.4 in tenths: the page draws them (and its sample) with it. */
    setSubtitleSize(size: number): void;
    /** Fullscreen or window, where the player may choose (`state.canChooseDisplay`). The change is asynchronous: `state.fullscreen` follows the window itself. */
    setFullscreen(fullscreen: boolean): void;
    /** Forgets the player's choices of one group of settings: what the project ships comes back, and is what the game has from now on (until the player chooses again). */
    restoreDefaults(section: SettingsSection): Promise<void>;
    /** Puts the player's settings on the camera of the player that is on, again: a load or a restart builds a new player whose camera has what the scene was saved with. */
    reapply(): void;
    setSensitivity(value: number): void;
    setFieldOfView(degrees: number): void;
    setVolume(value: number): void;
    setMusicVolume(value: number): void;
    setFxVolume(value: number): void;
    setVoiceVolume(value: number): void;
    private close;
    private onPause;
    private openFromPad;
    private onLockChange;
    private startDisplay;
    private putFullscreen;
    private apply;
    private applyVolume;
    private eyes;
    private changed;
}
/** The cameras' own values, by component id, as a save keeps them. */
interface ICameraBases {
    sensitivity: [string, number][];
    invertY: [string, boolean][];
    fieldOfView: [string, number][];
}
export {};
