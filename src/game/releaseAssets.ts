import { publicAssetUrl } from './publicAssetUrl.ts';

/** Optional exclusions emitted by the release staging script. */
export class ReleaseAssetExcludedError extends Error {
  constructor(path: string) {
    super('Asset is excluded from this release: ' + path);
    this.name = 'ReleaseAssetExcludedError';
  }
}

export function createReleaseAssetLookup(request: typeof fetch, timeoutMs = 3000) {
  let exclusions: Promise<ReadonlySet<string> | null> | undefined;
  const readExclusions = async (): Promise<ReadonlySet<string> | null> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<null>(resolve => {
      timer = setTimeout(() => {
        resolve(null);
        controller.abort();
      }, timeoutMs);
    });
    const read = async (): Promise<ReadonlySet<string> | null> => {
      const response = await request(publicAssetUrl('release-availability.json'), { signal: controller.signal });
      // Full builds have no staging manifest. Some development servers serve
      // the application HTML for missing paths.
      if (response.status === 404) return new Set();
      if (!response.ok) return null;
      if (response.headers.get('content-type')?.includes('text/html')) return new Set();
      if (!response.headers.get('content-type')?.includes('application/json')) return null;
      const data: unknown = await response.json();
      const excluded = (data as { excluded?: unknown } | null)?.excluded;
      if (!Array.isArray(excluded) || !excluded.every(entry => typeof entry === 'string')) return null;
      return new Set(excluded);
    };
    try {
      return await Promise.race([read().catch(() => null), deadline]);
    } finally {
      clearTimeout(timer);
    }
  };
  const status = async (path: string): Promise<'available' | 'excluded' | 'unknown'> => {
    if (!exclusions) {
      const pending = readExclusions();
      exclusions = pending;
      // Transient failures should suppress optional loads and allow a retry.
      void pending.then(files => {
        if (!files && exclusions === pending) exclusions = undefined;
      });
    }
    const files = await exclusions;
    if (files === null) return 'unknown';
    return files.has(path.replace(/^\/+/, '')) ? 'excluded' : 'available';
  };
  return Object.assign(async (path: string): Promise<boolean> => await status(path) === 'available', { status });
}

export const releaseAssetAvailable = createReleaseAssetLookup((...args) => fetch(...args));
