import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openStore } from './sqlite-store.mjs';
import { validUsername } from './cloud-functions/_lib/util.js';

export function importLevels(db, snapshot, assignments) {
  db.transaction(() => {
    for (const [id, name] of Object.entries(assignments)) {
      const source = Object.values(snapshot.levels).find(level => level.id === id);
      if (!/^lvl_[a-z0-9]{6,40}$/i.test(id) || !source?.answers || (name !== '-' && !validUsername(name))) throw Error('请核对关卡和账号 ' + id);
      if (db.get(`levels/${id}.json`)) throw Error('已有此关，取消导入 ' + id);
      const index = db.get(`users/by-name/${name.toLowerCase()}.json`);
      const owner = name === '-' ? { id: null, username: '', displayName: '待绑定', status: 'active' } : index && db.get(`users/${index.id}.json`);
      if (owner?.status !== 'active') throw Error('作者账号未激活 ' + name);
      const { answers, stats, ...level } = source;
      db.setJSON(`levels/${id}.json`, { ...level, authorId: owner.id, authorUsername: owner.username, authorName: owner.displayName });
      db.setJSON(`answers/${id}.json`, { ...answers, puzzleId: level.puzzle.id });
      db.setJSON(`stats/${id}.json`, stats);
    }
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (!args.length) throw Error('请指定 关卡ID=账号');
  const db = openStore(process.env.WG_DB || join(homedir(), '.word-gunmu', 'community.sqlite'));
  try {
    importLevels(db, JSON.parse(readFileSync(0, 'utf8')), Object.fromEntries(args.map(pair => pair.split('='))));
    console.log('导入完成');
  } finally { db.close(); }
}
