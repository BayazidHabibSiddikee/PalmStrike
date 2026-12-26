/** Optional exclusions emitted by the release staging script. */
let exclusions: Promise<ReadonlySet<string>> | undefined;

export function releaseAssetAvailable(path: string): Promise<boolean> {
  exclusions ??= fetch('/release-availability.json')
    .then(async response => {
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return new Set<string>();
      const data: unknown = await response.json();
      const excluded = (data as { excluded?: unknown } | null)?.excluded;
      return new Set(Array.isArray(excluded) ? excluded.filter((entry): entry is string => typeof entry === 'string') : []);
    })
    // Ordinary development and full builds do not have a staging manifest.
    .catch(() => new Set<string>());
  return exclusions.then(files => !files.has(path.replace(/^\/+/, '')));
}
