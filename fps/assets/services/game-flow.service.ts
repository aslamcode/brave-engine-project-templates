import { AudioSource, AudioSystem, BraveEngine, Camera, Cursor, Entity, Inject, Input, InputDeviceEnum, Invoke, PlayerMovement, SaveSystem, Scene, SceneReadiness, SceneSystem, Service, Signal, Subtitles, Translate, UISystem } from '@brave/core';
import type { GameFlowConfig } from '../scripts/flow/game-flow-config';
import { Credits } from './credits.service';
import { GraphicsSettings } from './graphics-settings.service';
import { MenuInput, IMenuStep } from './menu-input.service';
import { PauseMenu, SettingsSection } from './pause-menu.service';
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

// The settings' steps for the keyboard and the pad: the same ranges the page's sliders have.
const STEPS = { volume: 0.05, 'music-volume': 0.05, 'fx-volume': 0.05, 'voice-volume': 0.05, 'field-of-view': 2, sensitivity: 0.1, 'subtitle-size': 0.1 };
// The rows that are drop-down lists (the page has them): Left and Right change them, Enter or the pad's A opens the list. A graphics option is one too, unless it is a toggle.
const LIST_ROWS = ['language', 'subtitle-size'];
// The rows that are toggles (a choice of a few short words side by side, `Window | Fullscreen`) and not lists, besides the graphics' own (`GraphicsSettings.state.toggles`): Enter or A goes to the next word, with no list to open.
const TOGGLE_ROWS = ['display', 'invert-y', 'subtitles'];
// A graphics row is `graphics:<id>`: one for each option of `GraphicsSettings.state.options`.
const GRAPHICS_PREFIX = 'graphics:';
// A "Restore defaults" row is `reset:<section>`.
const RESET_PREFIX = 'reset:';
const CONFIRM_MS = 3000;
// The intro is the page's to play; if the page never says it is done (it failed to load), the game goes on by itself this much later than the intro should have ended.
const INTRO_GRACE_SECONDS = 4;
// The way into a level, as the page plays it: a black curtain falls over the menu (CURTAIN_MS: the scene is not built before it is all black, because building one holds the page), "loading" shows on the black, the scene is built, "loading" goes, and
// the curtain lifts off the game that has begun (ENTER_HOLD_MS of black, then ENTER_LIFT_MS of fade).
const CURTAIN_MS = 900;
// The menu's music plays on through the whole loading (as a loading screen of a game does) and goes down over the black the curtain still holds: it is gone, a little before, when the black starts to lift. The time is read off the
// clock (see `fadeMusic()`), so the fade ends on time whatever a tick does. It is long and soft (the volume reaches zero slowly, and stays at zero MUSIC_SILENT_MS before the music is stopped), and it is over, stopped, before the black lifts.
const MUSIC_FADE_MS = 2000;
const MUSIC_SILENT_MS = 100;
// The black the curtain keeps over a game that has begun, before it lifts: the whole fade of the music, its silent moment and a little more, so that the music is gone when the black starts to go. The lift is the curtain's own fade. The page
// reads both from the state (`enterHoldSeconds`, `enterLiftSeconds`) and sets them on the curtain (menu.css), so these two lines are the only place they are written.
const ENTER_HOLD_MS = MUSIC_FADE_MS + MUSIC_SILENT_MS + 100;
const ENTER_LIFT_MS = 800;
// The game is `playing` when the curtain is gone, and a beat after.
const ENTER_MS = ENTER_HOLD_MS + ENTER_LIFT_MS + 200;
// The shape of the fade, from 1 to 0 (half a period of a cosine) in 129 points: the audio thread joins them with straight lines, finely enough that no corner is heard.
const MUSIC_FADE_CURVE = Float32Array.from({ length: 129 }, (_, i) => 0.5 * (1 + Math.cos(Math.PI * i / 128)));
const MUSIC_FADE_TICK_MS = 16;
// How long after the music is stopped its gain is given back: with nothing playing any more (what the audio element had queued is out), and well before a game can be saved (a save keeps the gain of the source).
const MUSIC_GAIN_BACK_MS = 300;
// A row of the saves screen is `save:<slot>` and the button that deletes it `delete:<slot>`: the slot is the name the engine keeps the save under.
const SAVE_PREFIX = 'save:';
const DELETE_PREFIX = 'delete:';
// The saves screen is a grid of cards, this many to a line: Up and Down go from line to line.
const SAVE_COLUMNS = 3;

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
@Service()
export class GameFlow {

  @Inject(PauseMenu) pauseMenu!: PauseMenu;
  @Inject(GraphicsSettings) graphics!: GraphicsSettings;
  @Inject(SaveGame) saveGame!: SaveGame;
  @Inject(MenuInput) input!: MenuInput;
  @Inject(UiSounds) sounds!: UiSounds;
  @Inject(Credits) credits!: Credits;

  state: IGameFlowState = { title: '', phase: 'playing', screen: 'main', items: [], focus: 0, canContinue: false, canReturn: false, pauseSettings: false, controls: false, list: false, licensesScroll: 0, creditsVisit: 0, confirming: '', levelReady: false, message: '', introBlackSeconds: 0.8, introLogoSeconds: 3, started: false, hasPlayer: false, enterHoldSeconds: ENTER_HOLD_MS / 1000, enterLiftSeconds: ENTER_LIFT_MS / 1000 };

  /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
  onChange = new Signal<IGameFlowState>();

  /** Enter or the pad's A on a row that is a drop-down: the page opens its list. */
  onListRequest = new Signal<{ id: string }>();

  /** A new game starts, or the game went back to the menu: every service that keeps what one game did clears it. */
  onSessionReset = new Signal();

  // Private state is declared by hand with undefined (not only typed): a hot reload during Play removes the own properties a new instance does not have.
  private config: GameFlowConfig | undefined = undefined;
  // The name of the scene the config is in (`boot`), kept after the config goes: a load that does not bring the scene back is answered by loading it again.
  private persistentScene = '';
  private bringingBack: Promise<void> | undefined = undefined;
  private began = false;
  private busy = false;
  // The fade that is going (the source it fades, to give it back what it had if the player is back before it ends), and the gain a source had before its last fade, for the next time the music is asked for.
  private musicFade?: IMusicFade;
  private musicRest?: { music: AudioSource; gain: number };
  private musicGainTimer: number | undefined = undefined;
  private musicStopTimer: number | undefined = undefined;
  // The menu's music while a load goes on: its entity is out of the scene (the swap does not take it away), and where it was, to put it back if the load fails.
  private carried?: { music: AudioSource; entity: Entity; scene: Scene; index: number };
  // The menu's music as the scene made it, the clip and the volume it had when the first `GameFlowConfig` came (the scenes the Play started with). A load builds the persistent scene again from a SAVE, and the save's copy of the music is
  // what it was when the game was saved: a save made before the project had a clip for the menu holds none and the default volume, and a Continue from it came back to a menu with no music at all. The project's values win: they are put
  // back on the source the load made (`keepMenuMusicAsAuthored()`).
  private menuMusicAuthored: { src: string; gain: number } | undefined = undefined;
  private levelLoad: Promise<Scene | null> | undefined = undefined;
  private confirmTimer: number | undefined = undefined;
  private introTimer: number | undefined = undefined;
  // When the pause menu's settings were left by the step back: the pause menu hears the same Esc, and must not close with it (`ownsPause()`).
  private leftSettingsAt = -Infinity;
  // The slots that hold a save, the newest first: the rows of the saves screen.
  private saved: string[] = [];
  private keyListener?: ReturnType<typeof Input.keyDown>;
  private keyUpListener?: ReturnType<typeof Input.keyUp>;
  private padListeners: Parameters<typeof Input.removeListner>[0][] = [];

