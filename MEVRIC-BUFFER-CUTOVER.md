# Mevric — return to Buffer (2027-01-01)

- Production: server2, existing /opt/mevric database and compose base; overlay /opt/mevric-buffer-20270101/compose.buffer.yaml and built dist from this branch. Existing protected .env supplies Buffer credentials; no Publer key is mounted.
- Only MevricNews X; Klieg/Nox blocked accounts remain paused; never reconnect an account to bypass a platform restriction.
- Sports mode: maximum 5 attempts in a rolling 24-hour window, minimum 240 minutes between attempts, including prior Publer attempts. A fresh cutover timestamp is required. No replay of older/ambiguous posts. Stop on provider failure or restriction and inspect before any resumption.
- Database backup: data/mevric.before-buffer-20270101.db. Old Publer release and database retained. Never run two publishers against the same DB/channel at once.
- Build + 53 focused tests passed on Node 22. Live rollout: Buffer reported MevricNews connected/unlocked, 0 scheduled posts; container running, collection refreshed 64 stories; protection blocked publication with 85 prior attempts. Actual Buffer post not yet confirmed.
- Start new release with existing base and the safe Buffer overlay; do not use old Publer overlay or the old 90/day deployment. If rollback is needed, stop the scheduler rather than resume Publer. Do not clear the durable `bufferHold` without resolving the underlying failure and reconciling ambiguous attempts.
