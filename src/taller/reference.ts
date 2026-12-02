// Lo que el Taller guarda en el dispositivo (IndexedDB): la referencia que manda Masu
// y el cuadro en curso, para que Safari en el iPad no lo pierda al cerrar la pestaña.
import type { SavedProject } from './gl/engine';

const DB = 'masu-taller';
const REF = 'referencia';
const PROJECT = 'proyecto';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(REF)) db.createObjectStore(REF);
      if (!db.objectStoreNames.contains(PROJECT)) db.createObjectStore(PROJECT);
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

async function put(store: string, value: unknown) {
  const db = await open();
  await new Promise<void>((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    t.objectStore(store).put(value, 'actual');
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
  db.close();
}

async function get<T>(store: string): Promise<T | undefined> {
  const db = await open();
  const v = await new Promise<T | undefined>((res) => {
    const req = db.transaction(store).objectStore(store).get('actual');
    req.onsuccess = () => res(req.result as T | undefined);
    req.onerror = () => res(undefined);
  });
  db.close();
  return v;
}

export async function saveReference(blob: Blob) {
  await put(REF, blob);
}

export async function loadReference(): Promise<ImageBitmap | null> {
  try {
    const blob = await get<Blob>(REF);
    return blob ? await createImageBitmap(blob) : null;
  } catch {
    return null;
  }
}

export async function saveProject(p: SavedProject & { paper: string }) {
  await put(PROJECT, p);
}

export async function loadProject(): Promise<(SavedProject & { paper: string }) | null> {
  try {
    return (await get<SavedProject & { paper: string }>(PROJECT)) ?? null;
  } catch {
    return null;
  }
}