  onStart() {
    this.state.started = true;
    SaveSystem.onRestored.on(() => {
      this.silenceRestoredMusic();
      this.bringBackPersistentScene();
    }, this);
    this.saveGame.onRemoved.on(() => void this.afterRemove(), this);
    this.input.onStep.on(step => this.menuStep(step), this);
    // The pause menu closed (a step it took itself) under the settings it had open: they go with it.
    this.pauseMenu.onChange.on(menu => { if (!menu.open && this.state.pauseSettings) this.closePauseSettings(false); }, this);
    if (!this.config) {
      // No flow in these scenes (the editor's Play on a level): the game is simply playing, and the page may show its HUD. The keys and the pad are heard all the same, for the settings of the pause menu.
      this.listen();
      this.changed();
      return;
    }

    this.begin();
  }

  // The engine tells nothing when a scene comes or goes, so the scenes are looked at on every frame (a handful of roots) and the page hears when the answer changes.
  onUpdate() {
    if (playerIsThere() !== this.state.hasPlayer) this.changed();
  }

  onDestroy() {
    if (this.keyListener) Input.removeListner(this.keyListener);
    if (this.keyUpListener) Input.removeListner(this.keyUpListener);
    this.keyListener = this.keyUpListener = undefined;
    this.padListeners.forEach(listener => Input.removeListner(listener));
    this.padListeners = [];
    this.clearConfirm();
    this.releaseCarried();
    this.input.release('controls');
    this.input.release('list');
    this.input.release('pause-settings');
    if (this.introTimer !== undefined) Invoke.clearTimeout(this.introTimer);
    this.introTimer = undefined;
    this.config = undefined;
    this.began = false;
    this.levelLoad = undefined;
    UISystem.interactive = true;
    // The engine's flag outlives a Play (the editor's next one is not this game's menu): given back as it is by default.
    Cursor.autoLockOnClick = true;
  }

  //#region The scene's

  /** What a `GameFlowConfig` says. Called when the scenes start and again when a load builds them again (the new component replaces the one that went). */
  configure(config: GameFlowConfig): void {
    this.config = config;
    this.persistentScene = sceneOf(config.entity)?.name ?? this.persistentScene;
    this.keepMenuMusicAsAuthored(config.menuMusic);
    this.state.canReturn = true;
    this.state.title = config.title ?? '';
    this.state.introBlackSeconds = Math.max(config.blackSeconds ?? 0, 0);
    this.state.introLogoSeconds = Math.max(config.logoSeconds ?? 0, 0);
    // The scenes start before the services do: the first call only tells the page to begin with the intro, `onStart()` then starts it.
    if (!this.began && this.state.phase === 'playing') {
      this.state.phase = 'intro';
      this.state.items = [];
    }
  }

  /** A `GameFlowConfig` went (its scene was unloaded): the service lets go of it, unless a newer one already took its place. */
  release(config: GameFlowConfig): void {
    if (this.config !== config) return;

    this.config = undefined;
    this.state.canReturn = false;
  }

  //#endregion

  //#region The page's

  /** The game is being played: the page shows its HUD, the pause menu may open. */
  isPlaying(): boolean {
    return this.state.phase === 'playing';
  }

  /** The settings page is the pause menu's, or was a moment ago: the pause menu leaves its Esc to it (`PauseMenu`). */
  ownsPause(): boolean {
    return this.state.pauseSettings || performance.now() - this.leftSettingsAt < 250;
  }

  /** The intro is over (the page played it, or the player skipped it). */
  introDone(): void {
    if (this.state.phase !== 'intro') return;

    if (this.introTimer !== undefined) Invoke.clearTimeout(this.introTimer);
    this.introTimer = undefined;
    this.setPhase('title');
    this.refreshBackdrop();
    this.startMusic();
  }

  /** A key, a click or a button on the title gives way to the menu. On the intro it is not a skip (the studio's intro is played whole): it is only the gesture that lets a browser tab play sound. */
  skip(): void {
    this.startMusic();
    if (this.state.phase !== 'title') return;

    this.sounds.play('confirm');
    this.enterMenu();
  }

  /** A row was asked for (a click, Enter, the pad's A). Quit and a Restore defaults ask twice; a drop-down row has its list opened. A delete button is not asked for but held, so a click on one does nothing here. */
  activate(id: string): void {
    if (!this.inMenu() || this.busy) return;

    const item = this.state.items.find(candidate => candidate.id === id);
    if (!item) return;
    if (!item.enabled) {
      this.sounds.play('error');
      return;
    }

    this.state.focus = this.state.items.indexOf(item);
    if (id.startsWith(DELETE_PREFIX)) return;
    if (this.isToggle(id)) {
      this.cycle(id);
      return;
    }
    if (this.isList(id)) {
      this.sounds.play('confirm');
      // At once: a step pressed while the page opens the list is the list's. A page that cannot open it says so (`openList(false)`).
      this.openList(true);
      this.onListRequest.emit({ id });
      return;
    }
    if (id.startsWith(SAVE_PREFIX)) {
      this.sounds.play('confirm');
      void this.continueGame(id.slice(SAVE_PREFIX.length));
      return;
    }
    if (id.startsWith(RESET_PREFIX)) {
      this.sounds.play('confirm');
      this.ask(id, () => void this.restoreDefaults(id.slice(RESET_PREFIX.length) as SettingsSection));
      return;
    }
    switch (id) {
      case 'continue': this.sounds.play('confirm'); void this.openSaves(); break;
      case 'new-game': this.sounds.play('confirm'); void this.newGame(); break;
      case 'settings': this.sounds.play('confirm'); this.show('settings'); break;
      case 'licenses': this.sounds.play('confirm'); this.openLicenses(); break;
      case 'quit': this.sounds.play('confirm'); this.ask('quit', () => this.pauseMenu.quit()); break;
      // The page's own click on the Controls button (it opens the pause menu's panel) makes the sound.
      case 'controls': this.openControls(true); break;
      case 'back': this.back(); break;
      default: break;
    }
  }

