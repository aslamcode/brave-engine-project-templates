import { AudioMixerSystem, AudioSource, BraveEngine, BraveEngineModeEnum, Camera, Cursor, Entity, FirstPersonCamera, IAudioMixerChannel, Inject, Input, InputDeviceEnum, PlayerMovement, Project, Screen, Service, Signal, Store, Subtitles, Translate, UISystem } from '@brave/core';
import { MIXER_FX, MIXER_MUSIC, MIXER_VOICE } from '../scripts/shared/sound';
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

const SENSITIVITY = { min: 0.2, max: 3, start: 1 };
const FIELD_OF_VIEW = { min: 50, max: 110, start: 60 };
const SUBTITLE_SIZE = { min: 0.8, max: 1.4, start: 1 };
const VOLUME_SILENCE_DECIBELS = -80;
// A pointer let go within this many milliseconds of being taken is not the player pausing: it is the browser dropping a lock it had only just given (the Esc that closed a menu, still being handled as the key that lets
// go of the pointer: `Cursor.lockAfterEscape()` asks again once it is done), and the menu must not open for it.
const BLINK_MS = 400;
// A pause that comes twice at once (the page of the menu forwards the Esc and the window hears it) is one.
const PAUSE_DEBOUNCE_MS = 200;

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
@Service()
export class PauseMenu {

  @Inject('GameFlow') flow!: GameFlow;
  @Inject(GraphicsSettings) graphics!: GraphicsSettings;

  state: IPauseMenuState = { open: false, sensitivity: SENSITIVITY.start, fieldOfView: FIELD_OF_VIEW.start, invertY: false, subtitleSize: SUBTITLE_SIZE.start, fullscreen: false, canChooseDisplay: false, volume: 1, musicVolume: 1, fxVolume: 1, voiceVolume: 1, languageBusy: false, canQuit: false };

  /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
  onChange = new Signal<IPauseMenuState>();

  /** On: the game stands still while the menu is open. Off: it goes on behind it. */
  pausesGame = true;

  @Store({ prefix: 'settings', customName: 'mouseSensitivity' }) savedSensitivity?: number;
  @Store({ prefix: 'settings', customName: 'fieldOfView' }) savedFieldOfView?: number;
  @Store({ prefix: 'settings', customName: 'volume' }) savedVolume?: number;
  @Store({ prefix: 'settings', customName: 'musicVolume' }) savedMusicVolume?: number;
  @Store({ prefix: 'settings', customName: 'fxVolume' }) savedFxVolume?: number;
  @Store({ prefix: 'settings', customName: 'voiceVolume' }) savedVoiceVolume?: number;
  @Store({ prefix: 'settings', customName: 'language' }) savedLanguage?: string;
  @Store({ prefix: 'settings', customName: 'subtitles' }) savedSubtitles?: boolean;
  @Store({ prefix: 'settings', customName: 'invertY' }) savedInvertY?: boolean;
  @Store({ prefix: 'settings', customName: 'subtitleSize' }) savedSubtitleSize?: number;
  @Store({ prefix: 'settings', customName: 'fullscreen' }) savedFullscreen?: boolean;

  // The player's camera as the scene made it (what a multiple of sensitivity is a multiple of, and what comes back with the defaults), by the id of the component: a load or a restart builds the camera again with the
  // same id and what the menu had made of it, so the camera itself cannot say what it was made with. Saved with the game for the same reason.
  private baseSensitivity = new Map<string, number>();
  private baseInvertY = new Map<string, boolean>();
  private baseFieldOfView = new Map<string, number>();
  // The window the game opened in, before the player's choice went on it: what "Restore defaults" gives back.
  private defaultFullscreen = false;
  // The gain each channel had in the mixer when the player's volumes were first put on it (what the project's mix says, in decibels): a volume is a step down from that, never a replacement of it.
  private baseGains = new Map<string, number>();
  private armed = false;
  private pausedByMenu = false;
  private releaseExpected = false;
  private otherMenuOpen = false;
  private otherMenuClosedAt = -Infinity;
  private lockedAt = -Infinity;
  private lastPause = -Infinity;
  private listener = () => this.onLockChange();
  private pauseListener?: Parameters<typeof Input.removeListner>[0];

