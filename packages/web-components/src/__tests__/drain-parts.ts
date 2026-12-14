/**
 * Waits for every lazy part of a `parts` module to finish loading. A test that resets the modules calls this when it ends: a download it left
 * running would finish inside the modules of the next test and find them half made, which fails that test.
 */
export async function drainParts(parts: object | null): Promise<void> {
  const loads = Object.values(parts ?? {}).filter((p): p is { load(): Promise<unknown> } => typeof (p as { load?: unknown } | null)?.load === 'function');
  await Promise.all(loads.map((p) => p.load()));
}
