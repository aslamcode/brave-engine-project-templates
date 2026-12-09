import { Signal } from '@brave/core';
/** A step in a menu, whatever said it: move, change a value (left and right), choose, go back, the pad's Start, and the tab before or after (LB and RB). */
export type MenuStep = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'start' | 'previous' | 'next';
export interface IMenuStep {
    step: MenuStep;
    device: 'gamepad' | 'keyboard';
}
export interface IMenuRelease {
    device: 'gamepad' | 'keyboard';
}
/**
 * The pad and the arrows of the screens that the page moves through itself: the Controls screen, an open drop-down list, and the settings page over the pause menu. While one of them holds it, what the pad and the keyboard do is sent
 * to the page as steps (`onStep`) and the page moves its focus and does what the step says, with the same clicks a mouse would make. The rows of the main menu's pages are not moved here: `GameFlow` does that (and turns the steps sent while the settings page is over the pause menu into the same moves).
 *
 * It is held by name (`hold('list')`, `release('list')`), so that two reasons do not let go of each other; the pad goes back to the player it fed when the last one lets go, and a button still held then
 * is not a press for the game.
 */
export declare class MenuInput {
    /** One step each. */
    onStep: Signal<IMenuStep>;
    /** Confirm (the pad's A, Enter) was let go, or the menu that had the pad let go of it with confirm still down. What is held to be done (deleting a save) ends here. */
    onRelease: Signal<IMenuRelease>;
    /** Confirm is down now. A page that hears of a press a moment late asks this before it starts a hold: a tap may be over already. */
    confirmHeld: boolean;
    private holders;
    private listeners;
    private pads;
    private padsChanged?;
    private repeating;
    onDestroy(): void;
    hold(reason: string): void;
    release(reason: string): void;
    private start;
    private stop;
    private takePads;
    private givePads;
    private repeat;
    private stopRepeat;
    private letGo;
    private say;
}
