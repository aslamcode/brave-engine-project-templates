import { BraveEngine, BraveEngineModeEnum, IGameSnapshot, Inject, Input, Invoke, ISaveMeta, SaveSystem, Screen, Service, Signal, Store, Translate } from '@brave/core';
import { phrase } from '../scripts/shared/phrase';
import type { GameFlow } from './game-flow.service';
import { Hud } from './hud.service';
import { MenuInput } from './menu-input.service';
import { PauseMenu } from './pause-menu.service';
import { UiSounds } from './ui-sounds.service';

/** One place the game can be saved to, as the menu page shows it. */
export interface ISaveSlotView {
  id: string;
  name: string;
  /** Nothing is saved there. */
  empty: boolean;
  /** When it was saved, as the player reads it. */
  when: string;
  /** What the game said of itself when it saved ("Health 80"), or "Empty". */
  info: string;
  /** Which campaign it is from ("Campaign 2"), when there is more than one to tell apart; else empty. */
  campaign: string;
  /** `Date.now()` of the save, 0 when empty: a new one is a new picture. */
  savedAt: number;
}

/** What the page shows: the slots, the saves, the one being deleted, the last thing the saves said, whether one is under way, and whether the game can be restarted. */
export interface ISaveGameState {
  /** The pause menu's places: the quick save of the campaign being played and the three the player chooses. */
  slots: ISaveSlotView[];
  /** Every save there is, of every campaign, the newest first: the rows of Continue. */
  saved: ISaveSlotView[];
  /** The slot whose delete button is being held down, or empty. */
  deleting: string;
  /** What the last save or load said ("Saved to Slot 1", "Nothing is saved in Slot 2"), or empty. */
  message: string;
  /** A save, a load or a restart is under way: the page takes no other. */
  busy: boolean;
  /** The game has its first frame kept (it is taken when the game starts), so it can be restarted. */
  canRestart: boolean;
}

/** One game from New Game on: its saves say which one they are of, and it has a quick save of its own. */
export interface ICampaign {
  id: string;
  /** 1 for the first New Game, and one more for each after it. */
  number: number;
  /** `Date.now()` of its New Game. */
  startedAt: number;
}

// The places a game is saved to: the quick one (the `quick-save` and `quick-load` actions: F5 and F9 by default), one for each campaign, and three the player chooses in the pause menu, shared by all. The ids are the names the
// engine keeps them under; the names (and every line this service says) are the language files' (`saves.*`), with these English words when there is no entry.
const QUICK = 'quick';
const MANUAL = ['slot-1', 'slot-2', 'slot-3'];
const NAMES: Record<string, string> = { quick: 'Quick', 'slot-1': 'Slot 1', 'slot-2': 'Slot 2', 'slot-3': 'Slot 3' };
// How long the delete button is held before the save goes. The page's ring takes the same time (`--hold`, hud.css).
const DELETE_HOLD_MS = 1000;
// The picture a save keeps: WebP, this wide at most (the height follows the screen's shape). A high quality on purpose, so that it holds up when it is seen big: a flat greybox frame is some 35 KB, a detailed one more.
const PICTURE = { maxWidth: 1024, quality: 0.92 };

// The engine's `Screen.capture()` and the pictures of `SaveSystem` are newer than some engines this project may be opened with, so they are asked for and never assumed: without them a save has no picture and is otherwise the same.
const SCREEN = Screen as unknown as { capture?: (options: { maxWidth: number; quality: number }) => Promise<Blob | null> };
const SAVES = SaveSystem as unknown as {
  save: (slot: string, details: Record<string, unknown>, options?: { picture: Promise<Blob | null> | null }) => Promise<ISaveMeta>;
  loadPicture?: (slot: string) => Promise<Blob | null>;
};

