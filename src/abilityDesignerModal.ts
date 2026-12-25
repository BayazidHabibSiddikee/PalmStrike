import { containDialogFocus } from './game/dialogFocus.ts';
import { getDefaultCustomAbilities } from './storage.ts';
import {
  CombatSnapshot,
  CustomAbilityArchetype,
  CustomAbilityDef,
  MoveType,
} from './types.ts';

export interface AbilityDesignerCallbacks {
  onUpdateAbilities: (abilities: CustomAbilityDef[]) => void;
  onTestInTraining: () => void;
  onVisibilityChange: (open: boolean) => void;
}

const MOVE_PALETTE: Array<{ move: MoveType; label: string; key: string }> = [
  { move: MoveType.LEFT_PUNCH, label: 'Jab', key: 'J' },
  { move: MoveType.RIGHT_PUNCH, label: 'Cross', key: 'K' },
  { move: MoveType.HEAVY_STRIKE, label: 'Heavy', key: 'H' },
  { move: MoveType.DODGE_LEFT, label: 'Slip L', key: 'Q' },
  { move: MoveType.DODGE_RIGHT, label: 'Slip R', key: 'E' },
  { move: MoveType.BLOCK, label: 'Block', key: 'L' },
  { move: MoveType.STRONG_GUARD, label: 'Guard', key: 'G' },
];

const ARCHETYPE_OPTIONS: Array<{
  id: CustomAbilityArchetype;
  name: string;
  desc: string;
}> = [
  {
    id: 'meteor_slam',
    name: 'Meteor Slam',
    desc: 'Heavy ground-shaking shockwave (24 DMG + ring).',
  },
  {
    id: 'arcane_volley',
    name: 'Arcane Volley',
    desc: 'Launches 3 homing mystic orbs (3x10 DMG).',
  },
  {
    id: 'chi_vampire',
    name: 'Chi Vampire',
    desc: 'Deals 17 DMG, heals +16 HP & gains +22 Chi.',
  },
  {
    id: 'armor_shatter',
    name: 'Armor Shatter',
    desc: 'Crushes guard + stuns & opens Counter Crit (18 DMG).',
  },
];

const AURA_COLORS: Array<{ hex: number; name: string }> = [
  { hex: 0xff6e4a, name: 'Ember' },
  { hex: 0xf7dc9b, name: 'Gold' },
  { hex: 0xc084fc, name: 'Arcane' },
  { hex: 0x80d8ff, name: 'Blade' },
  { hex: 0x38d9a9, name: 'Jade' },
];

function moveShortLabel(move: MoveType): string {
  return MOVE_PALETTE.find((m) => m.move === move)?.label ?? move;
}

function hexCss(hex: number): string {
  return `#${Math.max(0, Math.min(0xffffff, hex)).toString(16).padStart(6, '0')}`;
}

export class AbilityDesignerModal {
  private releaseFocus?: () => void;
  private readonly el: HTMLDivElement;
  private readonly callbacks: AbilityDesignerCallbacks;
  private open = false;
  private abilities: CustomAbilityDef[] = [];
  private selectedId = '';

  private listEl!: HTMLDivElement;
  private newBtnEl!: HTMLButtonElement;
  private nameInput!: HTMLInputElement;
  private seqChipsEl!: HTMLDivElement;
  private moveGridEl!: HTMLDivElement;
  private archetypeGridEl!: HTMLDivElement;
  private colorRowEl!: HTMLDivElement;
  private saveBtnEl!: HTMLButtonElement;
  private statusEl!: HTMLSpanElement;

  private draftId = '';
  private draftName = 'Dragon Fang';
  private draftSequence: MoveType[] = [
    MoveType.LEFT_PUNCH,
    MoveType.RIGHT_PUNCH,
    MoveType.HEAVY_STRIKE,
  ];
  private draftArchetype: CustomAbilityArchetype = 'meteor_slam';
  private draftColorHex = 0xff6e4a;
  private draftEnabled = true;

