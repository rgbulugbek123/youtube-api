import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDatabase(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE NOT NULL,
      passwordHash TEXT NOT NULL, avatar BLOB, avatarType TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      tokenHash TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id),
      expiresAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ownerId INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
      uploadedAt TEXT NOT NULL, file BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS videos_by_owner ON videos(ownerId, id);
  `);
  return db;
}
