// Systemd owns recovery; do not allow a timed-out collector to overlap a new cycle.
export const COLLECTION_TIMEOUT_MS = 45 * 60_000;
export function armCollectionWatchdog(onTimeout: () => void, timeoutMs = COLLECTION_TIMEOUT_MS): () => void {
  const timer = setTimeout(onTimeout, timeoutMs);
  return () => clearTimeout(timer);
}

