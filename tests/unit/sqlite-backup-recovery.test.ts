import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('SQLite Backup, Recovery & Data Integrity Qualification', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-sqlite-integrity-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. creates a hot online backup using better-sqlite3 .backup() while in WAL mode and preserves FTS5', async () => {
    const srcPath = path.join(tmpDir, 'lavray.db');
    const backupPath = path.join(tmpDir, 'lavray.backup.db');

    const db = new Database(srcPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.exec(`
      CREATE TABLE bookmarks (id INTEGER PRIMARY KEY, url TEXT NOT NULL, title TEXT NOT NULL);
      CREATE VIRTUAL TABLE bookmarks_fts USING fts5(title, url, content='bookmarks', content_rowid='id');
      INSERT INTO bookmarks (id, url, title) VALUES (1, 'https://lavray.pages.dev/', 'LAVRAY Browser');
      INSERT INTO bookmarks (id, url, title) VALUES (2, 'https://example.org/docs', 'Reference Docs');
      INSERT INTO bookmarks_fts(rowid, title, url) SELECT id, title, url FROM bookmarks;
    `);

    await db.backup(backupPath);
    db.close();

    const restored = new Database(backupPath, { readonly: true });
    const integrity = restored.pragma('integrity_check', { simple: true });
    expect(integrity).toBe('ok');
    const rows = restored.prepare('SELECT id, title FROM bookmarks ORDER BY id').all();
    expect(rows).toEqual([
      { id: 1, title: 'LAVRAY Browser' },
      { id: 2, title: 'Reference Docs' },
    ]);
    const ftsHit = restored
      .prepare('SELECT title FROM bookmarks_fts WHERE bookmarks_fts MATCH ?')
      .get('LAVRAY') as { title: string } | undefined;
    expect(ftsHit?.title).toBe('LAVRAY Browser');
    restored.close();
  });

  it('2. detects corrupted database file and restores cleanly from backup', async () => {
    const livePath = path.join(tmpDir, 'lavray.db');
    const backupPath = path.join(tmpDir, 'lavray.backup.db');
    const quarantinePath = path.join(tmpDir, 'lavray.corrupt.db');

    const db = new Database(livePath);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE history (id INTEGER PRIMARY KEY, url TEXT NOT NULL);
      INSERT INTO history (id, url) VALUES (1, 'https://preserved.example/');
    `);
    await db.backup(backupPath);
    db.close();

    // Corrupt live DB header and body intentionally
    fs.writeFileSync(livePath, Buffer.from('CORRUPT-SQLITE-PAYLOAD-NOT-A-DATABASE'));

    // Verify opening/checking reports corruption
    let detectedCorruption = false;
    try {
      const broken = new Database(livePath, { readonly: true });
      const check = broken.pragma('integrity_check', { simple: true });
      broken.close();
      if (check !== 'ok') detectedCorruption = true;
    } catch {
      detectedCorruption = true;
    }
    expect(detectedCorruption).toBe(true);

    // Quarantine corrupt file and restore from verified backup
    fs.renameSync(livePath, quarantinePath);
    fs.copyFileSync(backupPath, livePath);
    // Clean any stale WAL/SHM from the corrupt instance
    fs.rmSync(`${livePath}-wal`, { force: true });
    fs.rmSync(`${livePath}-shm`, { force: true });

    const recovered = new Database(livePath, { readonly: true });
    expect(recovered.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(recovered.prepare('SELECT url FROM history WHERE id = 1').get()).toEqual({
      url: 'https://preserved.example/',
    });
    recovered.close();
  });

  it('3. verifies atomic migration rollback leaves schema and data intact on error', () => {
    const dbPath = path.join(tmpDir, 'migrations.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE schema_meta (version INTEGER PRIMARY KEY);
      INSERT INTO schema_meta (version) VALUES (1);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO settings (key, value) VALUES ('theme', 'dark');
    `);

    const failingMigration = db.transaction(() => {
      db.exec("UPDATE settings SET value = 'broken' WHERE key = 'theme'");
      db.exec('INSERT INTO schema_meta (version) VALUES (2)');
      // Trigger failure mid-migration
      db.exec('INSERT INTO nonexistent_table (x) VALUES (1)');
    });

    expect(() => failingMigration()).toThrow();
    expect(db.prepare('SELECT version FROM schema_meta ORDER BY version').all()).toEqual([{ version: 1 }]);
    expect(db.prepare("SELECT value FROM settings WHERE key = 'theme'").get()).toEqual({ value: 'dark' });
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    db.close();
  });

  it('4. confirms foreign_keys enforcement and WAL checkpoint truncation', () => {
    const dbPath = path.join(tmpDir, 'fk-wal.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.exec(`
      CREATE TABLE parent (id INTEGER PRIMARY KEY);
      CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent(id) ON DELETE CASCADE);
      INSERT INTO parent (id) VALUES (1);
      INSERT INTO child (id, parent_id) VALUES (10, 1);
    `);

    expect(() => db.exec('INSERT INTO child (id, parent_id) VALUES (11, 999)')).toThrow(/FOREIGN KEY/);
    db.exec('DELETE FROM parent WHERE id = 1');
    expect(db.prepare('SELECT COUNT(*) AS c FROM child').get()).toEqual({ c: 0 });
    db.pragma('wal_checkpoint(TRUNCATE)');
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    db.close();
  });
});