  /** The row under the pointer is the one the keyboard is on too. */
  setFocus(index: number): void {
    if (!this.inMenu() || this.state.focus === index || !this.state.items[index]?.enabled) return;

    this.saveGame.releaseDelete(false);
    this.state.focus = index;
    this.clearConfirm();
    this.sounds.play('move');
    this.changed();
  }

  /** The step back: an open list closes (the page does it), the Controls screen closes, the settings, the saves and the licences give way to the main page (the settings of the pause menu, to the pause menu). */
  back(): void {
    if (!this.inMenu() || this.busy) return;

    if (this.state.list) this.input.onStep.emit({ step: 'back', device: 'keyboard' });
    else if (this.state.controls) this.openControls(false);
    else if (this.state.pauseSettings) {
      this.sounds.play('back');
      this.closePauseSettings(true);
    } else if (this.state.screen !== 'main') {
      this.sounds.play('back');
      if (this.state.screen === 'licenses') this.credits.close();
      this.show('main');
    }
  }

  /** The pause menu's Settings: the settings page opens over the paused game, and its step back returns to the pause menu. */
  openPauseSettings(): void {
    if (this.state.phase !== 'playing' || !this.pauseMenu.state.open || this.state.pauseSettings || this.pauseMenu.state.languageBusy) return;

    this.sounds.play('confirm');
    this.state.pauseSettings = true;
    this.state.screen = 'settings';
    this.state.focus = 0;
    // The pad belongs to the menu while it is up: an A pressed there would be a jump the moment the game goes on.
    this.input.hold('pause-settings');
    this.rebuild();
  }

  /** The settings of the pause menu are left (`back()`, or the pause menu closed under them). */
  closePauseSettings(toPause: boolean): void {
    if (!this.state.pauseSettings) return;

    if (toPause) this.leftSettingsAt = performance.now();
    this.state.pauseSettings = false;
    this.state.screen = 'main';
    this.state.controls = false;
    this.state.list = false;
    this.input.release('list');
    this.input.release('controls');
    this.input.release('pause-settings');
    this.clearConfirm();
    this.rebuild();
  }

  /** "Quit to main menu" of the pause menu: the level is left for the menu. Asked twice by the page. */
  async returnToMenu(): Promise<void> {
    if (this.state.phase !== 'playing' || this.busy || !this.config) return;

    this.busy = true;
    this.closePauseSettings(false);
    await this.leaveLevel();
    this.busy = false;
    this.startMusic();
    this.enterMenu();
    this.checkMenuMusic();
  }

  /** The Controls screen (the page has it, in the pause menu's panel) opens or closes; the pad and the arrows are the page's meanwhile (`MenuInput`), so they do not move the rows under it. */
  openControls(open: boolean): void {
    if (this.state.controls === open) return;

    this.state.controls = open;
    if (open) this.input.hold('controls');
    else this.input.release('controls');
    this.changed();
  }

  /** The page opened or closed a drop-down list of the settings: while it is open the pad and the arrows are its own, as on the Controls screen. */
  openList(open: boolean): void {
    if (this.state.list === open || (open && !this.inMenu())) return;

    this.state.list = open;
    if (open) this.input.hold('list');
    else this.input.release('list');
    this.changed();
  }

  /** A key of the keyboard, by its `KeyboardEvent.code`: the page sends the ones it hears while it holds the focus, the game hears the rest (`onStart()`). */
  key(code: string): void {
    const phase = this.state.phase;
    if (phase === 'intro' || phase === 'title') {
      // A key that is only a modifier, a function key or the one that is the player's pause is not "any key": the title would leave at a Shift held for a capital.
      if (!/^(Shift|Control|Alt|Meta|CapsLock|F\d+|Tab)/.test(code)) this.skip();
      return;
    }
    if (!this.inMenu() || this.busy || this.state.controls || this.state.list) return;

    switch (code) {
      case 'ArrowUp': this.move(-1); break;
      case 'ArrowDown': this.move(1); break;
      case 'ArrowLeft': this.adjust(-1); break;
      case 'ArrowRight': this.adjust(1); break;
      case 'Enter': case 'NumpadEnter': this.confirm(); break;
      default: break;
    }
  }

  //#endregion

  //#region The way through

  /** Starts a new game: the session is reset and the first level is brought up (it is already built when it had the time) and activated. */
  async newGame(): Promise<void> {
    if (this.state.phase !== 'menu' || this.busy) return;

    this.busy = true;
    this.clearConfirm();
    this.state.message = '';
    this.resetSession();
    this.grabPointer();
    this.setPhase('loading');
    await this.curtainDown();
    try {
      const level = await this.level();
      if (!level) throw new Error(`the first level "${this.config?.firstLevel}" is not a scene of the project`);

      // Before the level starts, so that whatever saves in it (and the start that Restart keeps) is of the new campaign.
      this.saveGame.newCampaign();
      await this.play(level);
    } catch (error) {
      console.error('[GameFlow] the game could not be started:', error);
      this.sounds.play('error');
      this.state.message = 'flow.cannotStart';
      this.setPhase('menu');
      this.startMusic();
    }
    this.busy = false;
    this.changed();
  }

  /**
   * Loads a save and plays it: the slot the player chose on the saves screen, or the most recent of any slot when none is named. The scenes are the save's: the preloaded level and the backdrop go with the swap. A save that
   * cannot be loaded leaves the player on the saves screen, with what went wrong said, to choose another.
   */
  async continueGame(slot?: string): Promise<void> {
    if (this.state.phase !== 'menu' || this.busy || !this.state.canContinue) return;

    this.busy = true;
    this.clearConfirm();
    this.state.message = '';
    this.resetSession();
    this.grabPointer();
    this.setPhase('loading');
    await this.curtainDown();
    try {
      const target = slot ?? (await SaveSystem.slots())[0]?.slot;
      this.levelLoad = undefined;
      // The load swaps every scene and the scene the music is in goes with the rest: the music is taken out of it first, and plays on through the load.
      this.carryMusic();
      if (!target || !(await SaveSystem.load(target))) throw new Error('there is nothing to continue from');

      await this.bringingBack;
      await this.settled(BraveEngine.scenes.filter(scene => scene.active));
      this.after(false);
    } catch (error) {
      console.error('[GameFlow] the save could not be loaded:', error);
      this.sounds.play('error');
      this.state.message = 'flow.cannotLoad';
      this.setPhase('menu');
      this.refreshBackdrop();
      this.putMusicBack();
      this.startMusic();
    }
    this.busy = false;
    this.changed();
  }

