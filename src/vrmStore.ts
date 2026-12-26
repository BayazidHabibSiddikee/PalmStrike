import { VrmPresetId } from './vrmPresets.ts';

export type VrmSlot = 'p1' | 'p2';

export interface StoredVrmRecord {
  slot: VrmSlot;
  kind: 'file' | 'preset';
  fileName: string;
  presetId?: VrmPresetId;
  bundledModelId?: string;
  buffer?: ArrayBuffer;
  savedAt: number;
}

const DB_NAME = 'palmstrike_vrm_db_v1';
const STORE_NAME = 'vrm_slots';
const AUTO_AI_KEY = 'palmstrike_auto_ai_vrm';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    };
    const timer = setTimeout(() => fail(new Error('Opening VRM storage timed out.')), 8000);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => {
      if (settled) { req.result.close(); return; }
      settled = true;
      clearTimeout(timer);
      resolve(req.result);
    };
    req.onblocked = () => fail(new Error('VRM storage is blocked by another tab.'));
    req.onerror = () => fail(req.error ?? new Error('Failed to open VRM store'));
  });
}

export class VrmPersistenceStore {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly writes = new Map<VrmSlot, Promise<void>>();

  private enqueueWrite<T>(slot: VrmSlot, operation: () => Promise<T>): Promise<T> {
    const result = (this.writes.get(slot) ?? Promise.resolve()).then(operation);
    const settled = result.then(() => undefined, () => undefined);
    this.writes.set(slot, settled);
    void settled.then(() => { if (this.writes.get(slot) === settled) this.writes.delete(slot); });
    return result;
  }

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDb().then(db => {
        db.onversionchange = () => { db.close(); this.dbPromise = null; };
        return db;
      }).catch(error => {
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  public saveSlot(record: StoredVrmRecord): Promise<boolean> {
    return this.enqueueWrite(record.slot, async () => {
      try {
        const db = await this.getDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error('VRM save aborted'));
        });
        return true;
      } catch {
        return false;
      }
    });
  }

  public async loadSlot(slot: VrmSlot): Promise<StoredVrmRecord | null> {
    try {
      await this.writes.get(slot);
      const db = await this.getDb();
      return await new Promise<StoredVrmRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(slot);
        req.onsuccess = () => resolve((req.result as StoredVrmRecord | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  public clearSlot(slot: VrmSlot): Promise<void> {
    return this.enqueueWrite(slot, async () => {
      try {
        const db = await this.getDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(slot);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error('VRM clear aborted'));
        });
      } catch {
        // Ignore
      }
    });
  }

  public getAutoAiEnabled(): boolean {
    try {
      // Real VRM rivals are enabled for first-time players; a stored '0' is an explicit opt-out.
      return window.localStorage.getItem(AUTO_AI_KEY) !== '0';
    } catch {
      return false;
    }
  }

  public setAutoAiEnabled(enabled: boolean): void {
    try {
      window.localStorage.setItem(AUTO_AI_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore
    }
  }
}
