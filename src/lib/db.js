// IndexedDB storage. Everything the extension knows about your papers lives here, on this machine.
const NAME = "paper-scout";
const VERSION = 1;
let opening;

export function openDb() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("papers", { keyPath: "id" });
      db.createObjectStore("files", { keyPath: "id" });
      for (const name of ["highlights", "chunks", "answers"]) {
        db.createObjectStore(name, { keyPath: "key" }).createIndex("paperId", "paperId");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = undefined;
      reject(req.error);
    };
  });
  return opening;
}

const wrap = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

// Runs fn against one store and resolves once the transaction has committed.
async function tx(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onabort = t.onerror = () => reject(t.error);
    Promise.resolve(fn(t.objectStore(store))).then(
      (r) => {
        result = r;
      },
      (e) => {
        reject(e);
        try {
          t.abort();
        } catch {}
      },
    );
  });
}

export const get = (store, key) => tx(store, "readonly", (s) => wrap(s.get(key)));
export const all = (store) => tx(store, "readonly", (s) => wrap(s.getAll()));
export const put = (store, value) => tx(store, "readwrite", (s) => wrap(s.put(value)));
export const remove = (store, key) => tx(store, "readwrite", (s) => wrap(s.delete(key)));
export const byPaper = (store, paperId) =>
  tx(store, "readonly", (s) => wrap(s.index("paperId").getAll(paperId)));

// Read-modify-write in a single transaction, so the background refresh and an open page can't undo each other.
export const update = (store, key, change) =>
  tx(store, "readwrite", async (s) => {
    const current = await wrap(s.get(key));
    const next = change(current);
    if (next) await wrap(s.put(next));
    return next ?? current;
  });

export const replaceForPaper = (store, paperId, rows) =>
  tx(store, "readwrite", async (s) => {
    const keys = await wrap(s.index("paperId").getAllKeys(paperId));
    keys.forEach((k) => s.delete(k));
    rows.forEach((r) => s.put(r));
  });

export async function deletePaper(id) {
  for (const s of ["highlights", "chunks", "answers"]) await replaceForPaper(s, id, []);
  await remove("files", id);
  await remove("papers", id);
}
