export interface Command {
  label: string;
  undo(): void;
  redo(): void;
}

export class History {
  private entries: Command[] = [];
  private cursor = 0;
  onChange: () => void = () => {};

  constructor(
    private readonly baseLabel: string,
    private readonly limit = 100,
  ) {}

  exec(cmd: Command) {
    cmd.redo();
    this.record(cmd);
  }

  record(cmd: Command) {
    this.entries.splice(this.cursor);
    this.entries.push(cmd);
    if (this.entries.length > this.limit) this.entries.shift();
    this.cursor = this.entries.length;
    this.onChange();
  }

  undo() {
    if (!this.canUndo) return;
    this.entries[--this.cursor].undo();
    this.onChange();
  }

  redo() {
    if (!this.canRedo) return;
    this.entries[this.cursor++].redo();
    this.onChange();
  }

  jumpTo(position: number) {
    while (this.cursor > position) this.entries[--this.cursor].undo();
    while (this.cursor < position && this.cursor < this.entries.length) this.entries[this.cursor++].redo();
    this.onChange();
  }

  get canUndo() {
    return this.cursor > 0;
  }

  get canRedo() {
    return this.cursor < this.entries.length;
  }

  get position() {
    return this.cursor;
  }

  get current(): Command | null {
    return this.entries[this.cursor - 1] ?? null;
  }

  get labels() {
    return [this.baseLabel, ...this.entries.map((e) => e.label)];
  }
}