  onStart() {
    this.state.sensitivity = this.savedSensitivity ?? SENSITIVITY.start;
    this.state.volume = this.savedVolume ?? 1;
    this.state.musicVolume = this.savedMusicVolume ?? 1;
    this.state.fxVolume = this.savedFxVolume ?? 1;
    this.state.voiceVolume = this.savedVoiceVolume ?? 1;
    this.state.canQuit = canQuitHere();
    this.state.invertY = this.savedInvertY ?? false;
    this.state.fieldOfView = this.savedFieldOfView ?? FIELD_OF_VIEW.start;
    this.state.subtitleSize = this.savedSubtitleSize ?? SUBTITLE_SIZE.start;
    this.startDisplay();
    this.apply();
    // Only a choice of the player is kept: a system that happens to ask for a language is no choice, and the game follows it again next time.
    const language = this.savedLanguage ?? Translate.systemLanguage;
    if (language) Translate.language = language;
    Subtitles.enabled = this.savedSubtitles ?? true;
    document.addEventListener('pointerlockchange', this.listener);
    // The `pause` action (Esc by default) while the menu is open closes it. The Esc that opened it was the browser's (it let the pointer go and the key never reached the page), and a key held down repeats without being a new press (`down` skips those).
    this.pauseListener = Input.action('pause').down(event => this.onPause(event.device));
    // The main menu (the `GameFlow` service) has the page while it is up; the game only has it from the moment it is played.
    UISystem.interactive = !this.flow.isPlaying();
    this.flow.onSessionReset.on(() => this.reset(), this);
    this.changed();
  }

  onDestroy() {
    document.removeEventListener('pointerlockchange', this.listener);
    if (this.pauseListener) Input.removeListner(this.pauseListener);
    this.pauseListener = undefined;
    this.pausedByMenu = false;
    UISystem.interactive = true;
  }

  /** What a save keeps of this menu: what the cameras were made with (the settings themselves are the player's, in the Vault). */
  onSave(): ICameraBases {
    return { sensitivity: [...this.baseSensitivity], invertY: [...this.baseInvertY], fieldOfView: [...this.baseFieldOfView] };
  }

  onRestore(data: ICameraBases): void {
    this.baseSensitivity = new Map(data?.sensitivity ?? []);
    this.baseInvertY = new Map(data?.invertY ?? []);
    this.baseFieldOfView = new Map(data?.fieldOfView ?? []);
  }

  /** Another menu (the journal) has the screen: this one does not open when the pointer is let go (that is the other menu's doing, not the player's Esc) until the pointer is held again. It stays so for as many events as the browser sends, not for one. A pad's Start does not wait for the pointer (a pad may never hold it): it waits for `otherMenuClosed()`. */
  expectRelease(): void {
    this.releaseExpected = true;
    this.otherMenuOpen = true;
  }

  /** The other menu (the journal) gave the screen back. The Start that closed it is still being heard by this menu too, whichever of the two hears it first: it does not open for it (`PAUSE_DEBOUNCE_MS`). */
  otherMenuClosed(): void {
    this.otherMenuOpen = false;
    this.otherMenuClosedAt = performance.now();
  }

  /** A new game starts, or the game ended and the main menu is back (`GameFlow.onSessionReset`): nothing of the last game is open, held or armed. */
  reset(): void {
    this.close();
    this.armed = false;
    this.releaseExpected = false;
    this.otherMenuOpen = false;
    this.otherMenuClosedAt = -Infinity;
    this.lockedAt = -Infinity;
    this.baseSensitivity.clear();
    this.baseInvertY.clear();
    this.baseFieldOfView.clear();
  }

