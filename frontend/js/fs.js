// Работа с файловой системой на стороне браузера: File System Access API (Chromium) + запасной вариант.
const hasFSA = typeof window !== 'undefined' && 'showSaveFilePicker' in window && 'showOpenFilePicker' in window;
export const fsSupported = hasFSA;
const TYPES = [{ description: 'Проект расписания (.json)', accept: { 'application/json': ['.json'] } }];
export const isAbort = e => e && (e.name === 'AbortError' || e.name === 'NotAllowedError');

// ---------- IndexedDB: недавние файлы (handles) и черновик ----------
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('schedule-generator', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function kv(mode, fn) {
  if (typeof indexedDB === 'undefined') return undefined;
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', mode), st = tx.objectStore('kv'), req = fn(st);
    tx.oncomplete = () => res(req?.result); tx.onerror = () => rej(tx.error);
  });
}
const kvGet = k => kv('readonly', s => s.get(k)).catch(() => undefined);
const kvSet = (k, v) => kv('readwrite', s => s.put(v, k)).catch(() => undefined);

// ---------- открыть / создать / записать ----------
export async function writeFile(handle, text) {
  const w = await handle.createWritable();
  await w.write(text); await w.close();
}
export async function createFile(suggestedName, text) {
  if (!hasFSA) return { handle: null, name: suggestedName };
  const handle = await window.showSaveFilePicker({ suggestedName, types: TYPES });
  await writeFile(handle, text);
  return { handle, name: handle.name };
}
export async function openFile() {
  if (hasFSA) {
    const [handle] = await window.showOpenFilePicker({ types: TYPES });
    const f = await handle.getFile();
    return { handle, name: handle.name, text: await f.text() };
  }
  return new Promise((resolve, reject) => {          // Firefox/Safari: обычный выбор файла без дальнейшей записи
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => inp.files[0] ? resolve({ handle: null, name: inp.files[0].name, text: await inp.files[0].text() })
                                             : reject(Object.assign(new Error('cancel'), { name: 'AbortError' }));
    inp.click();
  });
}
export async function ensurePermission(handle, { request = false } = {}) {
  const opts = { mode: 'readwrite' };
  if (!handle.queryPermission) return true;
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return request && (await handle.requestPermission(opts)) === 'granted';
}
export async function readHandle(handle) { return (await handle.getFile()).text(); }

// ---------- недавние ----------
export async function listRecent() { return (await kvGet('recent')) || []; }
export async function addRecent(handle, name) {
  if (!handle) return;
  const list = (await listRecent()).filter(r => r.name !== name);
  list.unshift({ name, handle, ts: Date.now() });
  await kvSet('recent', list.slice(0, 8));
}
export async function removeRecent(name) { await kvSet('recent', (await listRecent()).filter(r => r.name !== name)); }

// ---------- черновик (когда файла нет) ----------
export const saveDraft = text => kvSet('draft', { text, ts: Date.now() });
export const loadDraft = () => kvGet('draft');
export const clearDraft = () => kvSet('draft', null);
