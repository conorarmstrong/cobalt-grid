/**
 * A set of listeners. `emit` calls each one even when an earlier one throws, then rethrows the
 * first error in a microtask, so a listener cannot fail the step that fired it. Not part of the public API.
 */
export class ListenerSet<E> {
  #listeners = new Set<(event: E) => void>();

  get size(): number {
    return this.#listeners.size;
  }

  /** Adds a listener. Returns the function that removes it. */
  add(listener: (event: E) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  clear(): void {
    this.#listeners.clear();
  }

  emit(event: E): void {
    let failure: unknown;
    let failed = false;
    for (const listener of Array.from(this.#listeners)) {
      try {
        listener(event);
      } catch (err) {
        if (!failed) failure = err;
        failed = true;
      }
    }
    if (failed) {
      queueMicrotask(() => {
        throw failure;
      });
    }
  }
}