  /** Opens the menu (and pauses the game, when `pausesGame`). Not while the main menu has the screen: there is no game to pause. */
  open(): void {
    if (this.state.open || !this.flow.isPlaying()) return;
    this.state.open = true;
    this.state.canQuit = canQuitHere();
    this.state.fullscreen = Screen.fullscreen;
    UISystem.interactive = true;
    if (this.pausesGame && BraveEngine.mode === BraveEngineModeEnum.Running) {
      BraveEngine.pause();
      this.pausedByMenu = true;
    }
    this.changed();
  }

  /**
   * Esc closes the menu, gives the game back and takes the pointer again (the player pressed it to come back to the game). Not inside the key: the browser is still handling that Esc as the one that lets go of the
   * pointer, and gives it and drops it at once, so `Cursor.lockAfterEscape()` asks after the key, watches, asks again, and when the browser will not give a pointer that no click made, the next key that is not Esc
   * or the next click holds it. A pointer let go within a blink of being taken (`BLINK_MS`) is not taken for the player pausing, so the drops do not open the menu again. The keyboard goes back to the game with
   * `UISystem.interactive` off.
   */
  leave(): void {
    if (this.state.languageBusy) return;

    this.close();
    this.holdPointer(true);
  }

  /** The Resume button: asks for the pointer again (the click that made this call counts as the player's) and closes the menu either way, so that it never traps the player: if the pointer was not given, the next click on the game gives it. */
  resume(): void {
    if (this.state.languageBusy) return;

    this.holdPointer();
    this.close();
  }

  /**
   * A menu (this one, the journal) has closed: the pointer goes back to the game, in a build only. In the editor's Play the pointer stays free, so that the developer can take a screenshot, use the editor or look at
   * something with the game running and no menu in front: the next click on the game holds it (`Cursor.autoLockOnClick`) and Esc with it free opens the menu again. `afterEscape` is for a close made by the Esc key,
   * which the browser does not count as a gesture and is still handling: the pointer is asked for after it (`Cursor.lockAfterEscape()`).
   */
  holdPointer(afterEscape = false): void {
    if (!Project.compiled) return;
    void (afterEscape ? Cursor.lockAfterEscape() : Cursor.lock());
  }

  /** Ends the game, by where it runs: the editor's Play is stopped (and fullscreen left), an installed build quits. Nothing happens in a browser tab (`state.canQuit` is false there). The page asks the player to confirm first. */
  quit(): void {
    if (!canQuitHere()) return;

    if (!Project.compiled) {
      // The editor's own Stop also leaves the fullscreen it entered for the Play: a game cannot reach the editor's code, but `Screen` does the same. Never `nw.App.quit()` here: it would close the editor.
      BraveEngine.stop();
      if (Screen.fullscreen) Screen.fullscreen = false;
      return;
    }
    nwApp()?.quit();
  }

  /**
   * The player chose a language (the menu's list, each in its own words): the game uses it at once, the pages hear of it through `Translate`, and the next start begins with it. The voices of the new language
   * are loaded before the game is given back (`AudioSource.whenLanguageReady()`): `state.languageBusy` is on meanwhile, and Continue and Esc do nothing.
   */
  async setLanguage(code: string): Promise<void> {
    Translate.language = code;
    this.savedLanguage = Translate.language;
    this.state.languageBusy = true;
    this.changed();
    try {
      await AudioSource.whenLanguageReady();
    } finally {
      this.state.languageBusy = false;
      this.changed();
    }
  }

  /** The player turned the subtitles on or off: the engine shows or hides them at once and the next start begins the same way. */
  setSubtitles(enabled: boolean): void {
    Subtitles.enabled = enabled;
    this.savedSubtitles = enabled;
  }

  setInvertY(invert: boolean): void {
    this.state.invertY = !!invert;
    this.savedInvertY = this.state.invertY;
    this.apply();
    this.changed();
  }

  /** The size of the subtitles, 0.8 to 1.4 in tenths: the page draws them (and its sample) with it. */
  setSubtitleSize(size: number): void {
    this.state.subtitleSize = Math.round(clamp(size, SUBTITLE_SIZE.min, SUBTITLE_SIZE.max) * 10) / 10;
    this.savedSubtitleSize = this.state.subtitleSize;
    this.changed();
  }

