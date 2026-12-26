/** Restore one avatar independently, discarding results superseded by a newer selection. */
export async function restoreVrmSlot<RecordType, Avatar extends { dispose(): void }>(options: {
  read: () => Promise<RecordType | null>;
  decode: (record: RecordType) => Promise<Avatar | null>;
  current: () => boolean;
  attach: (avatar: Avatar) => void;
  fallback: () => Promise<void>;
}): Promise<void> {
  let avatar: Avatar | null = null;
  try {
    const record = await options.read();
    if (!options.current()) return;
    if (record) avatar = await options.decode(record);
  } catch {
    // A stale or corrupt stored avatar must not prevent the fallback.
  }
  if (!options.current()) { avatar?.dispose(); return; }
  if (avatar) options.attach(avatar);
  else await options.fallback();
}
