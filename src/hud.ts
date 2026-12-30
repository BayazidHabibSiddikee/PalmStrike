import { STATIC_BETA, ANONYMOUS_BETA } from './game/releaseProfile.ts';
import { FIGHT_VIEWPOINTS, fightViewpointLabel, nextFightViewpoint, normalizeFightViewpoint, type FightViewpoint } from './game/fightViewpoint.ts';
import { cameraReadinessMessage, cameraStartupHelp } from './input/cameraStartup.ts';
import type { PracticeControl } from './input/localPractice.ts';
import { normalizeGraphicsProfile, type GraphicsProfile } from './game/graphicsProfile.ts';
import { AuthLeaderboardRow, AuthRoomSummary, ServerRoomMode, TeamSide } from './authoritativeClient.ts';
import {
  ARENA_ORDER, SELECTABLE_ARENAS,
  ARENAS,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  STYLE_ORDER,
  STYLES,
} from './constants.ts';
import { getLocalDateKey } from './dailyTrial.ts';
import { GAME_PACK_ORDER, GAME_PACKS, GamePackId } from './platform/gamePack.ts';
import { DEFAULT_CALIBRATION } from './storage.ts';
import {
  AIState,
  ArenaId,
  CombatSnapshot,
  CustomAbilityDef,
  DifficultyId,
  FighterProfile,
  FighterStyleId,
  FloatingPopupEvent,
  GamePhase,
  GestureCalibration,
  MoveType,
} from './types.ts';

import { AbilityDesignerModal } from './abilityDesignerModal.ts';
import { FighterRosterModal } from './rosterModal.ts';
import { VrmStudioModal } from './vrmStudioModal.ts';
import { OnlineRoomModal } from './onlineRoomModal.ts';
import { REPLAY_CAMERA_OPTIONS, ReplayCameraAngle } from './replay.ts';
import { ReplayVaultModal } from './replayModal.ts';

export interface VoiceChatUiState {
  status: 'off' | 'connecting' | 'live' | 'error';
  joined: boolean;
  muted: boolean;
  participants: number;
  message: string;
}

export interface HudCallbacks {
  onFindOpponent: () => void;
  onCancelMatchmaking: () => void;
  onStartDuel: (arenaId: ArenaId) => void;
  onStartArcade: () => void;
  onStartTraining: () => void;
  onStartManualPractice: () => void;
  onPracticeControl: (owner: string, action: PracticeControl, down: boolean) => void;
  onStartDailyTrial: () => void;
  onSelectDifficulty: (diff: DifficultyId) => void;
  onSelectGamePack: (pack: GamePackId) => void;
  onUpdateCustomAbilities: (abilities: CustomAbilityDef[]) => void;
  onSelectArena: (arenaId: ArenaId) => void;
  onSelectStyle: (styleId: FighterStyleId) => void;
  onUpdateFighterProfile: (profile: FighterProfile) => void;
  onToggleCamera: () => void;
  onToggleVoiceChat: () => void;
  onLeaveVoiceChat: () => void;
  getVoiceChatState: () => VoiceChatUiState;
  onToggleMute: () => void;
  onSfxVolumeChange: (val: number) => void;
  onAmbianceVolumeChange: (val: number) => void;
  onTogglePause: () => void;
  onSendDuelChat?: (text:string)=>boolean;
  onResume: () => void;
  onReturnTitle: () => void;
  onRematch: () => void;
  onNextArena: () => void;
  onSensitivityChange: (val: number) => void;
  onCalibrationChange: (cal: GestureCalibration) => void;
  onToggleExplore: () => void;
  onPipCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  onTutorialVisibilityChange: (open: boolean) => void;
  onTutorialStepComplete: (move: MoveType) => void;
  onFightViewpointChange: (view: FightViewpoint) => void;
  onGraphicsProfileChange: (profile: GraphicsProfile) => void;
  onSettingsVisibilityChange: (open: boolean) => void;
  onTestAudio: () => void;
  onLoadVrm: (slot: 'p1' | 'p2', file: File) => Promise<void>;
  onLoadVrmUrl: (slot: 'p1' | 'p2', url: string, expectedDigest?: string) => Promise<void>;
  onToggleAutoAiVrm: (enabled: boolean) => void;
  onToggleAutoPlayerVrm: (enabled: boolean) => void;
  onResetVrm: (slot: 'p1' | 'p2') => void;
  onCreateOnlineRoom: () => Promise<string>;
  onJoinOnlineByCode: (roomCode: string) => Promise<boolean>;
  onJoinOnlineOffer: (offerToken: string) => Promise<string>;
  onAcceptOnlineAnswer: (answerToken: string) => Promise<boolean>;
  onSetOnlineName: (name: string) => void;
  onSetOnlineWsUrl: (url: string) => void;
  onStartOnlineMatch: () => void;
  onRotateOnlineChallenger: () => void;
  onDisconnectOnline: () => void;
  onServerCreateRoom: (mode: ServerRoomMode, gamePack: GamePackId) => void;
  onServerJoinRoom: (roomCode: string, spectate: boolean) => void;
  onServerSwitchTeam: (team: TeamSide) => void;
  onServerStartMatch: () => void;
  onServerReopenLobby: () => void;
  onServerLeaveRoom: () => void;
  onServerListRooms: () => Promise<AuthRoomSummary[]>;
  onServerLeaderboard: () => Promise<AuthLeaderboardRow[]>;
  onStudioOverlayChange: (open: boolean) => void;
  onOnlineRoomVisibilityChange: (open: boolean) => void;
  onWatchReplay: (id: string) => void;
  onToggleReplayStar: (id: string) => void;
  onDeleteReplay: (id: string) => void;
  onReplayTogglePlay: () => void;
  onReplaySeek: (timeSec: number) => void;
  onReplaySpeed: (speed: number) => void;
  onReplayCameraAngle: (angle: ReplayCameraAngle) => void;
  onReplayRetryCast: () => void;
  onReplayExit: () => void;
  onReplayCaptureToggle: () => void;
}

type CalWizardPhase = 'idle' | 'fist' | 'punch' | 'done';

const CAL_PRESETS: Array<{
  id: string;
  label: string;
  cal: GestureCalibration;
}> = [
  {
    id: 'close',
    label: 'Close Desk',
    cal: {
      punchVelocityThreshold: 0.68,
      depthThrustThreshold: 0.5,
      fistCurlThreshold: 1.03,
      palmOpenThreshold: 1.15,
    },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    cal: { ...DEFAULT_CALIBRATION },
  },
  {
    id: 'far',
    label: 'Far / Room',
    cal: {
      punchVelocityThreshold: 0.39,
      depthThrustThreshold: 0.3,
      fistCurlThreshold: 1.14,
      palmOpenThreshold: 1.08,
    },
  },
  {
    id: 'dim',
    label: 'Low Light',
    cal: {
      punchVelocityThreshold: 0.46,
      depthThrustThreshold: 0.34,
      fistCurlThreshold: 1.19,
      palmOpenThreshold: 1.06,
    },
  },
];

interface TutorialStepDef {
  move: MoveType;
  short: string;
  title: string;
  instruction: string;
  iconSvg: string;
}

const TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    move: MoveType.LEFT_PUNCH,
    short: 'Jab',
    title: 'Left Jab',
    instruction: 'Curl your left fingers into a fist and punch forward toward the screen.',
    iconSvg: `<svg viewBox="0 0 64 64" width="44" height="44" fill="none" stroke="#5fb8ff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="18" y="24" width="26" height="22" rx="6" fill="rgba(95,184,255,0.16)"/><path d="M24 24v-6a3 3 0 0 1 6 0v6M30 24v-7a3 3 0 0 1 6 0v7M36 24v-5a3 3 0 0 1 6 0v5"/><path d="M18 34h-5a3 3 0 0 0 0 6h5"/><path d="M12 16l8-6M8 24h6" stroke="#f7dc9b"/></svg>`,
  },
  {
    move: MoveType.RIGHT_PUNCH,
    short: 'Cross',
    title: 'Right Cross',
    instruction: 'Clench your right fist and drive a fast straight punch forward.',
    iconSvg: `<svg viewBox="0 0 64 64" width="44" height="44" fill="none" stroke="#ff7a48" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="24" width="26" height="22" rx="6" fill="rgba(255,122,72,0.16)"/><path d="M22 24v-5a3 3 0 0 1 6 0v5M28 24v-7a3 3 0 0 1 6 0v7M34 24v-6a3 3 0 0 1 6 0v6"/><path d="M46 34h5a3 3 0 0 1 0 6h-5"/><path d="M52 16l-8-6M56 24h-6" stroke="#f7dc9b"/></svg>`,
  },
  {
    move: MoveType.BLOCK,
    short: 'Block',
    title: 'Open Palm Block',
    instruction: 'Spread either hand wide open in front of your chest to raise your guard.',
    iconSvg: `<svg viewBox="0 0 64 64" width="44" height="44" fill="none" stroke="#38c29a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 31V18a2.5 2.5 0 0 1 5 0v11M26 28V12a2.5 2.5 0 0 1 5 0v16M31 28V11a2.5 2.5 0 0 1 5 0v17M36 29V15a2.5 2.5 0 0 1 5 0v16M41 34l5-6a2.5 2.5 0 0 1 4 3l-8 14c-2.5 4.5-6.5 7-11.5 7H27c-5.5 0-9-4.5-9-10V31a3 3 0 0 1 3-3" fill="rgba(56,194,154,0.14)"/></svg>`,
  },
  {
    move: MoveType.STRONG_GUARD,
    short: 'Guard',
    title: 'Cross Guard',
    instruction: 'Bring both hands close together in front of your chest to block heavy strikes.',
    iconSvg: `<svg viewBox="0 0 64 64" width="44" height="44" fill="none" stroke="#f7dc9b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 46L44 16M48 46L20 16" stroke-width="5" stroke-opacity="0.35"/><path d="M16 46L44 16M48 46L20 16"/><path d="M32 8l18 8v15c0 12-8 20-18 25-10-5-18-13-18-25V16l18-8z" stroke-opacity="0.6" fill="rgba(247,220,155,0.08)"/></svg>`,
  },
  {
    move: MoveType.HEAVY_STRIKE,
    short: 'Kick',
    title: 'Guard Break Kick',
    instruction: 'Keep your feet still. Raise the index and middle fingers of either hand, curl the other two fingers, and hold for 0.15 seconds. Release the V-sign to repeat.',
    iconSvg: `<svg viewBox="0 0 64 64" width="44" height="44" fill="none" stroke="#f7dc9b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="27" cy="10" r="5"/><path d="M27 16l-3 16 10 5 18-9M24 32l-6 23M25 20L13 28M28 21l12 3"/><path d="M47 17l7-5M51 38l8 2" stroke="#ff7a48"/></svg>`,
  },
  {
    move: MoveType.SPECIAL,
    short: 'Special',
    title: 'Palmstorm Special',
    instruction: 'When Chi is ready, hold both closed fists still, side-by-side and uncrossed at chest height for 0.3 seconds. Open or lower a hand, then repeat for the second cast.',
    iconSvg: `<svg viewBox="0 0 64 64" width="44" height="44" fill="none" stroke="#fff0b3" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="32" cy="30" r="18" fill="rgba(247,220,155,0.14)" stroke="#f7dc9b"/><path d="M32 6v6M32 48v6M8 30h6M50 30h6M15 13l4 4M45 43l4 4M49 13l-4 4M19 43l-4 4"/><rect x="19" y="25" width="11" height="11" rx="3" fill="rgba(95,184,255,0.35)" stroke="#5fb8ff"/><rect x="34" y="25" width="11" height="11" rx="3" fill="rgba(255,122,72,0.35)" stroke="#ff7a48"/></svg>`,
  },
];

const LOGO_SVG = `
<svg class="ps-logo-lockup" viewBox="0 0 640 132" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="PalmStrike">
  <defs>
    <linearGradient id="psGold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff0c4"/>
      <stop offset="52%" stop-color="#e8c272"/>
      <stop offset="100%" stop-color="#b87e28"/>
    </linearGradient>
    <linearGradient id="psSeal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e5503e"/>
      <stop offset="100%" stop-color="#8f1e18"/>
    </linearGradient>
  </defs>
  <!-- Brush-stroke crescent behind emblem -->
  <path d="M40 94 Q320 124 600 88" fill="none" stroke="url(#psGold)" stroke-width="2.5" stroke-opacity="0.55"/>
  <!-- Vermilion martial seal icon -->
  <g transform="translate(56, 20)">
    <rect x="0" y="0" width="68" height="68" rx="6" fill="url(#psSeal)" stroke="#f7dc9b" stroke-width="2"/>
    <path d="M34 15 C30 15 28 20 28 24 L28 34 L22 30 C19 28 15 31 17 35 L25 49 C28 54 32 56 38 56 C46 56 51 50 51 42 L51 24 C51 20 47 20 46 24 L46 31 L44 31 L44 19 C44 15 39 15 39 19 L39 29 L37 29 L37 17 C37 14 35 15 34 15 Z" fill="#fff0d4"/>
  </g>
  <!-- Display Wordmark -->
  <text x="148" y="68" font-family="Cinzel, Georgia, serif" font-weight="800" font-size="60" letter-spacing="5" fill="url(#psGold)">PALMSTRIKE</text>
  <text x="152" y="96" font-family="JetBrains Mono, monospace" font-weight="600" font-size="13" letter-spacing="7" fill="#f5efe3" fill-opacity="0.82">THE GESTURE ARENA</text>
</svg>
`;

export class GameHUD {
  private readonly root: HTMLDivElement;
  private readonly callbacks: HudCallbacks;

  private titleEl!: HTMLDivElement;
  private hudLayerEl!: HTMLDivElement;
  private modalEl!: HTMLDivElement;

  // Title controls
  private titleCamBtn!: HTMLButtonElement;
  private arenaStripEl!: HTMLDivElement;
  private readonly titleArenaButtons = new Map<ArenaId, HTMLButtonElement>();
  private titleStatsEl!: HTMLDivElement;

  // HUD elements
  private pNameEl!: HTMLSpanElement;
  private pHpNumEl!: HTMLSpanElement;
  private pHpFillEl!: HTMLDivElement;
  private pHpTrailEl!: HTMLDivElement;
  private pChiFillEl!: HTMLDivElement;

  private eNameEl!: HTMLSpanElement;
  private eHpNumEl!: HTMLSpanElement;
  private eHpFillEl!: HTMLDivElement;
  private eHpTrailEl!: HTMLDivElement;
  private eAiTagEl!: HTMLDivElement;
  private eChiTrackEl!: HTMLDivElement;
  private eChiFillEl!: HTMLDivElement;
  private pRoundPipsEl!: HTMLDivElement;
  private eRoundPipsEl!: HTMLDivElement;
  private pFinisherEl!: HTMLSpanElement;
  private pBranchBarEl!: HTMLDivElement;
  private pBranchTimerEl!: HTMLDivElement;
  private dangerEl!: HTMLDivElement;
  private roundBannerEl!: HTMLDivElement;
  private roundBannerTextEl!: HTMLDivElement;
  private popupLayerEl!: HTMLDivElement;
  private bossBarTopEl!: HTMLDivElement;
  private bossBarBottomEl!: HTMLDivElement;
  private diffBtns = new Map<DifficultyId, HTMLButtonElement>();
  private packCards = new Map<GamePackId, HTMLButtonElement>();
  private titleTabBtns = new Map<'battle' | 'loadout' | 'online', HTMLButtonElement>();
  private titleTabPanes = new Map<'battle' | 'loadout' | 'online', HTMLDivElement>();
  private activeTitleTab: 'battle' | 'loadout' | 'online' | null = STATIC_BETA ? null : 'battle';
  private titleLoadoutSummaryEl!: HTMLDivElement;
  private modalTauntEl!: HTMLParagraphElement;
  private lastRoundBanner = '';
  private pGuardFillEl!: HTMLDivElement;
  private eGuardFillEl!: HTMLDivElement;
  private pRoutePipsEl!: HTMLDivElement;
  private modePillEl!: HTMLDivElement;
  private customProgPillEl!: HTMLDivElement;
  private damageVignetteEl!: HTMLDivElement;
  private startDailyBtn!: HTMLButtonElement;
  private dailyCardEl!: HTMLDivElement;
  private dailyStageLblEl!: HTMLSpanElement;
  private dailyTimerLblEl!: HTMLSpanElement;
  private dailyTimerFillEl!: HTMLDivElement;
  private dailyStepsEl!: HTMLDivElement;
  private lastDailyKey = '';
  private rosterModal!: FighterRosterModal;
  private abilityModal!: AbilityDesignerModal;
  private vrmModal!: VrmStudioModal;
  private onlineModal!: OnlineRoomModal;
  private replayModal!: ReplayVaultModal;
  private openReplaysBtn!: HTMLButtonElement;
  private openAbilitiesBtn!: HTMLButtonElement;
  private replayBarEl!: HTMLDivElement;
  private replayTitleEl!: HTMLSpanElement;
  private replayShotEl!: HTMLSpanElement;
  private replayPlayBtn!: HTMLButtonElement;
  private replayTimeEl!: HTMLSpanElement;
  private replaySeekEl!: HTMLInputElement;
  private replayMarkersEl!: HTMLDivElement;
  private replaySpeedBtns = new Map<number, HTMLButtonElement>();
  private replayCamBtns = new Map<ReplayCameraAngle, HTMLButtonElement>();
  private lastReplayMarkersKey = '';
  private replaySeeking = false;

  private roundLblEl!: HTMLSpanElement;
  private timerValEl!: HTMLSpanElement;
  private arenaSubEl!: HTMLSpanElement;

  private calloutTextEl!: HTMLDivElement;
  private calloutFxEl!: HTMLDivElement;
  private comboBoxEl!: HTMLDivElement;
  private comboNumEl!: HTMLSpanElement;
  private comboLabelEl!: HTMLSpanElement;
  private comboFxEl!: HTMLDivElement;
  private lastCalloutId = -1;
  private lastComboCount = 0;
  private lastHitsLanded = 0;
  private calloutHideTimer: number | null = null;
  private fxTimers = new Set<number>();

  private practicePadEl!: HTMLDivElement;
  private trainingCardEl!: HTMLDivElement;
  private trRows: Record<string, HTMLDivElement> = {};
  private sensInput!: HTMLInputElement;

  private pipCardEl!: HTMLDivElement;
  private pipCanvasEl!: HTMLCanvasElement;
  private pipStatusEl!: HTMLSpanElement;
  private pipGestureEl!: HTMLSpanElement;
  private pipHandsEl!: HTMLSpanElement;

  private dockAnchorEl!: HTMLDivElement;
  private dockToggleBtn!: HTMLButtonElement;
  private dockCamBtn!: HTMLButtonElement;
  private dockMuteBtn!: HTMLButtonElement;
  private dockModeBtn!: HTMLButtonElement;
  private voiceControlEl!: HTMLDivElement;
  private voiceMicBtn!: HTMLButtonElement;
  private voiceLeaveBtn!: HTMLButtonElement;
  private voiceStatusEl!: HTMLSpanElement;
  private dockStyleBtns = new Map<FighterStyleId, HTMLButtonElement>();
  private dockArenaBtns = new Map<ArenaId, HTMLButtonElement>();
  private dockCollapsed = false;
  private pipVisible = false;

  // Modal elements
  private modalTitleEl!: HTMLHeadingElement;
  private modalSubEl!: HTMLParagraphElement;
  private modalUnlockEl!: HTMLDivElement;
  private modalStatsEl!: HTMLDivElement;
  private modalActionsEl!: HTMLDivElement;
  private lastRenderedModalKey = '';

  // Title-screen interactive gesture tutorial
  private tutorialEl!: HTMLDivElement;
  private tutCanvasEl!: HTMLCanvasElement;
  private tutCamOverlayEl!: HTMLDivElement;
  private tutCamOverlayMsgEl!: HTMLParagraphElement;
  private tutCamToggleBtn!: HTMLButtonElement;
  private tutSensInput!: HTMLInputElement;
  private tutSensValEl!: HTMLSpanElement;
  private tutLeftPoseEl!: HTMLSpanElement;
  private tutRightPoseEl!: HTMLSpanElement;
  private tutLeftFillEl!: HTMLDivElement;
  private tutRightFillEl!: HTMLDivElement;
  private tutStepperBtns: HTMLButtonElement[] = [];
  private tutStepBodyEl!: HTMLDivElement;
  private tutCompleteEl!: HTMLDivElement;
  private tutIconEl!: HTMLDivElement;
  private tutStepTagEl!: HTMLSpanElement;
  private tutStepNameEl!: HTMLHeadingElement;
  private tutStepDescEl!: HTMLParagraphElement;
  private tutCoachEl!: HTMLDivElement;
  private tutPrevBtn!: HTMLButtonElement;
  private tutSkipBtn!: HTMLButtonElement;
  private tutorialOpen = false;
  private tutorialStepIndex = 0;
  private tutorialCompleted = new Set<MoveType>();
  private tutorialFlashMsg = '';
  private tutorialAdvanceTimer: number | null = null;
  private lastSnapCache: CombatSnapshot | null = null;

