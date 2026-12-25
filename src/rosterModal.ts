import { containDialogFocus } from './game/dialogFocus.ts';
import { STYLE_GUIDES } from './input/handIntent.ts';
import {
  DEFAULT_FIGHTER_PROFILE,
  GI_COLOR_PRESETS,
  MAX_STAT_POINTS,
  STAT_POINT_BUDGET,
  STYLE_ORDER,
  STYLES,
  WRAP_COLOR_PRESETS,
} from './constants.ts';
import {
  CombatSnapshot,
  FighterProfile,
  FighterStatAlloc,
  FighterStyleId,
} from './types.ts';

export interface RosterModalCallbacks {
  onSelectStyle: (styleId: FighterStyleId) => void;
  onUpdateProfile: (profile: FighterProfile) => void;
  onOpenVrmStudio: () => void;
  onEnterArena: () => void;
  onVisibilityChange: (open: boolean) => void;
}

function hexToCss(hex: number): string {
  return `#${Math.max(0, Math.min(0xffffff, Math.floor(hex)))
    .toString(16)
    .padStart(6, '0')}`;
}

function cssToHex(css: string, fallback: number): number {
  const clean = css.replace('#', '').trim();
  const parsed = parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export class FighterRosterModal {
  private releaseFocus?: () => void;
  private readonly el: HTMLDivElement;
  private readonly callbacks: RosterModalCallbacks;
  private open = false;
  private snapCache: CombatSnapshot | null = null;

  private nameInput!: HTMLInputElement;
  private styleGridEl!: HTMLDivElement;
  private giSwatchesEl!: HTMLDivElement;
  private wrapSwatchesEl!: HTMLDivElement;
  private giPickerEl!: HTMLInputElement;
  private wrapPickerEl!: HTMLInputElement;
  private budgetBadgeEl!: HTMLSpanElement;
  private statListEl!: HTMLDivElement;
  private vrmNoteEl!: HTMLSpanElement;

  constructor(root: HTMLElement, callbacks: RosterModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'ps-studio-overlay hidden';
    this.el.innerHTML = `
      <div class="ps-roster-card" role="dialog" aria-modal="true" aria-label="Fighter Roster and Customization">
        <div class="ps-studio-head">
          <div>
            <h2 class="ps-studio-title">Fighter Roster &amp; Loadout</h2>
            <p class="ps-studio-sub">Customize your fighting style, gi &amp; hand wraps, and combat stat allocation before stepping into the ring.</p>
          </div>
          <button class="ps-tut-close" id="ps-ros-close">Close</button>
        </div>

        <div class="ps-roster-grid">
          <div class="ps-roster-col">
            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Fighter Identity</span>
                <span class="ps-vrm-meta" id="ps-ros-vrm-note">Built-in 3D Martial Rig</span>
              </div>
              <div class="ps-net-input-row" style="margin-bottom:0;">
                <input class="ps-net-name-input" id="ps-ros-name" maxlength="18" placeholder="Fighter Name" />
                <button class="ps-btn-secondary" id="ps-ros-vrm-btn" style="padding:7px 11px;font-size:10px;">VRM Avatar</button>
              </div>
            </div>

            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Martial Style Roster</span>
                <span class="ps-vrm-meta">Hand gestures and signature moves</span>
              </div>
              <div class="ps-ros-style-grid" id="ps-ros-styles"></div>
            </div>
          </div>

          <div class="ps-roster-col">
            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Gi Color</span>
                <label class="ps-ros-picker-lbl">
                  <span>Custom</span>
                  <input type="color" id="ps-ros-gi-picker" value="#eee6d4" />
                </label>
              </div>
              <div class="ps-swatch-row" id="ps-ros-gi-swatches"></div>
            </div>

            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Hand Wraps &amp; Trim</span>
                <label class="ps-ros-picker-lbl">
                  <span>Custom</span>
                  <input type="color" id="ps-ros-wrap-picker" value="#c9352b" />
                </label>
              </div>
              <div class="ps-swatch-row" id="ps-ros-wrap-swatches"></div>
            </div>

            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Combat Attributes</span>
                <span class="ps-ros-budget" id="ps-ros-budget">0 / ${STAT_POINT_BUDGET} PTS LEFT</span>
              </div>
              <div class="ps-stat-alloc-list" id="ps-ros-stats"></div>
            </div>
          </div>
        </div>

        <div class="ps-settings-footer" style="margin-top:4px;">
          <div class="ps-settings-group">
            <button class="ps-btn-secondary" id="ps-ros-reset" style="padding:8px 14px;font-size:11px;">Reset Loadout</button>
          </div>
          <div class="ps-settings-group">
            <button class="ps-btn-secondary" id="ps-ros-save" style="padding:8px 16px;font-size:11px;">Save</button>
            <button class="ps-btn-primary" id="ps-ros-enter" style="padding:9px 20px;font-size:12px;">Enter Arena</button>
          </div>
        </div>
      </div>
    `;
    root.appendChild(this.el);

    this.nameInput = this.el.querySelector('#ps-ros-name')!;
    this.styleGridEl = this.el.querySelector('#ps-ros-styles')!;
    this.giSwatchesEl = this.el.querySelector('#ps-ros-gi-swatches')!;
    this.wrapSwatchesEl = this.el.querySelector('#ps-ros-wrap-swatches')!;
    this.giPickerEl = this.el.querySelector('#ps-ros-gi-picker')!;
    this.wrapPickerEl = this.el.querySelector('#ps-ros-wrap-picker')!;
    this.budgetBadgeEl = this.el.querySelector('#ps-ros-budget')!;
    this.statListEl = this.el.querySelector('#ps-ros-stats')!;
    this.vrmNoteEl = this.el.querySelector('#ps-ros-vrm-note')!;

    this.el.querySelector('#ps-ros-close')!.addEventListener('click', () => this.close());
    this.el.querySelector('#ps-ros-save')!.addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });

    this.nameInput.addEventListener('input', () => {
      const prof = this.currentProfile();
      this.callbacks.onUpdateProfile({
        ...prof,
        name: this.nameInput.value.slice(0, 18) || 'Challenger',
      });
    });

    this.giPickerEl.addEventListener('input', () => {
      const prof = this.currentProfile();
      this.callbacks.onUpdateProfile({
        ...prof,
        giColor: cssToHex(this.giPickerEl.value, prof.giColor),
      });
    });

    this.wrapPickerEl.addEventListener('input', () => {
      const prof = this.currentProfile();
      this.callbacks.onUpdateProfile({
        ...prof,
        wrapColor: cssToHex(this.wrapPickerEl.value, prof.wrapColor),
      });
    });

    this.el.querySelector('#ps-ros-vrm-btn')!.addEventListener('click', () => {
      this.close();
      this.callbacks.onOpenVrmStudio();
    });

    this.el.querySelector('#ps-ros-reset')!.addEventListener('click', () => {
      this.callbacks.onUpdateProfile({
        name: DEFAULT_FIGHTER_PROFILE.name,
        giColor: DEFAULT_FIGHTER_PROFILE.giColor,
        wrapColor: DEFAULT_FIGHTER_PROFILE.wrapColor,
        stats: { ...DEFAULT_FIGHTER_PROFILE.stats },
      });
    });

    this.el.querySelector('#ps-ros-enter')!.addEventListener('click', () => {
      this.close();
      this.callbacks.onEnterArena();
    });
  }

  private currentProfile(): FighterProfile {
    const p = this.snapCache?.save.fighterProfile ?? DEFAULT_FIGHTER_PROFILE;
    return {
      name: p.name,
      giColor: p.giColor,
      wrapColor: p.wrapColor,
      stats: { ...p.stats },
    };
  }

  public isOpen(): boolean {
    return this.open;
  }

  public show(snap?: CombatSnapshot | null): void {
    if (snap) this.snapCache = snap;
    if (this.open) return;
    this.open = true;
    this.el.classList.remove('hidden');
    this.releaseFocus = containDialogFocus(
      this.el.querySelector<HTMLElement>('[role="dialog"]')!,
      () => this.close(),
    );
    this.callbacks.onVisibilityChange(true);
    if (this.snapCache) this.render(this.snapCache);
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
    this.snapCache = snap;
    if (!this.open) return;

    const prof = snap.save.fighterProfile;
    if (document.activeElement !== this.nameInput && this.nameInput.value !== prof.name) {
      this.nameInput.value = prof.name;
    }
    this.vrmNoteEl.textContent = snap.vrmP1Name
      ? `VRM: ${snap.vrmP1Name}`
      : 'Built-in 3D Martial Rig';

    const giCss = hexToCss(prof.giColor);
    const wrapCss = hexToCss(prof.wrapColor);
    if (this.giPickerEl.value.toLowerCase() !== giCss) this.giPickerEl.value = giCss;
    if (this.wrapPickerEl.value.toLowerCase() !== wrapCss) this.wrapPickerEl.value = wrapCss;

    // Style cards
    this.styleGridEl.innerHTML = '';
    for (const sId of STYLE_ORDER) {
      const cfg = STYLES[sId];
      const unlocked = snap.save.unlockedStyles.includes(sId);
      const selected = snap.styleId === sId;
      const card = document.createElement('button');
      card.className = `ps-ros-style-card${selected ? ' selected' : ''}`;
      card.disabled = !unlocked;
      card.innerHTML = `
        <div class="ps-ros-style-top">
          <span class="ps-ros-style-name">${cfg.name}</span>
          <span class="ps-ros-style-fin">${unlocked ? cfg.finisherName : `${cfg.unlockWins} Win${cfg.unlockWins === 1 ? '' : 's'}`}</span>
        </div>
        <div class="ps-ros-style-meta">
          ${STYLE_GUIDES[sId]}<br>
          DMG ${Math.round(cfg.damageMult * 100)}% &middot; SPD ${Math.round(cfg.speedMult * 100)}% &middot; GRD ${Math.round(cfg.guardReduction * 100)}%
        </div>
      `;
      card.addEventListener('click', () => {
        if (unlocked) this.callbacks.onSelectStyle(sId);
      });
      this.styleGridEl.appendChild(card);
    }

    // Gi swatches
    this.giSwatchesEl.innerHTML = '';
    for (const sw of GI_COLOR_PRESETS) {
      const btn = document.createElement('button');
      btn.className = `ps-swatch${prof.giColor === sw.hex ? ' selected' : ''}`;
      btn.title = sw.name;
      btn.style.backgroundColor = hexToCss(sw.hex);
      btn.addEventListener('click', () => {
        const cur = this.currentProfile();
        this.callbacks.onUpdateProfile({ ...cur, giColor: sw.hex });
      });
      this.giSwatchesEl.appendChild(btn);
    }

    // Wrap swatches
    this.wrapSwatchesEl.innerHTML = '';
    for (const sw of WRAP_COLOR_PRESETS) {
      const btn = document.createElement('button');
      btn.className = `ps-swatch${prof.wrapColor === sw.hex ? ' selected' : ''}`;
      btn.title = sw.name;
      btn.style.backgroundColor = hexToCss(sw.hex);
      btn.addEventListener('click', () => {
        const cur = this.currentProfile();
        this.callbacks.onUpdateProfile({ ...cur, wrapColor: sw.hex });
      });
      this.wrapSwatchesEl.appendChild(btn);
    }

    // Combat stats
    const used = prof.stats.power + prof.stats.speed + prof.stats.guard + prof.stats.chi;
    const remaining = Math.max(0, STAT_POINT_BUDGET - used);
    this.budgetBadgeEl.textContent = `${remaining} / ${STAT_POINT_BUDGET} PTS LEFT`;
    this.budgetBadgeEl.classList.toggle('full', remaining === 0);

    const defs: Array<{
      key: keyof FighterStatAlloc;
      label: string;
      bonus: string;
    }> = [
      { key: 'power', label: 'Strike Power', bonus: `+${prof.stats.power * 5}% DMG` },
      { key: 'speed', label: 'Attack Speed', bonus: `+${prof.stats.speed * 4}% SPD` },
      { key: 'guard', label: 'Guard Armor', bonus: `+${prof.stats.guard * 5}% DEF` },
      { key: 'chi', label: 'Chi Focus', bonus: `+${prof.stats.chi * 6}% CHI` },
    ];

    this.statListEl.innerHTML = '';
    for (const def of defs) {
      const val = prof.stats[def.key];
      const row = document.createElement('div');
      row.className = 'ps-stat-alloc-row';

      let pips = '';
      for (let i = 0; i < MAX_STAT_POINTS; i++) {
        pips += `<span class="ps-stat-pip${i < val ? ' filled' : ''}"></span>`;
      }

      row.innerHTML = `
        <div class="ps-stat-alloc-info">
          <span class="ps-stat-alloc-name">${def.label}</span>
          <span class="ps-stat-alloc-bonus">${def.bonus}</span>
        </div>
        <div class="ps-stat-alloc-ctrl">
          <button class="ps-stat-step-btn" data-dir="-1" ${val <= 0 ? 'disabled' : ''}>-</button>
          <div class="ps-stat-pips">${pips}</div>
          <button class="ps-stat-step-btn" data-dir="1" ${val >= MAX_STAT_POINTS || remaining <= 0 ? 'disabled' : ''}>+</button>
        </div>
      `;

      const [minusBtn, plusBtn] = row.querySelectorAll<HTMLButtonElement>('.ps-stat-step-btn');
      minusBtn.addEventListener('click', () => {
        const cur = this.currentProfile();
        if (cur.stats[def.key] <= 0) return;
        cur.stats[def.key] -= 1;
        this.callbacks.onUpdateProfile(cur);
      });
      plusBtn.addEventListener('click', () => {
        const cur = this.currentProfile();
        const total = cur.stats.power + cur.stats.speed + cur.stats.guard + cur.stats.chi;
        if (cur.stats[def.key] >= MAX_STAT_POINTS || total >= STAT_POINT_BUDGET) return;
        cur.stats[def.key] += 1;
        this.callbacks.onUpdateProfile(cur);
      });

      this.statListEl.appendChild(row);
    }
  }

  public dispose(): void {
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.el.remove();
  }
}
