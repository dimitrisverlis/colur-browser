// What the server keeps: crashes in groups, reports that people wrote, and their pictures. One file with a database,
// one folder with pictures. Nothing in it says who sent it: no address of a computer is ever written down.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** So long, and then it is gone. */
const DAYS = 90
const DAY = 24 * 60 * 60 * 1000

/** "153.10.0" comes after "153.9.0". */
const isSameOrLater = (version, other) => version.localeCompare(other, 'en', { numeric: true }) >= 0

export function openStore(folder, now = Date.now) {
  const pictures = path.join(folder, 'pictures')
  mkdirSync(pictures, { recursive: true })
  const db = new DatabaseSync(path.join(folder, 'browser.db'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS groups (key TEXT PRIMARY KEY, title TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, fixed TEXT, returned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS crashes (id TEXT PRIMARY KEY, key TEXT NOT NULL REFERENCES groups(key) ON DELETE CASCADE, at INTEGER NOT NULL, version TEXT NOT NULL, facts TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, words TEXT NOT NULL, email TEXT, address TEXT, facts TEXT NOT NULL, picture TEXT, done INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS crashes_by_group ON crashes (key, at DESC);
  `)
  db.exec('PRAGMA foreign_keys = ON')
  const all = (sql, ...values) => db.prepare(sql).all(...values)
  const run = (sql, ...values) => db.prepare(sql).run(...values)

  return {
    /** The same crash is counted, not listed again. If it was repaired in a version and comes from that one or a later
     * one, it is back, and says so. */
    addCrash({ key, title, version, facts }) {
      const id = randomUUID()
      const at = now()
      const [group] = all('SELECT fixed FROM groups WHERE key = ?', key)
      if (!group) run('INSERT INTO groups (key, title, first, last) VALUES (?, ?, ?, ?)', key, title, at, at)
      else {
        const isBack = group.fixed !== null && isSameOrLater(version, group.fixed)
        run('UPDATE groups SET last = ?, returned = returned OR ?, fixed = CASE WHEN ? THEN NULL ELSE fixed END WHERE key = ?', at, Number(isBack), Number(isBack), key)
      }
      run('INSERT INTO crashes (id, key, at, version, facts) VALUES (?, ?, ?, ?, ?)', id, key, at, version, JSON.stringify(facts))
      return id
    },

    addReport({ kind, words, email, address, facts }, picture) {
      const id = randomUUID()
      const name = picture ? `${id}.${picture.kind}` : null
      if (picture) writeFileSync(path.join(pictures, name), picture.bytes)
      run('INSERT INTO reports (id, at, kind, words, email, address, facts, picture) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, now(), kind, words, email, address, JSON.stringify(facts), name)
      return id
    },

    crashes: () =>
      all(`SELECT groups.*, COUNT(crashes.id) AS times, GROUP_CONCAT(DISTINCT crashes.version) AS versions,
             (SELECT facts FROM crashes WHERE crashes.key = groups.key ORDER BY at DESC LIMIT 1) AS facts
           FROM groups JOIN crashes ON crashes.key = groups.key GROUP BY groups.key ORDER BY fixed IS NOT NULL, times DESC, last DESC`).map(row => ({ ...row, facts: JSON.parse(row.facts), versions: row.versions.split(',') })),

    reports: () => all('SELECT * FROM reports ORDER BY done, at DESC').map(row => ({ ...row, facts: JSON.parse(row.facts) })),

    picture(id) {
      const [row] = all('SELECT picture FROM reports WHERE id = ? AND picture IS NOT NULL', id)
      return row ? { bytes: readFileSync(path.join(pictures, row.picture)), kind: path.extname(row.picture).slice(1) } : null
    },

    markFixed: (key, version) => run('UPDATE groups SET fixed = ?, returned = 0 WHERE key = ?', version || null, key),
    markDone: (id, yes) => run('UPDATE reports SET done = ? WHERE id = ?', Number(yes), id),

    /** Called every day. */
    forgetOld() {
      const before = now() - DAYS * DAY
      for (const { picture } of all('SELECT picture FROM reports WHERE at < ? AND picture IS NOT NULL', before)) rmSync(path.join(pictures, picture), { force: true })
      run('DELETE FROM reports WHERE at < ?', before)
      run('DELETE FROM crashes WHERE at < ?', before)
      run('DELETE FROM groups WHERE key NOT IN (SELECT key FROM crashes)')
    },

    close: () => db.close(),
  }
}
