import { AssetSystem, Project, Service } from '@brave/core';

/** What the menus say about the game itself, as the project wrote it (Project Settings > General). */
export interface IGameInfo {
  /** The game's version (`1.0.0`), what a bug report names. Empty when the project wrote none. */
  version: string;
  /** The copyright line, exactly as written. Empty when the project wrote none. */
  copyright: string;
  /** Which of the optional pictures of the menus the project has put in `ui/art/`: the page draws only those, so that it never asks for a file that is not there. */
  art: { studioLogo: boolean; titleLogo: boolean; background: boolean };
}

// The optional pictures, by the name of the file in `ui/art/`: the studio's logo of the intro, the game's logo of the title, the picture behind the main menu.
const ART = ['studio-logo.png', 'title-logo.png', 'main-menu-background.png'];

/**
 * The version and the copyright line the menus show (the main menu's two corners). They are the project's own, so the menus never keep a copy of them: a method, not a field, so that it asks again every time. They are
 * set on `Project` by whoever opens it (the editor, the runtime). The game's title is not here: it is the `Title` of the `GameFlowConfig` in `boot.scn`.
 */
@Service()
export class GameInfo {

  async read(): Promise<IGameInfo> {
    const [studioLogo, titleLogo, background] = await Promise.all(ART.map(file => AssetSystem.exists(`${Project.path}/ui/art/${file}`).catch(() => false)));
    return { version: Project.version, copyright: Project.copyright, art: { studioLogo, titleLogo, background } };
  }
}
