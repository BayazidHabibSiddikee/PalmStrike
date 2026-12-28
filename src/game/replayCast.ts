import { ORIGINAL_FIGHTERS } from '../originalFighterCatalog.ts';
import { ASSET_REHEARSAL } from '../vrmLibrary.ts';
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

export const BUNDLED_REPLAY_CAST: Readonly<Record<string, string>> = Object.freeze<Record<string, string>>(ASSET_REHEARSAL ? Object.fromEntries(ORIGINAL_FIGHTERS.map(m=>[m.sha256,m.url])) : {
  '11c6fa7dcd8d5b1d7a83e863ee5fb3b24336e1498f721ec37ac899162744212a': '/vrm/dress-style.vrm',
  '592e2946d8edb244fcc81529b0858025f712bdca21d28178136b9bf2ef0b8d24': '/vrm/long-hair.vrm',
  '84afcc2af4238570cd11bc3d1dbc26bf3c3e478aa48718d9e6bc2ad3d73d5897': '/vrm/retro-26.vrm',
  '9589c956013410361264d961e973243c903a82fff281cbb3879cf00dfa048c65': '/vrm/space-suit.vrm',
});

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