  // A save made while a level was played alone (the editor's Play of that level) holds nothing of the persistent scene, and loading it takes that scene away with the rest: the game would go on with no menu to go back to, so it
  // is loaded again beside what the save brought. In the editor's Play the project's own copy is still there, set aside and off: it is taken out of the way first, or the engine counts the scene as loaded already.
  private bringBackPersistentScene(): void {
    const name = this.persistentScene;
    if (!name || BraveEngine.scenes.some(scene => scene.active && scene.name === name)) return;

    BraveEngine.scenes.filter(scene => scene.name === name).forEach(scene => SceneSystem.unload(scene));
    this.bringingBack = SceneSystem.load(`${name}.scn`)
      .then(() => this.changed())
      .catch(error => console.error(`[GameFlow] the scene "${name}" could not be brought back after the load:`, error))
      .finally(() => { this.bringingBack = undefined; });
  }

  // The level is left for the menu's state: the session is reset, the levels are unloaded, the backdrop comes back.
  private async leaveLevel(): Promise<void> {
    // First: this gives the game back (a pause menu that held it still lets go), so that what is unloaded after it is not paused.
    this.resetSession();
    this.levels().forEach(scene => SceneSystem.unload(scene));
    this.levelLoad = undefined;
    this.saveGame.forgetStart();
    Cursor.unlock();
    try {
      await this.showBackdrop();
    } catch (error) {
      console.error('[GameFlow] the backdrop of the menu could not be loaded:', error);
    }
  }

  // The licences: a page of the menu, read from `ui/credits.json`.
  private openLicenses(): void {
    this.state.licensesScroll = 0;
    this.state.creditsVisit = this.credits.open();
    this.show('licenses');
  }

  // The music of the menu was asked for a moment ago: if it is not playing, say so (and how it stands), so that a menu with no music has something to read in the console. It is never said for the first start (a browser tab
  // holds the music until a key) but only for the way back, where nothing should hold it.
  private checkMenuMusic(): void {
    Invoke.setUnscaledTimeout(() => {
      const music = this.config?.menuMusic;
      if (!music?.src || this.state.phase !== 'menu' || music.isPlaying) return;

      console.warn('[GameFlow] the menu music was asked for on the way back and is not playing', { gain: music.gain, loop: music.loop, source: music.src });
    }, 2000);
  }

  //#endregion

  // The intro starts: the backdrop is loaded behind the black, the music is tried (it plays at once where the engine allows, and at the key where it does not), the page plays the black and the logo and says when it is done.
  private begin(): void {
    this.began = true;
    this.listen();
    this.setPhase('intro');
    // The backdrop is not put up at the first frame (the picture would show before the page's black): it comes while the studio logo is on, and at the latest when the intro ends.
    Invoke.setUnscaledTimeout(() => this.refreshBackdrop(), this.state.introBlackSeconds * 1000);
    this.startMusic();
    const seconds = this.state.introBlackSeconds + this.state.introLogoSeconds + INTRO_GRACE_SECONDS;
    this.introTimer = Invoke.setUnscaledTimeout(() => this.introDone(), seconds * 1000);
  }

  // The keyboard (what the page does not hold) and the pad (its D-pad, A, B and Start: actions the project already has, listened to for the pad alone so that the digits of the keyboard are not arrows).
  private listen(): void {
    this.keyListener = Input.keyDown(event => { if (!event.repeat || /^Arrow/.test(event.code)) this.key(event.code); });
    // What is held (a delete button) ends when Enter or the pad's A is let go.
    this.keyUpListener = Input.keyUp(event => { if (/^(Numpad)?Enter$/.test(event.code)) this.saveGame.releaseDelete(); });
    ['jump', 'pause'].forEach(name => this.padListeners.push(Input.action(name).up(event => { if (event.device === InputDeviceEnum.Gamepad) this.saveGame.releaseDelete(); })));
    const pad = (name: string, run: () => void) => this.padListeners.push(Input.action(name).down(event => {
      if (event.device !== InputDeviceEnum.Gamepad) return;

      // Any button leaves the title, whichever the project has bound.
      if (this.state.phase === 'title' || this.state.phase === 'intro') this.skip();
      else run();
    }));
    pad('slot-1', () => this.act(() => this.move(-1)));
    pad('slot-3', () => this.act(() => this.move(1)));
    pad('slot-4', () => this.act(() => this.adjust(-1)));
    pad('slot-2', () => this.act(() => this.adjust(1)));
    pad('jump', () => this.act(() => this.confirm()));
    pad('pause', () => this.act(() => this.confirm()));
    pad('crouch', () => this.act(() => this.back()));
    pad('journal', () => this.act(() => this.back()));
    // The `pause` action by the keyboard (Esc by default, or the key the player gave it) is the step back.
    this.padListeners.push(Input.action('pause').down(event => {
      if (event.device !== InputDeviceEnum.Gamepad) this.act(() => this.back());
    }));
  }

  // The Controls screen and an open list take the pad themselves (`MenuInput`); what still comes here then (the keyboard's Esc) is the step back.
  private act(run: () => void): void {
    if (!this.inMenu() || this.busy) return;

    if (this.state.controls || this.state.list) this.back();
    else run();
  }

  // The steps the `MenuInput` service sends while it holds the pad (the settings of the pause menu): the same moves as the keys. A list or the Controls screen has them for the page.
  private menuStep(step: IMenuStep): void {
    if (!this.state.pauseSettings || this.busy || this.state.controls || this.state.list) return;

    switch (step.step) {
      case 'up': this.move(-1); break;
      case 'down': this.move(1); break;
      case 'left': this.adjust(-1); break;
      case 'right': this.adjust(1); break;
      case 'confirm': this.confirm(); break;
      case 'back': case 'start': this.back(); break;
      default: break;
    }
  }

  // The settings page is up over the main menu or over the pause menu: its rows are this service's.
  private inMenu(): boolean {
    return this.state.phase === 'menu' || this.state.pauseSettings;
  }

  private enterMenu(): void {
    this.state.screen = 'main';
    this.state.controls = false;
    this.setPhase('menu');
    void this.refreshContinue();
    // No level is built here: which one is to be loaded is not known until the player chooses (the first, or the one a save was made in), so it is loaded late, with the "loading" the page shows in a corner.
  }

  private async refreshContinue(): Promise<void> {
    this.saved = (await SaveSystem.slots()).map(meta => meta.slot);
    this.state.canContinue = this.saved.length > 0;
    this.rebuild();
  }

  // A save was deleted (in this menu, or in the pause menu of a game): the rows are what is left. On the saves screen the keyboard goes to the save that took its place, never to another delete button, and with no save left
  // the screen gives way to the main page, where Continue is off.
  private async afterRemove(): Promise<void> {
    if (this.state.phase !== 'menu') return;

    const card = Math.floor(this.state.focus / 2);
    await this.refreshContinue();
    if (this.state.phase !== 'menu' || this.state.screen !== 'saves') return;
    if (this.saved.length === 0) {
      this.show('main');
      return;
    }
    this.state.focus = Math.min(card, this.saved.length - 1) * 2;
    this.changed();
  }

