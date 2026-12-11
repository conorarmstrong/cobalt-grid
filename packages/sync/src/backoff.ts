export interface BackoffOptions {
  /** First wait in milliseconds. Default 1000. */
  initialMs?: number;
  /** Longest wait in milliseconds. Default 30000. */
  maxMs?: number;
  /** Random spread either way as a fraction. Default 0.2. */
  jitter?: number;
  /** Returns a number in [0, 1). Default Math.random. */
  random?: () => number;
}

/**
 * Wait 1 second, then double after each further failure up to 30 seconds, each
 * wait varied randomly by up to 20 percent either way. A Retry-After value sets
 * a floor for that one wait.
 */
/** A server asking for longer is not believed. A huge wait also overflows the timer and fires at once. */
const MAX_RETRY_AFTER_MS = 5 * 60_000;

export class Backoff {
  private failures = 0;
  private readonly initialMs: number;
  private readonly maxMs: number;
  private readonly jitter: number;
  private readonly random: () => number;

  constructor(options: BackoffOptions = {}) {
    this.initialMs = options.initialMs ?? 1000;
    this.maxMs = options.maxMs ?? 30_000;
    this.jitter = options.jitter ?? 0.2;
    this.random = options.random ?? Math.random;
  }

  /** Record a failure and return how long to wait before the next try. */
  failure(retryAfterSeconds?: number): number {
    const base = Math.min(this.initialMs * 2 ** this.failures, this.maxMs);
    this.failures++;
    const spread = 1 + (this.random() * 2 - 1) * this.jitter;
    let wait = base * spread;
    if (retryAfterSeconds !== undefined && retryAfterSeconds > 0) {
      wait = Math.max(wait, Math.min(retryAfterSeconds * 1000, MAX_RETRY_AFTER_MS));
    }
    return wait;
  }

  success(): void {
    this.failures = 0;
  }

  get failureCount(): number {
    return this.failures;
  }
}
