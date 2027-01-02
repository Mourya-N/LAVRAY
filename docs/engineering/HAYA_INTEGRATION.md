# LAVRAY HAYA Integration

- **Modes:** `ASK` (read-only direct answers) and `AGENT` (multi-step autonomous planning, execution & verification).
- **Retrieval & Escalation:** Lightweight document retrieval via `FastFetchEngine` and compact token-budgeted snapshots via `buildCompactSnapshot()` / `SnapshotRefRegistry`; pages requiring JavaScript execution or visual interaction escalate to Chromium `WebContentsView` + CDP.
- **Safety Boundaries:** `PermissionGate`, sensitive-action confirmation, prompt-injection guards, credential redaction, and global `KillSwitch` (`Cmd/Ctrl+Shift+Escape`).
- **General-Purpose Scope:** Research, developer assistance, documents, productivity, career workflows, local automation, and browser intelligence.