/**
 * Saving the game and loading it back: the `quick-save` action (F5 by default) saves to the quick slot and `quick-load` (F9) loads it, and the pause menu has three slots more, each with the time it was saved and what the game said of itself then. The engine's
 * `SaveSystem` does the work (a print of the whole game: the scenes, the services that keep state, the Director); this is the player's side of it. What this game keeps in a save is whatever its scripts keep in fields
 * (`@Saved()` for what a scene file should not hold) and its services (`Inventory`, `Journal`).
 *
 * A save is taken only while the game runs or is paused by a menu; a load builds the saved game and drops the one that was running, then puts the player's own settings (the sensitivity, the field of view) on the
 * new camera and closes the pause menu. The saves are kept in the Vault of this game, so a game and another never share them.
 *
 * Each save keeps a picture of the game as it was (the engine's `Screen.capture()`, 1024 px wide; the menus are HTML over the canvas and are not in it), read by the page one at a time with `picture(slot)`. A save never
 * fails for want of one. A save is deleted by holding its button (`holdDelete()`, `releaseDelete()`): the time is this service's, the same for the mouse, the keyboard and the pad.
 *
 * Every New Game begins a CAMPAIGN (`newCampaign()`), which never deletes a save: each save says which campaign it is of, each campaign has a quick save of its own, and loading a save goes on in its campaign (the saved
 * state carries it). A save made before there were campaigns, and a level played on its own in the editor, have none: their quick save is the plain `quick`.
 *
 * Restart is a load of the game as it was on its first frame: once everything has started, one frame in, the game is printed with `SaveSystem.createSnapshot()` and kept in memory (not in a slot: it is not the
 * player's, and a slot would outlive a new version of the game). The Services come back through the same `onSave()` / `onRestore()` a save uses, so the inventory, the Journal and the Director are at their start
 * with nothing to reset by hand, and the player's settings and the saves are left as they were. The cost is that snapshot in memory: about the size of a save of the level, before it is compressed.
 */
@Service()
export class SaveGame {

  @Inject(Hud) hud!: Hud;
  @Inject(PauseMenu) pauseMenu!: PauseMenu;
  @Inject('GameFlow') flow!: GameFlow;
  @Inject(UiSounds) sounds!: UiSounds;
  @Inject(MenuInput) input!: MenuInput;

  state: ISaveGameState = {
    slots: [QUICK, ...MANUAL].map(id => ({ id, name: NAMES[id], empty: true, when: '', info: 'Empty', campaign: '', savedAt: 0 })),
    saved: [],
    deleting: '',
    message: '',
    busy: false,
    canRestart: false,
  };

  /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
  onChange = new Signal<ISaveGameState>();

  /** A save was deleted. */
  onRemoved = new Signal<{ slot: string }>();

  /** How many campaigns have begun, so that a number is never given twice (a deleted save does not free its own). */
  @Store({ prefix: 'saves', customName: 'campaigns' }) campaignCount?: number;

  // The campaign being played. None: a save from before campaigns, a level played on its own, or the main menu.
  private campaign: ICampaign | undefined = undefined;
  // What the load that is going found in the save, taken up when it is over: a save with no campaign says nothing at all.
  private restored: ICampaign | undefined = undefined;
  private holdTimer: number | undefined = undefined;
  private menuWasOpen = false;

  private saveKey?: Parameters<typeof Input.removeListner>[0];
  private loadKey?: Parameters<typeof Input.removeListner>[0];
  // The browser's own reload is not an action: the player may move quick save off F5, and F5 must still never reload the game.
  private reloadGuard = (event: KeyboardEvent) => { if (event.code === 'F5') event.preventDefault(); };
  // Set to undefined by hand, not only declared: a hot reload during Play removes the own properties a new instance does not have, and the kept start would go with it.
  private start: IGameSnapshot | undefined = undefined;

