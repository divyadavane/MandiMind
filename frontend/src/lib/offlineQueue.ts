/**
 * FE-06: Offline queue backed by IndexedDB + Background Sync API.
 */

import type { CropType, Language } from '../types/mandimind';

const DB_NAME = 'mandimind_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'queued_requests';
const SYNC_TAG = 'mandimind-sync-queue';

export interface OfflineQueuedItem {
  id: string;
  createdAt: string;
  crop: CropType;
  quantityQuintals: number;
  language: Language;
  photoDataUrl?: string;
  voiceText?: string;
  farmerName: string;
  village: string;
  district: string;
  landAreaAcres: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function enqueueOfflineRequest(item: OfflineQueuedItem): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write offline queue'));
    });

    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      const reg = await navigator.serviceWorker.ready;
      const syncReg = reg as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      };
      await syncReg.sync?.register(SYNC_TAG);
    }
  } catch {
    // Graceful no-op when IndexedDB is unavailable (e.g. private browsing)
  }
}

export async function listOfflineRequests(): Promise<OfflineQueuedItem[]> {
  try {
    const db = await openDb();
    return await new Promise<OfflineQueuedItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineQueuedItem[]) || []);
      req.onerror = () => reject(req.error ?? new Error('Failed to read offline queue'));
    });
  } catch {
    return [];
  }
}

export async function removeOfflineRequest(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete offline item'));
    });
  } catch {
    // ignore
  }
}
