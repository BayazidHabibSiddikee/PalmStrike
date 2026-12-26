import { publicAssetUrl } from './game/publicAssetUrl.ts';
import { containDialogFocus } from './game/dialogFocus.ts';
import { CombatSnapshot } from './types.ts';
import { BUNDLED_VRM_MODELS } from './vrmLibrary.ts';

export interface VrmStudioCallbacks {
  onLoadVrm: (slot: 'p1' | 'p2', file: File, signal?: AbortSignal, onCommit?: () => void) => Promise<void>;
  onLoadVrmUrl: (slot: 'p1' | 'p2', url: string, signal?: AbortSignal, onCommit?: () => void) => Promise<void>;
  onToggleAutoAiVrm: (enabled: boolean) => void;
  onResetVrm: (slot: 'p1' | 'p2') => void;
  onExportVrm: (slot: 'p1' | 'p2') => Promise<void>;
  onVisibilityChange: (open: boolean) => void;
}

/**
 * Character Studio modal allowing players to import .vrm 0.x / 1.0 avatars
 * via file picker, drag-and-drop, URL, or bundled community VRM files, with
 * full skeletal retargeting for both the player and AI fighters.
 */
export class VrmStudioModal {
  private releaseFocus?: () => void;
  private readonly el: HTMLDivElement;
  private readonly callbacks: VrmStudioCallbacks;
  private open = false;
  private loadingSlot: 'p1' | 'p2' | null = null;
  private loadController: AbortController | null = null;
  private latestSnapshot: CombatSnapshot | null = null;
  private errorMsg = '';

  private p1NameEl!: HTMLDivElement;
  private p1MetaEl!: HTMLDivElement;
  private p1WarnEl!: HTMLDivElement;
  private p1ResetBtn!: HTMLButtonElement;
  private p1SlotEl!: HTMLDivElement;
  private p1UrlInput!: HTMLInputElement;

  private p2NameEl!: HTMLDivElement;
  private p2MetaEl!: HTMLDivElement;
  private p2WarnEl!: HTMLDivElement;
  private p2ResetBtn!: HTMLButtonElement;
  private p2SlotEl!: HTMLDivElement;
  private p2UrlInput!: HTMLInputElement;

  private autoAiToggle!: HTMLInputElement;
  private errEl!: HTMLDivElement;

