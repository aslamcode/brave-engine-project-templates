import { Input, Service, Signal } from '@brave/core';

/** A step in a menu, whatever said it: move, change a value (left and right), choose, go back, the pad's Start, and the tab before or after (LB and RB). */
export type MenuStep = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'start' | 'previous' | 'next';

export interface IMenuStep {
  step: MenuStep;
  device: 'gamepad' | 'keyboard';
}

export interface IMenuRelease {
  device: 'gamepad' | 'keyboard';
}

// The pad belongs to a player of its own while a menu has it, so that nothing of the game hears what is pressed in the menu: an A would be a jump the moment the game goes on (`PlayerMovement` takes it paused too).
const MENU_PLAYER = 15;
// The project's own actions, as the main menu reads them (there are no menu actions: see docs/main-menu.md). `repeat`: held, it goes on.
const PAD: { action: string; step: MenuStep; repeat?: boolean }[] = [
  { action: 'slot-1', step: 'up', repeat: true },
  { action: 'slot-3', step: 'down', repeat: true },
  { action: 'slot-4', step: 'left', repeat: true },
  { action: 'slot-2', step: 'right', repeat: true },
  { action: 'jump', step: 'confirm' },
  { action: 'crouch', step: 'back' },
  { action: 'journal', step: 'back' },
  { action: 'pause', step: 'start' },
  { action: 'previous-weapon', step: 'previous' },
  { action: 'next-weapon', step: 'next' },
];
// The keys the game hears while the page does not hold the keyboard (the page reads its own the same way). Esc is not here: it is the `pause` action, which the menus take themselves.
const KEYS: Record<string, MenuStep> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'confirm', NumpadEnter: 'confirm' };
const REPEAT_FIRST_MS = 380;
const REPEAT_MS = 90;

type Listener = Parameters<typeof Input.removeListner>[0];

/**
 * The pad and the arrows of the screens that the page moves through itself: the Controls screen, an open drop-down list, and the settings page over the pause menu. While one of them holds it, what the pad and the keyboard do is sent
 * to the page as steps (`onStep`) and the page moves its focus and does what the step says, with the same clicks a mouse would make. The rows of the main menu's pages are not moved here: `GameFlow` does that (and turns the steps sent while the settings page is over the pause menu into the same moves).
 *
 * It is held by name (`hold('list')`, `release('list')`), so that two reasons do not let go of each other; the pad goes back to the player it fed when the last one lets go, and a button still held then
 * is not a press for the game.
 */
@Service()
export class MenuInput {

  /** One step each. */
  onStep = new Signal<IMenuStep>();

  /** Confirm (the pad's A, Enter) was let go, or the menu that had the pad let go of it with confirm still down. What is held to be done (deleting a save) ends here. */
  onRelease = new Signal<IMenuRelease>();

  /** Confirm is down now. A page that hears of a press a moment late asks this before it starts a hold: a tap may be over already. */
  confirmHeld = false;

  private holders = new Set<string>();
  private listeners: Listener[] = [];
  // The pads the menu has, with the player each one fed before.
  private pads = new Map<number, number>();
  private padsChanged?: ReturnType<typeof Input.actions.onGamepadChange.on>;
  private repeating = new Map<MenuStep, number>();

  onDestroy() {
    this.holders.clear();
    this.stop();
    this.givePads();
  }

  hold(reason: string): void {
    const idle = this.holders.size === 0;
    this.holders.add(reason);
    if (idle) this.start();
  }

  release(reason: string): void {
    if (!this.holders.delete(reason) || this.holders.size > 0) return;

    this.stop();
    // Not inside the press that closed the menu: the engine is still handing it out.
    queueMicrotask(() => { if (this.holders.size === 0) this.givePads(); });
  }

  private start(): void {
    // Listening first: a button already held when the pad comes (the Start that opened the menu) is not a press.
    PAD.forEach(({ action, step, repeat }) => {
      const heard = Input.action(action, { player: MENU_PLAYER });
      this.listeners.push(heard.down(() => {
        if (step === 'confirm') this.confirmHeld = true;
        this.say(step, 'gamepad');
        if (repeat) this.repeat(step);
      }));
      if (repeat) this.listeners.push(heard.up(() => this.stopRepeat(step)));
      if (step === 'confirm') this.listeners.push(heard.up(() => this.letGo('gamepad')));
    });
    this.listeners.push(Input.keyDown(event => {
      const step = KEYS[event.code];
      if (!step || Input.actions.isRebinding || (event.repeat && step === 'confirm')) return;

      if (step === 'confirm') this.confirmHeld = true;
      this.say(step, 'keyboard');
    }));
    this.listeners.push(Input.keyUp(event => { if (KEYS[event.code] === 'confirm') this.letGo('keyboard'); }));
    this.padsChanged = Input.actions.onGamepadChange.on(() => this.takePads(), this);
    queueMicrotask(() => this.takePads());
  }

  private stop(): void {
    this.listeners.forEach(listener => Input.removeListner(listener));
    this.listeners = [];
    this.padsChanged?.off();
    this.padsChanged = undefined;
    [...this.repeating.keys()].forEach(step => this.stopRepeat(step));
    this.letGo('gamepad');
  }

  private takePads(): void {
    if (this.holders.size === 0) return;

    Input.actions.gamepads().forEach(({ index, player }) => {
      if (player === MENU_PLAYER) return;
      this.pads.set(index, player);
      Input.actions.players.assignGamepad(index, MENU_PLAYER);
    });
  }

  private givePads(): void {
    this.pads.forEach((player, index) => {
      if (player === Input.actions.players.defaultPlayer) Input.actions.players.unassignGamepad(index);
      else Input.actions.players.assignGamepad(index, player);
    });
    this.pads.clear();
  }

  // The browser's own timers: the engine's stand still while the game is paused.
  private repeat(step: MenuStep): void {
    this.stopRepeat(step);
    const again = (wait: number) => this.repeating.set(step, window.setTimeout(() => {
      this.say(step, 'gamepad');
      again(REPEAT_MS);
    }, wait));
    again(REPEAT_FIRST_MS);
  }

  private stopRepeat(step: MenuStep): void {
    window.clearTimeout(this.repeating.get(step));
    this.repeating.delete(step);
  }

  private letGo(device: IMenuRelease['device']): void {
    if (!this.confirmHeld) return;

    this.confirmHeld = false;
    this.onRelease.emit({ device });
  }

  // A new object each time: the Bridge only sends what is not `===` the last.
  private say(step: MenuStep, device: IMenuStep['device']): void {
    this.onStep.emit({ step, device });
  }
}
