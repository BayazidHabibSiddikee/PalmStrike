import type { StoredVrmRecord } from '../vrmStore.ts';

/** Return only a locally saved custom model, preserving its original bytes. */
export function customVrmBackup(record: StoredVrmRecord | null): { name: string; buffer: ArrayBuffer } | null {
  if (!record || record.kind !== 'file' || record.bundledModelId || typeof record.fileName !== 'string' || !(record.buffer instanceof ArrayBuffer) ||
      record.buffer.byteLength < 12 || record.buffer.byteLength > 40 * 1024 * 1024) return null;
  const stem = record.fileName.replace(/\.vrm$/i, '').replace(/[\\/\u0000-\u001f:*?"<>|]/g, '_').trim().slice(0, 100);
  return { name: (stem || 'custom-fighter') + '.vrm', buffer: record.buffer };
}

export function downloadVrmBackup(record: StoredVrmRecord | null): void {
  const backup = customVrmBackup(record);
  if (!backup) throw new Error('No saved custom VRM is available for this slot.');
  const url = URL.createObjectURL(new Blob([backup.buffer], { type: 'model/gltf-binary' }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = backup.name;
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