  /** Fullscreen or window, where the player may choose (`state.canChooseDisplay`). The change is asynchronous: `state.fullscreen` follows the window itself. */
  setFullscreen(fullscreen: boolean): void {
    if (!this.state.canChooseDisplay) return;

    this.savedFullscreen = !!fullscreen;
    this.putFullscreen(!!fullscreen);
    this.changed();
  }

  /** Forgets the player's choices of one group of settings: what the project ships comes back, and is what the game has from now on (until the player chooses again). */
  async restoreDefaults(section: SettingsSection): Promise<void> {
    switch (section) {
      case 'game':
        this.savedSensitivity = undefined;
        this.savedFieldOfView = undefined;
        this.savedInvertY = undefined;
        // With no player to read (the main menu) these are the engine's camera's own; `apply()` takes the camera's where there is one.
        this.state.sensitivity = SENSITIVITY.start;
        this.state.fieldOfView = FIELD_OF_VIEW.start;
        this.state.invertY = false;
        this.apply();
        break;
      case 'audio':
        this.savedVolume = this.savedMusicVolume = this.savedFxVolume = this.savedVoiceVolume = undefined;
        this.state.volume = this.state.musicVolume = this.state.fxVolume = this.state.voiceVolume = 1;
        this.apply();
        break;
      case 'graphics':
        this.graphics.restoreDefaults();
        this.savedFullscreen = undefined;
        if (this.state.canChooseDisplay) this.putFullscreen(this.defaultFullscreen);
        break;
      case 'language': {
        this.setSubtitles(true);
        this.savedSubtitles = undefined;
        this.savedSubtitleSize = undefined;
        this.state.subtitleSize = SUBTITLE_SIZE.start;
        const language = Translate.systemLanguage ?? Translate.defaultLanguage ?? Translate.baseLanguage;
        this.changed();
        if (language && language !== Translate.language) await this.setLanguage(language);
        this.savedLanguage = undefined;
        break;
      }
    }
    this.changed();
  }

  /** Puts the player's settings on the camera of the player that is on, again: a load or a restart builds a new player whose camera has what the scene was saved with. */
  reapply(): void {
    this.apply();
  }

  setSensitivity(value: number): void {
    this.state.sensitivity = clamp(value, SENSITIVITY.min, SENSITIVITY.max);
    this.savedSensitivity = this.state.sensitivity;
    this.apply();
    this.changed();
  }

  setFieldOfView(degrees: number): void {
    this.state.fieldOfView = clamp(degrees, FIELD_OF_VIEW.min, FIELD_OF_VIEW.max);
    this.savedFieldOfView = this.state.fieldOfView;
    this.apply();
    this.changed();
  }

  setVolume(value: number): void {
    this.state.volume = clamp(value, 0, 1);
    this.savedVolume = this.state.volume;
    this.apply();
    this.changed();
  }

  setMusicVolume(value: number): void {
    this.state.musicVolume = clamp(value, 0, 1);
    this.savedMusicVolume = this.state.musicVolume;
    this.apply();
    this.changed();
  }

  setFxVolume(value: number): void {
    this.state.fxVolume = clamp(value, 0, 1);
    this.savedFxVolume = this.state.fxVolume;
    this.apply();
    this.changed();
  }

  setVoiceVolume(value: number): void {
    this.state.voiceVolume = clamp(value, 0, 1);
    this.savedVoiceVolume = this.state.voiceVolume;
    this.apply();
    this.changed();
  }

  private close(): void {
    if (!this.state.open) return;
    // A control that was waiting for a key is not carried out of the menu: nothing it hears from now on is the player's choice there.
    Input.actions.cancelRebind();
    this.state.open = false;
    UISystem.interactive = false;
    if (this.pausedByMenu && BraveEngine.mode === BraveEngineModeEnum.Paused) BraveEngine.play();
    this.pausedByMenu = false;
    this.changed();
  }