  constructor(root: HTMLElement, callbacks: AbilityDesignerCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'ps-studio-overlay hidden';
    this.el.innerHTML = `
      <div class="ps-ability-card" role="dialog" aria-modal="true" aria-label="Custom Gesture Ability Designer">
        <div class="ps-studio-head">
          <div>
            <h2 class="ps-studio-title">Gesture Ability Designer</h2>
            <p class="ps-studio-sub">Chain 2–4 webcam or keyboard moves within 2.6s to unleash custom signature techniques.</p>
          </div>
          <button class="ps-tut-close" id="ps-ab-close">Close</button>
        </div>

        <div class="ps-ability-grid">
          <div class="ps-ability-col">
            <div class="ps-ros-label-row">
              <span class="ps-vrm-slot-lbl">Saved Techniques</span>
              <button class="ps-btn-secondary" id="ps-ab-new" style="padding:5px 10px;font-size:10px;">+ New</button>
            </div>
            <div class="ps-ability-list" id="ps-ab-list"></div>
            <button class="ps-btn-secondary" id="ps-ab-reset" style="padding:7px 11px;font-size:10px;align-self:flex-start;">Restore Defaults</button>
          </div>

          <div class="ps-ability-col ps-ability-editor">
            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Ability Name</span>
                <span class="ps-vrm-meta" id="ps-ab-status">Ready</span>
              </div>
              <input class="ps-net-name-input" id="ps-ab-name" maxlength="22" placeholder="Technique Name" />
            </div>

            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Gesture Sequence (2–4 Moves)</span>
                <button class="ps-btn-secondary" id="ps-ab-clear-seq" style="padding:4px 9px;font-size:9px;">Clear</button>
              </div>
              <div class="ps-ab-seq-box" id="ps-ab-seq"></div>
              <div class="ps-ab-move-grid" id="ps-ab-moves"></div>
            </div>

            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Effect Archetype</span>
              </div>
              <div class="ps-ab-arch-grid" id="ps-ab-archs"></div>
            </div>

            <div class="ps-ros-section">
              <div class="ps-ros-label-row">
                <span class="ps-vrm-slot-lbl">Aura Color</span>
              </div>
              <div class="ps-ab-color-row" id="ps-ab-colors"></div>
            </div>

            <div class="ps-ab-footer">
              <button class="ps-btn-primary" id="ps-ab-save" style="padding:10px 20px;font-size:12px;">Save Technique</button>
              <button class="ps-btn-secondary" id="ps-ab-test" style="padding:10px 14px;font-size:11px;">Save &amp; Test in Dojo</button>
            </div>
          </div>
        </div>
      </div>
    `;
    root.appendChild(this.el);

    this.listEl = this.el.querySelector('#ps-ab-list')!;
    this.newBtnEl = this.el.querySelector('#ps-ab-new')!;
    this.nameInput = this.el.querySelector('#ps-ab-name')!;
    this.seqChipsEl = this.el.querySelector('#ps-ab-seq')!;
    this.moveGridEl = this.el.querySelector('#ps-ab-moves')!;
    this.archetypeGridEl = this.el.querySelector('#ps-ab-archs')!;
    this.colorRowEl = this.el.querySelector('#ps-ab-colors')!;
    this.saveBtnEl = this.el.querySelector('#ps-ab-save')!;
    this.statusEl = this.el.querySelector('#ps-ab-status')!;

    this.el.querySelector('#ps-ab-close')!.addEventListener('click', () => this.hide());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.hide();
    });

    this.newBtnEl.addEventListener('click', () => {
      if (this.abilities.length >= 4) return;
      this.draftId = `custom_${Date.now().toString(36)}`;
      this.selectedId = '';
      this.draftName = `Spirit Strike ${this.abilities.length + 1}`;
      this.draftSequence = [MoveType.DODGE_LEFT, MoveType.RIGHT_PUNCH];
      this.draftArchetype = 'arcane_volley';
      this.draftColorHex = 0xc084fc;
      this.draftEnabled = true;
      this.statusEl.textContent = 'Creating new technique';
      this.renderEditor();
    });

    this.el.querySelector('#ps-ab-reset')!.addEventListener('click', () => {
      this.abilities = getDefaultCustomAbilities();
      this.loadDraft(this.abilities[0]);
      this.callbacks.onUpdateAbilities(this.abilities);
      this.statusEl.textContent = 'Defaults restored';
      this.renderAll();
    });

    this.el.querySelector('#ps-ab-clear-seq')!.addEventListener('click', () => {
      this.draftSequence = [];
      this.renderEditor();
    });

    this.nameInput.addEventListener('input', () => {
      this.draftName = this.nameInput.value;
    });

    this.saveBtnEl.addEventListener('click', () => {
      if (this.saveCurrentDraft()) {
        this.statusEl.textContent = 'Saved!';
      }
    });

    this.el.querySelector('#ps-ab-test')!.addEventListener('click', () => {
      if (this.saveCurrentDraft()) {
        this.hide();
        this.callbacks.onTestInTraining();
      }
    });

    this.buildStaticPickers();
  }

  private buildStaticPickers(): void {
    this.moveGridEl.innerHTML = '';
    for (const item of MOVE_PALETTE) {
      const btn = document.createElement('button');
      btn.className = 'ps-ab-move-btn';
      btn.innerHTML = `<span>${item.label}</span><small>${item.key}</small>`;
      btn.addEventListener('click', () => {
        if (this.draftSequence.length >= 4) return;
        this.draftSequence.push(item.move);
        this.renderSequence();
      });
      this.moveGridEl.appendChild(btn);
    }

    this.archetypeGridEl.innerHTML = '';
    for (const arch of ARCHETYPE_OPTIONS) {
      const btn = document.createElement('button');
      btn.className = 'ps-ab-arch-btn';
      btn.dataset.arch = arch.id;
      btn.innerHTML = `<strong>${arch.name}</strong><span>${arch.desc}</span>`;
      btn.addEventListener('click', () => {
        this.draftArchetype = arch.id;
        this.renderEditor();
      });
      this.archetypeGridEl.appendChild(btn);
    }

    this.colorRowEl.innerHTML = '';
    for (const col of AURA_COLORS) {
      const btn = document.createElement('button');
      btn.className = 'ps-ab-color-btn';
      btn.dataset.hex = String(col.hex);
      btn.title = col.name;
      btn.style.background = hexCss(col.hex);
      btn.addEventListener('click', () => {
        this.draftColorHex = col.hex;
        this.renderEditor();
      });
      this.colorRowEl.appendChild(btn);
    }
  }

  private loadDraft(ab: CustomAbilityDef): void {
    this.selectedId = ab.id;
    this.draftId = ab.id;
    this.draftName = ab.name;
    this.draftSequence = [...ab.sequence];
    this.draftArchetype = ab.archetype;
    this.draftColorHex = ab.colorHex;
    this.draftEnabled = ab.enabled;
  }

  private saveCurrentDraft(): boolean {
    if (this.draftSequence.length < 2) {
      this.statusEl.textContent = 'Pick at least 2 moves!';
      return false;
    }
    const cleanName = this.draftName.trim().slice(0, 22) || 'Custom Tech';
    const nextItem: CustomAbilityDef = {
      id: this.draftId || `custom_${Date.now().toString(36)}`,
      name: cleanName,
      sequence: [...this.draftSequence],
      archetype: this.draftArchetype,
      colorHex: this.draftColorHex,
      enabled: this.draftEnabled,
    };
    const idx = this.abilities.findIndex((a) => a.id === nextItem.id);
    if (idx >= 0) {
      this.abilities[idx] = nextItem;
    } else if (this.abilities.length < 4) {
      this.abilities.push(nextItem);
    }
    this.selectedId = nextItem.id;
    this.callbacks.onUpdateAbilities(this.abilities);
    this.renderAll();
    return true;
  }

  public isOpen(): boolean {
    return this.open;
  }

  public show(snap: CombatSnapshot | null): void {
    if (this.open) return;
    this.open = true;
    this.el.classList.remove('hidden');
    this.releaseFocus = containDialogFocus(
      this.el.querySelector<HTMLElement>('[role="dialog"]')!,
      () => this.hide(),
    );
    this.callbacks.onVisibilityChange(true);
    if (snap) {
      this.render(snap);
    }
  }

  public hide(): void {
    if (!this.open) return;
    this.open = false;
    this.el.classList.add('hidden');
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.callbacks.onVisibilityChange(false);
  }

  public render(snap: CombatSnapshot): void {
    this.abilities = snap.save.customAbilities.map((a) => ({
      ...a,
      sequence: [...a.sequence],
    }));
    if (!this.selectedId && this.abilities.length > 0) {
      this.loadDraft(this.abilities[0]);
    }
    this.renderAll();
  }

  private renderAll(): void {
    this.newBtnEl.disabled = this.abilities.length >= 4;
    this.listEl.innerHTML = '';

    for (const ab of this.abilities) {
      const card = document.createElement('div');
      card.className = `ps-ab-item${ab.id === this.selectedId ? ' selected' : ''}${ab.enabled ? '' : ' disabled'}`;
      card.style.borderLeftColor = hexCss(ab.colorHex);
      const seqLabel = ab.sequence.map((m) => moveShortLabel(m)).join(' → ');
      const archName = ARCHETYPE_OPTIONS.find((x) => x.id === ab.archetype)?.name ?? ab.archetype;

      card.innerHTML = `
        <div class="ps-ab-item-info">
          <div class="ps-ab-item-name">${ab.name}</div>
          <div class="ps-ab-item-seq">${seqLabel}</div>
          <div class="ps-ab-item-arch">${archName}</div>
        </div>
        <div class="ps-ab-item-btns">
          <button class="ps-cal-preset-btn${ab.enabled ? ' active' : ''}" data-act="toggle">${ab.enabled ? 'ON' : 'OFF'}</button>
          <button class="ps-cal-preset-btn" data-act="del" ${this.abilities.length <= 1 ? 'disabled' : ''}>✕</button>
        </div>
      `;

      card.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[data-act="toggle"]')) {
          ab.enabled = !ab.enabled;
          if (this.draftId === ab.id) this.draftEnabled = ab.enabled;
          this.callbacks.onUpdateAbilities(this.abilities);
          this.renderAll();
          return;
        }
        if (target.closest('[data-act="del"]')) {
          if (this.abilities.length <= 1) return;
          this.abilities = this.abilities.filter((x) => x.id !== ab.id);
          if (this.selectedId === ab.id && this.abilities.length > 0) {
            this.loadDraft(this.abilities[0]);
          }
          this.callbacks.onUpdateAbilities(this.abilities);
          this.renderAll();
          return;
        }
        this.loadDraft(ab);
        this.statusEl.textContent = 'Editing technique';
        this.renderAll();
      });

      this.listEl.appendChild(card);
    }

    this.renderEditor();
  }

  private renderSequence(): void {
    this.seqChipsEl.innerHTML = '';
    if (this.draftSequence.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'ps-ab-seq-empty';
      empty.textContent = 'Tap 2–4 moves below to compose your sequence...';
      this.seqChipsEl.appendChild(empty);
    } else {
      this.draftSequence.forEach((m, idx) => {
        const chip = document.createElement('button');
        chip.className = 'ps-ab-seq-chip';
        chip.title = 'Click to remove step';
        chip.innerHTML = `<span>${idx + 1}. ${moveShortLabel(m)}</span><small>×</small>`;
        chip.addEventListener('click', () => {
          this.draftSequence.splice(idx, 1);
          this.renderSequence();
        });
        this.seqChipsEl.appendChild(chip);
      });
    }
    this.saveBtnEl.disabled = this.draftSequence.length < 2;
  }

  private renderEditor(): void {
    if (this.nameInput.value !== this.draftName) {
      this.nameInput.value = this.draftName;
    }
    this.renderSequence();
    this.archetypeGridEl
      .querySelectorAll<HTMLButtonElement>('.ps-ab-arch-btn')
      .forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.arch === this.draftArchetype);
      });
    this.colorRowEl
      .querySelectorAll<HTMLButtonElement>('.ps-ab-color-btn')
      .forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.hex) === this.draftColorHex);
      });
  }

  public dispose(): void {
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.el.remove();
  }
}
