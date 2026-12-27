import { afterEach, describe, expect, it, vi } from 'vitest';
import { armCollectionWatchdog, COLLECTION_TIMEOUT_MS } from '../src/collection-watchdog.js';
afterEach(() => vi.useRealTimers());
describe('collection watchdog', () => {
  it('detects an unresolved collection at the configured deadline', () => {
    vi.useFakeTimers();
    const timeout = vi.fn();
    const disarm = armCollectionWatchdog(timeout);
    vi.advanceTimersByTime(COLLECTION_TIMEOUT_MS - 1);
    expect(timeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(timeout).toHaveBeenCalledTimes(1);
    disarm();
  });
  it('does not trigger after the collection has finished', () => {
    vi.useFakeTimers();
    const timeout = vi.fn();
    const disarm = armCollectionWatchdog(timeout, 1000);
    disarm();
    vi.advanceTimersByTime(2000);
    expect(timeout).not.toHaveBeenCalled();
  });
});

