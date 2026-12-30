import { STATIC_BETA, ANONYMOUS_BETA } from './game/releaseProfile.ts';
import { loadPublicHumanCast } from './game/publicHumanEntry.ts';
import { chooseRandomFightArena } from './game/randomArena.ts';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { nextFightViewpoint, normalizeFightViewpoint, type FightViewpoint } from './game/fightViewpoint.ts';
import { FightCamera, type FighterCameraPoint } from './game/fightCamera.ts';
import { hasArenaFinish } from './game/arenaFinish.ts';
import { ArenaSkyLifecycle, OBSIDIAN_SKY } from './game/arenaArt.ts';
import * as xb from 'xrblocks';
import { buildArenaEnvironment, BuiltArena } from './arenas.ts';
import { SoundEngine } from './audio.ts';
import { CombatAI } from './combatAI.ts';
import {
  ARENA_ORDER,
  ARENAS,
  COMBO_WINDOW_SEC,
  DIFFICULTIES,
  DODGE_DURATION_SEC,
  FINISHER_DAMAGE_MULT,
  MAX_CHI,
  MAX_GUARD,
  MOVE_DATA,
  PARRY_WINDOW_SEC,
  PLAYER_BASE_PALETTE,
  PLAYER_MAX_HP,
  RING_FIGHT_DISTANCE_MAX,
  RING_FIGHT_DISTANCE_MIN,
  ROUND_DURATION_SECONDS,
  ROUNDS_TO_WIN,
  STYLES,
} from './constants.ts';
import { FighterAnimState, FighterRig } from './fighterRig.ts';
import type { GestureEngine } from './gestureEngine.ts';
import { RoomVoiceChat } from './voiceChat.ts';
import { GameHUD } from './hud.ts';
import { CombatParticles } from './particles.ts';
import type { ImpactEvent } from './game/cinematicImpact.ts';
import { ReplayCaptureMode } from './game/replayCapture.ts';
import { PackVfxEngine } from './packVfx.ts';
import { usesSpellProjectile, spellColor, SPELL_APPEARANCE } from './game/spellArt.ts';
import {TrackedFingertipFeedback} from './game/trackedFingertips.ts';
import {canCastChi,chargeChi,spendChi,chiAuraRatio,type ChiDamage} from './game/chiCycle.ts';
import { configureOptimizedRenderer, configureOptimizedShadowLight, configureArenaShadowFrustum, applyGraphicsBudget } from './game/renderer.ts';
import { graphicsBudget, normalizeGraphicsProfile, type GraphicsProfile } from './game/graphicsProfile.ts';
import { loadRenderQualityGovernor, type RenderQualityGovernor } from './game/renderQualityGovernor.ts';
import {
  applyUnlocks,
  clampFighterProfile,
  loadSave,
  persistSave,
  sanitizeCustomAbilities,
} from './storage.ts';
import { createProceduralTextures, ProceduralTextureSet } from './textures.ts';
import {
  AIState,
  ArenaId,
  CameraStatus,
  CombatSnapshot,
  CustomAbilityDef,
  DifficultyId,
  FighterStyleId,
  FinisherBranchId,
  FloatingPopupEvent,
  GamePhase,
  MatchMode,
  MoveType,
  ReplayMarkerPoint,
  SaveData,
  TrainingChecklist,
} from './types.ts';
import {
  ReplayCameraAngle,
  ReplayEvent,
  ReplayRecorder,
  ReplayStore,
  sampleReplayAt,
  replayFootworkAt,
  SavedReplay,
} from './replay.ts';
import {
  AuthoritativeRoomClient,
  AuthCombatEvent,
  AuthRoomSnapshot,
} from './authoritativeClient.ts';
import {
  buildDailyTrialPlan,
  DailyTrialPlan,
  getLocalDateKey,
  grantDailyTrialRewards,
} from './dailyTrial.ts';
import { LocalPracticeInput, practiceActive, practiceKey } from './input/localPractice.ts';
import { canLocalStrikeConnect, yawFromForward } from './game/localStrikeCheck.ts';
import { InputHub, type AggregatedInputState } from './input/inputHub.ts';
import { LandscapeGate } from './game/landscapeGate.ts';
import { PendingCameraCapture, HAND_CAMERA_CONSTRAINTS } from './input/cameraCapture.ts';
import { CameraStartupTimeout, startupDeadline } from './input/cameraStartup.ts';
import { CameraReadiness } from './input/cameraReadiness.ts';
import { cameraPreflightIdle, prefersCpuHandTracking } from './game/cameraPreflight.ts';
import { CameraRenderPacer } from './game/cameraRenderPacer.ts';
import { CameraFightBudget } from './game/arenaCameraBudget.ts';
import { WebcamHandProvider } from './input/providers.ts';
import { MAX_ROOM_PLAYERS, MultiplayerManager, NetMessage } from './multiplayer.ts';
import { GAME_PACKS, GamePackId } from './platform/gamePack.ts';
import { DIRECT_P2P_BETA, type BoutPhase } from './game/peerBout.ts';
import { combatFrameTiming, consumeImpactPause, localAttackElapsed } from './game/combatFrameTiming.ts';
import { ROUND_COUNTDOWN_SECONDS, advanceRoundCountdown, countdownLabel } from './game/roundCountdown.ts';
import { downloadReplayAsset, ReplayAssetError } from './game/replayAssetDownload.ts';
import { BUNDLED_REPLAY_CAST, resolveReplayAvatar, avatarDigest, type ReplaySlot, type ReplayCast } from './game/replayCast.ts';
import type { VrmAvatarController } from './vrmAvatar.ts';
import { chooseVrmTextureQuality, NO_TEXTURE_ENHANCEMENT } from './vrmRenderQuality.ts';
import { VrmPersistenceStore } from './vrmStore.ts';
import { DEFAULT_DUEL_VRM } from './vrmLibrary.ts';
import { AvatarSelection, DuelAvatarBorrow } from './game/avatarSelection.ts';

/** Interpolate angles along the shortest arc so rotation never spins the long way round. */
function lerpAngle(from: number, to: number, t: number): number {
  const TAU = Math.PI * 2;
  let delta = (to - from) % TAU;
  if (delta > Math.PI) delta -= TAU;
  else if (delta < -Math.PI) delta += TAU;
  return from + delta * t;
}

class PalmStrikeScript extends xb.Script {
  private textures!: ProceduralTextureSet;
  private vrmTextureQuality = NO_TEXTURE_ENHANCEMENT;
  private renderQualityGovernor: RenderQualityGovernor | null = null;
  private handTrackingCpuFirst = false;
  private readonly cameraRenderPacer = new CameraRenderPacer();
  private readonly cameraFightBudget = new CameraFightBudget();
  private forceNextCombatDraw=false;
  private trackedTips:TrackedFingertipFeedback|null=null;
  private restorePreflightRender: (() => void) | null = null;

  private cameraPreflightIdle(): boolean {
    const renderer = xb.core.renderer;
    return renderer instanceof THREE.WebGLRenderer && cameraPreflightIdle({
      phase: this.phase, cameraStatus: this.cameraStatus,
      tutorialOpen: this.tutorialOpen, studioOpen: this.studioOpen, onlineRoomOpen: this.onlineRoomOpen,
      recoveringCamera: this.cameraPausePhase !== null && !this.settingsOpen,
      xrPresenting: renderer.xr.isPresenting,
    });
  }

  private installPreflightRender(): void {
    const core = xb.core;
    const previous = core.renderSceneOverride;
    const render = (renderer: typeof core.renderer, scene: THREE.Scene, camera: THREE.Camera) => {
      const idle = this.cameraPreflightIdle();
      document.body.classList.toggle('ps-camera-preflight', idle);
      const pace = !idle && this.save.graphicsProfile !== 'cinematic' && renderer instanceof THREE.WebGLRenderer && !renderer.xr.isPresenting &&
        (this.cameraStatus === 'active' || this.cameraStatus === 'loading' && this.gestureLabel === 'Recovering hand tracking') &&
        this.gesture !== null &&
        !(this.mode === 'server_arena' && this.authClient?.getSnapshot().selfTeam === 'spectator') &&
        (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING ||
         this.phase === GamePhase.EXPLORE || this.phase === GamePhase.ROUND_TRANSITION);
      const trackingMs = this.gesture?.getTiming?.().pressureMs ?? 0;
      const drawStartedAt = performance.now();
      const allowed = this.cameraRenderPacer.allow(drawStartedAt,this.cameraFrameDt*1000,pace,this.gesture?.isWorkerFramePending(),trackingMs,this.forceNextCombatDraw);
      if (idle || !allowed) return;
      this.forceNextCombatDraw=false;
      // Preserve XRBlocks' normal effects path and any pre-existing override.
      if (previous) previous(renderer, scene, camera);
      else if (core.effects && !this.cameraFightBudget.emergency) core.effects.render(camera);
      else renderer.render(scene, camera);
      this.cameraRenderPacer.rendered(performance.now(),drawStartedAt);
    };
    core.renderSceneOverride = render;
    this.restorePreflightRender = () => {
      if (core.renderSceneOverride === render) core.renderSceneOverride = previous;
      document.body.classList.remove('ps-camera-preflight');
    };
  }
  private renderQualityDisposed = false;
  private appliedGraphicsProfile: GraphicsProfile | null = null;
  private sound!: SoundEngine;
  private hud!: GameHUD;
  private gesture: GestureEngine | null = null;
  private gestureLoadPromise: Promise<GestureEngine> | null = null;
  private gestureCanvas: HTMLCanvasElement | null = null;
  private particles!: CombatParticles;
  private packVfx!: PackVfxEngine;
  private ai = new CombatAI();

  private arena: BuiltArena | null = null;
  private playerRig!: FighterRig;
  private enemyRig!: FighterRig;

  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private arenaSky: ArenaSkyLifecycle | null = null;

  private save: SaveData = loadSave();
  private phase: GamePhase = GamePhase.TITLE;
  private mode: MatchMode = 'solo';
  private difficulty: DifficultyId = this.save.difficulty;
  private arenaId: ArenaId = this.save.selectedArena;
  private styleId: FighterStyleId = this.save.selectedStyle;

  // Combat state
  private playerHp = PLAYER_MAX_HP;
  private playerChi = 30;
  private playerChiReserve=false;
  private playerSpellDamage:ChiDamage=30;
  private enemyHp = 100;
  private enemyMaxHp = 100;
  private enemyChi = 25;
  private enemyChiReserve=false;
  private enemySpellDamage:ChiDamage=30;
  private roundNumber = 1;
  private playerRounds = 0;
  private enemyRounds = 0;
  private roundBanner = '';
  private roundTransitionTimer = 0;
  private localRoundCountdown = 0;
  private peerFightRound = 0;
  private readonly finishBufferSize=new THREE.Vector2();
  private previousServerCountdown = 0;
  private previousServerMatchId = "";
  private previousServerRound = 0;
  private pendingRoundWinner: 'p1' | 'p2' | null = null;
  private roundTimer = ROUND_DURATION_SECONDS;
  private comboCount = 0;
  private comboTimer = 0;
  private enemyComboCount = 0;
  private enemyComboTimer = 0;
  private score = 0;
  private hitsLanded = 0;
  private hitsBlocked = 0;
  private hitstopTimer = 0;
  private shakeIntensity = 0;
  private simTime = 0;
  private lastFrameMs = 0;
  private cameraFrameDt = 1/60;
  private camZoomBoost = 0;
  private baseCamFov = 50;
  private baseCamNear = .1;
  private bossCutsceneTimer = 0;
  private enemyTelegraphKind: 'none' | 'normal' | 'heavy' | 'special' = 'none';
  private popupSeq = 1;
  private playerGuard = 0;
  private enemyGuard = 0;
  private playerDamageFlash = 0;
  private arcadeStage = 1;
  private net!: MultiplayerManager;
  private netSyncTimer = 0;
  private authClient!: AuthoritativeRoomClient;
  private voiceChat!: RoomVoiceChat;
  private remoteRigs = new Map<string, FighterRig>();
  private remotePositions = new Map<string, THREE.Vector3>();
  private srvInputTimer = 0;
  private prevSrvGuard = false;
  private prevSrvStrongGuard = false;
  private prevSrvMoveX = 0;
  private prevSrvMoveZ = 0;
  private gamePack: GamePackId = 'hand_combat';
  private inputHub!: InputHub;
  private manualPractice = false;
  private landscapeGate?: LandscapeGate;
  private orientationSuspended = false;
  private orientationResumeUntil = 0;
  private onLandscapeResize = () => this.syncLandscape();
  private readonly practiceInput = new LocalPracticeInput();
  private onKeyUpBound = (e: KeyboardEvent) => this.practiceInput.release('key:'+e.code);
  private onVisibilityBound = () => {
    this.lastFrameMs = 0; // never catch up an interval spent hidden
    if (!document.hidden) return;
    this.landscapeGate?.cancelPending();
    this.releaseNetworkInput();
    if(this.voiceChat?.isActive)void this.voiceChat.leave();
    // A hidden page must not keep a live or pending camera stream.
    if (this.cameraStatus === 'active' || this.cameraStatus === 'loading') this.cancelCamera();
  };
  private onPageHideBound = () => {
    this.landscapeGate?.cancelPending();
    if(this.voiceChat?.isActive)void this.voiceChat.leave();
    this.cancelCamera();
  };
  private webcamProvider: WebcamHandProvider | null = null;
  private pendingCameraAction: (() => void) | null = null;
  private pendingCameraNeedsHands = true;
  private readonly cameraReadiness = new CameraReadiness();
  private cameraHadHands = false;
  private cameraHandCount = 0;
  private cameraPausePhase: GamePhase | null = null;
  private manualPausePhase: GamePhase | null = null;
  private cameraRequestGeneration = 0;
  private cameraCapture: PendingCameraCapture | null = null;
  private cameraDisposed = false;
  private p2CustomVrm: VrmAvatarController | null = null;
  private p2PinnedCustomVrm = false;
  private vrmStore = new VrmPersistenceStore();
  private autoAiVrm = STATIC_BETA || this.vrmStore.getAutoAiEnabled();
  private publicFighterLoad: Promise<void> | null = null;
  private publicFighterStatus: CombatSnapshot['publicFighterStatus'];
  private p1PinnedCustomVrm = false;
  private autoPlayerVrm = STATIC_BETA || this.vrmStore.getAutoPlayerEnabled();
  private readonly avatarSelection = new AvatarSelection();
  private readonly duelAvatar = new DuelAvatarBorrow<VrmAvatarController>();
  private stagedVrms: Partial<Record<'p1' | 'p2', { avatar: VrmAvatarController; pinned: boolean }>> = {};
  private studioOpen = false;
  private onlineRoomOpen = false;
  private dailyPlan: DailyTrialPlan | null = null;
  private dailyStageIdx = 0;
  private dailyStepIdx = 0;
  private dailyTimeLeft = 0;
  private dailyMinTimeLeft = 99;
  private dailyMistakeTimer = 0;

  // Player movement & move state
  private playerPos = new THREE.Vector3(0, 0, 1.4);
  private enemyPos = new THREE.Vector3(0, 0, -1.1);
  private playerMove = MoveType.NONE;
  private playerMoveTimer = 0;
  private playerMoveLastTickMs=0;
  private playerMoveDuration = 0;
  private playerMoveHitDone = false;
  private playerHeldBlock = false;
  private playerHeldStrongGuard = false;
  private playerHitstunTimer = 0;
  private p1ParryTimer = 0;
  private p1ParryAnimTimer = 0;
  private p1DodgeTimer = 0;
  private p1DodgeSide: 'left' | 'right' = 'left';
  private p1ChainStage = 0; // 0 = idle, 1 = Jab landed, 2 = Jab-Cross landed, 3 = Jab-Cross-Jab branch ready
  private p1FinisherWindowTimer = 0;
  private p1FinisherReady = false;
  private p1MoveIsFinisher = false;
  private p1MoveBranch: FinisherBranchId = 'none';
  private p1CounterVulnTimer = 0;
  private bufferedMove: MoveType = MoveType.NONE;
  private bufferedTimer = 0;
  private pendingChiUntil=0; // one verified cast edge, bounded in real time
  private customSeqHistory: Array<{ move: MoveType; time: number }> = [];
  private customProgressSnap: {
    name: string;
    matched: number;
    total: number;
    colorHex: number;
  } | null = null;
  private customSeqTimeoutTimer = 0;

  // P2 / AI state
  private enemyMove = MoveType.NONE;
  private enemyMoveTimer = 0;
  private enemyMoveDuration = 0;
  private enemyMoveHitDone = false;
  private enemyHeldBlock = false;
  private enemyHeldStrongGuard = false;
  private enemyHitstunTimer = 0;
  private p2ParryTimer = 0;
  private p2ParryAnimTimer = 0;
  private p2DodgeTimer = 0;
  private p2DodgeSide: 'left' | 'right' = 'left';
  private enemyLastPunches: MoveType[] = [];
  private enemyFinisherReady = false;
  private enemyMoveIsFinisher = false;
  private enemyCounterVulnTimer = 0;
  private lastEnemyAiState: AIState = AIState.OBSERVE;
  private enemyAnimState: FighterAnimState = 'idle';
  private enemyAnimProgress = 0;
  private playerKoProgress = 0;
  private victoryTime = 0;
  private fireworkTimer = 0;
  private victoryOrbitAngle = 0;
  private fireworkCount = 0;

  // Local Battle Replay Recorder & Cinematic Playback
  private replayRecorder = new ReplayRecorder();
  private replayStore = new ReplayStore();
  private lastRecordedReplay: SavedReplay | null = null;
  private lastReplaySaved = false;
  private p1AnimState: FighterAnimState = 'idle';
  private p1AnimP = 0;
  private p1MoveSpd = 0;
  private p2AnimState: FighterAnimState = 'idle';
  private p2AnimP = 0;
  private p2MoveSpd = 0;
  private p1HitFlashed = false;
  private p2HitFlashed = false;

  private activeReplay: SavedReplay | null = null;
  private replayGeneration = 0;
  private replayCastLoading = false;
  private replayCastNotice = '';
  private replayCastIssues = new Map<ReplaySlot, { message: string; retryable: boolean }>();
  private replayOriginals: Record<ReplaySlot, VrmAvatarController | null> | null = null;
  private replayLoadAbort: AbortController | null = null;
  private replayReturnPhase: GamePhase = GamePhase.TITLE;
  private replayReturnArenaId: ArenaId = ArenaId.TRAINING_VILLAGE;
  private replayTime = 0;
  private replayPlaying = true;
  private readonly replayCapture = new ReplayCaptureMode();
  private replaySpeed = 1;
  private replayCameraAngle: ReplayCameraAngle = 'director';
  private replayLastFrameIdx = -1;
  private replayMarkers: ReplayMarkerPoint[] = [];
  private replayDirectorShot = 'Sideline';
  private replayDirectorTimer = 0;
  private replayDirectorMode: 'neutral' | 'push_p1' | 'push_p2' | 'ko_orbit' | 'shoulder' = 'neutral';
  private replayComboCount = 0;
  private replayRoundNum = 1;
  private replayRoundBanner = '';
  private replayTimerSec = 99;
  private replayP1Rounds = 0;
  private replayP2Rounds = 0;
  private replayP1Hp = 100;
  private replayP1MaxHp = 100;
  private replayP1Chi = 0;
  private replayP1Guard = 0;
  private replayP2Hp = 100;
  private replayP2MaxHp = 100;
  private replayP2Chi = 0;
  private replayP2Guard = 0;
  private replayBossPhase2 = false;

  // Callout & training state
  private callout = '';
  private calloutId = 0;
  private unlockMessage = '';
  private training: TrainingChecklist = {
    hit: false,
    leftPunch: false,
    rightPunch: false,
    kick: false,
    move: false,
    block: false,
    strongGuard: false,
    special: false,
  };
  private cameraStatus: CameraStatus = 'off';
  private gestureLabel = 'Camera Off';
  private lastFightTracking = '';
  private lastFightTrackingAt = 0;

  // Held keys
  private hudThrottle = 0;

  // Title-screen gesture tutorial & settings calibration state
  private tutorialOpen = false;
  private settingsOpen = false;
  private tutPreviewMove: MoveType = MoveType.NONE;
  private tutPreviewTimer = 0;
  private tutPreviewDuration = 0.55;

  // Scratch vectors (zero GC in update loop)
  private readonly fightCamera = new FightCamera();
  private readonly cameraPoints: FighterCameraPoint[] = [];
  private readonly cameraMotionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly _camTarget = new THREE.Vector3();
  private readonly _camLook = new THREE.Vector3();
  private readonly _scratchA = new THREE.Vector3();
  private readonly _scratchB = new THREE.Vector3();
  private readonly _projVec = new THREE.Vector3();
  private readonly _headTargetA = new THREE.Vector3();
  private readonly _headTargetB = new THREE.Vector3();

  private onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
  private onBlurBound = () => this.handleBlur();
  private onPointerDownBound = () => this.sound?.unlock();

