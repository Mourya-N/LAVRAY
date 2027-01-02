# LAVRAY Load and Reliability Engineering

- **Connection Reuse:** Shared HTTP/HTTPS keep-alive agents (`maxSockets: 16`, `maxFreeSockets: 8`) with graceful cleanup via `destroyFastFetchAgents()` in `app.on('before-quit', ...)`.
- **Bounded Concurrency:** `FastFetchEngine.fetchBatch()` enforces `1..16` concurrent workers (default `4`), per-URL error isolation, and `AbortSignal` cancellation.
- **Backpressure & Resource Caps:** Response/decompression cap (`2 MiB` default), cache size caps (`FastFetchEngine`: `128`, `RobotsPolicyCache`: `128`), request timeouts (`5s` default), redirect hop cap (`5`), and concurrent updater operation locking (`OPERATION_IN_PROGRESS`).
- **In-Flight Deduplication:** Concurrent identical Fast Fetch requests share one upstream promise inside the same cache partition.
