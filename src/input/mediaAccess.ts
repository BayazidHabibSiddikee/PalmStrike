export type MediaKind = 'camera' | 'microphone';

export interface MediaAccessEnvironment {
  secure: boolean | undefined;
  available: boolean;
  policyAllows?: boolean;
}

/** Explain browser restrictions before requesting permission or loading tracking. */
export function mediaAccessIssue(kind: MediaKind, env: MediaAccessEnvironment): string | null {
  const name = kind === 'camera' ? 'Camera' : 'Microphone';
  if (env.secure === false) return name + ' access requires HTTPS or localhost. Open the secure game URL and retry.';
  if (env.policyAllows === false) {
    return name + ' access is blocked by this page’s permissions policy. Open the game directly or allow ' +
      kind + ' access in the host and embedding page.';
  }
  if (!env.available) return name + ' access is unavailable in this browser. Use a supported browser over HTTPS or localhost.';
  return null;
}

export function browserMediaAccessIssue(kind: MediaKind): string | null {
  const doc = typeof document === 'undefined' ? undefined : document as Document & {
    permissionsPolicy?: { allowsFeature(feature: string): boolean; features?(): string[] };
    featurePolicy?: { allowsFeature(feature: string): boolean; features?(): string[] };
  };
  const policy = doc?.permissionsPolicy ?? doc?.featurePolicy;
  // Some browsers expose the policy API without supporting these features.
  const policyAllows = policy && (!policy.features || policy.features().includes(kind))
    ? policy.allowsFeature(kind) : undefined;
  return mediaAccessIssue(kind, {
    secure: typeof isSecureContext === 'boolean' ? isSecureContext : undefined,
    available: typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function',
    policyAllows,
  });
}
