export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error';

/** Saves a value shortly after it stops changing, one save at a time so an older save never lands last. */
export class Autosaver<T> {
  save: (v: T) => Promise<unknown> | void = () => {};
  onState: (s: SaveStatus) => void = () => {};
  private value: T;
  private saved: string;
  private busy = false;
  private timer?: ReturnType<typeof setTimeout>;
  private queue: Promise<void> = Promise.resolve();

  constructor(value: T) {
    this.value = value;
    this.saved = JSON.stringify(value);
  }
  private get dirty() {
    return JSON.stringify(this.value) !== this.saved;
  }
  edit(value: T, delay: number) {
    this.value = value;
    clearTimeout(this.timer);
    if (!this.dirty && !this.busy) return this.onState('saved');
    this.onState('pending');
    this.timer = setTimeout(() => void this.flush(), delay);
  }
  /** Offers a copy from the store. Taken (true) only when nothing here is unsaved, so it can't undo typing. */
  adopt(value: T) {
    if (this.dirty || this.busy) return false;
    this.value = value;
    this.saved = JSON.stringify(value);
    return true;
  }
  flush() {
    clearTimeout(this.timer);
    return (this.queue = this.queue.then(async () => {
      if (!this.dirty) return this.onState('saved');
      const value = this.value;
      this.busy = true;
      this.onState('saving');
      let ok = true;
      try {
        await this.save(value);
        this.saved = JSON.stringify(value);
      } catch {
        ok = false;
      }
      this.busy = false;
      this.onState(!ok ? 'error' : this.dirty ? 'pending' : 'saved');
    }));
  }
}