  constructor(root: HTMLElement, callbacks: VrmStudioCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'ps-studio-overlay hidden';

    const buildModelButtons = (slot: 'p1' | 'p2') =>
      BUNDLED_VRM_MODELS.map((model) => `
        <button type="button" class="ps-vrm-preset-btn" data-slot="${slot}" data-vrm="${model.id}" aria-pressed="false" title="${model.name} · ${model.size} · by ${model.creator}">
          <span class="ps-vrm-preview" style="--vrm-accent:${model.accent}" aria-hidden="true">
            <img src="${publicAssetUrl('vrm-previews/' + model.id + '.webp')}" alt="" width="56" height="80" loading="lazy" decoding="async" />
          </span>
          <span class="ps-vrm-model-copy"><strong>${model.name}</strong><small>VRM 0.x · ${model.size} · ${model.creator}</small></span>
        </button>
      `).join('');

    this.el.innerHTML = `
      <div class="ps-studio-card" role="dialog" aria-modal="true" aria-label="VRM Character Studio">
        <div class="ps-studio-head">
          <div>
            <h2 class="ps-studio-title">VRM Character Studio</h2>
            <p class="ps-studio-sub">Powered by @pixiv/three-vrm VRMLoaderPlugin · Skeletal IK retargeting for Player &amp; AI fighters.</p>
          </div>
          <button class="ps-tut-close" id="ps-vrm-close">Close</button>
        </div>

        <label class="ps-vrm-toggle-row">
          <input type="checkbox" id="ps-vrm-auto-ai" />
          <div>
            <span class="ps-vrm-slot-lbl">Auto-assign included VRM rivals</span>
            <span class="ps-vrm-meta" style="display:block;">Loads one real VRM opponent for each arena. Models download when selected.</span>
          </div>
        </label>

        <div class="ps-studio-grid">
          <div class="ps-vrm-slot" id="ps-vrm-p1-slot">
            <span class="ps-vrm-slot-lbl">Player 1 &middot; Your Fighter</span>
            <div class="ps-vrm-slot-name" id="ps-vrm-p1-name">Built-in Martial Artist</div>
            <div class="ps-vrm-meta" id="ps-vrm-p1-meta">Choose an included VRM model or upload your own.</div>
            <div class="ps-vrm-warn hidden" id="ps-vrm-p1-warn"></div>

            <div class="ps-vrm-actions">
              <label class="ps-file-btn">
                Upload .VRM
                <input type="file" accept=".vrm" id="ps-vrm-p1-file" hidden />
              </label>
              <button class="ps-btn-secondary" id="ps-vrm-p1-export" type="button">Export saved VRM</button>
              <button class="ps-btn-secondary hidden" id="ps-vrm-p1-reset">Reset</button>
              <button class="ps-btn-secondary hidden" id="ps-vrm-p1-cancel" type="button">Cancel load</button>
            </div>

            <div class="ps-vrm-url-row">
              <input type="url" class="ps-vrm-url-input" id="ps-vrm-p1-url" placeholder="https://.../avatar.vrm" />
              <button class="ps-btn-secondary" id="ps-vrm-p1-url-btn">Load URL</button>
            </div>

            <span class="ps-vrm-slot-lbl" style="margin-top:2px;">Included fighters · downloaded on selection</span>
            <div class="ps-vrm-presets">
              ${buildModelButtons('p1')}
            </div>
          </div>

          <div class="ps-vrm-slot" id="ps-vrm-p2-slot">
            <span class="ps-vrm-slot-lbl">AI Fighter / P2 Slot</span>
            <div class="ps-vrm-slot-name" id="ps-vrm-p2-name">Arena Champion</div>
            <div class="ps-vrm-meta" id="ps-vrm-p2-meta">Choose a real VRM rival or use the arena default.</div>
            <div class="ps-vrm-warn hidden" id="ps-vrm-p2-warn"></div>

            <div class="ps-vrm-actions">
              <label class="ps-file-btn">
                Upload .VRM
                <input type="file" accept=".vrm" id="ps-vrm-p2-file" hidden />
              </label>
              <button class="ps-btn-secondary" id="ps-vrm-p2-export" type="button">Export saved VRM</button>
              <button class="ps-btn-secondary hidden" id="ps-vrm-p2-reset">Reset</button>
              <button class="ps-btn-secondary hidden" id="ps-vrm-p2-cancel" type="button">Cancel load</button>
            </div>

            <div class="ps-vrm-url-row">
              <input type="url" class="ps-vrm-url-input" id="ps-vrm-p2-url" placeholder="https://.../rival.vrm" />
              <button class="ps-btn-secondary" id="ps-vrm-p2-url-btn">Load URL</button>
            </div>

            <span class="ps-vrm-slot-lbl" style="margin-top:2px;">Included rivals · downloaded on selection</span>
            <div class="ps-vrm-presets">
              ${buildModelButtons('p2')}
            </div>
          </div>
        </div>

        <div class="ps-studio-err hidden" id="ps-vrm-err"></div>
        <p class="ps-vrm-meta" id="ps-vrm-export-status" role="status"></p>
        <p class="ps-vrm-meta">Export saved VRM downloads the custom model stored for that slot. To restore it on another device, upload the downloaded file.</p>
        <p class="ps-studio-note">
          Drop any <strong>.vrm</strong> file onto either card (saved locally on your device via IndexedDB). VRM 0.x &amp; 1.0 humanoid bones are retargeted with 2-bone arm IK, finger clench, spring bones, look-at gaze, facial expressions, and Game Pack weapons (Katanas, Gauntlets, Focus Orbs).
        </p>
      </div>
    `;
    root.appendChild(this.el);

    this.p1NameEl = this.el.querySelector('#ps-vrm-p1-name')!;
    this.p1MetaEl = this.el.querySelector('#ps-vrm-p1-meta')!;
    this.p1WarnEl = this.el.querySelector('#ps-vrm-p1-warn')!;
    this.p1ResetBtn = this.el.querySelector('#ps-vrm-p1-reset')!;
    this.p1SlotEl = this.el.querySelector('#ps-vrm-p1-slot')!;
    this.p1UrlInput = this.el.querySelector('#ps-vrm-p1-url')!;

    this.p2NameEl = this.el.querySelector('#ps-vrm-p2-name')!;
    this.p2MetaEl = this.el.querySelector('#ps-vrm-p2-meta')!;
    this.p2WarnEl = this.el.querySelector('#ps-vrm-p2-warn')!;
    this.p2ResetBtn = this.el.querySelector('#ps-vrm-p2-reset')!;
    this.p2SlotEl = this.el.querySelector('#ps-vrm-p2-slot')!;
    this.p2UrlInput = this.el.querySelector('#ps-vrm-p2-url')!;

    this.autoAiToggle = this.el.querySelector('#ps-vrm-auto-ai')!;
    this.errEl = this.el.querySelector('#ps-vrm-err')!;

    this.el.querySelector('#ps-vrm-close')!.addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });

    this.autoAiToggle.addEventListener('change', () => {
      this.callbacks.onToggleAutoAiVrm(this.autoAiToggle.checked);
    });

    const runLoad = async (slot: 'p1' | 'p2', task: (signal: AbortSignal, onCommit: () => void) => Promise<void>) => {
      if (this.loadingSlot) return;
      const controller = this.loadController = new AbortController();
      this.loadingSlot = slot;
      this.errorMsg = '';
      this.errEl.classList.add('hidden');
      this.updateLoadingText(slot);
      this.setModelActionsDisabled(true);
      try {
        await task(controller.signal, () => {
          if (this.loadController === controller) this.el.querySelector(`#ps-vrm-${slot}-cancel`)!.classList.add('hidden');
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        this.errorMsg = err instanceof Error ? err.message : 'Failed to load VRM file.';
        this.errEl.textContent = this.errorMsg;
        this.errEl.classList.remove('hidden');
      } finally {
        if (this.loadController === controller) {
          this.loadController = null;
          this.loadingSlot = null;
          this.setModelActionsDisabled(false);
          if (this.latestSnapshot) this.render(this.latestSnapshot);
        }
      }
    };

    const wireFileAndDrop = (
      selector: string,
      slotEl: HTMLDivElement,
      slot: 'p1' | 'p2',
    ) => {
      const input = this.el.querySelector<HTMLInputElement>(selector)!;
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        await runLoad(slot, (signal, commit) => this.callbacks.onLoadVrm(slot, file, signal, commit));
      });

      slotEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        slotEl.classList.add('drag-over');
      });
      slotEl.addEventListener('dragleave', () => {
        slotEl.classList.remove('drag-over');
      });
      slotEl.addEventListener('drop', (e) => {
        e.preventDefault();
        slotEl.classList.remove('drag-over');
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        void runLoad(slot, (signal, commit) => this.callbacks.onLoadVrm(slot, file, signal, commit));
      });
    };

    wireFileAndDrop('#ps-vrm-p1-file', this.p1SlotEl, 'p1');
    wireFileAndDrop('#ps-vrm-p2-file', this.p2SlotEl, 'p2');

    this.el.querySelector('#ps-vrm-p1-url-btn')!.addEventListener('click', () => {
      const url = this.p1UrlInput.value.trim();
      void runLoad('p1', (signal, commit) => this.callbacks.onLoadVrmUrl('p1', url, signal, commit));
    });
    this.el.querySelector('#ps-vrm-p2-url-btn')!.addEventListener('click', () => {
      const url = this.p2UrlInput.value.trim();
      void runLoad('p2', (signal, commit) => this.callbacks.onLoadVrmUrl('p2', url, signal, commit));
    });

    this.el.querySelectorAll<HTMLButtonElement>('.ps-vrm-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.slot as 'p1' | 'p2';
        const model = BUNDLED_VRM_MODELS.find((entry) => entry.id === btn.dataset.vrm);
        if (!model) return;
        const url = new URL(publicAssetUrl(model.url), window.location.origin).toString();
        void runLoad(slot, (signal, commit) => this.callbacks.onLoadVrmUrl(slot, url, signal, commit));
      });
    });

    for (const slot of ['p1', 'p2'] as const) {
      this.el.querySelector(`#ps-vrm-${slot}-export`)!.addEventListener('click', async () => {
        const status = this.el.querySelector<HTMLElement>('#ps-vrm-export-status')!;
        status.textContent = 'Reading saved VRM…';
        try {
          await this.callbacks.onExportVrm(slot);
          status.textContent = 'Saved VRM download started. Keep it with your progress backup.';
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : 'Could not export the saved VRM.';
        }
      });
      this.el.querySelector(`#ps-vrm-${slot}-cancel`)!.addEventListener('click', () => this.cancelLoad());
    }
    this.p1ResetBtn.addEventListener('click', () => { if (this.loadingSlot === 'p1') this.cancelLoad(); this.callbacks.onResetVrm('p1'); });
    this.p2ResetBtn.addEventListener('click', () => { if (this.loadingSlot === 'p2') this.cancelLoad(); this.callbacks.onResetVrm('p2'); });
  }

  private cancelLoad(): void {
    this.loadController?.abort();
    this.loadController = null;
    this.loadingSlot = null;
    this.setModelActionsDisabled(false);
    if (this.latestSnapshot) this.render(this.latestSnapshot);
  }

  private updateLoadingText(slot: 'p1' | 'p2'): void {
    if (slot === 'p1') this.p1NameEl.textContent = 'Downloading and loading VRM…';
    else this.p2NameEl.textContent = 'Downloading and loading VRM…';
  }

  private setModelActionsDisabled(disabled: boolean): void {
    for (const slot of ['p1', 'p2'] as const) {
      this.el.querySelector(`#ps-vrm-${slot}-cancel`)!.classList.toggle('hidden', this.loadingSlot !== slot);
    }
    this.el
      .querySelectorAll<HTMLButtonElement>(
        '.ps-vrm-preset-btn, .ps-vrm-url-row button',
      )
      .forEach((button) => {
        button.disabled = disabled;
      });
  }

  public isOpen(): boolean {
    return this.open;
  }

  public show(): void {
    if (this.open) return;
    this.open = true;
    this.el.classList.remove('hidden');
    this.releaseFocus = containDialogFocus(
      this.el.querySelector<HTMLElement>('[role="dialog"]')!,
      () => this.close(),
    );
    this.callbacks.onVisibilityChange(true);
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
    this.el.classList.add('hidden');
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.callbacks.onVisibilityChange(false);
  }

  public render(snap: CombatSnapshot): void {
    this.latestSnapshot = snap;
    if (!this.open) return;
    this.autoAiToggle.checked = snap.vrmAutoAi;
    this.el.querySelectorAll<HTMLButtonElement>('.ps-vrm-preset-btn').forEach(button => {
      const selected = button.dataset.vrm === (button.dataset.slot === 'p1' ? snap.vrmP1ModelId : snap.vrmP2ModelId);
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('selected', selected);
    });

    const p1Custom = !!snap.vrmP1Name;
    this.p1NameEl.textContent =
      this.loadingSlot === 'p1' ? 'Downloading and loading VRM…' : snap.vrmP1Name || 'Built-in Martial Artist';
    this.p1MetaEl.textContent = snap.vrmP1Meta || 'Choose an included VRM model or upload your own.';
    this.p1WarnEl.textContent = snap.vrmP1Warning;
    this.p1WarnEl.classList.toggle('hidden', !snap.vrmP1Warning);
    this.p1ResetBtn.classList.toggle('hidden', !p1Custom);

    const p2Custom = !!snap.vrmP2Name;
    this.p2NameEl.textContent =
      this.loadingSlot === 'p2' ? 'Downloading and loading VRM…' : snap.vrmP2Name || 'Arena Champion';
    this.p2MetaEl.textContent = snap.vrmP2Meta || 'Choose a real VRM rival or use the arena default.';
    this.p2WarnEl.textContent = snap.vrmP2Warning;
    this.p2WarnEl.classList.toggle('hidden', !snap.vrmP2Warning);
    this.p2ResetBtn.classList.toggle('hidden', !p2Custom);
  }

  public dispose(): void {
    this.loadController?.abort();
    this.loadController = null;
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.el.remove();
  }
}