  // Continue shows the saves there are, the newest first with the keyboard on it (Enter on the first is what Continue did before), and the player chooses one. The page says what each one holds (`SaveGame`'s `saved`).
  private async openSaves(): Promise<void> {
    await Promise.all([this.refreshContinue(), this.saveGame.refresh()]);
    if (this.state.phase !== 'menu' || !this.state.canContinue) return;

    this.show('saves');
  }

  // The first level, built and inert (loaded, never enabled): the one already there, the one being built, or a new one. A scene that is loaded is not a thing to load again (`preLoad` answers `null` then), so it is found by its name.
  private level(): Promise<Scene | null> {
    const config = this.config;
    if (!config) return Promise.resolve(null);

    const name = nameOf(config.firstLevel);
    const there = BraveEngine.scenes.find(scene => scene.name === name);
    if (there) return Promise.resolve(there);

    if (!this.levelLoad) {
      this.levelLoad = SceneSystem.preLoad(config.firstLevel).then(scene => {
        if (scene) this.holdBackCameras(scene);
        this.state.levelReady = !!scene;
        this.changed();
        return scene ?? BraveEngine.scenes.find(candidate => candidate.name === name) ?? null;
      });
    }
    return this.levelLoad;
  }

  // A scene that is loaded and not enabled is not quite inert: its entities still say they are active until it is enabled, so every Camera of it that asks to be the main one takes the place when it loads (`Camera.onLoad()`),
  // and the backdrop's camera would stop drawing while the menu is up. The cameras of the level give the place back; each asks for it again when the level is enabled and starts (`Camera.onStart()`).
  private holdBackCameras(scene: Scene): void {
    const visit = (entity: Entity) => {
      entity.components.filter(component => component instanceof Camera).forEach(camera => BraveEngine.releaseCamera(camera as Camera));
      entity.children.forEach(visit);
    };
    scene.children.forEach(visit);
  }

  // The level is activated (it starts now), then the backdrop goes: the level's camera is on before the backdrop's leaves, so there is no frame with none.
  private async play(level: Scene): Promise<void> {
    SceneSystem.enable(level);
    this.removeBackdrop();
    await this.settled([level]);
    this.after(true);
  }

  // The scenes are on and drawn behind the curtain, and what a scene does after it is loaded (the shaders, the textures, the sky baking into the light, the reflection probes) goes on under the "loading" until it is done: the curtain
  // lifts off a scene that is really there. The engine says when (`SceneReadiness`).
  private settled(scenes: Scene[]): Promise<boolean> {
    return SceneReadiness.whenReady(scenes);
  }

  // The game has the screen: the music stops, the page lets go of the mouse, the player's settings go on the new camera, the pointer is asked for, and the game as it is on its first frame is kept for Restart.
  private after(newGame: boolean): void {
    this.state.levelReady = false;
    this.state.screen = 'main';
    this.state.controls = false;
    // The game as it is on its first frame is kept for Restart (a new game's only: the one a save brings back is not its first frame). The snapshot holds the page for a moment, so it is taken here, while the curtain is still all
    // black and nothing is going on under it: not while the music goes down (a fade that stalls is heard) and not when the picture shows.
    if (newGame) this.saveGame.rememberStart(true);
    // The game has begun under the screen, which fades out over it: the pointer is held and the page lets go of the mouse and the keyboard at once; the page lifts the curtain, and the HUD is already there under it.
    this.setPhase('entering');
    this.pauseMenu.reapply();
    this.pauseMenu.holdPointer();
    // The music has played on through the loading (on Continue, the one carried across the load) and goes down now, over the black the curtain holds, and is gone when the black starts to lift.
    this.fadeMusic(MUSIC_FADE_MS, this.carried?.music);
    Invoke.setUnscaledTimeout(() => { if (this.state.phase === 'entering') this.setPhase('playing'); }, ENTER_MS);
  }

  // The pointer is taken NOW, in the click or the key that chose the game: a browser only gives the pointer to a gesture that is a few seconds old, and a level takes longer than that to load. The editor's Play does not hold it by itself (the
  // pause menu leaves it free there), but a player who chose a game from the menu has asked to play it.
  private grabPointer(): void {
    Promise.resolve(Cursor.lock()).catch(() => undefined);
  }

  // The time the page needs to lower the black curtain over the menu, before a scene is built (which holds the page).
  private curtainDown(ms = CURTAIN_MS): Promise<void> {
    return new Promise(resolve => Invoke.setUnscaledTimeout(() => resolve(), ms));
  }

  // The music of the menu goes down to nothing over `ms` and stops. The curve is a whole cosine (half a period): it leaves the full volume and reaches zero slowly, with no slope at either end (a quarter of a cosine reaches zero at
  // its steepest, and that is heard as a cut). It is scheduled on the AUDIO clock, on the source's gain node (`setValueCurveAtTime`): the main thread does not take part in it, so a frame that takes long (a level that starts) cannot
  // freeze it half way and make the volume jump when it comes back, which is heard as a blip. The property `gain` is not touched while it goes (a save keeps the source's own gain). The volume is held at zero for `MUSIC_SILENT_MS`
  // and only then is the music stopped (the timers are the main thread's, and late ones only leave it silent a little longer), and the node's gain goes back a moment AFTER that (`MUSIC_GAIN_BACK_MS`), never before: with it put
  // back first, what the audio element still has queued comes out at full volume for a moment, a click. A source whose node cannot be reached is faded by steps from the main thread instead (the same curve).
  private fadeMusic(ms: number, source?: AudioSource): void {
    const music = source ?? this.config?.menuMusic;
    if (!music || !music.isPlaying) { this.stopMusic(); this.releaseCarried(); return; }

    this.cancelMusicFade();
    const from = music.gain, node = gainNodeOf(music);
    const fade: IMusicFade = { music, gain: from, node };
    this.musicRest = { music, gain: from };
    this.musicFade = fade;
    if (node) {
      const now = AudioSystem.context.currentTime;
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(from, now);
      node.gain.setValueCurveAtTime(MUSIC_FADE_CURVE.map(step => from * step), now, ms / 1000);
      fade.endTimer = Invoke.setUnscaledTimeout(() => this.silenceMusic(fade), ms);
      return;
    }

    const begun = performance.now();
    fade.stepTimer = Invoke.setUnscaledInterval(() => {
      const done = Math.min((performance.now() - begun) / ms, 1);
      music.gain = from * 0.5 * (1 + Math.cos(done * Math.PI));
      if (done >= 1) this.silenceMusic(fade);
    }, MUSIC_FADE_TICK_MS);
  }

