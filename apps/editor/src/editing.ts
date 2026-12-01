/** Record source immediately, grouping adjacent keystrokes into one undo step. */
export class SourceTyping {
  private timer?: ReturnType<typeof setTimeout>;
  private apply: (next: string, startGroup: boolean) => void;
  private redraw: () => void;

  constructor(apply: (next: string, startGroup: boolean) => void, redraw: () => void) {
    this.apply = apply;
    this.redraw = redraw;
  }

  input(next: string): void {
    this.apply(next, this.timer === undefined);
    this.end();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.redraw();
    }, 150);
  }

  end(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}

/** Only acknowledge the revision actually sent; allow one writer at a time. */
export class SaveQueue {
  private revision = 0;
  private acknowledged = 0;
  private active = false;
  private write: () => Promise<string>;
  private status: (message: string) => void;

  constructor(write: () => Promise<string>, status: (message: string) => void) {
    this.write = write;
    this.status = status;
  }

  get dirty(): boolean {
    return this.revision !== this.acknowledged;
  }

  changed(): void {
    this.revision++;
  }

  async save(): Promise<void> {
    if (this.active || !this.dirty) {
      return;
    }
    this.active = true;
    try {
      while (this.dirty) {
        const revision = this.revision;
        const message = await this.write();
        this.acknowledged = revision;
        if (!this.dirty) {
          this.status(message);
        }
      }
    } catch {
      this.status('save failed');
    } finally {
      this.active = false;
    }
  }
}
