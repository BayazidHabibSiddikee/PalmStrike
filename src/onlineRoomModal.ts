import { containDialogFocus } from './game/dialogFocus.ts';
import {
  AuthLeaderboardRow,
  AuthRoomSummary,
  ServerRoomMode,
  TeamSide,
} from './authoritativeClient.ts';
import { STYLES } from './constants.ts';
import { MAX_ROOM_PLAYERS, normalizeRoomCode } from './multiplayer.ts';
import { GAME_PACK_ORDER, GAME_PACKS, GamePackId } from './platform/gamePack.ts';
import { CombatSnapshot } from './types.ts';

export interface OnlineRoomCallbacks {
  onCreateRoom: () => Promise<string>;
  onJoinByCode: (roomCode: string) => Promise<boolean>;
  onJoinWithOffer: (offerToken: string) => Promise<string>;
  onAcceptAnswer: (answerToken: string) => Promise<boolean>;
  onSetLocalName: (name: string) => void;
  onSetWsUrl: (url: string) => void;
  onStartOnlineMatch: () => void;
  onRotateOnlineChallenger: () => void;
  onDisconnectOnline: () => void;
  // Authoritative Room Server callbacks (1v1, 4v4 Team Battle, Battle Royale, Spectators)
  onAnonymousDuel: (roomCode?: string) => void;
  onServerCreateRoom: (mode: ServerRoomMode, gamePack: GamePackId) => void;
  onServerJoinRoom: (roomCode: string, spectate: boolean) => void;
  onServerSwitchTeam: (team: TeamSide) => void;
  onServerSetReady: (ready: boolean) => void;
  onServerStartMatch: () => void;
  onServerLeaveRoom: () => void;
  onServerListRooms: () => Promise<AuthRoomSummary[]>;
  onServerLeaderboard: () => Promise<AuthLeaderboardRow[]>;
  onVisibilityChange: (open: boolean) => void;
}

/**
 * Dual-Architecture Online Multiplayer Modal:
 *  1. Authoritative Room Server (Default): 1v1, 4v4 Team Battles (8 players),
 *     Battle Royale, Spectators, Game Pack rulesets, and independent rooms.
 *  2. Direct P2P WebRTC: Zero-server 1v1 & KOTH BroadcastChannel / token rooms.
 */
export class OnlineRoomModal {
  private releaseFocus?: () => void;
  private readonly el: HTMLDivElement;
  private readonly callbacks: OnlineRoomCallbacks;
  private open = false;
  private archTab: 'server' | 'p2p' = 'server';
  private p2pMode: 'host' | 'join' = 'host';
  private selectedServerMode: ServerRoomMode = '1v1';
  private selectedGamePack: GamePackId = 'hand_combat';
  private cachedRooms: AuthRoomSummary[] = [];

  private nameInputEl!: HTMLInputElement;
  private statusPillEl!: HTMLSpanElement;
  private archServerBtn!: HTMLButtonElement;
  private archP2pBtn!: HTMLButtonElement;
  private serverSectionEl!: HTMLDivElement;
  private p2pSectionEl!: HTMLDivElement;

  // Authoritative Server UI refs
  private srvModeBtns = new Map<ServerRoomMode, HTMLButtonElement>();
  private srvPackSelectEl!: HTMLSelectElement;
  private srvCreateBtn!: HTMLButtonElement;
  private srvJoinCodeEl!: HTMLInputElement;
  private srvJoinBtn!: HTMLButtonElement;
  private srvWatchBtn!: HTMLButtonElement;
  private srvRefreshBtn!: HTMLButtonElement;
  private srvRoomDirEl!: HTMLDivElement;
  private srvLeaderboardEl!: HTMLDivElement;
  private srvActiveBoxEl!: HTMLDivElement;
  private srvRoomCodeEl!: HTMLSpanElement;
  private srvRoomMetaEl!: HTMLSpanElement;
  private srvTeamSwitchEl!: HTMLDivElement;
  private srvRosterListEl!: HTMLDivElement;
  private srvStartBtn!: HTMLButtonElement;
  private srvLeaveBtn!: HTMLButtonElement;
  private srvErrEl!: HTMLDivElement;

  // P2P WebRTC refs
  private stepEls: HTMLDivElement[] = [];
  private roomCodeBoxEl!: HTMLDivElement;
  private roomCodeEl!: HTMLSpanElement;
  private copyHintEl!: HTMLSpanElement;
  private hostPaneEl!: HTMLDivElement;
  private joinPaneEl!: HTMLDivElement;
  private joinCodeInputEl!: HTMLInputElement;
  private offerOutEl!: HTMLTextAreaElement;
  private answerInEl!: HTMLTextAreaElement;
  private offerInEl!: HTMLTextAreaElement;
  private answerOutEl!: HTMLTextAreaElement;
  private wsUrlInputEl!: HTMLInputElement;
  private peerCardEl!: HTMLDivElement;
  private rosterCountEl!: HTMLSpanElement;
  private rosterListEl!: HTMLDivElement;
  private rotateBtn!: HTMLButtonElement;
  private startBtn!: HTMLButtonElement;
  private disconnectBtn!: HTMLButtonElement;
  private errEl!: HTMLDivElement;
  private tabHostBtn!: HTMLButtonElement;
  private tabJoinBtn!: HTMLButtonElement;
  private manualDetailsEl!: HTMLDetailsElement;

