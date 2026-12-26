const focusable = 'button, input, select, textarea, a[href], summary, [tabindex], [contenteditable="true"]';
const dialogs: HTMLElement[] = [];

/** Keep keyboard navigation inside the topmost visible dialog and restore its opener. */
export function containDialogFocus(dialog: HTMLElement, onClose: () => void): () => void {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const addedTabIndex = !dialog.hasAttribute('tabindex');
  if (addedTabIndex) dialog.tabIndex = -1;
  dialogs.push(dialog);
  const active = () => dialogs.at(-1) === dialog;
  const items = () => Array.from(dialog.querySelectorAll<HTMLElement>(focusable))
    .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') &&
      !element.closest('[inert]') && element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== 'hidden')
    .sort((a, b) => (a.tabIndex || Infinity) - (b.tabIndex || Infinity));
  const focusFirst = () => (items()[0] ?? dialog).focus({ preventScroll: true });
  const onKey = (event: KeyboardEvent) => {
    if (!active()) return;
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
      dialog.focus({ preventScroll: true });
    } else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };
  const onFocus = (event: FocusEvent) => {
    if (active() && event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('focusin', onFocus);
  focusFirst();
  return () => {
    const wasActive = active();
    const index = dialogs.lastIndexOf(dialog);
    if (index >= 0) dialogs.splice(index, 1);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocus);
    if (addedTabIndex) dialog.removeAttribute('tabindex');
    if (wasActive && opener?.isConnected && (!dialogs.length || dialogs.at(-1)?.contains(opener))) {
      opener.focus({ preventScroll: true });
    }
  };
}
