import { Signal } from '@brave/core';
/** One block of the credits or the licences as the page draws it: every field is there, the words are already in the language in use. */
export interface ICreditsBlock {
    heading: string;
    lines: string[];
    /** Role and name, drawn on the two sides of a line. */
    rows: [string, string][];
    note: string;
}
export interface ICreditsData {
    /** The team: what the project's own people did. Empty until names are written, and then the page does not draw it. */
    sections: ICreditsBlock[];
    /** What the project owes to others (a licence that asks for a credit). */
    licenses: ICreditsBlock[];
    /** The file is missing or broken: there is nothing to draw (the console says why). */
    failed: boolean;
}
export interface ICreditsState {
    /** Which opening of the page this is: it draws the data of the one the `GameFlow` asks for. */
    visit: number;
    /** Null while the file is being read, and once the page is closed. */
    data: ICreditsData | null;
}
/**
 * What the credits and the licences say: `ui/credits.json`, read from the project's folder every time the page is opened, so that an edit shows without starting the game again (a build ships `ui/` as it is). The page
 * cannot read a file by itself (it is sandboxed), so it is read here, checked, its `{{ keys }}` resolved in the language in use (again when it changes) and handed over as plain data. See `docs/main-menu.md` for the format.
 */
export declare class Credits {
    state: ICreditsState;
    /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
    onChange: Signal<ICreditsState>;
    private written;
    private visit;
    onStart(): void;
    /** Reads the file for one opening of the page, and says which one it is. The data follows in `onChange`. */
    open(): number;
    close(): void;
    private read;
    private publish;
}