  // Settings & Real-Time Gesture Calibration Overlay
  private settingsEl!: HTMLDivElement;
  private calCanvasEl!: HTMLCanvasElement;
  private calCamOverlayEl!: HTMLDivElement;
  private calCamMsgEl!: HTMLParagraphElement;
  private calCamToggleBtn!: HTMLButtonElement;
  private calLightValEl!: HTMLSpanElement;
  private calDistValEl!: HTMLSpanElement;
  private calLeftVelValEl!: HTMLSpanElement;
  private calRightVelValEl!: HTMLSpanElement;
  private calCurlValEl!: HTMLSpanElement;
  private calLeftVelFillEl!: HTMLDivElement;
  private calRightVelFillEl!: HTMLDivElement;
  private calCurlFillEl!: HTMLDivElement;
  private calLeftVelMarkEl!: HTMLDivElement;
  private calRightVelMarkEl!: HTMLDivElement;
  private calCurlMarkEl!: HTMLDivElement;
  private fightViewpointSelect!: HTMLSelectElement;
  private fightViewpointBtn!: HTMLButtonElement;
  private compactViewMenu?: HTMLDetailsElement;
  private compactPracticeGuide?: HTMLDetailsElement;
  private lastDuelChatId='';
  private lastChatRenderKey='';
  private practiceViewpointBtn!: HTMLButtonElement;
  private graphicsProfileSelect!: HTMLSelectElement;
  private settingsSensitivitySlider!: HTMLInputElement;
  private settingsSensitivityValueEl!: HTMLSpanElement;
  private settingsCameraStatusEl!: HTMLSpanElement;
  private calPunchSlider!: HTMLInputElement;
  private calThrustSlider!: HTMLInputElement;
  private calFistSlider!: HTMLInputElement;
  private calPalmSlider!: HTMLInputElement;
  private calPunchValEl!: HTMLSpanElement;
  private calThrustValEl!: HTMLSpanElement;
  private calFistValEl!: HTMLSpanElement;
  private calPalmValEl!: HTMLSpanElement;
  private calPresetBtns = new Map<string, HTMLButtonElement>();
  private calWizardEl!: HTMLDivElement;
  private calWizardTextEl!: HTMLDivElement;
  private calWizardFillEl!: HTMLDivElement;
  private calWizardBtn!: HTMLButtonElement;
  private calMuteBtn!: HTMLButtonElement;
  private calSfxSlider!: HTMLInputElement;
  private calSfxValEl!: HTMLSpanElement;
  private calAmbSlider!: HTMLInputElement;
  private calAmbValEl!: HTMLSpanElement;
  private settingsOpen = false;
  private staticEntryPractice = false;
  private staticEntryOnline = false;
  private calWizardPhase: CalWizardPhase = 'idle';
  private calWizardStartMs = 0;
  private calFistSamples: number[] = [];
  private calPeakSpeed = 0;
  private calPeakThrust = 0;
  private calWizardSummary = '';

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.id = 'ps-ui-root';
    document.body.appendChild(this.root);
    this.buildDOM();
  }

  private buildDOM(): void {
    // TITLE SCREEN (Tabbed Mode Hub keeping Quick-Play front and center)
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'ps-title-screen' + (STATIC_BETA ? ' ps-simple-title' : '');
    this.titleEl.innerHTML = `
      <div class="ps-title-top">
        <div class="ps-brand-lockup" aria-label="PalmStrike">
          <span class="ps-brand-mark" aria-hidden="true">P</span>
          <span class="ps-brand-type">
            <strong>PALMSTRIKE</strong>
            <small>THE GESTURE ARENA</small>
          </span>
        </div>
        <div class="ps-title-top-right">
          <div class="ps-title-badge"><span class="ps-status-dot"></span> HAND TRACKING REQUIRED</div>
          <div class="ps-title-badge" id="ps-title-stats" aria-live="polite">WINS 0 &middot; BEST 0</div>
          ${STATIC_BETA ? '' : '<button class="ps-btn-secondary ps-settings-shortcut" id="ps-open-settings" type="button">Settings</button>'}
        </div>
      </div>

      <main class="ps-title-center">
        <section class="ps-title-hero" aria-labelledby="ps-title-heading">
          <div class="ps-hero-kicker">
            <span class="ps-kicker-line"></span>
            <span>REAL-TIME GESTURE COMBAT</span>
            <span class="ps-kicker-index">01 / ENTER THE ARENA</span>
          </div>
          <h1 class="ps-sr-only" id="ps-title-heading">PalmStrike: The Gesture Arena</h1>
          ${LOGO_SVG}
          <p class="ps-tagline">Your hands are the controller. Read your opponent, master your timing, and fight your way to the top.</p>

          <div class="ps-hero-cta-row">
            <button class="ps-btn-primary ps-hero-play" id="ps-start-duel" type="button">
              <span class="ps-hero-play-icon" aria-hidden="true">&#9654;</span>
              <span id="ps-enter-label">Enter Arena</span>
            </button>
            ${ANONYMOUS_BETA ? '<button class="ps-btn-primary" id="ps-find-opponent" type="button">Find Opponent</button>' : ''}
            ${STATIC_BETA ? '<button class="ps-btn-secondary" id="ps-camera-practice" type="button">Practice</button><button class="ps-btn-secondary" id="ps-open-tutorial" type="button">How to play</button><button class="ps-btn-secondary" id="ps-open-settings" type="button">Settings</button>' : '<button class="ps-btn-secondary ps-hero-camera" id="ps-title-cam" type="button">Enable Camera</button>'}
          </div>

          <div class="ps-camera-setup" id="ps-camera-setup"${STATIC_BETA ? ' hidden' : ''}>
            <div class="ps-camera-ready" id="ps-camera-ready" role="status" aria-live="polite">Camera off · enable to fight</div>
            ${STATIC_BETA ? '<div id="ps-title-preview"></div><p id="ps-camera-help">Show your hands in good light. Your camera stays on this device.</p><button class="ps-btn-secondary ps-hero-camera" id="ps-title-cam" type="button">Enable Camera</button>' : ''}
          </div>
          ${ANONYMOUS_BETA ? '<p id="ps-matchmaking-status" role="status" aria-live="polite" class="ps-simple-mode"></p><button class="ps-btn-secondary" id="ps-cancel-matchmaking" type="button" hidden>Cancel search</button>' : STATIC_BETA ? '<p class="ps-simple-mode">Solo beta · Random arena</p>' : ''}
          <p class="ps-landscape-hint">Phone players: turn your phone sideways for combat.</p>
          <p class="ps-camera-note"><span class="ps-status-dot"></span> ${ANONYMOUS_BETA ? 'Random opponents. No account, no microphone, and your camera stays on this device.' : STATIC_BETA ? 'Camera-controlled solo beta. Your camera is processed on your device. Cloud multiplayer is paused pending hosting-plan verification.' : 'Camera-controlled anonymous fights. Your camera is processed on your device; opponents see your fighter, not your video.'}</p>

          <div class="ps-title-features" aria-label="Game features">
            <span>WEBCAM GESTURES</span>
            <span>ADAPTIVE AI</span>
            <span>${ANONYMOUS_BETA ? 'ANONYMOUS DUELS' : STATIC_BETA ? 'SOLO CAMERA BETA' : 'ONLINE ROOMS'}</span>
          </div>
        </section>

        <section class="ps-title-menu" aria-label="Main game menu" ${STATIC_BETA ? 'hidden inert' : ''}>
          <div class="ps-menu-heading">
            <div>
              <span class="ps-menu-eyebrow">YOUR NEXT MATCH</span>
              <h2>Choose your fight</h2>
            </div>
            <span class="ps-player-count"><span class="ps-status-dot"></span> ${STATIC_BETA ? 'SOLO BETA' : '1&ndash;8 PLAYERS'}</span>
          </div>

          <div class="ps-title-summary" id="ps-title-summary">HAND COMBAT &middot; BOXING &middot; TRAINING VILLAGE</div>

          <div class="ps-title-hub">
            <div class="ps-hub-tabs" role="tablist" aria-label="Game menu sections">
              <button class="ps-hub-tab ${STATIC_BETA ? '' : 'active'}" id="ps-tab-battle" data-hub-tab="battle" role="tab" aria-selected="${!STATIC_BETA}" aria-controls="ps-pane-battle" type="button">${STATIC_BETA ? 'Arena & modes' : 'Play'}</button>
              <button class="ps-hub-tab" id="ps-tab-loadout" data-hub-tab="loadout" role="tab" aria-selected="false" aria-controls="ps-pane-loadout" type="button" tabindex="-1">${STATIC_BETA ? 'Styles' : 'Fighters'}</button>
              <button class="ps-hub-tab" id="ps-tab-online" data-hub-tab="online" role="tab" aria-selected="false" aria-controls="ps-pane-online" type="button" tabindex="-1">${STATIC_BETA ? 'Extras' : 'Connect'}</button>
            </div>

            <div class="ps-hub-pane ${STATIC_BETA ? 'hidden' : ''}" data-hub-pane="battle" id="ps-pane-battle" role="tabpanel" aria-labelledby="ps-tab-battle" aria-hidden="${STATIC_BETA}">
              <div class="ps-panel-label-row">
                <span>QUICK START</span>
                <span>SOLO &middot; LOCAL</span>
              </div>
              <div class="ps-hub-btn-row">
                <button class="ps-btn-secondary" id="ps-start-arcade" type="button" aria-label="Arcade Ladder, random combat style each stage" title="Random combat style each stage"><span class="ps-mode-icon" aria-hidden="true">01</span> Arcade Ladder · Random Loadout</button>
                <button class="ps-btn-secondary" id="ps-start-daily" type="button"><span class="ps-mode-icon" aria-hidden="true">02</span> Daily Trial</button>
                  <button class="ps-btn-secondary" id="ps-start-training" type="button"><span class="ps-mode-icon" aria-hidden="true">04</span> Gesture Training</button>

              </div>
              <div class="ps-title-diff-row" id="ps-diff-row">
                <span class="ps-diff-lbl">DIFFICULTY</span>
              </div>
              <div class="ps-panel-label-row ps-arena-label-row">
                <span>CHOOSE AN ARENA</span>
                <span>5 COMBAT MAPS</span>
              </div>
              <div class="ps-arena-strip" id="ps-arena-strip"></div>
              <details class="ps-optional-practice"><summary>Optional local controls</summary><button class="ps-btn-secondary" id="ps-start-practice" type="button">Practice without camera (unscored)</button></details>
            </div>

            <div class="ps-hub-pane hidden" data-hub-pane="loadout" id="ps-pane-loadout" role="tabpanel" aria-labelledby="ps-tab-loadout" aria-hidden="true">
              <div class="ps-panel-label-row">
                <span>FIGHTING STYLE</span>
                <span>MAKE IT YOURS</span>
              </div>
              <div class="ps-pack-grid" id="ps-pack-grid"></div>
              <div class="ps-hub-btn-row">
                ${STATIC_BETA ? '' : '<button class="ps-btn-secondary" id="ps-open-roster" type="button">Fighter Roster</button>'}
                <button class="ps-btn-secondary" id="ps-open-abilities" type="button">Ability Designer</button>
                ${STATIC_BETA ? '' : '<button class="ps-btn-secondary" id="ps-open-vrm" type="button">VRM Studio</button>'}
              </div>
            </div>

            <div class="ps-hub-pane hidden" data-hub-pane="online" id="ps-pane-online" role="tabpanel" aria-labelledby="ps-tab-online" aria-hidden="true">
              <div class="ps-panel-label-row">
                <span>PLAY TOGETHER</span>
                <span>ROOMS &amp; COMMUNITY</span>
              </div>
              <div class="ps-hub-btn-row">
                <button class="ps-btn-secondary ps-online-primary" id="ps-open-online" type="button" ${STATIC_BETA ? 'disabled' : ''}>${STATIC_BETA ? 'Multiplayer paused <span>Solo camera beta</span>' : 'Online Rooms <span>4v4 / 8-player Royale</span>'}</button>
                <button class="ps-btn-secondary" id="ps-open-replays" type="button">Battle Replays</button>
                ${STATIC_BETA ? '' : '<button class="ps-btn-secondary" id="ps-open-tutorial" type="button">Gesture Tutorial</button>'}
              </div>
              <p class="ps-hub-note">${STATIC_BETA ? 'Review saved fights or tune hand tracking. Multiplayer requires a separately verified free hosting plan.' : 'Create a room, invite friends with a code, review saved fights, or tune your hand-tracking setup.'}</p>
            </div>
          </div>
        </section>
      </main>

      <footer class="ps-title-footer">
        <p class="ps-control-hint">BOTH OPEN PALMS · MOVE &nbsp; FIST THRUST · PUNCH &nbsp; ONE OPEN PALM · BLOCK &nbsp; HANDS TOGETHER · GUARD &nbsp; TWO-FINGER V · KICK &nbsp; FULL CHI + BOTH FISTS HIGH · MAGIC</p>
        <span class="ps-footer-note">HAND GESTURES ONLY</span>
      </footer>
    `;
    this.root.appendChild(this.titleEl);

    this.titleStatsEl = this.titleEl.querySelector('#ps-title-stats')!;
    this.arenaStripEl = this.titleEl.querySelector('#ps-arena-strip')!;
    this.titleCamBtn = this.titleEl.querySelector('#ps-title-cam')!;
    this.titleLoadoutSummaryEl = this.titleEl.querySelector('#ps-title-summary')!;
    this.startDailyBtn = this.titleEl.querySelector('#ps-start-daily')!;
    this.openReplaysBtn = this.titleEl.querySelector('#ps-open-replays')!;
    this.openAbilitiesBtn = this.titleEl.querySelector('#ps-open-abilities')!;

    this.titleEl.querySelectorAll<HTMLButtonElement>('[data-hub-tab]').forEach((tabBtn) => {
      const id = tabBtn.dataset.hubTab as 'battle' | 'loadout' | 'online';
      this.titleTabBtns.set(id, tabBtn);
      tabBtn.addEventListener('click', () => this.switchTitleTab(STATIC_BETA && this.activeTitleTab === id ? null : id));
      tabBtn.addEventListener('keydown', (event: KeyboardEvent) => {
        const order = ['battle', 'loadout', 'online'] as const;
        const currentIndex = order.indexOf(id);
        const nextIndex =
          event.key === 'ArrowRight'
            ? (currentIndex + 1) % order.length
            : event.key === 'ArrowLeft'
              ? (currentIndex - 1 + order.length) % order.length
              : event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? order.length - 1
                  : -1;
        if (nextIndex < 0) return;
        event.preventDefault();
        const nextTab = order[nextIndex];
        this.switchTitleTab(nextTab);
        this.titleTabBtns.get(nextTab)?.focus();
      });
    });
    this.titleEl.querySelectorAll<HTMLDivElement>('[data-hub-pane]').forEach((pane) => {
      const id = pane.dataset.hubPane as 'battle' | 'loadout' | 'online';
      this.titleTabPanes.set(id, pane);
    });

    const diffRow = this.titleEl.querySelector('#ps-diff-row')!;
    for (const dId of DIFFICULTY_ORDER) {
      const btn = document.createElement('button');
      btn.className = `ps-diff-btn${dId === 'legend' ? ' legend' : ''}`;
      btn.textContent = DIFFICULTIES[dId].label;
      btn.addEventListener('click', () => this.callbacks.onSelectDifficulty(dId));
      diffRow.appendChild(btn);
      this.diffBtns.set(dId, btn);
    }

    const packGrid = this.titleEl.querySelector('#ps-pack-grid')!;
    for (const pId of GAME_PACK_ORDER) {
      const def = GAME_PACKS[pId];
      const card = document.createElement('button');
      card.className = 'ps-pack-card';
      card.style.setProperty('--pack-accent', `#${def.accentHex.toString(16).padStart(6, '0')}`);
      card.innerHTML = `
        <div class="ps-pack-card-head">
          <span class="ps-pack-card-name">${def.name}</span>
          <span class="ps-pack-card-badge">${def.badge}</span>
        </div>
        <div class="ps-pack-card-weapon">${def.weaponLabel}</div>
        <div class="ps-pack-card-mech">${def.signatureMechanic}</div>
        ${pId==='sorcery_clash' ? '<div class="ps-pack-card-weapon">Ember Bolt · Arcane Lance · Rune Shatter · Astral Nova</div>' : ''}
      `;
      card.addEventListener('click', () => this.callbacks.onSelectGamePack(pId));
      packGrid.appendChild(card);
      this.packCards.set(pId, card);
    }

    this.titleEl.querySelector('#ps-find-opponent')?.addEventListener('click', () => { this.staticEntryOnline=true; this.staticEntryPractice=false; this.callbacks.onFindOpponent(); });
    this.titleEl.querySelector('#ps-cancel-matchmaking')?.addEventListener('click', () => this.callbacks.onCancelMatchmaking());
    this.titleEl.querySelector('#ps-start-duel')!.addEventListener('click', () => {
      if (STATIC_BETA) { this.switchTitleTab(null); this.staticEntryPractice = false; this.staticEntryOnline=false; }
      this.callbacks.onStartDuel(this.currentSelectedArena());
    });
    this.titleEl.querySelector('#ps-open-roster')?.addEventListener('click', () => {
      this.rosterModal.show(this.lastSnapCache);
    });
    this.openAbilitiesBtn.addEventListener('click', () => {
      this.abilityModal.show(this.lastSnapCache);
    });
    this.titleEl.querySelector('#ps-start-arcade')!.addEventListener('click', () => {
      this.callbacks.onStartArcade();
    });
    this.startDailyBtn.addEventListener('click', () => {
      this.callbacks.onStartDailyTrial();
    });
    this.titleEl.querySelector('#ps-open-online')!.addEventListener('click', () => {
      if (STATIC_BETA) return;
      this.onlineModal.show();
      if (this.lastSnapCache) this.onlineModal.render(this.lastSnapCache);
    });
    this.openReplaysBtn.addEventListener('click', () => {
      this.replayModal.show(this.lastSnapCache);
    });
    this.titleEl.querySelector('#ps-open-vrm')?.addEventListener('click', () => {
      this.vrmModal.show();
      if (this.lastSnapCache) this.vrmModal.render(this.lastSnapCache);
    });
    this.titleEl.querySelector('#ps-open-tutorial')!.addEventListener('click', () => {
      this.openTutorial();
    });
    this.titleEl.querySelector('#ps-start-practice')!.addEventListener('click', () => this.callbacks.onStartManualPractice());
    this.titleEl.querySelector('#ps-camera-practice')?.addEventListener('click', () => {
      this.staticEntryPractice = true; this.staticEntryOnline=false;
      this.callbacks.onStartTraining();
    });
    this.titleEl.querySelector('#ps-start-training')!.addEventListener('click', () => {
      this.callbacks.onStartTraining();
    });
    this.titleEl.querySelector('#ps-open-settings')!.addEventListener('click', () => {
      this.openSettings();
    });
    this.titleCamBtn.addEventListener('click', () => {
      if (STATIC_BETA && this.lastSnapCache && !['loading', 'active'].includes(this.lastSnapCache.cameraStatus)) {
        if (this.staticEntryOnline) this.callbacks.onFindOpponent();
        else if (this.staticEntryPractice) this.callbacks.onStartTraining();
        else this.callbacks.onStartDuel(this.currentSelectedArena());
      } else this.callbacks.onToggleCamera();
    });

    // ACTIVE HUD LAYER
    this.hudLayerEl = document.createElement('div');
    this.hudLayerEl.className = 'hidden' + (STATIC_BETA ? ' ps-simple-fight' : '');
    this.hudLayerEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
    this.hudLayerEl.innerHTML = `
      <div class="ps-damage-vignette" id="ps-damage-vignette"></div>
      <div class="ps-hud-top">
        <div class="ps-fighter-bar player">
          <div class="ps-fighter-header">
            <span class="ps-fighter-name" id="ps-p-name">CHALLENGER</span>
            <span class="ps-fighter-hp-num" id="ps-p-hp">100</span>
          </div>
          <div class="ps-bar-track">
            <div class="ps-bar-trail" id="ps-p-trail" style="width:100%"></div>
            <div class="ps-bar-fill" id="ps-p-fill" style="width:100%"></div>
          </div>
          ${STATIC_BETA ? '<div class="ps-compact-chi-row">' : ''}
          <div class="ps-chi-track">
            <div class="ps-chi-fill" id="ps-p-chi" style="width:0%"></div>
          </div>
          ${STATIC_BETA ? '<span id="ps-compact-chi-label" class="ps-compact-chi-label">CHI 0%</span></div>' : ''}
          <div class="ps-guard-track">
            <div class="ps-guard-fill" id="ps-p-guard" style="width:0%"></div>
          </div>
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
            <div class="ps-round-pips" id="ps-p-pips"></div>
            <div class="ps-route-pips" id="ps-p-route" title="Jab -> Cross -> Jab">
              <span class="ps-route-pip">J</span>
              <span class="ps-route-pip">C</span>
              <span class="ps-route-pip finisher">J</span>
            </div>
            <span class="ps-finisher-pill" id="ps-p-finisher">FINISHER!</span>
            <div class="ps-custom-prog-pill hidden" id="ps-custom-prog"></div>
          </div>
          <div class="ps-branch-bar hidden" id="ps-branch-bar">
            <div class="ps-branch-chips">
              <span class="ps-branch-chip tempest"><b>J</b> TEMPEST +CHI/HP</span>
              <span class="ps-branch-chip solar"><b>K</b> SOLAR 1.9&times;</span>
              <span class="ps-branch-chip seismic"><b>H</b> SEISMIC CRUSH</span>
            </div>
            <div class="ps-branch-timer-track">
              <div class="ps-branch-timer-fill" id="ps-branch-timer" style="width:100%"></div>
            </div>
          </div>
        </div>

        <div class="ps-center-clock">
          <span class="ps-round-label" id="ps-round-lbl">DUEL</span>
          <span class="ps-timer-value" id="ps-timer-val">99</span>
          <span class="ps-arena-sub" id="ps-arena-sub">TRAINING VILLAGE</span>
          <div class="ps-mode-pill hidden" id="ps-mode-pill"></div>
        </div>

        <div class="ps-fighter-bar enemy">
          <div class="ps-fighter-header">
            <span class="ps-fighter-name" id="ps-e-name">REN</span>
            <span class="ps-fighter-hp-num" id="ps-e-hp">100</span>
          </div>
          <div class="ps-bar-track">
            <div class="ps-bar-trail" id="ps-e-trail" style="width:100%"></div>
            <div class="ps-bar-fill" id="ps-e-fill" style="width:100%"></div>
          </div>
          <div class="ps-chi-track hidden" id="ps-e-chi-track">
            <div class="ps-chi-fill" id="ps-e-chi" style="width:0%"></div>
          </div>
          <div class="ps-guard-track">
            <div class="ps-guard-fill" id="ps-e-guard" style="width:0%"></div>
          </div>
          <div class="ps-round-pips" id="ps-e-pips"></div>
          <div class="ps-ai-state-tag" id="ps-e-state">OBSERVING</div>
        </div>
      </div>

      <details id="ps-duel-chat" class="ps-duel-chat hidden"><summary>Chat</summary><div id="ps-duel-chat-lines" role="log" aria-live="polite"></div><form id="ps-duel-chat-form"><input id="ps-duel-chat-input" type="text" maxlength="160" autocomplete="off" aria-label="Message to opponent" placeholder="Message opponent"><button type="submit" aria-label="Send message">Send</button></form><small id="ps-duel-chat-status" role="status"></small></details>
      <div class="ps-danger-indicator" id="ps-danger">STRIKE INCOMING</div>
      <div id="ps-voice-control" class="ps-voice-control hidden" role="group" aria-label="Room voice chat">
        <span id="ps-voice-status" class="ps-voice-status" role="status" aria-live="polite">VOICE OFF</span>
        <button class="ps-dock-btn" id="ps-voice-mic" type="button" aria-label="Join room voice">Join Voice</button>
        <button class="ps-dock-btn" id="ps-voice-leave" type="button" aria-label="Leave room voice" hidden>Leave</button>
      </div>
      <div class="ps-popup-layer" id="ps-popup-layer"></div>
      <div class="ps-round-banner hidden" id="ps-round-banner">
        <div class="ps-round-banner-text" id="ps-round-banner-text">ROUND 1</div>
      </div>
      <div class="ps-boss-bar top" id="ps-boss-top"></div>
      <div class="ps-boss-bar bottom" id="ps-boss-bottom"></div>

      <div class="ps-callout">
        <div class="ps-callout-fx" id="ps-callout-fx"></div>
        <div class="ps-callout-text" id="ps-callout-text"></div>
      </div>

      <div class="ps-combo-box" id="ps-combo-box">
        <div class="ps-combo-fx" id="ps-combo-fx"></div>
        <span class="ps-combo-num" id="ps-combo-num">2</span>
        <span class="ps-combo-label" id="ps-combo-label">HIT COMBO</span>
      </div>

      <div class="ps-daily-card hidden" id="ps-daily-card">
        <div class="ps-daily-head">
          <span class="ps-daily-stage" id="ps-daily-stage">STAGE 1/3</span>
          <span class="ps-daily-timer" id="ps-daily-timer">15.0s</span>
        </div>
        <div class="ps-daily-timer-track">
          <div class="ps-daily-timer-fill" id="ps-daily-timer-fill" style="width:100%"></div>
        </div>
        <div class="ps-daily-steps" id="ps-daily-steps"></div>
      </div>

      <div class="ps-training-card hidden" id="ps-training-card">
        <div class="ps-training-title">Camera Practice · registered moves</div>
        <div class="ps-vrm-meta" id="ps-training-timing" aria-live="off"></div>
        <div class="ps-training-row" data-drill="hit"><span>Land a clean hit · stay in range and face the target</span><span>&#9675;</span></div>
        <div class="ps-training-row" data-drill="move"><span>Move · both palms apart</span><span>&#9675;</span></div>
        <div class="ps-training-row" data-drill="leftPunch"><span>Left fist · Jab</span><span>&#9675;</span></div>
        <div class="ps-training-row" data-drill="rightPunch"><span>Right fist · Cross</span><span>&#9675;</span></div>
        <div class="ps-training-row" data-drill="block"><span>One open palm · Block</span><span>&#9675;</span></div>
        <div class="ps-training-row" data-drill="strongGuard"><span>Hands together · Guard</span><span>&#9675;</span></div>
        <div class="ps-training-row" data-drill="special"><span>Chi ready · Side-by-side fists 0.3s</span><span>&#9675;</span></div>
        <div class="ps-training-row" data-drill="kick"><span id="ps-spell-heavy-hint">Hold index + middle up · Kick</span><span>&#9675;</span></div>
        <label class="ps-sens-wrap">
          <span>Gesture Sensitivity</span>
          <input type="range" id="ps-sens-slider" min="0.5" max="2.0" step="0.1" value="1.0" />
        </label>
      </div>

      <div class="ps-practice-pad hidden" id="ps-practice-pad" aria-label="Local practice controls">
        <div class="ps-practice-head"><span>LOCAL PRACTICE · NO CAMERA</span>
          <button id="ps-practice-viewpoint" class="ps-fight-viewpoint" type="button" title="Change fight viewpoint (V)" aria-keyshortcuts="V">View: Auto</button>
          <button id="ps-practice-pause" type="button">Pause</button>
          <button id="ps-practice-exit" type="button">Exit</button>
        </div>
        <div class="ps-practice-controls">
          <div class="ps-practice-movement" aria-label="Movement">
            <button data-practice="forward" type="button" aria-label="Forward (W)">↑ <small>W</small></button>
            <button data-practice="left" type="button" aria-label="Left (A)">← <small>A</small></button>
            <button data-practice="back" type="button" aria-label="Back (S)">↓ <small>S</small></button>
            <button data-practice="right" type="button" aria-label="Right (D)">→ <small>D</small></button>
          </div>
          <div class="ps-practice-actions" aria-label="Practice actions">
            <button data-practice="jab" type="button">Jab <small>J</small></button>
            <button data-practice="cross" type="button">Cross <small>K</small></button>
            <button data-practice="heavy" type="button">Heavy <small>L</small></button>
            <button data-practice="block" type="button">Block <small>U · hold</small></button>
            <button data-practice="guard" type="button">Guard <small>I · hold</small></button>
            <button data-practice="special" type="button">Special <small>O</small></button>
          </div>
        </div>
      </div>

      <div class="ps-pip-card hidden" id="ps-pip-card">
        <div class="ps-pip-header">
          <span id="ps-pip-status">HAND AI</span>
          <span id="ps-pip-hands">0 HANDS</span>
        </div>
        <canvas class="ps-pip-canvas" id="ps-pip-canvas" width="240" height="144"></canvas>
        <div class="ps-pip-footer">
          <span>MOVE</span>
          <span class="ps-pip-gesture" id="ps-pip-gesture">IDLE</span>
        </div>
      </div>

      <div class="ps-dock-anchor" id="ps-dock-anchor">
        <button class="ps-dock-toggle" id="ps-dock-toggle">&#9662; Hide Dock</button>
        <div class="ps-dock-bar" id="ps-dock-bar"></div>
      </div>

      <div class="ps-replay-bar hidden" id="ps-replay-bar">
        <div class="ps-replay-top">
          <div class="ps-replay-meta">
            <span class="ps-replay-badge">REPLAY</span>
            <span class="ps-replay-title" id="ps-rep-bar-title">Challenger vs Ren</span>
            <span class="ps-replay-shot" id="ps-rep-bar-shot">Director's Cut</span>
          </div>
          <div class="ps-replay-top-actions">
            <button class="ps-dock-btn" id="ps-rep-clean" type="button">Clean view (H)</button>
            <button class="ps-dock-btn" id="ps-rep-exit" type="button">Exit Replay (Esc)</button>
          </div>
        </div>
        <div class="ps-replay-cast-row">
          <div id="ps-rep-cast-notice" role="status" class="ps-replay-cast-notice hidden"></div>
          <button class="ps-dock-btn hidden" id="ps-rep-cast-retry" type="button">Retry fighters (restart replay)</button>
        </div>
        <div class="ps-replay-scrubber-row">
          <button class="ps-btn-secondary ps-rep-play-btn" id="ps-rep-play">Pause</button>
          <div class="ps-replay-track-wrap">
            <div class="ps-replay-markers" id="ps-rep-markers"></div>
            <input type="range" class="ps-replay-seek" id="ps-rep-seek" min="0" max="10" step="0.02" value="0" />
          </div>
          <span class="ps-replay-time" id="ps-rep-time">0:00 / 0:00</span>
        </div>
        <div class="ps-replay-bottom">
          <div class="ps-replay-group" id="ps-rep-speeds">
            <span class="ps-rep-grp-lbl">Speed</span>
          </div>
          <div class="ps-replay-group" id="ps-rep-cams">
            <span class="ps-rep-grp-lbl">Camera (C / 1-5)</span>
          </div>
        </div>
      </div>
      <button class="ps-capture-return hidden" id="ps-rep-return" type="button" aria-label="Show replay controls">Show controls (H / Esc)</button>
    `;
    this.root.appendChild(this.hudLayerEl);
    const chatForm=this.hudLayerEl.querySelector<HTMLFormElement>('#ps-duel-chat-form')!;
    const chatInput=this.hudLayerEl.querySelector<HTMLInputElement>('#ps-duel-chat-input')!;
    chatInput.addEventListener('keydown',event=>event.stopPropagation());
    chatInput.addEventListener('keyup',event=>event.stopPropagation());
    chatForm.addEventListener('submit',event=>{
      event.preventDefault();
      const text=chatInput.value.trim();
      if(!text)return;
      const accepted=this.callbacks.onSendDuelChat?.(text)??false;
      const status=this.hudLayerEl.querySelector('#ps-duel-chat-status')!;
      if(accepted){chatInput.value='';status.textContent='';}else status.textContent='Not sent. Wait a moment or check the peer connection.';
    });

    // Grab refs
    this.pNameEl = this.hudLayerEl.querySelector('#ps-p-name')!;
    this.pHpNumEl = this.hudLayerEl.querySelector('#ps-p-hp')!;
    this.pHpFillEl = this.hudLayerEl.querySelector('#ps-p-fill')!;
    this.pHpTrailEl = this.hudLayerEl.querySelector('#ps-p-trail')!;
    this.pChiFillEl = this.hudLayerEl.querySelector('#ps-p-chi')!;

    this.eNameEl = this.hudLayerEl.querySelector('#ps-e-name')!;
    this.eHpNumEl = this.hudLayerEl.querySelector('#ps-e-hp')!;
    this.eHpFillEl = this.hudLayerEl.querySelector('#ps-e-fill')!;
    this.eHpTrailEl = this.hudLayerEl.querySelector('#ps-e-trail')!;
    this.eAiTagEl = this.hudLayerEl.querySelector('#ps-e-state')!;
    this.eChiTrackEl = this.hudLayerEl.querySelector('#ps-e-chi-track')!;
    this.eChiFillEl = this.hudLayerEl.querySelector('#ps-e-chi')!;
    this.pRoundPipsEl = this.hudLayerEl.querySelector('#ps-p-pips')!;
    this.eRoundPipsEl = this.hudLayerEl.querySelector('#ps-e-pips')!;
    this.pFinisherEl = this.hudLayerEl.querySelector('#ps-p-finisher')!;
    this.pBranchBarEl = this.hudLayerEl.querySelector('#ps-branch-bar')!;
    this.pBranchTimerEl = this.hudLayerEl.querySelector('#ps-branch-timer')!;
    this.dangerEl = this.hudLayerEl.querySelector('#ps-danger')!;
    this.roundBannerEl = this.hudLayerEl.querySelector('#ps-round-banner')!;
    this.roundBannerTextEl = this.hudLayerEl.querySelector('#ps-round-banner-text')!;
    this.popupLayerEl = this.hudLayerEl.querySelector('#ps-popup-layer')!;
    this.bossBarTopEl = this.hudLayerEl.querySelector('#ps-boss-top')!;
    this.bossBarBottomEl = this.hudLayerEl.querySelector('#ps-boss-bottom')!;
    this.pGuardFillEl = this.hudLayerEl.querySelector('#ps-p-guard')!;
    this.eGuardFillEl = this.hudLayerEl.querySelector('#ps-e-guard')!;
    this.pRoutePipsEl = this.hudLayerEl.querySelector('#ps-p-route')!;
    this.modePillEl = this.hudLayerEl.querySelector('#ps-mode-pill')!;
    this.customProgPillEl = this.hudLayerEl.querySelector('#ps-custom-prog')!;
    this.damageVignetteEl = this.hudLayerEl.querySelector('#ps-damage-vignette')!;
    this.dailyCardEl = this.hudLayerEl.querySelector('#ps-daily-card')!;
    this.dailyStageLblEl = this.hudLayerEl.querySelector('#ps-daily-stage')!;
    this.dailyTimerLblEl = this.hudLayerEl.querySelector('#ps-daily-timer')!;
    this.dailyTimerFillEl = this.hudLayerEl.querySelector('#ps-daily-timer-fill')!;
    this.dailyStepsEl = this.hudLayerEl.querySelector('#ps-daily-steps')!;
    this.replayBarEl = this.hudLayerEl.querySelector('#ps-replay-bar')!;
    this.replayTitleEl = this.hudLayerEl.querySelector('#ps-rep-bar-title')!;
    this.replayShotEl = this.hudLayerEl.querySelector('#ps-rep-bar-shot')!;
    this.replayPlayBtn = this.hudLayerEl.querySelector('#ps-rep-play')!;
    this.replayTimeEl = this.hudLayerEl.querySelector('#ps-rep-time')!;
    this.replaySeekEl = this.hudLayerEl.querySelector('#ps-rep-seek')!;
    this.replayMarkersEl = this.hudLayerEl.querySelector('#ps-rep-markers')!;

    this.replayPlayBtn.addEventListener('click', () => this.callbacks.onReplayTogglePlay());
    this.hudLayerEl.querySelector('#ps-rep-cast-retry')!.addEventListener('click', () => this.callbacks.onReplayRetryCast());
    this.hudLayerEl.querySelector('#ps-rep-exit')!.addEventListener('click', () => this.callbacks.onReplayExit());
    this.hudLayerEl.querySelector('#ps-rep-clean')!.addEventListener('click', () => this.callbacks.onReplayCaptureToggle());
    this.hudLayerEl.querySelector('#ps-rep-return')!.addEventListener('click', () => this.callbacks.onReplayCaptureToggle());
    this.replaySeekEl.addEventListener('pointerdown', () => {
      this.replaySeeking = true;
    });
    this.replaySeekEl.addEventListener('pointerup', () => {
      this.replaySeeking = false;
    });
    this.replaySeekEl.addEventListener('input', () => {
      this.callbacks.onReplaySeek(parseFloat(this.replaySeekEl.value));
    });
    this.replaySeekEl.addEventListener('change', () => {
      this.replaySeeking = false;
      this.callbacks.onReplaySeek(parseFloat(this.replaySeekEl.value));
    });

    const speedWrap = this.hudLayerEl.querySelector('#ps-rep-speeds')!;
    for (const spd of [0.25, 0.5, 1, 1.5, 2]) {
      const b = document.createElement('button');
      b.className = `ps-cal-preset-btn${spd === 1 ? ' active' : ''}`;
      b.textContent = `${spd}x`;
      b.addEventListener('click', () => this.callbacks.onReplaySpeed(spd));
      speedWrap.appendChild(b);
      this.replaySpeedBtns.set(spd, b);
    }

    const camWrap = this.hudLayerEl.querySelector('#ps-rep-cams')!;
    for (const opt of REPLAY_CAMERA_OPTIONS) {
      const b = document.createElement('button');
      b.className = `ps-cal-preset-btn${opt.id === 'director' ? ' active' : ''}`;
      b.textContent = opt.short;
      b.title = opt.label;
      b.addEventListener('click', () => this.callbacks.onReplayCameraAngle(opt.id));
      camWrap.appendChild(b);
      this.replayCamBtns.set(opt.id, b);
    }

    this.roundLblEl = this.hudLayerEl.querySelector('#ps-round-lbl')!;
    this.timerValEl = this.hudLayerEl.querySelector('#ps-timer-val')!;
    this.arenaSubEl = this.hudLayerEl.querySelector('#ps-arena-sub')!;

    this.calloutTextEl = this.hudLayerEl.querySelector('#ps-callout-text')!;
    this.calloutFxEl = this.hudLayerEl.querySelector('#ps-callout-fx')!;
    this.comboBoxEl = this.hudLayerEl.querySelector('#ps-combo-box')!;
    this.comboNumEl = this.hudLayerEl.querySelector('#ps-combo-num')!;
    this.comboLabelEl = this.hudLayerEl.querySelector('#ps-combo-label')!;
    this.comboFxEl = this.hudLayerEl.querySelector('#ps-combo-fx')!;

    this.practicePadEl = this.hudLayerEl.querySelector('#ps-practice-pad')!;
    this.practiceViewpointBtn = this.practicePadEl.querySelector('#ps-practice-viewpoint')!;
    this.practiceViewpointBtn.addEventListener('click', () =>
      this.callbacks.onFightViewpointChange(nextFightViewpoint(this.lastSnapCache?.save.fightViewpoint)));
    this.practicePadEl.querySelector('#ps-practice-pause')!.addEventListener('click', () => this.callbacks.onTogglePause());
    this.practicePadEl.querySelector('#ps-practice-exit')!.addEventListener('click', () => this.callbacks.onReturnTitle());
    this.practicePadEl.querySelectorAll<HTMLButtonElement>('[data-practice]').forEach(button => {
      const action = button.dataset.practice as PracticeControl;
      const release = (e: PointerEvent) => {
        this.callbacks.onPracticeControl('pointer:'+e.pointerId, action, false);
      };
      button.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault();
        try { button.setPointerCapture(e.pointerId); } catch { return; }
        this.callbacks.onPracticeControl('pointer:'+e.pointerId, action, true);
      });
      for (const name of ['pointerup','pointercancel','lostpointercapture'] as const) button.addEventListener(name, release);
      button.addEventListener('keydown', e => {
        if (e.code !== 'Space' && e.code !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) this.callbacks.onPracticeControl('button:'+action, action, true);
      });
      button.addEventListener('keyup', e => {
        if (e.code !== 'Space' && e.code !== 'Enter') return;
        e.preventDefault();
        this.callbacks.onPracticeControl('button:'+action, action, false);
      });
      button.addEventListener('blur', () => this.callbacks.onPracticeControl('button:'+action, action, false));
    });
    this.trainingCardEl = this.hudLayerEl.querySelector('#ps-training-card')!;
    this.trainingCardEl.querySelectorAll<HTMLDivElement>('[data-drill]').forEach((el) => {
      this.trRows[el.dataset.drill!] = el;
    });
    this.sensInput = this.hudLayerEl.querySelector('#ps-sens-slider')!;
    this.sensInput.addEventListener('input', () => {
      this.callbacks.onSensitivityChange(parseFloat(this.sensInput.value));
    });

    this.pipCardEl = this.hudLayerEl.querySelector('#ps-pip-card')!;
    this.pipCanvasEl = this.hudLayerEl.querySelector('#ps-pip-canvas')!;
    this.pipStatusEl = this.hudLayerEl.querySelector('#ps-pip-status')!;
    this.pipGestureEl = this.hudLayerEl.querySelector('#ps-pip-gesture')!;
    this.pipHandsEl = this.hudLayerEl.querySelector('#ps-pip-hands')!;
    this.voiceControlEl = this.hudLayerEl.querySelector('#ps-voice-control')!;
    this.voiceMicBtn = this.hudLayerEl.querySelector('#ps-voice-mic')!;
    this.voiceLeaveBtn = this.hudLayerEl.querySelector('#ps-voice-leave')!;
    this.voiceStatusEl = this.hudLayerEl.querySelector('#ps-voice-status')!;
    this.voiceMicBtn.addEventListener('click', () => this.callbacks.onToggleVoiceChat());
    this.voiceLeaveBtn.addEventListener('click', () => this.callbacks.onLeaveVoiceChat());
    this.callbacks.onPipCanvasReady(this.pipCanvasEl);

    // Dock bar
    this.dockAnchorEl = this.hudLayerEl.querySelector('#ps-dock-anchor')!;
    this.dockToggleBtn = this.hudLayerEl.querySelector('#ps-dock-toggle')!;
    this.dockToggleBtn.addEventListener('click', () => {
      this.dockCollapsed = !this.dockCollapsed;
      this.dockAnchorEl.classList.toggle('collapsed', this.dockCollapsed);
      this.dockToggleBtn.textContent = this.dockCollapsed ? '▴ Show Dock' : '▾ Hide Dock';
    });

    const dockBar = this.hudLayerEl.querySelector('#ps-dock-bar')!;
    const makeBtn = (label: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'ps-dock-btn';
      b.textContent = label;
      b.addEventListener('click', onClick);
      dockBar.appendChild(b);
      return b;
    };
    const makeSep = () => {
      const s = document.createElement('div');
      s.className = 'ps-dock-sep';
      dockBar.appendChild(s);
    };

    for (const aId of STATIC_BETA ? [] : SELECTABLE_ARENAS) {
      const cfg = ARENAS[aId];
      const b = makeBtn(cfg.name.split(' ')[0], () => this.callbacks.onSelectArena(aId));
      this.dockArenaBtns.set(aId, b);
    }
    if (!STATIC_BETA) makeSep();
    for (const sId of STATIC_BETA ? [] : STYLE_ORDER) {
      const b = makeBtn(STYLES[sId].name, () => this.callbacks.onSelectStyle(sId));
      this.dockStyleBtns.set(sId, b);
    }
    if (!STATIC_BETA) makeSep();
    this.dockModeBtn = makeBtn('Explore', () => this.callbacks.onToggleExplore());
    if (STATIC_BETA) this.dockModeBtn.hidden = true;
    this.dockCamBtn = makeBtn('Cam: Off', () => this.callbacks.onToggleCamera());
    if(STATIC_BETA)this.dockCamBtn.hidden=true;
    this.fightViewpointBtn = makeBtn('View: Auto', () =>
      this.callbacks.onFightViewpointChange(nextFightViewpoint(this.lastSnapCache?.save.fightViewpoint)));
    this.fightViewpointBtn.id = 'ps-fight-viewpoint';
    this.fightViewpointBtn.type = 'button';
    this.fightViewpointBtn.title = 'Change fight viewpoint (V)';
    this.fightViewpointBtn.classList.add('ps-fight-viewpoint');
    this.fightViewpointBtn.setAttribute('aria-keyshortcuts','V');
    this.dockMuteBtn = makeBtn('Audio', () => this.callbacks.onToggleMute());
    if(STATIC_BETA){
      this.fightViewpointBtn.hidden=true;
      this.dockMuteBtn.hidden=true;
      this.compactViewMenu=document.createElement('details');
      this.compactViewMenu.className='ps-compact-view-menu';
      this.compactViewMenu.id='ps-compact-view-menu';
      this.compactViewMenu.innerHTML=`<summary class="ps-dock-btn ps-compact-view-summary" aria-label="Fight viewpoint: Auto">View <span aria-hidden="true">▾</span></summary>
        <div class="ps-compact-view-options" role="group" aria-label="Fight viewpoints">${FIGHT_VIEWPOINTS.map(view=>`<button type="button" class="ps-dock-btn" data-compact-view="${view.id}" aria-pressed="false">${view.label}</button>`).join('')}</div>`;
      this.compactViewMenu.querySelectorAll<HTMLButtonElement>('[data-compact-view]').forEach(button=>button.addEventListener('click',()=>{
        this.callbacks.onFightViewpointChange(normalizeFightViewpoint(button.dataset.compactView));
        this.compactViewMenu!.open=false;
      }));
      dockBar.appendChild(this.compactViewMenu);
    }
    if (!STATIC_BETA) {
      makeBtn('Roster', () => this.rosterModal.show(this.lastSnapCache));
      makeBtn('VRM', () => { this.vrmModal.show(); if (this.lastSnapCache) this.vrmModal.render(this.lastSnapCache); });
    }
    const settingsBtn=makeBtn('Settings', () => {if(this.compactViewMenu)this.compactViewMenu.open=false;this.openSettings();});
    const pauseBtn=makeBtn('Pause', () => {if(this.compactViewMenu)this.compactViewMenu.open=false;this.callbacks.onTogglePause();});
    if(STATIC_BETA){
      settingsBtn.id='ps-compact-settings';settingsBtn.title='Settings';settingsBtn.setAttribute('aria-label','Settings');settingsBtn.classList.add('ps-compact-icon');
      settingsBtn.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M10 3h4l.65 3.1 2 .95 2.8-1.2 2 3.45-2.25 2.05v2.2l2.25 2.05-2 3.45-2.8-1.2-2 .95L14 22h-4l-.65-3.1-2-.95-2.8 1.2-2-3.45 2.25-2.05v-2.2L2.55 9.4l2-3.45 2.8 1.2 2-.95L10 3Z"/><circle cx="12" cy="12" r="3.1"/></svg>';
      pauseBtn.id='ps-compact-pause';pauseBtn.title='Pause';pauseBtn.setAttribute('aria-label','Pause');pauseBtn.classList.add('ps-compact-icon');
      pauseBtn.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><rect x="7" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
    }

    this.rosterModal = new FighterRosterModal(this.root, {
      onSelectStyle: (styleId) => this.callbacks.onSelectStyle(styleId),
      onUpdateProfile: (prof) => this.callbacks.onUpdateFighterProfile(prof),
      onOpenVrmStudio: () => {
        this.vrmModal.show();
        if (this.lastSnapCache) this.vrmModal.render(this.lastSnapCache);
      },
      onEnterArena: () => this.callbacks.onStartDuel(this.currentSelectedArena()),
      onVisibilityChange: (open) => this.callbacks.onStudioOverlayChange(open),
    });
    this.abilityModal = new AbilityDesignerModal(this.root, {
      onUpdateAbilities: (abilities) => this.callbacks.onUpdateCustomAbilities(abilities),
      onTestInTraining: () => this.callbacks.onStartTraining(),
      onVisibilityChange: (open) => this.callbacks.onStudioOverlayChange(open),
    });
    this.vrmModal = new VrmStudioModal(this.root, {
      onLoadVrm: (slot, file) => this.callbacks.onLoadVrm(slot, file),
      onLoadVrmUrl: (slot, url, expectedDigest) => this.callbacks.onLoadVrmUrl(slot, url, expectedDigest),
      onToggleAutoAiVrm: (enabled) => this.callbacks.onToggleAutoAiVrm(enabled),
      onToggleAutoPlayerVrm: (enabled) => this.callbacks.onToggleAutoPlayerVrm(enabled),
      onResetVrm: (slot) => this.callbacks.onResetVrm(slot),
      onVisibilityChange: (open) => this.callbacks.onStudioOverlayChange(open),
    });
    this.onlineModal = new OnlineRoomModal(this.root, {
      onCreateRoom: () => this.callbacks.onCreateOnlineRoom(),
      onJoinByCode: (code) => this.callbacks.onJoinOnlineByCode(code),
      onJoinWithOffer: (tok) => this.callbacks.onJoinOnlineOffer(tok),
      onAcceptAnswer: (tok) => this.callbacks.onAcceptOnlineAnswer(tok),
      onSetLocalName: (name) => this.callbacks.onSetOnlineName(name),
      onSetWsUrl: (url) => this.callbacks.onSetOnlineWsUrl(url),
      onStartOnlineMatch: () => this.callbacks.onStartOnlineMatch(),
      onRotateOnlineChallenger: () => this.callbacks.onRotateOnlineChallenger(),
      onDisconnectOnline: () => this.callbacks.onDisconnectOnline(),
      onServerCreateRoom: (mode, gamePack) => this.callbacks.onServerCreateRoom(mode, gamePack),
      onServerJoinRoom: (roomCode, spectate) => this.callbacks.onServerJoinRoom(roomCode, spectate),
      onServerSwitchTeam: (team) => this.callbacks.onServerSwitchTeam(team),
      onServerStartMatch: () => this.callbacks.onServerStartMatch(),
      onServerReopenLobby: () => this.callbacks.onServerReopenLobby(),
      onServerLeaveRoom: () => this.callbacks.onServerLeaveRoom(),
      onServerListRooms: () => this.callbacks.onServerListRooms(),
      onServerLeaderboard: () => this.callbacks.onServerLeaderboard(),
      onVisibilityChange: (open) => { this.callbacks.onOnlineRoomVisibilityChange(open); this.callbacks.onStudioOverlayChange(open); },
    });
    this.replayModal = new ReplayVaultModal(this.root, {
      onWatchReplay: (id) => this.callbacks.onWatchReplay(id),
      onToggleStar: (id) => this.callbacks.onToggleReplayStar(id),
      onDeleteReplay: (id) => this.callbacks.onDeleteReplay(id),
      onVisibilityChange: (open) => this.callbacks.onStudioOverlayChange(open),
    });

    // MODAL LAYER (Pause / Victory / Defeat)
    this.modalEl = document.createElement('div');
    this.modalEl.className = 'ps-modal-backdrop hidden';
    this.modalEl.innerHTML = `
      <div class="ps-modal-card">
        <h2 class="ps-modal-title" id="ps-modal-title">PAUSED</h2>
        <p class="ps-modal-sub" id="ps-modal-sub"></p>
        <p class="ps-modal-taunt hidden" id="ps-modal-taunt"></p>
        <div class="ps-unlock-note hidden" id="ps-modal-unlock"></div>
        <div class="ps-stats-grid" id="ps-modal-stats"></div>
        <div class="ps-modal-actions" id="ps-modal-actions"></div>
      </div>
    `;
    this.root.appendChild(this.modalEl);
    this.modalTitleEl = this.modalEl.querySelector('#ps-modal-title')!;
    this.modalSubEl = this.modalEl.querySelector('#ps-modal-sub')!;
    this.modalTauntEl = this.modalEl.querySelector('#ps-modal-taunt')!;
    this.modalUnlockEl = this.modalEl.querySelector('#ps-modal-unlock')!;
    this.modalStatsEl = this.modalEl.querySelector('#ps-modal-stats')!;
    this.modalActionsEl = this.modalEl.querySelector('#ps-modal-actions')!;

    // INTERACTIVE TITLE-SCREEN GESTURE TUTORIAL OVERLAY
    this.tutorialEl = document.createElement('div');
    this.tutorialEl.className = 'ps-tutorial-backdrop hidden';
    this.tutorialEl.innerHTML = `
      <div class="ps-tutorial-card" role="dialog" aria-label="Gesture Tutorial">
        <div class="ps-tut-header">
          <div class="ps-tut-title-wrap">
            <span class="ps-tut-eyebrow">Interactive Warmup</span>
            <h2 class="ps-tut-heading">Gesture Calibration &amp; Drills</h2>
          </div>
          <button class="ps-tut-close" id="ps-tut-close">Close</button>
        </div>

        <div class="ps-tut-stepper" id="ps-tut-stepper"></div>
        <p class="ps-studio-note">Move with both open palms held apart: shift them left or right to steer, raise them to advance and lower them to retreat.</p>

        <div class="ps-tut-body">
          <div class="ps-tut-cam-col">
            <div class="ps-tut-preview-box">
              <canvas class="ps-tut-canvas" id="ps-tut-canvas" width="260" height="168"></canvas>
              <div class="ps-tut-cam-overlay" id="ps-tut-cam-overlay">
                <p id="ps-tut-cam-msg">Enable your camera to practice the hand gestures shown here.</p>
                <button class="ps-btn-primary" id="ps-tut-cam-start" style="padding:8px 16px;font-size:11px;">Enable Camera</button>
              </div>
            </div>

            <div class="ps-tut-telemetry">
              <div class="ps-tut-meter">
                <div class="ps-tut-meter-head">
                  <span>LEFT</span>
                  <span class="ps-tut-meter-pose" id="ps-tut-l-pose">--</span>
                </div>
                <div class="ps-tut-meter-track">
                  <div class="ps-tut-meter-fill" id="ps-tut-l-fill"></div>
                  <div class="ps-tut-meter-notch"></div>
                </div>
              </div>
              <div class="ps-tut-meter">
                <div class="ps-tut-meter-head">
                  <span>RIGHT</span>
                  <span class="ps-tut-meter-pose" id="ps-tut-r-pose">--</span>
                </div>
                <div class="ps-tut-meter-track">
                  <div class="ps-tut-meter-fill right" id="ps-tut-r-fill"></div>
                  <div class="ps-tut-meter-notch"></div>
                </div>
              </div>
            </div>

            <label class="ps-tut-sens-row">
              <div class="ps-tut-sens-head">
                <span>Detection Sensitivity</span>
                <span id="ps-tut-sens-val">1.0x</span>
              </div>
              <input type="range" id="ps-tut-sens" min="0.5" max="2.0" step="0.1" value="1.0" />
            </label>

            <button class="ps-btn-secondary ps-tut-cam-toggle" id="ps-tut-cam-toggle">Enable Camera</button>
          </div>

          <div class="ps-tut-info-col">
            <div id="ps-tut-step-body" style="display:flex;flex-direction:column;gap:14px;flex:1;justify-content:space-between;">
              <div class="ps-tut-step-hero">
                <div class="ps-tut-icon" id="ps-tut-icon"></div>
                <div class="ps-tut-step-meta">
                  <span class="ps-tut-step-tag" id="ps-tut-step-tag">Step 1 of 6</span>
                  <h3 class="ps-tut-step-name" id="ps-tut-step-name">Left Jab</h3>
                </div>
              </div>
              <p class="ps-tut-step-desc" id="ps-tut-step-desc"></p>
              <div class="ps-tut-coach" id="ps-tut-coach">Waiting for move...</div>
              <div class="ps-tut-actions">
                <div class="ps-tut-nav-group">
                  <button class="ps-btn-secondary" id="ps-tut-prev" style="padding:8px 12px;font-size:11px;">Back</button>
                  <button class="ps-btn-secondary" id="ps-tut-skip" style="padding:8px 12px;font-size:11px;">Skip</button>
                </div>
                <button class="ps-btn-primary" id="ps-tut-enter" style="padding:9px 18px;font-size:12px;">Enter Arena</button>
              </div>
            </div>

            <div class="ps-tut-complete hidden" id="ps-tut-complete">
              <span class="ps-tut-eyebrow" style="color:var(--ps-jade);">Calibration Complete</span>
              <h3>Ready For The Arena</h3>
              <p>Your punches, blocks, and special wave are dialed in. Step into the ring when ready.</p>
              <div class="ps-title-actions" style="margin-top:8px;">
                <button class="ps-btn-primary" id="ps-tut-complete-enter">Enter Arena</button>
                <button class="ps-btn-secondary" id="ps-tut-restart">Practice Again</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(this.tutorialEl);

    this.tutCanvasEl = this.tutorialEl.querySelector('#ps-tut-canvas')!;
    this.tutCamOverlayEl = this.tutorialEl.querySelector('#ps-tut-cam-overlay')!;
    this.tutCamOverlayMsgEl = this.tutorialEl.querySelector('#ps-tut-cam-msg')!;
    this.tutCamToggleBtn = this.tutorialEl.querySelector('#ps-tut-cam-toggle')!;
    this.tutSensInput = this.tutorialEl.querySelector('#ps-tut-sens')!;
    this.tutSensValEl = this.tutorialEl.querySelector('#ps-tut-sens-val')!;
    this.tutLeftPoseEl = this.tutorialEl.querySelector('#ps-tut-l-pose')!;
    this.tutRightPoseEl = this.tutorialEl.querySelector('#ps-tut-r-pose')!;
    this.tutLeftFillEl = this.tutorialEl.querySelector('#ps-tut-l-fill')!;
    this.tutRightFillEl = this.tutorialEl.querySelector('#ps-tut-r-fill')!;
    this.tutStepBodyEl = this.tutorialEl.querySelector('#ps-tut-step-body')!;
    this.tutCompleteEl = this.tutorialEl.querySelector('#ps-tut-complete')!;
    this.tutIconEl = this.tutorialEl.querySelector('#ps-tut-icon')!;
    this.tutStepTagEl = this.tutorialEl.querySelector('#ps-tut-step-tag')!;
    this.tutStepNameEl = this.tutorialEl.querySelector('#ps-tut-step-name')!;
    this.tutStepDescEl = this.tutorialEl.querySelector('#ps-tut-step-desc')!;
    this.tutCoachEl = this.tutorialEl.querySelector('#ps-tut-coach')!;
    this.tutPrevBtn = this.tutorialEl.querySelector('#ps-tut-prev')!;
    this.tutSkipBtn = this.tutorialEl.querySelector('#ps-tut-skip')!;

    const stepperEl = this.tutorialEl.querySelector('#ps-tut-stepper')!;
    TUTORIAL_STEPS.forEach((step, idx) => {
      const btn = document.createElement('button');
      btn.className = 'ps-tut-step-chip';
      btn.textContent = `${idx + 1}. ${step.short}`;
      btn.addEventListener('click', () => {
        this.tutorialStepIndex = idx;
        this.tutorialFlashMsg = '';
        if (this.tutorialAdvanceTimer !== null) {
          window.clearTimeout(this.tutorialAdvanceTimer);
          this.tutorialAdvanceTimer = null;
        }
        this.renderTutorial();
      });
      stepperEl.appendChild(btn);
      this.tutStepperBtns.push(btn);
    });

    this.tutorialEl.querySelector('#ps-tut-close')!.addEventListener('click', () => this.closeTutorial());
    this.tutorialEl.querySelector('#ps-tut-cam-start')!.addEventListener('click', () => this.callbacks.onToggleCamera());
    this.tutCamToggleBtn.addEventListener('click', () => this.callbacks.onToggleCamera());
    this.tutSensInput.addEventListener('input', () => {
      const v = parseFloat(this.tutSensInput.value);
      this.tutSensValEl.textContent = `${v.toFixed(1)}x`;
      this.callbacks.onSensitivityChange(v);
    });
    this.tutPrevBtn.addEventListener('click', () => {
      this.tutorialStepIndex = Math.max(0, this.tutorialStepIndex - 1);
      this.tutorialFlashMsg = '';
      this.renderTutorial();
    });
    this.tutSkipBtn.addEventListener('click', () => {
      this.tutorialFlashMsg = '';
      if (this.tutorialStepIndex < TUTORIAL_STEPS.length - 1) {
        this.tutorialStepIndex++;
      } else {
        this.tutorialStepIndex = TUTORIAL_STEPS.length;
      }
      this.renderTutorial();
    });
    const enterArenaFromTut = () => {
      this.closeTutorial();
      this.callbacks.onStartDuel(this.currentSelectedArena());
    };
    this.tutorialEl.querySelector('#ps-tut-enter')!.addEventListener('click', enterArenaFromTut);
    this.tutorialEl.querySelector('#ps-tut-complete-enter')!.addEventListener('click', enterArenaFromTut);
    this.tutorialEl.querySelector('#ps-tut-restart')!.addEventListener('click', () => {
      this.tutorialCompleted.clear();
      this.tutorialStepIndex = 0;
      this.tutorialFlashMsg = '';
      this.renderTutorial();
    });

    // SETTINGS & REAL-TIME GESTURE CALIBRATION OVERLAY
    this.settingsEl = document.createElement('div');
    this.settingsEl.className = 'ps-settings-backdrop hidden';
    this.settingsEl.innerHTML = `
      <div class="ps-settings-card" role="dialog" aria-label="Game Settings" aria-modal="true">
        <div class="ps-tut-header">
          <div class="ps-tut-title-wrap">
            <h2 class="ps-tut-heading">Settings</h2>
          </div>
          <button class="ps-tut-close" id="ps-cal-close" type="button">Close</button>
        </div>

        <div class="ps-settings-basic">
          <section class="ps-setting-section" aria-labelledby="ps-setting-camera-title">
            <div class="ps-setting-section-head">
              <div>
                <h3 id="ps-setting-camera-title">Camera</h3>
              </div>
              <span class="ps-setting-status" id="ps-settings-camera-status">Off</span>
            </div>
            <div class="ps-setting-row">
              <div class="ps-setting-copy">
                <strong>Hand tracking</strong>

              </div>
              <button class="ps-btn-secondary ps-setting-action" id="ps-cal-cam-toggle" type="button">Enable Camera</button>
            </div>
            <label class="ps-setting-slider">
              <span class="ps-setting-slider-head">
                <span>
                  <strong>Hand sensitivity</strong>

                </span>
                <b id="ps-settings-sensitivity-value">1.0x</b>
              </span>
              <input type="range" id="ps-settings-sensitivity" min="0.5" max="2" step="0.1" value="1" />
              <span class="ps-setting-range"><span>Less sensitive</span><span>More sensitive</span></span>
            </label>
          </section>

          <section class="ps-setting-section" aria-labelledby="ps-setting-graphics-title">
            <div class="ps-setting-section-head">
              <div>
                <h3 id="ps-setting-graphics-title">Graphics</h3>
              </div>
            </div>
            <label class="ps-setting-slider">
              <span class="ps-setting-copy"><strong>Graphics quality</strong></span>
              <select class="ps-graphics-select" id="ps-graphics-profile">
                <option value="auto">Auto</option>
                <option value="smooth">Smooth</option>
                <option value="cinematic">Cinematic</option>
              </select>
            </label>
            <label class="ps-setting-slider">
              <span class="ps-setting-copy"><strong>Fight viewpoint</strong></span>
              <select class="ps-graphics-select" id="ps-settings-fight-viewpoint">
                ${FIGHT_VIEWPOINTS.map(view=>`<option value="${view.id}">${view.label}</option>`).join('')}
              </select>
            </label>
          </section>

          <section class="ps-setting-section" aria-labelledby="ps-setting-sound-title">
            <div class="ps-setting-section-head">
              <div>
                <h3 id="ps-setting-sound-title">Sound</h3>
              </div>
              <button class="ps-btn-secondary ps-setting-action" id="ps-cal-mute" type="button">Audio On</button>
            </div>
            <label class="ps-setting-slider">
              <span class="ps-setting-slider-head">
                <span><strong>Sound effects</strong></span>
                <b id="ps-cal-sfx-val">85%</b>
              </span>
              <input type="range" id="ps-cal-sfx" min="0" max="100" step="1" value="85" />
            </label>
            <label class="ps-setting-slider">
              <span class="ps-setting-slider-head">
                <span><strong>Background ambience</strong></span>
                <b id="ps-cal-amb-val">45%</b>
              </span>
              <input type="range" id="ps-cal-amb" min="0" max="100" step="1" value="45" />
            </label>
          </section>

          <details class="ps-settings-advanced">
            <summary>
              <span>
                <strong>Advanced hand tracking</strong>
                <small>Calibration and camera preview</small>
              </span>
              <span class="ps-settings-advanced-chevron" aria-hidden="true">+</span>
            </summary>
            <div class="ps-settings-advanced-body">
              <div class="ps-settings-diagnostics"><span class="ps-vrm-meta" id="ps-camera-diagnostics"></span><span class="ps-vrm-meta" id="ps-last-fight-tracking"></span></div>

              <div class="ps-settings-grid">
                <div class="ps-cal-col">
                  <div class="ps-tut-preview-box">
                    <canvas class="ps-tut-canvas" id="ps-cal-canvas" width="280" height="176"></canvas>
                    <div class="ps-tut-cam-overlay" id="ps-cal-cam-overlay">
                      <p id="ps-cal-cam-msg">Enable your webcam to preview hand tracking.</p>
                      <button class="ps-btn-primary" id="ps-cal-cam-start" type="button">Enable Camera</button>
                    </div>
                  </div>

                  <div class="ps-cal-env-row">
                    <div class="ps-cal-env-badge">
                      <span class="ps-cal-env-lbl">Lighting</span>
                      <span class="ps-cal-env-val" id="ps-cal-light-val">--</span>
                    </div>
                    <div class="ps-cal-env-badge">
                      <span class="ps-cal-env-lbl">Distance</span>
                      <span class="ps-cal-env-val" id="ps-cal-dist-val">--</span>
                    </div>
                  </div>

                  <div class="ps-cal-live-box">
                    <div class="ps-cal-meter-row">
                      <div class="ps-cal-meter-head"><span>LEFT SPEED</span><strong id="ps-cal-lv-val">0.00</strong></div>
                      <div class="ps-cal-meter-track"><div class="ps-cal-meter-fill" id="ps-cal-lv-fill"></div><div class="ps-cal-meter-marker" id="ps-cal-lv-mark"></div></div>
                    </div>
                    <div class="ps-cal-meter-row">
                      <div class="ps-cal-meter-head"><span>RIGHT SPEED</span><strong id="ps-cal-rv-val">0.00</strong></div>
                      <div class="ps-cal-meter-track"><div class="ps-cal-meter-fill right" id="ps-cal-rv-fill"></div><div class="ps-cal-meter-marker" id="ps-cal-rv-mark"></div></div>
                    </div>
                    <div class="ps-cal-meter-row">
                      <div class="ps-cal-meter-head"><span>FIST CURL RATIO</span><strong id="ps-cal-curl-val">--</strong></div>
                      <div class="ps-cal-meter-track"><div class="ps-cal-meter-fill curl" id="ps-cal-curl-fill"></div><div class="ps-cal-meter-marker" id="ps-cal-curl-mark"></div></div>
                    </div>
                  </div>
                </div>

                <div class="ps-cal-controls-col">
                  <div class="ps-cal-presets" id="ps-cal-presets">
                    <span class="ps-cal-preset-lbl">Quick presets</span>
                  </div>

                  <div class="ps-cal-sliders">
                    <label class="ps-cal-slider-item">
                      <div class="ps-cal-slider-head"><span>Punch speed threshold</span><span class="val" id="ps-cal-punch-val">0.56</span></div>
                      <input type="range" id="ps-cal-punch" min="0.25" max="1.10" step="0.02" value="0.56" />
                      <span class="ps-cal-slider-hint">Lower triggers punches more easily. Higher avoids accidental punches.</span>
                    </label>

                    <label class="ps-cal-slider-item">
                      <div class="ps-cal-slider-head"><span>Forward punch threshold</span><span class="val" id="ps-cal-thrust-val">0.42</span></div>
                      <input type="range" id="ps-cal-thrust" min="0.18" max="0.90" step="0.02" value="0.42" />
                      <span class="ps-cal-slider-hint">Controls sensitivity for punches aimed toward the camera.</span>
                    </label>

                    <label class="ps-cal-slider-item">
                      <div class="ps-cal-slider-head"><span>Fist detection</span><span class="val" id="ps-cal-fist-val">1.07</span></div>
                      <input type="range" id="ps-cal-fist" min="0.85" max="1.35" step="0.01" value="1.07" />
                      <span class="ps-cal-slider-hint">Adjust if a closed fist is not detected reliably.</span>
                    </label>

                    <label class="ps-cal-slider-item">
                      <div class="ps-cal-slider-head"><span>Open-palm block detection</span><span class="val" id="ps-cal-palm-val">1.13</span></div>
                      <input type="range" id="ps-cal-palm" min="1.00" max="1.32" step="0.01" value="1.13" />
                      <span class="ps-cal-slider-hint">Adjust if open-palm blocks trigger too early or too late.</span>
                    </label>
                  </div>

                  <div class="ps-cal-wizard" id="ps-cal-wizard">
                    <div class="ps-cal-wizard-head">
                      <span class="ps-cal-wizard-text" id="ps-cal-wizard-text">Auto-calibrate your hand shape and punch speed.</span>
                      <button class="ps-btn-secondary" id="ps-cal-wizard-btn" type="button">Auto-calibrate</button>
                    </div>
                    <div class="ps-cal-wizard-track"><div class="ps-cal-wizard-fill" id="ps-cal-wizard-fill"></div></div>
                  </div>
                </div>
              </div>
            </div>
          </details>
        </div>

        <div class="ps-settings-footer">
          <div class="ps-settings-group">
            <button class="ps-btn-secondary" id="ps-cal-test-audio" type="button">Test sound</button>
            <button class="ps-btn-secondary" id="ps-cal-reset" type="button">Reset defaults</button>
          </div>
          <button class="ps-btn-primary" id="ps-cal-done" type="button">Done</button>
          <nav class="ps-settings-legal" aria-label="Game information"><a href="./privacy-policy.html" target="_blank" rel="noopener noreferrer">Privacy policy</a><a href="./asset-credits.html" target="_blank" rel="noopener noreferrer">Asset credits</a><a href="https://github.com/BayazidHabibSiddikee/PalmStrike/issues" target="_blank" rel="noopener noreferrer">Report an issue</a></nav>
        </div>
      </div>`;
    this.root.appendChild(this.settingsEl);
    if(STATIC_BETA){
      const guide=document.createElement('details');
      guide.className='ps-compact-practice-guide';
      guide.hidden=true;
      guide.innerHTML='<summary>Practice guide &amp; progress</summary>';
      guide.appendChild(this.trainingCardEl);
      this.settingsEl.querySelector('.ps-settings-advanced')?.before(guide);
      this.compactPracticeGuide=guide;
    }

    this.fightViewpointSelect = this.settingsEl.querySelector('#ps-settings-fight-viewpoint')!;
    this.fightViewpointSelect.addEventListener('change', () =>
      this.callbacks.onFightViewpointChange(normalizeFightViewpoint(this.fightViewpointSelect.value)));
    this.graphicsProfileSelect = this.settingsEl.querySelector('#ps-graphics-profile')!;
    this.graphicsProfileSelect.addEventListener('change', () =>
      this.callbacks.onGraphicsProfileChange(normalizeGraphicsProfile(this.graphicsProfileSelect.value)));
    this.settingsSensitivitySlider = this.settingsEl.querySelector('#ps-settings-sensitivity')!;
    this.settingsSensitivityValueEl = this.settingsEl.querySelector('#ps-settings-sensitivity-value')!;
    this.settingsCameraStatusEl = this.settingsEl.querySelector('#ps-settings-camera-status')!;
    this.settingsSensitivitySlider.addEventListener('input', () => {
      const value = parseFloat(this.settingsSensitivitySlider.value);
      this.settingsSensitivityValueEl.textContent = `${value.toFixed(1)}x`;
      this.callbacks.onSensitivityChange(value);
    });

    this.calCanvasEl = this.settingsEl.querySelector('#ps-cal-canvas')!;
    this.calCamOverlayEl = this.settingsEl.querySelector('#ps-cal-cam-overlay')!;
    this.calCamMsgEl = this.settingsEl.querySelector('#ps-cal-cam-msg')!;
    this.calCamToggleBtn = this.settingsEl.querySelector('#ps-cal-cam-toggle')!;
    this.calLightValEl = this.settingsEl.querySelector('#ps-cal-light-val')!;
    this.calDistValEl = this.settingsEl.querySelector('#ps-cal-dist-val')!;
    this.calLeftVelValEl = this.settingsEl.querySelector('#ps-cal-lv-val')!;
    this.calRightVelValEl = this.settingsEl.querySelector('#ps-cal-rv-val')!;
    this.calCurlValEl = this.settingsEl.querySelector('#ps-cal-curl-val')!;
    this.calLeftVelFillEl = this.settingsEl.querySelector('#ps-cal-lv-fill')!;
    this.calRightVelFillEl = this.settingsEl.querySelector('#ps-cal-rv-fill')!;
    this.calCurlFillEl = this.settingsEl.querySelector('#ps-cal-curl-fill')!;
    this.calLeftVelMarkEl = this.settingsEl.querySelector('#ps-cal-lv-mark')!;
    this.calRightVelMarkEl = this.settingsEl.querySelector('#ps-cal-rv-mark')!;
    this.calCurlMarkEl = this.settingsEl.querySelector('#ps-cal-curl-mark')!;
    this.calPunchSlider = this.settingsEl.querySelector('#ps-cal-punch')!;
    this.calThrustSlider = this.settingsEl.querySelector('#ps-cal-thrust')!;
    this.calFistSlider = this.settingsEl.querySelector('#ps-cal-fist')!;
    this.calPalmSlider = this.settingsEl.querySelector('#ps-cal-palm')!;
    this.calPunchValEl = this.settingsEl.querySelector('#ps-cal-punch-val')!;
    this.calThrustValEl = this.settingsEl.querySelector('#ps-cal-thrust-val')!;
    this.calFistValEl = this.settingsEl.querySelector('#ps-cal-fist-val')!;
    this.calPalmValEl = this.settingsEl.querySelector('#ps-cal-palm-val')!;
    this.calWizardEl = this.settingsEl.querySelector('#ps-cal-wizard')!;
    this.calWizardTextEl = this.settingsEl.querySelector('#ps-cal-wizard-text')!;
    this.calWizardFillEl = this.settingsEl.querySelector('#ps-cal-wizard-fill')!;
    this.calWizardBtn = this.settingsEl.querySelector('#ps-cal-wizard-btn')!;
    this.calMuteBtn = this.settingsEl.querySelector('#ps-cal-mute')!;
    this.calSfxSlider = this.settingsEl.querySelector('#ps-cal-sfx')!;
    this.calSfxValEl = this.settingsEl.querySelector('#ps-cal-sfx-val')!;
    this.calAmbSlider = this.settingsEl.querySelector('#ps-cal-amb')!;
    this.calAmbValEl = this.settingsEl.querySelector('#ps-cal-amb-val')!;
    const presetsWrap = this.settingsEl.querySelector('#ps-cal-presets')!;
    for (const p of CAL_PRESETS) {
      const b = document.createElement('button');
      b.className = 'ps-cal-preset-btn';
      b.textContent = p.label;
      b.addEventListener('click', () => {
        this.applyCalibrationUpdate({ ...p.cal });
      });
      presetsWrap.appendChild(b);
      this.calPresetBtns.set(p.id, b);
    }

    const emitSliders = () => {
      this.applyCalibrationUpdate({
        punchVelocityThreshold: parseFloat(this.calPunchSlider.value),
        depthThrustThreshold: parseFloat(this.calThrustSlider.value),
        fistCurlThreshold: parseFloat(this.calFistSlider.value),
        palmOpenThreshold: parseFloat(this.calPalmSlider.value),
      });
    };
    this.calPunchSlider.addEventListener('input', emitSliders);
    this.calThrustSlider.addEventListener('input', emitSliders);
    this.calFistSlider.addEventListener('input', emitSliders);
    this.calPalmSlider.addEventListener('input', emitSliders);

    this.calSfxSlider.addEventListener('input', () => {
      const pct = Math.round(parseFloat(this.calSfxSlider.value));
      this.calSfxValEl.textContent = `${pct}%`;
      this.callbacks.onSfxVolumeChange(pct / 100);
    });
    this.calAmbSlider.addEventListener('input', () => {
      const pct = Math.round(parseFloat(this.calAmbSlider.value));
      this.calAmbValEl.textContent = `${pct}%`;
      this.callbacks.onAmbianceVolumeChange(pct / 100);
    });

    this.settingsEl.querySelector('#ps-cal-close')!.addEventListener('click', () => this.closeSettings());
    this.settingsEl.querySelector('#ps-cal-done')!.addEventListener('click', () => this.closeSettings());
    this.settingsEl.querySelector('#ps-cal-cam-start')!.addEventListener('click', () => this.callbacks.onToggleCamera());
    this.calCamToggleBtn.addEventListener('click', () => this.callbacks.onToggleCamera());
    this.calMuteBtn.addEventListener('click', () => this.callbacks.onToggleMute());
    this.settingsEl.querySelector('#ps-cal-test-audio')!.addEventListener('click', () => this.callbacks.onTestAudio());
    this.settingsEl.querySelector('#ps-cal-reset')!.addEventListener('click', () => {
      this.resetCalibrationWizard();
      this.applyCalibrationUpdate({ ...DEFAULT_CALIBRATION });
      this.settingsSensitivitySlider.value = '1';
      this.settingsSensitivityValueEl.textContent = '1.0x';
      this.callbacks.onSensitivityChange(1);
      this.callbacks.onSfxVolumeChange(0.85);
      this.callbacks.onAmbianceVolumeChange(0.45);
      if (this.lastSnapCache?.save.muted) this.callbacks.onToggleMute();
    });
    this.calWizardBtn.addEventListener('click', () => this.startCalibrationWizard());
  }

  public isTutorialOpen(): boolean {
    return this.tutorialOpen;
  }

  public isSettingsOpen(): boolean {
    return this.settingsOpen;
  }

  private syncActiveCanvas(): void {
    if (this.settingsOpen) {
      this.callbacks.onPipCanvasReady(this.calCanvasEl);
    } else if (this.tutorialOpen) {
      this.callbacks.onPipCanvasReady(this.tutCanvasEl);
    } else {
      this.callbacks.onPipCanvasReady(this.pipCanvasEl);
    }
  }

  public openTutorial(): void {
    this.tutorialOpen = true;
    this.tutorialFlashMsg = '';
    if (this.tutorialStepIndex >= TUTORIAL_STEPS.length) {
      this.tutorialStepIndex = 0;
    }
    this.tutorialEl.classList.remove('hidden');
    this.syncActiveCanvas();
    this.callbacks.onTutorialVisibilityChange(true);
    this.renderTutorial();
  }

  public closeTutorial(): void {
    if (!this.tutorialOpen) return;
    this.tutorialOpen = false;
    if (this.tutorialAdvanceTimer !== null) {
      window.clearTimeout(this.tutorialAdvanceTimer);
      this.tutorialAdvanceTimer = null;
    }
    this.tutorialEl.classList.add('hidden');
    this.syncActiveCanvas();
    this.callbacks.onTutorialVisibilityChange(false);
  }

  public openSettings(): void {
    if (this.settingsOpen) return;
    this.settingsOpen = true;
    this.resetCalibrationWizard();
    this.settingsEl.classList.remove('hidden');
    this.syncActiveCanvas();
    this.callbacks.onSettingsVisibilityChange(true);
    this.renderSettings();
  }

  public closeSettings(): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.resetCalibrationWizard();
    this.settingsEl.classList.add('hidden');
    this.syncActiveCanvas();
    this.callbacks.onSettingsVisibilityChange(false);
  }

  private applyCalibrationUpdate(cal: GestureCalibration): void {
    // Keep palm threshold slightly above fist threshold to avoid dead/inverted zone
    const normalized: GestureCalibration = {
      ...cal,
      palmOpenThreshold: Math.max(cal.fistCurlThreshold + 0.04, cal.palmOpenThreshold),
    };
    if (this.lastSnapCache) {
      this.lastSnapCache = {
        ...this.lastSnapCache,
        save: {
          ...this.lastSnapCache.save,
          calibration: normalized,
        },
      };
    }
    this.callbacks.onCalibrationChange(normalized);
    this.renderSettings();
  }

  private resetCalibrationWizard(): void {
    this.calWizardPhase = 'idle';
    this.calWizardStartMs = 0;
    this.calFistSamples = [];
    this.calPeakSpeed = 0;
    this.calPeakThrust = 0;
    this.calWizardSummary = '';
  }

  private startCalibrationWizard(): void {
    const camActive = this.lastSnapCache?.cameraStatus === 'active';
    if (!camActive) {
      this.callbacks.onToggleCamera();
      this.calWizardEl.className = 'ps-cal-wizard';
      this.calWizardTextEl.textContent = 'Starting camera — click Auto-Calibrate again once your hands appear.';
      this.calWizardFillEl.style.width = '0%';
      return;
    }
    this.calWizardPhase = 'fist';
    this.calWizardStartMs = performance.now();
    this.calFistSamples = [];
    this.calPeakSpeed = 0;
    this.calPeakThrust = 0;
    this.calWizardSummary = '';
    this.renderSettings();
  }

  private stepCalibrationWizard(snap: CombatSnapshot): void {
    if (this.calWizardPhase === 'idle' || this.calWizardPhase === 'done') return;
    if (snap.cameraStatus !== 'active') {
      this.resetCalibrationWizard();
      return;
    }

    const elapsed = performance.now() - this.calWizardStartMs;
    if (this.calWizardPhase === 'fist') {
      const dur = 2400;
      const pct = Math.min(100, (elapsed / dur) * 100);
      this.calWizardEl.className = 'ps-cal-wizard';
      this.calWizardBtn.textContent = 'Restart';
      this.calWizardFillEl.style.width = `${pct.toFixed(0)}%`;

      const ratio =
        snap.leftCurlRatio > 0 && snap.rightCurlRatio > 0
          ? Math.min(snap.leftCurlRatio, snap.rightCurlRatio)
          : snap.leftCurlRatio || snap.rightCurlRatio;
      if (ratio > 0) {
        this.calFistSamples.push(ratio);
      }

      this.calWizardTextEl.textContent =
        snap.handsDetected > 0
          ? 'Step 1/2: Hold a closed FIST in front of the camera...'
          : 'Step 1/2: Hold your hand inside the dashed box and close a fist.';

      if (elapsed >= dur) {
        this.calWizardPhase = 'punch';
        this.calWizardStartMs = performance.now();
      }
      return;
    }

    if (this.calWizardPhase === 'punch') {
      const dur = 3000;
      const pct = Math.min(100, (elapsed / dur) * 100);
      this.calWizardEl.className = 'ps-cal-wizard';
      this.calWizardFillEl.style.width = `${pct.toFixed(0)}%`;

      const spd = Math.max(snap.leftSpeed, snap.rightSpeed);
      if (spd > this.calPeakSpeed) this.calPeakSpeed = spd;
      if (snap.peakThrustVel > this.calPeakThrust) this.calPeakThrust = snap.peakThrustVel;

      this.calWizardTextEl.textContent = `Step 2/2: Throw 2 crisp punches! Peak speed ${this.calPeakSpeed.toFixed(2)}`;

      if (elapsed >= dur) {
        const current = snap.save.calibration;
        let nextFist = current.fistCurlThreshold;
        if (this.calFistSamples.length >= 5) {
          const sorted = [...this.calFistSamples].sort((a, b) => a - b);
          const median = sorted[Math.floor(sorted.length * 0.65)];
          // Add headroom so slightly looser punches still register as fists
          nextFist = Math.min(1.35, Math.max(0.85, Number((median + 0.14).toFixed(2))));
        }

        const nextPunch =
          this.calPeakSpeed >= 0.32
            ? Math.min(1.1, Math.max(0.25, Number((this.calPeakSpeed * 0.68).toFixed(2))))
            : current.punchVelocityThreshold;
        const nextThrust =
          this.calPeakThrust >= 0.24
            ? Math.min(0.9, Math.max(0.18, Number((this.calPeakThrust * 0.68).toFixed(2))))
            : current.depthThrustThreshold;
        const nextPalm = Math.min(1.32, Math.max(nextFist + 0.06, current.palmOpenThreshold));

        this.calWizardPhase = 'done';
        this.calWizardSummary = `Calibrated! Punch ${nextPunch.toFixed(2)} · Thrust ${nextThrust.toFixed(2)} · Fist ${nextFist.toFixed(2)}`;
        this.applyCalibrationUpdate({
          punchVelocityThreshold: nextPunch,
          depthThrustThreshold: nextThrust,
          fistCurlThreshold: nextFist,
          palmOpenThreshold: nextPalm,
        });
      }
    }
  }

  private renderSettings(): void {
    if (!this.settingsOpen) return;
    const snap = this.lastSnapCache;
    if (!snap) return;

    this.graphicsProfileSelect.value = snap.save.graphicsProfile;
    this.fightViewpointSelect.value = normalizeFightViewpoint(snap.save.fightViewpoint);
    this.stepCalibrationWizard(snap);

    const camActive = snap.cameraStatus === 'active';
    const camLoading = snap.cameraStatus === 'loading';
    this.calCamOverlayEl.classList.toggle('hidden', camActive);
    this.calCamToggleBtn.disabled = !!snap.manualPractice;
    this.settingsEl.querySelector<HTMLButtonElement>('#ps-cal-cam-start')!.disabled = !!snap.manualPractice;
    this.calCamToggleBtn.classList.toggle('active', camActive);
    this.calCamToggleBtn.textContent = camActive
      ? 'Disable Camera'
      : camLoading
        ? 'Loading Hand AI...'
        : 'Enable Camera';
    if (!camActive) {
      this.calCamMsgEl.textContent =
        snap.cameraStatus === 'loading'
          ? 'Loading hand tracking...'
          : snap.cameraStatus === 'denied'
            ? 'Camera access denied. Allow webcam permission in your browser.'
            : snap.cameraStatus === 'unavailable'
              ? 'No webcam detected on this device.'
              : 'Enable your webcam to preview hand tracking.';
    }
    this.settingsCameraStatusEl.textContent = camActive?'On':snap.cameraStatus==='loading'?'Starting…':snap.cameraStatus==='denied'?'Permission denied':snap.cameraStatus==='unavailable'?'No camera':snap.cameraStatus==='error'?'Unavailable':'Off';
    const diagnostics=this.settingsEl.querySelector<HTMLElement>('#ps-camera-diagnostics')!;
    diagnostics.textContent=camActive&&snap.cameraTiming?.processingMs
      ? `Camera · ${Math.round(snap.cameraTiming.processingMs)}ms · ${snap.cameraTiming.rawHands ?? '—'} hands${snap.renderTiming?.drawsPerSecond != null ? ' · '+Math.round(snap.renderTiming.drawsPerSecond)+' draws/s' : ''}`
      : this.settingsCameraStatusEl.textContent;
    this.settingsCameraStatusEl.classList.toggle('active', camActive);
    const lastFight = this.settingsEl.querySelector<HTMLElement>('#ps-last-fight-tracking')!;
    lastFight.textContent = snap.lastFightTracking || '';
    lastFight.hidden = !snap.lastFightTracking;

    if (document.activeElement !== this.settingsSensitivitySlider) {
      this.settingsSensitivitySlider.value = String(snap.save.sensitivity);
    }
    this.settingsSensitivityValueEl.textContent = `${snap.save.sensitivity.toFixed(1)}x`;

    // Lighting diagnostic
    if (!camActive) {
      this.calLightValEl.textContent = 'Camera Off';
      this.calLightValEl.className = 'ps-cal-env-val';
    } else if (snap.frameLuma < 0.24) {
      this.calLightValEl.textContent = 'Dim · Add Light';
      this.calLightValEl.className = 'ps-cal-env-val alert';
    } else if (snap.frameLuma < 0.34) {
      this.calLightValEl.textContent = 'Slightly Low';
      this.calLightValEl.className = 'ps-cal-env-val warn';
    } else if (snap.frameLuma > 0.86) {
      this.calLightValEl.textContent = 'Very Bright';
      this.calLightValEl.className = 'ps-cal-env-val warn';
    } else {
      this.calLightValEl.textContent = 'Good Light';
      this.calLightValEl.className = 'ps-cal-env-val good';
    }

    // Distance diagnostic from normalized hand scale
    if (!camActive || snap.handsDetected === 0) {
      this.calDistValEl.textContent = 'Show Hand';
      this.calDistValEl.className = 'ps-cal-env-val';
    } else if (snap.avgHandScale < 0.11) {
      this.calDistValEl.textContent = 'Far · Move Closer';
      this.calDistValEl.className = 'ps-cal-env-val warn';
    } else if (snap.avgHandScale > 0.36) {
      this.calDistValEl.textContent = 'Close · Step Back';
      this.calDistValEl.className = 'ps-cal-env-val warn';
    } else {
      this.calDistValEl.textContent = 'Ideal Distance';
      this.calDistValEl.className = 'ps-cal-env-val good';
    }

    // Sliders & exact labels
    const cal = snap.save.calibration;
    if (Math.abs(parseFloat(this.calPunchSlider.value) - cal.punchVelocityThreshold) > 0.005) {
      this.calPunchSlider.value = String(cal.punchVelocityThreshold);
    }
    if (Math.abs(parseFloat(this.calThrustSlider.value) - cal.depthThrustThreshold) > 0.005) {
      this.calThrustSlider.value = String(cal.depthThrustThreshold);
    }
    if (Math.abs(parseFloat(this.calFistSlider.value) - cal.fistCurlThreshold) > 0.005) {
      this.calFistSlider.value = String(cal.fistCurlThreshold);
    }
    if (Math.abs(parseFloat(this.calPalmSlider.value) - cal.palmOpenThreshold) > 0.005) {
      this.calPalmSlider.value = String(cal.palmOpenThreshold);
    }
    this.calPunchValEl.textContent = cal.punchVelocityThreshold.toFixed(2);
    this.calThrustValEl.textContent = cal.depthThrustThreshold.toFixed(2);
    this.calFistValEl.textContent = cal.fistCurlThreshold.toFixed(2);
    this.calPalmValEl.textContent = cal.palmOpenThreshold.toFixed(2);

    // Highlight matching preset chip
    for (const p of CAL_PRESETS) {
      const btn = this.calPresetBtns.get(p.id);
      if (!btn) continue;
      const matches =
        Math.abs(p.cal.punchVelocityThreshold - cal.punchVelocityThreshold) < 0.02 &&
        Math.abs(p.cal.depthThrustThreshold - cal.depthThrustThreshold) < 0.02 &&
        Math.abs(p.cal.fistCurlThreshold - cal.fistCurlThreshold) < 0.02 &&
        Math.abs(p.cal.palmOpenThreshold - cal.palmOpenThreshold) < 0.02;
      btn.classList.toggle('active', matches);
    }

    // Live velocity meters (scaled 0..1.40) with threshold marker at effective punch threshold
    const velScale = 1.4;
    const effPunch = cal.punchVelocityThreshold / Math.max(0.5, snap.save.sensitivity);
    const markPct = Math.min(98, Math.max(2, (effPunch / velScale) * 100));
    this.calLeftVelMarkEl.style.left = `${markPct.toFixed(1)}%`;
    this.calRightVelMarkEl.style.left = `${markPct.toFixed(1)}%`;

    const lvPct = Math.min(100, (snap.leftSpeed / velScale) * 100);
    const rvPct = Math.min(100, (snap.rightSpeed / velScale) * 100);
    this.calLeftVelFillEl.style.width = `${lvPct.toFixed(0)}%`;
    this.calLeftVelFillEl.classList.toggle('hit', snap.leftSpeed >= effPunch);
    this.calRightVelFillEl.style.width = `${rvPct.toFixed(0)}%`;
    this.calRightVelFillEl.classList.toggle('hit', snap.rightSpeed >= effPunch);
    this.calLeftVelValEl.textContent = `${snap.leftSpeed.toFixed(2)} / ${effPunch.toFixed(2)}`;
    this.calRightVelValEl.textContent = `${snap.rightSpeed.toFixed(2)} / ${effPunch.toFixed(2)}`;

    // Live fist curl gauge: inverted so tighter fist fills rightwards toward 100%
    // Maps curlRatio [1.65 open -> 0.55 tight fist] to [0% -> 100%]
    const curlToPct = (r: number) => Math.min(100, Math.max(0, ((1.65 - r) / (1.65 - 0.55)) * 100));
    const bestRatio =
      snap.leftCurlRatio > 0 && snap.rightCurlRatio > 0
        ? Math.min(snap.leftCurlRatio, snap.rightCurlRatio)
        : snap.leftCurlRatio || snap.rightCurlRatio;
    const fistMarkPct = curlToPct(cal.fistCurlThreshold);
    this.calCurlMarkEl.style.left = `${fistMarkPct.toFixed(1)}%`;
    if (bestRatio > 0) {
      this.calCurlFillEl.style.width = `${curlToPct(bestRatio).toFixed(0)}%`;
      this.calCurlFillEl.classList.toggle('hit', bestRatio < cal.fistCurlThreshold);
      const tag = bestRatio < cal.fistCurlThreshold ? 'FIST' : bestRatio > cal.palmOpenThreshold ? 'PALM' : 'NEUTRAL';
      this.calCurlValEl.textContent = `${bestRatio.toFixed(2)} (${tag})`;
    } else {
      this.calCurlFillEl.style.width = '0%';
      this.calCurlFillEl.classList.remove('hit');
      this.calCurlValEl.textContent = `-- (thr ${cal.fistCurlThreshold.toFixed(2)})`;
    }

    // Wizard idle / done state
    if (this.calWizardPhase === 'idle') {
      this.calWizardEl.className = 'ps-cal-wizard';
      this.calWizardBtn.textContent = 'Auto-Calibrate';
      this.calWizardFillEl.style.width = '0%';
      this.calWizardTextEl.textContent =
        'Run Auto-Calibrate to measure your fist shape and punch speed automatically.';
    } else if (this.calWizardPhase === 'done') {
      this.calWizardEl.className = 'ps-cal-wizard done';
      this.calWizardBtn.textContent = 'Run Again';
      this.calWizardFillEl.style.width = '100%';
      this.calWizardTextEl.textContent = this.calWizardSummary;
    }

    // Audio mixer state
    const sfxPct = Math.round((snap.save.sfxVolume ?? 0.85) * 100);
    const ambPct = Math.round((snap.save.ambianceVolume ?? 0.45) * 100);
    if (document.activeElement !== this.calSfxSlider) {
      this.calSfxSlider.value = String(sfxPct);
    }
    if (document.activeElement !== this.calAmbSlider) {
      this.calAmbSlider.value = String(ambPct);
    }
    this.calSfxValEl.textContent = snap.save.muted ? 'Muted' : `${sfxPct}%`;
    this.calAmbValEl.textContent = snap.save.muted ? 'Muted' : `${ambPct}%`;
    this.calMuteBtn.textContent = snap.save.muted ? 'Muted (Unmute)' : 'Audio On';
    this.calMuteBtn.classList.toggle('active', !snap.save.muted);

  }

  public notifyTutorialMove(move: MoveType): void {
    if (!this.tutorialOpen) return;
    if (this.tutorialAdvanceTimer !== null) return;
    const step = TUTORIAL_STEPS[this.tutorialStepIndex];
    if (!step) return;
    if (move !== step.move) return;

    const alreadyComplete = this.tutorialCompleted.has(move);
    this.tutorialCompleted.add(move);
    this.tutorialFlashMsg = `NICE! ${step.title.toUpperCase()} DETECTED`;
    if (!alreadyComplete) {
      this.callbacks.onTutorialStepComplete(move);
    }
    this.renderTutorial();

    this.tutorialAdvanceTimer = window.setTimeout(() => {
      this.tutorialAdvanceTimer = null;
      if (!this.tutorialOpen) return;
      this.tutorialFlashMsg = '';
      if (this.tutorialStepIndex < TUTORIAL_STEPS.length - 1) {
        this.tutorialStepIndex++;
      } else if (this.tutorialCompleted.size >= TUTORIAL_STEPS.length) {
        this.tutorialStepIndex = TUTORIAL_STEPS.length;
      }
      this.renderTutorial();
    }, 900);
  }

  private renderTutorial(): void {
    if (!this.tutorialOpen) return;
    const snap = this.lastSnapCache;
    const isComplete = this.tutorialStepIndex >= TUTORIAL_STEPS.length;

    // Update stepper chips
    this.tutStepperBtns.forEach((btn, idx) => {
      const s = TUTORIAL_STEPS[idx];
      const done = this.tutorialCompleted.has(s.move);
      btn.classList.toggle('active', !isComplete && idx === this.tutorialStepIndex);
      btn.classList.toggle('done', done);
      btn.textContent = done ? `✓ ${s.short}` : `${idx + 1}. ${s.short}`;
    });

    // Camera overlay & button state
    const camStatus = snap?.cameraStatus ?? 'off';
    const camActive = camStatus === 'active';
    const camLoading = camStatus === 'loading';
    this.tutCamOverlayEl.classList.toggle('hidden', camActive);
    this.tutCamToggleBtn.classList.toggle('active', camActive);
    this.tutCamToggleBtn.textContent = camActive
      ? 'Disable Camera'
      : camLoading
        ? 'Loading Hand AI...'
        : 'Enable Camera';
    if (!camActive) {
      this.tutCamOverlayMsgEl.textContent =
        camStatus === 'loading'
          ? 'Loading MediaPipe hand tracking...'
          : camStatus === 'denied'
            ? 'Camera permission denied. Allow access in your browser to continue.'
            : camStatus === 'unavailable'
              ? 'No webcam detected. Connect a camera to practice hand gestures.'
              : 'Enable your camera to practice the hand gesture shown.';
    }

    // Telemetry bars & pose tags
    if (snap) {
      const lPose = snap.leftPose ?? 'none';
      const rPose = snap.rightPose ?? 'none';
      this.tutLeftPoseEl.textContent = lPose === 'none' ? '--' : lPose.toUpperCase();
      this.tutLeftPoseEl.className = `ps-tut-meter-pose ${lPose}`;
      this.tutRightPoseEl.textContent = rPose === 'none' ? '--' : rPose.toUpperCase();
      this.tutRightPoseEl.className = `ps-tut-meter-pose ${rPose}`;

      const lPct = Math.min(100, ((snap.leftPower ?? 0) / 1.5) * 100);
      const rPct = Math.min(100, ((snap.rightPower ?? 0) / 1.5) * 100);
      this.tutLeftFillEl.style.width = `${lPct.toFixed(0)}%`;
      this.tutLeftFillEl.classList.toggle('hot', (snap.leftPower ?? 0) >= 1);
      this.tutRightFillEl.style.width = `${rPct.toFixed(0)}%`;
      this.tutRightFillEl.classList.toggle('hot', (snap.rightPower ?? 0) >= 1);

      if (Math.abs(parseFloat(this.tutSensInput.value) - snap.save.sensitivity) > 0.05) {
        this.tutSensInput.value = String(snap.save.sensitivity);
      }
      this.tutSensValEl.textContent = `${snap.save.sensitivity.toFixed(1)}x`;
    }

    this.tutStepBodyEl.classList.toggle('hidden', isComplete);
    this.tutCompleteEl.classList.toggle('hidden', !isComplete);
    if (isComplete) return;

    const step = TUTORIAL_STEPS[this.tutorialStepIndex];
    this.tutIconEl.innerHTML = step.iconSvg;
    this.tutStepTagEl.textContent = `Step ${this.tutorialStepIndex + 1} of ${TUTORIAL_STEPS.length} · Gesture practice`;
    this.tutStepNameEl.textContent = step.title;
    this.tutStepDescEl.textContent = step.instruction;
    this.tutPrevBtn.disabled = this.tutorialStepIndex === 0;
    this.tutSkipBtn.textContent = this.tutorialStepIndex === TUTORIAL_STEPS.length - 1 ? 'Finish' : 'Skip';

    // Smart real-time coaching hint driven by MediaPipe diagnostics
    if (this.tutorialFlashMsg) {
      this.tutCoachEl.className = 'ps-tut-coach success';
      this.tutCoachEl.textContent = this.tutorialFlashMsg;
      return;
    }

    if (!camActive || !snap) {
      this.tutCoachEl.className = 'ps-tut-coach';
      this.tutCoachEl.textContent = 'Enable your camera, then perform the gesture shown.';
      return;
    }

    this.tutCoachEl.className = 'ps-tut-coach live';
    if (snap.handsDetected === 0) {
      this.tutCoachEl.textContent = 'No hands in frame yet — sit back slightly and hold your hands in the preview box.';
      return;
    }

    const lPose = snap.leftPose;
    const rPose = snap.rightPose;
    if (step.move === MoveType.LEFT_PUNCH) {
      if (lPose === 'none') {
        this.tutCoachEl.textContent = 'Bring your LEFT hand into view, clench a fist, and jab forward.';
      } else if (lPose === 'palm') {
        this.tutCoachEl.textContent = 'Left hand seen as OPEN PALM — curl fingers into a FIST, then punch past the gold line!';
      } else if (lPose === 'fist') {
        this.tutCoachEl.textContent = `LEFT FIST locked! Jab faster forward (${Math.min(99, Math.round(snap.leftPower * 100))}% power).`;
      } else {
        this.tutCoachEl.textContent = 'Tighten your left hand into a fist and thrust forward toward the camera.';
      }
    } else if (step.move === MoveType.RIGHT_PUNCH) {
      if (rPose === 'none') {
        this.tutCoachEl.textContent = 'Bring your RIGHT hand into view, clench a fist, and punch forward.';
      } else if (rPose === 'palm') {
        this.tutCoachEl.textContent = 'Right hand seen as OPEN PALM — curl fingers into a FIST, then punch past the gold line!';
      } else if (rPose === 'fist') {
        this.tutCoachEl.textContent = `RIGHT FIST locked! Punch faster forward (${Math.min(99, Math.round(snap.rightPower * 100))}% power).`;
      } else {
        this.tutCoachEl.textContent = 'Tighten your right hand into a fist and thrust forward toward the camera.';
      }
    } else if (step.move === MoveType.BLOCK) {
      if (lPose === 'fist' || rPose === 'fist') {
        this.tutCoachEl.textContent = 'Fist detected — spread all fingers wide open toward the camera to BLOCK!';
      } else {
        this.tutCoachEl.textContent = 'Hold either OPEN PALM steady in front of your chest.';
      }
    } else if (step.move === MoveType.STRONG_GUARD) {
      if (snap.handsDetected < 2) {
        this.tutCoachEl.textContent = 'Only 1 hand visible — raise BOTH hands into frame and bring them close together.';
      } else {
        this.tutCoachEl.textContent = 'Both hands visible! Pull your fists or palms closer together in front of your chest.';
      }
    } else if (step.move === MoveType.HEAVY_STRIKE) {
      this.tutCoachEl.textContent = snap.handsDetected < 2
        ? 'Show both hands first.'
        : 'Hold index + middle up for 0.15s, with the other two fingers curled. Release to repeat.';
    } else if (step.move === MoveType.SPECIAL) {
      if (snap.handsDetected < 2) {
        this.tutCoachEl.textContent = 'Raise BOTH hands high into the upper half of the camera frame together.';
      } else if (lPose === 'palm' || rPose === 'palm') {
        this.tutCoachEl.textContent = 'Both hands seen — curl them into FISTS and lift them high together!';
      } else {
        this.tutCoachEl.textContent = 'Hold both fists still, side-by-side and uncrossed at chest height for 0.3s. Open or lower a hand before repeating.';
      }
    }
  }

  private selectedArenaCache: ArenaId = ArenaId.TRAINING_VILLAGE;
  private currentSelectedArena(): ArenaId {
    return this.selectedArenaCache;
  }

  public render(snap: CombatSnapshot): void {
    this.lastSnapCache = snap;
    this.selectedArenaCache = snap.arenaId;
    const isTitle = snap.phase === GamePhase.TITLE;
    const isModal =
      snap.phase === GamePhase.PAUSED ||
      snap.phase === GamePhase.VICTORY ||
      snap.phase === GamePhase.DEFEAT;

    if (!isTitle && this.tutorialOpen) {
      this.closeTutorial();
    }

    this.titleEl.classList.toggle('hidden', !isTitle);
    this.hudLayerEl.classList.toggle('hidden', isTitle);
    this.modalEl.classList.toggle('hidden', !isModal);
    this.modalEl.classList.toggle('victory-showcase', snap.phase === GamePhase.VICTORY);

    // Camera status buttons
    const camActive = snap.cameraStatus === 'active';
    const camLabel =
      snap.cameraStatus === 'loading'
        ? 'Cancel Camera'
        : snap.cameraStatus === 'active'
          ? 'Cam: On'
          : snap.cameraStatus === 'denied'
            ? 'Cam: Denied'
            : snap.cameraStatus === 'unavailable'
              ? 'No Camera'
              : 'Cam: Off';
    const viewLabel = fightViewpointLabel(snap.save.fightViewpoint);
    const viewText = 'View: ' + viewLabel;
    for (const button of [this.fightViewpointBtn, this.practiceViewpointBtn]) {
      if (button.textContent !== viewText) button.textContent = viewText;
      const ariaLabel = 'Fight viewpoint: ' + viewLabel + '. Change viewpoint';
      if (button.getAttribute('aria-label') !== ariaLabel) button.setAttribute('aria-label', ariaLabel);
    }
    this.fightViewpointBtn.classList.toggle('hidden', snap.phase !== GamePhase.PLAYING && snap.phase !== GamePhase.TRAINING);
    if(this.compactViewMenu){
      const summary=this.compactViewMenu.querySelector('summary')!;
      const label='Fight viewpoint: '+viewLabel;
      if(summary.getAttribute('aria-label')!==label)summary.setAttribute('aria-label',label);
      summary.title='View: '+viewLabel;
      this.compactViewMenu.querySelectorAll<HTMLButtonElement>('[data-compact-view]').forEach(button=>{
        const selected=button.dataset.compactView===normalizeFightViewpoint(snap.save.fightViewpoint);
        if(button.getAttribute('aria-pressed')!==String(selected))button.setAttribute('aria-pressed',String(selected));
        button.classList.toggle('active',selected);
      });
      if(isTitle)this.compactViewMenu.open=false;
    }
    this.dockCamBtn.textContent = camLabel;
    this.dockCamBtn.classList.toggle('cam-on', camActive);
    this.dockCamBtn.setAttribute(
      'aria-label',
      snap.cameraStatus === 'loading'
        ? 'Cancel camera startup'
        : camActive ? 'Disable camera' : `Enable camera (${camLabel})`,
    );
    this.titleCamBtn.textContent = STATIC_BETA
      ? (camActive || snap.cameraStatus === 'loading' ? 'Cancel camera' : 'Retry camera')
      : camActive ? (snap.cameraReady ? 'Camera Ready' : 'Camera On') : camLabel === 'Cam: Off' ? 'Enable Camera' : camLabel;
    if (STATIC_BETA) {
      const setup = this.titleEl.querySelector<HTMLElement>('#ps-camera-setup')!;
      setup.hidden = snap.cameraStatus === 'off' && !snap.cameraWaiting && snap.publicFighterStatus !== 'failed';
      const play = this.titleEl.querySelector<HTMLButtonElement>('#ps-start-duel')!;
      const label = this.titleEl.querySelector<HTMLElement>('#ps-enter-label')!;
      const waiting = snap.cameraWaiting && (camActive || snap.cameraStatus === 'loading');
      const searching = ANONYMOUS_BETA && snap.serverRoom?.anonymous && ['connecting','connected'].includes(snap.serverRoom.status) && snap.serverRoom.phase==='lobby';
      play.disabled = waiting || !!searching;
      const practice = this.titleEl.querySelector<HTMLButtonElement>('#ps-camera-practice')!;
      practice.disabled = waiting || !!searching;
      if(ANONYMOUS_BETA){
        const find = this.titleEl.querySelector<HTMLButtonElement>('#ps-find-opponent')!;
        find.disabled = waiting || !!searching;
        const cancel = this.titleEl.querySelector<HTMLButtonElement>('#ps-cancel-matchmaking')!;
        cancel.hidden = !searching && !(waiting && this.staticEntryOnline);
        const status = this.titleEl.querySelector<HTMLElement>('#ps-matchmaking-status')!;
        find.textContent = waiting && this.staticEntryOnline ? 'Preparing…' : 'Find Opponent';
        status.textContent = searching ? 'Finding an anonymous opponent…' : snap.serverRoom?.anonymous && snap.serverRoom.error ? snap.serverRoom.error : '';
      }
      practice.textContent = waiting && this.staticEntryPractice ? 'Preparing…' : 'Practice';
      label.textContent = waiting ? (camActive ? 'Preparing match…' : 'Starting camera…') : 'Enter Arena';
      if (waiting && snap.gestureLabel === 'Waiting for camera frames') label.textContent = 'Waiting for camera frames…';
      if (waiting && snap.publicFighterStatus === 'loading') label.textContent = 'Loading fighters…';
      if (waiting && (this.staticEntryPractice || this.staticEntryOnline)) label.textContent = 'Enter Arena';
      if (snap.publicFighterStatus === 'failed') {
        if (this.staticEntryPractice) practice.textContent = 'Retry Practice';
        else label.textContent = 'Retry Enter Arena';
        this.titleCamBtn.textContent = 'Retry setup';
      }
      const help = this.titleEl.querySelector<HTMLElement>('#ps-camera-help')!;
      help.textContent = snap.publicFighterStatus === 'failed' ? 'Fighters could not load. Retry when the connection is ready.' : snap.publicFighterStatus === 'loading' ? 'Loading both fighters locally. No gesture required to enter.' : camActive && snap.cameraTiming && snap.cameraTiming.pressureMs>=400 ? 'Camera connected but tracking is slow. Close other camera apps or try Smooth in Settings.' : cameraStartupHelp(snap);
    }
    const cameraReadyEl = this.titleEl.querySelector<HTMLElement>('#ps-camera-ready')!;
    const slowTracking=camActive&&snap.cameraTiming&&snap.cameraTiming.pressureMs>=400;
    const cameraMessage = STATIC_BETA&&isTitle&&snap.cameraWaiting&&slowTracking
      ? 'Camera connected · tracking slow ('+Math.round(snap.cameraTiming!.pressureMs)+'ms)'
      : STATIC_BETA&&isTitle&&snap.cameraWaiting&&camActive&&snap.publicFighterStatus!=='loading'
      ? 'Checking fresh camera frames…' : cameraReadinessMessage(snap);
    if (cameraReadyEl.textContent !== cameraMessage) cameraReadyEl.textContent = cameraMessage;
    cameraReadyEl.dataset.ready = String(snap.cameraReady);
    this.titleCamBtn.classList.toggle('active', camActive);
    this.titleCamBtn.setAttribute('aria-pressed', String(camActive));
    const idle = (status: string) => status === 'idle' || status === 'disconnected' || status === 'error';
    const practiceStart = this.titleEl.querySelector<HTMLButtonElement>('#ps-start-practice')!;
    practiceStart.disabled = !idle(snap.onlineStatus) || !idle(snap.serverRoom?.status ?? 'idle');
    practiceStart.title = practiceStart.disabled ? 'Leave your multiplayer room before local practice.' : 'Practice without a camera; no saved score.';

    const isReplay = snap.phase === GamePhase.REPLAY;
    const voice = this.callbacks.getVoiceChatState();
    const canUseVoice =
      snap.mode === 'server_arena' &&
      snap.serverRoom?.connected === true &&
      snap.serverRoom.phase === 'fighting' &&
      snap.serverRoom.voiceLifecycleVersion===2 &&
      snap.serverRoom.selfTeam !== 'spectator' &&
      !isReplay;
    this.voiceControlEl.classList.toggle('hidden', !canUseVoice);
    this.voiceMicBtn.textContent = voice.status === 'connecting'
      ? 'Connecting…'
      : !voice.joined
        ? (voice.status === 'error' ? 'Retry Voice' : 'Join Voice')
        : voice.muted
          ? 'Unmute'
          : 'Mute';
    this.voiceMicBtn.disabled = voice.status === 'connecting';
    this.voiceMicBtn.classList.toggle('active', voice.joined && !voice.muted);
    this.voiceMicBtn.setAttribute('aria-pressed', String(voice.joined && !voice.muted));
    this.voiceMicBtn.setAttribute(
      'aria-label',
      voice.status === 'connecting'
        ? 'Connecting to room voice'
        : !voice.joined
          ? voice.status === 'error' ? `Retry room voice: ${voice.message}` : 'Join room voice and enable microphone'
          : voice.muted ? 'Unmute microphone' : 'Mute microphone',
    );
    this.voiceLeaveBtn.hidden = !voice.joined && voice.status!=='connecting';
    this.voiceLeaveBtn.textContent = voice.status==='connecting'?'Cancel Voice':'Leave Voice';
    this.voiceStatusEl.textContent = voice.joined
      ? 'VOICE LIVE · ' + voice.participants
      : voice.status === 'connecting'
        ? 'CONNECTING'
        : voice.status === 'error'
          ? (voice.message ? 'VOICE: ' + voice.message : 'VOICE ERROR')
          : 'VOICE OFF';
    this.voiceStatusEl.dataset.state = voice.joined
      ? voice.muted
        ? 'muted'
        : 'live'
      : voice.status;
    this.voiceStatusEl.title = voice.message;

    // Mute button
    this.dockMuteBtn.textContent = snap.save.muted ? 'Muted' : 'Audio On';
    this.dockMuteBtn.classList.toggle('active', !snap.save.muted);

    // Show PIP only when camera is active or loading (hidden during replay playback)
    this.pipVisible = snap.cameraStatus === 'active' || snap.cameraStatus === 'loading';
    if (STATIC_BETA) {
      // Move the existing canvas rather than duplicating capture or inference.
      const parent = isTitle ? this.titleEl.querySelector('#ps-title-preview')! : this.hudLayerEl;
      if (this.pipCardEl.parentElement !== parent) parent.appendChild(this.pipCardEl);
    }
    this.pipCardEl.classList.toggle('hidden', !this.pipVisible || (isTitle && !STATIC_BETA) || isReplay);
    this.dockAnchorEl.classList.toggle('hidden', isReplay || !!snap.manualPractice);
    this.practicePadEl.classList.toggle('hidden', !snap.manualPractice || snap.phase !== GamePhase.TRAINING);
    this.replayBarEl.classList.toggle('hidden', !isReplay || !snap.replayState);
    const cleanView = isReplay && !!snap.replayState?.cleanView;
    this.hudLayerEl.classList.toggle('ps-capture-view', cleanView);
    this.hudLayerEl.querySelector('#ps-rep-return')!.classList.toggle('hidden', !cleanView);
    if (this.pipVisible) {
      this.pipStatusEl.textContent = snap.gestureLabel === 'Waiting for camera frames'
        ? 'TRACKING SLOW' + (snap.cameraTiming?.processingMs ? ' · '+Math.round(snap.cameraTiming.processingMs)+'ms' : '')
        : snap.cameraStatus === 'loading' ? 'INITIALIZING' : snap.cameraReady ? 'TRACKING' : 'SHOW HANDS';
      this.pipStatusEl.title = snap.cameraTiming
        ? `Local tracking: ${Math.round(snap.cameraTiming.processingMs)}ms processing · ${Math.round(snap.cameraTiming.cadenceMs)}ms frame gap · ${snap.cameraTiming.edge}px capture · detector saw ${snap.cameraTiming.rawHands ?? '—'} hands${snap.renderTiming?.drawsPerSecond != null ? ' · '+Math.round(snap.renderTiming.drawsPerSecond)+' submitted draws/s ('+snap.renderTiming.mode+') · '+Math.round(snap.renderTiming.submissionMs)+'ms draw' : ''}`
        : '';
      this.pipHandsEl.textContent = `${snap.handsDetected} ${snap.handsDetected === 1 ? 'HAND' : 'HANDS'}`;
      this.pipGestureEl.textContent = snap.gestureLabel || 'IDLE';
    }

    if (this.rosterModal.isOpen()) this.rosterModal.render(snap);
    if (this.abilityModal.isOpen()) this.abilityModal.render(snap);
    if (this.vrmModal.isOpen()) this.vrmModal.render(snap);
    if (this.onlineModal.isOpen()) this.onlineModal.render(snap);
    if (this.replayModal.isOpen()) this.replayModal.render(snap);

    if (isTitle) {
      const streak = snap.save.winStreak > 0 ? ` · STREAK ${snap.save.winStreak}` : '';
      const crowns = snap.save.arcadeClears > 0 ? ` · ★${snap.save.arcadeClears}` : '';
      const dailyStreak = snap.save.dailyTrial.streak > 0 ? ` · DAILY ${snap.save.dailyTrial.streak}D` : '';
      this.titleStatsEl.textContent = `WINS ${snap.save.wins} · BEST ${snap.save.highScore}${streak}${crowns}${dailyStreak}`;

      const packDef = GAME_PACKS[snap.gamePack];
      const stDef = STYLES[snap.styleId];
      const arDef = ARENAS[snap.arenaId];
      this.titleLoadoutSummaryEl.textContent = STATIC_BETA ? `${arDef.name} · ${packDef.name}` : `${packDef.name.toUpperCase()} (${packDef.badge}) · ${stDef.name.toUpperCase()} · ${arDef.name.toUpperCase()}`;

      const repCount = snap.replays?.length ?? 0;
      this.openReplaysBtn.textContent = repCount > 0 ? `Battle Replays (${repCount})` : 'Battle Replays';
      const activeAbCount = snap.save.customAbilities.filter((a) => a.enabled).length;
      this.openAbilitiesBtn.textContent = `Ability Designer (${activeAbCount})`;
      const clearedToday = snap.save.dailyTrial.lastCompletedDate === getLocalDateKey();
      this.startDailyBtn.textContent = clearedToday ? 'Daily ✓' : 'Daily Trial';
      this.startDailyBtn.classList.toggle('active', clearedToday);
      for (const [dId, btn] of this.diffBtns.entries()) {
        btn.classList.toggle('active', snap.difficulty === dId);
      }
      for (const [pId, card] of this.packCards.entries()) {
        card.classList.toggle('active', snap.gamePack === pId);
      }
      this.renderTitleArenaStrip(snap);
      if (this.tutorialOpen) {
        this.renderTutorial();
      }
      if (this.settingsOpen) {
        this.renderSettings();
      }
      return;
    }

    const activePack = GAME_PACKS[snap.gamePack];
    if (snap.customAbilityProgress && snap.phase !== GamePhase.REPLAY) {
      this.customProgPillEl.classList.remove('hidden');
      this.customProgPillEl.textContent = `${snap.customAbilityProgress.name.toUpperCase()} ${snap.customAbilityProgress.matched}/${snap.customAbilityProgress.total}`;
      this.customProgPillEl.style.borderColor = `#${snap.customAbilityProgress.colorHex.toString(16).padStart(6, '0')}`;
    } else {
      this.customProgPillEl.classList.add('hidden');
    }

    const chat=this.hudLayerEl.querySelector<HTMLDetailsElement>('#ps-duel-chat')!;
    const channel=snap.duelChat;
    const available=!!channel?.available&&!isReplay;
    chat.classList.toggle('hidden',!available);
    if(!available){if(chat.open)chat.open=false;this.lastDuelChatId='';this.lastChatRenderKey='';}
    else if(channel){
      const lines=chat.querySelector<HTMLElement>('#ps-duel-chat-lines')!;
      if(this.lastDuelChatId!==channel.boutId){
        this.lastDuelChatId=channel.boutId;
        chat.querySelector<HTMLInputElement>('#ps-duel-chat-input')!.value='';
        chat.querySelector('#ps-duel-chat-status')!.textContent='';
      }
      const key=JSON.stringify(channel.lines);
      if(key!==this.lastChatRenderKey){
        this.lastChatRenderKey=key;lines.replaceChildren();
        for(const line of channel.lines){
          const row=document.createElement('div');row.className='ps-chat-line '+line.from;
          const who=document.createElement('b');who.textContent=line.from==='you'?'You: ':'Opponent: ';
          const message=document.createElement('span');message.textContent=line.text;row.append(who,message);lines.appendChild(row);
        }
        lines.scrollTop=lines.scrollHeight;
      }
    }

    // Active HUD bars
    const pPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    const ePct = Math.max(0, Math.min(100, (snap.enemyHp / snap.enemyMaxHp) * 100));
    const styleCfg = STYLES[snap.styleId];
    const fighterDisplay = (snap.vrmP1Name || snap.save.fighterProfile.name || 'Challenger').toUpperCase();
    this.pNameEl.textContent = `${fighterDisplay} · ${styleCfg.name.toUpperCase()}`;
    this.pHpNumEl.textContent = String(Math.ceil(snap.playerHp));
    this.pHpFillEl.style.width = `${pPct}%`;
    this.pHpTrailEl.style.width = `${pPct}%`;

    this.pChiFillEl.style.width = `${Math.min(100, snap.playerChi)}%`;
    this.pChiFillEl.classList.toggle('ready', snap.playerChi >= 100||snap.playerChiReserve===true);
    const compactChi=this.hudLayerEl.querySelector('#ps-compact-chi-label');
    const chiLabel=`CHI ${Math.round(Math.min(100,Math.max(0,snap.playerChi)))}%${snap.playerChiReserve?' · 1 CAST':''}`;
    if(compactChi&&compactChi.textContent!==chiLabel)compactChi.textContent=chiLabel;
    this.pGuardFillEl.style.width = `${Math.min(100, snap.playerGuard)}%`;
    this.eGuardFillEl.style.width = `${Math.min(100, snap.enemyGuard)}%`;
    const activeBranchLabel =
      snap.p1FinisherBranch === 'tempest'
        ? 'TEMPEST VORTEX!'
        : snap.p1FinisherBranch === 'seismic'
          ? 'SEISMIC BREAKER!'
          : snap.p1FinisherBranch === 'solar'
            ? 'SOLAR OVERHAND!'
            : 'BRANCH READY!';
    this.pFinisherEl.textContent = snap.p1FinisherReady
      ? 'FINISHER BRANCH!'
      : snap.p1FinisherBranch !== 'none'
        ? activeBranchLabel
        : 'J·C·J FINISHER';
    this.pFinisherEl.classList.toggle('ready', snap.p1FinisherReady || snap.p1FinisherBranch !== 'none');

    this.pBranchBarEl.classList.toggle('hidden', !snap.p1FinisherReady);
    if (snap.p1FinisherReady) {
      this.pBranchTimerEl.style.width = `${Math.round(snap.p1FinisherWindow * 100)}%`;
    }

    for (let i = 0; i < this.pRoutePipsEl.children.length; i++) {
      this.pRoutePipsEl.children[i].classList.toggle('lit', i < snap.p1ComboRoute);
    }

    // Damage flash vignette + low-HP pulse
    const lowHp = pPct > 0 && pPct <= 28 && snap.phase === GamePhase.PLAYING;
    this.damageVignetteEl.style.opacity = snap.playerDamageFlash.toFixed(2);
    this.damageVignetteEl.classList.toggle('low-hp', lowHp);

    // Mode status pill (Arcade stage, Daily trial, P2P, or Authoritative Multi-Room)
    if (snap.mode === 'server_arena' && snap.serverRoom) {
      const srv = snap.serverRoom;
      const packBadge = GAME_PACKS[srv.gamePack]?.badge ?? 'ARENA';
      this.modePillEl.classList.remove('hidden');
      this.modePillEl.classList.add('online');
      this.modePillEl.textContent = srv.anonymous ? `DUEL · ROUND ${srv.roundNumber}` : srv.mode === '1v1'
        ? `DUEL · ROUND ${srv.roundNumber} · ${packBadge} · ${srv.roomCode} · ${srv.rttMs || '--'}ms`
        : `${srv.mode.toUpperCase()} · ${packBadge} · ${srv.roomCode} · ${srv.rttMs || '--'}ms`;
    } else if (snap.mode === 'arcade') {
      this.modePillEl.classList.remove('hidden', 'online');
      this.modePillEl.textContent = `ARCADE · STAGE ${snap.arcadeStage}/${snap.arcadeTotalStages}`;
    } else if (snap.mode === 'daily' && snap.dailyTrial) {
      this.modePillEl.classList.remove('hidden', 'online');
      this.modePillEl.textContent = `DAILY · ${snap.dailyTrial.planName.toUpperCase()}`;
    } else if (snap.mode === 'online') {
      this.modePillEl.classList.remove('hidden');
      this.modePillEl.classList.add('online');
      this.modePillEl.textContent = `P2P ${snap.onlineRoomCode} · ${snap.onlineRttMs || '--'}ms`;
    } else {
      this.modePillEl.classList.add('hidden');
    }

    const isServer = snap.mode === 'server_arena' && !!snap.serverRoom;
    const isVersus = snap.mode === 'versus' || snap.mode === 'online' || isServer;
    const showEnemyChi=isVersus||snap.phase===GamePhase.PLAYING;
    this.eChiTrackEl.classList.toggle('hidden', !showEnemyChi);
    if (showEnemyChi) {
      this.eChiFillEl.style.width = `${Math.min(100, snap.enemyChi)}%`;
      this.eChiFillEl.classList.toggle('ready', snap.enemyChi >= 100||snap.enemyChiReserve===true);
    }

    const renderPips = (el: HTMLElement, won: number, total: number) => {
      if (el.childElementCount !== total) {
        el.innerHTML = '';
        for (let i = 0; i < total; i++) {
          const p = document.createElement('span');
          p.className = 'ps-round-pip';
          el.appendChild(p);
        }
      }
      for (let i = 0; i < el.children.length; i++) {
        el.children[i].classList.toggle('won', i < won);
      }
    };
    renderPips(this.pRoundPipsEl, snap.playerRounds, snap.roundsToWin);
    renderPips(this.eRoundPipsEl, snap.enemyRounds, snap.roundsToWin);

    const arenaCfg = ARENAS[snap.arenaId];
    if (isServer && snap.serverRoom) {
      const srv = snap.serverRoom;
      const aliveCount = srv.fighters.filter((f) => !f.ko).length;
      if (srv.mode === '4v4') {
        this.pNameEl.textContent = `${fighterDisplay} (${srv.selfTeam.toUpperCase()}) · RED ${srv.redScore}`;
        this.eNameEl.textContent = `BLUE TEAM · SCORE ${srv.blueScore} (${srv.fighters.length}/${srv.maxPlayers})`;
      } else if (srv.mode === 'royale') {
        this.pNameEl.textContent = `${fighterDisplay} · ROYALE`;
        this.eNameEl.textContent = `SURVIVORS ${aliveCount}/${srv.fighters.length}`;
      } else {
        const opp = srv.fighters.find((f) => f.id !== srv.selfId);
        this.eNameEl.textContent = opp ? `${opp.name.toUpperCase()} (${opp.team.toUpperCase()})` : 'AWAITING RIVAL';
      }
    } else {
      this.eNameEl.textContent =
        snap.mode === 'online'
          ? (snap.vrmP2Name || snap.onlinePeerName || 'FRIEND').toUpperCase()
          : snap.mode === 'versus'
            ? (snap.vrmP2Name || 'PLAYER 2').toUpperCase()
            : `${(snap.vrmP2Name || arenaCfg.opponentName).toUpperCase()}${snap.isBoss && snap.enemyPhase === 2 ? ' · RAGE' : ''}`;
    }
    this.eHpNumEl.textContent = String(Math.ceil(snap.enemyHp));
    this.eHpFillEl.style.width = `${ePct}%`;
    this.eHpTrailEl.style.width = `${ePct}%`;

    // Windup danger indicator for incoming enemy attacks
    const showDanger = !isVersus && snap.enemyTelegraphKind !== 'none' && snap.phase === GamePhase.PLAYING;
    this.dangerEl.classList.toggle('visible', showDanger);
    this.dangerEl.classList.toggle('heavy', snap.enemyTelegraphKind === 'heavy');
    this.dangerEl.classList.toggle('special', snap.enemyTelegraphKind === 'special');
    if (snap.enemyTelegraphKind === 'special') {
      this.dangerEl.textContent = '⚠ SPECIAL — SLIP OR CROSS GUARD!';
    } else if (snap.enemyTelegraphKind === 'heavy') {
      this.dangerEl.textContent = '⚠ HEAVY — GUARD (G) OR SLIP (Q/E)!';
    } else if (snap.enemyTelegraphKind === 'normal') {
      this.dangerEl.textContent = 'STRIKE — BLOCK (L) TO PARRY!';
    }

    // Round transition / KO banner (also shown during replay KO moments)
    const showBanner = !!snap.roundBanner && (snap.phase === GamePhase.ROUND_TRANSITION || snap.roundCountdown > 0 ||
      (snap.mode === 'online' && snap.onlineRole === 'guest' && snap.onlineBoutState === 'round_end') || isReplay);
    this.roundBannerEl.classList.toggle('hidden', !showBanner);
    if (showBanner && snap.roundBanner !== this.lastRoundBanner) {
      this.lastRoundBanner = snap.roundBanner;
      this.roundBannerTextEl.textContent = snap.roundBanner;
      this.roundBannerTextEl.style.animation = 'none';
      void this.roundBannerTextEl.offsetWidth;
      this.roundBannerTextEl.style.animation = '';
    } else if (!showBanner) {
      this.lastRoundBanner = '';
    }

    // Boss phase 2 cinematic bars OR Replay cinematic framing bars
    const cinematicBars =
      snap.bossCutsceneActive ||
      (isReplay && !!snap.replayState && snap.replayState.cameraAngle !== 'broadcast');
    this.bossBarTopEl.classList.toggle('active', cinematicBars);
    this.bossBarBottomEl.classList.toggle('active', cinematicBars);

    // Replay control bar update
    if (isReplay && snap.replayState) {
      const rs = snap.replayState;
      const fmt = (sec: number) => {
        const s = Math.max(0, Math.floor(sec));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };
      this.replayTitleEl.textContent = rs.title;
      this.replayShotEl.textContent = rs.activeDirectorShot;
      const castNotice = this.replayBarEl.querySelector<HTMLElement>('#ps-rep-cast-notice')!;
      if (castNotice.textContent !== rs.castNotice) castNotice.textContent = rs.castNotice;
      castNotice.classList.toggle('hidden', !rs.castNotice);
      const retryCast = this.replayBarEl.querySelector<HTMLButtonElement>('#ps-rep-cast-retry')!;
      retryCast.classList.toggle('hidden', rs.castLoading || !rs.castRetryable);
      retryCast.disabled = rs.castLoading;
      const castRow = castNotice.parentElement!;
      castRow.classList.toggle('hidden', !rs.castNotice && !rs.castRetryable);
      this.replayPlayBtn.disabled = rs.castLoading;
      this.replaySeekEl.disabled = rs.castLoading;
      this.replayBarEl.querySelector<HTMLButtonElement>('#ps-rep-clean')!.disabled = rs.castLoading || !!rs.castNotice;
      this.replayPlayBtn.textContent = rs.playing
        ? 'Pause'
        : rs.currentTime >= rs.duration - 0.05
          ? 'Replay'
          : 'Play';
      this.replayTimeEl.textContent = `${fmt(rs.currentTime)} / ${fmt(rs.duration)}`;
      this.replaySeekEl.max = String(Math.max(0.1, rs.duration));
      if (!this.replaySeeking) {
        this.replaySeekEl.value = String(rs.currentTime);
      }
      for (const [spd, b] of this.replaySpeedBtns.entries()) {
        b.classList.toggle('active', Math.abs(rs.speed - spd) < 0.01);
      }
      for (const [ang, b] of this.replayCamBtns.entries()) {
        b.classList.toggle('active', rs.cameraAngle === ang);
      }
      const mKey = `${rs.replayId}_${rs.markers.length}`;
      if (mKey !== this.lastReplayMarkersKey) {
        this.lastReplayMarkersKey = mKey;
        this.replayMarkersEl.innerHTML = '';
        const dur = Math.max(0.1, rs.duration);
        for (const m of rs.markers) {
          const pct = Math.max(1, Math.min(99, (m.timeSec / dur) * 100));
          const tick = document.createElement('button');
          tick.className = `ps-replay-tick ${m.kind}`;
          tick.style.left = `${pct.toFixed(1)}%`;
          tick.title = `${m.label} (${fmt(m.timeSec)})`;
          if (m.kind === 'round') tick.textContent = m.label;
          tick.addEventListener('click', () => this.callbacks.onReplaySeek(m.timeSec));
          this.replayMarkersEl.appendChild(tick);
        }
      }
    }

    // AI state telegraph tag
    const aiLabelMap: Record<AIState, string> = {
      [AIState.IDLE]: 'STANCE',
      [AIState.APPROACH]: 'CLOSING IN',
      [AIState.OBSERVE]: 'READING YOU',
      [AIState.TELEGRAPH]: 'WINDUP!',
      [AIState.ATTACK]: 'STRIKING',
      [AIState.DEFEND]: 'GUARDING',
      [AIState.RECOVER]: 'OPEN!',
      [AIState.SPECIAL]: 'BOSS SURGE!',
    };
    this.eAiTagEl.textContent =
      isServer && snap.serverRoom
        ? snap.serverRoom.selfTeam === 'spectator'
          ? `SPECTATING · ${snap.serverRoom.spectatorCount}`
          : `${snap.serverRoom.fighters.length} IN RING`
        : isVersus
          ? snap.p2FinisherReady
            ? 'FINISHER READY!'
            : 'PLAYER 2'
          : snap.phase === GamePhase.EXPLORE
            ? 'PORTAL READY'
            : aiLabelMap[snap.enemyAiState];
    this.eAiTagEl.className = `ps-ai-state-tag ${snap.enemyAiState}`;

    this.roundLblEl.textContent =
      snap.phase === GamePhase.TRAINING
        ? 'TRAINING'
        : snap.phase === GamePhase.EXPLORE
          ? 'EXPLORE'
          : isServer && snap.serverRoom
            ? snap.serverRoom.mode === '1v1'
              ? `DUEL · ROUND ${snap.serverRoom.roundNumber}`
              : snap.serverRoom.mode.toUpperCase()
            : snap.mode === 'daily' && snap.dailyTrial
              ? `TRIAL ${snap.dailyTrial.stageIndex + 1}/${snap.dailyTrial.totalStages}`
              : `ROUND ${snap.roundNumber}`;
    this.timerValEl.textContent =
      snap.phase === GamePhase.TRAINING || snap.phase === GamePhase.EXPLORE
        ? '∞'
        : String(Math.max(0, Math.ceil(snap.roundTimer))).padStart(2, '0');
    this.arenaSubEl.textContent = arenaCfg.name.toUpperCase();

    // Daily Combo Trial Sequence Card
    const showDaily = snap.mode === 'daily' && !!snap.dailyTrial && snap.phase === GamePhase.PLAYING;
    this.dailyCardEl.classList.toggle('hidden', !showDaily);
    if (showDaily && snap.dailyTrial) {
      const dtState = snap.dailyTrial;
      this.dailyCardEl.classList.toggle('mistake', dtState.mistakeFlash);
      this.dailyStageLblEl.textContent = `STAGE ${dtState.stageIndex + 1}/${dtState.totalStages} · ${dtState.stageTitle.toUpperCase()}`;
      this.dailyTimerLblEl.textContent = `${dtState.timeLeft.toFixed(1)}s`;
      this.dailyTimerLblEl.classList.toggle('urgent', dtState.timeLeft <= 4.0);
      const pct = Math.max(0, Math.min(100, (dtState.timeLeft / Math.max(0.1, dtState.timeLimit)) * 100));
      this.dailyTimerFillEl.style.width = `${pct.toFixed(1)}%`;
      this.dailyTimerFillEl.classList.toggle('urgent', dtState.timeLeft <= 4.0);

      const dKey = `${dtState.dateKey}_${dtState.stageIndex}_${dtState.currentStep}_${dtState.mistakeFlash}`;
      if (dKey !== this.lastDailyKey) {
        this.lastDailyKey = dKey;
        this.dailyStepsEl.innerHTML = '';
        dtState.steps.forEach((step, idx) => {
          const chip = document.createElement('div');
          const isDone = idx < dtState.currentStep;
          const isActive = idx === dtState.currentStep;
          chip.className = `ps-daily-chip${isDone ? ' done' : isActive ? ' active' : ''}${dtState.mistakeFlash && isActive ? ' mistake' : ''}`;
          chip.innerHTML = `
            <span class="ps-daily-chip-num">${isDone ? '✓' : idx + 1}</span>
            <span class="ps-daily-chip-name">${step.short}</span>
          `;
          this.dailyStepsEl.appendChild(chip);
        });
      }
    } else {
      this.lastDailyKey = '';
    }

    // Callout flash
    const isHotComboCallout = snap.comboCount >= 3 && snap.callout.includes('COMBO');
    if (snap.callout && snap.calloutId !== this.lastCalloutId) {
      this.lastCalloutId = snap.calloutId;
      this.calloutTextEl.textContent = snap.callout;
      this.calloutTextEl.classList.remove('combo-hot', 'tier-2', 'tier-3');
      void this.calloutTextEl.offsetWidth;
      this.calloutTextEl.classList.add('visible');
      if (isHotComboCallout) {
        this.calloutTextEl.classList.add('combo-hot');
        if (snap.comboCount >= 8) this.calloutTextEl.classList.add('tier-3');
        else if (snap.comboCount >= 5) this.calloutTextEl.classList.add('tier-2');
      }
      if (this.calloutHideTimer !== null) window.clearTimeout(this.calloutHideTimer);
      this.calloutHideTimer = window.setTimeout(() => {
        this.calloutTextEl.classList.remove('visible', 'combo-hot', 'tier-2', 'tier-3');
      }, isHotComboCallout ? 1080 : 950);
    }

    // Combo badge + 3+ hit burst FX
    const comboIsHot = snap.comboCount >= 3;
    const isNewComboHit =
      comboIsHot &&
      (snap.comboCount > this.lastComboCount || snap.hitsLanded > this.lastHitsLanded);

    this.comboBoxEl.classList.toggle('visible', snap.comboCount >= 2);
    this.comboBoxEl.classList.toggle('hot', comboIsHot);
    this.comboBoxEl.classList.toggle('tier-2', snap.comboCount >= 5 && snap.comboCount < 8);
    this.comboBoxEl.classList.toggle('tier-3', snap.comboCount >= 8);
    this.comboNumEl.textContent = String(snap.comboCount);
    this.comboLabelEl.textContent =
      snap.comboCount >= 8
        ? 'UNSTOPPABLE!'
        : snap.comboCount >= 5
          ? 'BLITZ COMBO'
          : 'HIT COMBO';

    if (isNewComboHit) {
      this.triggerComboBurst(snap.comboCount);
    }
    this.lastComboCount = snap.comboCount;
    this.lastHitsLanded = snap.hitsLanded;

    // Training checklist
    this.trainingCardEl.classList.toggle('hidden', snap.phase !== GamePhase.TRAINING || !!snap.manualPractice);
    if(this.compactPracticeGuide)this.compactPracticeGuide.hidden=snap.phase!==GamePhase.TRAINING||!!snap.manualPractice;
    if(snap.phase===GamePhase.TRAINING){
      const perf=this.trainingCardEl.querySelector<HTMLElement>('#ps-training-timing')!;
      const line=snap.cameraTiming?.processingMs
        ? `${Math.round(snap.cameraTiming.processingMs)}ms tracking · ${snap.renderTiming?.drawsPerSecond == null ? '—' : Math.round(snap.renderTiming.drawsPerSecond)} draws/s`
        : 'Show your hands';
      if(perf.textContent!==line)perf.textContent=line;
      const magic=snap.gamePack==='sorcery_clash';
      this.trainingCardEl.querySelector('#ps-spell-heavy-hint')!.textContent = magic
        ? 'Hold V-sign 0.15s · Rune Shatter'
        : snap.gamePack==='hand_combat' ? 'Hold V-sign 0.15s · Kick' : 'Hold V-sign 0.15s · Heavy';
      for(const [drill,label] of [['leftPunch',magic?'Left fist · Ember Bolt':'Left fist · Jab'],['rightPunch',magic?'Right fist · Arcane Lance':'Right fist · Cross'],['special',magic?'Chi ready · Side-by-side fists 0.3s':'Chi ready · Side-by-side fists 0.3s']]){
        const item=this.trainingCardEl.querySelector<HTMLElement>('[data-drill="'+drill+'"] span');
        if(item&&item.textContent!==label)item.textContent=label;
      }
    }
    if (snap.phase === GamePhase.TRAINING) {
      const checks: Array<[keyof typeof snap.training, string]> = [
        ['hit', 'hit'],
        ['move', 'move'],
        ['kick', 'kick'],
        ['leftPunch', 'leftPunch'],
        ['rightPunch', 'rightPunch'],
        ['block', 'block'],
        ['strongGuard', 'strongGuard'],
        ['special', 'special'],
      ];
      for (const [key, domKey] of checks) {
        const done = snap.training[key];
        const row = this.trRows[domKey];
        if (row) {
          row.classList.toggle('done', done);
          const mark = row.querySelectorAll('span')[1];
          if (mark) mark.textContent = done ? '✓' : '○';
        }
      }
      if (Math.abs(parseFloat(this.sensInput.value) - snap.save.sensitivity) > 0.05) {
        this.sensInput.value = String(snap.save.sensitivity);
      }
    }

    // Dock states
    this.dockModeBtn.textContent = snap.phase === GamePhase.EXPLORE ? 'Duel' : 'Explore';
    this.dockModeBtn.classList.toggle('active', snap.phase === GamePhase.EXPLORE);

    for (const [id, btn] of this.dockArenaBtns.entries()) {
      const unlocked = snap.save.unlockedArenas.includes(id);
      btn.disabled = !unlocked;
      btn.classList.toggle('active', snap.arenaId === id);
      btn.style.opacity = unlocked ? '1' : '0.4';
    }
    for (const [id, btn] of this.dockStyleBtns.entries()) {
      const unlocked = snap.save.unlockedStyles.includes(id);
      btn.disabled = !unlocked;
      btn.classList.toggle('active', snap.styleId === id);
      btn.style.opacity = unlocked ? '1' : '0.4';
    }

    if (this.settingsOpen) {
      this.renderSettings();
    }

    if (isModal) {
      this.renderModal(snap);
    } else {
      this.lastRenderedModalKey = '';
    }
  }

  private switchTitleTab(tab: 'battle' | 'loadout' | 'online' | null): void {
    this.activeTitleTab = tab;
    for (const [id, btn] of this.titleTabBtns.entries()) {
      const selected = id === this.activeTitleTab;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = selected || (tab === null && id === 'battle') ? 0 : -1;
    }
    for (const [id, pane] of this.titleTabPanes.entries()) {
      const active = id === this.activeTitleTab;
      pane.classList.toggle('hidden', !active);
      pane.setAttribute('aria-hidden', String(!active));
    }
  }

  private renderTitleArenaStrip(snap: CombatSnapshot): void {
    for (const id of SELECTABLE_ARENAS) {
      const cfg = ARENAS[id];
      const unlocked = snap.save.unlockedArenas.includes(id);
      let btn = this.titleArenaButtons.get(id);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ps-arena-chip';
        btn.dataset.arena = id;
        btn.innerHTML = `<span class="ps-arena-chip-name">${cfg.name}</span>
          <span class="ps-arena-chip-meta"></span>`;
        btn.addEventListener('click', () => this.callbacks.onSelectArena(id));
        this.titleArenaButtons.set(id, btn);
        this.arenaStripEl.appendChild(btn);
      }
      // Preserve button identity, focus and pointer targets during HUD polls.
      btn.disabled = !unlocked;
      btn.classList.toggle('selected', snap.arenaId === id);
      btn.setAttribute('aria-pressed', String(snap.arenaId === id));
      const meta = btn.querySelector('.ps-arena-chip-meta')!;
      const label = unlocked ? `${cfg.opponentName} · ${cfg.opponentTitle}` :
        `Locked · ${cfg.unlockWins} Win${cfg.unlockWins === 1 ? '' : 's'}`;
      if (meta.textContent !== label) meta.textContent = label;
    }
  }

  private renderModal(snap: CombatSnapshot): void {
    const srv = snap.serverRoom;
    const lastRep = snap.replays?.find((r) => r.id === snap.lastReplayId);
    const key = `${snap.phase}_${snap.mode}_${snap.arenaId}_${snap.score}_${snap.hitsLanded}_${snap.unlockMessage}_${snap.lastReplayId}_${snap.lastReplaySaved}_${lastRep?.starred ?? false}_${snap.dailyTrial?.stageIndex ?? ''}_${srv?.winnerText ?? ''}_${srv?.redScore ?? 0}_${srv?.blueScore ?? 0}_${srv?.hostId ?? ''}_${srv?.fighters.length ?? 0}`;
    if (key === this.lastRenderedModalKey) return;
    this.lastRenderedModalKey = key;

    const cfg = ARENAS[snap.arenaId];
    const isArcade = snap.mode === 'arcade';
    const isOnline = snap.mode === 'online';
    const isServer = snap.mode === 'server_arena' && !!srv;
    const isDaily = snap.mode === 'daily';
    const isFinalArcade = isArcade && snap.arcadeStage >= snap.arcadeTotalStages;

    if (snap.phase === GamePhase.PAUSED) {
      this.modalTitleEl.textContent = 'PAUSED';
      this.modalSubEl.textContent = snap.manualPractice ? 'Local practice · no camera or ranked score' : isServer && srv
        ? `Server Room ${srv.roomCode} · ${srv.mode.toUpperCase()} · ${GAME_PACKS[srv.gamePack]?.name ?? srv.gamePack}`
        : isDaily
          ? `Daily Trial · Stage ${(snap.dailyTrial?.stageIndex ?? 0) + 1}/${snap.dailyTrial?.totalStages ?? 3}`
          : `${cfg.name} · ${snap.mode === 'versus' ? '2P Versus' : isOnline ? 'Online P2P' : `vs ${cfg.opponentName}`}`;
      this.modalTauntEl.classList.add('hidden');
    } else if (snap.phase === GamePhase.VICTORY) {
      if (isServer && srv) {
        this.modalTitleEl.textContent = srv.winnerText || 'ARENA COMPLETE';
        this.modalSubEl.textContent = `Room ${srv.roomCode} · Red ${srv.redScore} - ${srv.blueScore} Blue · ${srv.fighters.length} Fighters`;
      } else if (isDaily) {
        this.modalTitleEl.textContent = 'DAILY TRIAL CLEAR';
        const dStreak = snap.save.dailyTrial.streak;
        this.modalSubEl.textContent = `${snap.dailyTrial?.planName || 'Daily Sequence'} mastered! Streak: ${dStreak} day${dStreak === 1 ? '' : 's'}.`;
      } else if (isFinalArcade) {
        this.modalTitleEl.textContent = 'GRAND CHAMPION';
        this.modalSubEl.textContent = `You conquered all ${snap.arcadeTotalStages} Arcade stages on ${DIFFICULTIES[snap.difficulty].label}!`;
      } else if (isOnline) {
        this.modalTitleEl.textContent = 'ONLINE VICTORY';
        this.modalSubEl.textContent = `Beat ${snap.onlinePeerName || 'Friend'} (${snap.playerRounds}-${snap.enemyRounds}) · Room ${snap.onlineRoomCode}`;
      } else {
        this.modalTitleEl.textContent = snap.mode === 'versus' ? 'PLAYER 1 WINS' : 'VICTORY';
        this.modalSubEl.textContent =
          snap.mode === 'versus'
            ? `Match ${snap.playerRounds} - ${snap.enemyRounds} in ${cfg.name}`
            : `You defeated ${cfg.opponentName}, ${cfg.opponentTitle}! (${snap.playerRounds}-${snap.enemyRounds})`;
      }
      this.modalTauntEl.textContent =
        snap.mode === 'versus' || isOnline || isDaily || isServer ? '' : `"${cfg.taunts[snap.roundNumber % cfg.taunts.length]}"`;
      this.modalTauntEl.classList.toggle('hidden', snap.mode === 'versus' || isOnline || isDaily || isServer);
    } else {
      if (isServer && srv) {
        this.modalTitleEl.textContent = srv.winnerText || 'MATCH ENDED';
        this.modalSubEl.textContent = `Room ${srv.roomCode} · Red ${srv.redScore} - ${srv.blueScore} Blue`;
      } else {
        this.modalTitleEl.textContent = isDaily
          ? 'TIME UP!'
          : snap.mode === 'versus'
            ? 'PLAYER 2 WINS'
            : 'DEFEATED';
        this.modalSubEl.textContent = isDaily
          ? `Stopped at Stage ${(snap.dailyTrial?.stageIndex ?? 0) + 1}/${snap.dailyTrial?.totalStages ?? 3}. Execute the sequence faster!`
          : snap.mode === 'versus'
            ? `Match ${snap.enemyRounds} - ${snap.playerRounds} in ${cfg.name}`
            : isOnline
              ? `${snap.onlinePeerName || 'Friend'} won (${snap.enemyRounds}-${snap.playerRounds})`
              : `${cfg.opponentName} held the ring. (${snap.playerRounds}-${snap.enemyRounds})`;
      }
      this.modalTauntEl.textContent =
        snap.mode === 'versus' || isOnline || isDaily || isServer ? '' : `"${cfg.taunts[snap.roundNumber % cfg.taunts.length]}"`;
      this.modalTauntEl.classList.toggle('hidden', snap.mode === 'versus' || isOnline || isDaily || isServer);
    }

    const replayBadge =
      snap.phase !== GamePhase.PAUSED && snap.lastReplayId && snap.lastReplaySaved
        ? `${snap.playerRounds + snap.enemyRounds >= 3 ? '3-ROUND EPIC SAVED TO REPLAY VAULT' : 'SAVED TO REPLAY VAULT'}`
        : '';
    if (snap.unlockMessage || replayBadge) {
      this.modalUnlockEl.textContent = [snap.unlockMessage ? `UNLOCKED · ${snap.unlockMessage}` : '', replayBadge]
        .filter(Boolean)
        .join(' · ');
      this.modalUnlockEl.classList.remove('hidden');
    } else {
      this.modalUnlockEl.classList.add('hidden');
    }

    this.modalStatsEl.innerHTML = `
      <div class="ps-stat-cell"><span class="ps-stat-val">${snap.score}</span><span class="ps-stat-lbl">Score</span></div>
      <div class="ps-stat-cell"><span class="ps-stat-val">${snap.hitsLanded}</span><span class="ps-stat-lbl">Hits</span></div>
      <div class="ps-stat-cell"><span class="ps-stat-val">${snap.hitsBlocked}</span><span class="ps-stat-lbl">Blocked</span></div>
    `;

    this.modalActionsEl.innerHTML = '';
    const addBtn = (label: string, primary: boolean, onClick: () => void) => {
      const b = document.createElement('button');
      b.className = primary ? 'ps-btn-primary' : 'ps-btn-secondary';
      b.textContent = label;
      b.addEventListener('click', onClick);
      this.modalActionsEl.appendChild(b);
    };

    if (snap.phase === GamePhase.PAUSED) {
      addBtn(snap.manualPractice || snap.cameraReady || (!isServer && snap.mode !== 'online' && snap.cameraStatus === 'active') || (isServer && srv?.selfTeam === 'spectator') ? 'Resume' : cameraReadinessMessage(snap), true, () => this.callbacks.onResume());
      if (!STATIC_BETA) {
        addBtn('Roster', false, () => this.rosterModal.show(snap));
        addBtn('VRM Studio', false, () => { this.vrmModal.show(); this.vrmModal.render(snap); });
      }
      addBtn('Settings', false, () => this.openSettings());
      if (!isServer) addBtn('Restart', false, () => this.callbacks.onRematch());
      addBtn('Exit to menu', false, () => {
        if (isServer) this.callbacks.onServerLeaveRoom();
        this.callbacks.onReturnTitle();
      });
    } else if (isServer && srv?.anonymous) {
      addBtn('Find another opponent', true, () => { this.callbacks.onReturnTitle(); this.callbacks.onFindOpponent(); });
      addBtn('Exit to menu', false, () => this.callbacks.onReturnTitle());
    } else if (isServer && srv) {
      if (srv.selfId === srv.hostId) {
        if (srv.fighters.length >= 2) addBtn('Play Again', true, () => this.callbacks.onServerStartMatch());
      }
      addBtn('Room Lobby', srv.selfId !== srv.hostId, () => this.openServerLobby());
      addBtn('Leave Room', false, () => {
        this.callbacks.onServerLeaveRoom();
        this.callbacks.onReturnTitle();
      });
    } else if (snap.phase === GamePhase.VICTORY) {
      const idx = ARENA_ORDER.indexOf(snap.arenaId);
      const nextId = idx >= 0 ? ARENA_ORDER[idx + 1] : undefined;
      if (isDaily) {
        addBtn('Play Trial Again', true, () => this.callbacks.onRematch());
        addBtn('Exit to menu', false, () => this.callbacks.onReturnTitle());
      } else if (isArcade && !isFinalArcade && nextId) {
        addBtn(`Next Bout · Stage ${snap.arcadeStage + 1}`, true, () => this.callbacks.onNextArena());
        if (snap.lastReplayId) addBtn('Watch Replay', false, () => this.callbacks.onWatchReplay(snap.lastReplayId));
        addBtn('Exit to menu', false, () => this.callbacks.onReturnTitle());
      } else if (!STATIC_BETA && !isArcade && !isOnline && nextId && snap.save.unlockedArenas.includes(nextId)) {
        addBtn('Next Arena', true, () => this.callbacks.onNextArena());
        if (snap.lastReplayId) addBtn('Watch Replay', false, () => this.callbacks.onWatchReplay(snap.lastReplayId));
        addBtn('Rematch', false, () => this.callbacks.onRematch());
        addBtn('Exit to menu', false, () => this.callbacks.onReturnTitle());
      } else {
        addBtn(isFinalArcade ? 'Play Arcade Again' : 'Rematch', true, () => this.callbacks.onRematch());
        if (snap.lastReplayId) addBtn('Watch Replay', false, () => this.callbacks.onWatchReplay(snap.lastReplayId));
        addBtn('Exit to menu', false, () => this.callbacks.onReturnTitle());
      }
      if (snap.lastReplayId) {
        addBtn(lastRep?.starred ? '★ Starred' : '☆ Star Replay', false, () =>
          this.callbacks.onToggleReplayStar(snap.lastReplayId),
        );
      }
    } else {
      addBtn(isDaily ? 'Retry Trial' : isArcade ? 'Retry Stage' : 'Rematch', true, () => this.callbacks.onRematch());
      if (snap.lastReplayId) addBtn('Watch Replay', false, () => this.callbacks.onWatchReplay(snap.lastReplayId));
      if (!isOnline) addBtn('Train Moves', false, () => this.callbacks.onStartTraining());
      addBtn('Exit to menu', false, () => this.callbacks.onReturnTitle());
    }
  }

  public closeOnlineLobby(): void { this.onlineModal.close(); }

  public openServerLobby(): void {
    this.onlineModal.setArchTab('server');
    this.onlineModal.show();
    if(this.lastSnapCache)this.onlineModal.render(this.lastSnapCache);
  }

  public openPeerLobby(): void {
    this.onlineModal.setArchTab('p2p');
    this.onlineModal.show();
    if (this.lastSnapCache) this.onlineModal.render(this.lastSnapCache);
  }

  public openOnlineInvite(roomCode: string, inviteToken?: string): void {
    this.onlineModal.openWithInvite(roomCode, inviteToken);
    if (this.lastSnapCache) this.onlineModal.render(this.lastSnapCache);
  }

  public clearCombatPopups(): void { this.popupLayerEl.replaceChildren(); }

  public spawnPopup(ev: FloatingPopupEvent): void {
    const el = document.createElement('div');
    el.className = `ps-float-popup ${ev.kind}`;
    el.style.left = `${Math.max(8, Math.min(92, ev.screenX)).toFixed(1)}%`;
    el.style.top = `${Math.max(12, Math.min(82, ev.screenY)).toFixed(1)}%`;
    const main = document.createTextNode(ev.text);
    el.appendChild(main);
    if (ev.sub) {
      const s = document.createElement('small');
      s.textContent = ev.sub;
      el.appendChild(s);
    }
    this.popupLayerEl.appendChild(el);
    const tid = window.setTimeout(() => {
      this.fxTimers.delete(tid);
      el.remove();
    }, 860);
    this.fxTimers.add(tid);
  }

  private triggerComboBurst(combo: number): void {
    // Retrigger pop + flash animations on combo badge
    this.comboBoxEl.classList.remove('pop', 'flash');
    void this.comboBoxEl.offsetWidth;
    this.comboBoxEl.classList.add('pop', 'flash');

    const tier = combo >= 8 ? 3 : combo >= 5 ? 2 : 1;
    const palette =
      tier === 3
        ? ['#ffffff', '#fff0b3', '#ff6e4a', '#e8c272']
        : tier === 2
          ? ['#ff6e4a', '#f7dc9b', '#ff3b30', '#ffffff']
          : ['#f7dc9b', '#ffbe55', '#e89038', '#fff4cc'];

    this.spawnUiBurst(this.comboFxEl, 12 + tier * 5, 58 + tier * 18, palette, 2.8 + tier * 0.6);
    this.spawnUiBurst(this.calloutFxEl, 16 + tier * 6, 95 + tier * 24, palette, 4.4 + tier * 0.8);
  }

  private spawnUiBurst(
    container: HTMLElement,
    count: number,
    maxRadius: number,
    palette: string[],
    ringScale: number,
  ): void {
    const frag = document.createDocumentFragment();
    const created: HTMLElement[] = [];

    const ring = document.createElement('span');
    ring.className = 'ps-ui-ring';
    ring.style.setProperty('--col', palette[0]);
    ring.style.setProperty('--end-scale', String(ringScale));
    ring.style.setProperty('--dur', '520ms');
    frag.appendChild(ring);
    created.push(ring);

    for (let i = 0; i < count; i++) {
      const sp = document.createElement('span');
      const isStreak = i % 3 === 0;
      sp.className = isStreak ? 'ps-ui-spark streak' : 'ps-ui-spark';

      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const dist = maxRadius * (0.5 + Math.random() * 0.65);
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist;
      const color = palette[i % palette.length];
      const dur = 420 + Math.round(Math.random() * 260);
      const sz = isStreak ? 10 + Math.round(Math.random() * 10) : 5 + Math.round(Math.random() * 5);

      sp.style.setProperty('--dx', `${dx.toFixed(1)}px`);
      sp.style.setProperty('--dy', `${dy.toFixed(1)}px`);
      sp.style.setProperty('--rot', `${isStreak ? (angle * 180) / Math.PI : 45 + Math.random() * 90}deg`);
      sp.style.setProperty('--col', color);
      sp.style.setProperty('--dur', `${dur}ms`);
      sp.style.setProperty('--sz', `${sz}px`);

      frag.appendChild(sp);
      created.push(sp);
    }

    container.appendChild(frag);
    const tid = window.setTimeout(() => {
      this.fxTimers.delete(tid);
      for (const el of created) el.remove();
    }, 760);
    this.fxTimers.add(tid);
  }

  public dispose(): void {
    if (this.calloutHideTimer !== null) window.clearTimeout(this.calloutHideTimer);
    if (this.tutorialAdvanceTimer !== null) window.clearTimeout(this.tutorialAdvanceTimer);
    for (const tid of this.fxTimers) window.clearTimeout(tid);
    this.fxTimers.clear();
    this.rosterModal?.dispose();
    this.abilityModal?.dispose();
    this.vrmModal?.dispose();
    this.onlineModal?.dispose();
    this.replayModal?.dispose();
    this.callbacks.onPipCanvasReady(null);
    this.root.remove();
  }
}
