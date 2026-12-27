# AIjolt Publer deployment map

Activated 2026-12-27 (Europe/Paris) after the owner requested all three channels
be made operational. The old repositories have distinct live branches and local
changes. These releases intentionally preserve their respective histories rather
than overwriting the original source checkouts or merging incompatible branches.

| Account | Release branch | Tested commit | Deployment |
| --- | --- | --- | --- |
| @Nox_alkimo | feature/publer-nox | 65e9213 | gateway, aijolt systemd service |
| @MevricNews | feature/publer-mevric | 9709ea2 | m365, mevric Docker scheduler |
| @True_Klieg | feature/publer-klieg | 5615405 | server2, new data and refresh timers |

Nox: 78 tests passed in the gateway worktree. Original data/collector remains;
historical job selection, 20-minute cadence and 72 per rolling day retained.
Mevric: 94 tests passed inside the production Node Docker image. Actual
preexisting sports topic and original verified headline/source links retained,
90 attempts maximum per rolling day, only fresh articles after cutover.
Klieg: 22 tests passed on server2; 17 threads/68 individual tweets verified;
English text-first with Luna ordering, 60 posts/day initial conservative cap,
daily refresh, one thread every 3 hours. The old deals timer is disabled and
its state preserved. Initial live thread scheduled for 2026-12-27 16:40:20
Europe/Paris; verify the provider's final public post links separately.

Publer Business currently allows 100 X posts/account in a rolling 24-hour
window and a shared 100 API requests/2 minutes. This is a ceiling, not a
guarantee; actual throughput depends on fresh, distinct, verified material.
Count every thread reply toward the local cap.

Rollback: stop the affected publisher, preserve provider ID namespaces and
all historical/ambiguous claims; reconcile pending/actual Publer publication
before switching back. Do not replay Buffer history, restore a stale database
over new records, or automatically re-enable the retired Klieg deals timer.
Provider credentials remain in restricted local files. No credentials in Git.
