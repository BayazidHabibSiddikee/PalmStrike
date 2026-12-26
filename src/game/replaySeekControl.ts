/** Bind a range input without leaving it in drag mode after a canceled touch. */
export function bindReplaySeekControl(
  input: HTMLInputElement,
  onSeek: (seconds: number) => void,
  pointerTarget: EventTarget = window,
) {
  let pointerId: number | null = null;
  let lastInputValue: string | null = null;
  const down = (event: Event) => {
    const pointer = event as PointerEvent;
    if (pointer.isPrimary === false || pointer.button !== 0) return;
    pointerId = pointer.pointerId;
    lastInputValue = null;
  };
  const release = (event: Event) => {
    if ((event as PointerEvent).pointerId === pointerId) pointerId = null;
  };
  const blur = () => { pointerId = null; lastInputValue = null; };
  const inputChanged = () => {
    const value = Number(input.value);
    if (!Number.isFinite(value)) return;
    lastInputValue = input.value;
    onSeek(value);
  };
  const change = () => {
    pointerId = null;
    if (lastInputValue !== input.value) {
      const value = Number(input.value);
      if (Number.isFinite(value)) onSeek(value);
    }
    lastInputValue = null;
  };
  input.addEventListener('pointerdown', down);
  input.addEventListener('lostpointercapture', release);
  input.addEventListener('blur', blur);
  input.addEventListener('input', inputChanged);
  input.addEventListener('change', change);
  pointerTarget.addEventListener('pointerup', release);
  pointerTarget.addEventListener('pointercancel', release);
  pointerTarget.addEventListener('blur', blur);
  return {
    isSeeking: () => pointerId !== null,
    dispose: () => {
      input.removeEventListener('pointerdown', down);
      input.removeEventListener('lostpointercapture', release);
      input.removeEventListener('blur', blur);
      input.removeEventListener('input', inputChanged);
      input.removeEventListener('change', change);
      pointerTarget.removeEventListener('pointerup', release);
      pointerTarget.removeEventListener('pointercancel', release);
      pointerTarget.removeEventListener('blur', blur);
    },
  };
}