  // The music is at zero: it stays so for a moment, then it is stopped (a carried one is let go), then the gain goes back.
  private silenceMusic(fade: IMusicFade): void {
    if (fade.stepTimer !== undefined) Invoke.clearUnscaledInterval(fade.stepTimer);
    if (this.musicFade === fade) this.musicFade = undefined;
    this.musicStopTimer = Invoke.setUnscaledTimeout(() => {
      this.musicStopTimer = undefined;
      fade.music.stop();
      if (this.carried?.music === fade.music) this.releaseCarried();
      else this.musicGainTimer = Invoke.setUnscaledTimeout(() => this.giveBackMusicGain(), MUSIC_GAIN_BACK_MS);
    }, MUSIC_SILENT_MS);
  }

  // The menu's music is the entity of a scene (`Menu Music`, at the top of `boot`), and a load swaps the scenes: the old ones are taken out of the game with what they hold. Taken out of the scene's list first, the entity is not
  // among what the scene destroys, and its source goes on playing, alone, until it is faded at the moment the game begins (and let go then). Only a source that is playing and an entity at the top of its scene are carried.
  private carryMusic(): void {
    const music = this.config?.menuMusic;
    const entity = music?.entity;
    const scene = entity?.scene;
    if (!music?.isPlaying || !entity || !scene || entity.parent) return;

    const index = scene.children.indexOf(entity);
    scene.remove(entity);
    this.carried = { music, entity, scene, index };
  }

  // The load did not happen: the music goes back into its scene, where it was.
  private putMusicBack(): void {
    if (!this.carried) return;

    const { entity, scene, index } = this.carried;
    this.carried = undefined;
    scene.add(entity, index);
  }

  // The carried music is done (it went down and was stopped, or the game ended): its entity is destroyed, as its scene would have.
  private releaseCarried(): void {
    if (!this.carried) return;

    const { music, entity } = this.carried;
    this.carried = undefined;
    music.stop();
    entity.destroy();
  }

  // The gain a fade took away goes back to the source (it is not playing: it was stopped, or it is a source the player never heard). Where the source is gone with its scene this changes nothing that is heard.
  private giveBackMusicGain(): void {
    if (this.musicGainTimer !== undefined) Invoke.clearUnscaledTimeout(this.musicGainTimer);
    this.musicGainTimer = undefined;
    if (!this.musicRest || this.musicRest.music.isPlaying) return;

    // After the curve of a fade the node holds its last value, zero: the events are cleared and the source's own gain is written again.
    gainNodeOf(this.musicRest.music)?.gain.cancelScheduledValues(0);
    this.musicRest.music.gain = this.musicRest.gain;
  }

  // A fade that is still going, or the silent moment before the stop (the player is back in the menu within it): the music has its volume again, and plays on.
  private cancelMusicFade(): void {
    if (this.musicStopTimer !== undefined && this.musicRest) {
      Invoke.clearUnscaledTimeout(this.musicStopTimer);
      this.musicStopTimer = undefined;
      this.bringMusicBack(this.musicRest.music, this.musicRest.gain, gainNodeOf(this.musicRest.music));
    }
    const fade = this.musicFade;
    if (!fade) return;

    if (fade.endTimer !== undefined) Invoke.clearUnscaledTimeout(fade.endTimer);
    if (fade.stepTimer !== undefined) Invoke.clearUnscaledInterval(fade.stepTimer);
    this.musicFade = undefined;
    this.bringMusicBack(fade.music, fade.gain, fade.node);
  }

  // The volume goes back up, in a short ramp (it may be half way down: a jump would be heard). On the audio clock where the node can be reached, else the property.
  private bringMusicBack(music: AudioSource, gain: number, node?: GainNode): void {
    if (!node) {
      music.gain = gain;
      return;
    }

    const now = AudioSystem.context.currentTime;
    const current = node.gain.value;
    node.gain.cancelScheduledValues(now);
    node.gain.setValueAtTime(current, now);
    node.gain.linearRampToValueAtTime(gain, now + 0.08);
  }

  private async showBackdrop(): Promise<void> {
    const config = this.config;
    if (!config || this.backdrop()) return;

    await SceneSystem.load(config.menuScene);
  }

  // A scene of the menu's backdrop can come back from a save as a leftover: only one of it is kept.
  private refreshBackdrop(): void {
    void this.showBackdrop().catch(error => console.error('[GameFlow] the backdrop of the menu could not be loaded:', error));
  }

  private removeBackdrop(): void {
    BraveEngine.scenes.filter(scene => scene.name === nameOf(this.config?.menuScene ?? '')).forEach(scene => SceneSystem.unload(scene));
  }

  private backdrop(): Scene | undefined {
    return BraveEngine.scenes.find(scene => scene.name === nameOf(this.config?.menuScene ?? ''));
  }

  // Every scene that is a level: not the persistent one (the one the config is in) and not the backdrop.
  private levels(): Scene[] {
    const persistent = this.config ? sceneOf(this.config.entity) : undefined;
    return BraveEngine.scenes.filter(scene => scene !== persistent && scene !== this.backdrop());
  }

  private resetSession(): void {
    this.onSessionReset.emit();
  }

  //#region Music

  private startMusic(): void {
    const music = this.config?.menuMusic;
    this.cancelMusicFade();
    if (!music?.src || music.isPlaying) return;

    // What a fade took away is given back now, before the music starts (see `fadeMusic()`): it plays as the scene made it. A source that a load made again (the Continue) is not the one that was faded; if it was saved at the gain
    // of a fade it gets back what the faded one had.
    if (this.musicRest && (this.musicRest.music === music || music.gain <= 0)) music.gain = this.musicRest.gain;
    music.loop = true;
    void music.play().catch(error => console.warn('[GameFlow] the menu music could not be started:', error));
  }

  // A load brings the menu's music back with the scenes, and the save says what the source was doing when the game was saved: that is not the flow's to repeat. The first frame that Restart keeps is taken while the music still plays
  // (under the black, before it goes down), so a Restart used to bring it back playing under the game. The music of the menu comes only through `startMusic()`. The one carried across a Continue is not the restored one and plays on.
  private silenceRestoredMusic(): void {
    const music = this.config?.menuMusic;
    if (music && music !== this.carried?.music) music.stop();
  }

  // The first source the flow is given is the scene's own: its clip and volume are kept. A source that a load made again gets them back, whatever the save held (the engine's `@SaveIgnore()` cannot do it here: in the editor's Play
  // the components of the copy the game runs on have ids of their own, and nothing of the scene asset matches them).
  private keepMenuMusicAsAuthored(music?: AudioSource): void {
    if (!music) return;

    const authored = this.menuMusicAuthored;
    if (!authored) {
      this.menuMusicAuthored = { src: music.src, gain: music.gain };
      return;
    }
    if (music.src !== authored.src) music.src = authored.src;
    if (music.gain !== authored.gain) music.gain = authored.gain;
  }

  private stopMusic(): void {
    const music = this.config?.menuMusic;
    if (music?.isPlaying) music.stop();
  }

  //#endregion

  //#region The rows

