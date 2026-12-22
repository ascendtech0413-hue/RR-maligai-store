import { openDB } from 'idb';
import { listProducts } from './productService';

const DB_NAME = 'rr_maligai_cache_db';
const DB_VERSION = 3;
const STALE_THRESHOLD_MS = 6 * 60 * 60 * 1000; // 6 hours

let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('products')) {
          db.createObjectStore('products', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('failed_submissions')) {
          // Temporary retry queue ONLY — never permanent sales storage!
          // Scoped by user_id for multi-cashier device safety.
          db.createObjectStore('failed_submissions', { keyPath: 'invoice_id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      }
    });
  }
  return dbPromise;
}

export async function cacheProductsCatalog(products) {
  const db = await getDb();
  const tx = db.transaction(['products', 'meta'], 'readwrite');
  await tx.objectStore('products').clear();
  for (const product of products) {
    await tx.objectStore('products').put(product);
  }
  await tx.objectStore('meta').put({
    key: 'catalog_synced_at',
    value: new Date().toISOString()
  });
  await tx.done;
}

export async function refreshOfflineCatalog() {
  if (!navigator.onLine) return null;
  const products = await listProducts({ includeInactive: false });
  await cacheProductsCatalog(products);
  return new Date().toISOString();
}

export async function getCatalogSyncInfo() {
  const db = await getDb();
  const rec = await db.get('meta', 'catalog_synced_at');
  const syncedAt = rec?.value || null;
  const count = await db.count('products');
  const isStale = !syncedAt || Date.now() - new Date(syncedAt).getTime() > STALE_THRESHOLD_MS;
  return { syncedAt, count, isStale };
}

export async function findCachedProductByBarcode(barcode) {
  const normalized = String(barcode || '').trim();
  if (!normalized) return null;
  const db = await getDb();
  const all = await db.getAll('products');
  return (
    all.find(
      (p) =>
        p.barcode === normalized ||
        p.alternate_barcode === normalized ||
        (Array.isArray(p.all_barcodes) && p.all_barcodes.includes(normalized))
    ) || null
  );
}

export async function searchCachedProducts(query) {
  const q = String(query || '').trim().toLowerCase();
  const db = await getDb();
  const all = await db.getAll('products');
  if (!q) return all.slice(0, 20);
  return all
    .filter((p) => {
      const inName = p.product_name?.toLowerCase().includes(q);
      const inCat = p.category_name?.toLowerCase().includes(q);
      const inBarcode =
        Array.isArray(p.all_barcodes) && p.all_barcodes.some((b) => b.toLowerCase().includes(q));
      return inName || inCat || inBarcode;
    })
    .slice(0, 30);
}

export async function saveFailedSubmission(payload, errorMessage, userId = null) {
  const db = await getDb();
  const key = payload.idempotency_key || payload.invoice_id;
  await db.put('failed_submissions', {
    invoice_id: key,
    user_id: userId,
    payload,
    last_error: errorMessage,
    saved_at: new Date().toISOString()
  });
}

export async function getFailedSubmissions(userId = null) {
  const db = await getDb();
  const all = await db.getAll('failed_submissions');
  if (!userId) return all;
  return all.filter((rec) => !rec.user_id || rec.user_id === userId);
}

export async function removeFailedSubmission(idempotencyKey) {
  const db = await getDb();
  await db.delete('failed_submissions', idempotencyKey);
}

export async function clearCachedCatalogOnLogout() {
  try {
    const db = await getDb();
    const tx = db.transaction(['products', 'meta'], 'readwrite');
    await tx.objectStore('products').clear();
    await tx.objectStore('meta').delete('catalog_synced_at');
    await tx.done;
  } catch {
    // Ignore IndexedDB errors during logout cleanup
  }
}
