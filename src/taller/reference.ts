// Masu deja aquí la imagen que estás estudiando para que el Taller la abra como referencia.
const DB = 'masu-taller';
const STORE = 'referencia';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

export async function saveReference(blob: Blob) {
  const db = await open();
  await new Promise<void>((res, rej) => {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(blob, 'actual');
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
  db.close();
}

export async function loadReference(): Promise<ImageBitmap | null> {
  try {
    const db = await open();
    const blob = await new Promise<Blob | undefined>((res) => {
      const req = db.transaction(STORE).objectStore(STORE).get('actual');
      req.onsuccess = () => res(req.result as Blob | undefined);
      req.onerror = () => res(undefined);
    });
    db.close();
    return blob ? await createImageBitmap(blob) : null;
  } catch {
    return null;
  }
}
