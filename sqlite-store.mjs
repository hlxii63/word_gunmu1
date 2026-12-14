import { DatabaseSync } from 'node:sqlite';
import { HttpError } from './cloud-functions/_lib/util.js';

export function openStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS one_developer ON entries(json_extract(value,'$.role'))
      WHERE key GLOB 'users/usr_*.json' AND json_extract(value,'$.role')='developer';`);
  const read = db.prepare('SELECT value FROM entries WHERE key=?');
  const write = db.prepare('INSERT INTO entries VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  const erase = db.prepare('DELETE FROM entries WHERE key=?');
  const list = db.prepare('SELECT key FROM entries WHERE substr(key,1,length(?1))=?1 ORDER BY key');
  const get = key => JSON.parse(read.get(key)?.value ?? 'null');
  const setJSON = (key, value) => { write.run(key, JSON.stringify(value)); };
  return {
    get, setJSON, delete: key => erase.run(key), close: () => db.close(),
    list: ({ prefix }) => ({ blobs: list.all({ 1: prefix }) }),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        fn();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    registerUser(user) {
      this.transaction(() => {
        const index = `users/by-name/${user.usernameLower}.json`;
        if (get(index)) throw new HttpError(409, 'username_taken', '此账号已注册或正在审核。');
        if (!get('meta/seed-v1.json') && !db.prepare("SELECT 1 FROM entries WHERE key GLOB 'users/*' LIMIT 1").get()) {
          Object.assign(user, { role: 'developer', status: 'active', approvedAt: user.createdAt, approvedBy: 'system' });
          setJSON('meta/seed-v1.json', { done: true, id: user.id, at: user.createdAt });
        } else if (!user.registrationReason) {
          throw new HttpError(400, 'missing_reason', '请填写注册理由。');
        }
        setJSON(`users/${user.id}.json`, user);
        setJSON(index, { id: user.id });
      });
    }
  };
}
