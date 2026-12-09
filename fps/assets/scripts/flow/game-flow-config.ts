import { AudioSource, AudioTrack, Float, Inject, Ref, Script, ScriptComponent, String } from '@brave/core';
import { GameFlow } from '../../services/game-flow.service';
import { UiSounds } from '../../services/ui-sounds.service';

/**
 * What the start-up of the game is made of: which scene is the menu's backdrop, which scene is the first level, the music of the menu, the sounds of the menus and how long the intro lasts. It goes on an entity of the persistent scene
 * (`boot`, the one the project starts with, which is never unloaded). The scene says WHAT; the `GameFlow` service (the intro, the title, the menu, loading a level, coming back to the menu) says HOW. A project that
 * plays a level straight (the editor's Play on `main`) has no component like this one in what it loads, and the service stays out of the way. One in the scenes is enough.
 */
@Script()
export class GameFlowConfig extends ScriptComponent {

  @String({ header: 'Title', label: 'Title', tooltip: "The game's title, shown on the title screen and the main menu. Replaced by `ui/art/title-logo.png` when that file exists." }) title = 'Your Game';
  @String({ header: 'Scenes', label: 'Menu Scene', tooltip: 'The scene behind the title and the main menu: only a backdrop, loaded on top of this one while the menu is up and unloaded when a level starts. The file name, with its extension.' }) menuScene = 'menu.scn';
  @String({ label: 'First Level', tooltip: 'The scene New Game starts, loaded in the background while the menu is on the screen. The file name, with its extension.' }) firstLevel = 'main.scn';
  @Ref(AudioSource, { header: 'Music', label: 'Menu Music', tooltip: 'An Audio Source (Loop on, Spatial off) that plays while the title and the menu are up and stops when a level starts. Empty: no music.' }) menuMusic?: AudioSource;
  @Float({ header: 'Intro', label: 'Black Seconds', suffix: 's', tooltip: 'How long the screen stays black before the studio logo (the logo is the file `ui/art/studio-logo.png`; with none the intro is only this black). 0: no black.' }) blackSeconds = 0.8;
  @Float({ label: 'Logo Seconds', suffix: 's', tooltip: 'How long the studio logo stays on the screen, fading in and out. 0: no logo. With no logo file the intro skips this beat.' }) logoSeconds = 3;

  @Ref(AudioTrack, { header: 'Interface Sounds', label: 'Move', tooltip: 'The focus moves to another row, or the pointer comes onto one. Empty: silent.' }) moveSound = '';
  @Ref(AudioTrack, { label: 'Confirm', tooltip: 'Something is chosen. Empty: silent.' }) confirmSound = '';
  @Ref(AudioTrack, { label: 'Back', tooltip: 'A step back, or a menu that closes. Empty: silent.' }) backSound = '';
  @Ref(AudioTrack, { label: 'Slider Step', tooltip: 'A slider moves. Empty: silent.' }) sliderSound = '';
  @Ref(AudioTrack, { label: 'Error', tooltip: 'Something cannot be done. Empty: silent.' }) errorSound = '';

  @Inject(GameFlow) flow!: GameFlow;
  @Inject(UiSounds) sounds!: UiSounds;

  onStart() {
    this.configure();
  }

  // A load builds this scene again: the service must hold the new component, not the one that went.
  onRestore() {
    this.configure();
  }

  onDestroy() {
    this.flow.release(this);
  }

  private configure(): void {
    this.flow.configure(this);
    this.sounds.configure({ move: this.moveSound, confirm: this.confirmSound, back: this.backSound, slider: this.sliderSound, error: this.errorSound });
  }
}
