import { IPlayerGraphicsOption, PlayerGraphicsValue, Signal } from '@brave/core';
/** What the settings pages show of the graphics. */
export interface IGraphicsSettingsState {
    /** The choices the project lets the player make, in the order the menus show them (the lists of values first, then the on/off ones), each with the values it takes and the one in force. Empty when the project lets none be changed. */
    options: IPlayerGraphicsOption[];
    /** The ids of the options that are drawn as a segmented control (a few short words side by side) and not as a list: the ones with few values and short words (`TOGGLE_MAX_VALUES`, `TOGGLE_MAX_LETTERS`). The pages and the keys all read this one list. */
    toggles: string[];
}
/**
 * The player's graphics settings. WHICH ones the player may change is the project's (Project Settings > Player Graphics, `playerGraphics.options` in project.json); the engine's `PlayerGraphics` says what each takes and lays the
 * player's choice over what the project made (the post-process stacks and their volumes, the Quality settings) without writing into any of them. The menus are built from `state.options`: nothing of this list is written in them.
 *
 * The choices are the player's own, so the game keeps them in the Vault (`@Store`, `settings.playerGraphics`) and makes them again when it starts. Only what the player chose is kept: a value the project made (an On, a Default) is
 * "as the project made it", which is no choice. A choice of an option the project no longer lets be changed stays stored and does nothing. `restoreDefaults()` forgets them all.
 *
 * The editor drops the choices when a Play stops, so one made while playing never reaches what the project saves.
 */
export declare class GraphicsSettings {
    state: IGraphicsSettingsState;
    /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
    onChange: Signal<IGraphicsSettingsState>;
    /** The player's choices, by the id of the option. */
    saved?: Record<string, PlayerGraphicsValue>;
    private listening;
    onStart(): void;
    onDestroy(): void;
    /** Chooses a value of an option, in force from the next frame, and keeps it. Nothing happens for an option the project does not let be changed or a value it does not take. */
    set(id: string, value: PlayerGraphicsValue): void;
    /** Left or right on an option (the keyboard and the pad): the value before or after the one in force in its list. It stops at the ends; on an on/off one Left is Off and Right is On. */
    step(id: string, direction: number): void;
    /** Forgets the player's graphics choices: the project's own picture comes back. */
    restoreDefaults(): void;
    private changed;
}
