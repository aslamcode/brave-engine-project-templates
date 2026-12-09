import { AssetSystem, Project, Service, Signal, Translate } from '@brave/core';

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

const FILE = 'ui/credits.json';
const TOP_FIELDS = ['sections', 'licenses'];
const BLOCK_FIELDS = ['heading', 'lines', 'rows', 'note'];

/**
 * What the credits and the licences say: `ui/credits.json`, read from the project's folder every time the page is opened, so that an edit shows without starting the game again (a build ships `ui/` as it is). The page
 * cannot read a file by itself (it is sandboxed), so it is read here, checked, its `{{ keys }}` resolved in the language in use (again when it changes) and handed over as plain data. See `docs/main-menu.md` for the format.
 */
@Service()
export class Credits {

  state: ICreditsState = { visit: 0, data: null };

  /** The whole state, a new object each time (the Bridge only sends what is not `===` the last). */
  onChange = new Signal<ICreditsState>();

  // As the file says it, `{{ keys }}` and all. Declared with undefined by hand (a hot reload removes the own properties a new instance does not have).
  private written: ICreditsData | undefined = undefined;
  private visit = 0;

  onStart() {
    Translate.onChange.on(() => this.publish(), this);
  }

  /** Reads the file for one opening of the page, and says which one it is. The data follows in `onChange`. */
  open(): number {
    this.visit++;
    this.written = undefined;
    this.publish();
    void this.read(this.visit);
    return this.visit;
  }

  close(): void {
    this.written = undefined;
    this.publish();
  }

  private async read(visit: number): Promise<void> {
    const path = `${Project.path}/${FILE}`;
    let data: ICreditsData;
    try {
      if (!await AssetSystem.exists(path)) throw new Error('the file is not there');

      const raw = await AssetSystem.loadRaw(path);
      if (!raw) throw new Error('the file could not be read');

      data = parseCredits(new TextDecoder().decode(raw), warning => console.warn(`[Credits] ${path}: ${warning}`));
    } catch (error) {
      console.error(`[Credits] ${path}: ${(error as Error).message}`);
      data = { sections: [], licenses: [], failed: true };
    }
    // Closed, or opened again, while the file was being read.
    if (visit !== this.visit) return;

    this.written = data;
    this.publish();
  }

  private publish(): void {
    const data = this.written ? { ...this.written, sections: this.written.sections.map(resolveBlock), licenses: this.written.licenses.map(resolveBlock) } : null;
    this.state = { visit: this.visit, data };
    this.onChange.emit(this.state);
  }
}

// The file's text as data. Throws when there is nothing to make of it (not JSON, not an object, a list that is not a list); a value that is wrong inside it is told and left out, and the rest is shown. A block with nothing to
// show (a heading alone, an empty list of lines) is left out without a word: it is a place that waits.
function parseCredits(text: string, warn: (message: string) => void): ICreditsData {
  const file: unknown = JSON.parse(text);
  if (!isObject(file)) throw new Error('it must be an object: { "sections": [...], "licenses": [...] }');

  unknownFields(file, TOP_FIELDS, 'the file', warn);
  const blocks = (name: 'sections' | 'licenses'): ICreditsBlock[] => {
    const list = file[name];
    if (list === undefined) return [];
    if (!Array.isArray(list)) throw new Error(`"${name}" must be a list`);

    return list.map((block, index) => parseBlock(block, `${name}[${index}]`, warn)).filter(hasContent);
  };

  return { sections: blocks('sections'), licenses: blocks('licenses'), failed: false };
}

function parseBlock(value: unknown, where: string, warn: (message: string) => void): ICreditsBlock {
  const block: Record<string, unknown> = isObject(value) ? value : {};
  if (!isObject(value)) warn(`${where} must be an object`);
  unknownFields(block, BLOCK_FIELDS, where, warn);

  const text = (name: string): string => {
    const written = block[name];
    if (typeof written === 'string') return written;
    if (written !== undefined) warn(`${where}.${name} must be a text`);
    return '';
  };
  const list = (name: string): unknown[] => {
    const written = block[name];
    if (Array.isArray(written)) return written;
    if (written !== undefined) warn(`${where}.${name} must be a list`);
    return [];
  };

  return {
    heading: text('heading'),
    note: text('note'),
    lines: list('lines').filter((line, index): line is string => {
      if (typeof line !== 'string') warn(`${where}.lines[${index}] must be a text`);
      return typeof line === 'string';
    }),
    rows: list('rows').filter((row, index): row is [string, string] => {
      const pair = Array.isArray(row) && row.length === 2 && row.every(cell => typeof cell === 'string');
      if (!pair) warn(`${where}.rows[${index}] must be a pair: ["Role", "Name"]`);
      return pair;
    }),
  };
}

function hasContent(block: ICreditsBlock): boolean {
  return block.lines.length > 0 || block.rows.length > 0 || !!block.note;
}

function resolveBlock(block: ICreditsBlock): ICreditsBlock {
  const say = (text: string) => Translate.resolve(text);
  return { heading: say(block.heading), note: say(block.note), lines: block.lines.map(say), rows: block.rows.map(([role, name]): [string, string] => [say(role), say(name)]) };
}

function unknownFields(object: Record<string, unknown>, known: string[], where: string, warn: (message: string) => void): void {
  Object.keys(object).filter(key => !known.includes(key)).forEach(key => warn(`unknown field "${key}" in ${where}`));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