  private setPhase(phase: GameFlowPhase): void {
    this.saveGame.releaseDelete(false);
    this.state.phase = phase;
    // A list or a Controls screen of the menu does not follow it anywhere, and neither does the hold they had on the pad.
    if (phase !== 'menu') {
      this.state.list = this.state.controls = false;
      this.input.release('list');
      this.input.release('controls');
    }
    const inGame = phase === 'playing' || phase === 'entering';
    // The page takes the mouse and the keyboard while a screen of the flow is up; the game has them while it is played (the pause menu asks for them itself when it opens).
    UISystem.interactive = !inGame;
    // A click on the page that is not a button (the picture of the menu, the empty side of a list) goes on to the game, and the engine holds the pointer for a click on the game: a menu must keep the mouse, or the player cannot
    // choose anything. The pointer is taken on purpose where a game begins (`grabPointer()`, `holdPointer()`); `entering` is the game's, so a click there takes it if the browser did not give it at once.
    Cursor.autoLockOnClick = inGame;
    // A pointer that was held when a screen of the flow comes up (a browser tab's first click holds it; a game that could not start leaves it so) is let go: the screens are for the mouse.
    if (!inGame && phase !== 'loading' && Cursor.isLocked) Cursor.unlock();
    this.rebuild();
  }

  private show(screen: GameFlowScreen): void {
    this.saveGame.releaseDelete(false);
    this.state.screen = screen;
    this.state.focus = 0;
    this.clearConfirm();
    this.rebuild();
  }

  private rebuild(): void {
    const items = this.rows();
    this.state.items = items;
    if (!items[this.state.focus]?.enabled) this.state.focus = Math.max(items.findIndex(item => item.enabled), 0);
    this.changed();
  }

  private rows(): IGameFlowItem[] {
    if (!this.inMenu()) return [];

    if (this.state.screen === 'saves') {
      const rows = this.saved.flatMap(slot => [{ id: SAVE_PREFIX + slot, enabled: true }, { id: DELETE_PREFIX + slot, enabled: true }]);
      return [...rows, { id: 'back', enabled: true }];
    }

    if (this.state.screen === 'licenses') return [{ id: 'back', enabled: true }];

    if (this.state.screen === 'settings') {
      return [
        { id: 'volume', enabled: true },
        { id: 'music-volume', enabled: true },
        { id: 'fx-volume', enabled: true },
        { id: 'voice-volume', enabled: true },
        { id: 'reset:audio', enabled: true },
        // Off in the editor's Play, where the window is the editor's.
        { id: 'display', enabled: this.pauseMenu.state.canChooseDisplay },
        ...this.graphics.state.options.map(option => ({ id: GRAPHICS_PREFIX + option.id, enabled: true })),
        { id: 'reset:graphics', enabled: true },
        { id: 'field-of-view', enabled: true },
        { id: 'sensitivity', enabled: true },
        { id: 'invert-y', enabled: true },
        { id: 'reset:game', enabled: true },
        ...(Translate.languages.length > 1 ? [{ id: 'language', enabled: true }] : []),
        { id: 'subtitles', enabled: true },
        { id: 'subtitle-size', enabled: true },
        { id: 'reset:language', enabled: true },
        { id: 'controls', enabled: true },
        { id: 'back', enabled: true },
      ];
    }
    return [
      { id: 'continue', enabled: this.state.canContinue },
      { id: 'new-game', enabled: true },
      { id: 'settings', enabled: true },
      ...(this.pauseMenu.state.canQuit ? [{ id: 'quit', enabled: true }] : []),
      // The small link at the foot of the screen: the last stop of the list.
      { id: 'licenses', enabled: true },
    ];
  }

  private move(direction: number): void {
    // The licences have only Back to focus: up and down scroll the text.
    if (this.state.screen === 'licenses') {
      this.state.licensesScroll += direction;
      this.sounds.play('move');
      this.changed();
      return;
    }
    const items = this.state.items;
    if (items.length === 0) return;

    this.saveGame.releaseDelete(false);
    if (this.state.screen === 'saves') {
      this.moveSaves(0, direction);
      return;
    }

    let index = this.state.focus;
    for (let tried = 0; tried < items.length; tried++) {
      index = (index + direction + items.length) % items.length;
      if (items[index].enabled) break;
    }
    this.clearConfirm();
    if (index !== this.state.focus) this.sounds.play('move');
    this.state.focus = index;
    this.changed();
  }

  // The saves screen is a grid of cards, SAVE_COLUMNS to a line, then Back. The focus is an index into `items`: two for each card, the save itself and its delete button (in the card's corner, so Up from the card reaches it
  // and Down comes back). Left and Right go from card to card of a line, Up from a card's delete button to the card above, and Down from a card to the one below, or to Back past the last line.
  private moveSaves(horizontal: number, vertical: number): void {
    const cards = this.saved.length, back = cards * 2, at = this.state.focus;
    let index = at;
    if (at === back) {
      if (vertical < 0 && cards > 0) index = Math.floor((cards - 1) / SAVE_COLUMNS) * SAVE_COLUMNS * 2;
    } else {
      const card = Math.floor(at / 2), isDelete = at % 2 === 1, line = Math.floor(card / SAVE_COLUMNS), lastLine = Math.floor((cards - 1) / SAVE_COLUMNS);
      if (horizontal !== 0) {
        const next = card + horizontal;
        if (next >= 0 && next < cards && Math.floor(next / SAVE_COLUMNS) === line) index = next * 2 + (isDelete ? 1 : 0);
      } else if (vertical < 0) {
        if (!isDelete) index = at + 1;
        else if (line > 0) index = (card - SAVE_COLUMNS) * 2;
      } else if (vertical > 0) {
        if (isDelete) index = at - 1;
        else if (card + SAVE_COLUMNS < cards) index = (card + SAVE_COLUMNS) * 2;
        else index = line < lastLine ? (cards - 1) * 2 : back;
      }
    }
    this.clearConfirm();
    if (index !== at) this.sounds.play('move');
    this.state.focus = index;
    this.changed();
  }

  private confirm(): void {
    const item = this.state.items[this.state.focus];
    if (!item) return;
    // Enter or the pad's A on a delete button begins the hold; the release ends it.
    if (item.id.startsWith(DELETE_PREFIX)) {
      if (this.inMenu() && !this.busy) this.saveGame.holdDelete(item.id.slice(DELETE_PREFIX.length));
      return;
    }
    this.activate(item.id);
  }

  // Left and right change the value of the row the keyboard or the pad is on (a slider or a drop-down); on any other row they do nothing. The sound says that the value did change: a slider at its end says nothing.
  private adjust(direction: number): void {
    // On the saves screen they go from card to card.
    if (this.state.screen === 'saves') {
      this.saveGame.releaseDelete(false);
      this.moveSaves(direction, 0);
      return;
    }
    const id = this.state.items[this.state.focus]?.id;
    if (!id) return;

    const before = this.valueOf(id);
    const wantsFullscreen = id === 'display' && (direction > 0) !== this.pauseMenu.state.fullscreen;
    this.change(id, direction);
    // The window answers a moment later, so for it the choice itself is what counts.
    if (wantsFullscreen || (before !== undefined && this.valueOf(id) !== before)) this.sounds.play(this.isList(id) ? 'confirm' : 'slider');
  }

