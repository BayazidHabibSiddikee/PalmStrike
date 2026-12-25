/** Show a recoverable overlay while the browser rebuilds WebGL resources. */
export function installContextRecovery(
  canvas: HTMLCanvasElement,
  onLost: () => void,
  onRestored: () => void,
): () => void {
  let overlay: HTMLElement | null = null;
  const lost = (event: Event) => {
    event.preventDefault();
    if (overlay) return;
    onLost();
    overlay = document.createElement('div');
    overlay.className = 'ps-context-recovery';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-label', 'Graphics recovery');
    const message = document.createElement('p');
    message.textContent = 'Graphics were interrupted. Waiting for the browser to restore the arena.';
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = 'Reload game';
    reload.addEventListener('click', () => window.location.reload());
    overlay.addEventListener('keydown', event => event.stopPropagation());
    overlay.append(message, reload);
    document.body.append(overlay);
    reload.focus();
  };
  const restored = () => {
    overlay?.remove();
    overlay = null;
    onRestored();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  return () => {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    overlay?.remove();
    overlay = null;
  };
}
