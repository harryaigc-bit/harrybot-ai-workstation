/**
 * Backup Service Tests
 *
 * Tests backup/restore with real better-sqlite3 (WAL mode).
 * Verifies WAL-safe backup using db.backup() API.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BackupService } from './backup-service';

// Conditionally import better-sqlite3 — skip online tests if native module unavailable
// We must actually try to instantiate Database to verify the .node binding is loadable
let Database: typeof import('better-sqlite3') | null = null;
let nativeAvailable = false;
try {
  const mod = require('better-sqlite3');
  // Verify native binding works by creating a temp in-memory database
  const testDb = new mod(':memory:');
  testDb.close();
  Database = mod as typeof import('better-sqlite3');
  nativeAvailable = true;
} catch {
  // Native module not available in this environment
}

let tempDir: string;
let backupDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'backup-test-'));
  backupDir = join(tempDir, 'backups');
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tempDir, { recursive: true, force: true });
});

describe('BackupService', () => {
  describe('createBackup (offline mode)', () => {
    it('should create a backup of a database file', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'fake db content');

      const service = new BackupService();
      const result = await service.createBackup(dbPath, backupDir);

      expect(result.metadata).not.toBeNull();
      expect(result.metadata?.type).toBe('auto');
      expect(result.metadata?.originalFileName).toBe('test.db');
      expect(result.metadata?.walBackupMode).toBe('offline');
      expect(existsSync(result.filePath)).toBe(true);
      expect(existsSync(result.metadataPath)).toBe(true);
    });

    it('should create a manual backup', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      const result = await service.createBackup(dbPath, backupDir, { type: 'manual' });

      expect(result.metadata?.type).toBe('manual');
    });

    it('should throw if source file does not exist', async () => {
      const service = new BackupService();
      await expect(
        service.createBackup(join(tempDir, 'nonexistent.db'), backupDir),
      ).rejects.toThrow('Database file not found');
    });

    it('should compute SHA-256 hash of backup', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'test content for hash');

      const service = new BackupService();
      const result = await service.createBackup(dbPath, backupDir);

      expect(result.metadata?.sha256).toBeTruthy();
      expect(result.metadata?.sha256.length).toBe(64); // SHA-256 hex length
    });

    it('should copy WAL auxiliary files in offline mode', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'db content');
      writeFileSync(`${dbPath}-wal`, 'wal content');
      writeFileSync(`${dbPath}-shm`, 'shm content');

      const service = new BackupService();
      const result = await service.createBackup(dbPath, backupDir);

      // WAL aux files should be copied
      expect(existsSync(`${result.filePath}-wal`)).toBe(true);
      expect(existsSync(`${result.filePath}-shm`)).toBe(true);
    });
  });

  describe('createBackup (online mode with db.backup())', () => {
    it.skipIf(!nativeAvailable)('should create WAL-safe backup using db.backup()', async () => {
      const dbPath = join(tempDir, 'online-test.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');
      db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT)');
      db.exec("INSERT INTO test VALUES (1, 'hello')");
      db.exec("INSERT INTO test VALUES (2, 'world')");

      const service = new BackupService();
      const result = await service.createBackup(dbPath, backupDir, { db });

      expect(result.metadata?.walBackupMode).toBe('online');
      expect(existsSync(result.filePath)).toBe(true);

      // Verify backup is a valid SQLite database
      const backupDb = new Database!(result.filePath);
      const rows = backupDb.prepare('SELECT * FROM test ORDER BY id').all();
      expect(rows).toHaveLength(2);
      expect((rows[0] as Record<string, unknown>)?.['value']).toBe('hello');
      expect((rows[1] as Record<string, unknown>)?.['value']).toBe('world');
      backupDb.close();
      db.close();
    });

    it.skipIf(!nativeAvailable)('should include WAL data in online backup', async () => {
      const dbPath = join(tempDir, 'wal-test.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');
      db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT)');

      // Insert data that may be in WAL
      const insert = db.prepare('INSERT INTO test VALUES (?, ?)');
      for (let i = 0; i < 100; i++) {
        insert.run(i, `value-${i}`);
      }

      const service = new BackupService();
      const result = await service.createBackup(dbPath, backupDir, { db });

      // Verify all data is in backup
      const backupDb = new Database!(result.filePath);
      const count = backupDb.prepare('SELECT COUNT(*) as cnt FROM test').get() as { cnt: number };
      expect(count.cnt).toBe(100);
      backupDb.close();
      db.close();
    });
  });

  describe('restoreBackup', () => {
    it('should restore a database from backup', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'original content');

      const service = new BackupService();
      const backup = await service.createBackup(dbPath, backupDir);

      // Overwrite original
      writeFileSync(dbPath, 'corrupted content');

      // Restore
      await service.restoreBackup(backup.filePath, dbPath, {
        createPreRestoreBackup: false,
        verifyHash: true,
      });

      const restored = readFileSync(dbPath, 'utf-8');
      expect(restored).toBe('original content');
    });

    it('should verify hash before restore', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      const backup = await service.createBackup(dbPath, backupDir);

      // Corrupt the backup file
      writeFileSync(backup.filePath, 'corrupted');

      await expect(
        service.restoreBackup(backup.filePath, dbPath, {
          createPreRestoreBackup: false,
          verifyHash: true,
        }),
      ).rejects.toThrow('hash mismatch');
    });

    it('should create pre-restore backup before overwriting', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'current content');

      const service = new BackupService();
      const backup = await service.createBackup(dbPath, backupDir, {
        description: 'original backup',
      });

      // Modify the file
      writeFileSync(dbPath, 'modified content');

      // Restore with pre-restore backup
      await service.restoreBackup(backup.filePath, dbPath, {
        createPreRestoreBackup: true,
        verifyHash: false, // skip hash since we modified the file
      });

      const backups = service.listBackups(join(tempDir, '.pre-restore-backups'));
      const preRestoreBackups = backups.filter((b) => b.metadata?.type === 'pre-restore');
      expect(preRestoreBackups.length).toBeGreaterThan(0);
    });

    it('should throw if backup file does not exist', async () => {
      const service = new BackupService();
      await expect(
        service.restoreBackup(join(tempDir, 'nonexistent.db'), join(tempDir, 'target.db')),
      ).rejects.toThrow('Backup file not found');
    });

    it('should remove stale .db-wal/.db-shm at target before restore', async () => {
      // Create a database with WAL auxiliary files
      const dbPath = join(tempDir, 'target.db');
      writeFileSync(dbPath, 'old db content');
      // Create stale WAL auxiliary files
      writeFileSync(`${dbPath}-wal`, 'stale wal data');
      writeFileSync(`${dbPath}-shm`, 'stale shm data');

      // Create a backup (offline mode)
      const backupPath = join(tempDir, 'backup.db');
      writeFileSync(backupPath, 'backup db content');

      const service = new BackupService();
      // Create backup metadata so hash verification can work
      const backup = await service.createBackup(backupPath, backupDir);

      // Restore — should remove stale WAL files
      await service.restoreBackup(backup.filePath, dbPath, {
        createPreRestoreBackup: false,
        verifyHash: true,
      });

      // Verify stale WAL files are removed
      expect(existsSync(`${dbPath}-wal`)).toBe(false);
      expect(existsSync(`${dbPath}-shm`)).toBe(false);
      // Verify db content is restored
      expect(readFileSync(dbPath, 'utf-8')).toBe('backup db content');
    });

    it('preserves the target when a backup WAL differs from its recorded hash', async () => {
      const source = join(tempDir, 'source.db');
      const target = join(tempDir, 'target.db');
      writeFileSync(source, 'offline source');
      writeFileSync(source + '-wal', 'original journal');
      writeFileSync(target, 'current database');
      const service = new BackupService();
      const backup = await service.createBackup(source, backupDir);
      writeFileSync(backup.filePath + '-wal', 'different journal');
      await expect(service.restoreBackup(backup.filePath, target)).rejects.toThrow('checksum');
      expect(readFileSync(target, 'utf8')).toBe('current database');
    });

    it('should restore offline backup WAL auxiliary files', async () => {
      // Simulate an offline backup that includes WAL files
      const backupDbPath = join(tempDir, 'offline-backup.db');
      writeFileSync(backupDbPath, 'offline backup db content');
      writeFileSync(`${backupDbPath}-wal`, 'offline backup wal data');
      writeFileSync(`${backupDbPath}-shm`, 'offline backup shm data');

      const service = new BackupService();
      const backup = await service.createBackup(backupDbPath, backupDir);

      // Restore to a new target
      const targetPath = join(tempDir, 'restored.db');
      await service.restoreBackup(backup.filePath, targetPath, {
        createPreRestoreBackup: false,
        verifyHash: true,
      });

      // Verify WAL auxiliary files are restored alongside the db file
      expect(existsSync(targetPath)).toBe(true);
      expect(existsSync(`${targetPath}-wal`)).toBe(true);
      expect(existsSync(`${targetPath}-shm`)).toBe(true);
      expect(readFileSync(`${targetPath}-wal`, 'utf-8')).toBe('offline backup wal data');
      expect(readFileSync(`${targetPath}-shm`, 'utf-8')).toBe('offline backup shm data');
    });

    it.skipIf(!nativeAvailable)('should restore online backup (no WAL aux files)', async () => {
      // Online backup via db.backup() produces a standalone .db with no WAL files
      const dbPath = join(tempDir, 'online-source.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');
      db.exec('CREATE TABLE restore_test (id INTEGER PRIMARY KEY, value TEXT)');
      const insert = db.prepare('INSERT INTO restore_test VALUES (?, ?)');
      for (let i = 0; i < 50; i++) {
        insert.run(i, `val-${i}`);
      }

      const service = new BackupService();
      const backup = await service.createBackup(dbPath, backupDir, { db });
      expect(backup.metadata?.walBackupMode).toBe('online');

      db.close();

      // Create a target with stale WAL files
      const targetPath = join(tempDir, 'restore-target.db');
      writeFileSync(targetPath, 'old content');
      writeFileSync(`${targetPath}-wal`, 'stale wal');
      writeFileSync(`${targetPath}-shm`, 'stale shm');

      // Restore online backup — should remove stale WAL files at target
      await service.restoreBackup(backup.filePath, targetPath, {
        createPreRestoreBackup: false,
        verifyHash: true,
      });

      // Verify stale WAL files are removed
      expect(existsSync(`${targetPath}-wal`)).toBe(false);
      expect(existsSync(`${targetPath}-shm`)).toBe(false);

      // Verify restored database is valid and contains all data
      const restoredDb = new Database!(targetPath);
      const count = restoredDb.prepare('SELECT COUNT(*) as cnt FROM restore_test').get() as {
        cnt: number;
      };
      expect(count.cnt).toBe(50);
      restoredDb.close();
    });
  });

  describe('listBackups', () => {
    it('keeps same-millisecond backups uniquely named and newest-first', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');
      const fixedNow = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(fixedNow);

      const first = await new BackupService().createBackup(dbPath, backupDir, { type: 'auto' });
      const second = await new BackupService().createBackup(dbPath, backupDir, { type: 'manual' });

      expect(first.filePath).not.toBe(second.filePath);
      expect(new Date(second.metadata!.createdAt).getTime()).toBeGreaterThan(
        new Date(first.metadata!.createdAt).getTime(),
      );
      expect(new BackupService().getLatestBackup(backupDir)?.filePath).toBe(second.filePath);
    });

    it('should list backups sorted by creation time', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      await service.createBackup(dbPath, backupDir, { type: 'auto' });
      await service.createBackup(dbPath, backupDir, { type: 'manual' });

      const backups = service.listBackups(backupDir);
      expect(backups.length).toBe(2);
      // Newest first
      expect(backups[0]?.metadata?.createdAt).toBeTruthy();
    });

    it('should return empty array for non-existent directory', () => {
      const service = new BackupService();
      const backups = service.listBackups(join(tempDir, 'nonexistent'));
      expect(backups).toEqual([]);
    });
  });

  describe('applyRetentionPolicy', () => {
    it('should remove excess auto backups', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      writeFileSync(dbPath + '-wal', 'wal');
      writeFileSync(dbPath + '-shm', 'shm');
      for (let i = 0; i < 7; i++) {
        await service.createBackup(dbPath, backupDir, { type: 'auto' });
      }

      const toRemove = service.listBackups(backupDir).slice(5);
      const removed = service.applyRetentionPolicy(backupDir, { maxAutoBackups: 5 });
      expect(removed).toBe(2);

      const remaining = service.listBackups(backupDir);
      const autoBackups = remaining.filter((b) => b.metadata?.type === 'auto');
      expect(autoBackups.length).toBe(5);
      for (const { filePath } of toRemove) {
        expect(existsSync(filePath + '-wal')).toBe(false);
        expect(existsSync(filePath + '-shm')).toBe(false);
      }
      for (const { filePath } of autoBackups) {
        expect(existsSync(filePath + '-wal')).toBe(true);
        expect(existsSync(filePath + '-shm')).toBe(true);
      }
    });

    it('should protect manual backups by default', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      for (let i = 0; i < 7; i++) {
        await service.createBackup(dbPath, backupDir, { type: 'manual' });
      }

      const removed = service.applyRetentionPolicy(backupDir, { maxAutoBackups: 5 });
      expect(removed).toBe(0); // Manual backups are protected

      const remaining = service.listBackups(backupDir);
      expect(remaining.length).toBe(7);
    });

    it('should remove pre-restore backups', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      await service.createBackup(dbPath, backupDir, { type: 'pre-restore' });
      await service.createBackup(dbPath, backupDir, { type: 'pre-restore' });

      const removed = service.applyRetentionPolicy(backupDir);
      expect(removed).toBe(2);
    });
  });

  describe('getLatestBackup', () => {
    it('should return the most recent backup', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      const autoBackup = await service.createBackup(dbPath, backupDir, { type: 'auto' });
      const manualBackup = await service.createBackup(dbPath, backupDir, { type: 'manual' });

      // Explicitly order metadata timestamps; two backups can otherwise share the same millisecond.
      writeFileSync(
        autoBackup.metadataPath,
        JSON.stringify({ ...autoBackup.metadata!, createdAt: '2024-01-01T00:00:00.000Z' }),
      );
      writeFileSync(
        manualBackup.metadataPath,
        JSON.stringify({ ...manualBackup.metadata!, createdAt: '2024-01-02T00:00:00.000Z' }),
      );

      const latest = service.getLatestBackup(backupDir);
      expect(latest).not.toBeNull();
      expect(latest?.filePath).toBe(manualBackup.filePath);
      expect(latest?.metadata?.type).toBe('manual'); // Most recent
    });

    it('should filter by type', async () => {
      const dbPath = join(tempDir, 'test.db');
      writeFileSync(dbPath, 'content');

      const service = new BackupService();
      await service.createBackup(dbPath, backupDir, { type: 'auto' });
      await service.createBackup(dbPath, backupDir, { type: 'manual' });

      const latestAuto = service.getLatestBackup(backupDir, 'auto');
      expect(latestAuto?.metadata?.type).toBe('auto');
    });

    it('should return null when no backups exist', () => {
      const service = new BackupService();
      const latest = service.getLatestBackup(backupDir);
      expect(latest).toBeNull();
    });
  });
});