  private isList(id: string): boolean {
    return LIST_ROWS.includes(id) || (id.startsWith(GRAPHICS_PREFIX) && !this.isToggle(id));
  }

  private isToggle(id: string): boolean {
    return TOGGLE_ROWS.includes(id) || (id.startsWith(GRAPHICS_PREFIX) && this.graphics.state.toggles.includes(id.slice(GRAPHICS_PREFIX.length)));
  }

  // Enter or A on a toggle: the next word, and the first after the last (of two, the other one). Left and Right are the ones before and after (`change()`).
  private cycle(id: string): void {
    if (TOGGLE_ROWS.includes(id)) {
      // Two words: the other one. Left is the first (Window, Off), Right the second (Fullscreen, On).
      this.change(id, this.isSecond(id) ? -1 : 1);
    } else {
      const option = this.graphicsOption(id);
      if (!option) return;

      const next = option.values[(option.values.findIndex(item => item.value === option.value) + 1) % option.values.length];
      this.graphics.set(id.slice(GRAPHICS_PREFIX.length), next.value);
    }
    this.sounds.play('confirm');
  }

  // Whether a two-word toggle is on its second word now.
  private isSecond(id: string): boolean {
    switch (id) {
      case 'display': return this.pauseMenu.state.fullscreen;
      case 'invert-y': return this.pauseMenu.state.invertY;
      default: return Subtitles.enabled;
    }
  }

  private graphicsOption(id: string) {
    return this.graphics.state.options.find(option => GRAPHICS_PREFIX + option.id === id);
  }

  // What a row holds now, to see whether a step changed it; nothing for a row with no value.
  private valueOf(id: string): number | string | undefined {
    const menu = this.pauseMenu.state;
    if (id.startsWith(GRAPHICS_PREFIX)) return String(this.graphicsOption(id)?.value);
    const values: Record<string, number | string> = {
      volume: menu.volume, 'music-volume': menu.musicVolume, 'fx-volume': menu.fxVolume, 'voice-volume': menu.voiceVolume,
      'field-of-view': menu.fieldOfView, sensitivity: menu.sensitivity, 'invert-y': String(menu.invertY),
      language: Translate.language, subtitles: String(Subtitles.enabled), 'subtitle-size': menu.subtitleSize,
    };
    return values[id];
  }

  private change(id: string, direction: number): void {
    const menu = this.pauseMenu;
    switch (id) {
      case 'volume': menu.setVolume(menu.state.volume + direction * STEPS.volume); break;
      case 'music-volume': menu.setMusicVolume(menu.state.musicVolume + direction * STEPS['music-volume']); break;
      case 'fx-volume': menu.setFxVolume(menu.state.fxVolume + direction * STEPS['fx-volume']); break;
      case 'voice-volume': menu.setVoiceVolume(menu.state.voiceVolume + direction * STEPS['voice-volume']); break;
      case 'field-of-view': menu.setFieldOfView(menu.state.fieldOfView + direction * STEPS['field-of-view']); break;
      case 'sensitivity': menu.setSensitivity(menu.state.sensitivity + direction * STEPS.sensitivity); break;
      // The two-word choices: Left is the first (Window, Off), Right the second (Fullscreen, On).
      case 'display': menu.setFullscreen(direction > 0); break;
      case 'invert-y': menu.setInvertY(direction > 0); break;
      case 'subtitles': menu.setSubtitles(direction > 0); this.changed(); break;
      case 'subtitle-size': menu.setSubtitleSize(menu.state.subtitleSize + direction * STEPS['subtitle-size']); break;
      case 'language': this.nextLanguage(direction); break;
      default:
        // A graphics option: the value before or after in its list (on an on/off one Left is Off and Right is On, as the subtitles').
        if (id.startsWith(GRAPHICS_PREFIX)) this.graphics.step(id.slice(GRAPHICS_PREFIX.length), direction);
        break;
    }
  }

  private async restoreDefaults(section: SettingsSection): Promise<void> {
    await this.pauseMenu.restoreDefaults(section);
    this.changed();
  }

  private nextLanguage(direction: number): void {
    const languages = Translate.languages;
    if (languages.length < 2) return;

    const at = languages.findIndex(language => language.code === Translate.language);
    const next = languages[(at + direction + languages.length) % languages.length];
    void this.pauseMenu.setLanguage(next.code).then(() => this.changed());
  }

  // A row that is asked twice (Quit, a Restore defaults): the first ask says so for three seconds, the second does it.
  private ask(id: string, run: () => void): void {
    if (this.state.confirming === id) {
      this.clearConfirm();
      run();
      return;
    }
    this.clearConfirm();
    this.state.confirming = id;
    this.confirmTimer = Invoke.setUnscaledTimeout(() => this.clearConfirm(), CONFIRM_MS);
    this.changed();
  }

  private clearConfirm(): void {
    if (this.confirmTimer !== undefined) Invoke.clearUnscaledTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
    if (this.state.confirming === '') return;

    this.state.confirming = '';
    this.changed();
  }

  //#endregion

  private changed(): void {
    this.state.hasPlayer = playerIsThere();
    this.onChange.emit({ ...this.state, items: this.state.items.map(item => ({ ...item })) });
  }
}

// The name a scene has once loaded: the file name without its extension (`main.scn` is `main`).
function nameOf(file: string): string {
  return file.replace(/\.[^.]+$/, '');
}

// The player is in a scene that is on: a root entity that is on with a `PlayerMovement`, the way the pause menu finds the player (every level of the project has it as a root). A scene that is loaded and not enabled does not count (the
// level the menu keeps built and off), nor a player that is switched off (the other of a pair).
function playerIsThere(): boolean {
  return BraveEngine.scenes.some(scene => scene.active && scene.children.some(root => root.activeInHierarchy && !!root.getComponent(PlayerMovement)));
}

// The scene an entity is in: its top entity says (the children do not).
function sceneOf(entity: Entity): Scene | undefined {
  let top = entity;
  while (top.parent) top = top.parent;
  return top.scene;
}

// What a fade of the music is: the source, the gain it had, its gain node (the fade is on the audio clock when it is there) and the timers of a fade (the end of one on the audio clock, the steps of one by hand).
interface IMusicFade {
  music: AudioSource;
  gain: number;
  node?: GainNode;
  endTimer?: number;
  stepTimer?: number;
}

// The node a source plays through. Not a public part of the source: it is looked for, and a fade without it is done by hand.
function gainNodeOf(music: AudioSource): GainNode | undefined {
  return (music as unknown as { gainNode?: GainNode }).gainNode;
}
