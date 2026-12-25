/** Respect the operating system's reduced-motion preference for decorative camera effects. */
export function cameraEffects(reducedMotion: boolean, shake: number, zoom: number) {
  return {
    shake: reducedMotion ? 0 : Math.max(0, shake),
    zoom: reducedMotion ? 0 : Math.max(0, zoom),
    cinematicMotion: !reducedMotion,
  };
}
