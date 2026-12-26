/// <reference types="vite/client" />

/** Resolve an application-owned public asset under the configured deployment path. */
export function publicAssetUrl(path: string, base = typeof import.meta.env === 'object' ? import.meta.env.BASE_URL : '/'): string {
  return base.replace(/\/?$/, '/') + path.replace(/^\/+/, '');
}
