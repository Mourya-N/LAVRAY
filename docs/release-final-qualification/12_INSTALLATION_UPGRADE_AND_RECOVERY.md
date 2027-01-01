# 12 — Installation, Upgrade, and Recovery

- **Status:** **PASS (local ARM64 & SQLite integrity)** | **BLOCKED (signed public update delivery)**
- **SQLite Backup & Recovery:** `tests/unit/sqlite-backup-recovery.test.ts` (**4/4 passed**) — WAL online `.backup()` + FTS5 preservation, corrupted DB detection/quarantine/restore, atomic migration rollback, FK enforcement & `wal_checkpoint(TRUNCATE)`.
- **Updater Crash/Rollback Recovery:** `tests/unit/secure-updater.test.ts` (**22/22 passed**) — HTTP `Range` resume, disk-space preflight, interrupted `applying` recovery to `rolled_back`, unrelated `lavray.db` preservation.
- **Prior ARM64 Bundle Lifecycle (`e2f3946`):** Fresh install, restart, in-place `.app` upgrade preserving SQLite marker, and clean uninstall leaving `lavray.db` intact (`ARM64_LIFECYCLE_QUALIFICATION_PASS`).