  constructor(root: HTMLElement, callbacks: OnlineRoomCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'ps-studio-overlay hidden';
    this.el.innerHTML = `
      <div class="ps-studio-card" role="dialog" aria-modal="true" aria-label="Online Arena Rooms">
        <div class="ps-studio-head">
          <div>
            <h2 class="ps-studio-title">Play online</h2>
            <p class="ps-studio-sub">Find a rival or create a room code to share with friends.</p>
          </div>
          <button class="ps-tut-close" id="ps-net-close">Close</button>
        </div>

        <div class="ps-net-input-row" id="ps-room-name-row">
          <input class="ps-net-name-input" id="ps-net-name" maxlength="18" placeholder="Your fighter name" value="Fighter" />
          <span class="ps-net-pill" id="ps-net-pill">IDLE</span>
        </div>

        <div class="ps-vrm-actions" hidden style="display:none">
          <button class="ps-btn-primary" id="ps-arch-server">Room server</button>
          <button class="ps-btn-secondary" id="ps-arch-p2p">Direct P2P (WebRTC)</button>
        </div>

        <!-- SERVER-AUTHORITATIVE MULTI-ROOM PANEL -->
        <div id="ps-srv-section">
          <details id="ps-room-privacy" style="margin-bottom:10px">
            <summary style="cursor:pointer">Room privacy · Video is opt-in</summary>
            <p>Gesture tracking runs on your device. Joining a room or granting camera access for controls does not share video. During 1v1 fights, both players must agree to share live video. Your opponent can see and record you even with a guest name. The server relays low-resolution images and optional audio without saving them. Video is not end-to-end encrypted. Mic starts off. Stop ends sharing for both players.</p>
            <p>Find Anonymous 1v1 assigns a temporary guest name and ID. Custom rooms use your fighter name. Room codes, game modes and player counts can appear publicly. The server processes gameplay and connection data and stores match results and leaderboard statistics. Guest play does not hide your network address from the service.</p>
            <p>Quick chat sends preset messages to your 1v1 opponent. Voice requires a separate microphone action where available. Other people can record what you share. Avoid sharing personal details.</p>
          </details>
          <div id="ps-duel-search">
            <button type="button" class="ps-btn-primary" id="ps-find-duel">Find opponent</button>
            <p class="ps-vrm-meta">A real player first. If nobody joins in 15 seconds, play an unranked AI match.</p>
          </div>
          <div id="ps-custom-options">
          <div class="ps-srv-config-row">
            <div class="ps-srv-mode-group">
              <button class="ps-cal-preset-btn active" data-srv-mode="1v1">1v1 Duel</button>
              <button class="ps-cal-preset-btn" data-srv-mode="4v4">4v4 Team Battle</button>
              <button class="ps-cal-preset-btn" data-srv-mode="royale">Battle Royale</button>
            </div>
            <select class="ps-srv-select" id="ps-srv-pack" aria-label="Game Pack"></select>
          </div>

          <div class="ps-vrm-actions" style="margin-bottom:10px;">
            <button class="ps-btn-primary" id="ps-srv-create">Create Room</button>
            <button class="ps-btn-secondary" id="ps-srv-refresh">Refresh Rooms</button>
          </div>

          <div class="ps-net-input-row">
            <input class="ps-net-code-input" id="ps-srv-join-code" maxlength="6" placeholder="ROOM" autocomplete="off" />
            <button class="ps-btn-primary" id="ps-srv-join">Join Room</button>
            <button class="ps-btn-secondary" id="ps-srv-watch">Spectate</button>
          </div>

          <div class="ps-srv-dir" id="ps-srv-dir"></div>
          <details class="ps-control-card"><summary>Leaderboard</summary>
          <div class="ps-srv-dir" id="ps-srv-leaderboard">
            <span class="ps-vrm-meta">Finish a server match to appear here.</span>
          </div></details>

          </div>
          <div id="ps-search-status" class="hidden" role="status">
            <strong>Finding a rival…</strong>
            <p>Keep this screen open. Your match starts automatically.</p>
          </div>
          <div class="ps-net-roster-wrap hidden" id="ps-srv-active">
            <div class="ps-ros-label-row">
              <div>
                <span class="ps-vrm-slot-lbl">Authoritative Room </span>
                <strong class="ps-room-code" style="font-size:15px;" id="ps-srv-code">------</strong>
              </div>
              <span class="ps-vrm-meta" id="ps-srv-meta">4V4 · HAND COMBAT</span>
            </div>
            <div class="ps-vrm-actions hidden" id="ps-srv-team-row">
              <button class="ps-cal-preset-btn" id="ps-srv-join-red">Join Red Team</button>
              <button class="ps-cal-preset-btn" id="ps-srv-join-blue">Join Blue Team</button>
            </div>
            <div class="ps-net-roster-list" id="ps-srv-roster"></div>
            <div class="ps-vrm-actions" style="margin-top:6px;">
              <button class="ps-btn-primary hidden" id="ps-srv-start">Start Server Match</button>
              <button class="ps-btn-secondary" id="ps-srv-leave">Leave Room</button>
            </div>
          </div>

          <div class="ps-studio-err hidden" id="ps-srv-err"></div>
        </div>

        <!-- DIRECT P2P WEBRTC PANEL -->
        <div id="ps-p2p-section" class="hidden">
          <div class="ps-net-steps" id="ps-net-steps">
            <div class="ps-net-step">1. Room</div>
            <div class="ps-net-step">2. Roster</div>
            <div class="ps-net-step">3. WebRTC</div>
            <div class="ps-net-step">4. Fight</div>
          </div>

          <div class="ps-vrm-actions" style="margin-bottom:12px;">
            <button class="ps-btn-primary" id="ps-net-tab-host">Host Arena</button>
            <button class="ps-btn-secondary" id="ps-net-tab-join">Join with Code</button>
          </div>

          <div class="ps-room-code-box hidden" id="ps-net-code-box">
            <div>
              <div class="ps-vrm-slot-lbl">Room Code</div>
              <span class="ps-room-code" id="ps-net-code">------</span>
            </div>
            <div class="ps-vrm-actions">
              <button class="ps-btn-secondary" id="ps-net-copy-code">Copy Code</button>
              <button class="ps-btn-secondary" id="ps-net-copy-link">Copy Link</button>
              <span class="ps-vrm-meta" id="ps-net-copy-hint">Ready</span>
            </div>
          </div>

          <div id="ps-net-host-pane">
            <div class="ps-vrm-actions" style="margin-bottom:8px;">
              <button class="ps-btn-primary" id="ps-net-create">Create 6-Char P2P Room</button>
            </div>
            <p class="ps-studio-note" style="margin:0 0 8px;">
              Up to ${MAX_ROOM_PLAYERS} people can join a P2P room, but only the host and one challenger fight at a time. Choose Server Rooms for simultaneous 4v4 or 8-player Battle Royale.
            </p>
            <details class="ps-net-details" id="ps-net-host-manual">
              <summary>Cross-Device Manual Invite / Answer (No Server)</summary>
              <div class="ps-token-row">
                <label>1. Share Invite Token with friend</label>
                <textarea class="ps-token-area" id="ps-net-offer-out" readonly placeholder="Generate a room first..."></textarea>
              </div>
              <div class="ps-vrm-actions" style="margin-bottom:8px;">
                <button class="ps-btn-secondary" id="ps-net-copy-offer">Copy Invite Token</button>
              </div>
              <div class="ps-token-row">
                <label>2. Paste Friend's Answer Token</label>
                <textarea class="ps-token-area" id="ps-net-answer-in" placeholder="Paste guest answer token here..."></textarea>
              </div>
              <button class="ps-btn-secondary" id="ps-net-accept">Connect Peer</button>
            </details>
          </div>

          <div id="ps-net-join-pane" class="hidden">
            <div class="ps-net-input-row">
              <input class="ps-net-code-input" id="ps-net-join-code" maxlength="6" placeholder="A7K9M2" autocomplete="off" />
              <button class="ps-btn-primary" id="ps-net-join-btn">Join Room</button>
            </div>
            <details class="ps-net-details" id="ps-net-join-manual">
              <summary>Cross-Device Manual Invite Token (No Server)</summary>
              <div class="ps-token-row">
                <label>1. Paste Host's Invite Token</label>
                <textarea class="ps-token-area" id="ps-net-offer-in" placeholder="Paste host invite token here..."></textarea>
              </div>
              <div class="ps-vrm-actions" style="margin-bottom:8px;">
                <button class="ps-btn-primary" id="ps-net-gen-answer">Generate Answer Token</button>
                <button class="ps-btn-secondary" id="ps-net-copy-answer">Copy Answer</button>
              </div>
              <div class="ps-token-row">
                <label>2. Send Answer Token back to Host</label>
                <textarea class="ps-token-area" id="ps-net-answer-out" readonly placeholder="Your answer token appears here..."></textarea>
              </div>
            </details>
          </div>

          <div class="ps-net-roster-wrap hidden" id="ps-net-peer-card">
            <div class="ps-ros-label-row">
              <span class="ps-vrm-slot-lbl">P2P KOTH Roster</span>
              <span class="ps-vrm-meta" id="ps-net-roster-count">1 / ${MAX_ROOM_PLAYERS} Fighters</span>
            </div>
            <div class="ps-net-roster-list" id="ps-net-roster-list"></div>
          </div>

          <div class="ps-studio-err hidden" id="ps-net-err"></div>

          <div class="ps-vrm-actions" style="margin-top:12px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.08);">
            <button class="ps-btn-primary hidden" id="ps-net-start">Start Arena Bout</button>
            <button class="ps-btn-secondary hidden" id="ps-net-rotate">Rotate Next Challenger</button>
            <button class="ps-btn-secondary hidden" id="ps-net-disconnect">Leave Room</button>
          </div>

          <details class="ps-net-details">
            <summary>Custom WebRTC Signaling URL (Optional)</summary>
            <div class="ps-net-input-row" style="margin-bottom:0;">
              <input class="ps-net-name-input" id="ps-net-ws-url" placeholder="wss://your-worker.workers.dev/signal" />
            </div>
          </details>
        </div>
      </div>
    `;
    root.appendChild(this.el);

    this.nameInputEl = this.el.querySelector('#ps-net-name')!;
    this.statusPillEl = this.el.querySelector('#ps-net-pill')!;
    this.archServerBtn = this.el.querySelector('#ps-arch-server')!;
    this.archP2pBtn = this.el.querySelector('#ps-arch-p2p')!;
    this.serverSectionEl = this.el.querySelector('#ps-srv-section')!;
    this.p2pSectionEl = this.el.querySelector('#ps-p2p-section')!;
    // The authoritative room server is the only public multiplayer path.
    this.archP2pBtn.hidden = true;
    this.p2pSectionEl.classList.add('hidden');

    // Server panel refs
    this.el.querySelectorAll<HTMLButtonElement>('[data-srv-mode]').forEach((btn) => {
      const m = btn.dataset.srvMode as ServerRoomMode;
      this.srvModeBtns.set(m, btn);
      btn.addEventListener('click', () => {
        this.selectedServerMode = m;
        for (const [key, b] of this.srvModeBtns.entries()) {
          b.classList.toggle('active', key === m);
        }
      });
    });

    this.srvPackSelectEl = this.el.querySelector('#ps-srv-pack')!;
    for (const pId of GAME_PACK_ORDER) {
      const opt = document.createElement('option');
      opt.value = pId;
      opt.textContent = `Pack: ${GAME_PACKS[pId].name}`;
      this.srvPackSelectEl.appendChild(opt);
    }
    this.srvPackSelectEl.addEventListener('change', () => {
      this.selectedGamePack = this.srvPackSelectEl.value as GamePackId;
    });

    this.srvCreateBtn = this.el.querySelector('#ps-srv-create')!;
    this.srvJoinCodeEl = this.el.querySelector('#ps-srv-join-code')!;
    this.srvJoinBtn = this.el.querySelector('#ps-srv-join')!;
    this.srvWatchBtn = this.el.querySelector('#ps-srv-watch')!;
    this.srvRefreshBtn = this.el.querySelector('#ps-srv-refresh')!;
    this.srvRoomDirEl = this.el.querySelector('#ps-srv-dir')!;
    this.srvLeaderboardEl = this.el.querySelector('#ps-srv-leaderboard')!;
    this.srvActiveBoxEl = this.el.querySelector('#ps-srv-active')!;
    this.srvRoomCodeEl = this.el.querySelector('#ps-srv-code')!;
    this.srvRoomMetaEl = this.el.querySelector('#ps-srv-meta')!;
    this.srvTeamSwitchEl = this.el.querySelector('#ps-srv-team-row')!;
    this.srvRosterListEl = this.el.querySelector('#ps-srv-roster')!;
    this.srvStartBtn = this.el.querySelector('#ps-srv-start')!;
    this.srvLeaveBtn = this.el.querySelector('#ps-srv-leave')!;
    this.srvErrEl = this.el.querySelector('#ps-srv-err')!;

    this.srvJoinCodeEl.addEventListener('input', () => {
      this.srvJoinCodeEl.value = normalizeRoomCode(this.srvJoinCodeEl.value);
    });
    const find = this.el.querySelector<HTMLButtonElement>('#ps-find-duel')!;
    find.onclick = () => this.callbacks.onAnonymousDuel();
    this.srvCreateBtn.addEventListener('click', () => {
      this.callbacks.onSetLocalName(this.nameInputEl.value);
      this.callbacks.onServerCreateRoom(this.selectedServerMode, this.selectedGamePack);
    });
    this.srvJoinBtn.addEventListener('click', () => {
      this.callbacks.onSetLocalName(this.nameInputEl.value);
      this.callbacks.onServerJoinRoom(this.srvJoinCodeEl.value, false);
    });
    this.srvWatchBtn.addEventListener('click', () => {
      this.callbacks.onSetLocalName(this.nameInputEl.value);
      this.callbacks.onServerJoinRoom(this.srvJoinCodeEl.value, true);
    });
    this.srvRefreshBtn.addEventListener('click', () => void this.refreshRoomDirectory());
    this.el.querySelector('#ps-srv-join-red')!.addEventListener('click', () => {
      this.callbacks.onServerSwitchTeam('red');
    });
    this.el.querySelector('#ps-srv-join-blue')!.addEventListener('click', () => {
      this.callbacks.onServerSwitchTeam('blue');
    });
    this.srvStartBtn.addEventListener('click', () => {
      const ready = this.srvStartBtn.dataset.ready;
      if (ready !== undefined) this.callbacks.onServerSetReady(ready !== 'true');
      else this.callbacks.onServerStartMatch();
    });
    this.srvLeaveBtn.addEventListener('click', () => {
      this.callbacks.onServerLeaveRoom();
      void this.refreshRoomDirectory();
    });

    // P2P refs
    this.stepEls = Array.from(this.el.querySelectorAll<HTMLDivElement>('#ps-net-steps .ps-net-step'));
    this.roomCodeBoxEl = this.el.querySelector('#ps-net-code-box')!;
    this.roomCodeEl = this.el.querySelector('#ps-net-code')!;
    this.copyHintEl = this.el.querySelector('#ps-net-copy-hint')!;
    this.hostPaneEl = this.el.querySelector('#ps-net-host-pane')!;
    this.joinPaneEl = this.el.querySelector('#ps-net-join-pane')!;
    this.joinCodeInputEl = this.el.querySelector('#ps-net-join-code')!;
    this.offerOutEl = this.el.querySelector('#ps-net-offer-out')!;
    this.answerInEl = this.el.querySelector('#ps-net-answer-in')!;
    this.offerInEl = this.el.querySelector('#ps-net-offer-in')!;
    this.answerOutEl = this.el.querySelector('#ps-net-answer-out')!;
    this.wsUrlInputEl = this.el.querySelector('#ps-net-ws-url')!;
    this.peerCardEl = this.el.querySelector('#ps-net-peer-card')!;
    this.rosterCountEl = this.el.querySelector('#ps-net-roster-count')!;
    this.rosterListEl = this.el.querySelector('#ps-net-roster-list')!;
    this.rotateBtn = this.el.querySelector('#ps-net-rotate')!;
    this.startBtn = this.el.querySelector('#ps-net-start')!;
    this.disconnectBtn = this.el.querySelector('#ps-net-disconnect')!;
    this.errEl = this.el.querySelector('#ps-net-err')!;
    this.tabHostBtn = this.el.querySelector('#ps-net-tab-host')!;
    this.tabJoinBtn = this.el.querySelector('#ps-net-tab-join')!;
    this.manualDetailsEl = this.el.querySelector('#ps-net-join-manual')!;

    this.el.querySelector('#ps-net-close')!.addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });

    this.archServerBtn.addEventListener('click', () => this.setArchTab('server'));
    this.archP2pBtn.addEventListener('click', () => this.setArchTab('p2p'));

    this.nameInputEl.addEventListener('input', () => {
      this.callbacks.onSetLocalName(this.nameInputEl.value);
    });
    this.wsUrlInputEl.addEventListener('change', () => {
      this.callbacks.onSetWsUrl(this.wsUrlInputEl.value);
    });
    this.joinCodeInputEl.addEventListener('input', () => {
      this.joinCodeInputEl.value = normalizeRoomCode(this.joinCodeInputEl.value);
    });

    this.tabHostBtn.addEventListener('click', () => this.setMode('host'));
    this.tabJoinBtn.addEventListener('click', () => this.setMode('join'));

    const copyText = async (txt: string, label: string) => {
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        this.copyHintEl.textContent = `${label} copied!`;
      } catch {
        this.copyHintEl.textContent = 'Copy manually';
      }
    };

    this.el.querySelector('#ps-net-create')!.addEventListener('click', async () => {
      this.setMode('host');
      this.callbacks.onSetLocalName(this.nameInputEl.value);
      this.callbacks.onSetWsUrl(this.wsUrlInputEl.value);
      const token = await this.callbacks.onCreateRoom();
      if (token) this.offerOutEl.value = token;
    });
    this.el.querySelector('#ps-net-copy-code')!.addEventListener('click', () => {
      void copyText(this.roomCodeEl.textContent || '', 'Code');
    });
    this.el.querySelector('#ps-net-copy-link')!.addEventListener('click', () => {
      const link = this.el.dataset.inviteUrl || '';
      void copyText(link, 'Link');
    });
    this.el.querySelector('#ps-net-copy-offer')!.addEventListener('click', () => {
      void copyText(this.offerOutEl.value, 'Invite');
    });
    this.el.querySelector('#ps-net-accept')!.addEventListener('click', async () => {
      await this.callbacks.onAcceptAnswer(this.answerInEl.value);
    });
    this.el.querySelector('#ps-net-join-btn')!.addEventListener('click', async () => {
      this.callbacks.onSetLocalName(this.nameInputEl.value);
      this.callbacks.onSetWsUrl(this.wsUrlInputEl.value);
      await this.callbacks.onJoinByCode(this.joinCodeInputEl.value);
    });
    this.el.querySelector('#ps-net-gen-answer')!.addEventListener('click', async () => {
      this.callbacks.onSetLocalName(this.nameInputEl.value);
      const token = await this.callbacks.onJoinWithOffer(this.offerInEl.value);
      if (token) this.answerOutEl.value = token;
    });
    this.el.querySelector('#ps-net-copy-answer')!.addEventListener('click', () => {
      void copyText(this.answerOutEl.value, 'Answer');
    });

    this.startBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onStartOnlineMatch();
    });
    this.rotateBtn.addEventListener('click', () => {
      this.callbacks.onRotateOnlineChallenger();
    });
    this.disconnectBtn.addEventListener('click', () => {
      this.callbacks.onDisconnectOnline();
      this.offerOutEl.value = '';
      this.answerInEl.value = '';
      this.offerInEl.value = '';
      this.answerOutEl.value = '';
    });
  }

  private async refreshRoomDirectory(): Promise<void> {
    const [rooms, leaderboard] = await Promise.all([
      this.callbacks.onServerListRooms(),
      this.callbacks.onServerLeaderboard(),
    ]);
    this.cachedRooms = rooms;
    this.renderRoomDirectory();
    this.renderLeaderboard(leaderboard);
  }

  private renderLeaderboard(rows: AuthLeaderboardRow[]): void {
    if (!this.open || this.archTab !== 'server') return;
    this.srvLeaderboardEl.replaceChildren();
    if (rows.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'ps-vrm-meta';
      empty.textContent = 'No ranked matches yet. Finish a server match to appear here.';
      this.srvLeaderboardEl.appendChild(empty);
      return;
    }
    for (const entry of rows) {
      const row = document.createElement('div');
      row.className = 'ps-net-roster-row';
      const main = document.createElement('div');
      main.className = 'ps-net-roster-main';
      const name = document.createElement('span');
      name.className = 'ps-net-roster-name';
      name.textContent = '#' + entry.rank + ' · ' + entry.name;
      const detail = document.createElement('span');
      detail.className = 'ps-vrm-meta';
      detail.textContent =
        entry.wins + 'W · ' + entry.losses + 'L · ' +
        entry.winRate.toFixed(0) + '% win rate · ' +
        entry.kills + ' KOs';
      main.append(name, detail);
      row.appendChild(main);
      this.srvLeaderboardEl.appendChild(row);
    }
  }

  private renderRoomDirectory(): void {
    if (!this.open || this.archTab !== 'server') return;
    if (this.cachedRooms.length === 0) {
      this.srvRoomDirEl.innerHTML = `<span class="ps-vrm-meta">No active rooms yet — click Create Room to launch one.</span>`;
      return;
    }
    this.srvRoomDirEl.innerHTML = '';
    for (const r of this.cachedRooms) {
      if (r.anonymous && (r.phase !== 'lobby' || r.players !== 1)) continue;
      const row = document.createElement('div');
      row.className = 'ps-net-roster-row';
      row.innerHTML = `
        <div class="ps-net-roster-main">
          <span class="ps-net-roster-name">${r.code} &middot; ${r.mode.toUpperCase()}</span>
          <span class="ps-vrm-meta">${GAME_PACKS[r.gamePack]?.name ?? r.gamePack} &middot; ${r.players}/${r.maxPlayers} Fighters &middot; ${r.spectators} Spec</span>
        </div>
        <div class="ps-vrm-actions">
          <button class="ps-cal-preset-btn" data-join="${r.code}">Join</button>
          <button class="ps-cal-preset-btn" data-watch="${r.code}">Watch</button>
        </div>
      `;
      row.querySelector('[data-join]')!.addEventListener('click', () => {
        this.callbacks.onSetLocalName(this.nameInputEl.value);
        if (r.anonymous) this.callbacks.onAnonymousDuel(r.code);
        else this.callbacks.onServerJoinRoom(r.code, false);
      });
      if (r.anonymous) row.querySelector('[data-watch]')!.classList.add('hidden');
      row.querySelector('[data-watch]')!.addEventListener('click', () => {
        this.callbacks.onSetLocalName(this.nameInputEl.value);
        this.callbacks.onServerJoinRoom(r.code, true);
      });
      this.srvRoomDirEl.appendChild(row);
    }
  }

  public setArchTab(_tab: 'server' | 'p2p'): void {
    this.archTab = 'server';
    this.serverSectionEl.classList.remove('hidden');
    this.p2pSectionEl.classList.add('hidden');
    this.archP2pBtn.hidden = true;
    this.archServerBtn.className = 'ps-btn-primary';
    void this.refreshRoomDirectory();
  }

  public setMode(m: 'host' | 'join'): void {
    this.p2pMode = m;
    this.hostPaneEl.classList.toggle('hidden', m !== 'host');
    this.joinPaneEl.classList.toggle('hidden', m !== 'join');
    this.tabHostBtn.className = m === 'host' ? 'ps-btn-primary' : 'ps-btn-secondary';
    this.tabJoinBtn.className = m === 'join' ? 'ps-btn-primary' : 'ps-btn-secondary';
  }

  public openWithInvite(roomCode: string, _inviteToken?: string): void {
    this.setArchTab('server');
    if (roomCode) this.srvJoinCodeEl.value = normalizeRoomCode(roomCode);
    this.show();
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
    if (this.archTab === 'server') void this.refreshRoomDirectory();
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
    if (!this.open) return;
    if (
      document.activeElement !== this.nameInputEl &&
      snap.onlineLocalName &&
      this.nameInputEl.value === 'Fighter'
    ) {
      this.nameInputEl.value = snap.onlineLocalName;
    }

    // Close the lobby for every connected client when the authoritative match starts.
    const srv = snap.serverRoom;
    if (this.archTab === 'server' && srv?.connected && srv.phase === 'fighting') {
      this.close();
      return;
    }

    // Server panel rendering
    if (this.archTab === 'server') {
      const srvConnected = !!srv?.connected;
      this.statusPillEl.textContent = srvConnected
        ? `SERVER · ${srv!.rttMs || '--'}ms`
        : (srv?.status || 'idle').toUpperCase();
      this.statusPillEl.className = `ps-net-pill${srvConnected ? ' connected' : srv?.status === 'error' ? ' error' : ''}`;

      this.el.querySelector('#ps-duel-search')!.classList.toggle('hidden', srvConnected || srv?.status === 'connecting');
      const searching = !!srv?.anonymous && srvConnected && srv.phase === 'lobby';
      this.el.querySelector('#ps-search-status')!.classList.toggle('hidden', !searching);
      const busy = searching || srv?.status === 'connecting';
      this.el.querySelector('#ps-custom-options')!.classList.toggle('hidden', busy);
      this.el.querySelector('#ps-room-name-row')!.classList.toggle('hidden', busy);
      this.el.querySelector('#ps-room-privacy')!.classList.toggle('hidden', busy);
      this.el.querySelector('#ps-srv-leave')!.textContent = searching ? 'Cancel search' : 'Leave Room';
      this.srvActiveBoxEl.classList.toggle('hidden', !srvConnected);
      this.srvErrEl.textContent = srv?.error || '';
      this.srvErrEl.classList.toggle('hidden', !srv?.error);

      if (srv && srvConnected) {
        this.srvRoomCodeEl.textContent = srv.roomCode;
        this.srvRoomMetaEl.textContent = `${srv.mode.toUpperCase()} · ${GAME_PACKS[srv.gamePack]?.name.toUpperCase() ?? srv.gamePack} · ${srv.fighters.length}/${srv.maxPlayers} FIGHTERS · ${srv.spectatorCount} SPEC`;
        this.srvTeamSwitchEl.classList.toggle(
          'hidden',
          srv.mode !== '4v4' || srv.selfTeam === 'spectator' || srv.phase !== 'lobby',
        );
        const canHostStart = srv.selfId === srv.hostId && srv.phase === 'lobby';
        const self = srv.fighters.find(f => f.id === srv.selfId);
        const canReady = !canHostStart && srv.phase === 'lobby' && self?.ready !== undefined;
        const waiting = srv.fighters.filter(f => f.id !== srv.hostId && f.ready === false).length;
        this.srvStartBtn.classList.toggle('hidden', !canHostStart && !canReady);
        this.srvStartBtn.disabled = canHostStart && (srv.fighters.length < 2 || waiting > 0);
        if (canReady) this.srvStartBtn.dataset.ready = String(self?.ready);
        else delete this.srvStartBtn.dataset.ready;
        this.srvStartBtn.textContent = canReady ? (self?.ready ? 'Cancel Ready' : 'Ready Up')
          : srv.fighters.length < 2 ? 'Waiting for another fighter'
          : waiting ? `Waiting for ${waiting} to ready up`
          : srv.mode === '4v4' ? 'Start 4v4 Match' : 'Start Match';
        this.srvRosterListEl.innerHTML = '';
        for (const f of srv.fighters) {
          const row = document.createElement('div');
          row.className = `ps-net-roster-row ${f.team === 'red' ? 'challenger' : ''}`;
          row.innerHTML = `
            <div class="ps-net-roster-main">
              <span class="ps-net-roster-name"></span>
              <span class="ps-vrm-meta">${STYLES[f.styleId]?.name || 'Boxing'} &middot; ${f.kills} KO / ${f.deaths} D</span>
            </div>
            <div class="ps-net-roster-right">
              <span class="ps-net-role-tag ${f.team === 'red' ? 'challenger' : 'champion'}">${f.team.toUpperCase()}</span>
              <span class="ps-vrm-meta">${f.id === srv.hostId ? 'HOST' : f.ready === undefined ? 'FIGHTER' : f.ready ? 'READY' : 'WAITING'}</span>
            </div>
          `;
          row.querySelector('.ps-net-roster-name')!.textContent = f.name + (f.id === srv.selfId ? ' (You)' : '');
          this.srvRosterListEl.appendChild(row);
        }
      }
      return;
    }

    // Direct P2P panel rendering
    const st = snap.onlineStatus || 'idle';
    const connected = st === 'connected';
    this.statusPillEl.textContent = connected
      ? `LIVE · ${snap.onlineRttMs || '--'}ms`
      : st.replace('_', ' ').toUpperCase();
    this.statusPillEl.className = `ps-net-pill${connected ? ' connected' : st === 'error' ? ' error' : ''}`;

    const stepLevel =
      connected
        ? 4
        : st === 'connecting'
          ? 3
          : st === 'waiting_answer' || st === 'joining'
            ? 2
            : st === 'creating'
              ? 1
              : 0;
    this.stepEls.forEach((el, idx) => {
      el.classList.toggle('done', idx + 1 < stepLevel || connected);
      el.classList.toggle('active', !connected && idx + 1 === stepLevel);
    });

    const hasRoom = !!snap.onlineRoomCode;
    this.roomCodeBoxEl.classList.toggle('hidden', !hasRoom);
    if (hasRoom) this.roomCodeEl.textContent = snap.onlineRoomCode;
    this.el.dataset.inviteUrl = snap.onlineInviteUrl || '';

    if (snap.onlineOfferToken && this.p2pMode === 'host' && !this.offerOutEl.value) {
      this.offerOutEl.value = snap.onlineOfferToken;
    }
    if (snap.onlineAnswerToken && this.p2pMode === 'join' && !this.answerOutEl.value) {
      this.answerOutEl.value = snap.onlineAnswerToken;
    }

    const showRoster = hasRoom && (snap.onlineRoster.length > 0 || connected);
    this.peerCardEl.classList.toggle('hidden', !showRoster);
    if (showRoster) {
      const roster = snap.onlineRoster;
      this.rosterCountEl.textContent = `${roster.length} / ${snap.onlineMaxPlayers} Fighters`;
      this.rosterListEl.innerHTML = '';
      let queueNum = 1;
      for (const m of roster) {
        const row = document.createElement('div');
        row.className = `ps-net-roster-row ${m.role}`;
        const roleLabel =
          m.role === 'champion'
            ? 'HOST · CHAMPION'
            : m.role === 'challenger'
              ? 'ACTIVE CHALLENGER'
              : `NEXT UP #${queueNum++}`;
        const styleName = STYLES[m.styleId]?.name || 'Boxing';
        row.innerHTML = `
          <div class="ps-net-roster-main">
            <span class="ps-net-roster-name">${m.name}${m.isSelf ? ' (You)' : ''}</span>
            <span class="ps-vrm-meta">${styleName} &middot; ${m.wins}W</span>
          </div>
          <div class="ps-net-roster-right">
            <span class="ps-net-role-tag ${m.role}">${roleLabel}</span>
            <span class="ps-vrm-meta">${m.role === 'champion' ? 'HOST' : `${m.rttMs || '--'}ms`}</span>
          </div>
        `;
        this.rosterListEl.appendChild(row);
      }
    }

    if (snap.onlineError && this.p2pMode === 'join' && !this.manualDetailsEl.open && st === 'error') {
      this.manualDetailsEl.open = true;
    }
    this.errEl.textContent = snap.onlineError;
    this.errEl.classList.toggle('hidden', !snap.onlineError);

    this.startBtn.classList.toggle('hidden', !connected || snap.onlineRole !== 'host');
    this.rotateBtn.classList.toggle(
      'hidden',
      !connected || snap.onlineRole !== 'host' || snap.onlineRoster.length < 3,
    );
    this.disconnectBtn.classList.toggle('hidden', st === 'idle');
  }

  public dispose(): void {
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.el.remove();
  }
}
