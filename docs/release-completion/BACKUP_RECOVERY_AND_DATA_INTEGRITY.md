# Backup, Recovery, and Data Integrity

- **Test Suite:** [sqlite-backup-recovery.test.ts](file:///Users/mouuuryan/LAVRAY/tests/unit/sqlite-backup-recovery.test.ts)
- **Status:** **PASS (4/4)**

## Verified Scenarios

1. **Online Hot Backup in WAL Mode + FTS5:** Verified `better-sqlite3` `.backup()` produces a consistent copy while in `WAL` mode, passing `PRAGMA integrity_check` (`ok`), preserving all rows and FTS5 full-text search index queries.
2. **Corrupted Database Detection & Restore:** Intentionally corrupted a live disposable fixture database, verified corruption detection, quarantined the corrupt file, removed stale `-wal`/`-shm` sidecars, restored from the verified backup, and confirmed `PRAGMA integrity_check === 'ok'` and intact records.
3. **Atomic Migration Rollback:** Executed a multi-statement migration transaction that intentionally failed mid-way; confirmed schema version and existing rows remained completely unmodified and `integrity_check === 'ok'`.
4. **Foreign Key Enforcement & WAL Truncation:** Confirmed `PRAGMA foreign_keys = ON` blocks orphan inserts and cascades deletes cleanly, followed by `PRAGMA wal_checkpoint(TRUNCATE)` leaving `integrity_check === 'ok'`.

## Isolation Guarantee

All backup/recovery tests executed strictly against disposable `os.tmpdir()` fixtures and never touched the user's live `lavray.db`.
