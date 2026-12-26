import { exportSaveBackup, parseSaveBackup, restoreSave } from '../storage.ts';
import type { SaveData } from '../types.ts';

/** Local backup controls. Restores require a separate confirmation at the title screen. */
export function bindSaveBackupControls(root: HTMLElement, getSave: () => SaveData | null, canRestore: () => boolean) {
  const exportButton = root.querySelector<HTMLButtonElement>('#ps-save-export')!;
  const fileInput = root.querySelector<HTMLInputElement>('#ps-save-import')!;
  const confirm = root.querySelector<HTMLButtonElement>('#ps-save-confirm')!;
  const cancel = root.querySelector<HTMLButtonElement>('#ps-save-cancel')!;
  const status = root.querySelector<HTMLElement>('#ps-save-backup-status')!;
  let staged: SaveData | null = null;
  let generation = 0;
  const reset = () => {
    generation++;
    staged = null;
    fileInput.value = '';
    confirm.hidden = cancel.hidden = true;
    status.textContent = 'Backups include progress and settings. Export custom models separately in VRM Studio. Replays are stored separately.';
  };
  exportButton.addEventListener('click', () => {
    const save = getSave();
    if (!save) return;
    const url = URL.createObjectURL(new Blob([exportSaveBackup(save)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'palmstrike-progress.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'Backup downloaded.';
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    reset();
    if (!file) return;
    const current = generation;
    if (!canRestore()) { status.textContent = 'Return to the title screen before restoring.'; return; }
    if (file.size > 1_000_000) { status.textContent = 'Backup is too large.'; return; }
    try {
      const save = parseSaveBackup(await file.text());
      if (current !== generation) return;
      staged = save;
      confirm.hidden = cancel.hidden = false;
      status.textContent = `Backup has ${save.wins} wins and a best score of ${save.highScore}. Restoring replaces current progress and reloads the game.`;
    } catch (error) {
      if (current === generation) status.textContent = error instanceof Error ? error.message : 'Could not read backup.';
    }
  });
  cancel.addEventListener('click', reset);
  confirm.addEventListener('click', () => {
    if (!staged) return;
    if (!canRestore()) { reset(); status.textContent = 'Return to the title screen before restoring.'; return; }
    if (!restoreSave(staged)) { status.textContent = 'Restore failed. Current progress was not replaced. Check browser storage.'; return; }
    window.location.reload();
  });
  reset();
  return reset;
}