  onStart() {
    // F5 is the browser's own key for a reload: the game keeps it, wherever quick save is bound (`preventDefault()` is the callback's to ask, and does nothing for a pad).
    window.addEventListener('keydown', this.reloadGuard);
    this.saveKey = Input.action('quick-save').down(event => {
      event.preventDefault();
      if (BraveEngine.mode === BraveEngineModeEnum.Running) void this.save(this.quickSlot);
    });
    this.loadKey = Input.action('quick-load').down(event => {
      event.preventDefault();
      if (BraveEngine.mode === BraveEngineModeEnum.Running) void this.load(this.quickSlot);
    });
    void this.refresh();
    // The slots' names and what they say of themselves are words: said again when the language changes.
    Translate.onChange.on(() => void this.refresh(), this);
    // The first frame, not now: the Services start after the scenes, in the call that begins it, so the game is whole only once that frame has begun (and a timer of the engine does not run while it is not playing).
    Invoke.setTimeout(() => this.rememberStart(), 0);
    this.flow.onSessionReset.on(() => this.reset(), this);
    // A load is over: the game goes on in the campaign of what was loaded.
    SaveSystem.onRestored.on(() => this.adoptCampaign(), this);
    // A hold on a delete button ends with the pad's A or Enter, and with the pause menu it was in.
    this.input.onRelease.on(() => this.releaseDelete(), this);
    this.pauseMenu.onChange.on(menu => {
      if (this.menuWasOpen && !menu.open) this.releaseDelete(false);
      this.menuWasOpen = menu.open;
    }, this);
  }

  onDestroy() {
    window.removeEventListener('keydown', this.reloadGuard);
    if (this.saveKey) Input.removeListner(this.saveKey);
    if (this.loadKey) Input.removeListner(this.loadKey);
    this.saveKey = this.loadKey = undefined;
    this.start = undefined;
    this.releaseDelete(false);
  }

  /** What a save keeps of this service: the campaign it is part of. */
  onSave() {
    return { campaign: this.campaign };
  }

  onRestore(data: { campaign?: ICampaign }): void {
    this.restored = data?.campaign;
  }

  /** The slot `quick-save` saves to and `quick-load` loads from: the campaign's own. */
  get quickSlot(): string {
    return this.campaign ? `${QUICK}-${this.campaign.id}` : QUICK;
  }

  /** A New Game begins: its saves are of a new campaign. Nothing saved is touched. */
  newCampaign(): void {
    const number = (this.campaignCount ?? 0) + 1;
    this.campaignCount = number;
    this.campaign = { id: Date.now().toString(36), number, startedAt: Date.now() };
    void this.refresh();
  }

  /** A new game starts, or the game ended and the main menu is back (`GameFlow.onSessionReset`): nothing is under way, and the first frame of the last game is not this one's, nor its campaign. The saves are the player's and stay. */
  reset(): void {
    this.releaseDelete(false);
    this.campaign = this.restored = undefined;
    this.state.busy = false;
    this.state.message = '';
    this.forgetStart();
  }

  /**
   * Keeps the game as it is on its first frame, for Restart. The `GameFlow` calls it when a level has started; it does nothing while the main menu has the screen (the scenes are then the intro's, not a game). `force` is the
   * `GameFlow`'s own: it asks for it under the curtain, once the level is in and before the game is "playing" (the snapshot holds the page for a moment, and under the black nobody sees it).
   */
  rememberStart(force = false): void {
    if (!force && !this.flow.isPlaying()) return;

    try {
      this.start = SaveSystem.createSnapshot();
    } catch (error) {
      console.error('[SaveGame] the start of the game could not be kept: Restart is off.', error);
    }
    this.state.canRestart = this.start !== undefined;
    this.changed();
  }

  /** The first frame that was kept is dropped (the game ended, or a new one is about to start): Restart is off until another is kept. */
  forgetStart(): void {
    this.start = undefined;
    this.state.canRestart = false;
    this.changed();
  }

  /** Writes the game as it is now to `slot`, replacing what was there, with a picture of it. */
  async save(slot: string): Promise<void> {
    if (this.state.busy || !this.running) return;

    this.releaseDelete(false);
    this.busy(true);
    try {
      // Asked for before the save is taken: it is the picture of the frame drawn next, the game as the save has it.
      const picture = SCREEN.capture ? SCREEN.capture(PICTURE) : null;
      await SAVES.save(slot, this.details(), { picture });
      this.say(phrase('saves.saved', 'Game saved ({slot})', { slot: this.nameOf(slot) }));
    } catch (error) {
      console.error('[SaveGame] the game could not be saved:', error);
      this.sounds.play('error');
      this.say(phrase('saves.saveFailed', 'The game could not be saved'));
    }
    await this.refresh();
    this.busy(false);
  }

