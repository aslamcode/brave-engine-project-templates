/** The sounds of the menus: the focus moved, something was chosen, a step back, a step of a slider, something that cannot be done. */
export type UiSound = 'move' | 'confirm' | 'back' | 'slider' | 'error';
/**
 * The interface sounds of the menus (the main menu and the settings page). The clips are the ones the Game Flow Config of the persistent scene names ("Interface Sounds": that is the one place, and
 * what makes a build ship them); with no config in the scenes (a level played alone in the editor) the menus are silent. They go to the mixer's `FX` channel, so the player's Effects Volume (and the Master) apply,
 * and they are plain buffer sources on the audio context, as the Journal's logs: they play while the game is paused behind a menu.
 *
 * The page asks for them (`play()` through the Bridge) for what the pointer and the pad do on it, and the `GameFlow` service for the rows of the main menu that it moves itself.
 */
export declare class UiSounds {
    private clips;
    private buffers;
    private loading;
    private played;
    /**
     * What the `GameFlowConfig` names: the clips are decoded now, so that the first sound is not late. The first clip given for a sound is kept: that is the project's own, from the scenes the Play started with, and a
     * load builds the persistent scene again from a save that may hold none (a save made before the sounds were there).
     */
    configure(clips: Partial<Record<UiSound, string>>): void;
    /** Plays one, unless the same was played a moment ago. Nothing happens with no clip for it, or before the browser lets the page make sound. */
    play(name: UiSound): void;
    private start;
    private load;
}
