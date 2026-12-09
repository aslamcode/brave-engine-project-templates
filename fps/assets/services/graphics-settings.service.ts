import { IPlayerGraphicsOption, PlayerGraphics, PlayerGraphicsIdEnum, PlayerGraphicsValue, Service, Signal, Store } from '@brave/core';

/** What the settings pages show of the graphics. */
export interface IGraphicsSettingsState {
  /** The choices the project lets the player make, in the order the menus show them (the lists of values first, then the on/off ones), each with the values it takes and the one in force. Empty when the project lets none be changed. */
  options: IPlayerGraphicsOption[];
  /** The ids of the options that are drawn as a segmented control (a few short words side by side) and not as a list: the ones with few values and short words (`TOGGLE_MAX_VALUES`, `TOGGLE_MAX_LETTERS`). The pages and the keys all read this one list. */
  toggles: string[];
}

// What a toggle may be: a few values, and short words, so that its words fit the row of a menu. The words counted are the engine's English ones, whatever the language, so that an option does not turn from a toggle into a list when the language changes.
const TOGGLE_MAX_VALUES = 3;
const TOGGLE_MAX_LETTERS = 16;

/**
 * The player's graphics settings. WHICH ones the player may change is the project's (Project Settings > Player Graphics, `playerGraphics.options` in project.json); the engine's `PlayerGraphics` says what each takes and lays the
 * player's choice over what the project made (the post-process stacks and their volumes, the Quality settings) without writing into any of them. The menus are built from `state.options`: nothing of this list is written in them.
 *
 * The choices are the player's own, so the game keeps them in the Vault (`@Store`, `settings.playerGraphics`) and makes them again when it starts. Only what the player chose is kept: a value the project made (an On, a Default) is
 * "as the project made it", which is no choice. A choice of an option the project no longer lets be changed stays stored and does nothing. `restoreDefaults()` forgets them all.
 *
 * The editor drops the choices when a Play stops, so one made while playing never reaches what the project saves.
 */
@Service()
export class GraphicsSettings {

  state: IGraphicsSettingsState = { options: [], toggles: [] };

  /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
  onChange = new Signal<IGraphicsSettingsState>();

  /** The player's choices, by the id of the option. */
  @Store({ prefix: 'settings', customName: 'playerGraphics' }) saved?: Record<string, PlayerGraphicsValue>;

  // Private state is declared by hand with undefined (not only typed): a hot reload during Play removes the own properties a new instance does not have.
  private listening: { off(): void } | undefined = undefined;

  onStart() {
    Object.entries(this.saved ?? {}).forEach(([id, value]) => PlayerGraphics.set(id, value));
    this.listening = PlayerGraphics.onChange.on(() => this.changed(), this);
    this.changed();
  }

  onDestroy() {
    this.listening?.off();
    this.listening = undefined;
  }

  /** Chooses a value of an option, in force from the next frame, and keeps it. Nothing happens for an option the project does not let be changed or a value it does not take. */
  set(id: string, value: PlayerGraphicsValue): void {
    if (!PlayerGraphics.set(id, value)) return;

    const option = PlayerGraphics.options.find(candidate => candidate.id === id);
    const saved = { ...this.saved };
    if (option?.chosen) saved[id] = option.value;
    else delete saved[id];
    this.saved = saved;
  }

  /** Left or right on an option (the keyboard and the pad): the value before or after the one in force in its list. It stops at the ends; on an on/off one Left is Off and Right is On. */
  step(id: string, direction: number): void {
    const option = this.state.options.find(candidate => candidate.id === id);
    if (!option) return;

    const at = option.values.findIndex(item => item.value === option.value);
    const next = option.values[Math.min(Math.max(at + direction, 0), option.values.length - 1)];
    if (next && next.value !== option.value) this.set(id, next.value);
  }

  /** Forgets the player's graphics choices: the project's own picture comes back. */
  restoreDefaults(): void {
    this.saved = undefined;
    PlayerGraphics.reset();
  }

  // The menus show the lists of values before the on/off ones, whatever order the project lists them in; within each kind the project's order stays.
  private changed(): void {
    const options = PlayerGraphics.options;
    const isSwitch = (option: IPlayerGraphicsOption) => option.values.every(item => typeof item.value === 'boolean');
    const ordered = [...options.filter(option => !isSwitch(option)), ...options.filter(isSwitch)];
    const isToggle = (option: IPlayerGraphicsOption) => option.values.length <= TOGGLE_MAX_VALUES && option.values.reduce((letters, item) => letters + item.label.length, 0) <= TOGGLE_MAX_LETTERS;
    this.state = { options: ordered, toggles: ordered.filter(isToggle).map(option => option.id) };
    this.onChange.emit(this.state);
  }
}