  init() {
    this.sound = new SoundEngine(
      this.save.muted,
      this.save.sfxVolume,
      this.save.ambianceVolume,
    );

    // Studio PBR environment reflections (RoomEnvironment via PMREMGenerator)
    const renderer = xb.core.renderer;
    let maxAniso = 4;
    let shadowResolution = 1024;
    if (renderer instanceof THREE.WebGLRenderer) {
      // Treat explicit software GL as a CPU inference device. Inspect only
      // locally; do not persist or transmit renderer identity.
      try {
        const gl = renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        this.handTrackingCpuFirst = prefersCpuHandTracking(String(
          gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? '',
        ));
      } catch { /* masked or unavailable: retain GPU-first */ }
      const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
      const constrained = window.matchMedia('(pointer: coarse)').matches ||
        (typeof deviceMemory === 'number' && deviceMemory <= 4);
      // Higher-detail shadows for non-constrained devices; the Blood policy
      // may lower only drawing resolution under sustained frame pressure.
      const budget = graphicsBudget(this.save.graphicsProfile, {
        pixelRatio: window.devicePixelRatio,
        maxTextureSize: renderer.capabilities.maxTextureSize,
        constrained,
      });
      shadowResolution = budget.shadowResolution;
      this.appliedGraphicsProfile = this.save.graphicsProfile;
      configureOptimizedRenderer(renderer, {
        shadowMapResolution: shadowResolution,
        maxPixelRatio: budget.pixelRatio,
        toneMappingExposure: 1.08,
      });

      // Optional Blood/WASM policy controls render resolution only. Loading or
      // compiler/runtime failure leaves the original renderer untouched.
      void loadRenderQualityGovernor(renderer).then((governor) => {
        if (!this.renderQualityDisposed) this.renderQualityGovernor = governor;
      });

      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      this.envRT = pmrem.fromScene(roomEnv, 0.04);
      xb.scene.environment = this.envRT.texture;
      this.arenaSky = new ArenaSkyLifecycle(xb.scene);
      roomEnv.dispose();
      pmrem.dispose();

      maxAniso = renderer.capabilities.getMaxAnisotropy();
      this.vrmTextureQuality = chooseVrmTextureQuality(
        maxAniso, renderer.capabilities.maxTextureSize, constrained,
      );
    }
    this.installPreflightRender();
    this.textures = createProceduralTextures(maxAniso);

    // Balanced warm/cool 3-point lighting rig
    this.hemiLight = new THREE.HemisphereLight(0x8ec5ea, 0x7b5d3a, 1.05);
    this.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffdfab, 2.6);
    this.keyLight.position.set(7, 13, 8);
    configureOptimizedShadowLight(this.keyLight, shadowResolution);
    this.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xaad0ff, 0.85);
    this.rimLight.position.set(-7, 6, -9);
    this.add(this.rimLight);

    // Pooled particle effects; charged magic follows avatar finger joints.
    this.particles = new CombatParticles();
    this.add(this.particles.group);
    this.packVfx = new PackVfxEngine();
    this.add(this.packVfx.group);

    // Player articulated rig
    const style = STYLES[this.styleId];
    const prof = this.save.fighterProfile;
    this.playerRig = new FighterRig(
      {
        ...PLAYER_BASE_PALETTE,
        gi: prof.giColor,
        trim: prof.wrapColor,
        gloves: style.gloveColor,
        accent: style.auraColor,
      },
      this.textures,
      { name: 'PlayerFighter', scale: 1.0 },
    );
    this.playerRig.setGamePack(this.gamePack);
    this.add(this.playerRig.root);

    // The public title does not need the saved (often Training Village) map.
    // Build the opponent rig, but defer actual terrain until the camera-ready Enter action.
    this.loadArena(this.arenaId, false, STATIC_BETA);
    if (STATIC_BETA) { this.playerRig.root.visible = false; this.enemyRig.root.visible = false; }

    // The webcam gesture provider is the only gameplay input source.
    // It is attached after the player enables camera hand tracking.
    this.inputHub = new InputHub();

    // Authoritative multi-room server client (1v1, 4v4 Team Battle up to 8 players, Battle Royale, Spectators)
    this.authClient = new AuthoritativeRoomClient(
      (srvSnap) => this.handleServerRoomSnapshot(srvSnap),
      (events) => this.handleServerEvents(events),
    );
    this.voiceChat = new RoomVoiceChat(
      (scope, action, payload, signal) => this.authClient.voiceRequest(scope, action, payload, signal),
      () => this.pushHud(),
    );

    // Free peer-to-peer WebRTC multiplayer engine (supports 1v1 & 2-8 player group arenas)
    this.net = new MultiplayerManager(
      (msg, peerId) => this.handleNetMessage(msg, peerId),
      () => this.pushHud(),
      () => {
        // Exchange fighter identity & style immediately on DataChannel open
        this.net.send({
          type: 'player_meta',
          name:
            this.playerRig.getVrmInfo()?.name ||
            this.save.fighterProfile.name ||
            this.net.localName ||
            'Fighter',
          styleId: this.styleId,
          arenaId: this.arenaId,
        });
      },
    );
    this.net.setLocalProfile(this.save.fighterProfile.name, this.styleId);

    // Game Shell HUD
    this.hud = new GameHUD({
      onFindOpponent: () => {
        if (!ANONYMOUS_BETA || this.practiceRoomBusy()) return;
        this.sound.unlock();
        this.requestCameraThen(() => {
          this.authClient.connectAndJoin({action:'random',mode:'1v1',gamePack:'hand_combat',name:'Fighter',styleId:this.styleId});
        }, true);
      },
      onCancelMatchmaking: () => {
        this.leaveServerRoom();
        this.returnToTitle();
      },
      onStartDuel: (id) => {
        this.sound.unlock();
        this.mode = 'solo';
        if (STATIC_BETA) {
          // Ask for permission and establish fresh tracking before choosing or loading
          // an arena. Retry/rotation cannot reroll a match already selected.
          this.requestCameraThen(() => {
            this.loadArena(chooseRandomFightArena(this.arenaId));
            this.startMatch(GamePhase.PLAYING);
          });
          return;
        }
        if (id !== this.arenaId) this.loadArena(id);
        this.startMatch(GamePhase.PLAYING);
      },
      onStartArcade: () => {
        this.sound.unlock();
        this.mode = 'arcade';
        this.arcadeStage = 1;
        this.score = 0;
        this.setGamePack(this.randomArcadeGamePack());
        this.loadArena(ARENA_ORDER[0]);
        this.startMatch(GamePhase.PLAYING);
        this.triggerCallout(`STAGE 1 · ${GAME_PACKS[this.gamePack].name.toUpperCase()}`);
      },
      onStartManualPractice: () => {
        if (this.phase !== GamePhase.TITLE || this.practiceRoomBusy()) return;
        this.sound.unlock();
        this.pendingCameraAction = null;
        this.cameraPausePhase = null;
        this.cancelCamera();
        this.mode = 'solo';
        this.loadArena(hasArenaFinish(this.arenaId) ? this.arenaId : chooseRandomFightArena(this.arenaId));
        this.startMatch(GamePhase.TRAINING, true);
      },
      onPracticeControl: (owner, action, down) => {
        if (!down) this.practiceInput.release(owner);
        else if (this.canUsePracticeInput()) this.practiceInput.press(owner, action);
      },
      onStartTraining: () => {
        this.sound.unlock();
        this.mode = 'solo';
        if (STATIC_BETA) {
          // A deliberate, low-pressure camera practice range, not keyboard
          // practice or a replacement for random anonymous matches.
          this.requestCameraThen(() => {
            this.loadArena(chooseRandomFightArena(this.arenaId));
            this.startMatch(GamePhase.TRAINING);
          }, true);
          return;
        }
        this.loadArena(hasArenaFinish(this.arenaId) ? this.arenaId : chooseRandomFightArena(this.arenaId));
        this.startMatch(GamePhase.TRAINING);
      },
      onStartDailyTrial: () => {
        this.sound.unlock();
        this.startDailyTrial();
      },
      onSelectDifficulty: (diff) => {
        this.sound.unlock();
        this.difficulty = diff;
        this.save.difficulty = diff;
        persistSave(this.save);
        this.loadArena(this.arenaId);
        this.pushHud();
      },
      onSelectGamePack: (pack) => {
        this.sound.unlock();
        this.setGamePack(pack);
        this.triggerCallout(`${GAME_PACKS[pack].name.toUpperCase()} PACK`);
        this.pushHud();
      },
      onUpdateCustomAbilities: (abilities) => {
        this.save.customAbilities = sanitizeCustomAbilities(abilities);
        persistSave(this.save);
        this.customSeqHistory = [];
        this.customProgressSnap = null;
        this.pushHud();
      },
      onSelectArena: (id) => {
        if (this.manualPractice || STATIC_BETA || this.authClient?.isConnected) return;
        this.sound.unlock();
        if (!this.save.unlockedArenas.includes(id)) return;
        this.loadArena(id);
        this.save.selectedArena = id;
        persistSave(this.save);
        if (this.phase !== GamePhase.TITLE) {
          this.startMatch(this.phase === GamePhase.EXPLORE ? GamePhase.EXPLORE : GamePhase.PLAYING);
        }
        this.pushHud();
      },
      onSelectStyle: (id) => {
        this.sound.unlock();
        if (!this.save.unlockedStyles.includes(id)) return;
        this.styleId = id;
        this.save.selectedStyle = id;
        persistSave(this.save);
        this.applyPlayerCustomization();
        const st = STYLES[id];
        this.triggerCallout(`${st.name.toUpperCase()} STYLE`);
        this.pushHud();
      },
      onUpdateFighterProfile: (profile) => {
        this.save.fighterProfile = clampFighterProfile(profile);
        persistSave(this.save);
        this.applyPlayerCustomization();
        this.pushHud();
      },
      onToggleCamera: () => {
        this.sound.unlock();
        void this.toggleCamera();
      },
      onToggleVoiceChat: () => {
        this.sound.unlock();
        if (this.voiceChat.isJoined) {
          this.voiceChat.toggleMute();
          return;
        }
        const room = this.authClient.getSnapshot();
        if (!room.connected || room.phase!=='fighting' || room.selfTeam === 'spectator' || room.voiceLifecycleVersion!==2 || document.hidden) {
          this.triggerCallout('JOIN A ROOM AS A FIGHTER TO USE VOICE');
          return;
        }
        void this.voiceChat.join({
          roomCode: room.roomCode,
          selfId: room.selfId,
          voiceToken: room.voiceToken,
          matchId: room.matchId,
        }).catch((error) => {
          this.triggerCallout(
            error instanceof Error ? error.message.toUpperCase().slice(0, 42) : 'VOICE CHAT UNAVAILABLE',
          );
        });
      },
      onLeaveVoiceChat: () => {
        void this.voiceChat.leave();
      },
      getVoiceChatState: () => this.voiceChat.getState(),
      onToggleMute: () => {
        this.sound.unlock();
        this.save.muted = !this.save.muted;
        this.sound.setMuted(this.save.muted);
        if (!this.save.muted) this.sound.playUiConfirm();
        persistSave(this.save);
        this.pushHud();
      },
      onSfxVolumeChange: (val) => {
        this.sound.unlock();
        this.save.sfxVolume = Math.min(1, Math.max(0, val));
        this.sound.setSfxVolume(this.save.sfxVolume);
        persistSave(this.save);
        this.pushHud();
      },
      onAmbianceVolumeChange: (val) => {
        this.sound.unlock();
        this.save.ambianceVolume = Math.min(1, Math.max(0, val));
        this.sound.setAmbianceVolume(this.save.ambianceVolume);
        persistSave(this.save);
        this.pushHud();
      },
      onTogglePause: () => this.toggleRoundPause(),
      onSendDuelChat: text => DIRECT_P2P_BETA && this.mode === 'online' && this.net.sendDuelChat(text),
      onResume: () => this.resumeExistingRound(),
      onReturnTitle: () => this.returnToTitle(),
      onRematch: () => {
        this.sound.unlock();
        if (this.manualPractice) {
          this.startMatch(GamePhase.TRAINING, true);
          return;
        }
        if (this.mode === 'daily') {
          this.startDailyTrial();
          return;
        }
        if (this.mode === 'online' && this.net.isConnected) {
          this.hud.openPeerLobby();
          if (this.net.role === 'host') this.requestPeerBout();
          return;
        }
        this.startMatch(GamePhase.PLAYING);
      },
      onNextArena: () => {
        this.sound.unlock();
        const idx = ARENA_ORDER.indexOf(this.arenaId);
        const next = idx >= 0 ? ARENA_ORDER[idx + 1] : undefined;
        if (!next) return;
        if (this.mode === 'arcade') {
          const prevScore = this.score;
          this.arcadeStage = Math.min(ARENA_ORDER.length, idx + 2);
          this.setGamePack(this.randomArcadeGamePack(this.gamePack));
          this.loadArena(next);
          this.startMatch(GamePhase.PLAYING);
          this.score = prevScore;
          this.triggerCallout(`STAGE ${this.arcadeStage} · ${GAME_PACKS[this.gamePack].name.toUpperCase()}`);
          this.pushHud();
        } else if (this.save.unlockedArenas.includes(next)) {
          this.loadArena(next);
          this.startMatch(GamePhase.PLAYING);
        }
      },
      onSensitivityChange: (val) => {
        this.save.sensitivity = val;
        this.gesture?.setSensitivity(val);
        persistSave(this.save);
      },
      onCalibrationChange: (cal) => {
        this.save.calibration = cal;
        this.gesture?.setCalibration(cal);
        persistSave(this.save);
      },
      onToggleExplore: () => {
        if (this.manualPractice) return;
        this.sound.unlock();
        if (this.phase === GamePhase.EXPLORE) {
          this.startMatch(GamePhase.PLAYING);
        } else {
          this.requestCameraThen(() => {
            this.phase = GamePhase.EXPLORE;
            this.triggerCallout('EXPLORE · WALK INTO PORTALS');
            this.pushHud();
          });
        }
      },
      onPipCanvasReady: (canvas) => {
        this.gestureCanvas = canvas;
        this.gesture?.attachCanvas(canvas);
      },
      onTutorialVisibilityChange: (open) => {
        this.tutorialOpen = open;
        this.tutPreviewMove = MoveType.NONE;
        this.tutPreviewTimer = 0;
        this.pushHud();
      },
      onTutorialStepComplete: (move) => {
        this.sound.unlock();
        this.playTutorialPreview(move);
        this.sound.playComboMultiplier(4);
      },
      onFightViewpointChange: (view) => this.setFightViewpoint(view),
      onGraphicsProfileChange: (profile) => {
        this.save.graphicsProfile = normalizeGraphicsProfile(profile);
        persistSave(this.save);
        this.applySelectedGraphicsProfile();
        this.pushHud();
      },
      onSettingsVisibilityChange: (open) => {
        this.practiceInput.clear();
        this.settingsOpen = open;
        this.gesture?.setCalibrationOverlay(open);
        this.pushHud();
      },
      onTestAudio: () => {
        this.sound.unlock();
        this.sound.playHit('right', 3, 0);
      },
      onLoadVrm: async (slot, file) => {
        await this.selectCustomVrm(slot, async () => {
          const { VrmAvatarController } = await import('./vrmAvatar.ts');
          return VrmAvatarController.loadFromFile(file);
        }, file.name);
      },
      onLoadVrmUrl: async (slot, url, expectedDigest) => {
        await this.selectCustomVrm(slot, async () => {
          const { VrmAvatarController } = await import('./vrmAvatar.ts');
          return VrmAvatarController.loadFromUrl(url, expectedDigest);
        });
      },
      onToggleAutoPlayerVrm: (enabled) => this.toggleDefaultVrm('p1', enabled),
      onToggleAutoAiVrm: (enabled) => this.toggleDefaultVrm('p2', enabled),
      onResetVrm: (slot) => {
        if (this.phase === GamePhase.REPLAY) return;
        this.avatarSelection.invalidate(slot);
        this.discardStagedVrm(slot);
        if (slot === 'p1') {
          this.p1PinnedCustomVrm = false;
          this.playerRig.detachVrm(true);
        } else {
          this.duelAvatar.release();
          this.p2PinnedCustomVrm = false;
          this.enemyRig.detachVrm(true);
          this.p2CustomVrm = null;
        }
        // Queue storage removal before the next selection may write a replacement.
        void this.vrmStore.clearSlot(slot);
        void this.syncDefaultVrm(slot);
        this.sound.playUiConfirm();
        this.pushHud();
      },
      onCreateOnlineRoom: async () => {
        this.sound.unlock();
        return this.net.createRoom();
      },
      onJoinOnlineByCode: async (code) => {
        this.sound.unlock();
        return this.net.joinByRoomCode(code);
      },
      onJoinOnlineOffer: async (tok) => {
        this.sound.unlock();
        return this.net.joinWithOffer(tok);
      },
      onAcceptOnlineAnswer: async (tok) => {
        this.sound.unlock();
        return this.net.acceptAnswer(tok);
      },
      onSetOnlineName: (name) => {
        this.net.setLocalName(name);
      },
      onSetOnlineWsUrl: (url) => {
        this.net.setWsUrl(url);
      },
      onStartOnlineMatch: () => {
        this.sound.unlock();
        this.requestPeerBout();
      },
      onRotateOnlineChallenger: () => {
        this.net.rotateNextChallenger();
        this.pushHud();
      },
      onDisconnectOnline: () => {
        this.pendingCameraAction = null;
        this.cameraPausePhase = null;
        if (this.net.bout.id) this.cancelPeerBout(true);
        this.net.disconnect();
        if (this.mode === 'online') {
          this.mode = 'solo';
          this.phase = GamePhase.TITLE;
          this.sound.setAmbianceIntensity('calm');
        }
        this.pushHud();
      },
      onServerCreateRoom: (mode, gamePack) => {
        if(STATIC_BETA)return;
        this.sound.unlock();
        const nickname = this.net.localName || 'Fighter';
        this.requestCameraThen(() => {
          this.gamePack = gamePack;
          this.authClient.connectAndJoin({
            action: 'create',
            mode,
            gamePack,
            name: nickname,
            styleId: this.styleId,
          });
        });
      },
      onServerJoinRoom: (roomCode, spectate) => {
        if(STATIC_BETA)return;
        this.sound.unlock();
        const nickname = this.net.localName || 'Fighter';
        const join = () => this.authClient.connectAndJoin({
          action: 'join',
          roomCode,
          mode: '4v4',
          gamePack: this.gamePack,
          name: nickname,
          styleId: this.styleId,
          spectate,
        });
        if (spectate) {
          this.pendingCameraAction = null;
          if (this.cameraStatus === 'loading') this.cancelCamera();
          join();
        } else this.requestCameraThen(join);
      },
      onServerSwitchTeam: (team) => {
        const room=this.authClient.getSnapshot();
        const switchTeam=()=>{
          const current=this.authClient.getSnapshot();
          if(current.connected&&current.roomCode===room.roomCode&&current.matchId===room.matchId)
            this.authClient.switchTeam(team);
        };
        if(team==='spectator'||!this.landscapeGate||this.landscapeGate.require(switchTeam))switchTeam();
      },
      onServerStartMatch: () => {
        this.sound.unlock();
        const srv = this.authClient.getSnapshot();
        const code = srv.roomCode;
        const expectedMatch = srv.matchId;
        const expectedPhase = srv.phase;
        const start = () => {
          const current = this.authClient.getSnapshot();
          if (current.connected && current.roomCode === code && current.selfId === current.hostId &&
              current.matchId === expectedMatch && current.phase === expectedPhase && expectedPhase !== "fighting") this.authClient.startRoomMatch();
        };
        if (srv.selfTeam === 'spectator') start();
        else this.requestCameraThen(start);
      },
      onServerReopenLobby: () => this.authClient.reopenLobby(),
      onServerLeaveRoom: () => {
        this.leaveServerRoom();
        this.pushHud();
      },
      onServerListRooms: () => this.authClient.listRooms(),
      onServerLeaderboard: () => this.authClient.listLeaderboard(10),
      onOnlineRoomVisibilityChange: (open) => {
        this.onlineRoomOpen = open;
        if (!open && this.pendingCameraAction) {
          this.pendingCameraAction = null;
          if (this.cameraStatus === 'loading') this.cancelCamera();
        }
      },
      onStudioOverlayChange: (open) => {
        this.studioOpen = open;
        this.pushHud();
      },
      onWatchReplay: (id) => {
        this.sound.unlock();
        this.startReplayPlayback(id);
      },
      onToggleReplayStar: (id) => {
        void this.handleToggleReplayStar(id);
      },
      onDeleteReplay: (id) => {
        void this.replayStore.remove(id).then(() => this.pushHud());
      },
      onReplayTogglePlay: () => {
        this.sound.unlock();
        if (this.phase === GamePhase.REPLAY && this.activeReplay && !this.replayCastLoading) {
          if (this.replayTime >= this.activeReplay.durationSec - 0.02 && !this.replayPlaying) {
            this.seekReplay(0);
          }
          this.replayPlaying = !this.replayPlaying;
          this.pushHud();
        }
      },
      onReplaySeek: (timeSec) => {
        this.seekReplay(timeSec);
      },
      onReplaySpeed: (speed) => {
        this.replaySpeed = speed;
        this.pushHud();
      },
      onReplayCameraAngle: (angle) => {
        this.replayCameraAngle = angle;
        this.replayDirectorTimer = 0;
        this.pushHud();
      },
      onReplayCaptureToggle: () => {
        this.replayCapture.toggle(this.phase === GamePhase.REPLAY && !this.replayCastLoading && !this.replayCastNotice);
        this.pushHud();
      },
      onReplayRetryCast: () => this.retryReplayCast(),
      onReplayExit: () => {
        this.exitReplayPlayback();
      },
    });

    this.landscapeGate = new LandscapeGate(()=>this.returnToTitle());
    window.addEventListener('resize', this.onLandscapeResize);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
    window.addEventListener('pagehide', this.onPageHideBound);
    window.addEventListener('blur', this.onBlurBound);
    window.addEventListener('pointerdown', this.onPointerDownBound, { passive: true });

    // Snap camera immediately to hero framing on first frame
    if (xb.core.camera instanceof THREE.PerspectiveCamera) {
      this.baseCamFov = xb.core.camera.fov;
      this.baseCamNear = xb.core.camera.near;
    }
    xb.core.camera.position.set(0, 2.55, 5.6);
    xb.core.camera.lookAt(0, 1.2, 0);

    void this.replayStore.init().then(() => this.pushHud());
    if (!STATIC_BETA) void this.restoreSavedVrms();
    this.pushHud();

    // Auto-open Online Room modal when arriving via a ?room=CODE or ?invite=TOKEN link
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      const inviteParam = params.get('invite') || undefined;
      if (!STATIC_BETA && (roomParam || inviteParam)) {
        this.hud.openOnlineInvite(roomParam || '', inviteParam);
      }
    } catch {
      // Ignore URL parsing errors
    }
  }

  // XR Pinch parity for desktop click or headset pinch
  private loadArena(id: ArenaId, restoreAi = true, titleOnly = false): void {
    this.particles?.clear();
    this.packVfx?.clear();
    this.arenaSky?.clear();
    if (this.arena) {
      this.remove(this.arena.group);
      this.arena.dispose();
      this.arena = null;
    }
    if (this.enemyRig) {
      this.duelAvatar.release();
      if (this.p2CustomVrm) this.enemyRig.detachVrm(false);
      this.remove(this.enemyRig.root);
      this.enemyRig.dispose();
    }

    this.arenaId = id;
    const cfg = ARENAS[id];
    if (!titleOnly) {
      this.arena = buildArenaEnvironment(id, this.textures, this.save.unlockedArenas);
      this.arena.setCameraBudget(this.cameraFightBudget.active);
      this.add(this.arena.group);
    }

    // Match fog, sky & lighting to arena mood
    xb.scene.background = new THREE.Color(cfg.fogColor);
    xb.scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
    const renderer = xb.core.renderer;
    if (this.arena && (id === ArenaId.DARK_ARENA || id === ArenaId.AMBER_AQUEDUCT) && this.arenaSky && renderer instanceof THREE.WebGLRenderer) {
      void this.arenaSky.install(
        () => new HDRLoader().loadAsync(OBSIDIAN_SKY),
        texture => {
          const pmrem = new THREE.PMREMGenerator(renderer);
          try { return pmrem.fromEquirectangular(texture); }
          finally { pmrem.dispose(); }
        },
        this.arena.skyMesh,
        id === ArenaId.AMBER_AQUEDUCT ? .64 : .12,
      );
    }
    configureArenaShadowFrustum(this.keyLight, hasArenaFinish(id));
    this.keyLight.color.setHex(cfg.keyColor);
    this.keyLight.intensity = cfg.keyIntensity;
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.rimLight.color.setHex(id === ArenaId.DARK_ARENA ? 0xff6e3a : 0xaad0ff);

    // Create opponent rig (Boss Vaelor is larger & armored!)
    const isBoss = id === ArenaId.DARK_ARENA;
    this.enemyRig = new FighterRig(cfg.opponentPalette, this.textures, {
      isBoss,
      scale: isBoss ? 1.14 : 1.0,
      name: `Opponent_${cfg.opponentName}`,
    });
    this.enemyRig.setGamePack(this.gamePack);
    if (this.p2CustomVrm) {
      this.enemyRig.attachVrm(this.p2CustomVrm);
    } else if (this.autoAiVrm && restoreAi) {
      void this.syncDefaultVrm('p2');
    }
    this.add(this.enemyRig.root);

    const baseHp =
      id === ArenaId.TRAINING_VILLAGE
        ? 90
        : id === ArenaId.MOUNTAIN_DOJO || id === ArenaId.AMBER_AQUEDUCT
          ? 115
          : id === ArenaId.SKY_SHRINE || id === ArenaId.FROSTBELL_MONASTERY
            ? 125
            : 150;
    this.enemyMaxHp =
      (this.mode === 'versus' || this.mode === 'online')
        ? PLAYER_MAX_HP
        : Math.round(baseHp * DIFFICULTIES[this.difficulty].enemyHpMult);
    this.enemyHp = this.enemyMaxHp;
    this.ai.reset(cfg.difficulty);
    this.resetPositions();
  }

  private async ensureGestureEngine(): Promise<GestureEngine> {
    if (this.gesture) return this.gesture;
    if (this.gestureLoadPromise) return this.gestureLoadPromise;

    const loading = import('./gestureEngine.ts')
      .then(({ GestureEngine: GestureEngineClass }) => {
        if (this.cameraDisposed) throw new Error('Game disposed');
        const engine = new GestureEngineClass(
          (move, isEdge) => {
            if (this.settingsOpen) return;
            if (this.phase === GamePhase.TITLE && this.tutorialOpen) {
              if (isEdge || move === MoveType.BLOCK || move === MoveType.STRONG_GUARD) {
                this.sound.unlock();
                this.hud.notifyTutorialMove(move);
              }
              return;
            }
            this.webcamProvider?.pushGestureEdge(move, isEdge);
            // A fresh local camera edge has already passed detector freshness.
            // Consume it through the normal provider/hub NOW; otherwise a
            // slow draw can expire its snapshot before the next game update,
            // leaving visible fist recognition with no punch or Chi gain.
            // Anonymous duels also transmit fresh action edges immediately, rather
            // than expiring them behind a slow draw. The server still validates
            // countdown, hit, Chi, position, and round identity.
            if(isEdge&&this.mode==='server_arena'&&this.phase===GamePhase.PLAYING&&this.webcamProvider&&
               !document.hidden&&!this.orientationInputBlocked()){
              const srv=this.authClient.getSnapshot();
              if(srv.anonymous&&srv.connected&&srv.phase==='fighting'&&srv.roundCountdown<=0&&
                 srv.roundTransitionTimer<=0&&srv.selfTeam!=='spectator'){
                const input=this.inputHub.poll(0,performance.now());
                for(const ev of input.actions){
                  if(!ev.pressed||ev.sourceKind!=='webcam'||ev.action===MoveType.NONE||ev.action===MoveType.BLOCK||ev.action===MoveType.STRONG_GUARD)continue;
                  this.authClient.sendInput({moveX:input.moveX,moveZ:input.moveZ,action:ev.action,pressed:true,
                    blocking:input.guardHeld,strongGuard:input.strongGuardHeld});
                  this.sound.playWhoosh(ev.action===MoveType.HEAVY_STRIKE?.72:1,0);
                }
              }
            }
            if(isEdge&&this.webcamProvider&&!this.manualPractice&&!document.hidden&&
               !this.orientationInputBlocked()&&this.localRoundCountdown<=0&&
               (this.phase===GamePhase.PLAYING||this.phase===GamePhase.TRAINING)&&
               this.mode!=='online'&&this.mode!=='server_arena'&&this.mode!=='versus'){
              const input=this.inputHub.poll(0,performance.now());
              for(const ev of input.actions){
                if(!ev.pressed||ev.sourceKind!=='webcam'||ev.action===MoveType.BLOCK||ev.action===MoveType.STRONG_GUARD)continue;
                this.sound.unlock();
                this.queuePlayerAttack(ev.action);
              }
            }
          },
          (status, label) => {
            if (this.cameraDisposed) return;
            this.cameraStatus = status;
            this.gestureLabel = label;
            const waitingForData = status === 'active' && label === 'Waiting for camera frames';
            if (status !== 'active' || waitingForData) {
              this.cameraReadiness.reset();
              this.cameraHadHands = false;
              this.webcamProvider?.clear();
              this.trackedTips?.clear();
            }
            if (status === 'active') {
              if (document.hidden) { this.cancelCamera(); return; }
              // Camera initialization alone is not a ready fight, and a
              // running detector can still be waiting for fresh data.
              if (!waitingForData) this.runCameraReadyAction();
            } else if (status === 'denied' || status === 'unavailable' || status === 'error') {
              this.pendingCameraAction = null;
              this.triggerCallout(
                status === 'denied'
                  ? 'ALLOW CAMERA ACCESS IN YOUR BROWSER'
                  : status === 'unavailable'
                    ? 'NO CAMERA FOUND'
                    : label === 'No fresh camera frames — retry'
                      ? 'NO FRESH CAMERA FRAMES — RETRY'
                      : 'HAND TRACKING FAILED TO LOAD',
              );
            }
            this.pauseForCameraStatus(status, label);
            this.pushHud();
          },
          (left,right)=>{
            const visible=!document.hidden&&!this.settingsOpen&&!this.manualPractice&&
              (this.phase===GamePhase.PLAYING||this.phase===GamePhase.TRAINING)&&!this.orientationInputBlocked();
            if(!visible){this.trackedTips?.clear();return;}
            this.trackedTips??=new TrackedFingertipFeedback();
            this.trackedTips.setCharge(canCastChi(this.playerChi,this.playerChiReserve));
            this.trackedTips.update(left,right);
          },
          (gSnap) => {
            if (this.cameraDisposed) return;
            this.gestureLabel = gSnap.label;
            // Freeze the last actual combat measurements before Settings
            // enables the expensive diagnostic preview. No camera data leaves this device.
            if (!this.settingsOpen && !document.hidden && !this.orientationInputBlocked() &&
                (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING) && this.localRoundCountdown <= 0 && !this.manualPractice &&
                performance.now() - this.lastFightTrackingAt >= 500) {
              this.lastFightTrackingAt = performance.now();
              const timing = this.gesture?.getRecentReadingTiming();
              if (timing && timing.samples >= 2) {
                const draw = this.cameraRenderPacer.getTiming(performance.now());
                this.lastFightTracking = `Last ${this.phase === GamePhase.TRAINING ? 'practice' : 'fight'} (2s): ${timing.accepted}/${timing.samples} results with fresh hands · ${timing.raw} saw hands · median ${Math.round(timing.medianAgeMs??0)}ms · ${draw.drawsPerSecond===null?'—':Math.round(draw.drawsPerSecond)} draws/s`;
              }
            }
            if (this.cameraStatus === 'active') this.cameraReadiness.observe(gSnap.handsDetected, gSnap.timestamp);
            const ready = this.cameraUsable(false);
            const changed = ready !== this.cameraHadHands || gSnap.handsDetected !== this.cameraHandCount;
            // Empty but timely results are ordinary hand loss. Drop any
            // queued strike/held controls without stopping the round.
            if (!gSnap.handsDetected && this.cameraHandCount > 0) this.releaseNetworkInput(false);
            this.cameraHadHands = ready;
            this.cameraHandCount = gSnap.handsDetected;
            if (ready || this.pendingCameraAction && !this.pendingCameraNeedsHands || this.cameraPausePhase !== null) this.runCameraReadyAction();
            if (changed || this.tutorialOpen || this.settingsOpen) this.pushHud();
          },
          this.handTrackingCpuFirst,
          // Explicit diagnostic switch allows A/B without a second UI.
          new URLSearchParams(window.location.search).get('tracking')!=='worker',
        );

        engine.setSpecialAvailability(()=>this.phase===GamePhase.TITLE&&this.tutorialOpen ||
          (this.phase===GamePhase.PLAYING||this.phase===GamePhase.TRAINING)&&!this.settingsOpen&&this.localRoundCountdown<=0&&canCastChi(this.playerChi,this.playerChiReserve));
        engine.setSensitivity(this.save.sensitivity);
        engine.setCalibration(this.save.calibration);
        engine.setCalibrationOverlay(this.settingsOpen);
        if (this.gestureCanvas) engine.attachCanvas(this.gestureCanvas);

        this.gesture = engine;
        this.webcamProvider = new WebcamHandProvider(engine);
        this.inputHub.register(this.webcamProvider);
        this.pushHud();
        return engine;
      })
      .finally(() => {
        this.gestureLoadPromise = null;
      });
    this.gestureLoadPromise = loading;

    return loading;
  }

  private pauseForCameraStatus(status: CameraStatus, label: string): void {
    // No-hand observations, slow frames and detector recovery are normal
    // gameplay interruptions: neutral input, not a blocking pause screen.
    // Only a genuinely stopped/failed camera may pause an offline round.
    const transient = (status === 'active' && label === 'Waiting for camera frames') ||
      (status === 'loading' && label === 'Recovering hand tracking');
    const lostCamera = status !== 'active' && status !== 'loading';
    const remote = this.mode === 'online' || this.mode === 'server_arena';
    const watchingServerRoom = this.mode === 'server_arena' && this.authClient?.getSnapshot().selfTeam === 'spectator';
    if ((transient || lostCamera) && !watchingServerRoom && !this.manualPractice &&
        (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING || this.phase === GamePhase.EXPLORE)) {
      this.releaseNetworkInput();
      if (transient || remote) return; // clock and arena stay live
      this.cameraPausePhase = this.phase;
      this.phase = GamePhase.PAUSED;
      this.sound.setAmbianceIntensity('calm');
      this.triggerCallout('CAMERA REQUIRED TO PLAY');
    }
  }

  private cameraUsable(allowNoHands = false): boolean {
    return !document.hidden && this.cameraStatus === 'active' && !this.gesture?.isDataRecovering() &&
      (allowNoHands
        ? (!STATIC_BETA || this.phase!==GamePhase.TITLE || this.gesture?.hasFreshObservation()===true)
        : this.cameraReadiness.ready(performance.now()));
  }

  private runCameraReadyAction(): void {
    if(this.landscapeGate?.needsLandscape||this.landscapeGate?.visible)return;
    if (this.cameraDisposed || document.hidden || this.settingsOpen || this.tutorialOpen || this.cameraStatus !== 'active') return;
    if (this.pendingCameraAction && this.cameraUsable(!this.pendingCameraNeedsHands)) {
      // Public matches use only the pinned preferred cast. Finish loading both before
      // consuming the camera-ready action; a late avatar cannot change a match.
      if (STATIC_BETA && this.phase === GamePhase.TITLE && !this.publicFightersReady()) {
        void this.preparePublicFighters();
        return;
      }
      const action = this.pendingCameraAction;
      this.pendingCameraAction = null;
      this.cameraPausePhase = null;
      this.webcamProvider?.clear(); // preflight gestures never become match actions
      action();
    } else if (!this.pendingCameraAction && this.cameraPausePhase !== null &&
        this.cameraUsable(true)) {
      this.phase = this.cameraPausePhase;
      this.cameraPausePhase = null;
      this.webcamProvider?.clear();
      this.sound.setAmbianceIntensity(this.phase === GamePhase.PLAYING ? 'combat' : 'calm');
      this.pushHud();
    }
  }

  private requestCameraThen(action: () => void, allowNoHands = true): void {
    if(this.landscapeGate && !this.landscapeGate.require(()=>this.requestCameraThen(action,allowNoHands)))return;
    if (this.cameraUsable(allowNoHands)) {
      if (STATIC_BETA && this.phase === GamePhase.TITLE && !this.publicFightersReady()) {
        this.pendingCameraAction = action;
        this.pendingCameraNeedsHands = !allowNoHands;
        this.runCameraReadyAction();
        return;
      }
      this.pendingCameraAction = null;
      this.cameraPausePhase = null;
      this.webcamProvider?.clear();
      action();
      return;
    }
    this.pendingCameraAction = action;
    this.pendingCameraNeedsHands = !allowNoHands;
    if (STATIC_BETA && this.publicFighterStatus === 'failed') this.publicFighterStatus = undefined;
    this.triggerCallout(this.cameraStatus === 'active' ? 'SHOW YOUR HANDS TO CONTINUE' : 'ENABLE CAMERA TO PLAY');
    this.pushHud();
    if (this.cameraStatus !== 'loading' && this.cameraStatus !== 'active') void this.toggleCamera();
  }

  private cancelCamera(): void {
    this.cameraRequestGeneration++;
    this.pendingCameraAction = null;
    this.publicFighterStatus = undefined;
    this.cameraReadiness.reset();
    this.cameraHadHands = false;
    this.cameraHandCount = 0;
    this.cameraCapture?.cancel();
    this.cameraCapture = null;
    this.webcamProvider?.clear();
    this.gesture?.stop();
    this.cameraStatus = 'off';
    this.gestureLabel = 'Camera Off';
    if (!this.cameraDisposed) this.pushHud();
  }

  private async toggleCamera(): Promise<void> {
    if (this.manualPractice || this.cameraDisposed) return;
    if (this.cameraStatus === 'loading' || this.cameraStatus === 'active') {
      this.cancelCamera();
      return;
    }

    const requestGeneration = ++this.cameraRequestGeneration;
    // Request permission synchronously, before the lazy model import.
    let capture: PendingCameraCapture | null = null;
    if (navigator.mediaDevices?.getUserMedia) {
      let request: Promise<MediaStream>;
      try {
        request = navigator.mediaDevices.getUserMedia({
          video: HAND_CAMERA_CONSTRAINTS,
          audio: false,
        });
      } catch (error) {
        request = Promise.reject(error);
      }
      capture = new PendingCameraCapture(request);
      this.cameraCapture = capture;
    }

    this.cameraStatus = 'loading';
    this.gestureLabel = capture ? 'Requesting camera permission' : 'Loading hand AI';
    this.pushHud();
    try {
      if (capture) {
        // Do not mislabel component loading as an unanswered permission prompt.
        if (!await capture.waitGranted() || requestGeneration !== this.cameraRequestGeneration || document.hidden) return;
        this.gestureLabel = 'Loading camera component';
        this.pushHud();
      }
      const engine = await startupDeadline(this.ensureGestureEngine(), 'component');
      if (capture) {
        const stream = await capture.take();
        if (!stream) return;
        if (requestGeneration !== this.cameraRequestGeneration || document.hidden) {
          stream.getTracks().forEach(track => track.stop());
          if (requestGeneration === this.cameraRequestGeneration) this.cancelCamera();
          return;
        }
        await engine.start(stream);
      } else {
        if (requestGeneration !== this.cameraRequestGeneration) return;
        await engine.start();
      }
    } catch (error) {
      if (requestGeneration !== this.cameraRequestGeneration) return;
      this.pendingCameraAction = null;
      const name = error instanceof DOMException ? error.name : '';
      this.cameraStatus =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'denied'
          : name === 'NotFoundError' || name === 'DevicesNotFoundError'
            ? 'unavailable'
            : 'error';
      this.gestureLabel =
        this.cameraStatus === 'denied'
          ? 'Camera permission denied'
          : this.cameraStatus === 'unavailable'
            ? 'No camera found'
            : name === 'NotReadableError' || name === 'TrackStartError' ? 'Camera busy' : error instanceof CameraStartupTimeout ? 'Camera component timed out' : 'Hand tracking failed';
      this.triggerCallout(
        this.cameraStatus === 'denied'
          ? 'ALLOW CAMERA ACCESS IN YOUR BROWSER'
          : this.cameraStatus === 'unavailable'
            ? 'NO CAMERA FOUND'
            : 'HAND TRACKING FAILED TO LOAD',
      );
      this.pushHud();
    } finally {
      capture?.cancel();
      if (this.cameraCapture === capture) this.cameraCapture = null;
    }
  }

  private attachLoadedVrm(
    slot: 'p1' | 'p2',
    avatar: VrmAvatarController,
    pinned: boolean,
    silent = false,
  ): void {
    avatar.applyTextureQuality(this.vrmTextureQuality);
    if (slot === 'p1') {
      this.playerRig.detachVrm(true);
      this.p1PinnedCustomVrm = pinned;
      this.playerRig.attachVrm(avatar);
    } else {
      this.duelAvatar.release();
      this.enemyRig.detachVrm(true);
      this.p2PinnedCustomVrm = pinned;
      this.p2CustomVrm = avatar;
      this.enemyRig.attachVrm(avatar);
    }
    if (!silent) this.triggerCallout(`${slot === 'p1' ? 'LOADED' : 'AI/P2:'} ${avatar.info.name.toUpperCase()}`);
  }

  private discardStagedVrm(slot: 'p1' | 'p2'): void {
    const staged = this.stagedVrms[slot];
    delete this.stagedVrms[slot];
    staged?.avatar.dispose();
  }

  private stageOrAttachVrm(slot: 'p1' | 'p2', avatar: VrmAvatarController, pinned: boolean): void {
    this.discardStagedVrm(slot);
    if (this.phase === GamePhase.TITLE) this.attachLoadedVrm(slot, avatar, pinned, true);
    else {
      // A download that finishes during a match must not change its recorded
      // cast or the animated virtual effect origins midway through the fight.
      this.stagedVrms[slot] = { avatar, pinned };
    }
  }

  private applyStagedVrms(): void {
    for (const slot of ['p1', 'p2'] as const) {
      const staged = this.stagedVrms[slot];
      if (!staged || this.avatarSelection.busy(slot)) continue;
      delete this.stagedVrms[slot];
      if (staged.pinned || this.defaultVrmEnabled(slot)) this.attachLoadedVrm(slot, staged.avatar, staged.pinned, true);
      else staged.avatar.dispose();
    }
  }

  private avatarRequestCurrent(slot: 'p1' | 'p2', token: number): boolean {
    return this.avatarSelection.current(slot, token) && !this.renderQualityDisposed && this.phase !== GamePhase.REPLAY;
  }

  private async selectCustomVrm(
    slot: 'p1' | 'p2',
    load: () => Promise<{ controller: VrmAvatarController; buffer: ArrayBuffer }>,
    fileName?: string,
  ): Promise<void> {
    if (this.phase === GamePhase.REPLAY) throw new Error('Change fighters outside replay.');
    const token = this.avatarSelection.begin(slot);
    try {
      const { controller, buffer } = await load();
      if (!this.avatarRequestCurrent(slot, token)) {
        controller.dispose();
        throw new Error('Avatar selection changed while loading. Try again.');
      }
      this.discardStagedVrm(slot);
      this.attachLoadedVrm(slot, controller, true);
      await this.vrmStore.saveSlot({ slot, kind: 'file', fileName: fileName ?? controller.info.name, buffer, savedAt: Date.now() });
      this.sound.playUiConfirm();
    } finally {
      this.avatarSelection.finish(slot, token);
      this.pushHud();
    }
  }

  private defaultVrmEnabled(slot: 'p1' | 'p2'): boolean {
    return slot === 'p1' ? this.autoPlayerVrm && !this.p1PinnedCustomVrm : this.autoAiVrm && !this.p2PinnedCustomVrm;
  }

  private toggleDefaultVrm(slot: 'p1' | 'p2', enabled: boolean): void {
    if (this.phase === GamePhase.REPLAY) return;
    if (slot === 'p1') {
      this.autoPlayerVrm = enabled;
      this.vrmStore.setAutoPlayerEnabled(enabled);
      if (this.p1PinnedCustomVrm) { this.pushHud(); return; }
    } else {
      this.autoAiVrm = enabled;
      this.vrmStore.setAutoAiEnabled(enabled);
      if (this.p2PinnedCustomVrm) { this.pushHud(); return; }
    }
    if (!enabled) {
      // A manual/saved selection can still complete; auto loads check the
      // preference before attaching and dispose instead when disabled.
      if (this.stagedVrms[slot] && !this.stagedVrms[slot]?.pinned) this.discardStagedVrm(slot);
      if (slot === 'p1') this.playerRig.detachVrm(true);
      else {
        this.duelAvatar.release();
        this.enemyRig.detachVrm(true);
        this.p2CustomVrm = null;
      }
    } else {
      void this.syncDefaultVrm(slot);
    }
    this.pushHud();
  }

  private publicFightersReady(): boolean {
    return this.playerRig?.getVrmInfo()?.digest === DEFAULT_DUEL_VRM.p1?.sha256 &&
      this.enemyRig?.getVrmInfo()?.digest === DEFAULT_DUEL_VRM.p2?.sha256;
  }

  private async preparePublicFighters(): Promise<void> {
    if (this.publicFighterLoad) return this.publicFighterLoad;
    const work=loadPublicHumanCast({
      pending:()=>!!this.pendingCameraAction,disposed:()=>this.renderQualityDisposed,
      ready:()=>this.publicFightersReady(),loadSlot:slot=>this.syncDefaultVrm(slot),
      setStatus:status=>{this.publicFighterStatus=status;this.pushHud();},
      cancel:()=>this.cancelCamera(),enter:()=>this.runCameraReadyAction(),
    });
    this.publicFighterLoad=work;
    try { await work; } finally { this.publicFighterLoad=null; }

  }

  private async syncDefaultVrm(slot: 'p1' | 'p2'): Promise<void> {
    if (!this.defaultVrmEnabled(slot) || this.phase === GamePhase.REPLAY || this.renderQualityDisposed ||
        this.avatarSelection.busy(slot) || this.stagedVrms[slot] || (slot === 'p1' ? this.playerRig.getVrmInfo() : this.p2CustomVrm)) return;
    const token = this.avatarSelection.begin(slot);
    this.pushHud();
    try {
      await this.loadDefaultVrm(slot, token);
    } finally {
      this.avatarSelection.finish(slot, token);
      this.pushHud();
    }
  }

  private async loadDefaultVrm(slot: 'p1' | 'p2', token: number): Promise<void> {
    if (!this.avatarRequestCurrent(slot, token) || !this.defaultVrmEnabled(slot)) return;
    try {
      const { VrmAvatarController } = await import('./vrmAvatar.ts');
      if (!this.avatarRequestCurrent(slot, token)) return;
      const model = DEFAULT_DUEL_VRM[slot];
      if (!model) return;
      const { controller } = await VrmAvatarController.loadFromUrl(new URL(model.url, window.location.href).toString(), model.sha256);
      if (!this.avatarRequestCurrent(slot, token) || !this.defaultVrmEnabled(slot)) {
        controller.dispose();
        return;
      }
      if (STATIC_BETA) controller.info.name = model.name;
      this.stageOrAttachVrm(slot, controller, false);
    } catch {
      // Keep the functional, lightweight fighter when model download fails.
    }
  }

  private async restoreSavedVrms(): Promise<void> {
    // Hold both slots during the initial lookup. Load large avatars serially,
    // not two simultaneous decoders; user selections can supersede either.
    const tokens = { p1: this.avatarSelection.begin('p1'), p2: this.avatarSelection.begin('p2') };
    this.pushHud();
    const [p1, p2] = await Promise.all([this.vrmStore.loadSlot('p1'), this.vrmStore.loadSlot('p2')]);
    for (const [slot, record] of [['p1', p1], ['p2', p2]] as const) {
      const token = tokens[slot];
      try {
        if (!this.avatarRequestCurrent(slot, token)) continue;
        if (record) {
          try {
            const { VrmAvatarController } = await import('./vrmAvatar.ts');
            const avatar = record.kind === 'preset' && record.presetId
              ? await VrmAvatarController.loadPreset(record.presetId)
              : record.buffer ? await VrmAvatarController.loadFromBuffer(record.buffer, record.fileName) : null;
            if (avatar) {
              if (this.avatarRequestCurrent(slot, token)) this.stageOrAttachVrm(slot, avatar, true);
              else avatar.dispose();
              continue;
            }
          } catch { /* Corrupt saved model: keep lightweight or default. */ }
        }
        await this.loadDefaultVrm(slot, token);
      } finally {
        this.avatarSelection.finish(slot, token);
        this.pushHud();
      }
    }
  }

  private applyPlayerCustomization(): void {
    const prof = this.save.fighterProfile;
    const style = STYLES[this.styleId];
    this.playerRig?.setCustomPalette(
      prof.giColor,
      prof.wrapColor,
      style.gloveColor,
      style.auraColor,
    );
    this.net?.setLocalProfile(prof.name, this.styleId);
  }

  private setGamePack(pack: GamePackId): void {
    this.gamePack = pack;
    this.playerRig?.setGamePack(pack);
    this.enemyRig?.setGamePack(pack);
    for (const rig of this.remoteRigs.values()) rig.setGamePack(pack);
  }

  private randomArcadeGamePack(exclude?: GamePackId): GamePackId {
    const options = (Object.keys(GAME_PACKS) as GamePackId[]).filter((id) => id !== exclude);
    return options[Math.floor(Math.random() * options.length)] ?? 'hand_combat';
  }

  private getPlayerStatMultipliers() {
    const s = this.save.fighterProfile.stats;
    return {
      dmgMult: 1 + s.power * 0.05,
      spdMult: 1 + s.speed * 0.04,
      guardBonus: s.guard * 0.025,
      guardPostureResist: Math.max(0.65, 1 - s.guard * 0.06),
      chiMult: 1 + s.chi * 0.06,
    };
  }

  private resetPositions(): void {
    this.fightCamera.reset();
    this.playerPos.set(0, 0, 1.35);
    this.enemyPos.set(0, 0, -1.05);
    this.playerRig.root.position.copy(this.playerPos);
    this.enemyRig.root.position.copy(this.enemyPos);
    this.playerRig.root.lookAt(this.enemyPos.x, 0, this.enemyPos.z);
    this.enemyRig.root.lookAt(this.playerPos.x, 0, this.playerPos.z);
  }

  private resetRoundState(preserveAiRead = false): void {
    this.playerHp = PLAYER_MAX_HP;
    this.playerChi = this.phase === GamePhase.TRAINING ? 65 : 25;
    this.playerChiReserve=false;this.playerSpellDamage=30;
    this.enemyMaxHp =
      (this.mode === 'versus' || this.mode === 'online')
        ? PLAYER_MAX_HP
        : Math.round(
            (this.arenaId === ArenaId.TRAINING_VILLAGE
              ? 90
              : this.arenaId === ArenaId.MOUNTAIN_DOJO || this.arenaId === ArenaId.AMBER_AQUEDUCT
                ? 115
                : this.arenaId === ArenaId.SKY_SHRINE || this.arenaId === ArenaId.FROSTBELL_MONASTERY
                  ? 125
                  : 150) * DIFFICULTIES[this.difficulty].enemyHpMult,
          );
    this.enemyHp = this.enemyMaxHp;
    this.enemyChi = 25;
    this.enemyChiReserve=false;this.enemySpellDamage=30;
    this.playerGuard = 0;
    this.enemyGuard = 0;
    this.playerDamageFlash = 0;
    this.roundTimer = ROUND_DURATION_SECONDS;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.enemyComboCount = 0;
    this.enemyComboTimer = 0;
    this.playerMove = MoveType.NONE;
    this.playerMoveTimer = 0;
    this.playerMoveHitDone = false;
    this.bufferedMove = MoveType.NONE;
    this.bufferedTimer = 0;
    this.pendingChiUntil=0;
    this.playerHeldBlock = false;
    this.playerHeldStrongGuard = false;
    this.playerHitstunTimer = 0;
    this.p1ParryTimer = 0;
    this.p1ParryAnimTimer = 0;
    this.p1DodgeTimer = 0;
    this.p1ChainStage = 0;
    this.p1FinisherWindowTimer = 0;
    this.p1FinisherReady = false;
    this.p1MoveIsFinisher = false;
    this.p1MoveBranch = 'none';
    this.p1CounterVulnTimer = 0;
    this.enemyMove = MoveType.NONE;
    this.enemyMoveTimer = 0;
    this.enemyMoveHitDone = false;
    this.enemyHeldBlock = false;
    this.enemyHeldStrongGuard = false;
    this.enemyHitstunTimer = 0;
    this.p2ParryTimer = 0;
    this.p2ParryAnimTimer = 0;
    this.p2DodgeTimer = 0;
    this.enemyLastPunches = [];
    this.enemyFinisherReady = false;
    this.enemyMoveIsFinisher = false;
    this.enemyCounterVulnTimer = 0;
    this.enemyTelegraphKind = 'none';
    this.bossCutsceneTimer = 0;
    this.hitstopTimer = 0;
    this.shakeIntensity = 0;
    this.camZoomBoost = 0;
    this.enemyAnimProgress = 0;
    this.playerKoProgress = 0;
    this.customSeqHistory = [];
    this.customProgressSnap = null;
    this.customSeqTimeoutTimer = 0;
    this.packVfx?.clear();
    this.particles?.clear();
    this.arena?.finish?.reset();
    this.ai.reset(ARENAS[this.arenaId].difficulty, preserveAiRead);
    this.resetPositions();
  }

  private startMatch(targetPhase: GamePhase, manual = false): void {
    if(this.landscapeGate && !this.landscapeGate.require(()=>this.startMatch(targetPhase,manual)))return;
    if (manual && this.practiceRoomBusy()) return;
    if(this.authClient?.isConnected&&this.mode!=='server_arena'){this.hud.openServerLobby();return;}
    this.practiceInput.clear();
    this.manualPractice = manual && targetPhase === GamePhase.TRAINING && this.mode === 'solo';
    if (!this.manualPractice && !this.cameraUsable(true)) {
      this.requestCameraThen(() => this.startMatch(targetPhase), true);
      return;
    }
    this.applyStagedVrms();
    if (this.mode !== 'server_arena') {
      this.clearRemoteRigs();
      this.enemyRig.root.visible = true;
      this.playerRig.root.visible = true;
    }
    this.phase = targetPhase;
    this.lastFrameMs = 0; // arena/cast preparation is never fight time
    this.manualPausePhase = null;
    this.callout = ''; // Never carry a camera preflight instruction into the match.
    this.roundNumber = 1;
    this.playerRounds = 0;
    this.enemyRounds = 0;
    this.roundBanner = '';
    this.pendingRoundWinner = null;
    this.score = 0;
    this.hitsLanded = 0;
    this.hitsBlocked = 0;
    this.unlockMessage = '';
    this.resetRoundState();
    // The peer host is the sole countdown clock; the guest waits for synced state.
    this.localRoundCountdown = targetPhase === GamePhase.PLAYING && this.mode !== 'server_arena' &&
      !(this.mode === 'online' && this.net.role === 'guest') ? ROUND_COUNTDOWN_SECONDS : 0;
    if (targetPhase === GamePhase.TRAINING) {
      this.sound.setAmbianceIntensity('calm');
      this.training = {
        hit: false,
        leftPunch: false,
        rightPunch: false,
        kick: false,
        move: false,
        block: false,
        strongGuard: false,
        special: false,
      };
      this.replayRecorder.stop();
      // Camera practice starts at 65 so successful hits visibly charge Chi;
      // manual sandbox keeps full Chi for direct spell testing.
      if (this.manualPractice) this.playerChi = MAX_CHI;
      else if(STATIC_BETA)this.playerChi=65;
      this.triggerCallout(this.manualPractice ? 'LOCAL PRACTICE · NO CAMERA' : STATIC_BETA ? 'CAMERA PRACTICE' : 'TRAINING DOJO');
    } else {
      this.sound.setAmbianceIntensity('combat');
      if (this.mode !== 'daily' && this.mode !== 'server_arena') {
        const cfg = ARENAS[this.arenaId];
        const prof = this.save.fighterProfile;
        this.replayRecorder.start({
          arenaId: this.arenaId,
          mode: this.mode,
          difficulty: this.difficulty,
          styleId: this.styleId,
          gamePack: this.gamePack,
          playerName: this.playerRig.getVrmInfo()?.name || prof.name || 'Challenger',
          cast: this.currentReplayCast(),
          playerGi: prof.giColor,
          playerWrap: prof.wrapColor,
          opponentName:
            this.mode === 'online'
              ? this.net.peerName || 'Friend'
              : this.mode === 'versus'
                ? 'Player 2'
                : cfg.opponentName,
        });
        this.lastRecordedReplay = null;
        this.lastReplaySaved = false;
        if (this.localRoundCountdown > 0 || this.mode === 'online') this.captureReplayFrame(0, true);
      } else {
        this.replayRecorder.stop();
      }
      if (this.localRoundCountdown === 0 && this.mode !== 'online') this.announceRoundFight();
    }
    this.pushHud();
  }

  private announceRoundFight(): void {
    this.sound.playGong(true);
    const isFinal = this.playerRounds === ROUNDS_TO_WIN - 1 && this.enemyRounds === ROUNDS_TO_WIN - 1;
    const text = isFinal ? 'FINAL ROUND · FIGHT!' : `ROUND ${this.roundNumber} · FIGHT!`;
    this.triggerCallout(text);
    this.replayRecorder.pushEvent({
      kind: 'gong', x: 0, y: 1.3, z: 0, text: `ROUND ${this.roundNumber}`, callout: text,
    });
    this.captureReplayFrame(0, true);
  }

  private spawnWorldPopup(
    worldPos: THREE.Vector3,
    text: string,
    kind: FloatingPopupEvent['kind'],
    sub?: string,
  ): void {
    this._projVec.copy(worldPos).project(xb.core.camera);
    const sx = (this._projVec.x * 0.5 + 0.5) * 100;
    const sy = (-this._projVec.y * 0.5 + 0.5) * 100;
    this.hud.spawnPopup({
      id: this.popupSeq++,
      text,
      sub,
      kind,
      screenX: sx + (Math.random() - 0.5) * 4,
      screenY: sy - 4 + (Math.random() - 0.5) * 3,
    });
  }

  private triggerCallout(text: string): void {
    this.callout = text;
    this.calloutId++;
  }

  private practiceRoomBusy(): boolean {
    const idle = (status: string) => status === 'idle' || status === 'disconnected' || status === 'error';
    return !idle(this.net.status) || !idle(this.authClient.getSnapshot().status);
  }

  private canUsePracticeInput(): boolean {
    return practiceActive(this.manualPractice, this.phase, this.mode,
      this.settingsOpen || this.studioOpen || document.hidden || this.practiceRoomBusy() || !!this.landscapeGate?.needsLandscape || this.orientationInputBlocked());
  }

  private setFightViewpoint(view: FightViewpoint): void {
    const normalized = normalizeFightViewpoint(view);
    if (this.save.fightViewpoint === normalized) return;
    this.save.fightViewpoint = normalized;
    persistSave(this.save);
    this.arena?.finish?.reset();
    this.pushHud();
  }

  private resumeManualPractice(): boolean {
    if (!this.manualPractice || this.mode !== 'solo' || this.phase !== GamePhase.PAUSED) return false;
    if (this.practiceRoomBusy()) return true;
    if(this.landscapeGate && !this.landscapeGate.require(()=>this.resumeManualPractice()))return true;
    this.practiceInput.clear();
    this.phase = GamePhase.TRAINING;
    this.sound.setAmbianceIntensity('calm');
    this.pushHud();
    return true;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if(this.landscapeGate?.visible){
      if(code==='Escape'){e.preventDefault();this.landscapeGate.dismiss();}
      return;
    }

    if (this.settingsOpen || this.studioOpen) {
      if (code === 'Escape' && this.settingsOpen) this.hud.closeSettings();
      else if (code === 'Escape' && this.onlineRoomOpen) { e.preventDefault(); this.hud.closeOnlineLobby(); }
      return;
    }

    if (this.phase === GamePhase.TITLE && this.tutorialOpen && code === 'Escape') {
      this.hud.closeTutorial();
      return;
    }

    const control = practiceKey(code);
    if (control && this.canUsePracticeInput() && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !(e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)))) {
      e.preventDefault();
      if (!e.repeat) this.practiceInput.press('key:'+code, control);
      return;
    }

    // Viewpoint change is presentation-only; it is never combat input.
    if (code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey &&
        (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING) &&
        !(e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)))) {
      e.preventDefault();
      this.setFightViewpoint(nextFightViewpoint(this.save.fightViewpoint));
      return;
    }

    // Outside local practice, keyboard shortcuts only navigate presentation UI.
    if (this.phase === GamePhase.REPLAY) {
      if (code === 'Escape') {
        if (this.replayCapture.restore()) this.pushHud();
        else this.exitReplayPlayback();
      } else if (code === 'KeyH' && !e.repeat) {
        this.replayCapture.toggle(!this.replayCastLoading && !this.replayCastNotice);
        this.pushHud();
      } else if (code === 'Space' && !this.replayCastLoading) {
        e.preventDefault();
        if (this.activeReplay && this.replayTime >= this.activeReplay.durationSec - 0.02 && !this.replayPlaying) {
          this.seekReplay(0);
        }
        this.replayPlaying = !this.replayPlaying;
        this.pushHud();
      } else if (code === 'ArrowLeft') {
        this.seekReplay(Math.max(0, this.replayTime - 3));
      } else if (code === 'ArrowRight') {
        this.seekReplay(Math.min(this.activeReplay?.durationSec ?? 0, this.replayTime + 3));
      } else if (code === 'KeyC') {
        const order: ReplayCameraAngle[] = ['director', 'broadcast', 'low_hero', 'orbit', 'shoulder'];
        const nextIdx = (order.indexOf(this.replayCameraAngle) + 1) % order.length;
        this.replayCameraAngle = order[nextIdx];
        this.pushHud();
      } else if (code === 'Digit1') {
        this.replayCameraAngle = 'director';
        this.pushHud();
      } else if (code === 'Digit2') {
        this.replayCameraAngle = 'broadcast';
        this.pushHud();
      } else if (code === 'Digit3') {
        this.replayCameraAngle = 'low_hero';
        this.pushHud();
      } else if (code === 'Digit4') {
        this.replayCameraAngle = 'orbit';
        this.pushHud();
      } else if (code === 'Digit5') {
        this.replayCameraAngle = 'shoulder';
        this.pushHud();
      }
      return;
    }

    if (code !== 'Escape') return;
    this.toggleRoundPause();
  }

  private toggleRoundPause(): void {
    if (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING || this.phase === GamePhase.EXPLORE) {
      this.manualPausePhase = this.phase;
      this.releaseNetworkInput();
      this.phase = GamePhase.PAUSED;
      this.sound.setAmbianceIntensity('calm');
      this.pushHud();
    } else if (this.phase === GamePhase.PAUSED) {
      this.resumeExistingRound();
    }
  }

  /** All pause UI, including Escape, uses the same existing-round policy. */
  private resumeExistingRound(): void {
    if (this.phase !== GamePhase.PAUSED) return;
    if (this.resumeManualPractice()) { this.manualPausePhase = null; return; }
    if (this.mode === 'server_arena' && this.authClient.getSnapshot().selfTeam === 'spectator') {
      this.phase = GamePhase.PLAYING;
      this.manualPausePhase = null;
      this.pushHud();
      return;
    }
    const resumePhase = this.cameraPausePhase ?? this.manualPausePhase ?? GamePhase.PLAYING;
    const resume = () => {
      this.phase = resumePhase;
      this.cameraPausePhase = null;
      this.manualPausePhase = null;
      this.sound.setAmbianceIntensity(resumePhase === GamePhase.PLAYING
        ? (this.arenaId === ArenaId.DARK_ARENA && this.ai.getPhase() === 2 ? 'boss' : 'combat') : 'calm');
      this.pushHud();
    };
    const offline = this.mode !== 'online' && this.mode !== 'server_arena';
    if (offline && this.cameraStatus === 'active' && !this.landscapeGate?.needsLandscape && !this.landscapeGate?.visible) {
      this.pendingCameraAction = null;
      this.webcamProvider?.clear();
      resume();
    } else this.requestCameraThen(resume, offline || this.authClient.getSnapshot().anonymous===true);
  }

  private releaseNetworkInput(clearAcceptedChi=true): void {
    if(clearAcceptedChi)this.pendingChiUntil=0;
    this.practiceInput.clear();
    this.webcamProvider?.clear();
    this.bufferedMove = MoveType.NONE;
    this.bufferedTimer = 0;
    this.playerHeldBlock = false;
    this.playerHeldStrongGuard = false;
    if (this.mode === 'server_arena' && this.authClient?.isConnected) {
      this.authClient.sendInput({
        moveX: 0,
        moveZ: 0,
        action: MoveType.NONE,
        pressed: false,
        blocking: false,
        strongGuard: false,
      });
      this.prevSrvMoveX = 0;
      this.prevSrvMoveZ = 0;
      this.prevSrvGuard = false;
      this.prevSrvStrongGuard = false;
    } else if (this.mode === 'online' && this.net?.isConnected) {
      this.net.send({
        type: 'pose',
        position: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
        rotation: this.playerRig.root.rotation.y,
        blocking: false,
        strongGuard: false,
      });
    }
  }

  private handleBlur(): void {
    this.releaseNetworkInput();
    this.enemyHeldBlock = false;
    this.enemyHeldStrongGuard = false;
  }

  private playTutorialPreview(move: MoveType): void {
    this.tutPreviewMove = move;
    this.tutPreviewTimer = 0;
    this.tutPreviewDuration =
      move === MoveType.SPECIAL
        ? 0.72
        : move === MoveType.BLOCK || move === MoveType.STRONG_GUARD
          ? 0.65
          : 0.42;
    const style = STYLES[this.styleId];
    if (move === MoveType.SPECIAL) {
      this.sound.playSpecial();
      this.particles.spawnRing(
        this._scratchA.copy(this.playerPos).setY(1.2),
        style.auraColor,
        4.6,
      );
      this.particles.spawnBurst(this._scratchA, style.auraColor, 18, 4.4, 1.1);
    } else if (move === MoveType.BLOCK || move === MoveType.STRONG_GUARD) {
      this.sound.playBlock(move === MoveType.STRONG_GUARD);
      this.particles.spawnRing(
        this._scratchA.copy(this.playerPos).setY(1.25),
        move === MoveType.STRONG_GUARD ? 0xf7dc9b : 0x5fb8ff,
        2.6,
      );
    } else {
      this.sound.playWhoosh(
        move === MoveType.LEFT_PUNCH ? 1.12 : 0.94,
        move === MoveType.LEFT_PUNCH ? -0.32 : 0.32,
      );
      this.particles.spawnBurst(
        this._scratchA.copy(this.playerPos).setY(1.3).add(new THREE.Vector3(0, 0, -0.55)),
        move === MoveType.LEFT_PUNCH ? 0x5fb8ff : 0xffbe55,
        10,
        3.4,
        0.85,
      );
    }
  }



  private markTraining(key: keyof TrainingChecklist): void {
    if (this.phase === GamePhase.TRAINING && !this.training[key]) {
      this.training[key] = true;
      this.pushHud();
    }
  }

  private startDailyTrial(): void {
    if(this.landscapeGate && !this.landscapeGate.require(()=>this.startDailyTrial()))return;
    const plan = buildDailyTrialPlan(getLocalDateKey());
    this.mode = 'daily';
    this.dailyPlan = plan;
    this.dailyStageIdx = 0;
    this.dailyStepIdx = 0;
    this.dailyMistakeTimer = 0;
    const firstStage = plan.stages[0];
    this.dailyTimeLeft = firstStage.timeLimit;
    this.dailyMinTimeLeft = firstStage.timeLimit;
    if (this.arenaId !== plan.arenaId) {
      this.loadArena(plan.arenaId);
    }
    this.startMatch(GamePhase.PLAYING);
    this.roundTimer = this.dailyTimeLeft;
    this.prepareDailyChiForCurrentStep();
    this.triggerCallout(`DAILY TRIAL · STAGE 1`);
    this.pushHud();
  }

  private prepareDailyChiForCurrentStep(): void {
    if (this.mode !== 'daily' || !this.dailyPlan) return;
    const stage = this.dailyPlan.stages[this.dailyStageIdx];
    const expected = stage?.steps[this.dailyStepIdx];
    if (expected?.move === MoveType.SPECIAL && !canCastChi(this.playerChi,this.playerChiReserve)) {
      this.playerChi = MAX_CHI;
    }
  }

  private advanceDailyTrialStep(move: MoveType): void {
    if (this.mode !== 'daily' || this.phase !== GamePhase.PLAYING || !this.dailyPlan) return;
    if (move === MoveType.NONE) return;
    const stage = this.dailyPlan.stages[this.dailyStageIdx];
    if (!stage) return;
    const expected = stage.steps[this.dailyStepIdx];
    if (!expected) return;

    if (move === expected.move) {
      this.dailyStepIdx++;
      this.score += 150 + this.dailyStepIdx * 35;
      this.sound.playComboMultiplier(Math.min(8, this.dailyStepIdx + 2));
      this.particles.spawnBurst(
        this._scratchA.copy(this.playerPos).setY(1.35).add(new THREE.Vector3(0, 0, -0.45)),
        0x38d9a9,
        10,
        3.2,
        0.8,
      );

      if (this.dailyStepIdx >= stage.steps.length) {
        this.dailyMinTimeLeft = Math.min(this.dailyMinTimeLeft, this.dailyTimeLeft);
        this.score += Math.round(this.dailyTimeLeft * 120);
        if (this.dailyStageIdx < this.dailyPlan.stages.length - 1) {
          this.dailyStageIdx++;
          this.dailyStepIdx = 0;
          const nextStage = this.dailyPlan.stages[this.dailyStageIdx];
          this.dailyTimeLeft = nextStage.timeLimit;
          this.roundTimer = this.dailyTimeLeft;
          this.sound.playGong(true);
          this.particles.spawnRing(this._scratchA.copy(this.playerPos).setY(1.2), 0xf7dc9b, 4.8);
          this.triggerCallout(`STAGE ${this.dailyStageIdx + 1} · ${nextStage.title.toUpperCase()}!`);
          this.prepareDailyChiForCurrentStep();
        } else {
          this.finishMatch(true);
          return;
        }
      } else {
        this.prepareDailyChiForCurrentStep();
      }
      this.pushHud();
    } else {
      if (this.dailyStepIdx > 0) {
        this.sound.playComboBreak();
      }
      this.dailyStepIdx = 0;
      this.dailyMistakeTimer = 0.45;
      this.triggerCallout(`RESET! NEED ${stage.steps[0].short}`);
      this.prepareDailyChiForCurrentStep();
      this.pushHud();
    }
  }

  private queuePlayerAttack(move: MoveType): void {
    if (this.phase !== GamePhase.PLAYING && this.phase !== GamePhase.TRAINING) return;
    if (this.bossCutsceneTimer > 0 || this.localRoundCountdown > 0 || (this.mode === 'online' && !this.net.bout.canFight)) return;
    if (this.mode === 'online' && this.net.role === 'guest') {
      this.net.sendAction(move, this.playerPos, this.playerRig.root.rotation.y, true);
      this.executePlayerMove(move);
      return;
    }
    if (this.mode === 'daily') {
      this.prepareDailyChiForCurrentStep();
    }
    if (move === MoveType.SPECIAL && !canCastChi(this.playerChi,this.playerChiReserve)) {
      this.triggerCallout('CHARGE CHI FIRST');
      return;
    }
    // A fresh, deliberate spell gesture may arrive during a punch or hit
    // reaction. Keep only one short-lived request; do not burn Chi or latch
    // the gesture on a transient animation lockout.
    if(move===MoveType.SPECIAL&&(this.playerHitstunTimer>0||this.playerMove!==MoveType.NONE)){
      if(this.pendingChiUntil<=performance.now()){
        this.pendingChiUntil=performance.now()+1000;
        this.triggerCallout('CHI · CAST QUEUED');
      }
      return;
    }
    if(this.pendingChiUntil>performance.now()&&move!==MoveType.SPECIAL)return;
    if (this.playerHitstunTimer > 0) return;

    if (this.playerMove !== MoveType.NONE) {
      // Input buffer for crisp combos
      this.bufferedMove = move;
      // Keep the latest deliberate input through the final recovery window,
      // bounded to 400 ms; no unbounded backlog of camera strikes.
      this.bufferedTimer = Math.min(.4, Math.max(.22, this.playerMoveDuration - this.playerMoveTimer + .05));
      return;
    }

    if(move===MoveType.SPECIAL)this.pendingChiUntil=0;
    this.executePlayerMove(move);
  }

  private tryQueuedChi(nowMs:number):void {
    // The deadline is wall-clock based, not a slow simulation timer. An
    // accepted cast survives ordinary hand loss for this short window but
    // never survives a pause, new round, blur or orientation change.
    if(this.pendingChiUntil>0){
      if(nowMs>=this.pendingChiUntil||!canCastChi(this.playerChi,this.playerChiReserve)){
        if(nowMs>=this.pendingChiUntil&&canCastChi(this.playerChi,this.playerChiReserve))this.triggerCallout('CAST INTERRUPTED · RETRY');
        this.pendingChiUntil=0;
      }
      else if(this.playerHitstunTimer<=0&&this.playerMove===MoveType.NONE){
        this.pendingChiUntil=0;
        this.executePlayerMove(MoveType.SPECIAL);
      }
    }
  }

  private spendEnemyChi():boolean{
    const spent=spendChi(this.enemyChi,this.enemyChiReserve);if(!spent)return false;
    this.enemyChi=spent.chi;this.enemyChiReserve=spent.reserve;this.enemySpellDamage=spent.damage;
    return true;
  }

  private queueP2Attack(move: MoveType): void {
    if ((this.mode !== 'versus' && this.mode !== 'online') || this.phase !== GamePhase.PLAYING || this.localRoundCountdown > 0) return;
    if (move === MoveType.SPECIAL && !canCastChi(this.enemyChi,this.enemyChiReserve)) return;
    if (this.enemyHitstunTimer > 0 || this.enemyMove !== MoveType.NONE) return;

    const data = MOVE_DATA[move];
    this.enemyMove = move;
    this.enemyMoveTimer = 0;
    this.enemyMoveHitDone = false;
    this.enemyMoveIsFinisher = false;
    this.enemyMoveDuration = data.windup + data.active + data.recover;

    if (move === MoveType.DODGE_LEFT || move === MoveType.DODGE_RIGHT) {
      this.p2DodgeTimer = DODGE_DURATION_SEC;
      this.p2DodgeSide = move === MoveType.DODGE_LEFT ? 'left' : 'right';
      this.sound.playDodge(move === MoveType.DODGE_LEFT ? -0.35 : 0.35);
      return;
    }
    if (move === MoveType.LEFT_PUNCH || move === MoveType.RIGHT_PUNCH) {
      if (this.enemyFinisherReady && this.enemyLastPunches[1] !== move) {
        this.enemyMoveIsFinisher = true;
        this.enemyFinisherReady = false;
        this.enemyLastPunches = [];
      } else {
        this.enemyLastPunches = [...this.enemyLastPunches.slice(-1), move];
        this.enemyFinisherReady =
          this.enemyLastPunches.length === 2 &&
          this.enemyLastPunches[0] !== this.enemyLastPunches[1];
      }
    } else {
      this.enemyLastPunches = [];
      this.enemyFinisherReady = false;
    }
    if (move === MoveType.SPECIAL) {
      if(!this.spendEnemyChi())return;
      this.sound.playSpecial();
      this.camZoomBoost = Math.max(this.camZoomBoost, 6.5);
      this.particles.spawnRing(this._scratchA.copy(this.enemyPos).setY(1.2), 0xff6f4a, 5.2);
      this.enemyMoveHitDone=true;
      this.resolveEnemyAttack(move,false);
    } else {
      this.sound.playWhoosh(move === MoveType.LEFT_PUNCH ? 1.04 : 0.88, 0.25);
    }
  }

  private executePlayerMove(move: MoveType): void {
    if(move===MoveType.SPECIAL&&!canCastChi(this.playerChi,this.playerChiReserve)){this.triggerCallout('CHARGE CHI FIRST');return;}
    if (this.mode === 'online' && this.net.role === 'host' && this.net.isConnected) {
      this.net.sendAction(move, this.playerPos, this.playerRig.root.rotation.y, true);
    }
    const style = STYLES[this.styleId];
    const pack = GAME_PACKS[this.gamePack];
    const statBoost = this.getPlayerStatMultipliers();
    const data = MOVE_DATA[move];
    this.playerMove = move;
    this.playerMoveLastTickMs=performance.now();
    // A deliberately throttled renderer must show new combat immediately.
    // Do not wait up to 400ms to display the first punch or spell frame.
    this.forceNextCombatDraw=true;
    this.playerMoveTimer = 0;
    this.playerMoveHitDone = false;
    this.p1MoveIsFinisher = false;
    this.p1MoveBranch = 'none';
    this.playerMoveDuration =
      (data.windup + data.active + data.recover) /
      (style.speedMult * statBoost.spdMult * pack.speedMult);

    if (move === MoveType.DODGE_LEFT || move === MoveType.DODGE_RIGHT) {
      this.p1DodgeTimer = DODGE_DURATION_SEC;
      this.p1DodgeSide = move === MoveType.DODGE_LEFT ? 'left' : 'right';
      this.sound.playDodge(move === MoveType.DODGE_LEFT ? -0.35 : 0.35);
      this.advanceDailyTrialStep(move);
      return;
    }

    if (move === MoveType.LEFT_PUNCH) this.markTraining('leftPunch');
    if (move === MoveType.RIGHT_PUNCH) this.markTraining('rightPunch');
    if (move === MoveType.HEAVY_STRIKE) {
      this.markTraining('kick');
      if (this.gamePack === 'hand_combat') this.triggerCallout('KICK!');
    }

    if (
      this.p1FinisherReady &&
      (move === MoveType.LEFT_PUNCH ||
        move === MoveType.RIGHT_PUNCH ||
        move === MoveType.HEAVY_STRIKE)
    ) {
      this.p1MoveIsFinisher = true;
      this.p1MoveBranch =
        move === MoveType.LEFT_PUNCH
          ? 'tempest'
          : move === MoveType.RIGHT_PUNCH
            ? 'solar'
            : 'seismic';
      this.p1FinisherReady = false;
      this.p1ChainStage = 0;
      this.p1FinisherWindowTimer = 0;
      if (move === MoveType.HEAVY_STRIKE) {
        this.playerMoveDuration *= 0.88;
      }
    }

    if (move === MoveType.SPECIAL) {
      const spent=spendChi(this.playerChi,this.playerChiReserve);
      if(!spent)return;
      this.playerChi=spent.chi;this.playerChiReserve=spent.reserve;this.playerSpellDamage=spent.damage;
      this.pendingChiUntil=0;
      this.bufferedMove=MoveType.NONE;this.bufferedTimer=0;
      this.playerRig.setChiAura(chiAuraRatio(this.playerChi,this.playerChiReserve));
      this.trackedTips?.setCharge(spent.reserve);
      for(const side of ['left','right'] as const){
        this.particles.spawnBurst(this.playerRig.getGloveWorldPosition(side,new THREE.Vector3()),0xb8ecff,18,3.1,.66);
      }
      this.markTraining('special');
      this.sound.playSpecial();
      this.camZoomBoost = Math.max(this.camZoomBoost, 7.5);
      this.triggerCallout(`${pack.specialName.toUpperCase()}!`);
      this.particles.spawnRing(
        this._scratchA.copy(this.playerPos).setY(1.2),
        pack.accentHex || style.auraColor,
        5.5,
      );
      if (pack.slamShockwave) {
        this.particles.spawnRing(
          this._scratchA.copy(this.playerPos).setY(0.06),
          pack.accentHex || 0xff6e4a,
          6.8,
          false,
          0.48,
        );
      }
      this.replayRecorder.pushEvent({
        kind: 'special',
        x: this.playerPos.x,
        y: 1.2,
        z: this.playerPos.z,
        text: `${pack.specialName.toUpperCase()}!`,
        color: pack.accentHex || style.auraColor,
        callout: `${pack.specialName.toUpperCase()}!`,
      });
      // Debit and launch atomically, rather than waiting on a windup that
      // can be interrupted by an opponent or a slow draw. Keep out-of-range
      // feedback visible after the cast's normal callout.
      this.playerMoveHitDone=true;
      this.resolvePlayerHit();
    } else {
      this.sound.playWhoosh(
        move === MoveType.HEAVY_STRIKE ? 0.72 : move === MoveType.LEFT_PUNCH ? 1.12 : 0.94,
        move === MoveType.LEFT_PUNCH ? -0.3 : move === MoveType.RIGHT_PUNCH ? 0.3 : 0,
      );
    }

    // Pack signature strike movement & visual trails on swing
    if (pack.slashArc && move !== MoveType.BLOCK && move !== MoveType.STRONG_GUARD) {
      const forward = this._scratchA.subVectors(this.enemyPos, this.playerPos).setY(0).normalize();
      const slashOrigin = this._scratchB
        .copy(this.playerPos)
        .addScaledVector(forward, 0.55)
        .setY(1.26);
      const tilt =
        move === MoveType.LEFT_PUNCH
          ? 0.55
          : move === MoveType.RIGHT_PUNCH
            ? -0.55
            : move === MoveType.SPECIAL
              ? 0.08
              : -0.92;
      const sweepDir = move === MoveType.LEFT_PUNCH ? 1 : -1;
      this.packVfx.spawnSlashArc(
        slashOrigin,
        this.playerRig.root.rotation.y,
        tilt,
        move === MoveType.SPECIAL ? 0xfff0b3 : pack.accentHex,
        move === MoveType.SPECIAL ? 1.35 : move === MoveType.HEAVY_STRIKE ? 1.15 : 0.92,
        sweepDir,
      );
    }
    if (this.gamePack === 'wrestling_brawl' && (move === MoveType.HEAVY_STRIKE || move === MoveType.SPECIAL)) {
      const stepDir = this._scratchA.subVectors(this.enemyPos, this.playerPos).setY(0);
      const d = stepDir.length();
      if (d > RING_FIGHT_DISTANCE_MIN + 0.15) {
        stepDir.divideScalar(d);
        this.playerPos.addScaledVector(stepDir, Math.min(0.45, d - RING_FIGHT_DISTANCE_MIN));
      }
    }

    if (this.mode === 'solo') this.ai.recordPlayerMove(move);
    this.advanceDailyTrialStep(move);
    this.recordCustomAbilityInput(move);
  }

  private recordCustomAbilityInput(move: MoveType): void {
    if (this.mode === 'daily' || this.mode === 'server_arena') return;
    if (this.phase !== GamePhase.PLAYING && this.phase !== GamePhase.TRAINING) return;
    if (move === MoveType.NONE || move === MoveType.SPECIAL) return;

    const now = this.simTime;
    this.customSeqHistory = this.customSeqHistory
      .filter((entry) => now - entry.time <= 2.6)
      .slice(-5);
    this.customSeqHistory.push({ move, time: now });
    this.customSeqTimeoutTimer = 2.6;

    const enabledAbilities = this.save.customAbilities.filter((a) => a.enabled);
    if (enabledAbilities.length === 0) {
      this.customProgressSnap = null;
      return;
    }

    const recent = this.customSeqHistory.map((e) => e.move);
    for (const ability of enabledAbilities) {
      const seq = ability.sequence;
      if (recent.length >= seq.length) {
        let matchedFull = true;
        for (let i = 0; i < seq.length; i++) {
          if (recent[recent.length - seq.length + i] !== seq[i]) {
            matchedFull = false;
            break;
          }
        }
        if (matchedFull) {
          this.customSeqHistory = [];
          this.customProgressSnap = null;
          this.triggerCustomAbility(ability);
          return;
        }
      }
    }

    // Track best partial prefix match for subtle HUD indicator
    let bestMatch: { name: string; matched: number; total: number; colorHex: number } | null = null;
    for (const ability of enabledAbilities) {
      const seq = ability.sequence;
      const maxK = Math.min(seq.length - 1, recent.length);
      for (let k = maxK; k >= 1; k--) {
        let ok = true;
        for (let i = 0; i < k; i++) {
          if (recent[recent.length - k + i] !== seq[i]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          if (!bestMatch || k > bestMatch.matched) {
            bestMatch = {
              name: ability.name,
              matched: k,
              total: seq.length,
              colorHex: ability.colorHex,
            };
          }
          break;
        }
      }
    }
    this.customProgressSnap = bestMatch;
  }

  private triggerCustomAbility(ability: CustomAbilityDef): void {
    this.sound.playCustomAbility();
    this.camZoomBoost = Math.max(this.camZoomBoost, 7.2);
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.2);
    this.triggerCallout(`${ability.name.toUpperCase()}!`);
    const origin = this._scratchA.copy(this.playerPos).setY(1.2);
    this.particles.spawnRing(origin, ability.colorHex, 5.6);
    this.particles.spawnBurst(origin, ability.colorHex, 24, 5.2, 1.2);
    this.replayRecorder.pushEvent({
      kind: 'special',
      x: this.playerPos.x,
      y: 1.2,
      z: this.playerPos.z,
      text: ability.name.toUpperCase(),
      color: ability.colorHex,
      callout: `${ability.name.toUpperCase()}!`,
    });

    if (ability.archetype === 'arcane_volley') {
      const handOrigin = this.playerRig.getGloveWorldPosition('right', new THREE.Vector3());
      const speeds = [9.2, 11.2, 13.4];
      speeds.forEach((spd, idx) => {
        const launchPos = handOrigin.clone().add(new THREE.Vector3((idx - 1) * 0.28, idx * 0.12, 0));
        this.packVfx.launchProjectile({
          owner: 'p1',
          origin: launchPos,
          speed: spd,
          colorHex: ability.colorHex,
          spell: MoveType.SPECIAL, dark: this.arenaId === ArenaId.DARK_ARENA,
          scale: 1.05,
          onImpact: (hitPos) => {
            this.applyDirectSpecialHit(10, ability.name, ability.colorHex, hitPos, false);
          },
        });
      });
      return;
    }

    if (ability.archetype === 'meteor_slam') {
      const groundPos = this._scratchB.copy(this.enemyPos).setY(0.06);
      this.particles.spawnRing(groundPos, ability.colorHex, 6.5, false, 0.48);
      this.applyDirectSpecialHit(24, ability.name, ability.colorHex, this.enemyPos.clone().setY(1.25), false);
      return;
    }

    if (ability.archetype === 'chi_vampire') {
      this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + 16);
      this.playerChi = chargeChi(this.playerChi,this.playerChiReserve,22);
      this.spawnWorldPopup(
        this._scratchB.copy(this.playerPos).setY(1.65),
        '+16 HP',
        'parry',
        '+22 CHI',
      );
      this.applyDirectSpecialHit(17, ability.name, ability.colorHex, this.enemyPos.clone().setY(1.25), false);
      return;
    }

    // armor_shatter
    this.enemyGuard = 0;
    this.enemyCounterVulnTimer = 1.35;
    this.enemyHitstunTimer = 0.85;
    this.enemyAnimState = 'guard_break';
    if (this.mode === 'solo' || this.mode === 'arcade') this.ai.forceHitstun(0.9);
    this.sound.playGuardBreak();
    this.applyDirectSpecialHit(18, ability.name, ability.colorHex, this.enemyPos.clone().setY(1.25), true);
  }

  private cinematicImpact(event: ImpactEvent, pos: THREE.Vector3, color?: number,
    pack: GamePackId = this.gamePack, spell?: unknown): void {
    this.particles.spawnCinematicImpact(event, pos, pack, this.arenaId === ArenaId.DARK_ARENA, color, spell);
  }

  private applyDirectSpecialHit(
    rawDamage: number,
    label: string,
    colorHex: number,
    impactPos: THREE.Vector3,
    isBreak: boolean,
  ): void {
    const statBoost = this.getPlayerStatMultipliers();
    const dmg = Math.round(rawDamage * statBoost.dmgMult);
    if (this.phase === GamePhase.TRAINING || this.mode === 'daily') {
      this.enemyHp = Math.max(20, this.enemyHp - dmg);
      if (this.enemyHp <= 25) this.enemyHp = this.enemyMaxHp;
    } else {
      this.enemyHp = Math.max(0, this.enemyHp - dmg);
    }
    this.hitsLanded++;
    this.comboCount++;
    this.comboTimer = COMBO_WINDOW_SEC;
    this.score += Math.round(dmg * (12 + this.comboCount * 4));
    this.enemyRig.triggerHitFlash(1.0);
    this.p2HitFlashed = true;
    this.enemyHitstunTimer = Math.max(this.enemyHitstunTimer, 0.28);
    if (!isBreak) {
      this.enemyAnimState = 'hit';
      if (this.mode === 'solo' || this.mode === 'arcade') this.ai.forceHitstun(0.32);
    }
    this.sound.playPackStrike(this.gamePack, 'heavy', this.comboCount, 0);
    this.cinematicImpact(isBreak ? 'break' : 'finisher', impactPos, colorHex);
    this.particles.spawnBurst(impactPos, colorHex, 20, 4.8, 1.15);
    this.particles.spawnRing(impactPos, colorHex, 3.8);
    this.spawnWorldPopup(impactPos, `-${dmg}`, isBreak ? 'break' : 'finisher', label);
    this.replayRecorder.pushEvent({
      kind: isBreak ? 'break' : 'finisher',
      x: impactPos.x,
      y: impactPos.y,
      z: impactPos.z,
      text: `-${dmg}`,
      sub: label,
      color: colorHex,
    });
    if (this.phase === GamePhase.PLAYING && this.mode !== 'daily' && this.enemyHp <= 0) {
      this.finishRound('p1');
    }
  }

  private resolvePlayerHit(): void {
    if (this.mode === 'online' && this.net.role === 'guest') return;
    const move = this.playerMove;
    const isFinisher = this.p1MoveIsFinisher;
    const branch = this.p1MoveBranch;
    const data = MOVE_DATA[move];
    const pack = GAME_PACKS[this.gamePack];

    const inRange=canLocalStrikeConnect(
      this.playerPos.x,this.playerPos.z,yawFromForward(this.playerRig.root.getWorldDirection(this._scratchB)),
      this.enemyPos.x,this.enemyPos.z,data.range*pack.rangeMult+.35,
      move===MoveType.SPECIAL,
    );
    if(move===MoveType.SPECIAL){
      const dark=this.arenaId===ArenaId.DARK_ARENA;
      const forward=this.playerRig.root.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      const left=this.playerRig.getGloveWorldPosition('left',new THREE.Vector3()).addScaledVector(forward,.22);
      const right=this.playerRig.getGloveWorldPosition('right',new THREE.Vector3()).addScaledVector(forward,.22);
      const missTarget=inRange?undefined:this.playerPos.clone().setY(1.24).addScaledVector(forward,data.range*pack.rangeMult);
      const damage=this.playerSpellDamage;
      this.packVfx.launchTwinChi('p1',left,right,dark,hitPos=>{
        if(inRange)this.resolvePlayerStrikeImpact(move,isFinisher,hitPos,branch,damage);
      },missTarget);
      this.forceNextCombatDraw=true;
      if(!inRange)this.triggerCallout('MAGIC · OUT OF RANGE');
      return;
    }
    if(!inRange){
      if(this.phase===GamePhase.TRAINING)this.triggerCallout('OUT OF RANGE · MOVE CLOSER');
      return;
    }
    if (usesSpellProjectile(move,pack.projectileMode)) {
      const dark=this.arenaId===ArenaId.DARK_ARENA;
      this.packVfx.launchProjectile({
        owner:'p1',origin:this.playerRig.getGloveWorldPosition(move===MoveType.LEFT_PUNCH?'left':'right',new THREE.Vector3()),
        speed:move===MoveType.HEAVY_STRIKE?9.2:11,spell:move,dark,colorHex:spellColor(move,dark),
        scale:move===MoveType.HEAVY_STRIKE?1.2:.95,
        onImpact:hitPos=>this.resolvePlayerStrikeImpact(move,isFinisher,hitPos,branch),
      });
      return;
    }

    this.resolvePlayerStrikeImpact(move, isFinisher, undefined, branch);
  }

  private resolvePlayerStrikeImpact(
    strikeMove: MoveType,
    isFinisher: boolean,
    impactOverride?: THREE.Vector3,
    branch: FinisherBranchId = 'none',
    spellDamage?:ChiDamage,
  ): void {
    if (strikeMove === MoveType.NONE || (this.phase !== GamePhase.PLAYING && this.phase !== GamePhase.TRAINING)) return;
    const data = MOVE_DATA[strikeMove];
    const pack = GAME_PACKS[this.gamePack];
    const spell = impactOverride && usesSpellProjectile(strikeMove,pack.projectileMode) ? strikeMove : undefined;
    const style = STYLES[this.styleId];
    const impactPos = impactOverride
      ? this._scratchA.copy(impactOverride)
      : this._scratchA.copy(this.enemyPos).lerp(this.playerPos, 0.32).setY(1.28);

    // P2 dodge slip invulnerability
    if (this.mode === 'versus' && this.p2DodgeTimer > 0) {
      this.enemyChi = chargeChi(this.enemyChi,this.enemyChiReserve,14);
      this.p1CounterVulnTimer = 0.75;
      this.sound.playDodge(0.3);
      this.spawnWorldPopup(impactPos, 'SLIP!', 'slip', '+14 CHI');
      this.replayRecorder.pushEvent({
        spell,
        kind: 'slip',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: 'SLIP!',
        sub: '+14 CHI',
        pan: 0.3,
      });
      return;
    }

    const enemyBlocking =
      this.mode === 'versus' ? this.enemyHeldBlock || this.enemyHeldStrongGuard : this.ai.isBlocking();
    const isStrongBlock =
      this.mode === 'versus' ? this.enemyHeldStrongGuard : this.ai.getDefenseReduction() > 0.7;
    const guardBroken =
      enemyBlocking &&
      (strikeMove===MoveType.SPECIAL || (isFinisher && branch === 'seismic') || ((!!data.guardBreak || isFinisher) && !isStrongBlock));
    if(guardBroken&&strikeMove===MoveType.SPECIAL){this.enemyGuard=0;this.enemyHeldBlock=false;this.enemyHeldStrongGuard=false;}

    // P2 timed parry window
    if (this.mode === 'versus' && enemyBlocking && this.p2ParryTimer > 0 && strikeMove !== MoveType.SPECIAL) {
      this.p2ParryTimer = 0;
      this.p2ParryAnimTimer = 0.32;
      this.enemyChi = chargeChi(this.enemyChi,this.enemyChiReserve,22);
      this.p1CounterVulnTimer = 0.85;
      this.playerHitstunTimer = 0.45;
      this.playerMove = MoveType.NONE;
      this.sound.playParry(0.25);
      this.camZoomBoost = Math.max(this.camZoomBoost, 5.2);
      this.cinematicImpact('parry', impactPos);
      this.particles.spawnBurst(impactPos, 0xfff0b3, 18, 4.4, 1.0);
      this.particles.spawnRing(impactPos, 0xfff0b3, 3.4);
      this.spawnWorldPopup(impactPos, 'PARRY!', 'parry', 'COUNTER!');
      this.replayRecorder.pushEvent({
        spell,
        kind: 'parry',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: 'PARRY!',
        sub: 'COUNTER!',
        color: 0xfff0b3,
        pan: 0.25,
      });
      return;
    }

    if (enemyBlocking && !guardBroken) {
      if (!isFinisher) {
        this.p1ChainStage = 0;
        this.p1FinisherReady = false;
        this.p1FinisherWindowTimer = 0;
      }
      const red = this.mode === 'versus' ? (isStrongBlock ? 0.86 : 0.7) : this.ai.getDefenseReduction();
      const chip = Math.max(1, Math.round((spellDamage??data.damage) * (1 - red) * 0.6));
      this.enemyGuard = Math.min(MAX_GUARD, this.enemyGuard + (strikeMove === MoveType.HEAVY_STRIKE ? 34 : 16));
      if (this.enemyGuard >= MAX_GUARD) {
        this.enemyGuard = 0;
        this.enemyHitstunTimer = 0.72;
        this.enemyCounterVulnTimer = 1.05;
        this.enemyAnimState = 'guard_break';
        if (this.mode === 'solo' || this.mode === 'arcade') this.ai.forceHitstun(0.9);
        this.sound.playGuardBreak();
        this.camZoomBoost = Math.max(this.camZoomBoost, 6.2);
        this.cinematicImpact('break', impactPos, undefined, this.gamePack, spell);
        this.particles.spawnBurst(impactPos, 0xff8f3a, 24, 5.2, 1.2);
        this.particles.spawnRing(impactPos, 0xff8f3a, 4.2);
        this.spawnWorldPopup(impactPos, 'CRUSH!', 'break', 'GUARD CRUSH');
        this.triggerCallout('GUARD CRUSH!');
        this.replayRecorder.pushEvent({
        spell,
          kind: 'break',
          x: impactPos.x,
          y: impactPos.y,
          z: impactPos.z,
          text: 'CRUSH!',
          sub: 'GUARD CRUSH',
          color: 0xff8f3a,
          callout: 'GUARD CRUSH!',
        });
        return;
      }
      this.enemyHp = Math.max(this.phase === GamePhase.TRAINING ? 10 : 0, this.enemyHp - chip);
      if(strikeMove!==MoveType.SPECIAL)this.playerChi = chargeChi(this.playerChi,this.playerChiReserve,5 * style.chiGainMult);
      const blockPan =
        strikeMove === MoveType.LEFT_PUNCH
          ? -0.25
          : strikeMove === MoveType.RIGHT_PUNCH
            ? 0.25
            : 0;
      this.sound.playBlock(isStrongBlock, blockPan);
      this.cinematicImpact('block', impactPos);
      this.particles.spawnBurst(impactPos, 0x70d0ff, 12, 3.4, 0.85);
      this.particles.spawnRing(impactPos, 0x70d0ff, 2.2);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.06);
      this.spawnWorldPopup(impactPos, `-${chip}`, 'block', 'BLOCKED');
      this.triggerCallout('BLOCKED');
      this.replayRecorder.pushEvent({
        spell,
        kind: 'block',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: `-${chip}`,
        sub: 'BLOCKED',
        color: 0x70d0ff,
        pan: blockPan,
      });
      return;
    }

    this.markTraining('hit');
    const statBoost = this.getPlayerStatMultipliers();
    let dmg = spellDamage??data.damage * style.damageMult * statBoost.dmgMult * pack.damageMult;
    const isCrit = this.enemyCounterVulnTimer > 0;
    const activeBranch: FinisherBranchId = isFinisher ? (branch !== 'none' ? branch : 'solar') : 'none';
    const branchLabel =
      activeBranch === 'tempest'
        ? 'TEMPEST VORTEX'
        : activeBranch === 'seismic'
          ? 'SEISMIC BREAKER'
          : activeBranch === 'solar'
            ? 'SOLAR OVERHAND'
            : style.finisherName;
    const branchColor =
      activeBranch === 'tempest'
        ? 0x3ef2ff
        : activeBranch === 'seismic'
          ? 0xffa83b
          : activeBranch === 'solar'
            ? 0xffdf70
            : pack.accentHex || style.auraColor;

    if (isFinisher) {
      if (activeBranch === 'tempest') {
        dmg *= 1.65;
        this.playerChi = chargeChi(this.playerChi,this.playerChiReserve,26);
        this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + 8);
        this.spawnWorldPopup(
          this._scratchB.copy(this.playerPos).setY(1.75),
          '+8 HP',
          'parry',
          '+26 CHI',
        );
      } else if (activeBranch === 'seismic') {
        dmg *= 1.75;
        this.enemyGuard = 0;
        this.enemyCounterVulnTimer = Math.max(this.enemyCounterVulnTimer, 0.95);
      } else {
        dmg *= 1.9;
      }
    } else {
      // Advance successful Jab -> Cross -> Jab chain on clean landed hits
      if (this.p1ChainStage === 0 && strikeMove === MoveType.LEFT_PUNCH) {
        this.p1ChainStage = 1;
      } else if (this.p1ChainStage === 1 && strikeMove === MoveType.RIGHT_PUNCH) {
        this.p1ChainStage = 2;
      } else if (this.p1ChainStage === 2 && strikeMove === MoveType.LEFT_PUNCH) {
        this.p1ChainStage = 3;
        this.p1FinisherReady = true;
        this.p1FinisherWindowTimer = 2.6;
        this.sound.playComboMultiplier(5);
        this.triggerCallout('JAB·CROSS·JAB! CHOOSE FINISHER!');
      } else if (strikeMove === MoveType.LEFT_PUNCH) {
        this.p1ChainStage = 1;
      } else if (this.p1ChainStage < 3) {
        this.p1ChainStage = 0;
      }
    }

    if (isCrit) {
      if(!spellDamage)dmg *= 1.35;
      this.enemyCounterVulnTimer = 0;
    }
    if (guardBroken || (isFinisher && activeBranch === 'seismic')) {
      if (guardBroken&&!spellDamage) dmg *= 1.18;
      this.sound.playGuardBreak();
      this.triggerCallout(isFinisher ? `${branchLabel}! CRUSH!` : 'GUARD BREAK!');
      this.enemyAnimState = 'guard_break';
      this.enemyHitstunTimer = activeBranch === 'seismic' ? 0.72 : 0.55;
      this.camZoomBoost = Math.max(this.camZoomBoost, activeBranch === 'seismic' ? 6.6 : 5.5);
      if (this.mode === 'solo' || this.mode === 'arcade') {
        this.ai.forceHitstun(activeBranch === 'seismic' ? 0.75 : 0.7);
      }
      this.spawnWorldPopup(
        impactPos,
        `-${Math.round(dmg)}`,
        'break',
        isFinisher ? branchLabel : 'GUARD BREAK!',
      );
    } else if (isFinisher) {
      this.enemyAnimState = 'hit';
      this.enemyHitstunTimer = 0.45;
      this.camZoomBoost = Math.max(this.camZoomBoost, 6.4);
      if (this.mode === 'solo' || this.mode === 'arcade') this.ai.forceHitstun(0.5);
      this.spawnWorldPopup(impactPos, `-${Math.round(dmg)}`, 'finisher', branchLabel);
      this.triggerCallout(`${branchLabel}!`);
    } else {
      this.enemyAnimState = 'hit';
      this.enemyHitstunTimer = 0.24;
      if (this.mode === 'solo') this.ai.forceHitstun(0.32);
      this.spawnWorldPopup(
        impactPos,
        `-${Math.round(dmg)}`,
        isCrit || strikeMove === MoveType.SPECIAL || strikeMove === MoveType.HEAVY_STRIKE ? 'crit' : 'hit',
        isCrit ? 'COUNTER CRIT!' : spell ? SPELL_APPEARANCE[spell].name : undefined,
      );
    }

    const roundDmg = Math.round(dmg);
    if (this.phase === GamePhase.TRAINING || this.mode === 'daily') {
      this.enemyHp = Math.max(20, this.enemyHp - roundDmg);
      if (this.enemyHp <= 25) this.enemyHp = this.enemyMaxHp;
    } else {
      this.enemyHp = Math.max(0, this.enemyHp - roundDmg);
    }

    this.hitsLanded++;
    this.comboCount++;
    this.comboTimer = COMBO_WINDOW_SEC;
    this.score += Math.round(roundDmg * (10 + this.comboCount * 4));
    const chiBeforeHit=this.playerChi;
    this.playerChi = chargeChi(this.playerChi,this.playerChiReserve,data.chiGain * style.chiGainMult * statBoost.chiMult * pack.chiGainMult);

    this.trackedTips?.setCharge(canCastChi(this.playerChi,this.playerChiReserve));
    if(this.phase===GamePhase.TRAINING&&this.playerChi>chiBeforeHit){
      this.triggerCallout(canCastChi(this.playerChi,this.playerChiReserve)?'CHI FULL · MAGIC READY':`HIT · +${Math.round(this.playerChi-chiBeforeHit)} CHI`);
    }
    this.hitstopTimer = isFinisher ? 0.075 : data.hitstop;
    this.shakeIntensity = Math.max(
      this.shakeIntensity,
      (isFinisher ? 0.45 : data.shake * 2.1) * (pack.slamShockwave ? 1.4 : 1.1),
    );
    this.enemyRig.triggerHitFlash(1.0);
    this.p2HitFlashed = true;
    const hitKind: ReplayEvent['kind'] = guardBroken
      ? 'break'
      : isFinisher
        ? 'finisher'
        : isCrit || strikeMove === MoveType.SPECIAL || strikeMove === MoveType.HEAVY_STRIKE
          ? 'crit'
          : 'hit';
    this.replayRecorder.pushEvent({
        spell,
      kind: hitKind,
      x: impactPos.x,
      y: impactPos.y,
      z: impactPos.z,
      text: `-${roundDmg}`,
      sub: isFinisher ? branchLabel : guardBroken ? 'GUARD BREAK!' : isCrit ? 'COUNTER CRIT!' : spell ? SPELL_APPEARANCE[spell].name : undefined,
      color: isFinisher ? branchColor : spell ? spellColor(spell, this.arenaId === ArenaId.DARK_ARENA) : strikeMove === MoveType.SPECIAL ? (pack.accentHex || style.auraColor) : pack.accentHex,
      callout: isFinisher ? `${branchLabel}!` : guardBroken ? 'GUARD BREAK!' : undefined,
    });
    if (isFinisher) {
      this.sound.playFinisherBranch(activeBranch, 0);
      this.particles.spawnBranchShockwave(activeBranch, impactPos, this.enemyPos);
    } else {
      const hitVariant =
        strikeMove === MoveType.SPECIAL || guardBroken || strikeMove === MoveType.HEAVY_STRIKE
          ? 'heavy'
          : strikeMove === MoveType.RIGHT_PUNCH
            ? 'right'
            : 'light';
      const strikePan =
        strikeMove === MoveType.LEFT_PUNCH
          ? -0.3
          : strikeMove === MoveType.RIGHT_PUNCH
            ? 0.3
            : 0;
      this.sound.playPackStrike(this.gamePack, hitVariant, this.comboCount, strikePan);
    }
    if (strikeMove === MoveType.HEAVY_STRIKE || strikeMove === MoveType.SPECIAL) {
      this.camZoomBoost = Math.max(this.camZoomBoost, strikeMove === MoveType.SPECIAL ? 7.5 : 4.8);
    }

    const burstColor =
      isFinisher
        ? branchColor
        : spell ? spellColor(spell, this.arenaId === ArenaId.DARK_ARENA)
        : this.gamePack !== 'hand_combat'
          ? pack.accentHex
          : strikeMove === MoveType.SPECIAL
            ? style.auraColor
            : 0xffbe55;
    this.cinematicImpact(hitKind, impactPos, burstColor, this.gamePack, spell);
    if (!isFinisher) {
      this.particles.spawnBurst(
        impactPos,
        burstColor,
        strikeMove === MoveType.SPECIAL ? 28 : 16,
        strikeMove === MoveType.SPECIAL ? 5.8 : 4.2,
        strikeMove === MoveType.SPECIAL ? 1.35 : 0.95,
      );
      if (pack.slamShockwave && (strikeMove === MoveType.HEAVY_STRIKE || strikeMove === MoveType.SPECIAL)) {
        this.particles.spawnRing(
          this._scratchB.copy(this.enemyPos).setY(0.06),
          pack.accentHex,
          5.8,
          false,
          0.44,
        );
      }
      if (strikeMove === MoveType.SPECIAL || guardBroken || this.comboCount >= 3 || pack.projectileMode) {
        this.particles.spawnRing(
          impactPos,
          this.comboCount >= 8 ? 0xffffff : pack.accentHex,
          this.comboCount >= 5 ? 4.8 : 3.6,
        );
      }
    }

    if (this.comboCount >= 3 && !isFinisher && !(this.p1ChainStage === 3 && this.p1FinisherReady)) {
      const prefix =
        this.comboCount >= 8
          ? 'UNSTOPPABLE! '
          : this.comboCount >= 5
            ? 'BLITZ! '
            : '';
      this.triggerCallout(`${prefix}${this.comboCount} HIT COMBO!`);
    }

    // Subtle knockback impulse
    const pushDir = this._scratchB.subVectors(this.enemyPos, this.playerPos).setY(0);
    if (pushDir.lengthSq() > 0.0001) {
      pushDir.normalize();
    } else {
      pushDir.set(0, 0, -1);
    }
    const pushDist = isFinisher
      ? activeBranch === 'solar'
        ? 0.85
        : activeBranch === 'seismic'
          ? 0.68
          : 0.48
      : strikeMove === MoveType.SPECIAL
        ? 0.55
        : 0.22;
    // A stationary camera-practice dummy must not permanently drift out of
    // punch range after one cast or kick. Live matches retain real knockback.
    if(!(STATIC_BETA && this.phase===GamePhase.TRAINING && !this.manualPractice))this.enemyPos.addScaledVector(pushDir, pushDist);

    if (this.phase === GamePhase.PLAYING && this.mode !== 'daily' && this.enemyHp <= 0) {
      this.finishRound('p1');
    }
  }

  private resolveEnemyAttack(move: MoveType, isP2Finisher = false, spellImpact?: THREE.Vector3,spellDamage?:ChiDamage): void {
    if (this.mode === 'online' && this.net.role === 'guest') return;
    if (this.phase !== GamePhase.PLAYING && this.phase !== GamePhase.TRAINING) return;
    const dist = this.playerPos.distanceTo(this.enemyPos);
    const data = MOVE_DATA[move];
    const pack = GAME_PACKS[this.gamePack];
    if (!spellImpact && usesSpellProjectile(move,pack.projectileMode)) {
      if (move!==MoveType.SPECIAL&&dist > data.range * pack.rangeMult + .4) return;
      const origin=this.enemyRig.getGloveWorldPosition(move===MoveType.LEFT_PUNCH?'left':'right',new THREE.Vector3());
      const dark=this.arenaId===ArenaId.DARK_ARENA;
      if(move===MoveType.SPECIAL){
        const damage=this.enemySpellDamage;
        const inRange=dist<=data.range*pack.rangeMult+.35;
        const direction=this.playerPos.clone().sub(this.enemyPos).setY(0).normalize();
        const destination=inRange?undefined:this.enemyPos.clone().setY(1.24).addScaledVector(direction,data.range*pack.rangeMult);
        this.packVfx.launchTwinChi('p2',this.enemyRig.getGloveWorldPosition('left',new THREE.Vector3()),origin,dark,pos=>{
          if(inRange)this.resolveEnemyAttack(move,isP2Finisher,pos,damage);
        },destination);
        this.forceNextCombatDraw=true;
        return;
      }
      this.packVfx.launchProjectile({owner:'p2',origin,spell:move,dark,colorHex:spellColor(move,dark),
        speed:move===MoveType.HEAVY_STRIKE?9.2:11,
        scale:move===MoveType.HEAVY_STRIKE?1.2:.95,
        onImpact:pos=>this.resolveEnemyAttack(move,isP2Finisher,pos)});
      return;
    }
    if (!spellImpact && dist > data.range + 0.4) return;

    const spell = spellImpact && usesSpellProjectile(move,pack.projectileMode) ? move : undefined;
    const style = STYLES[this.styleId];
    const impactPos = spellImpact ? this._scratchA.copy(spellImpact) : this._scratchA
      .copy(this.playerPos)
      .lerp(this.enemyPos, 0.32)
      .setY(1.28);

    // P1 Dodge Slip invulnerability window
    if (this.p1DodgeTimer > 0) {
      this.playerChi = chargeChi(this.playerChi,this.playerChiReserve,14 * style.chiGainMult);
      this.enemyCounterVulnTimer = 0.8;
      this.sound.playDodge(-0.3);
      this.camZoomBoost = Math.max(this.camZoomBoost, 3.8);
      this.spawnWorldPopup(impactPos, 'SLIP!', 'slip', '+14 CHI');
      this.triggerCallout('SLIPPED! COUNTER!');
      this.replayRecorder.pushEvent({
        spell,
        kind: 'slip',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: 'SLIP!',
        sub: '+14 CHI',
        pan: -0.3,
        callout: 'SLIPPED! COUNTER!',
      });
      return;
    }

    const isStrong = this.playerHeldStrongGuard;
    const isBlocking = this.playerHeldBlock || isStrong;

    // P1 Timed Parry Window on block/guard raise!
    if (isBlocking && this.p1ParryTimer > 0 && move !== MoveType.SPECIAL) {
      this.p1ParryTimer = 0;
      this.p1ParryAnimTimer = 0.34;
      this.hitsBlocked++;
      this.playerChi = chargeChi(this.playerChi,this.playerChiReserve,22 * style.chiGainMult);
      this.enemyCounterVulnTimer = 0.9;
      this.enemyHitstunTimer = 0.6;
      this.enemyMove = MoveType.NONE;
      if (this.mode === 'solo') this.ai.forceHitstun(0.85);
      this.sound.playParry(-0.2);
      this.hitstopTimer = 0.065;
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.14);
      this.camZoomBoost = Math.max(this.camZoomBoost, 5.4);
      this.cinematicImpact('parry', impactPos);
      this.particles.spawnBurst(impactPos, 0xfff0b3, 22, 4.8, 1.1);
      this.particles.spawnRing(impactPos, 0xfff0b3, 3.8);
      this.spawnWorldPopup(impactPos, 'PARRY!', 'parry', 'COUNTER!');
      this.triggerCallout('PERFECT PARRY!');
      this.replayRecorder.pushEvent({
        spell,
        kind: 'parry',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: 'PARRY!',
        sub: 'COUNTER!',
        color: 0xfff0b3,
        pan: -0.2,
        callout: 'PERFECT PARRY!',
      });
      return;
    }

    const guardBroken = isBlocking && (move===MoveType.SPECIAL || (!!data.guardBreak || isP2Finisher) && !isStrong);
    if(guardBroken&&move===MoveType.SPECIAL){this.playerGuard=0;this.playerHeldBlock=false;this.playerHeldStrongGuard=false;}

    if (isBlocking && !guardBroken) {
      const statBoost = this.getPlayerStatMultipliers();
      const baseRed = Math.min(0.92, style.guardReduction + statBoost.guardBonus);
      const red = isStrong ? Math.min(0.95, baseRed + 0.14) : baseRed;
      const chip = Math.max(0, Math.round((spellDamage??data.damage) * (1 - red) * 0.5));
      const postureAdd = (move === MoveType.HEAVY_STRIKE ? 32 : 14) * statBoost.guardPostureResist;
      this.playerGuard = Math.min(MAX_GUARD, this.playerGuard + postureAdd);
      if (this.playerGuard >= MAX_GUARD && this.phase === GamePhase.PLAYING) {
        this.playerGuard = 0;
        this.playerHitstunTimer = 0.68;
        this.p1ChainStage = 0;
        this.p1FinisherReady = false;
        this.p1FinisherWindowTimer = 0;
        this.p1CounterVulnTimer = 0.95;
        this.playerHeldBlock = false;
        this.playerHeldStrongGuard = false;
        this.playerDamageFlash = Math.max(this.playerDamageFlash, 0.55);
        this.sound.playGuardBreak();
        this.cinematicImpact('break', impactPos, undefined, this.gamePack, spell);
        this.particles.spawnBurst(impactPos, 0xff8f3a, 20, 4.8, 1.1);
        this.spawnWorldPopup(impactPos, 'CRUSH!', 'break', 'GUARD CRUSH');
        this.triggerCallout('YOUR GUARD SHATTERED!');
        this.replayRecorder.pushEvent({kind:'break',spell,x:impactPos.x,y:impactPos.y,z:impactPos.z,
          text:'CRUSH!',sub:'GUARD CRUSH',color:0xff8f3a,callout:'YOUR GUARD SHATTERED!'});
        return;
      }
      if (this.phase === GamePhase.PLAYING) {
        this.playerHp = Math.max(1, this.playerHp - chip);
      }
      this.hitsBlocked++;
      this.playerChi = chargeChi(this.playerChi,this.playerChiReserve,(isStrong ? 14 : 9) * style.chiGainMult * statBoost.chiMult);
      this.sound.playBlock(isStrong, 0);
      this.cinematicImpact('block', impactPos);
      this.particles.spawnBurst(impactPos, isStrong ? 0xf7dc9b : 0x5fb8ff, 14, 3.6, 0.9);
      this.particles.spawnRing(impactPos, isStrong ? 0xf7dc9b : 0x5fb8ff, 2.4);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.06);
      this.spawnWorldPopup(impactPos, chip > 0 ? `-${chip}` : '0', 'block', isStrong ? 'GUARD' : 'BLOCK');
      this.triggerCallout(isStrong ? 'PERFECT GUARD!' : 'BLOCKED');
      this.replayRecorder.pushEvent({
        spell,
        kind: 'block',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: chip > 0 ? `-${chip}` : '0',
        sub: isStrong ? 'GUARD' : 'BLOCK',
        color: isStrong ? 0xf7dc9b : 0x5fb8ff,
      });
      return;
    }

    const diffMult = this.mode === 'versus' ? 1.0 : DIFFICULTIES[this.difficulty].aiDamageMult;
    const arenaScale = this.mode === 'versus' ? 1.0 : 0.8 + ARENAS[this.arenaId].difficulty * 0.14;
    let dmg = this.phase === GamePhase.TRAINING ? 0 : spellDamage??Math.round(data.damage * arenaScale * diffMult);
    if (isP2Finisher&&!spellDamage) dmg = Math.round(dmg * FINISHER_DAMAGE_MULT);
    const isCrit = this.p1CounterVulnTimer > 0;
    if (isCrit) {
      if(!spellDamage)dmg = Math.round(dmg * 1.3);
      this.p1CounterVulnTimer = 0;
    }

    this.playerHp = Math.max(0, this.playerHp - dmg);
    this.playerHitstunTimer = guardBroken ? 0.48 : 0.22;
    this.playerMove = MoveType.NONE;
    this.p1ChainStage = 0;
    this.p1FinisherReady = false;
    this.p1FinisherWindowTimer = 0;
    if (this.comboCount >= 3) this.sound.playComboBreak();
    this.comboCount = 0;
    this.enemyComboCount++;
    this.enemyComboTimer = COMBO_WINDOW_SEC;
    this.enemyChi = chargeChi(this.enemyChi,this.enemyChiReserve,data.chiGain);
    this.hitstopTimer = data.hitstop * 0.85;
    this.shakeIntensity = Math.max(this.shakeIntensity, data.shake * 1.15);
    this.playerDamageFlash = Math.min(0.88, Math.max(this.playerDamageFlash, dmg / 30 + 0.25));
    this.playerRig.triggerHitFlash(1.0);
    this.p1HitFlashed = true;

    if (guardBroken) {
      this.sound.playGuardBreak();
      this.spawnWorldPopup(impactPos, `-${dmg}`, 'break', 'GUARD BROKEN!');
      this.triggerCallout('GUARD BROKEN!');
      this.replayRecorder.pushEvent({
        spell,
        kind: 'break',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: `-${dmg}`,
        sub: 'GUARD BROKEN!',
        color: 0xff8f3a,
        callout: 'GUARD BROKEN!',
      });
    } else {
      const enemyVariant =
        move === MoveType.SPECIAL || move === MoveType.HEAVY_STRIKE || isP2Finisher
          ? 'heavy'
          : move === MoveType.RIGHT_PUNCH
            ? 'right'
            : 'light';
      const enemyPan =
        move === MoveType.LEFT_PUNCH
          ? 0.25
          : move === MoveType.RIGHT_PUNCH
            ? -0.25
            : 0;
      this.sound.playHit(enemyVariant, this.mode === 'versus' ? this.enemyComboCount : 1, enemyPan);
      this.spawnWorldPopup(
        impactPos,
        `-${dmg}`,
        isP2Finisher ? 'finisher' : isCrit ? 'crit' : 'enemy',
        isP2Finisher ? 'FINISHER!' : spell ? SPELL_APPEARANCE[spell].name : undefined,
      );
      this.replayRecorder.pushEvent({
        spell,
        kind: isP2Finisher ? 'finisher' : isCrit || move === MoveType.SPECIAL || move === MoveType.HEAVY_STRIKE ? 'crit' : 'enemy',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: `-${dmg}`,
        sub: isP2Finisher ? 'FINISHER!' : spell ? SPELL_APPEARANCE[spell].name : undefined,
        color: spell ? spellColor(spell, this.arenaId === ArenaId.DARK_ARENA) : 0xff5a3c,
        pan: enemyPan,
      });
    }
    this.cinematicImpact(guardBroken ? 'break' : isP2Finisher ? 'finisher' :
      isCrit || move === MoveType.SPECIAL || move === MoveType.HEAVY_STRIKE ? 'crit' : 'enemy',
      impactPos, 0xff5a3c, this.gamePack, spell);
    this.particles.spawnBurst(impactPos, spell ? spellColor(spell, this.arenaId === ArenaId.DARK_ARENA) : 0xff5a3c, 16, 4.4, 1.0);

    if (this.phase === GamePhase.PLAYING && this.mode !== 'daily' && this.playerHp <= 0) {
      this.finishRound('p2');
    }
  }

  private finishRound(winner: 'p1' | 'p2'): void {
    if (this.manualPractice) return;
    if (this.mode === 'online' && this.net.role === 'guest') return;
    this.sound.playKo();
    this.enemyTelegraphKind = 'none';
    this.camZoomBoost = Math.max(this.camZoomBoost, 8.0);
    const koPos = winner === 'p1' ? this.enemyPos : this.playerPos;
    this.cinematicImpact('ko', this._scratchA.copy(koPos).setY(1.25), 0xffd166);
    this.replayRecorder.pushEvent({
      kind: 'ko',
      x: koPos.x,
      y: 1.25,
      z: koPos.z,
      text: 'K.O.!',
      color: 0xffd166,
      callout: winner === 'p1' ? 'K.O.!' : 'DOWN!',
    });
    if (winner === 'p1') {
      this.playerRounds++;
      this.enemyAnimState = 'ko';
      this.enemyAnimProgress = 0;
    } else {
      this.enemyRounds++;
      this.playerKoProgress = 0;
    }

    if (this.playerRounds >= ROUNDS_TO_WIN) {
      this.finishMatch(true);
      return;
    }
    if (this.enemyRounds >= ROUNDS_TO_WIN) {
      this.finishMatch(false);
      return;
    }

    this.pendingRoundWinner = winner;
    this.roundBanner =
      this.mode === 'versus'
        ? winner === 'p1'
          ? 'P1 K.O.!'
          : 'P2 K.O.!'
        : winner === 'p1'
          ? 'K.O.!'
          : 'ROUND LOST';
    this.roundTransitionTimer = 1.75;
    this.phase = GamePhase.ROUND_TRANSITION;
    if (this.mode === 'online') this.sendPeerSnapshot('round_end');
    this.pushHud();
  }

  private finishMatch(victory: boolean): void {
    if (this.manualPractice) return;
    this.sound.setAmbianceIntensity('calm');
    this.sound.playGong(victory);
    if (this.mode === 'online' && this.net.role === 'host') {
      this.sendPeerSnapshot('ended');
      this.net.recordBoutResult(victory ? 'p1' : 'p2');
    }
    const isPvE = this.mode === 'solo' || this.mode === 'arcade';
    const isDaily = this.mode === 'daily';
    if (isPvE || isDaily) {
      this.save.totalHits += this.hitsLanded;
      if (this.comboCount > this.save.bestCombo) this.save.bestCombo = this.comboCount;
    }

    if (victory) {
      if (isDaily && this.dailyPlan) {
        const unlocks = grantDailyTrialRewards(
          this.save,
          this.dailyPlan.dateKey,
          Math.max(0, this.dailyMinTimeLeft),
        );
        this.unlockMessage = unlocks.join(' · ');
      } else if (isPvE) {
        this.score += Math.round(this.playerHp * 8 + this.roundTimer * 5);
        this.save.wins += 1;
        this.save.winStreak += 1;
        if (this.save.winStreak > this.save.bestStreak) {
          this.save.bestStreak = this.save.winStreak;
        }
        if (this.mode === 'arcade' && this.arcadeStage >= ARENA_ORDER.length) {
          this.save.arcadeClears += 1;
        }
        const unlocks = applyUnlocks(this.save);
        this.unlockMessage = unlocks.join(' · ');
      } else {
        this.unlockMessage = '';
      }
      this.enemyAnimState = 'ko';
      this.victoryTime = 0;
      this.fireworkTimer = 0.25;
      this.fireworkCount = 0;
      this.victoryOrbitAngle = Math.atan2(
        xb.core.camera.position.x - this.playerPos.x,
        xb.core.camera.position.z - this.playerPos.z,
      );
      this.launchVictoryFirework(true);
      this.phase = GamePhase.VICTORY;
    } else {
      if (isPvE) {
        this.save.winStreak = 0;
      }
      this.unlockMessage = '';
      this.phase = GamePhase.DEFEAT;
    }

    if ((isPvE || isDaily) && this.score > this.save.highScore) this.save.highScore = this.score;
    persistSave(this.save);

    if (this.replayRecorder.isActive()) {
      this.captureReplayFrame(0.05, true);
      const finishedReplay = this.replayRecorder.finalize({
        victory,
        playerRounds: this.playerRounds,
        enemyRounds: this.enemyRounds,
        score: this.score,
        hitsLanded: this.hitsLanded,
        hitsBlocked: this.hitsBlocked,
        finalP1HpPct: this.playerHp / PLAYER_MAX_HP,
      });
      if (finishedReplay) {
        this.lastRecordedReplay = finishedReplay;
        this.lastReplaySaved = false;
        void this.replayStore.save(finishedReplay).then((res) => {
          this.lastReplaySaved = res.saved;
          this.pushHud();
        });
      }
    }

    this.pushHud();
  }

  private requestPeerBout(): void {
    if (!DIRECT_P2P_BETA || !this.net.isConnected) return;
    const bout = this.net.bout;
    if (this.net.role === 'host') {
      if (bout.id && bout.phase !== 'ended') return;
      const peer = this.net.activeChallengerId;
      if (!peer) return;
      this.requestCameraThen(() => {
        if (!this.net.isConnected || this.net.role !== 'host' ||
            peer !== this.net.activeChallengerId || (bout.id && bout.phase !== 'ended')) return;
        this.mode = 'online';
        this.peerFightRound = 0;
        const prepare = bout.beginHost(peer, this.arenaId, this.gamePack);
        this.net.send(prepare, peer);
        this.triggerCallout('WAITING FOR CHALLENGER');
        this.pushHud();
      });
    } else if (bout.pendingGuestReady) {
      // Camera permission is only requested from this local explicit click.
      const id = bout.id;
      this.requestCameraThen(() => {
        if (!this.net.isConnected || bout.id !== id || !bout.pendingGuestReady || !bout.offer) return;
        this.mode = 'online';
        this.peerFightRound = 0;
        this.setGamePack(bout.offer.gamePack);
        if (this.arenaId !== bout.offer.arenaId) this.loadArena(bout.offer.arenaId);
        const ready = bout.guestReady();
        if (!ready) return;
        this.startMatch(GamePhase.PLAYING);
        this.net.send(ready, bout.peerId);
        this.triggerCallout('WAITING FOR HOST');
        this.pushHud();
      });
    }
  }

  private cancelPeerBout(notify: boolean): void {
    const bout = this.net.bout;
    if (notify && bout.id) this.net.send({type:'bout_cancel',boutId:bout.id},bout.peerId);
    bout.clear();
    if (this.mode === 'online') {
      this.localRoundCountdown = 0;
      this.peerFightRound = 0;
      this.pendingCameraAction = null;
      this.cameraPausePhase = null;
      this.replayRecorder.stop();
      this.particles.clear();
      this.packVfx.clear();
      this.mode = 'solo';
      this.phase = GamePhase.TITLE;
      this.sound.setAmbianceIntensity('calm');
      this.resetPositions();
    }
    this.pushHud();
  }

  private sendPeerSnapshot(forcePhase?: BoutPhase): void {
    if (this.mode !== 'online' || this.net.role !== 'host') return;
    const phase: BoutPhase = forcePhase ?? (this.phase === GamePhase.PAUSED ? 'paused' :
      this.phase === GamePhase.ROUND_TRANSITION ? 'round_end' :
      this.phase === GamePhase.PLAYING ? (this.localRoundCountdown > 0 ? 'countdown' : 'fighting') :
      this.phase === GamePhase.VICTORY || this.phase === GamePhase.DEFEAT ? 'ended' : 'waiting');
    const clock = this.net.bout.setHostClock(this.roundNumber, phase, this.localRoundCountdown);
    if (!clock) return;
    this.net.send({
      type:'state_sync', ...clock,
      p1Hp:this.playerHp,p2Hp:this.enemyHp,p1Chi:this.playerChi,p2Chi:this.enemyChi,p1ChiReserve:this.playerChiReserve,p2ChiReserve:this.enemyChiReserve,
      p1Guard:this.playerGuard,p2Guard:this.enemyGuard,p1Rounds:this.playerRounds,p2Rounds:this.enemyRounds,
      roundTimer:this.roundTimer,p1Pos:[this.playerPos.x,this.playerPos.y,this.playerPos.z],
      p2Pos:[this.enemyPos.x,this.enemyPos.y,this.enemyPos.z],
      p1Combo:this.comboCount,p2Combo:this.enemyComboCount,
      p1Finisher:this.p1FinisherReady,p2Finisher:this.enemyFinisherReady,banner:this.roundBanner,
    }, this.net.bout.peerId);
  }

  private handleNetMessage(msg: NetMessage, peerId = ''): void {
    if (!DIRECT_P2P_BETA) return;
    const bout = this.net.bout;
    if (msg.type === 'bout_prepare') {
      if (this.net.role !== 'guest' || peerId !== 'host' ||
          (this.phase !== GamePhase.TITLE && this.phase !== GamePhase.VICTORY && this.phase !== GamePhase.DEFEAT)) return;
      if (!bout.acceptOffer(peerId,msg)) return;
      this.hud.openPeerLobby();
      this.triggerCallout('CHALLENGE READY · ACCEPT TO FIGHT');
      this.pushHud();
      return;
    }
    if (msg.type === 'bout_ready') {
      if (!bout.acceptReady(peerId,msg)) return;
      if (!this.cameraUsable(true) || this.mode !== 'online' || this.landscapeGate?.needsLandscape) {
        this.cancelPeerBout(true);
        return;
      }
      this.startMatch(GamePhase.PLAYING);
      this.sendPeerSnapshot();
      return;
    }
    if (msg.type === 'bout_cancel') {
      if (bout.matches(peerId,msg.boutId)) {
        this.cancelPeerBout(false);
        this.triggerCallout('PEER BOUT CANCELLED');
      }
      return;
    }
    if (msg.type === 'combat_action' && this.mode === 'online' && bout.canFight) {
      this.enemyPos.set(msg.position[0], msg.position[1], msg.position[2]);
      if (msg.action === MoveType.BLOCK) {
        this.enemyHeldBlock = msg.pressed === true;
        if (msg.pressed) this.p2ParryTimer = PARRY_WINDOW_SEC;
      } else if (msg.action === MoveType.STRONG_GUARD) {
        this.enemyHeldStrongGuard = msg.pressed === true;
        if (msg.pressed) this.p2ParryTimer = PARRY_WINDOW_SEC;
      } else if (msg.pressed) {
        this.queueP2Attack(msg.action);
      }
      return;
    }
    if (msg.type === 'pose' && this.mode === 'online' && bout.canFight) {
      this.enemyPos.set(msg.position[0], msg.position[1], msg.position[2]);
      this.enemyHeldBlock = msg.blocking === true;
      this.enemyHeldStrongGuard = msg.strongGuard === true;
      return;
    }
    if (msg.type === 'state_sync' && this.mode === 'online' && this.net.role === 'guest') {
      // Reject malformed state before accepting a clock transition.
      const values=[msg.p1Hp,msg.p2Hp,msg.p1Chi,msg.p2Chi,msg.p1Guard,msg.p2Guard,
        msg.p1Rounds,msg.p2Rounds,msg.roundTimer,msg.p1Combo,msg.p2Combo];
      if (!values.every(v=>Number.isFinite(v)&&v>=0&&v<=1000) ||
          ![msg.p1Pos,msg.p2Pos].every(p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=20))) return;
      const oldRound = this.roundNumber;
      const oldPhase = bout.phase;
      const oldWins = this.playerRounds, oldLosses = this.enemyRounds;
      if (!bout.acceptClock(peerId,msg)) return;
      if (oldRound !== msg.roundNumber || oldPhase === 'waiting') {
        this.resetRoundState(true);
        this.playerPos.set(...msg.p2Pos);
        this.enemyPos.set(...msg.p1Pos);
      }
      this.enemyHp = msg.p1Hp;
      this.playerHp = msg.p2Hp;
      this.enemyChi = msg.p1Chi;
      this.playerChi = msg.p2Chi;
      this.enemyChiReserve=msg.p1ChiReserve===true;this.playerChiReserve=msg.p2ChiReserve===true;
      this.enemyGuard = msg.p1Guard;
      this.playerGuard = msg.p2Guard;
      this.enemyRounds = msg.p1Rounds;
      this.playerRounds = msg.p2Rounds;
      this.roundNumber = msg.roundNumber;
      this.roundTimer = msg.roundTimer;
      this.enemyComboCount = msg.p1Combo;
      this.comboCount = msg.p2Combo;
      this.enemyFinisherReady = msg.p1Finisher;
      this.p1FinisherReady = msg.p2Finisher;
      if (msg.roundPhase === 'round_end') {
        // The score is host-relative; show the local guest's perspective.
        if (msg.p2Rounds > oldWins) this.roundBanner = 'ROUND WON';
        else if (msg.p1Rounds > oldLosses) this.roundBanner = 'ROUND LOST';
        else if (oldPhase !== 'round_end') this.roundBanner = 'ROUND OVER';
      } else {
        this.roundBanner = typeof msg.banner === 'string' ? msg.banner.slice(0,80) : '';
      }
      this.enemyPos.set(...msg.p1Pos);
      if (!bout.canFight) {
        this.playerPos.set(...msg.p2Pos);
        this.playerRig.root.position.copy(this.playerPos);
        this.enemyRig.root.position.copy(this.enemyPos);
        this.playerRig.root.lookAt(this.enemyPos.x,0,this.enemyPos.z);
        this.enemyRig.root.lookAt(this.playerPos.x,0,this.playerPos.z);
      }
      if (msg.roundPhase === 'fighting' && this.peerFightRound !== msg.roundNumber) {
        this.peerFightRound = msg.roundNumber;
        this.announceRoundFight();
      }
      if (msg.roundPhase === 'ended') {
        if (msg.p2Rounds >= ROUNDS_TO_WIN && this.phase !== GamePhase.VICTORY) this.finishMatch(true);
        else if (msg.p1Rounds >= ROUNDS_TO_WIN && this.phase !== GamePhase.DEFEAT) this.finishMatch(false);
      }
      this.pushHud();
    }
  }

  private clearRemoteRigs(): void {
    this.duelAvatar.release();
    for (const rig of this.remoteRigs.values()) {
      this.remove(rig.root);
      rig.dispose();
    }
    this.remoteRigs.clear();
    this.remotePositions.clear();
  }

  private resetServerRoomPresentation(): void {
    this.pendingCameraAction = null;
    this.cameraPausePhase = null;
    this.releaseNetworkInput();
    this.packVfx.clear();
    this.particles.clear();
    this.arena?.finish?.reset();
    this.hud.clearCombatPopups();
    this.clearRemoteRigs();
    this.previousServerCountdown = 0;
    this.previousServerMatchId = '';
    this.previousServerRound = 0;
    this.score=this.hitsLanded=this.hitsBlocked=this.playerRounds=this.enemyRounds=0;
    this.roundNumber=1;
    this.roundBanner='';
    this.playerDamageFlash=this.shakeIntensity=this.camZoomBoost=this.hitstopTimer=0;
    this.mode='solo';
    this.phase=GamePhase.TITLE;
    this.enemyRig.root.visible=true;
    this.playerRig.root.visible=true;
    this.playerRig.setMoveState('idle',0,0);
    this.enemyRig.setMoveState('idle',0,0);
    this.sound.setAmbianceIntensity('calm');
    this.resetPositions();
  }

  private leaveServerRoom(): void {
    this.pendingCameraAction=null;
    this.cameraPausePhase=null;
    void this.voiceChat?.leave();
    if(this.mode==='server_arena')this.resetServerRoomPresentation();
    this.authClient?.disconnect();
  }

  private handleServerRoomSnapshot(srv: AuthRoomSnapshot): void {
    if (!srv.connected || srv.phase !== 'fighting' || srv.roundCountdown > 0 || srv.roundTransitionTimer > 0 || this.phase === GamePhase.PAUSED) { this.packVfx.clearServerSpells(); this.packVfx.beginCastFrame(); }
    if (this.voiceChat?.isActive && (!srv.connected || srv.phase !== 'fighting' || srv.selfTeam==='spectator' ||
        srv.voiceLifecycleVersion!==2 || !this.voiceChat.matchesRoom(srv))) {
      void this.voiceChat.leave();
    }
    if(this.mode==='server_arena'&&(!srv.connected||srv.phase==='lobby')){
      this.resetServerRoomPresentation();
      this.pushHud();
      if (srv.anonymous) {
        this.authClient.disconnect();
        this.cancelCamera();
        this.triggerCallout('OPPONENT LEFT · FIND ANOTHER');
        this.pushHud();
      } else if (!STATIC_BETA) this.hud.openServerLobby();
      return;
    }
    this.gamePack = srv.gamePack;
    if (srv.connected && srv.phase === 'lobby' && srv.arenaId && srv.arenaId !== this.arenaId) {
      // Prepare the assigned arena during the lobby, not when the fight clock starts.
      this.loadArena(srv.arenaId);
    }
    if (srv.connected && srv.phase === 'fighting') {
      const newMatch = this.mode !== 'server_arena' || this.phase === GamePhase.VICTORY ||
        this.phase === GamePhase.DEFEAT || (!!srv.matchId && srv.matchId !== this.previousServerMatchId);
      const newRound = newMatch || srv.roundNumber !== this.previousServerRound;
      if (newMatch) {
        // Authoritative room map wins over local title selection. Once started,
        // regular snapshots cannot reload or reroll the arena.
        if (srv.arenaId && srv.arenaId !== this.arenaId) this.loadArena(srv.arenaId);
        this.applyStagedVrms();
        this.manualPractice = false;
        this.practiceInput.clear();
        this.mode = 'server_arena';
        const spectating = srv.selfTeam === 'spectator';
        this.phase = spectating || this.cameraUsable(true) ? GamePhase.PLAYING : GamePhase.PAUSED;
        this.cameraPausePhase = this.phase === GamePhase.PAUSED ? GamePhase.PLAYING : null;
        this.roundNumber = srv.roundNumber;
        this.playerRounds = 0;
        this.enemyRounds = 0;
        this.score = 0;
        this.hitsLanded = 0;
        this.hitsBlocked = 0;
        this.unlockMessage = '';
        this.roundBanner = '';
        this.enemyRig.root.visible = false;
        this.playerRig.root.visible = !spectating;
        this.sound.setAmbianceIntensity(this.phase === GamePhase.PLAYING ? 'combat' : 'calm');
        if (srv.roundCountdown <= 0) this.sound.playGong(true);
        this.triggerCallout(this.phase === GamePhase.PAUSED ? 'ENABLE CAMERA TO FIGHT' :
          srv.roundCountdown > 0 ? 'GET READY' : `${srv.mode.toUpperCase()} · ${GAME_PACKS[srv.gamePack]?.badge ?? 'FIGHT'}!`);
        this.previousServerCountdown = 0;
        this.pendingCameraAction = null;
      }
      if (newRound) {
        this.fightCamera.reset();
        // Clear celebration, hit effects and old inputs instead of interpolating
        // old KO positions into the next round. Keep loaded character rigs.
        this.packVfx.clear();
        this.particles.clear();
        this.arena?.finish?.reset();
        this.hud.clearCombatPopups();
        this.playerDamageFlash = this.shakeIntensity = this.camZoomBoost = this.hitstopTimer = 0;
        this.victoryTime = this.fireworkTimer = this.fireworkCount = this.playerKoProgress = 0;
        this.releaseNetworkInput();
        this.srvInputTimer = 0;
        for (const f of srv.fighters) {
          const rig = f.id === srv.selfId ? this.playerRig : this.remoteRigs.get(f.id);
          const pos = f.id === srv.selfId ? this.playerPos : this.remotePositions.get(f.id);
          pos?.set(f.x, 0, f.z);
          if (rig) {
            rig.root.position.set(f.x, 0, f.z);
            rig.root.rotation.y = f.yaw;
            rig.root.visible = !f.ko;
            rig.setMoveState('idle', 0, 0);
            rig.setChiAura(chiAuraRatio(f.chi,f.chiReserve===true));
          }
          if (f.id === srv.selfId) {
            this.playerHp = f.hp;
            this.playerChi = f.chi;this.playerChiReserve=f.chiReserve===true;
            this.playerGuard = f.guard;
          }
        }
        const opponent = srv.fighters.find(f=>f.id!==srv.selfId &&
          (srv.mode==='royale' || f.team!==srv.selfTeam));
        if (opponent) {
          this.enemyHp = opponent.hp;
          this.enemyMaxHp = opponent.maxHp;
          this.enemyChi = opponent.chi;this.enemyChiReserve=opponent.chiReserve===true;
          this.enemyGuard = opponent.guard;
          this.enemyPos.set(opponent.x,0,opponent.z);
        }
        if (!newMatch && srv.roundCountdown > 0 && this.phase === GamePhase.PLAYING) this.triggerCallout('GET READY');
      }
      if (this.previousServerCountdown > 0 && srv.roundCountdown <= 0) {
        this.sound.playGong(true);
        this.triggerCallout(`ROUND ${srv.roundNumber} · FIGHT!`);
      }
      this.previousServerMatchId = srv.matchId;
      this.previousServerRound = srv.roundNumber;
      this.previousServerCountdown = srv.roundCountdown;
      this.roundTimer = srv.roundTimer;
    }
    if (srv.mode === '1v1') {
      const nextPlayerRounds = srv.selfTeam === 'blue' ? srv.blueScore : srv.redScore;
      const nextEnemyRounds = srv.selfTeam === 'blue' ? srv.redScore : srv.blueScore;
      if (this.mode === 'server_arena' && srv.phase === 'fighting' && srv.roundTransitionTimer > 0 &&
          (nextPlayerRounds !== this.playerRounds || nextEnemyRounds !== this.enemyRounds)) {
        this.triggerCallout(nextPlayerRounds > this.playerRounds ? 'ROUND WON' : 'ROUND LOST');
      }
      this.roundNumber = srv.roundNumber;
      this.playerRounds = nextPlayerRounds;
      this.enemyRounds = nextEnemyRounds;
    }
    if (
      this.mode === 'server_arena' &&
      srv.phase === 'ended' &&
      (this.phase === GamePhase.PLAYING || this.phase === GamePhase.PAUSED)
    ) {
      const selfF = srv.fighters.find((f) => f.id === srv.selfId);
      let won = false;
      if (srv.mode === 'royale') {
        won = !!selfF && !selfF.ko;
      } else if (srv.selfTeam === 'red') {
        won = srv.redScore >= srv.blueScore;
      } else if (srv.selfTeam === 'blue') {
        won = srv.blueScore >= srv.redScore;
      }
      this.finishMatch(won);
      return;
    }
    this.pushHud();
  }

  private handleServerEvents(events: AuthCombatEvent[]): void {
    if (this.mode !== 'server_arena') return;
    const srv = this.authClient.getSnapshot();
    for (const ev of events) {
      this._scratchA.set(ev.x, 1.32, ev.z);
      this.cinematicImpact(ev.kind, this._scratchA, GAME_PACKS[srv.gamePack]?.accentHex, srv.gamePack, ev.spell);
      const popupKind: FloatingPopupEvent['kind'] =
        ev.kind === 'ko'
          ? 'finisher'
          : ev.kind === 'parry'
            ? 'parry'
            : ev.kind === 'slip'
              ? 'slip'
              : ev.kind === 'block'
                ? 'block'
                : ev.kind === 'break'
                  ? 'break'
                  : 'hit';
      this.spawnWorldPopup(this._scratchA, ev.text, popupKind,
        srv.gamePack==='sorcery_clash' && ev.spell ? SPELL_APPEARANCE[ev.spell].name : undefined);
      if (ev.kind === 'parry') {
        this.sound.playParry(0);
        this.particles.spawnRing(this._scratchA, 0xfff0b3, 3.6);
      } else if (ev.kind === 'break') {
        this.sound.playGuardBreak();
        this.particles.spawnBurst(this._scratchA, 0xff8f3a, 20, 4.8, 1.1);
      } else if (ev.kind === 'block') {
        this.sound.playBlock(false, 0);
        this.particles.spawnBurst(this._scratchA, 0x5fb8ff, 10, 3.2, 0.8);
      } else if (ev.kind === 'slip') {
        this.sound.playDodge(0);
      } else if (ev.kind === 'ko') {
        this.sound.playKo();
        this.particles.spawnRing(this._scratchA, 0xff5a3c, 4.8);
      } else {
        this.sound.playHit('right', 2, 0);
        this.particles.spawnBurst(this._scratchA, srv.gamePack==='sorcery_clash' && ev.spell ? spellColor(ev.spell, this.arenaId===ArenaId.DARK_ARENA) : 0xffbe55, 14, 4.0, 0.9);
      }
      if (ev.attackerId === srv.selfId && (ev.kind === 'hit' || ev.kind === 'break' || ev.kind === 'ko')) {
        this.hitsLanded++;
        this.score += ev.kind === 'ko' ? 500 : 120;
      }
      if (ev.targetId === srv.selfId && (ev.kind === 'block' || ev.kind === 'parry')) {
        this.hitsBlocked++;
      }
      if (ev.targetId === srv.selfId && (ev.kind === 'hit' || ev.kind === 'break')) {
        this.playerDamageFlash = 0.65;
        this.playerRig.triggerHitFlash(1.0);
      }
    }
  }

  private updateServerArena(dt: number): void {
    const input = this.inputHub.poll(dt, performance.now());
    const srv = this.authClient.getSnapshot();
    const pack = GAME_PACKS[srv.gamePack] ?? GAME_PACKS.hand_combat;
    this.packVfx.beginCastFrame();
    this.roundTimer = srv.roundTimer;
    if (srv.mode === '1v1') {
      this.roundNumber = srv.roundNumber;
      this.playerRounds = srv.selfTeam === 'blue' ? srv.blueScore : srv.redScore;
      this.enemyRounds = srv.selfTeam === 'blue' ? srv.redScore : srv.blueScore;
    }

    const ready = !this.orientationInputBlocked() && srv.connected && srv.phase === 'fighting' && srv.roundCountdown <= 0 && srv.roundTransitionTimer <= 0 && srv.selfTeam !== 'spectator';
    // Dispatch immediate action events only after the authoritative countdown.
    let triggeredAction: MoveType = MoveType.NONE;
    for (const ev of ready ? input.actions : []) {
      if (!ev.pressed || ev.action === MoveType.NONE) continue;
      if (ev.action === MoveType.BLOCK || ev.action === MoveType.STRONG_GUARD) continue;
      if (ev.action === MoveType.DODGE_LEFT || ev.action === MoveType.DODGE_RIGHT) {
        this.sound.playDodge(ev.action === MoveType.DODGE_LEFT ? -0.35 : 0.35);
      } else {
        this.sound.playWhoosh(ev.action === MoveType.HEAVY_STRIKE ? 0.72 : 1.0, 0);
      }
      triggeredAction = ev.action;
      this.authClient.sendInput({
        moveX: input.moveX,
        moveZ: input.moveZ,
        action: ev.action,
        pressed: true,
        blocking: input.guardHeld,
        strongGuard: input.strongGuardHeld,
      });
    }

    // Periodic movement & guard stream at ~20Hz or on axis change
    this.srvInputTimer -= dt;
    const axisChanged =
      Math.abs(input.moveX - this.prevSrvMoveX) > 0.08 ||
      Math.abs(input.moveZ - this.prevSrvMoveZ) > 0.08 ||
      input.guardHeld !== this.prevSrvGuard ||
      input.strongGuardHeld !== this.prevSrvStrongGuard;
    if (ready && triggeredAction === MoveType.NONE && (this.srvInputTimer <= 0 || axisChanged)) {
      this.srvInputTimer = 0.05;
      this.prevSrvMoveX = input.moveX;
      this.prevSrvMoveZ = input.moveZ;
      this.prevSrvGuard = input.guardHeld;
      this.prevSrvStrongGuard = input.strongGuardHeld;
      this.authClient.sendInput({
        moveX: input.moveX,
        moveZ: input.moveZ,
        action: MoveType.NONE,
        pressed: false,
        blocking: input.guardHeld,
        strongGuard: input.strongGuardHeld,
      });
    }

    this.enemyRig.root.visible = false;
    const activeIds = new Set<string>();
    const damp = 1 - Math.exp(-16 * dt);

    let selfFighter = null;
    let focusOpponent = null;
    let bestOppD2 = Infinity;
    const duelRival = srv.mode === '1v1' && srv.selfTeam !== 'spectator' && srv.fighters.length === 2
      ? srv.fighters.find(f => f.id !== srv.selfId)?.id : undefined;
    if (!duelRival) this.duelAvatar.release();

    for (const f of srv.fighters) {
      if (f.id === srv.selfId) {
        selfFighter = f;
        continue;
      }
      activeIds.add(f.id);
      let rig = this.remoteRigs.get(f.id);
      let rPos = this.remotePositions.get(f.id);
      if (!rig || !rPos) {
        const st = STYLES[f.styleId] ?? STYLES[FighterStyleId.BOXING];
        const teamGi =
          f.team === 'red' ? 0xa82824 : f.team === 'blue' ? 0x2255a8 : st.gloveColor;
        const teamTrim =
          f.team === 'red' ? 0xff9e80 : f.team === 'blue' ? 0x80d8ff : st.trimColor;
        rig = new FighterRig(
          {
            ...PLAYER_BASE_PALETTE,
            gi: teamGi,
            trim: teamTrim,
            gloves: st.gloveColor,
            accent: pack.accentHex || st.auraColor,
          },
          this.textures,
          { name: `Remote_${f.name}`, scale: 1.0 },
        );
        rig.setGamePack(srv.gamePack);
        this.add(rig.root);
        rPos = new THREE.Vector3(f.x, 0, f.z);
        rig.root.position.copy(rPos);
        this.remoteRigs.set(f.id, rig);
        this.remotePositions.set(f.id, rPos);
      }

      if (f.id === duelRival && this.p2CustomVrm) this.duelAvatar.transfer(this.enemyRig, rig, this.p2CustomVrm);
      this._scratchA.set(f.x, 0, f.z);
      rPos.lerp(this._scratchA, damp);
      rig.root.position.copy(rPos);
      rig.root.rotation.y = lerpAngle(rig.root.rotation.y, f.yaw, damp);
      rig.root.visible = !f.ko;
      const anim: FighterAnimState = f.ko
        ? 'ko'
        : f.hitstun
          ? 'hit'
          : f.move !== MoveType.NONE
            ? rig.mapMoveToAnim(f.move)
            : f.strongGuard
              ? 'strong_guard'
              : f.blocking
                ? 'block'
                : 'idle';
      rig.setMoveState(anim, f.moveProgress || 0, 0);
      rig.setChiAura(chiAuraRatio(f.chi,f.chiReserve===true));
      rig.update(dt);
      if(!f.ko&&!f.hitstun&&usesSpellProjectile(f.move,pack.projectileMode)&&f.moveProgress<=.36){
        this.packVfx.showCastSigil(f.move,rig.getGloveWorldPosition(f.move===MoveType.LEFT_PUNCH?'left':'right',this._scratchB),f.moveProgress,this.arenaId===ArenaId.DARK_ARENA);
      }

      const dx = f.x - this.playerPos.x;
      const dz = f.z - this.playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (f.team !== srv.selfTeam && d2 < bestOppD2) {
        bestOppD2 = d2;
        focusOpponent = f;
      }
    }

    for (const [id, rig] of this.remoteRigs.entries()) {
      if (!activeIds.has(id)) {
        if (this.duelAvatar.target === rig) this.duelAvatar.release();
        this.remove(rig.root);
        rig.dispose();
        this.remoteRigs.delete(id);
        this.remotePositions.delete(id);
      }
    }

    if (selfFighter) {
      this._scratchA.set(selfFighter.x, 0, selfFighter.z);
      this.playerPos.lerp(this._scratchA, damp);
      this.playerRig.root.position.copy(this.playerPos);
      this.playerRig.root.rotation.y = lerpAngle(
        this.playerRig.root.rotation.y,
        selfFighter.yaw,
        damp,
      );
      this.playerRig.root.visible = !selfFighter.ko;
      this.playerHp = selfFighter.hp;
      this.playerChi = selfFighter.chi;this.playerChiReserve=selfFighter.chiReserve===true;
      this.playerGuard = selfFighter.guard;
      const selfAnim: FighterAnimState = selfFighter.ko
        ? 'ko'
        : selfFighter.hitstun
          ? 'hit'
          : selfFighter.move !== MoveType.NONE
            ? this.playerRig.mapMoveToAnim(selfFighter.move)
            : selfFighter.strongGuard
              ? 'strong_guard'
              : selfFighter.blocking
                ? 'block'
                : Math.hypot(input.moveX, input.moveZ) > 0.1
                  ? 'walk'
                  : 'idle';
      this.playerRig.setMoveState(selfAnim, selfFighter.moveProgress || 0, Math.hypot(input.moveX, input.moveZ));
      this.playerRig.setChiAura(chiAuraRatio(selfFighter.chi,selfFighter.chiReserve===true));
      this.playerRig.update(dt);
      if(!selfFighter.ko&&!selfFighter.hitstun&&usesSpellProjectile(selfFighter.move,pack.projectileMode)&&selfFighter.moveProgress<=.36){
        this.packVfx.showCastSigil(selfFighter.move,this.playerRig.getGloveWorldPosition(selfFighter.move===MoveType.LEFT_PUNCH?'left':'right',this._scratchB),selfFighter.moveProgress,this.arenaId===ArenaId.DARK_ARENA);
      }
    } else {
      this.playerRig.root.visible = false;
    }

    if (focusOpponent) {
      this.enemyHp = focusOpponent.hp;
      this.enemyMaxHp = focusOpponent.maxHp;
      this.enemyChi = focusOpponent.chi;this.enemyChiReserve=focusOpponent.chiReserve===true;
      this.enemyGuard = focusOpponent.guard;
      this.enemyPos.set(focusOpponent.x, 0, focusOpponent.z);
    }

    if (this.playerDamageFlash > 0) {
      this.playerDamageFlash = Math.max(0, this.playerDamageFlash - dt * 2.4);
    }

    this.packVfx.syncServerSpells(srv.spells??[],srv.fighters,dt,this.arenaId===ArenaId.DARK_ARENA);
    this.particles.update(dt, xb.core.camera.position);
    this.updateCamera(dt);
    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.05) {
      this.hudThrottle = 0;
      this.pushHud();
    }
  }

  private applySelectedGraphicsProfile(): void {
    const renderer = xb.core.renderer;
    if (!(renderer instanceof THREE.WebGLRenderer) || renderer.xr.isPresenting ||
        this.appliedGraphicsProfile === this.save.graphicsProfile) return;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const constrained = window.matchMedia('(pointer: coarse)').matches ||
      (typeof memory === 'number' && memory <= 4);
    const budget = graphicsBudget(this.save.graphicsProfile, {
      pixelRatio: window.devicePixelRatio,
      maxTextureSize: renderer.capabilities.maxTextureSize,
      constrained,
    });
    this.cameraFightBudget.restore();
    this.arena?.setCameraBudget(false);
    applyGraphicsBudget(renderer, this.keyLight, budget);
    this.renderQualityGovernor?.resetBase();
    this.appliedGraphicsProfile = this.save.graphicsProfile;
  }

  private returnToTitle(): void {
    this.landscapeGate?.cancelPending();
    this.pendingCameraAction = null;
    this.cameraPausePhase = null;
    this.manualPausePhase = null;
    this.manualPractice = false;
    this.practiceInput.clear();
    if (this.net?.bout.id && this.net.bout.phase !== 'ended') this.cancelPeerBout(true);
    if (this.mode === 'server_arena' || this.authClient.getSnapshot().anonymous) {
      this.leaveServerRoom();
    }
    this.phase = GamePhase.TITLE;
    // Public solo entry is a single camera session. Leaving play (including
    // cancelling landscape setup) releases it; pause and restart keep it.
    // Change phase first so the stop callback cannot enter recovery pause.
    if (STATIC_BETA) this.cancelCamera();
    if (STATIC_BETA) {
      this.playerRig.root.visible = false;
      this.enemyRig.root.visible = false;
    }
    this.applyStagedVrms();
    if (!STATIC_BETA) {
      void this.syncDefaultVrm('p1');
      void this.syncDefaultVrm('p2');
    }
    this.sound.setAmbianceIntensity('calm');
    this.resetPositions();
    this.pushHud();
    this.syncLandscape();
  }

  private syncLandscape(): boolean {
    if(!this.landscapeGate)return false;
    const spectating=this.mode==='server_arena'&&this.authClient?.getSnapshot().selfTeam==='spectator';
    const active=!spectating && (this.phase===GamePhase.PLAYING||this.phase===GamePhase.TRAINING||
      this.phase===GamePhase.EXPLORE||this.phase===GamePhase.ROUND_TRANSITION);
    const online=this.mode==='server_arena'||this.mode==='online';
    const blocked=this.landscapeGate.sync(active,online,!!this.pendingCameraAction||this.cameraPausePhase!==null);
    if(blocked!==this.orientationSuspended){
      this.orientationSuspended=blocked;
      this.orientationResumeUntil=blocked?0:performance.now()+300;
      // Release held keys, gesture edges and authoritative movement immediately.
      this.releaseNetworkInput();
      this.cameraReadiness.reset();
      this.arena?.finish?.reset();
    }
    return blocked;
  }

  private orientationInputBlocked():boolean {
    return this.orientationSuspended||performance.now()<this.orientationResumeUntil;
  }

  private neutraliseRotatedInput(input:AggregatedInputState):AggregatedInputState {
    return this.orientationInputBlocked() ? {...input,moveX:0,moveZ:0,aimYaw:0,
      guardHeld:false,strongGuardHeld:false,leftIntensity:0,rightIntensity:0,actions:[]} : input;
  }

  private updateCameraFightBudget(rawDt:number,orientationBlocked:boolean):void {
    const renderer=xb.core.renderer;
    if(renderer instanceof THREE.WebGLRenderer){
      const active=!document.hidden&&!renderer.xr.isPresenting&&!orientationBlocked&&
        (this.cameraStatus==='active'||this.cameraStatus==='loading'&&this.gestureLabel==='Recovering hand tracking')&&
        !(this.mode==='server_arena'&&this.authClient?.getSnapshot().selfTeam==='spectator')&&
        (this.phase===GamePhase.PLAYING||this.phase===GamePhase.TRAINING||this.phase===GamePhase.ROUND_TRANSITION);
      const budget=this.cameraFightBudget.update(renderer,this.save.graphicsProfile,active,rawDt*1000,this.gesture?.getTiming?.().pressureMs??0);
      const simplify = this.cameraFightBudget.emergency;
      this.arena?.setCameraBudget(budget,simplify);
      this.playerRig.setCameraPriority(simplify);
      this.enemyRig.setCameraPriority(simplify);
      for(const rig of this.remoteRigs.values())rig.setCameraPriority(simplify);
    }
  }

  update() {
    this.applySelectedGraphicsProfile();
    const nowMs = performance.now();
    if(this.trackedTips&&(document.hidden||this.settingsOpen||this.manualPractice||!(this.phase===GamePhase.PLAYING||this.phase===GamePhase.TRAINING)))this.trackedTips.clear();
    const rawDt = this.lastFrameMs > 0 ? (nowMs - this.lastFrameMs) / 1000 : 1 / 60;
    this.lastFrameMs = nowMs;
    this.cameraFrameDt = rawDt;
    const orientationBlocked=this.syncLandscape();
    this.updateCameraFightBudget(rawDt,orientationBlocked);
    // The title has no match clock. Do not animate rigs, particles or camera
    // while the detector is acquiring hands; network/lifecycle callbacks stay live.
    if (this.cameraPreflightIdle()) return;
    // Offline play actually pauses. The server/peer match continues; the
    // rotated player's input is neutral, never used to stop its shared clock.
    if(orientationBlocked && (this.phase===GamePhase.EXPLORE ||
        (this.mode!=='server_arena'&&this.mode!=='online'))){
      this.inputHub.poll(0,nowMs);
      this.practiceInput.clear();
      return;
    }
    const qualityActive = this.save.graphicsProfile === 'auto' && !this.cameraFightBudget.active && !document.hidden && !orientationBlocked &&
      (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING ||
       this.phase === GamePhase.EXPLORE || this.phase === GamePhase.REPLAY) &&
      xb.core.renderer instanceof THREE.WebGLRenderer &&
      !xb.core.renderer.xr.isPresenting;
    this.renderQualityGovernor?.sample(rawDt * 1000, qualityActive);
    const localActive = this.mode !== 'server_arena' && this.mode !== 'online' &&
      (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING);
    const visible = !document.hidden && (!orientationBlocked || this.mode === 'online' || this.mode === 'server_arena');
    const timing = combatFrameTiming(rawDt, localActive, visible);
    let dt = timing.step;
    let attackClock=localActive?timing.activeClock:dt;
    if (dt <= 0) return;
    this.simTime += dt;

    // Always animate arena environment (drifting petals/embers, portals, banners)
    this.arena?.update(this.simTime, dt);
    // Realm gates are navigation for exploration only. Keep combat sightlines open.
    if (this.arena) for (const portal of this.arena.portals) {
      const arch = portal.ringMesh.parent;
      if (arch) arch.visible = this.phase === GamePhase.EXPLORE;
    }

    if (this.mode === 'online' && this.net.role === 'host' && this.net.bout.ready) {
      this.netSyncTimer -= dt;
      if (this.netSyncTimer <= 0) {
        this.netSyncTimer = 0.08;
        this.sendPeerSnapshot();
      }
    }

    // Hitstop freeze frame for crunchy fighting-game feel
    if (this.hitstopTimer > 0) {
      const beforeFreeze=this.hitstopTimer;
      const impact = consumeImpactPause(this.hitstopTimer, localActive ? timing.activeClock : dt, dt);
      this.hitstopTimer = impact.remaining;
      attackClock=Math.max(0,attackClock-Math.max(0,beforeFreeze-impact.remaining));
      if (impact.step <= 0) {
        this.playerMoveLastTickMs=nowMs;
        this.updateCamera(dt);
        return;
      }
      dt = impact.step;
    }

    if (this.phase === GamePhase.TITLE) {
      if (this.tutorialOpen && this.tutPreviewMove !== MoveType.NONE) {
        this.tutPreviewTimer += dt;
        const p = Math.min(1, this.tutPreviewTimer / Math.max(0.01, this.tutPreviewDuration));
        this.playerRig.setMoveState(this.playerRig.mapMoveToAnim(this.tutPreviewMove), p, 0);
        if (this.tutPreviewTimer >= this.tutPreviewDuration) {
          this.tutPreviewMove = MoveType.NONE;
        }
      } else {
        this.playerRig.setMoveState('idle', 0, 0);
      }
      this.enemyRig.setMoveState('idle', 0, 0);
      this.playerRig.update(dt);
      this.enemyRig.update(dt);
      this.particles.update(dt, xb.core.camera.position);
      this.updateCamera(dt);
      return;
    }

    if (this.phase === GamePhase.REPLAY) {
      this.updateReplayPlayback(dt);
      return;
    }

    if (this.phase === GamePhase.PAUSED || this.phase === GamePhase.VICTORY || this.phase === GamePhase.DEFEAT) {
      let worldDt = dt;
      if (this.phase === GamePhase.VICTORY) {
        this.victoryTime += dt;
        // Dramatic slow-motion KO curve: 0.26x impact ease -> 0.58x celebratory glide
        const slowScale = Math.min(0.58, 0.26 + this.victoryTime * 0.14);
        worldDt = dt * slowScale;
        this.enemyAnimProgress = Math.min(1, this.enemyAnimProgress + worldDt * 2.1);
        this.enemyRig.setMoveState('ko', this.enemyAnimProgress, 0);
        this.playerRig.setMoveState('victory', 0, 0);
        this.playerRig.setChiAura(1.0);

        this.fireworkTimer -= dt;
        if (this.fireworkTimer <= 0) {
          this.launchVictoryFirework(false);
          this.fireworkTimer = 0.78 + Math.random() * 0.36;
        }
      } else if (this.phase === GamePhase.DEFEAT) {
        this.playerKoProgress = Math.min(1, this.playerKoProgress + dt * 2.2);
        this.playerRig.setMoveState('ko', this.playerKoProgress, 0);
      }
      this.playerRig.update(worldDt);
      this.enemyRig.update(worldDt);
      this.particles.update(this.phase === GamePhase.VICTORY ? dt * 0.78 : worldDt, xb.core.camera.position);
      this.updateCamera(dt);
      return;
    }

    // Exploration mode: walk freely and step through portal arches to travel between arenas!
    if (this.phase === GamePhase.EXPLORE) {
      this.updatePlayerExploration(dt);
      this.enemyRig.setMoveState('idle', 0, 0);
      this.playerRig.update(dt);
      this.enemyRig.update(dt);
      this.particles.update(dt, xb.core.camera.position);
      this.updateCamera(dt);
      return;
    }

    // Authoritative Multi-Room Arena mode (1v1, 4v4 up to 8 fighters, Battle Royale, Spectators)
    if (this.mode === 'server_arena') {
      this.updateServerArena(dt);
      return;
    }

    // Round Transition (Best-of-3 slow-mo KO banner -> reset -> next round)
    if (this.phase === GamePhase.ROUND_TRANSITION) {
      this.roundTransitionTimer -= dt;
      if (this.pendingRoundWinner === 'p1') {
        this.enemyAnimProgress = Math.min(1, this.enemyAnimProgress + dt * 1.1);
        this.p1AnimState = 'idle';
        this.p1AnimP = 0;
        this.p2AnimState = 'ko';
        this.p2AnimP = this.enemyAnimProgress;
        this.enemyRig.setMoveState('ko', this.enemyAnimProgress, 0);
        this.playerRig.setMoveState('idle', 0, 0);
      } else {
        this.playerKoProgress = Math.min(1, this.playerKoProgress + dt * 1.1);
        this.p1AnimState = 'ko';
        this.p1AnimP = this.playerKoProgress;
        this.p2AnimState = 'idle';
        this.p2AnimP = 0;
        this.playerRig.setMoveState('ko', this.playerKoProgress, 0);
        this.enemyRig.setMoveState('idle', 0, 0);
      }
      this.playerRig.update(dt * 0.55);
      this.enemyRig.update(dt * 0.55);
      this.particles.update(dt * 0.65, xb.core.camera.position);
      this.updateCamera(dt);
      this.captureReplayFrame(dt);
      if (this.roundTransitionTimer <= 0) {
        this.roundNumber++;
        this.roundBanner = '';
        this.pendingRoundWinner = null;
        this.phase = GamePhase.PLAYING;
        this.resetRoundState(true);
        this.localRoundCountdown = ROUND_COUNTDOWN_SECONDS;
        if (this.mode === 'online') this.sendPeerSnapshot();
      }
      this.pushHud();
      return;
    }

    if (this.phase === GamePhase.PLAYING && this.mode === 'online' &&
        this.net.role === 'guest' && !this.net.bout.canFight) {
      // Guest never runs a separate ready clock or round simulator.
      this.inputHub.poll(dt, nowMs);
      this.p1AnimState = this.p2AnimState = 'idle';
      this.p1AnimP = this.p2AnimP = this.p1MoveSpd = this.p2MoveSpd = 0;
      this.playerRig.setMoveState('idle', 0, 0);
      this.enemyRig.setMoveState('idle', 0, 0);
      this.playerRig.update(dt);
      this.enemyRig.update(dt);
      this.updateCamera(dt);
      this.captureReplayFrame(dt);
      return;
    }

    if (this.phase === GamePhase.PLAYING && this.localRoundCountdown > 0) {
      this.inputHub.poll(dt, nowMs); // Drop countdown gestures, never buffer an attack.
      const before = countdownLabel(this.localRoundCountdown);
      this.localRoundCountdown = advanceRoundCountdown(this.localRoundCountdown, localActive ? timing.activeClock : dt);
      this.p1AnimState = this.p2AnimState = 'idle';
      this.p1AnimP = this.p2AnimP = this.p1MoveSpd = this.p2MoveSpd = 0;
      this.playerRig.setMoveState('idle', 0, 0);
      this.enemyRig.setMoveState('idle', 0, 0);
      this.playerRig.update(dt);
      this.enemyRig.update(dt);
      this.particles.update(dt, xb.core.camera.position);
      this.updateCamera(dt);
      const after = countdownLabel(this.localRoundCountdown);
      this.captureReplayFrame(dt, before !== after);
      if (!this.localRoundCountdown) {
        if (this.mode === 'online') this.sendPeerSnapshot();
        this.announceRoundFight();
      }
      if (before !== after) this.pushHud();
      return; // Never advance the fight timer, movement, damage or AI this frame.
    }

    // Boss Phase 2 Cutscene (cinematic pause + crimson shockwave + zoom)
    if (this.bossCutsceneTimer > 0) {
      this.bossCutsceneTimer = Math.max(0, this.bossCutsceneTimer - dt);
      this.enemyRig.setMoveState('special', 0.5, 0);
      this.enemyRig.setChiAura(1.0);
      this.playerRig.setMoveState('idle', 0, 0);
      this.playerRig.update(dt * 0.4);
      this.enemyRig.update(dt * 0.6);
      this.particles.update(dt, xb.core.camera.position);
      this.updateCamera(dt);
      this.pushHud();
      return;
    }

    // ACTIVE COMBAT / TRAINING / DAILY TRIAL SIMULATION
    if (this.phase === GamePhase.PLAYING && !(this.mode === 'online' && this.net.role === 'guest')) {
      if (this.mode === 'daily') {
        if (this.dailyMistakeTimer > 0) {
          this.dailyMistakeTimer = Math.max(0, this.dailyMistakeTimer - dt);
        }
        this.dailyTimeLeft = Math.max(0, this.dailyTimeLeft - (localActive ? timing.activeClock : dt));
        this.roundTimer = this.dailyTimeLeft;
        if (this.dailyTimeLeft <= 0) {
          this.triggerCallout('TIME UP!');
          this.finishMatch(false);
          return;
        }
      } else {
        this.roundTimer = Math.max(0, this.roundTimer - (localActive ? timing.activeClock : dt));
        if (this.roundTimer <= 0) {
          this.finishRound(this.playerHp >= this.enemyHp ? 'p1' : 'p2');
          return;
        }
      }
    }

    // Decay combat timers (parry, dodge, counter vuln, combo)
    if (this.p1ParryTimer > 0) this.p1ParryTimer = Math.max(0, this.p1ParryTimer - dt);
    if (this.p2ParryTimer > 0) this.p2ParryTimer = Math.max(0, this.p2ParryTimer - dt);
    if (this.p1ParryAnimTimer > 0) this.p1ParryAnimTimer = Math.max(0, this.p1ParryAnimTimer - dt);
    if (this.p2ParryAnimTimer > 0) this.p2ParryAnimTimer = Math.max(0, this.p2ParryAnimTimer - dt);
    if (this.p1DodgeTimer > 0) this.p1DodgeTimer = Math.max(0, this.p1DodgeTimer - dt);
    if (this.p2DodgeTimer > 0) this.p2DodgeTimer = Math.max(0, this.p2DodgeTimer - dt);
    if (this.p1CounterVulnTimer > 0) this.p1CounterVulnTimer = Math.max(0, this.p1CounterVulnTimer - dt);
    if (this.enemyCounterVulnTimer > 0) this.enemyCounterVulnTimer = Math.max(0, this.enemyCounterVulnTimer - dt);
    if (this.playerDamageFlash > 0) this.playerDamageFlash = Math.max(0, this.playerDamageFlash - dt * 2.4);
    if (!this.playerHeldBlock && !this.playerHeldStrongGuard && this.playerGuard > 0) {
      this.playerGuard = Math.max(0, this.playerGuard - dt * 16);
    }
    if (!this.enemyHeldBlock && !this.enemyHeldStrongGuard && this.enemyGuard > 0) {
      this.enemyGuard = Math.max(0, this.enemyGuard - dt * 16);
    }

    // Guest pose heartbeat goes to the pinned host only.
    if (this.mode === 'online' && this.net.role === 'guest' && this.net.bout.canFight) {
      this.netSyncTimer -= dt;
      if (this.netSyncTimer <= 0) {
        this.netSyncTimer = 0.08;
        this.net.send({
          type:'pose',position:[this.playerPos.x,this.playerPos.y,this.playerPos.z],
          rotation:this.playerRig.root.rotation.y,blocking:this.playerHeldBlock,strongGuard:this.playerHeldStrongGuard,
        });
      }
    }

    if (this.p1FinisherWindowTimer > 0) {
      this.p1FinisherWindowTimer = Math.max(0, this.p1FinisherWindowTimer - dt);
      if (this.p1FinisherWindowTimer <= 0 && this.p1FinisherReady) {
        this.p1FinisherReady = false;
        this.p1ChainStage = 0;
      }
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        if (this.comboCount >= 3) this.sound.playComboBreak();
        this.comboCount = 0;
        this.p1ChainStage = 0;
        this.p1FinisherReady = false;
        this.p1FinisherWindowTimer = 0;
      }
    }
    if (this.enemyComboTimer > 0) {
      this.enemyComboTimer -= dt;
      if (this.enemyComboTimer <= 0) {
        this.enemyComboCount = 0;
        this.enemyLastPunches = [];
        this.enemyFinisherReady = false;
      }
    }

    if (this.bufferedTimer > 0) {
      this.bufferedTimer -= dt;
      if (this.bufferedTimer <= 0) this.bufferedMove = MoveType.NONE;
    }

    this.tryQueuedChi(nowMs);
    // No manual input ever enters the webcam/network hub, even if a room joins.
    const inputState = this.neutraliseRotatedInput(this.manualPractice && this.phase === GamePhase.TRAINING && this.mode === 'solo'
      ? this.practiceInput.poll(nowMs, this.canUsePracticeInput())
      : this.inputHub.poll(dt, nowMs));

    if (inputState.guardHeld && !this.playerHeldBlock) {
      this.sound.playGuardRaise(false);
      this.p1ParryTimer = PARRY_WINDOW_SEC;
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.BLOCK, this.playerPos, this.playerRig.root.rotation.y, true);
      }
      this.advanceDailyTrialStep(MoveType.BLOCK);
      this.recordCustomAbilityInput(MoveType.BLOCK);
      this.markTraining('block');
    } else if (!inputState.guardHeld && this.playerHeldBlock) {
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.BLOCK, this.playerPos, this.playerRig.root.rotation.y, false);
      }
    }
    this.playerHeldBlock = inputState.guardHeld;

    if (inputState.strongGuardHeld && !this.playerHeldStrongGuard) {
      this.sound.playGuardRaise(true);
      this.p1ParryTimer = PARRY_WINDOW_SEC;
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.STRONG_GUARD, this.playerPos, this.playerRig.root.rotation.y, true);
      }
      this.advanceDailyTrialStep(MoveType.STRONG_GUARD);
      this.recordCustomAbilityInput(MoveType.STRONG_GUARD);
      this.markTraining('strongGuard');
    } else if (!inputState.strongGuardHeld && this.playerHeldStrongGuard) {
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.STRONG_GUARD, this.playerPos, this.playerRig.root.rotation.y, false);
      }
    }
    this.playerHeldStrongGuard = inputState.strongGuardHeld;

    if (this.customSeqTimeoutTimer > 0) {
      this.customSeqTimeoutTimer -= dt;
      if (this.customSeqTimeoutTimer <= 0) {
        this.customSeqHistory = [];
        this.customProgressSnap = null;
      }
    }

    for (const ev of inputState.actions) {
      if (!ev.pressed) continue;
      if (ev.action === MoveType.BLOCK || ev.action === MoveType.STRONG_GUARD) continue;
      this.sound.unlock();
      this.queuePlayerAttack(ev.action);
    }

    const moveForward = inputState.moveZ;
    const moveStrafe = inputState.moveX;

    const toEnemy = this._scratchA.subVectors(this.enemyPos, this.playerPos).setY(0);
    const dist = Math.max(0.001, toEnemy.length());
    toEnemy.divideScalar(dist);
    const rightVec = this._scratchB.set(-toEnemy.z, 0, toEnemy.x);

    if (Math.hypot(moveForward, moveStrafe) > .2 && !this.playerHeldBlock && !this.playerHeldStrongGuard && this.playerMove === MoveType.NONE) this.markTraining('move');
    const playerMoveSpeed = this.playerMove !== MoveType.NONE || this.playerHeldBlock || this.playerHeldStrongGuard ? 0.6 : 2.9;
    this.playerPos.addScaledVector(toEnemy, moveForward * playerMoveSpeed * dt);
    this.playerPos.addScaledVector(rightVec, moveStrafe * playerMoveSpeed * 0.85 * dt);

    // Keep inside fighting ring
    const ringMax = ARENAS[this.arenaId].ringRadius - 0.55;
    if (this.playerPos.length() > ringMax) {
      this.playerPos.setLength(ringMax);
    }

    // Update player attack/hitstun/parry/dodge animation
    this.p1MoveSpd = 0;
    if (this.p1ParryAnimTimer > 0) {
      this.p1AnimState = 'parry';
      this.p1AnimP = 1 - this.p1ParryAnimTimer / 0.34;
    } else if (this.playerHitstunTimer > 0) {
      this.playerHitstunTimer = Math.max(0, this.playerHitstunTimer - (localActive?attackClock:dt));
      this.playerMoveLastTickMs=nowMs;
      this.p1AnimState = 'hit';
      this.p1AnimP = 1 - this.playerHitstunTimer / 0.25;
    } else if (this.p1DodgeTimer > 0 && this.playerMove === MoveType.NONE) {
      this.p1AnimState = this.p1DodgeSide === 'left' ? 'dodge_left' : 'dodge_right';
      this.p1AnimP = 1 - this.p1DodgeTimer / DODGE_DURATION_SEC;
    } else if (this.playerMove !== MoveType.NONE) {
      const animDt=localActive?localAttackElapsed(nowMs,this.playerMoveLastTickMs,attackClock):dt;
      this.playerMoveLastTickMs=nowMs;
      this.playerMoveTimer += animDt;
      const p = Math.min(1, this.playerMoveTimer / Math.max(0.01, this.playerMoveDuration));
      const isDodge =
        this.playerMove === MoveType.DODGE_LEFT || this.playerMove === MoveType.DODGE_RIGHT;
      if (!isDodge && !this.playerMoveHitDone && p >= 0.36) {
        this.playerMoveHitDone = true;
        this.resolvePlayerHit();
      }
      this.p1AnimState = this.p1MoveIsFinisher && !(this.playerMove === MoveType.HEAVY_STRIKE && this.gamePack === 'hand_combat')
        ? this.p1MoveBranch === 'tempest'
          ? 'finisher_tempest'
          : this.p1MoveBranch === 'seismic'
            ? 'finisher_seismic'
            : this.p1MoveBranch === 'solar'
              ? 'finisher_solar'
              : 'finisher'
        : this.playerRig.mapMoveToAnim(this.playerMove);
      this.p1AnimP = p;
      if (this.playerMoveTimer >= this.playerMoveDuration) {
        this.playerMove = MoveType.NONE;
        this.p1MoveIsFinisher = false;
        this.p1MoveBranch = 'none';
        if (this.bufferedMove !== MoveType.NONE) {
          const next = this.bufferedMove;
          this.bufferedMove = MoveType.NONE;
          this.executePlayerMove(next);
        }
      }
    } else if (this.playerHeldStrongGuard) {
      this.p1AnimState = 'strong_guard';
      this.p1AnimP = 1;
    } else if (this.playerHeldBlock) {
      this.p1AnimState = 'block';
      this.p1AnimP = 1;
    } else {
      const mag = Math.hypot(moveForward, moveStrafe);
      this.p1AnimState = mag > 0.1 ? 'walk' : 'idle';
      this.p1AnimP = 0;
      this.p1MoveSpd = mag;
    }
    this.playerRig.setMoveState(this.p1AnimState, this.p1AnimP, this.p1MoveSpd);

    // Update Opponent (Local 2P Keyboard Versus, Online P2P, OR Adaptive Combat AI)
    this.p2MoveSpd = 0;
    if (this.mode === 'versus' || this.mode === 'online') {
      this.enemyTelegraphKind = 'none';

      if (this.p2ParryAnimTimer > 0) {
        this.p2AnimState = 'parry';
        this.p2AnimP = 1 - this.p2ParryAnimTimer / 0.32;
      } else if (this.enemyHitstunTimer > 0) {
        this.enemyHitstunTimer = Math.max(0, this.enemyHitstunTimer - dt);
        this.p2AnimState = this.enemyAnimState === 'guard_break' ? 'guard_break' : 'hit';
        this.p2AnimP = 1 - Math.min(1, this.enemyHitstunTimer / 0.35);
      } else if (this.p2DodgeTimer > 0 && this.enemyMove === MoveType.NONE) {
        this.p2AnimState = this.p2DodgeSide === 'left' ? 'dodge_left' : 'dodge_right';
        this.p2AnimP = 1 - this.p2DodgeTimer / DODGE_DURATION_SEC;
      } else if (this.enemyMove !== MoveType.NONE) {
        this.enemyMoveTimer += dt;
        const p = Math.min(1, this.enemyMoveTimer / Math.max(0.01, this.enemyMoveDuration));
        const isDodge =
          this.enemyMove === MoveType.DODGE_LEFT || this.enemyMove === MoveType.DODGE_RIGHT;
        if (!isDodge && !this.enemyMoveHitDone && p >= 0.36) {
          this.enemyMoveHitDone = true;
          this.resolveEnemyAttack(this.enemyMove, this.enemyMoveIsFinisher);
        }
        this.p2AnimState = this.enemyMoveIsFinisher
          ? 'finisher'
          : this.enemyRig.mapMoveToAnim(this.enemyMove);
        this.p2AnimP = p;
        if (this.enemyMoveTimer >= this.enemyMoveDuration) {
          this.enemyMove = MoveType.NONE;
          this.enemyMoveIsFinisher = false;
        }
      } else if (this.enemyHeldStrongGuard) {
        this.p2AnimState = 'strong_guard';
        this.p2AnimP = 1;
      } else if (this.enemyHeldBlock) {
        this.p2AnimState = 'block';
        this.p2AnimP = 1;
      } else {
        this.p2AnimState = 'idle';
        this.p2AnimP = 0;
        this.p2MoveSpd = 0;
      }
      this.enemyRig.setMoveState(this.p2AnimState, this.p2AnimP, this.p2MoveSpd);
      this.enemyRig.setChiAura(chiAuraRatio(this.enemyChi,this.enemyChiReserve));
    } else if (STATIC_BETA && this.phase === GamePhase.TRAINING && !this.manualPractice) {
      this.enemyTelegraphKind = 'none';
      this.lastEnemyAiState = AIState.IDLE;
      this.enemyHitstunTimer = Math.max(0, this.enemyHitstunTimer - dt);
      this.p2AnimState = this.enemyHitstunTimer > 0 ? 'hit' : 'idle';
      this.p2AnimP = this.enemyHitstunTimer > 0 ? 1 - Math.min(1, this.enemyHitstunTimer / .35) : 0;
      this.enemyRig.setMoveState(this.p2AnimState, this.p2AnimP, 0);
      this.enemyRig.setChiAura(0);
    } else {
      const diffCfg = DIFFICULTIES[this.difficulty];
      const decision = this.ai.update(
        dt,
        this.playerPos.distanceTo(this.enemyPos),
        this.enemyHp / this.enemyMaxHp,
        this.playerHeldBlock || this.playerHeldStrongGuard,
        this.phase === GamePhase.TRAINING || this.mode === 'daily',
        diffCfg.aiSpeedMult,
        diffCfg.aiAggression,
        canCastChi(this.enemyChi,this.enemyChiReserve),
      );

      if (decision.bossPhase2Triggered) {
        this.bossCutsceneTimer = 2.0;
        this.camZoomBoost = 10.5;
        this.sound.setAmbianceIntensity('boss');
        this.sound.playBossSurge();
        this.triggerCallout('PHASE 2 · OBSIDIAN RAGE!');
        this.cinematicImpact('boss_surge', this._scratchA.copy(this.enemyPos).setY(1.2), 0xff4a2a);
        this.particles.spawnRing(this._scratchA, 0xff4a2a, 6.2);
        this.particles.spawnBurst(this._scratchA, 0xff6a2a, 34, 6.0, 1.4);
        this.replayRecorder.pushEvent({
          kind: 'boss_surge',
          x: this.enemyPos.x,
          y: 1.2,
          z: this.enemyPos.z,
          text: 'OBSIDIAN RAGE!',
          color: 0xff4a2a,
          callout: 'PHASE 2 · OBSIDIAN RAGE!',
        });
      }

      if (decision.state === AIState.TELEGRAPH) {
        this.enemyTelegraphKind =
          decision.move === MoveType.HEAVY_STRIKE ? 'heavy' : 'normal';
        this.enemyRig.setTelegraphColor(
          decision.move === MoveType.HEAVY_STRIKE ? 0xff3b2f : 0xffbe55,
        );
      } else if (decision.state === AIState.SPECIAL) {
        this.enemyTelegraphKind = 'special';
        this.enemyRig.setTelegraphColor(0xfff0b3);
      } else {
        this.enemyTelegraphKind = 'none';
      }

      if (decision.triggerTelegraphAudio) {
        this.sound.playTelegraph();
      }
      if (decision.executeAttack&&(decision.executeAttack!==MoveType.SPECIAL||this.spendEnemyChi())) {
        this.sound.playWhoosh(0.82);
        this.resolveEnemyAttack(decision.executeAttack, false);
      }

      // AI footwork
      const enemySpeed = this.enemyHitstunTimer > 0 ? 0 : 2.15;
      this.enemyPos.addScaledVector(toEnemy, -decision.desiredAdvance * enemySpeed * dt);
      if (this.enemyPos.length() > ringMax) {
        this.enemyPos.setLength(ringMax);
      }

      // Opponent animation state
      if (this.enemyHitstunTimer > 0) {
        this.enemyHitstunTimer = Math.max(0, this.enemyHitstunTimer - dt);
        this.p2AnimState = this.enemyAnimState === 'guard_break' ? 'guard_break' : 'hit';
        this.p2AnimP = 1 - Math.min(1, this.enemyHitstunTimer / 0.35);
      } else {
        const p = decision.stateElapsed / decision.stateDuration;
        let anim: typeof this.enemyAnimState = 'idle';
        if (decision.state === AIState.APPROACH) anim = 'walk';
        else if (decision.state === AIState.TELEGRAPH) anim = 'telegraph';
        else if (decision.state === AIState.DEFEND) anim = decision.move === MoveType.STRONG_GUARD ? 'strong_guard' : 'block';
        else if (decision.state === AIState.SPECIAL) anim = 'special';
        else if (decision.state === AIState.ATTACK) {
          anim = this.enemyRig.mapMoveToAnim(decision.move);
        }
        this.p2AnimState = anim;
        this.p2AnimP = p;
        this.p2MoveSpd = decision.state === AIState.APPROACH ? 1 : 0;
      }
      this.enemyRig.setMoveState(this.p2AnimState, this.p2AnimP, this.p2MoveSpd);

      this.lastEnemyAiState = decision.state;
      this.enemyRig.setChiAura(chiAuraRatio(this.enemyChi,this.enemyChiReserve));
    }

    // Maintain crisp sparring separation
    const sep = this.playerPos.distanceTo(this.enemyPos);
    if (sep < RING_FIGHT_DISTANCE_MIN) {
      const push = (RING_FIGHT_DISTANCE_MIN - sep) * 0.5;
      this.playerPos.addScaledVector(toEnemy, -push);
      this.enemyPos.addScaledVector(toEnemy, push);
    } else if (sep > RING_FIGHT_DISTANCE_MAX && this.phase === GamePhase.PLAYING) {
      this.enemyPos.addScaledVector(toEnemy, -dt * 1.4);
    }

    // Sync transforms facing each other
    this.playerRig.root.position.copy(this.playerPos);
    this.enemyRig.root.position.copy(this.enemyPos);
    this.playerRig.root.lookAt(this.enemyPos.x, 0, this.enemyPos.z);
    this.enemyRig.root.lookAt(this.playerPos.x, 0, this.playerPos.z);

    this.playerRig.setChiAura(chiAuraRatio(this.playerChi,this.playerChiReserve));

    this.playerRig.getHeadWorldPosition(this._headTargetA);
    this.enemyRig.getHeadWorldPosition(this._headTargetB);
    this.playerRig.setLookTarget(this._headTargetB);
    this.enemyRig.setLookTarget(this._headTargetA);

    this.playerRig.update(dt);
    this.enemyRig.update(dt);
    this.packVfx.beginCastFrame();
    {
      const dark=this.arenaId===ArenaId.DARK_ARENA;
      if(!this.playerMoveHitDone&&usesSpellProjectile(this.playerMove,GAME_PACKS[this.gamePack].projectileMode))this.packVfx.showCastSigil(this.playerMove,this.playerRig.getGloveWorldPosition(this.playerMove===MoveType.LEFT_PUNCH?'left':'right',this._scratchB),this.p1AnimP,dark);
      if(!this.enemyMoveHitDone&&usesSpellProjectile(this.enemyMove,GAME_PACKS[this.gamePack].projectileMode))this.packVfx.showCastSigil(this.enemyMove,this.enemyRig.getGloveWorldPosition(this.enemyMove===MoveType.LEFT_PUNCH?'left':'right',this._scratchB),this.p2AnimP,dark);
    }
    this.packVfx.update(dt, this.playerPos, this.enemyPos, this.particles,localActive?Math.min(.2,attackClock):dt);
    this.particles.update(dt, xb.core.camera.position);
    this.updateCamera(dt);
    this.captureReplayFrame(dt);

    // Throttle DOM HUD updates to ~20Hz so WebGL stays buttery smooth
    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.05) {
      this.hudThrottle = 0;
      this.pushHud();
    }
  }

  private currentReplayCast(): ReplayCast {
    const p1 = this.playerRig.getVrmInfo();
    const p2 = this.enemyRig.getVrmInfo();
    return { p1: p1 ? p1.digest : null, p2: p2 ? p2.digest : null };
  }

  private captureReplayFrame(dt: number, force = false): void {
    if (!this.replayRecorder.isActive()) return;
    this.replayRecorder.observeCast(this.currentReplayCast());
    this.replayRecorder.recordStep(
      dt,
      {
        round: this.roundNumber,
        roundTimer: this.roundTimer,
        banner: countdownLabel(this.mode === 'online' && this.net.role === 'guest' ? this.net.bout.countdown : this.localRoundCountdown) || this.roundBanner,
        combo: this.comboCount,
        enemyCombo: this.enemyComboCount,
        camZoom: this.camZoomBoost,
        shake: this.shakeIntensity,
        bossPhase2: this.arenaId === ArenaId.DARK_ARENA && this.ai.getPhase() === 2,
        spells: this.packVfx.captureSpellFrames(),
        p1: {
          x: this.playerPos.x,
          z: this.playerPos.z,
          yaw: this.playerRig.root.rotation.y,
          hp: this.playerHp,
          maxHp: PLAYER_MAX_HP,
          chi: this.playerChi,
          chiReserve:this.playerChiReserve,
          guard: this.playerGuard,
          anim: this.p1AnimState,
          animP: this.p1AnimP,
          speed: this.p1MoveSpd,
          rounds: this.playerRounds,
          hitFlash: this.p1HitFlashed,
        },
        p2: {
          x: this.enemyPos.x,
          z: this.enemyPos.z,
          yaw: this.enemyRig.root.rotation.y,
          hp: this.enemyHp,
          maxHp: this.enemyMaxHp,
          chi: this.enemyChi,
          chiReserve:this.enemyChiReserve,
          guard: this.enemyGuard,
          anim: this.p2AnimState,
          animP: this.p2AnimP,
          speed: this.p2MoveSpd,
          rounds: this.enemyRounds,
          hitFlash: this.p2HitFlashed,
        },
      },
      force,
    );
    this.p1HitFlashed = false;
    this.p2HitFlashed = false;
  }

  private async handleToggleReplayStar(id: string): Promise<void> {
    if (this.lastRecordedReplay?.id === id && !this.replayStore.getById(id)) {
      this.lastRecordedReplay.starred = true;
      await this.replayStore.save(this.lastRecordedReplay);
      this.lastReplaySaved = true;
    } else {
      await this.replayStore.toggleStar(id);
    }
    this.pushHud();
  }

  private startReplayPlayback(id: string): void {
    const replay =
      this.lastRecordedReplay?.id === id
        ? this.lastRecordedReplay
        : this.replayStore.getById(id);
    if (!replay || replay.keyframes.length === 0 || this.phase === GamePhase.REPLAY) return;

    const generation = ++this.replayGeneration;
    this.avatarSelection.invalidateAll();
    this.duelAvatar.release();
    this.replayOriginals = {
      p1: this.playerRig.detachVrm(false),
      p2: this.enemyRig.detachVrm(false),
    };
    this.p2CustomVrm = null;
    this.replayLoadAbort = new AbortController();
    this.replayCastLoading = true;
    this.replayCastNotice = 'Loading recorded fighters…';
    this.replayCastIssues.clear();

    this.replayReturnPhase =
      this.phase === GamePhase.VICTORY || this.phase === GamePhase.DEFEAT
        ? this.phase
        : GamePhase.TITLE;
    this.replayReturnArenaId = this.arenaId;
    this.particles.clear();
    this.packVfx.clear();
    this.activeReplay = replay;
    this.replayTime = 0;
    this.replayCapture.restore();
    this.replayPlaying = false;
    this.replaySpeed = 1;
    this.replayCameraAngle = 'director';
    this.replayLastFrameIdx = -1;
    this.replayDirectorTimer = 0;
    this.replayDirectorMode = 'neutral';
    this.replayDirectorShot = 'Sideline';

    // Build timeline highlight markers (round transitions, parries, specials, finishers, KOs)
    const markers: ReplayMarkerPoint[] = [];
    let lastRound = 0;
    for (const kf of replay.keyframes) {
      if (kf.round !== lastRound) {
        lastRound = kf.round;
        markers.push({
          timeSec: kf.t,
          kind: 'round',
          label: `R${kf.round}`,
        });
      }
      if (kf.events) {
        for (const ev of kf.events) {
          if (
            ev.kind === 'parry' ||
            ev.kind === 'special' ||
            ev.kind === 'finisher' ||
            ev.kind === 'ko'
          ) {
            markers.push({
              timeSec: kf.t,
              kind: ev.kind,
              label:
                ev.kind === 'parry'
                  ? 'Parry'
                  : ev.kind === 'special'
                    ? 'Special'
                    : ev.kind === 'finisher'
                      ? 'Finisher'
                      : 'K.O.',
            });
          }
        }
      }
    }
    this.replayMarkers = markers;

    // Load replay arena & player visual palette cleanly
    if (this.arenaId !== replay.arenaId) {
      this.loadArena(replay.arenaId, false);
    }
    const style = STYLES[replay.styleId] ?? STYLES[this.styleId];
    this.playerRig.setCustomPalette(
      replay.playerGi,
      replay.playerWrap,
      style.gloveColor,
      style.auraColor,
    );
    this.playerRig.setGamePack(replay.gamePack);
    this.enemyRig.setGamePack(replay.gamePack);
    this.enemyRig.root.visible = true;
    this.playerRig.root.visible = true;

    this.phase = GamePhase.REPLAY;
    this.sound.setAmbianceIntensity('combat');
    this.applyReplaySample(0, true);
    this.pushHud();
    void this.prepareReplayCast(replay, generation, this.replayLoadAbort.signal);
  }

  private retryReplayCast(): void {
    if (this.phase !== GamePhase.REPLAY || !this.activeReplay || this.replayCastLoading) return;
    const slots = [...this.replayCastIssues].filter(([, issue]) => issue.retryable).map(([slot]) => slot);
    if (!slots.length) return;
    this.replayLoadAbort?.abort();
    this.replayLoadAbort = new AbortController();
    this.replayCastLoading = true;
    this.replayPlaying = false;
    this.replayCapture.restore();
    this.replayCastNotice = 'Retrying recorded fighters…';
    this.particles.clear();
    this.packVfx.clear();
    this.replayTime = 0;
    this.replayLastFrameIdx = -1;
    this.replayDirectorTimer = 0;
    this.applyReplaySample(0, true);
    this.pushHud();
    void this.prepareReplayCast(this.activeReplay, ++this.replayGeneration, this.replayLoadAbort.signal, slots);
  }

  private async prepareReplayCast(
    replay: SavedReplay, generation: number, signal: AbortSignal,
    slots: readonly ReplaySlot[] = ['p1', 'p2'],
  ): Promise<void> {
    const current = () => this.phase === GamePhase.REPLAY &&
      generation === this.replayGeneration && !this.renderQualityDisposed && !signal.aborted;
    const notice = (message: string) => {
      if (current() && message !== this.replayCastNotice) {
        this.replayCastNotice = message;
        this.pushHud();
      }
    };
    for (const slot of slots) {
      if (!current()) return;
      const label = slot === 'p1' ? 'Fighter 1' : 'Fighter 2';
      const original = this.replayOriginals?.[slot] ?? null;
      let issue = { message: 'Original unavailable or unrecorded', retryable: false };
      notice(`Checking ${label}…`);
      const result = await resolveReplayAvatar(replay.cast?.[slot], original, async digest => {
        try {
          // Only known same-origin bundles and locally saved slots may be opened.
          const { VrmAvatarController, MAX_VRM_BYTES } = await import('./vrmAvatar.ts');
          const bundled = BUNDLED_REPLAY_CAST[digest];
          if (!current()) return null;
          if (bundled) {
            let lastProgress = -1;
            const buffer = await downloadReplayAsset(bundled, {
              signal, maxBytes: MAX_VRM_BYTES,
              onBytes: bytes => {
                // Half-MiB display steps avoid repeatedly redrawing the HUD.
                const progress = Math.floor(bytes / (512 * 1024));
                if (progress === lastProgress) return;
                lastProgress = progress;
                notice(`Downloading ${label}: ${(progress / 2).toFixed(1)} MiB · Exit to cancel`);
              },
            });
            if (!current()) return null;
            notice(`Verifying ${label}…`);
            if (await avatarDigest(buffer) !== digest) throw new ReplayAssetError('integrity', 'Model identity could not be verified');
            if (!current()) return null;
            notice(`Preparing ${label}…`);
            return await VrmAvatarController.loadFromBuffer(buffer, bundled.split('/').pop()!);
          }
          const record = await this.vrmStore.loadSlot(slot);
          if (!current() || !record?.buffer || record.buffer.byteLength > MAX_VRM_BYTES ||
            await avatarDigest(record.buffer) !== digest) return null;
          if (!current()) return null;
          notice(`Preparing saved ${label}…`);
          return await VrmAvatarController.loadFromBuffer(record.buffer, record.fileName);
        } catch (error) {
          if (error instanceof ReplayAssetError) {
            issue = { message: error.message, retryable: error.retryable };
          } else {
            issue = { message: 'Could not prepare model', retryable: false };
          }
          return null;
        }
      }, current);
      if (!current()) {
        if (result.avatar && result.avatar !== original) result.avatar.dispose();
        return;
      }
      if (result.avatar) {
        const rig = slot === 'p1' ? this.playerRig : this.enemyRig;
        try {
          result.avatar.applyTextureQuality(this.vrmTextureQuality);
          rig.attachVrm(result.avatar);
        } catch {
          rig.detachVrm(false);
          if (result.avatar !== original) result.avatar.dispose();
          this.replayCastIssues.set(slot, { message: 'Could not render model', retryable: false });
          continue;
        }
      }
      if (result.exact) this.replayCastIssues.delete(slot);
      else this.replayCastIssues.set(slot, issue);
    }
    if (!current()) return;
    this.replayCastLoading = false;
    this.replayCastNotice = this.replayCastIssues.size
      ? [...this.replayCastIssues].map(([slot, issue]) => `${slot === 'p1' ? 'Fighter 1' : 'Fighter 2'}: ${issue.message}`).join(' · ') +
        '. Showing substitutes; clean view disabled.'
      : '';
    this.replayPlaying = true;
    this.applyReplaySample(0, true);
    this.pushHud();
  }

  private releaseReplayCast(restore: boolean): void {
    this.replayGeneration++;
    this.replayLoadAbort?.abort();
    this.replayLoadAbort = null;
    const originals = this.replayOriginals;
    this.replayOriginals = null;
    if (!originals) return;
    for (const slot of ['p1', 'p2'] as const) {
      const rig = slot === 'p1' ? this.playerRig : this.enemyRig;
      const avatar = rig.detachVrm(false);
      if (avatar && avatar !== originals[slot]) avatar.dispose();
      if (!restore) originals[slot]?.dispose();
    }
    if (restore) {
      if (originals.p1) this.playerRig.attachVrm(originals.p1);
      // Arena rebuilding occurs before the original opponent is reattached.
      this.p2CustomVrm = originals.p2;
    }
  }

  private seekReplay(timeSec: number): void {
    this.arena?.finish?.reset();
    if (!this.activeReplay || this.phase !== GamePhase.REPLAY || this.replayCastLoading) return;
    this.particles.clear();
    this.fightCamera.reset();
    this.shakeIntensity = this.camZoomBoost = 0;
    this.replayTime = Math.max(0, Math.min(this.activeReplay.durationSec, timeSec));
    const sampled = sampleReplayAt(this.activeReplay, this.replayTime);
    this.replayLastFrameIdx = sampled.index;
    this.applyReplaySample(this.replayTime, true);
    this.pushHud();
  }

  private exitReplayPlayback(): void {
    if (this.phase !== GamePhase.REPLAY) return;
    this.packVfx.clear();
    this.particles.clear();
    this.replayCapture.restore();
    this.releaseReplayCast(true);
    this.replayCastLoading = false;
    this.replayCastNotice = '';
    this.replayCastIssues.clear();
    this.activeReplay = null;
    this.replayMarkers = [];
    this.sound.setAmbianceIntensity('calm');
    const originalOpponent = this.p2CustomVrm;
    this.p2CustomVrm = null;
    if (this.arenaId !== this.replayReturnArenaId) {
      this.loadArena(this.replayReturnArenaId, false);
    }
    this.p2CustomVrm = originalOpponent;
    if (originalOpponent) this.enemyRig.attachVrm(originalOpponent);
    this.applyPlayerCustomization();
    this.playerRig.setGamePack(this.gamePack);
    this.enemyRig.setGamePack(this.gamePack);
    this.resetPositions();
    this.phase = this.replayReturnPhase;
    if (this.phase === GamePhase.TITLE) this.applyStagedVrms();
    void this.syncDefaultVrm('p1');
    void this.syncDefaultVrm('p2');
    this.pushHud();
  }

  private triggerReplayEvent(ev: ReplayEvent): void {
    this._scratchA.set(ev.x, ev.y, ev.z);
    this.cinematicImpact(ev.kind, this._scratchA, ev.color, this.activeReplay?.gamePack ?? this.gamePack, ev.spell);
    if (ev.kind === 'gong') {
      this.sound.playGong(true);
      if (ev.callout) this.triggerCallout(ev.callout);
      return;
    }
    if (ev.kind === 'boss_surge') {
      this.sound.setAmbianceIntensity('boss');
      this.sound.playBossSurge();
      this.particles.spawnRing(this._scratchA, ev.color ?? 0xff4a2a, 6.2);
      this.particles.spawnBurst(this._scratchA, 0xff6a2a, 28, 5.8, 1.3);
      if (ev.callout) this.triggerCallout(ev.callout);
      return;
    }
    if (ev.kind === 'special') {
      this.sound.playSpecial();
      this.particles.spawnRing(this._scratchA, ev.color ?? 0xf7dc9b, 5.4);
      if (ev.callout) this.triggerCallout(ev.callout);
      return;
    }
    if (ev.kind === 'ko') {
      this.sound.playKo();
      this.particles.spawnRing(this._scratchA, 0xffd166, 5.0);
      this.particles.spawnBurst(this._scratchA, 0xff6e4a, 24, 5.2, 1.2);
      this.spawnWorldPopup(this._scratchA, ev.text, 'finisher', ev.sub);
      if (ev.callout) this.triggerCallout(ev.callout);
      return;
    }

    this.spawnWorldPopup(this._scratchA, ev.text, ev.kind, ev.sub);
    if (ev.callout) this.triggerCallout(ev.callout);

    if (ev.kind === 'parry') {
      this.sound.playParry(ev.pan ?? 0);
      this.particles.spawnBurst(this._scratchA, 0xfff0b3, 20, 4.6, 1.0);
      this.particles.spawnRing(this._scratchA, 0xfff0b3, 3.6);
      if (this.replayCameraAngle === 'director') {
        this.replayDirectorMode = 'shoulder';
        this.replayDirectorShot = 'Parry Angle';
        this.replayDirectorTimer = 1.6;
      }
    } else if (ev.kind === 'slip') {
      this.sound.playDodge(ev.pan ?? 0);
    } else if (ev.kind === 'block') {
      this.sound.playBlock(false, ev.pan ?? 0);
      this.particles.spawnBurst(this._scratchA, ev.color ?? 0x70d0ff, 10, 3.2, 0.8);
    } else if (ev.kind === 'break') {
      this.sound.playGuardBreak();
      this.particles.spawnBurst(this._scratchA, 0xff8f3a, 22, 5.0, 1.15);
      this.particles.spawnRing(this._scratchA, 0xff8f3a, 4.0);
    } else if (ev.kind === 'finisher') {
      this.sound.playFinisher(0);
      this.particles.spawnBurst(this._scratchA, ev.color ?? 0xffd166, 26, 5.5, 1.3);
      this.particles.spawnRing(this._scratchA, 0xffd166, 4.8);
      if (this.replayCameraAngle === 'director') {
        this.replayDirectorMode = 'push_p1';
        this.replayDirectorShot = 'Hero Low-Angle';
        this.replayDirectorTimer = 1.8;
      }
    } else {
      this.sound.playHit(ev.kind === 'crit' ? 'heavy' : 'right', 2, ev.pan ?? 0);
      this.particles.spawnBurst(this._scratchA, ev.color ?? 0xffbe55, 14, 4.0, 0.9);
    }
  }

  private applyReplaySample(timeSec: number, suppressEvents: boolean): void {
    if (!this.activeReplay) return;
    const { frame, index } = sampleReplayAt(this.activeReplay, timeSec);

    if (!suppressEvents && index > this.replayLastFrameIdx) {
      const start = Math.max(0, this.replayLastFrameIdx + 1);
      for (let i = start; i <= index; i++) {
        const kf = this.activeReplay.keyframes[i];
        if (kf?.events) {
          for (const ev of kf.events) {
            this.triggerReplayEvent(ev);
          }
        }
      }
    }
    this.replayLastFrameIdx = index;

    this.playerPos.set(frame.p1.x, 0, frame.p1.z);
    this.enemyPos.set(frame.p2.x, 0, frame.p2.z);
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = frame.p1.yaw;
    this.enemyRig.root.position.copy(this.enemyPos);
    this.enemyRig.root.rotation.y = frame.p2.yaw;

    this.playerRig.setMoveState(frame.p1.anim, frame.p1.animP, frame.p1.speed, timeSec, replayFootworkAt(this.activeReplay,index,timeSec,'p1',frame.p1.yaw));
    this.playerRig.setChiAura(frame.p1.chiReserve?1:frame.p1.chi/MAX_CHI);
    if (frame.p1.hitFlash && !suppressEvents) this.playerRig.triggerHitFlash(1.0);

    this.enemyRig.setMoveState(frame.p2.anim, frame.p2.animP, frame.p2.speed, timeSec, replayFootworkAt(this.activeReplay,index,timeSec,'p2',frame.p2.yaw));
    this.enemyRig.setChiAura(frame.p2.chiReserve?1:frame.p2.chi/MAX_CHI);
    this.packVfx.syncReplaySpells(frame.spells,this.playerPos,this.enemyPos);
    if (frame.p2.hitFlash && !suppressEvents) this.enemyRig.triggerHitFlash(1.0);

    this.replayP1Hp = frame.p1.hp;
    this.replayP1MaxHp = frame.p1.maxHp;
    this.replayP1Chi = frame.p1.chi;
    this.replayP1Guard = frame.p1.guard;
    this.replayP1Rounds = frame.p1.rounds;

    this.replayP2Hp = frame.p2.hp;
    this.replayP2MaxHp = frame.p2.maxHp;
    this.replayP2Chi = frame.p2.chi;
    this.replayP2Guard = frame.p2.guard;
    this.replayP2Rounds = frame.p2.rounds;

    this.replayRoundNum = frame.round;
    this.replayTimerSec = frame.roundTimer;
    this.replayRoundBanner = frame.banner;
    this.replayComboCount = frame.combo;
    this.replayBossPhase2 = !!frame.bossPhase2;
    this.camZoomBoost = Math.max(this.camZoomBoost, frame.camZoom);
    if (!suppressEvents) {
      this.shakeIntensity = Math.max(this.shakeIntensity, frame.shake);
    }

    if (this.replayCameraAngle === 'director') {
      if (frame.banner) {
        this.replayDirectorMode = 'ko_orbit';
        this.replayDirectorShot = 'KO Orbit';
      } else if (this.replayDirectorTimer <= 0) {
        if (frame.p1.anim === 'special' || frame.p1.anim === 'finisher') {
          this.replayDirectorMode = 'push_p1';
          this.replayDirectorShot = 'Hero Low-Angle';
          this.replayDirectorTimer = 1.8;
        } else if (frame.p2.anim === 'special' || frame.p2.anim === 'finisher' || frame.bossPhase2) {
          this.replayDirectorMode = 'push_p2';
          this.replayDirectorShot = 'Rival Push-In';
          this.replayDirectorTimer = 1.6;
        } else {
          const cycle = Math.floor(timeSec / 4.2) % 3;
          if (cycle === 0) {
            this.replayDirectorMode = 'neutral';
            this.replayDirectorShot = 'Sideline Cut';
          } else if (cycle === 1) {
            this.replayDirectorMode = 'shoulder';
            this.replayDirectorShot = 'Shoulder Cam';
          } else {
            this.replayDirectorMode = 'ko_orbit';
            this.replayDirectorShot = 'Crane Orbit';
          }
          this.replayDirectorTimer = 1.4;
        }
      }
    } else {
      this.replayDirectorShot =
        this.replayCameraAngle === 'broadcast'
          ? 'Broadcast'
          : this.replayCameraAngle === 'low_hero'
            ? 'Low Hero'
            : this.replayCameraAngle === 'orbit'
              ? '360° Orbit'
              : 'Over-Shoulder';
    }
  }

  private updateReplayPlayback(dt: number): void {
    if (!this.activeReplay) {
      this.exitReplayPlayback();
      return;
    }
    if (this.replayDirectorTimer > 0) {
      this.replayDirectorTimer = Math.max(0, this.replayDirectorTimer - dt);
    }

    const playDt = this.replayPlaying ? dt * this.replaySpeed : 0;
    if (this.replayPlaying) {
      this.replayTime = Math.min(this.activeReplay.durationSec, this.replayTime + playDt);
      this.applyReplaySample(this.replayTime, false);
      if (this.replayTime >= this.activeReplay.durationSec) {
        this.replayPlaying = false;
      }
    } else {
      this.applyReplaySample(this.replayTime, true);
    }

    const rigDt = this.replayPlaying ? Math.min(0.05, Math.max(0.002, playDt)) : 0.0001;
    this.playerRig.update(rigDt);
    this.enemyRig.update(rigDt);
    this.particles.update(this.replayPlaying ? Math.max(dt * 0.5, playDt) : dt * 0.2, xb.core.camera.position);
    this.updateCamera(dt);

    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.05) {
      this.hudThrottle = 0;
      this.pushHud();
    }
  }

  private updatePlayerExploration(dt: number): void {
    const input = this.inputHub.poll(dt, performance.now());
    const f = input.moveZ;
    const s = input.moveX;

    if (f !== 0 || s !== 0) {
      const len = Math.hypot(f, s);
      const vx = (s / len) * 4.2;
      const vz = (-f / len) * 4.2;
      this.playerPos.x += vx * dt;
      this.playerPos.z += vz * dt;
      const maxExplore = ARENAS[this.arenaId].ringRadius + 3.8;
      if (this.playerPos.length() > maxExplore) {
        this.playerPos.setLength(maxExplore);
      }
      this.playerRig.root.position.copy(this.playerPos);
      this.playerRig.root.rotation.y = Math.atan2(vx, vz);
      this.playerRig.setMoveState('walk', 0, 1);
    } else {
      this.playerRig.setMoveState('idle', 0, 0);
    }

    // Check realm portal proximity
    if (this.arena) {
      for (const p of this.arena.portals) {
        if (this.playerPos.distanceTo(p.position) < 1.35) {
          if (this.save.unlockedArenas.includes(p.targetArena)) {
            this.loadArena(p.targetArena);
            this.triggerCallout(ARENAS[p.targetArena].name.toUpperCase());
            this.pushHud();
            break;
          } else {
            this.triggerCallout(`WIN ${ARENAS[p.targetArena].unlockWins} DUEL TO UNLOCK`);
          }
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    const cam = xb.core.camera;
    if (!(cam instanceof THREE.PerspectiveCamera)) return;
    const reduced = this.cameraMotionPreference.matches;
    const effects = { zoom: this.camZoomBoost, shake: this.shakeIntensity, reduced,
      smooth: this.save.graphicsProfile === 'smooth' };
    this.camZoomBoost = Math.max(0, this.camZoomBoost - dt * 14);
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.15);
    let shotKind = 'combat';
    let adaptive = false;
    this.cameraPoints.length = 0;
    if (this.phase === GamePhase.REPLAY) {
      const midX = (this.playerPos.x + this.enemyPos.x) * 0.5;
      const midZ = (this.playerPos.z + this.enemyPos.z) * 0.5;
      const mode: string =
        this.replayCameraAngle === 'director'
          ? this.replayDirectorMode
          : this.replayCameraAngle;

      shotKind = 'replay';
      if (reduced || mode === 'broadcast' || mode === 'sideline') {
        this.cameraPoints.push(this.playerPos, this.enemyPos);
        adaptive = true;
      } else if (mode === 'low_hero' || mode === 'push_p1') {
        // Dramatic low-angle push-in beside Player 1 looking past into opponent
        this._scratchA.subVectors(this.enemyPos, this.playerPos).setY(0).normalize();
        this._scratchB.set(-this._scratchA.z, 0, this._scratchA.x);
        this._camTarget
          .copy(this.playerPos)
          .addScaledVector(this._scratchA, -1.95)
          .addScaledVector(this._scratchB, 1.35)
          .setY(1.02);
        this._camLook.set(midX, 1.32, midZ);
      } else if (mode === 'push_p2') {
        this._scratchA.subVectors(this.playerPos, this.enemyPos).setY(0).normalize();
        this._scratchB.set(-this._scratchA.z, 0, this._scratchA.x);
        this._camTarget
          .copy(this.enemyPos)
          .addScaledVector(this._scratchA, -2.05)
          .addScaledVector(this._scratchB, -1.3)
          .setY(1.12);
        this._camLook.set(midX, 1.34, midZ);
      } else if (mode === 'orbit' || mode === 'ko_orbit') {
        const ang = this.replayTime * 0.65 + 0.5;
        const radius = mode === 'ko_orbit' ? 3.9 : 4.6;
        this._camTarget.set(
          midX + Math.sin(ang) * radius,
          1.95 + Math.sin(this.replayTime * 0.9) * 0.35,
          midZ + Math.cos(ang) * radius,
        );
        this._camLook.set(midX, 1.28, midZ);
      } else if (mode === 'shoulder') {
        this._scratchA.subVectors(this.enemyPos, this.playerPos).setY(0).normalize();
        this._scratchB.set(-this._scratchA.z, 0, this._scratchA.x);
        this._camTarget
          .copy(this.playerPos)
          .addScaledVector(this._scratchA, -2.25)
          .addScaledVector(this._scratchB, 0.95)
          .setY(1.72);
        this._camLook.set(this.enemyPos.x, 1.28, this.enemyPos.z);
      } else {
        // Sideline Broadcast / Director Neutral
        this.cameraPoints.push(this.playerPos, this.enemyPos);
        adaptive = true;
      }
    } else if (this.phase === GamePhase.TITLE && (reduced || cam.aspect < .8)) {
      shotKind = 'title';
      this.cameraPoints.push(this.playerPos, this.enemyPos);
      adaptive = true;
    } else if (this.phase === GamePhase.TITLE) {
      shotKind = 'title';
      const orbitA = this.simTime * 0.22;
      this._camTarget.set(Math.sin(orbitA) * 5.6, 2.55, Math.cos(orbitA) * 5.6);
      this._camLook.set(0, 1.2, 0);
    } else if (this.phase === GamePhase.VICTORY && (reduced || cam.aspect < .8)) {
      shotKind = 'victory';
      this.cameraPoints.push(this.playerPos);
      adaptive = true;
    } else if (this.phase === GamePhase.VICTORY) {
      shotKind = 'victory';
      // Sweeping slow-motion low-angle hero orbit framing both the winner and skyward fireworks
      const orbitA = this.victoryOrbitAngle + this.victoryTime * 0.34;
      const radius = 4.6 + Math.sin(this.victoryTime * 0.6) * 0.45;
      const camY = 1.65 + Math.sin(this.victoryTime * 0.45) * 0.38;
      this._camTarget.set(
        this.playerPos.x + Math.sin(orbitA) * radius,
        camY,
        this.playerPos.z + Math.cos(orbitA) * radius,
      );
      this._camLook.set(this.playerPos.x, 2.05, this.playerPos.z);
    } else if (this.bossCutsceneTimer > 0 && !reduced) {
      shotKind = 'boss';
      // Dramatic low-angle push-in onto Boss Vaelor entering Phase 2
      this._camTarget.set(this.enemyPos.x + 2.4, 1.85, this.enemyPos.z + 2.6);
      this._camLook.set(this.enemyPos.x, 1.45, this.enemyPos.z);
    } else if (this.phase === GamePhase.EXPLORE) {
      shotKind = 'explore';
      this._camTarget.set(this.playerPos.x, 3.3, this.playerPos.z + 5.8);
      this._camLook.set(this.playerPos.x, 1.1, this.playerPos.z - 0.8);
    } else if (this.mode === 'server_arena') {
      // Frame the rendered positions, not the jittery network snapshots.
      // Include every surviving fighter, including for spectator cameras.
      const srv = this.authClient.getSnapshot();
      for (const f of srv.fighters) {
        if (f.ko) continue;
        this.cameraPoints.push(f.id === srv.selfId ? this.playerPos :
          this.remotePositions.get(f.id) ?? f);
      }
      adaptive = true;
    } else {
      this.cameraPoints.push(this.playerPos, this.enemyPos);
      adaptive = true;
    }

    const fpv=adaptive&&shotKind==='combat'&&this.save.fightViewpoint==='first-person'&&this.playerRig.root.visible&&
      !(this.mode==='server_arena'&&this.authClient.getSnapshot().selfTeam==='spectator')&&
      !(xb.core.renderer instanceof THREE.WebGLRenderer&&xb.core.renderer.xr.isPresenting);
    this.playerRig.setFirstPersonView(fpv);
    const near=fpv ? .035 : this.baseCamNear;
    if(cam.near!==near){cam.near=near;cam.updateProjectionMatrix();}
    if(fpv){
      this.playerRig.getHeadWorldPosition(this._camTarget);
      this.playerRig.root.getWorldDirection(this._scratchA);
      const rival=this.mode==='server_arena'?(this.cameraPoints.find(p=>p!==this.playerPos)??this.enemyPos):this.enemyPos;
      this.fightCamera.firstPerson(cam,this._camTarget,rival,this._scratchA,dt);
    } else if (adaptive) {
      this.fightCamera.frame(cam, this.cameraPoints, dt, this.baseCamFov, effects, shotKind + '-framed', shotKind === 'combat' && this.save.fightViewpoint!=='first-person' ? this.save.fightViewpoint : 'adaptive', this.arena?.cameraClearance);
    } else {
      this.fightCamera.shot(cam, this._camTarget, this._camLook, dt, this.baseCamFov, effects, shotKind);
    }
    if (this.arena?.finish) {
      const renderer=xb.core.renderer;
      const pixels=renderer instanceof THREE.WebGLRenderer&&this.save.graphicsProfile==='cinematic'
        ? renderer.getDrawingBufferSize(this.finishBufferSize).x*this.finishBufferSize.y : 0;
      const rival = this.mode === 'server_arena' ? this.remoteRigs.values().next().value : this.enemyRig;
      this.arena.finish.update(this.simTime, this.cameraFrameDt, this.save.graphicsProfile, xb.core.camera,
        this.playerRig, rival, !document.hidden && !this.settingsOpen &&
          (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING ||
           this.phase === GamePhase.REPLAY || this.phase === GamePhase.EXPLORE),
        !(renderer instanceof THREE.WebGLRenderer) || renderer.xr.isPresenting,pixels);
    }
  }

  private launchVictoryFirework(openingSalvo: boolean): void {
    const palettes = [
      [0xf7dc9b, 0xffbe55, 0xff6e4a], // Gold & ember
      [0x5fb8ff, 0xa8e0ff, 0xf7dc9b], // Azure & gold
      [0x38d9a9, 0x9bf2d3, 0xffffff], // Jade & white
      [0xff6952, 0xffd166, 0xff9ec4], // Crimson & sakura
    ];
    const shells = openingSalvo ? 3 : 1;
    for (let i = 0; i < shells; i++) {
      const angle = this.victoryOrbitAngle + Math.PI + (Math.random() - 0.5) * 2.2;
      const dist = 3.2 + Math.random() * 4.8;
      const height = 3.6 + Math.random() * 2.6;
      this._scratchA.set(
        this.playerPos.x + Math.sin(angle) * dist,
        height,
        this.playerPos.z + Math.cos(angle) * dist,
      );
      const pal = palettes[(this.fireworkCount + i) % palettes.length];
      this.particles.spawnFirework(this._scratchA, pal, openingSalvo ? 48 : 58);
    }
    this.fireworkCount += shells;
    this.sound.playFireworkPop();
  }

  private pushHud(): void {
    // Multiplayer profile setup can synchronously emit a status update before
    // the HUD is constructed. Ignore that early notification; init() sends a
    // complete snapshot once the UI is ready.
    if (!this.hud || this.renderQualityDisposed) return;
    const gSnap = this.gesture?.getSnapshot();
    const isRep = this.phase === GamePhase.REPLAY && !!this.activeReplay;
    const remainingCountdown = this.phase === GamePhase.PLAYING
      ? (this.mode === 'server_arena' ? this.authClient.getSnapshot().roundCountdown :
        this.mode === 'online' && this.net.role === 'guest' ? this.net.bout.countdown : this.localRoundCountdown)
      : 0;
    const snapshot: CombatSnapshot = {
      duelChat:DIRECT_P2P_BETA&&this.mode==='online'&&!isRep?this.net.getDuelChatSnapshot():undefined,
      phase: this.phase,
      mode: isRep && this.activeReplay ? this.activeReplay.mode : this.mode,
      difficulty: isRep && this.activeReplay ? this.activeReplay.difficulty : this.difficulty,
      arenaId: isRep && this.activeReplay ? this.activeReplay.arenaId : this.arenaId,
      styleId: isRep && this.activeReplay ? this.activeReplay.styleId : this.styleId,
      playerHp: isRep ? this.replayP1Hp : this.playerHp,
      playerMaxHp: isRep ? this.replayP1MaxHp : PLAYER_MAX_HP,
      playerChi: isRep ? this.replayP1Chi : this.playerChi,
      playerChiReserve:!isRep&&this.playerChiReserve,
      enemyHp: isRep ? this.replayP2Hp : this.enemyHp,
      enemyMaxHp: isRep ? this.replayP2MaxHp : this.enemyMaxHp,
      enemyChi: isRep ? this.replayP2Chi : this.enemyChi,
      enemyChiReserve:!isRep&&this.enemyChiReserve,
      enemyAiState: this.lastEnemyAiState,
      enemyPhase: isRep ? (this.replayBossPhase2 ? 2 : 1) : this.ai.getPhase(),
      enemyTelegraphKind: isRep ? 'none' : this.enemyTelegraphKind,
      bossCutsceneActive: isRep ? false : this.bossCutsceneTimer > 0,
      roundNumber: isRep ? this.replayRoundNum : this.roundNumber,
      playerRounds: isRep ? this.replayP1Rounds : this.playerRounds,
      enemyRounds: isRep ? this.replayP2Rounds : this.enemyRounds,
      roundsToWin: ROUNDS_TO_WIN,
      roundCountdown: remainingCountdown,
      roundBanner: isRep ? this.replayRoundBanner : countdownLabel(remainingCountdown) || this.roundBanner,
      roundTimer: isRep ? this.replayTimerSec : this.roundTimer,
      comboCount: isRep ? this.replayComboCount : this.comboCount,
      enemyComboCount: this.enemyComboCount,
      score: isRep && this.activeReplay ? this.activeReplay.score : this.score,
      hitsLanded: this.hitsLanded,
      hitsBlocked: this.hitsBlocked,
      callout: this.callout,
      calloutId: this.calloutId,
      cameraStatus: this.cameraStatus,
      cameraTiming: this.gesture?.getTiming?.(),
      renderTiming: this.cameraRenderPacer.getTiming(performance.now()),
      lastFightTracking: this.lastFightTracking,
      cameraReady: this.cameraUsable(),
      cameraWaiting: !!this.pendingCameraAction || this.cameraPausePhase !== null,
      publicFighterStatus: this.publicFighterStatus,
      gestureLabel: this.gestureLabel || gSnap?.label || 'Idle',
      handsDetected: gSnap?.handsDetected ?? 0,
      leftSpeed: gSnap?.leftSpeed ?? 0,
      rightSpeed: gSnap?.rightSpeed ?? 0,
      leftPower: gSnap?.leftPower ?? 0,
      rightPower: gSnap?.rightPower ?? 0,
      leftPose: gSnap?.leftPose ?? 'none',
      rightPose: gSnap?.rightPose ?? 'none',
      leftCurlRatio: gSnap?.leftCurlRatio ?? 0,
      rightCurlRatio: gSnap?.rightCurlRatio ?? 0,
      avgHandScale: gSnap?.avgHandScale ?? 0,
      frameLuma: gSnap?.frameLuma ?? 0.5,
      peakThrustVel: gSnap?.peakThrustVel ?? 0,
      p1FinisherReady: isRep ? false : this.p1FinisherReady,
      p2FinisherReady: isRep ? false : this.enemyFinisherReady,
      p1ComboRoute: isRep ? 0 : this.p1FinisherReady ? 3 : Math.min(3, this.p1ChainStage),
      p1FinisherBranch: isRep ? 'none' : this.p1MoveBranch,
      p1FinisherWindow:
        isRep || !this.p1FinisherReady
          ? 0
          : Math.max(0, Math.min(1, this.p1FinisherWindowTimer / 2.6)),
      playerGuard: isRep ? this.replayP1Guard : this.playerGuard,
      enemyGuard: isRep ? this.replayP2Guard : this.enemyGuard,
      arcadeStage: this.arcadeStage,
      arcadeTotalStages: ARENA_ORDER.length,
      playerDamageFlash: isRep ? 0 : this.playerDamageFlash,
      vrmP1Name: isRep && this.activeReplay ? this.activeReplay.playerName : this.playerRig?.getVrmInfo()?.name ?? '',
      vrmP2Name: isRep && this.activeReplay ? this.activeReplay.opponentName : this.p2CustomVrm?.info.name ?? this.enemyRig?.getVrmInfo()?.name ?? '',
      vrmP1Meta: (() => {
        const info = this.playerRig?.getVrmInfo();
        if (!info) return '';
        const s = info.retargetStats;
        return `${info.version} · ${s.mappedRequired}/${s.totalRequired} bones · ${Math.round(info.triangles / 1000)}k tris · ${info.geometry.meshObjects} parts${info.textureQuality.enhancedMaps ? ' · Filtered textures' : ''}${s.hasSpringBones ? ' · Spring' : ''}`;
      })(),
      vrmP2Meta: (() => {
        const info = isRep ? this.enemyRig?.getVrmInfo() : this.p2CustomVrm?.info ?? this.enemyRig?.getVrmInfo();
        if (!info) return '';
        const s = info.retargetStats;
        return `${info.version} · ${s.mappedRequired}/${s.totalRequired} bones · ${Math.round(info.triangles / 1000)}k tris · ${info.geometry.meshObjects} parts${info.textureQuality.enhancedMaps ? ' · Filtered textures' : ''}${s.hasSpringBones ? ' · Spring' : ''}`;
      })(),
      vrmP1Warning: this.playerRig?.getVrmInfo()?.mobileWarning ?? '',
      vrmP2Warning: (isRep ? this.enemyRig?.getVrmInfo() : this.p2CustomVrm?.info ?? this.enemyRig?.getVrmInfo())?.mobileWarning ?? '',
      vrmAutoAi: this.autoAiVrm,
      vrmAutoPlayer: this.autoPlayerVrm,
      vrmP1Pinned: this.p1PinnedCustomVrm,
      vrmP2Pinned: this.p2PinnedCustomVrm,
      vrmP1Loading: this.avatarSelection.busy('p1'),
      vrmP2Loading: this.avatarSelection.busy('p2'),
      vrmP1Queued: !!this.stagedVrms.p1,
      vrmP2Queued: !!this.stagedVrms.p2,
      onlineStatus: this.net?.status ?? 'idle',
      onlineBoutState: this.net?.bout.id ? this.net.bout.phase : 'idle',
      onlineBoutReady: this.net?.bout.ready ?? false,
      onlineCanReady: this.net?.bout.pendingGuestReady ?? false,
      onlineRole: this.net?.role ?? 'none',
      onlineRoomCode: this.net?.roomCode ?? '',
      onlineOfferToken: this.net?.offerToken ?? '',
      onlineAnswerToken: this.net?.answerToken ?? '',
      onlineInviteUrl: this.net?.inviteUrl ?? '',
      onlineSignalMode: this.net?.signalMode ?? 'local_code',
      onlineRttMs: this.net?.rttMs ?? 0,
      onlineError: this.net?.error ?? '',
      onlineLocalName: this.net?.localName ?? this.save.fighterProfile.name ?? 'Fighter',
      onlinePeerName: this.net?.peerName ?? 'Friend',
      onlinePeerStyle: this.net?.peerStyle ?? FighterStyleId.BOXING,
      onlineRoster: this.net?.roster ?? [],
      onlineMaxPlayers: MAX_ROOM_PLAYERS,
      onlineMyGroupRole: this.net?.myGroupRole ?? 'none',
      gamePack: isRep && this.activeReplay ? this.activeReplay.gamePack : this.gamePack,
      inputProviders: this.inputHub?.getProviderInfos() ?? [],
      serverRoom: this.authClient?.getSnapshot() ?? null,
      replays: this.replayStore.getSummaries(),
      lastReplayId: this.lastRecordedReplay?.id ?? '',
      lastReplaySaved: this.lastReplaySaved,
      replayState: isRep && this.activeReplay
        ? {
            replayId: this.activeReplay.id,
            title: `${this.activeReplay.playerName} vs ${this.activeReplay.opponentName} · ${this.activeReplay.playerRounds}-${this.activeReplay.enemyRounds}`,
            playing: this.replayPlaying,
            cleanView: this.replayCapture.active,
            castLoading: this.replayCastLoading,
            castNotice: this.replayCastNotice,
            castRetryable: [...this.replayCastIssues.values()].some(issue => issue.retryable),
            currentTime: this.replayTime,
            duration: this.activeReplay.durationSec,
            speed: this.replaySpeed,
            cameraAngle: this.replayCameraAngle,
            activeDirectorShot: this.replayDirectorShot,
            markers: this.replayMarkers,
          }
        : null,
      dailyTrial:
        this.mode === 'daily' && this.dailyPlan
          ? {
              dateKey: this.dailyPlan.dateKey,
              planName: this.dailyPlan.name,
              stageIndex: this.dailyStageIdx,
              totalStages: this.dailyPlan.stages.length,
              stageTitle: this.dailyPlan.stages[this.dailyStageIdx]?.title ?? '',
              steps: this.dailyPlan.stages[this.dailyStageIdx]?.steps ?? [],
              currentStep: this.dailyStepIdx,
              timeLeft: this.dailyTimeLeft,
              timeLimit: this.dailyPlan.stages[this.dailyStageIdx]?.timeLimit ?? 15,
              mistakeFlash: this.dailyMistakeTimer > 0,
              alreadyClearedToday:
                this.save.dailyTrial.lastCompletedDate === this.dailyPlan.dateKey,
              dailyStreak: this.save.dailyTrial.streak,
            }
          : null,
      manualPractice: this.manualPractice && this.mode === 'solo' && (this.phase === GamePhase.TRAINING || this.phase === GamePhase.PAUSED),
      training: this.training,
      customAbilityProgress: isRep ? null : this.customProgressSnap,
      unlockMessage: this.unlockMessage,
      save: this.save,
      isBoss: this.arenaId === ArenaId.DARK_ARENA,
    };
    this.hud.render(snapshot);
  }

  dispose() {
    this.restorePreflightRender?.();
    this.restorePreflightRender = null;
    this.cameraFightBudget.restore();
    this.renderQualityDisposed = true;
    this.avatarSelection.invalidateAll();
    this.discardStagedVrm('p1');
    this.discardStagedVrm('p2');
    this.renderQualityGovernor = null;
    window.removeEventListener('resize', this.onLandscapeResize);
    this.landscapeGate?.dispose();
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    window.removeEventListener('pagehide', this.onPageHideBound);
    this.cameraDisposed = true;
    this.cancelCamera();
    this.practiceInput.clear();
    window.removeEventListener('blur', this.onBlurBound);
    window.removeEventListener('pointerdown', this.onPointerDownBound);
    this.inputHub?.dispose();
    void this.voiceChat?.leave();
    this.authClient?.dispose();
    this.clearRemoteRigs();
    this.gesture?.dispose();
    this.trackedTips?.dispose();this.trackedTips=null;
    this.net?.dispose();
    this.hud?.dispose();
    this.arenaSky?.clear();
    this.arenaSky = null;
    this.arena?.dispose();
    this.releaseReplayCast(false);
    this.playerRig?.dispose();
    this.enemyRig?.dispose();
    this.p2CustomVrm = null;
    this.packVfx?.dispose();
    this.particles?.dispose();
    this.textures?.dispose();
    this.sound?.dispose();
    if (this.envRT) {
      if (xb.scene.environment === this.envRT.texture) {
        xb.scene.environment = null;
      }
      this.envRT.dispose();
      this.envRT = null;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const options = new xb.Options();
  options.enableVR();
  // PalmStrike renders its own 3D world and uses the native webcam directly.
  // XRBlocks' desktop simulator otherwise auto-starts without WebXR and
  // awaits a remote living-room GLB before the game's first frame.
  options.enableSimulator = false;
  options.xrButton.alwaysAutostartSimulator = false;
  options.xrButton.showEnterSimulatorButton = false;
  options.xrButton.enabled = !!navigator.xr;
  xb.add(new PalmStrikeScript());
  const boot = document.getElementById('ps-boot');
  document.getElementById('ps-boot-retry')?.addEventListener('click', () => location.reload());
  xb.init(options).then(() => {
    boot?.remove();
  }).catch((err) => {
    console.error('PalmStrike initialization error:', err);
    const message = document.getElementById('ps-boot-message');
    if (message) message.textContent = 'PalmStrike could not start. Try reloading or use a browser with WebGL 2.';
    document.getElementById('ps-boot-retry')?.removeAttribute('hidden');
  });
});
