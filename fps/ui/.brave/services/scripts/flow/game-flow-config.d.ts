import { AudioSource, ScriptComponent } from '@brave/core';
import { GameFlow } from '../../services/game-flow.service';
import { UiSounds } from '../../services/ui-sounds.service';
/**
 * What the start-up of the game is made of: which scene is the menu's backdrop, which scene is the first level, the music of the menu, the sounds of the menus and how long the intro lasts. It goes on an entity of the persistent scene
 * (`boot`, the one the project starts with, which is never unloaded). The scene says WHAT; the `GameFlow` service (the intro, the title, the menu, loading a level, coming back to the menu) says HOW. A project that
 * plays a level straight (the editor's Play on `main`) has no component like this one in what it loads, and the service stays out of the way. One in the scenes is enough.
 */
export declare class GameFlowConfig extends ScriptComponent {
    title: string;
    menuScene: string;
    firstLevel: string;
    menuMusic?: AudioSource;
    blackSeconds: number;
    logoSeconds: number;
    moveSound: string;
    confirmSound: string;
    backSound: string;
    sliderSound: string;
    errorSound: string;
    flow: GameFlow;
    sounds: UiSounds;
    onStart(): void;
    onRestore(): void;
    onDestroy(): void;
    private configure;
}
