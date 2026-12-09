import { Signal } from '@brave/core';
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
export declare class SaveGame {
    hud: Hud;
    pauseMenu: PauseMenu;
    flow: GameFlow;
    sounds: UiSounds;
    input: MenuInput;
    state: ISaveGameState;
    /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
    onChange: Signal<ISaveGameState>;
    /** A save was deleted. */
    onRemoved: Signal<{
        slot: string;
    }>;
    /** How many campaigns have begun, so that a number is never given twice (a deleted save does not free its own). */
    campaignCount?: number;
    private campaign;
    private restored;
    private holdTimer;
    private menuWasOpen;
    private saveKey?;
    private loadKey?;
    private reloadGuard;
    private start;
    onStart(): void;
    onDestroy(): void;
    /** What a save keeps of this service: the campaign it is part of. */
    onSave(): {
        campaign: ICampaign | undefined;
    };
    onRestore(data: {
        campaign?: ICampaign;
    }): void;
    /** The slot `quick-save` saves to and `quick-load` loads from: the campaign's own. */
    get quickSlot(): string;
    /** A New Game begins: its saves are of a new campaign. Nothing saved is touched. */
    newCampaign(): void;
    /** A new game starts, or the game ended and the main menu is back (`GameFlow.onSessionReset`): nothing is under way, and the first frame of the last game is not this one's, nor its campaign. The saves are the player's and stay. */
    reset(): void;
    /**
     * Keeps the game as it is on its first frame, for Restart. The `GameFlow` calls it when a level has started; it does nothing while the main menu has the screen (the scenes are then the intro's, not a game). `force` is the
     * `GameFlow`'s own: it asks for it under the curtain, once the level is in and before the game is "playing" (the snapshot holds the page for a moment, and under the black nobody sees it).
     */
    rememberStart(force?: boolean): void;
    /** The first frame that was kept is dropped (the game ended, or a new one is about to start): Restart is off until another is kept. */
    forgetStart(): void;
    /** Writes the game as it is now to `slot`, replacing what was there, with a picture of it. */
    save(slot: string): Promise<void>;
    /** Brings back the game that was saved in `slot`: the one running is dropped. Says so when there is none. */
    load(slot: string): Promise<void>;
    /** Puts the game back as it was on its first frame, the one running dropped: the scenes, the inventory, the Journal, the Director. The player's settings and the saves stay as they are. */
    restart(): Promise<void>;
    /** Deletes the save in `slot` and its picture. The menus do not call it straight: a delete is held (`holdDelete()`). */
    remove(slot: string): Promise<void>;
    /**
     * The delete button of `slot` went down (a pointer, Enter, the pad's A): the save goes when it has been held for a second, and stays if `releaseDelete()` comes first. `fromMenuInput` is for a press the page heard of
     * from `MenuInput`: by the time its call gets here a tap may be over, its release with it, and nothing is started then.
     */
    holdDelete(slot: string, fromMenuInput?: boolean): void;
    /** The delete button was let go (or the focus left it, or the screen changed): what was being deleted stays. `heard` plays the sound of giving up. */
    releaseDelete(heard?: boolean): void;
    /** The picture of the save in `slot` as a data URL, or empty: none was kept with it, or this engine keeps none. The page asks for one slot at a time. */
    picture(slot: string): Promise<string>;
    /** Reads what is saved again (the page shows it when the menu opens, and after every save). Only the small records are read, never a save nor a picture. */
    refresh(): Promise<void>;
    private bringBack;
    private whyNotLoaded;
    private get running();
    private adoptCampaign;
    private details;
    private view;
    private campaignIdOf;
    private campaignNameOf;
    private nameOf;
    private whenOf;
    private infoOf;
    private say;
    private busy;
    private changed;
}
