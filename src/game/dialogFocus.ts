const focusable = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Keep keyboard navigation inside a visible dialog and restore its opener. */
export function containDialogFocus(dialog: HTMLElement, onClose: () => void): () => void {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const items = () => Array.from(dialog.querySelectorAll<HTMLElement>(focusable))
    .filter(element => element.getClientRects().length > 0 && element.tabIndex >= 0);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const candidates = items();
    const first = candidates[0];
    const last = candidates[candidates.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };
  dialog.addEventListener('keydown', onKey);
  items()[0]?.focus();
  return () => {
    dialog.removeEventListener('keydown', onKey);
    if (opener?.isConnected) opener.focus();
  };
}
