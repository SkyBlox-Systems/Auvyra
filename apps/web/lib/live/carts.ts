/**
 * The jingle wall's memory. Sound files are kept in this browser profile (IndexedDB), on the
 * presenter's own computer, so their jingles are there next time and never uploaded anywhere.
 */

export const CART_SLOTS = 12;
export const CART_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="] as const;
/** A jingle, not an album: bigger files belong on a deck. */
export const MOST_CART_BYTES = 30 * 1024 * 1024;

export interface SavedCart {
  slot: number;
  name: string;
  data: ArrayBuffer;
}

const DATABASE = "auvyra-live";
const STORE = "carts";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "slot" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("storage unavailable"));
  });
}

async function run<Result>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<Result>): Promise<Result> {
  const database = await open();
  try {
    return await new Promise<Result>((resolve, reject) => {
      const request = work(database.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("storage failed"));
    });
  } finally {
    database.close();
  }
}

/** Storage can be unavailable, in a private window for one. The wall then works for this visit only. */
export async function loadCarts(): Promise<SavedCart[]> {
  try {
    return (await run<SavedCart[]>("readonly", (store) => store.getAll())).filter((cart) => cart.slot >= 0 && cart.slot < CART_SLOTS);
  } catch {
    return [];
  }
}

export async function saveCart(cart: SavedCart): Promise<void> {
  await run("readwrite", (store) => store.put(cart)).catch(() => undefined);
}

export async function clearCart(slot: number): Promise<void> {
  await run("readwrite", (store) => store.delete(slot)).catch(() => undefined);
}