  // The `pause` action. With the browser keeping Esc the menu opens by the pointer being let go (`onLockChange`), and this only closes it. With the pointer still held when the control arrives (the game keeping Esc
  // in fullscreen, a pad's Start, a key the player gave to Pause) opening the menu is the game's to do: it lets go of the pointer itself. And a game that runs with the pointer free (the browser would not give it
  // back after a menu) opens the menu as well: there is no lock for the browser to let go of, so the key reaches the page. Not while the editor has the mouse (a Shift+Esc in the editor's Play: an Esc typed into a
  // field of the editor is not the player pausing). A pad never held the pointer, so it was never "armed" and nothing is let go for it: its press opens the menu on its own (`openFromPad()`).
  private onPause(device: InputDeviceEnum): void {
    // The main menu and the intro have the Esc and the Start of the pad (a step back there): this menu is the game's.
    if (!this.flow.isPlaying()) return;

    const now = performance.now();
    if (now - this.lastPause < PAUSE_DEBOUNCE_MS) return;
    this.lastPause = now;

    // The settings page over this menu has the Esc (its step back is the way to this menu).
    if (this.flow.ownsPause()) return;
    if (this.state.open) {
      this.leave();
      return;
    }
    if (Cursor.isLocked) {
      this.armed = true;
      Cursor.unlock();
      this.open();
      return;
    }
    if (device === InputDeviceEnum.Gamepad) {
      this.openFromPad();
      return;
    }
    if (this.armed && !Cursor.isLocked && !this.releaseExpected && !Cursor.releasedForEditor && !BraveEngine.priorityCamera && BraveEngine.mode === BraveEngineModeEnum.Running) {
      Cursor.unlock();
      this.open();
    }
  }

  // A pad's Start with the pointer free (a pad player never held it). The Journal being open (or just closed by this very press: both menus hear it) is not a pause, nor is a game that is not running, or the
  // editor's own camera showing the view. `releaseExpected` is not asked: it waits for a pointer that a pad never takes.
  private openFromPad(): void {
    if (this.otherMenuOpen || performance.now() - this.otherMenuClosedAt < PAUSE_DEBOUNCE_MS) return;
    if (BraveEngine.priorityCamera || BraveEngine.mode !== BraveEngineModeEnum.Running) return;

    this.armed = true;
    Cursor.unlock();
    this.open();
  }

  // The pointer taken away by the player, after it was held, opens the menu; held again, it closes it. Not while the editor's own camera shows the view (a Play looked at through it): the pointer is the editor's then (it
  // takes it to fly the camera), and a lock that is not the game's is not the player coming back to it (it closed the menu and set the paused game going). Nor when the developer let go of it to use the editor
  // (`Cursor.releasedForEditor`, a Shift+Esc in the editor's Play): the game goes on, with no menu in front, until a click on it holds the pointer again.
  private onLockChange(): void {
    if (BraveEngine.priorityCamera || !this.flow.isPlaying()) return;

    const now = performance.now();
    if (Cursor.isLocked) {
      this.lockedAt = now;
      this.armed = true;
      this.releaseExpected = false;
      // A click outside the menu, back to the game.
      this.close();
      return;
    }
    if (this.releaseExpected || Cursor.releasedForEditor || now - this.lockedAt < BLINK_MS) return;
    if (this.armed) this.open();
  }

  // The window's state now, and the player's choice put on it where it can be at a start (an installed build: a browser tab needs a gesture, and the editor's window is not the game's).
  private startDisplay(): void {
    this.state.canChooseDisplay = Project.compiled;
    this.defaultFullscreen = Screen.fullscreen;
    this.state.fullscreen = this.defaultFullscreen;
    Screen.onFullscreenChange.on(fullscreen => {
      this.state.fullscreen = fullscreen;
      this.changed();
    }, this);
    const saved = this.savedFullscreen;
    if (Project.compiled && nwApp() && typeof saved === 'boolean' && saved !== Screen.fullscreen) this.putFullscreen(saved);
  }

