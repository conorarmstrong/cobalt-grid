import type { RowTransaction, RowTransactionResult } from './types.js';

interface Waiting<T> {
  tx: RowTransaction<T>;
  resolve: (result: RowTransactionResult<T>) => void;
  reject: (error: unknown) => void;
}

/**
 * Collects transactions and hands them over together after a wait. The engine applies them in
 * one batch, so a burst of updates costs one pipeline pass and one notification.
 */
export class TransactionQueue<T> {
  #waiting: Waiting<T>[] = [];
  #timer: ReturnType<typeof setTimeout> | null = null;

  readonly #waitMillis: () => number;
  readonly #run: (items: Array<{ tx: RowTransaction<T>; done: (r: RowTransactionResult<T> | Error) => void }>) => void;

  constructor(waitMillis: () => number, run: (items: Array<{ tx: RowTransaction<T>; done: (r: RowTransactionResult<T> | Error) => void }>) => void) {
    this.#waitMillis = waitMillis;
    this.#run = run;
  }

  get size(): number {
    return this.#waiting.length;
  }

  add(tx: RowTransaction<T>): Promise<RowTransactionResult<T>> {
    return new Promise((resolve, reject) => {
      this.#waiting.push({ tx, resolve, reject });
      if (this.#timer === null) this.#timer = setTimeout(() => this.flush(), Math.max(0, this.#waitMillis()));
    });
  }

  flush(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    const items = this.#waiting;
    this.#waiting = [];
    if (items.length === 0) return;
    this.#run(
      items.map((w) => ({
        tx: w.tx,
        done: (r) => (r instanceof Error ? w.reject(r) : w.resolve(r)),
      }))
    );
  }

  /** Drops what is waiting. Each promise settles with the given error. */
  cancel(error: Error): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    const items = this.#waiting;
    this.#waiting = [];
    for (const w of items) w.reject(error);
  }
}
