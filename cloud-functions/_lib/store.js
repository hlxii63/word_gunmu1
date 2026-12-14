/**
 * 社区数据存储：EdgeOne Makers Blob。
 *
 * 只允许在 Cloud Functions 中读取；浏览器拿不到 Blob 凭据。
 * 读操作默认强一致，避免注册、审核和进度出现明显延迟。
 */
import { getStore } from '@edgeone/pages-blob';

const NAMESPACE = 'wordgunmu';
let store = null;

export function useStore(adapter) { store = adapter; }

export function dataStore() {
  if (globalThis.__WORDGUNMU_TEST_STORE__) return globalThis.__WORDGUNMU_TEST_STORE__;
  if (!store) store = getStore(NAMESPACE);
  return store;
}

export async function readJson(key) {
  const raw = await dataStore().get(key, { type: 'json', consistency: 'strong' });
  return raw == null ? null : raw;
}

export async function writeJson(key, value) {
  await dataStore().setJSON(key, value);
  return value;
}

export async function remove(key) {
  await dataStore().delete(key);
}

export async function listKeys(prefix) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < 40; i++) {
    const opts = { prefix, consistency: 'strong', paginate: false };
    if (cursor) opts.cursor = cursor;
    const page = await dataStore().list(opts);
    for (const item of page.blobs || []) out.push(item.key);
    if (!page.cursor || page.blobs.length === 0) break;
    cursor = page.cursor;
  }
  return out;
}

export async function listJson(prefix) {
  const keys = await listKeys(prefix);
  const rows = await Promise.all(keys.map(key => readJson(key).catch(() => null)));
  return rows.filter(Boolean);
}

const locks = new Map();

/** 同一实例内的写锁；跨实例的极小概率冲突由数据结构尽量隔离。 */
export async function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  let release;
  const next = new Promise(resolve => { release = resolve; });
  const chain = prev.then(() => next);
  locks.set(key, chain);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === chain) locks.delete(key);
  }
}
