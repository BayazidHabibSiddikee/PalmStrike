import { BUNDLED_VRM_MODELS } from '../vrmLibrary.ts';
// Identity is based on actual model bytes, not a mutable filename or URL.
// null means the procedural fighter; undefined means identity was not recorded.
export type ReplayAvatar = string | null | undefined;
export interface ReplayCast { p1?: ReplayAvatar; p2?: ReplayAvatar }
export type ReplaySlot = keyof ReplayCast;

export async function avatarDigest(buffer: ArrayBuffer): Promise<string | undefined> {
  try {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined; // Insecure contexts can still play, but cannot verify model identity.
  }
}

export function validDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export const BUNDLED_REPLAY_CAST: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(BUNDLED_VRM_MODELS.map(model=>[model.sha256,model.url])),
);

/** For a catalog selection, verify the bytes before invoking the GLB parser.
 * Custom imports remain outside this pinned identity contract. */
export async function assertBundledAvatarDigest(buffer: ArrayBuffer, expected?: string): Promise<void> {
  if (expected === undefined) return;
  if (!validDigest(expected) || await avatarDigest(buffer) !== expected) {
    throw new Error('Bundled fighter identity could not be verified. Please retry the download.');
  }
}


export function intersectCast(start: ReplayCast, current: ReplayCast): ReplayCast {
  return {
    p1: start.p1 === current.p1 ? start.p1 : undefined,
    p2: start.p2 === current.p2 ? start.p2 : undefined,
  };
}

export interface IdentifiedAvatar { info: { digest?: string }; dispose(): void }

// The original current selection is borrowed, never disposed by this helper.
// Other avatars are accepted only if their bytes match exactly.
export async function resolveReplayAvatar<T extends IdentifiedAvatar>(
  wanted: ReplayAvatar,
  original: T | null,
  load: (digest: string) => Promise<T | null>,
  current: () => boolean,
): Promise<{ avatar: T | null; exact: boolean }> {
  if (!current()) return { avatar: null, exact: false };
  if (wanted === null) return { avatar: null, exact: true };
  if (!validDigest(wanted)) return { avatar: null, exact: false };
  if (original?.info.digest === wanted) return { avatar: original, exact: true };
  let loaded: T | null = null;
  try { loaded = await load(wanted); } catch { /* Missing local asset or failed download. */ }
  if (!loaded) return { avatar: null, exact: false };
  if (!current() || loaded.info.digest !== wanted) {
    loaded.dispose();
    return { avatar: null, exact: false };
  }
  return { avatar: loaded, exact: true };
}
