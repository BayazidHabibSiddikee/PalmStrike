import { containDialogFocus } from './game/dialogFocus.ts';
import { ARENAS, DIFFICULTIES, STYLES } from './constants.ts';
import { GAME_PACKS } from './platform/gamePack.ts';
import { CombatSnapshot } from './types.ts';

export interface ReplayModalCallbacks {
  onWatchReplay: (id: string) => void;
  onToggleStar: (id: string) => void;
  onDeleteReplay: (id: string) => void;
  onVisibilityChange: (open: boolean) => void;
}

type ReplayFilter = 'all' | 'three_round' | 'starred';

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatTimeAgo(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export class ReplayVaultModal {
  private releaseFocus?: () => void;
  private readonly el: HTMLDivElement;
  private readonly callbacks: ReplayModalCallbacks;
  private open = false;
  private filter: ReplayFilter = 'all';
  private lastKey = '';
  private snapCache: CombatSnapshot | null = null;

  private listEl!: HTMLDivElement;
  private countEl!: HTMLSpanElement;
  private filterBtns = new Map<ReplayFilter, HTMLButtonElement>();

  constructor(root: HTMLElement, callbacks: ReplayModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'ps-studio-overlay hidden';
    this.el.innerHTML = `
      <div class="ps-roster-card ps-replay-vault-card" role="dialog" aria-modal="true" aria-label="Battle Replay Vault">
        <div class="ps-studio-head">
          <div>
            <h2 class="ps-studio-title">Battle Replay Vault</h2>
            <p class="ps-studio-sub">Saved local keyframe recordings of your best Best-of-3 matches. Watch with dynamic Director, Low-Angle, Orbit, or Shoulder cameras.</p>
          </div>
          <button class="ps-tut-close" id="ps-rep-close">Close</button>
        </div>

        <div class="ps-rep-toolbar">
          <div class="ps-rep-filters" id="ps-rep-filters">
            <button class="ps-diff-btn active" data-filter="all">All Bouts</button>
            <button class="ps-diff-btn" data-filter="three_round">3-Round Epics</button>
            <button class="ps-diff-btn" data-filter="starred">Starred ★</button>
          </div>
          <span class="ps-vrm-meta" id="ps-rep-count">0 SAVED</span>
        </div>

        <div class="ps-rep-list" id="ps-rep-list"></div>
      </div>
    `;
    root.appendChild(this.el);

    this.listEl = this.el.querySelector('#ps-rep-list')!;
    this.countEl = this.el.querySelector('#ps-rep-count')!;

    this.el.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      const f = btn.dataset.filter as ReplayFilter;
      this.filterBtns.set(f, btn);
      btn.addEventListener('click', () => {
        this.filter = f;
        this.lastKey = '';
        for (const [id, b] of this.filterBtns.entries()) {
          b.classList.toggle('active', id === f);
        }
        if (this.snapCache) this.render(this.snapCache);
      });
    });

    this.el.querySelector('#ps-rep-close')!.addEventListener('click', () => this.hide());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.hide();
    });
  }

  public isOpen(): boolean {
    return this.open;
  }

  public show(snap: CombatSnapshot | null): void {
    if (this.open) return;
    this.open = true;
    this.snapCache = snap;
    this.lastKey = '';
    this.el.classList.remove('hidden');
    this.releaseFocus = containDialogFocus(
      this.el.querySelector<HTMLElement>('[role="dialog"]')!,
      () => this.hide(),
    );
    this.callbacks.onVisibilityChange(true);
    if (snap) this.render(snap);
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
    this.snapCache = snap;
    if (!this.open) return;

    const all = snap.replays || [];
    const filtered = all.filter((r) => {
      if (this.filter === 'three_round') return r.roundsPlayed >= 3;
      if (this.filter === 'starred') return r.starred;
      return true;
    });

    const key = `${this.filter}|${filtered.map((r) => `${r.id}:${r.starred}:${r.highlightRating}`).join(',')}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const threeRoundCount = all.filter((r) => r.roundsPlayed >= 3).length;
    this.countEl.textContent = `${all.length} SAVED · ${threeRoundCount} FULL 3-ROUND`;

    if (filtered.length === 0) {
      this.listEl.innerHTML = `
        <div class="ps-rep-empty">
          <strong>${all.length === 0 ? 'No Replays Recorded Yet' : 'No Matching Replays'}</strong>
          <span>${
            all.length === 0
              ? 'Finish any Best-of-3 Duel, Arcade, or 2P Versus match and it will be captured locally with full keyframe action.'
              : 'Try switching filters to see all saved matches.'
          }</span>
        </div>
      `;
      return;
    }

    this.listEl.innerHTML = '';
    for (const r of filtered) {
      const card = document.createElement('div');
      card.className = `ps-rep-item${r.roundsPlayed >= 3 ? ' epic' : ''}${r.starred ? ' starred' : ''}`;
      const arenaName = ARENAS[r.arenaId]?.name ?? r.arenaId;
      const styleName = STYLES[r.styleId]?.name ?? r.styleId;
      const packName = GAME_PACKS[r.gamePack]?.badge ?? 'HAND';
      const diffName = DIFFICULTIES[r.difficulty]?.label ?? r.difficulty;
      const outcomeBadge = r.victory ? 'VICTORY' : 'DEFEAT';
      const epicTag = r.roundsPlayed >= 3 ? '<span class="ps-rep-tag epic">3-ROUND THRILLER</span>' : '';

      card.innerHTML = `
        <div class="ps-rep-item-main">
          <div class="ps-rep-item-top">
            <span class="ps-rep-outcome ${r.victory ? 'win' : 'loss'}">${outcomeBadge} ${r.playerRounds}-${r.enemyRounds}</span>
            ${epicTag}
            <span class="ps-rep-tag">${arenaName}</span>
            <span class="ps-rep-tag">${packName} · ${diffName}</span>
          </div>
          <div class="ps-rep-matchup">
            <strong>${r.playerName}</strong> <span class="ps-rep-vs">vs</span> <strong>${r.opponentName}</strong>
            <span class="ps-vrm-meta">· ${styleName}</span>
          </div>
          <div class="ps-rep-metrics">
            <span>Rating <strong>${r.highlightRating}</strong></span>
            <span>Score <strong>${r.score}</strong></span>
            <span>Best Combo <strong>${r.bestCombo}x</strong></span>
            <span>Parries <strong>${r.parries}</strong></span>
            <span>${formatDuration(r.durationSec)} · ${formatTimeAgo(r.createdAt)}</span>
          </div>
        </div>
        <div class="ps-rep-item-actions">
          <button class="ps-btn-primary ps-rep-watch-btn">Watch</button>
          <button class="ps-cal-preset-btn ps-rep-star-btn${r.starred ? ' active' : ''}" title="Star / Keep Replay">${r.starred ? '★ Starred' : '☆ Star'}</button>
          <button class="ps-cal-preset-btn ps-rep-del-btn" title="Delete Replay">Delete</button>
        </div>
      `;

      card.querySelector('.ps-rep-watch-btn')!.addEventListener('click', () => {
        this.hide();
        this.callbacks.onWatchReplay(r.id);
      });
      card.querySelector('.ps-rep-star-btn')!.addEventListener('click', () => {
        this.callbacks.onToggleStar(r.id);
      });
      card.querySelector('.ps-rep-del-btn')!.addEventListener('click', () => {
        this.callbacks.onDeleteReplay(r.id);
      });

      this.listEl.appendChild(card);
    }
  }

  public dispose(): void {
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.el.remove();
  }
}