  private putFullscreen(fullscreen: boolean): void {
    // The page may be in the browser's fullscreen too (the runtime asks for it in a fullscreen window, so that Esc stays with the game): a window leaves both.
    if (!fullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    Screen.fullscreen = fullscreen;
  }

  // The settings on what they act on. The sensitivity is a multiple of what the camera had when it was first seen; a field of view or an Invert Y the player never chose is the camera's own.
  private apply(): void {
    const eyes = this.eyes();
    const look = eyes?.getComponent(FirstPersonCamera);
    if (look) {
      if (!this.baseSensitivity.has(look.id)) this.baseSensitivity.set(look.id, look.sensitivity);
      if (!this.baseInvertY.has(look.id)) this.baseInvertY.set(look.id, look.invertY);
      look.sensitivity = (this.baseSensitivity.get(look.id) as number) * this.state.sensitivity;
      look.invertY = this.savedInvertY ?? (this.baseInvertY.get(look.id) as boolean);
      this.state.invertY = look.invertY;
    }
    const view = eyes?.getComponent(Camera);
    if (view) {
      if (!this.baseFieldOfView.has(view.id)) this.baseFieldOfView.set(view.id, view.fieldOfView);
      view.fieldOfView = this.savedFieldOfView ?? (this.baseFieldOfView.get(view.id) as number);
      this.state.fieldOfView = view.fieldOfView;
    }

    // The player's volumes go to the project's mixer: the master is the root, `Music`, `FX` and `Voice` are its children (audio-mixer.json). A mixer without one of them leaves that slider with nothing to move.
    const { root } = AudioMixerSystem.mixer;
    this.applyVolume(root, this.state.volume);
    this.applyVolume(root.children.find(channel => channel.name.toLowerCase() === MIXER_MUSIC.toLowerCase()), this.state.musicVolume);
    this.applyVolume(root.children.find(channel => channel.name.toLowerCase() === MIXER_FX.toLowerCase()), this.state.fxVolume);
    this.applyVolume(root.children.find(channel => channel.name.toLowerCase() === MIXER_VOICE.toLowerCase()), this.state.voiceVolume);
    AudioMixerSystem.sync();
  }

  // A channel's fader at the player's volume: the project's own gain for it, lowered by the volume (0 is silence).
  private applyVolume(channel: IAudioMixerChannel | undefined, volume: number): void {
    if (!channel) return;

    if (!this.baseGains.has(channel.id)) this.baseGains.set(channel.id, channel.gain);
    const base = this.baseGains.get(channel.id) as number;
    AudioMixerSystem.mixer.setGain(channel, volume <= 0.001 ? VOLUME_SILENCE_DECIBELS : base + 20 * Math.log10(volume));
  }

  // The camera of the player that is on: the entity under the first root with a `PlayerMovement` that is on, that has a `First Person Camera`.
  private eyes(): Entity | undefined {
    const player = BraveEngine.scenes.flatMap(scene => scene.children).find(root => root.activeInHierarchy && root.getComponent(PlayerMovement));
    return player?.children.find(child => child.getComponent(FirstPersonCamera));
  }

  private changed(): void {
    this.onChange.emit({ ...this.state });
  }
}

/** The cameras' own values, by component id, as a save keeps them. */
interface ICameraBases {
  sensitivity: [string, number][];
  invertY: [string, boolean][];
  fieldOfView: [string, number][];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(Number.isFinite(value) ? value : min, min), max);
}

/** The slice of NW.js's `nw.App` that quitting uses. */
interface INwApp {
  quit(): void;
}

// NW.js has a global `nw` (the runtime tells it the same way); a plain browser does not.
function nwApp(): INwApp | undefined {
  return (window as unknown as { nw?: { App?: INwApp } }).nw?.App;
}

// The editor's Play can be stopped from the game and an installed app can quit; a page in a browser tab cannot close itself.
function canQuitHere(): boolean {
  return !Project.compiled || nwApp() !== undefined;
}