  /** Brings back the game that was saved in `slot`: the one running is dropped. Says so when there is none. */
  async load(slot: string): Promise<void> {
    await this.bringBack(async () => {
      if (!(await SaveSystem.load(slot))) {
        this.sounds.play('error');
        return phrase('saves.nothingIn', 'No saved game ({slot})', { slot: this.nameOf(slot) });
      }

      this.pauseMenu.reapply();
      return phrase('saves.loaded', 'Game loaded ({slot})', { slot: this.nameOf(slot) });
    }, error => this.whyNotLoaded(error));
  }

  /** Puts the game back as it was on its first frame, the one running dropped: the scenes, the inventory, the Journal, the Director. The player's settings and the saves stay as they are. */
  async restart(): Promise<void> {
    const start = this.start;
    if (!start) return;

    await this.bringBack(async () => {
      await SaveSystem.restoreSnapshot(start);
      this.pauseMenu.reapply();
      return phrase('saves.restarted', 'Game restarted');
    }, () => phrase('saves.restartFailed', 'The game could not be restarted'));
  }

  /** Deletes the save in `slot` and its picture. The menus do not call it straight: a delete is held (`holdDelete()`). */
  async remove(slot: string): Promise<void> {
    if (this.state.busy) return;

    this.busy(true);
    const name = this.nameOf(slot);
    try {
      await SaveSystem.removeSnapshot(slot);
      this.sounds.play('confirm');
      this.say(phrase('saves.deleted', 'Save deleted ({slot})', { slot: name }));
    } catch (error) {
      console.error('[SaveGame] the save could not be deleted:', error);
      this.sounds.play('error');
      this.say(phrase('saves.deleteFailed', 'The save could not be deleted'));
    }
    await this.refresh();
    this.busy(false);
    this.onRemoved.emit({ slot });
  }

  /**
   * The delete button of `slot` went down (a pointer, Enter, the pad's A): the save goes when it has been held for a second, and stays if `releaseDelete()` comes first. `fromMenuInput` is for a press the page heard of
   * from `MenuInput`: by the time its call gets here a tap may be over, its release with it, and nothing is started then.
   */
  holdDelete(slot: string, fromMenuInput = false): void {
    if (this.state.busy || this.state.deleting === slot) return;
    if (!this.state.saved.some(save => save.id === slot) || (fromMenuInput && !this.input.confirmHeld)) return;

    this.releaseDelete(false);
    this.state.deleting = slot;
    this.sounds.play('move');
    // A timer of the browser's own: it runs behind the pause menu too, where the game's stand still.
    this.holdTimer = Invoke.setUnscaledTimeout(() => {
      this.holdTimer = undefined;
      this.state.deleting = '';
      void this.remove(slot);
    }, DELETE_HOLD_MS);
    this.changed();
  }

  /** The delete button was let go (or the focus left it, or the screen changed): what was being deleted stays. `heard` plays the sound of giving up. */
  releaseDelete(heard = true): void {
    if (this.state.deleting === '') return;

    if (this.holdTimer !== undefined) Invoke.clearUnscaledTimeout(this.holdTimer);
    this.holdTimer = undefined;
    this.state.deleting = '';
    if (heard) this.sounds.play('back');
    this.changed();
  }

  /** The picture of the save in `slot` as a data URL, or empty: none was kept with it, or this engine keeps none. The page asks for one slot at a time. */
  async picture(slot: string): Promise<string> {
    if (!SAVES.loadPicture) return '';

    try {
      const picture = await SAVES.loadPicture(slot);
      return picture ? await dataUrlOf(picture) : '';
    } catch (error) {
      console.warn(`[SaveGame] the picture of "${slot}" could not be read:`, error);
      return '';
    }
  }

  /** Reads what is saved again (the page shows it when the menu opens, and after every save). Only the small records are read, never a save nor a picture. */
  async refresh(): Promise<void> {
    const metas = await SaveSystem.slots();
    const bySlot = new Map(metas.map(meta => [meta.slot, meta]));
    // A campaign is named only where there is more than one to tell apart. In the pause menu the one being played counts, saved or not.
    const campaigns = new Set(metas.map(meta => this.campaignIdOf(meta)));
    const inPause = new Set(campaigns).add(this.campaign?.id ?? '');
    this.state.slots = [this.quickSlot, ...MANUAL].map(id => this.view(id, bySlot.get(id), inPause.size > 1));
    this.state.saved = metas.map(meta => this.view(meta.slot, meta, campaigns.size > 1));
    this.changed();
  }

