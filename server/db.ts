import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { HistoryEntry, Model, Preview, SiteConfig } from '../shared/types'
import { seedConfig } from '../shared/seed'
import { bootstrapCredential } from './password'

export const SESSION_MS = 12 * 60 * 60 * 1000
const PREVIEW_MS = 15 * 60 * 1000
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES = 8

// Each model owns its ordered set of pricing tiers. Keep these together so a
// published update can never expose a mixture of old and new tier prices.
type PersistedChange = { before: Model; after: Model }

export function openStore(path: string, initialPassword: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS site (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), settings TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS models (id TEXT PRIMARY KEY, payload TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS bookmarks (id TEXT PRIMARY KEY, payload TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY, details TEXT NOT NULL, snapshots TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS admin_password (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), bootstrap TEXT NOT NULL, credential TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS previews (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
      revision INTEGER NOT NULL, payload TEXT NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS login_attempts (
      client TEXT PRIMARY KEY, failures INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
  `)

  function transaction<T>(operation: () => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function saveModel(item: Model) {
    db.prepare('INSERT OR REPLACE INTO models VALUES (?,?)').run(item.id, JSON.stringify(item))
    db.exec('UPDATE site SET revision=revision+1')
  }

  function saveBookmark(item: SiteConfig['bookmarks'][number]) {
    db.prepare('INSERT OR REPLACE INTO bookmarks VALUES (?,?)').run(item.id, JSON.stringify(item))
  }

  transaction(() => {
    // A restart preserves the password chosen in the UI. A changed deployment
    // secret explicitly resets it and revokes sessions, including legacy ones.
    const row = db.prepare('SELECT bootstrap FROM admin_password').get()
    const bootstrap = bootstrapCredential(initialPassword, row && String(row.bootstrap))
    if (row?.bootstrap !== bootstrap) {
      db.prepare('INSERT OR REPLACE INTO admin_password VALUES (1,?,?)').run(bootstrap, bootstrap)
      db.exec('DELETE FROM sessions; DELETE FROM login_attempts')
    }
    if (db.prepare('SELECT singleton FROM site').get()) return
    db.prepare('INSERT INTO site (singleton, settings) VALUES (1,?)').run(JSON.stringify(seedConfig.settings))
    seedConfig.models.forEach(saveModel)
    seedConfig.bookmarks.forEach(saveBookmark)
  })

  function config(): SiteConfig {
    const row = db.prepare('SELECT settings FROM site').get()!
    return {
      settings: JSON.parse(String(row.settings)),
      models: db
        .prepare('SELECT payload FROM models')
        .all()
        .map((row) => JSON.parse(String(row.payload))),
      bookmarks: db
        .prepare('SELECT payload FROM bookmarks')
        .all()
        .map((row) => JSON.parse(String(row.payload))),
    }
  }

  function prune() {
    const now = Date.now()
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now)
    db.prepare('DELETE FROM previews WHERE expires<=?').run(now)
    db.prepare('DELETE FROM login_attempts WHERE expires<=?').run(now)
  }
  prune()

  function credential() {
    return String(db.prepare('SELECT credential FROM admin_password').get()!.credential)
  }
  function session(digest: string) {
    const row = db.prepare('SELECT csrf FROM sessions WHERE digest=? AND expires>?').get(digest, Date.now())
    return row && String(row.csrf)
  }

  return {
    close: () => db.close(),
    healthy: () => Boolean(db.prepare('SELECT singleton FROM site').get()),
    config,
    transaction,
    revision: () => Number(db.prepare('SELECT revision FROM site').get()!.revision),
    saveModel,
    saveBookmark,
    saveSettings(settings: SiteConfig['settings']) {
      db.prepare('UPDATE site SET settings=?').run(JSON.stringify(settings))
    },
    removeModel(id: string) {
      const deleted = db.prepare('DELETE FROM models WHERE id=?').run(id).changes
      if (deleted) db.exec('UPDATE site SET revision=revision+1')
      return Boolean(deleted)
    },
    removeBookmark(id: string) {
      return Boolean(db.prepare('DELETE FROM bookmarks WHERE id=?').run(id).changes)
    },
    history(): HistoryEntry[] {
      return db
        .prepare('SELECT details FROM history ORDER BY rowid DESC LIMIT 50')
        .all()
        .map((row) => JSON.parse(String(row.details)))
    },
    snapshots(id: string): PersistedChange[] | undefined {
      const row = db.prepare('SELECT snapshots FROM history WHERE id=?').get(id)
      return row && JSON.parse(String(row.snapshots))
    },
    record(entry: HistoryEntry, changes: PersistedChange[]) {
      db.prepare('INSERT INTO history VALUES (?,?,?)').run(
        entry.id,
        JSON.stringify(entry),
        JSON.stringify(changes),
      )
      db.exec(
        'DELETE FROM history WHERE rowid NOT IN (SELECT rowid FROM history ORDER BY rowid DESC LIMIT 100)',
      )
    },
    credential,
    session,
    // Recheck inside each transaction because scrypt runs asynchronously.
    changePassword(owner: string, next: string) {
      return transaction(() => {
        if (!session(owner)) return false
        db.prepare('UPDATE admin_password SET credential=?').run(next)
        db.exec('DELETE FROM sessions; DELETE FROM login_attempts')
        return true
      })
    },
    signIn(client: string, digest: string, csrf: string, oldSession: string, verified: string) {
      return transaction(() => {
        if (credential() !== verified) return false
        prune()
        db.prepare('DELETE FROM login_attempts WHERE client=?').run(client)
        db.prepare('DELETE FROM sessions WHERE digest=?').run(oldSession)
        db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest, csrf, Date.now() + SESSION_MS)
        return true
      })
    },
    signOut(digest: string) {
      db.prepare('DELETE FROM sessions WHERE digest=?').run(digest)
    },
    retryAfter(client: string) {
      const row = db
        .prepare('SELECT expires FROM login_attempts WHERE client=? AND failures>=?')
        .get(client, MAX_FAILURES)
      return row ? Math.max(0, Math.ceil((Number(row.expires) - Date.now()) / 1000)) : 0
    },
    failedLogin(client: string) {
      prune()
      db.prepare(
        `INSERT INTO login_attempts VALUES (?,1,?)
        ON CONFLICT(client) DO UPDATE SET failures=failures+1`,
      ).run(client, Date.now() + LOGIN_WINDOW_MS)
    },
    savePreview(owner: string, revision: number, data: Omit<Preview, 'id'>): Preview {
      const id = randomUUID()
      transaction(() => {
        prune()
        db.prepare('DELETE FROM previews WHERE owner=?').run(owner)
        db.prepare('INSERT INTO previews VALUES (?,?,?,?,?)').run(
          id,
          owner,
          revision,
          JSON.stringify(data),
          Date.now() + PREVIEW_MS,
        )
      })
      return { ...data, id }
    },
    preview(owner: string, id: string): { revision: number; data: Omit<Preview, 'id'> } | undefined {
      const row = db
        .prepare('SELECT revision,payload FROM previews WHERE id=? AND owner=? AND expires>?')
        .get(id, owner, Date.now())
      return row && { revision: Number(row.revision), data: JSON.parse(String(row.payload)) }
    },
    removePreview(id: string) {
      db.prepare('DELETE FROM previews WHERE id=?').run(id)
    },
  }
}
