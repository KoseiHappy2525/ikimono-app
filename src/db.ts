/* IndexedDB 層（P0-2）。
   録音の音声 Blob は localStorage には入れきれないため、ここ（IndexedDB の audio ストア）に保存し、
   run には reflect.audio の AudioRef（メタ情報のみ）で紐づける（指示書 6 章）。
   P0-5 の ZIP 書き出しでは getAllAudio() を使って全音声をまとめて取り出す。 */

const DB_NAME = 'ikimono-app';
const DB_VERSION = 1;
const AUDIO_STORE = 'audio';

export interface AudioRecord {
  id: string;         // AudioRef.id と一致
  blob: Blob;         // 音声本体
  mime: string;       // 例: audio/mp4
  sessionId: string;
  runId: string;
  seq: number;        // その run の中での連番（1 始まり）
  durationMs: number;
  t: number;          // 録音時刻
}

let dbp: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        const store = db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
        store.createIndex('runId', 'runId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return openDB().then(db => db.transaction(AUDIO_STORE, mode).objectStore(AUDIO_STORE));
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putAudio(rec: AudioRecord): Promise<void> {
  const store = await tx('readwrite');
  await reqToPromise(store.put(rec));
}

export async function getAudio(id: string): Promise<AudioRecord | undefined> {
  const store = await tx('readonly');
  return reqToPromise<AudioRecord | undefined>(store.get(id) as IDBRequest<AudioRecord | undefined>);
}

export async function getAudioByRun(runId: string): Promise<AudioRecord[]> {
  const store = await tx('readonly');
  const idx = store.index('runId');
  const out = await reqToPromise<AudioRecord[]>(idx.getAll(runId) as IDBRequest<AudioRecord[]>);
  return out.sort((a, b) => a.seq - b.seq);
}

export async function deleteAudio(id: string): Promise<void> {
  const store = await tx('readwrite');
  await reqToPromise(store.delete(id));
}

export async function getAllAudio(): Promise<AudioRecord[]> {
  const store = await tx('readonly');
  return reqToPromise<AudioRecord[]>(store.getAll() as IDBRequest<AudioRecord[]>);
}

export async function clearAudio(): Promise<void> {
  const store = await tx('readwrite');
  await reqToPromise(store.clear());
}

/* 保存が消えにくくなるよう永続化を要求する（指示書 3 章）。失敗しても致命的ではない。 */
export async function persistStorage(): Promise<boolean> {
  try {
    if (navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch (e) { /* noop */ }
  return false;
}
