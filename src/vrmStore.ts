import { VrmPresetId } from './vrmPresets.ts';

export type VrmSlot = 'p1' | 'p2';

export interface StoredVrmRecord {
  slot: VrmSlot;
  kind: 'file' | 'preset';
  fileName: string;
  presetId?: VrmPresetId;
  buffer?: ArrayBuffer;
  savedAt: number;
}

const DB_NAME = 'palmstrike_vrm_db_v1';
const STORE_NAME = 'vrm_slots';
const AUTO_AI_KEY = 'palmstrike_auto_ai_vrm';
const AUTO_PLAYER_KEY = 'palmstrike_auto_player_vrm';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open VRM store'));
  });
}

export class VrmPersistenceStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDb();
    }
    return this.dbPromise;
  }

  public async saveSlot(record: StoredVrmRecord): Promise<void> {
    try {
      const db = await this.getDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Ignore storage failures in private browsing
    }
  }

  public async loadSlot(slot: VrmSlot): Promise<StoredVrmRecord | null> {
    try {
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

  public async clearSlot(slot: VrmSlot): Promise<void> {
    try {
      const db = await this.getDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(slot);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Ignore
    }
  }

  public getAutoPlayerEnabled(): boolean {
    try { return window.localStorage.getItem(AUTO_PLAYER_KEY) !== '0'; }
    catch { return false; }
  }

  public setAutoPlayerEnabled(enabled: boolean): void {
    try { window.localStorage.setItem(AUTO_PLAYER_KEY, enabled ? '1' : '0'); }
    catch { /* Private storage unavailable. */ }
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