  // Swaps the game that runs for another one (a slot, or the start): `bring` does it and says what to tell the player. The editor restores only a game that is running (a paused one is refused), and a pause menu holds
  // the game still: it is closed first, which gives the game back (and asks for the pointer: the click on the button is the player's). A swap that does not happen leaves the game running, and Esc opens the menu again.
  private async bringBack(bring: () => Promise<string>, failed: (error: unknown) => string): Promise<void> {
    if (this.state.busy || !this.running) return;

    this.busy(true);
    if (this.pauseMenu.state.open) this.pauseMenu.resume();
    try {
      this.say(await bring());
    } catch (error) {
      console.error('[SaveGame] the game could not be brought back:', error);
      this.sounds.play('error');
      this.say(failed(error));
    }
    this.busy(false);
  }

  // A save of an older version of the engine is refused before anything is touched: the game goes on as it was, and the player is told what to do.
  private whyNotLoaded(error: unknown): string {
    return String((error as Error)?.message ?? error).includes('is not one this engine reads') ? phrase('saves.tooOld', 'This save is from an older version: save again') : phrase('saves.loadFailed', 'The save could not be loaded');
  }

  // A game that stands still behind a menu is saved too; one that is not playing is not.
  private get running(): boolean {
    if (!this.flow.isPlaying()) return false;
    return BraveEngine.mode === BraveEngineModeEnum.Running || BraveEngine.mode === BraveEngineModeEnum.Paused;
  }

  private adoptCampaign(): void {
    this.campaign = this.restored;
    this.restored = undefined;
    void this.refresh();
  }

  // What the save says of itself, for the menus: the health, and the campaign it is of.
  private details(): Record<string, unknown> {
    const campaign = this.campaign ? { campaign: this.campaign.id, campaignNumber: this.campaign.number } : {};
    return { health: Math.round(this.hud.state.health), ...campaign };
  }

  private view(id: string, meta: ISaveMeta | undefined, named: boolean): ISaveSlotView {
    return {
      id,
      name: this.nameOf(id),
      empty: !meta,
      when: meta ? this.whenOf(meta) : '',
      info: meta ? this.infoOf(meta) : phrase('saves.empty', 'Empty'),
      campaign: meta && named ? this.campaignNameOf(meta) : '',
      savedAt: meta?.savedAt ?? 0,
    };
  }

  private campaignIdOf(meta: ISaveMeta): string {
    const id = meta.details?.campaign;
    return typeof id === 'string' ? id : '';
  }

  private campaignNameOf(meta: ISaveMeta): string {
    const number = meta.details?.campaignNumber;
    return typeof number === 'number' ? phrase('saves.campaign', 'Campaign {number}', { number }) : phrase('saves.earlierCampaign', 'Earlier campaign');
  }

  private nameOf(slot: string): string {
    const kind = slot === QUICK || slot.startsWith(`${QUICK}-`) ? QUICK : slot;
    return NAMES[kind] ? phrase(`saves.slots.${kind}`, NAMES[kind]) : slot;
  }

  private whenOf(meta: ISaveMeta): string {
    return new Date(meta.savedAt).toLocaleString(Translate.language || [], { dateStyle: 'short', timeStyle: 'short' });
  }

  private infoOf(meta: ISaveMeta): string {
    const health = meta.details?.health;
    return typeof health === 'number' ? `${this.whenOf(meta)} · ${phrase('hud.health', 'Health')} ${health}` : this.whenOf(meta);
  }

  private say(message: string): void {
    this.state.message = message;
    this.hud.showMessage(message);
    this.changed();
  }

  private busy(busy: boolean): void {
    this.state.busy = busy;
    this.changed();
  }

  private changed(): void {
    this.onChange.emit({ ...this.state, slots: this.state.slots.map(slot => ({ ...slot })), saved: this.state.saved.map(slot => ({ ...slot })) });
  }
}

function dataUrlOf(picture: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(picture);
  });
}
