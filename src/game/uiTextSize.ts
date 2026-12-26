export type UiTextSize = 'standard' | 'large';
const KEY = 'palmstrike_ui_text_size_v1';

export function readUiTextSize(): UiTextSize {
  try { return localStorage.getItem(KEY) === 'large' ? 'large' : 'standard'; }
  catch { return 'standard'; }
}

export function saveUiTextSize(size: UiTextSize): void {
  try { localStorage.setItem(KEY, size); } catch { /* The current session still applies the size. */ }
}

export function applyUiTextSize(size: UiTextSize): void {
  document.documentElement.dataset.uiTextSize = size;
}
