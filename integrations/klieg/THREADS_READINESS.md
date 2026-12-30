# Threads readiness — draft payload only

`threads-preview.mjs` adapts already-verified Klieg rankings into Threads-sized parts, preserving ranking order and separating attribution. It takes an explicit unlocked account record from Publer's `/accounts` response. Video caption preview and media validation require verified local evidence and a Publer asset explicitly valid for Threads. The returned payload uses `networks.threads` and `bulk.state=draft` only; no network call is performed by this module.

Test: `node --test integrations/klieg/threads-preview.test.mjs`.

Production prerequisites: connect the intended brand profile in Publer; verify exact ID, handle and provider; keep all old X scheduling services stopped; verify one private draft end-to-end before any scheduling. Never assume a new profile is connected from the old X ID. The API provider, limits and draft schema are documented at https://publer.com/docs/posting/create-posts/networks and https://publer.com/docs/posting/create-posts. No change to production posting cadence or activation is part of this preview.
