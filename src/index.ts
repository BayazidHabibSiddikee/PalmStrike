import { DeviceTest } from './game/deviceTest.ts';
import { advanceFootwork, turnTowards } from './game/footwork.ts';
import { landscapes, readLandscape, type Landscape } from './game/landscapes.ts';
import { publicAssetUrl } from './game/publicAssetUrl.ts';
import { FINAL_KO_SECONDS, nextLocalRoundNumber, resolveLocalRound, roundTimeoutOutcome, roundTransitionPose, type RoundOutcome } from './game/roundOutcome.ts';
import { cameraVideoConstraints, readCameraDevice, saveCameraDevice, readCameraMirrored, saveCameraMirrored } from './input/cameraDevice.ts';
import { readMicrophoneDevice, saveMicrophoneDevice } from './input/microphoneDevice.ts';
import { CameraStreamLease } from './input/cameraStreamLease.ts';
import { browserMediaAccessIssue } from './input/mediaAccess.ts';
import { cameraStartupStage } from './input/cameraStartup.ts';
import { installContextRecovery } from './game/contextRecovery.ts';
import { ArenaShadowFraming } from './game/arenaShadowFraming.ts';
import { localFrameSteps, transitionFrameSeconds } from './game/localFrameSteps.ts';
import { AdaptiveResolution } from './game/adaptiveResolution.ts';
import { graphicsProfile, readGraphicsQuality, saveGraphicsQuality, type GraphicsQuality } from './game/graphicsQuality.ts';
import { pauseOnFocusLoss, pauseReturnPhase } from './game/pausePolicy.ts';
import { cameraEffects } from './game/cameraEffects.ts';
import { readVisualComfort, reduceVisuals, saveVisualComfort, type VisualComfort } from './game/visualComfort.ts';
import { applyUiTextSize, readUiTextSize, saveUiTextSize } from './game/uiTextSize.ts';
import { FootstepCadence } from './game/footstepCadence.ts';
import { KnockoutPresentation } from './game/knockoutPresentation.ts';
import { downloadVrmBackup } from './game/vrmBackup.ts';
import type { StrikePath } from './input/handIntent.ts';
import { advanceStamina, duelYaw, meleeStrikeHitsTarget, spendMoveStamina } from './combatRules.ts';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import { buildArenaEnvironment, BuiltArena } from './arenas.ts';
import { SoundEngine } from './audio.ts';
import { handReach, CombatAI, type CombatPersonality } from './combatAI.ts';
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
import { cameraFailureStatus, cameraStartupFailureMessage, type CameraStartupPhase } from './input/cameraErrors.ts';
import { RoomVoiceChat } from './voiceChat.ts';
import { HandFingertipTrails } from './handTrails.ts';
import { GameHUD } from './hud.ts';
import { CombatParticles } from './particles.ts';
import { PackVfxEngine } from './packVfx.ts';
import { completeArcadeStage, arcadeLoadout } from './game/campaign.ts';
import { dampDuelCamera, FIGHT_FOV, frameDuel, frameGroup } from './game/fightCamera.ts';
import { configureOptimizedRenderer, configureOptimizedShadowLight, setAdaptiveShadowScale } from './game/renderer.ts';
import { RenderCallRateMonitor } from './game/renderCallRate.ts';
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
import { InputHub } from './input/inputHub.ts';
import { KeyboardTouchProvider } from './input/keyboardTouchProvider.ts';
import { WebcamHandProvider } from './input/webcamHandProvider.ts';
import { MAX_ROOM_PLAYERS, MultiplayerManager, NetMessage } from './multiplayer.ts';
import { GAME_PACKS, GamePackId } from './platform/gamePack.ts';
import { stableRunSeed, weaponStatAdjustment, WEAPONS, WEAPON_ORDER, type WeaponId } from './platform/weaponRegistry.ts';
import type { VrmAvatarController } from './vrmAvatar.ts';
import { VrmPersistenceStore, type StoredVrmRecord } from './vrmStore.ts';
import { restoreVrmSlot } from './game/restoreVrm.ts';
import { BUNDLED_VRM_MODELS, isBundledVrmId } from './vrmLibrary.ts';
import type { BundledVrmModel } from './vrmLibrary.ts';
import { showStartupFailure } from './startupError.ts';
import { interpolateAngle as lerpAngle, RemoteMotionBuffer, type RemoteMotionSample } from './game/remoteMotion.ts';

function arenaCombatPersonality(id: ArenaId): CombatPersonality {
  switch (id) {
    case ArenaId.MOUNTAIN_DOJO: return 'counter';
    case ArenaId.SKY_SHRINE: return 'pressure';
    case ArenaId.DARK_ARENA: return 'adaptive';
    default: return 'measured';
  }
}

class PalmStrikeScript extends xb.Script {
  private textures!: ProceduralTextureSet;
  private sound!: SoundEngine;
  private hud!: GameHUD;
  private gesture: GestureEngine | null = null;
  private gestureLoadPromise: Promise<GestureEngine> | null = null;
  private markerEquipCandidate: WeaponId | null = null;
  private markerEquipSince = 0;
  private gestureCanvas: HTMLCanvasElement | null = null;
  private particles!: CombatParticles;
  private packVfx!: PackVfxEngine;
  private handTrails!: HandFingertipTrails;
  private ai = new CombatAI();

  private landscape: Landscape = readLandscape();
  private arena: BuiltArena | null = null;
  private playerRig!: FighterRig;
  private enemyRig!: FighterRig;

  private keyLight!: THREE.DirectionalLight;
  private readonly sunOffset = new THREE.Vector3(7, 13, 8);
  private readonly shadowFraming = new ArenaShadowFraming();
  private readonly shadowFighters: THREE.Vector3[] = [];
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private save: SaveData = loadSave();
  private phase: GamePhase = GamePhase.TITLE;
  private mode: MatchMode = 'solo';
  private difficulty: DifficultyId = this.save.difficulty;
  private arenaId: ArenaId = this.save.selectedArena;
  private styleId: FighterStyleId = this.save.selectedStyle;

  // Combat state
  private playerHp = PLAYER_MAX_HP;
  private playerChi = 30;
  private playerStamina = 100;
  private playerExhausted = false;
  private enemyHp = 100;
  private enemyMaxHp = 100;
  private enemyChi = 25;
  private enemyStamina = 100;
  private enemyExhausted = false;
  private roundNumber = 1;
  private playerRounds = 0;
  private enemyRounds = 0;
  private roundBanner = '';
  private localFightCountdown = 0;
  private pausedFrom = GamePhase.PLAYING;
  private roundTransitionTimer = 0;
  private pendingRoundWinner: RoundOutcome | null = null;
  private pendingMatchVictory: boolean | null = null;
  private pendingRoundTimedOut = false;
  private matchEndedByTime = false;
  private roundTimer = ROUND_DURATION_SECONDS;
  private comboCount = 0;
  private comboTimer = 0;
  private enemyComboCount = 0;
  private enemyComboTimer = 0;
  private score = 0;
  private hitsLanded = 0;
  private hitsBlocked = 0;
  private hitstopTimer = 0;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private visualComfort = readVisualComfort();
  private visualsReduced = false;
  private readonly onReducedMotionChange = () => this.updateVisualComfort();
  private shakeIntensity = 0;
  private simTime = 0;
  private lastFrameMs = 0;
  private releaseContextRecovery?: () => void;
  private readonly deviceTest = new DeviceTest();
  private readonly renderCallRate = new RenderCallRateMonitor();
  private readonly adaptiveResolution = new AdaptiveResolution();
  private graphicsQuality = readGraphicsQuality();
  private graphicsLowPower = false;
  private graphicsScale = 1;
  private graphicsDirty = true;
  private baseShadowSize = 1024;
  private renderRateUnavailableShown = false;
  private camZoomBoost = 0;
  private baseCamFov = 50;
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
  private lastServerRoomPhase: 'lobby' | 'fighting' | 'ended' = 'lobby';
  private lastServerConnectionStatus: AuthRoomSnapshot['status'] = 'idle';
  private voiceChat!: RoomVoiceChat;
  private readonly activeRemoteIds = new Set<string>();
  private remoteRigs = new Map<string, FighterRig>();
  private remotePositions = new Map<string, THREE.Vector3>();
  private readonly remoteMotion = new RemoteMotionBuffer();
  private readonly onlineKnockouts = new KnockoutPresentation();
  private readonly remoteMotionSample: RemoteMotionSample = {
    x: 0, z: 0, yaw: 0, vx: 0, vz: 0, move: MoveType.NONE, moveProgress: 0,
    blocking: false, strongGuard: false, hitstun: false, ko: false,
  };
  private srvInputTimer = 0;
  private prevSrvGuard = false;
  private prevSrvStrongGuard = false;
  private prevSrvMoveX = 0;
  private prevSrvMoveZ = 0;
  private gamePack: GamePackId = 'hand_combat';
  private inputHub!: InputHub;
  private readonly keyboard = new KeyboardTouchProvider();
  private keyboardMode = false;
  private webcamProvider: WebcamHandProvider | null = null;
  private pendingCameraAction: (() => void) | null = null;
  private cameraPausePhase: GamePhase | null = null;
  private cameraRequestGeneration = 0;
  private cameraDeviceId = readCameraDevice();
  private microphoneDeviceId = readMicrophoneDevice();
  private cameraLease: CameraStreamLease | null = null;
  private p2CustomVrm: VrmAvatarController | null = null;
  private p2PinnedCustomVrm = false;
  private vrmStore = new VrmPersistenceStore();
  private autoAiVrm = this.vrmStore.getAutoAiEnabled();
  private aiVrmLoadSeq = 0;
  private readonly vrmSelection = { p1: 0, p2: 0 };
  private studioOpen = false;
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
  private bufferedPath?: StrikePath;
  private strikePath?: StrikePath;
  private bufferedMove: MoveType = MoveType.NONE;
  private bufferedTimer = 0;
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
  private readonly playerSteps = new FootstepCadence();
  private readonly opponentSteps = new FootstepCadence();
  private p1MoveSpd = 0;
  private p2AnimState: FighterAnimState = 'idle';
  private p2AnimP = 0;
  private p2MoveSpd = 0;
  private p2MoveX = 0;
  private p2MoveZ = 0;
  private p1HitFlashed = false;
  private p2HitFlashed = false;

  private activeReplay: SavedReplay | null = null;
  private replayReturnPhase: GamePhase = GamePhase.TITLE;
  private replayReturnWeapons?: [WeaponId, WeaponId];
  private replayReturnArenaId: ArenaId = ArenaId.TRAINING_VILLAGE;
  private replayTime = 0;
  private replayPlaying = true;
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
    leftPunch: false,
    rightPunch: false,
    block: false,
    strongGuard: false,
    special: false,
  };
  private cameraStatus: CameraStatus = 'off';
  private gestureLabel = 'Camera Off';

  // Held keys
  private hudThrottle = 0;

  // Title-screen gesture tutorial & settings calibration state
  private tutorialOpen = false;
  private settingsOpen = false;
  private tutPreviewMove: MoveType = MoveType.NONE;
  private tutPreviewTimer = 0;
  private tutPreviewDuration = 0.55;

  // Scratch vectors (zero GC in update loop)
  private readonly _camTarget = new THREE.Vector3();
  private readonly _camLook = new THREE.Vector3();
  private readonly playerFootwork = { x: 0, z: 0 };
  private readonly enemyFootwork = { x: 0, z: 0 };
  private readonly fightForward = new THREE.Vector3();
  private readonly fightRight = new THREE.Vector3();
  private readonly _scratchA = new THREE.Vector3();
  private readonly _scratchB = new THREE.Vector3();
  private readonly _projVec = new THREE.Vector3();
  private readonly _headTargetA = new THREE.Vector3();
  private readonly _headTargetB = new THREE.Vector3();

  private onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
  private onKeyUpBound = (e: KeyboardEvent) => this.keyboard.setKeyState(e.code, false);
  private onBlurBound = () => this.handleBlur();
  private onVisibilityBound = () => { if (document.hidden) this.handleBlur(); };
  private onPointerDownBound = () => this.sound?.unlock();

  private updateVisualComfort(): void {
    this.visualsReduced = reduceVisuals(this.visualComfort, this.reducedMotion.matches);
    document.documentElement.dataset.visualComfort = this.visualsReduced ? 'reduced' : 'standard';
    if (this.visualsReduced) this.handTrails?.clear();
  }

  init() {
    applyUiTextSize(readUiTextSize());
    this.updateVisualComfort();
    this.reducedMotion.addEventListener('change', this.onReducedMotionChange);
    this.sound = new SoundEngine(
      this.save.muted,
      this.save.sfxVolume,
      this.save.ambianceVolume,
    );

    // Studio PBR environment reflections (RoomEnvironment via PMREMGenerator)
    const renderer = xb.core.renderer;
    const lowPower = navigator.hardwareConcurrency <= 4;
    let maxAniso = 4;
    if (renderer instanceof THREE.WebGLRenderer) {
      this.graphicsLowPower = lowPower;
      configureOptimizedRenderer(renderer, {
        maxPixelRatio: lowPower ? 1 : 1.5,
        toneMappingExposure: 1.08,
      });

      this.releaseContextRecovery = installContextRecovery(renderer.domElement, () => {
        if (this.mode !== 'online' && this.mode !== 'server_arena') this.pauseCurrentPhase();
      }, () => {
        this.triggerCallout('GRAPHICS RESTORED');
        this.pushHud();
      });

      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      this.envRT = pmrem.fromScene(roomEnv, 0.04);
      xb.scene.environment = this.envRT.texture;
      xb.scene.environmentIntensity = 0.32;
      roomEnv.dispose();
      pmrem.dispose();

      maxAniso = renderer.capabilities.getMaxAnisotropy();
    }
    this.textures = createProceduralTextures(maxAniso);

    // Balanced warm/cool 3-point lighting rig
    this.hemiLight = new THREE.HemisphereLight(0x8ec5ea, 0x7b5d3a, 1.05);
    this.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffdfab, 2.6);
    this.keyLight.position.set(7, 13, 8);
    this.baseShadowSize = lowPower ? 512 : 1024;
    configureOptimizedShadowLight(this.keyLight, this.baseShadowSize);
    this.add(this.keyLight);
    this.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0xaad0ff, 0.85);
    this.rimLight.position.set(-7, 6, -9);
    this.add(this.rimLight);

    // Pooled particle effects & camera-space fingertip ribbons
    this.particles = new CombatParticles();
    this.add(this.particles.group);
    this.packVfx = new PackVfxEngine();
    this.add(this.packVfx.group);
    this.handTrails = new HandFingertipTrails();
    this.add(this.handTrails.group);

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
    this.sound.setGamePack(this.gamePack);
    this.playerRig.setFightingStyle(this.styleId);
    this.playerRig.setGamePack(this.gamePack);
    this.add(this.playerRig.root);

    // Build initial arena & opponent
    this.loadArena(this.arenaId);

    // Webcam tracking is attached on demand. Keyboard play is an explicit opt-in.
    this.inputHub = new InputHub();
    this.keyboard.setEnabled(false);
    this.inputHub.register(this.keyboard);

    // Authoritative multi-room server client (1v1, 4v4 Team Battle up to 8 players, Battle Royale, Spectators)
    this.authClient = new AuthoritativeRoomClient(
      (srvSnap) => this.handleServerRoomSnapshot(srvSnap),
      (events) => this.handleServerEvents(events),
    );
    this.authClient.onVideo = msg => this.hud.videoCall.receive(msg);
    this.authClient.onQuickChat = text => this.hud.showDuelMessage(text);
    this.voiceChat = new RoomVoiceChat(
      (action, payload, identity) => this.authClient.voiceRequest(action, payload, identity),
      () => this.pushHud(),
    );

    // Free peer-to-peer WebRTC multiplayer engine (supports 1v1 & 2-8 player group arenas)
    this.net = new MultiplayerManager(
      (msg) => this.handleNetMessage(msg),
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
      onStartDuel: (id) => {
        this.sound.unlock();
        this.mode = 'solo';
        if (id !== this.arenaId) this.loadArena(id);
        this.startMatch(GamePhase.PLAYING);
      },
      onStartArcade: (fresh) => {
        this.sound.unlock();
        this.requestCameraThen(() => this.startArcadeStage(fresh));
      },
      onStartTraining: () => {
        this.sound.unlock();
        this.mode = 'solo';
        this.loadArena(ArenaId.TRAINING_VILLAGE);
        this.startMatch(GamePhase.TRAINING);
      },
      onResetTraining: () => {
        if (this.phase !== GamePhase.TRAINING) return;
        this.training = { leftPunch: false, rightPunch: false, block: false, strongGuard: false, special: false };
        this.pushHud();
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
      onSelectWeapon: (weaponId) => {
        if (this.authClient?.isConnected) {
          this.authClient.selectWeapon(weaponId);
          return;
        }
        if (this.gamePack !== 'sword_duel' || !this.playerRig) return;
        this.playerRig.setWeapon(weaponId);
        if (this.mode === 'arcade' && this.save.arcadeRun?.stage === this.arcadeStage) {
          this.save.arcadeRun.playerWeapon = weaponId;
          persistSave(this.save);
        }
        this.triggerCallout(`${WEAPONS[weaponId].displayName.toUpperCase()} EQUIPPED`);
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
        if (this.mode === 'arcade' && this.phase !== GamePhase.TITLE) return;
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
        this.gesture?.setCombatProfile(id, this.gamePack === 'sword_duel');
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
        if (this.keyboardMode) {
          this.keyboardMode = false;
          this.keyboard.setEnabled(false);
          this.pushHud();
        }
        void this.toggleCamera();
      },
      onKeyboardModeChange: (enabled) => {
        this.keyboardMode = enabled;
        this.keyboard.setEnabled(enabled);
        if (enabled) this.stopCamera();
        this.pushHud();
      },
      onCameraDeviceChange: (id) => {
        if (id === this.cameraDeviceId) return;
        this.cameraDeviceId = id;
        saveCameraDevice(id);
        this.gesture?.setInputMirrored(readCameraMirrored(id));
        this.webcamProvider?.reset();
        if (this.cameraStatus === 'active' || this.cameraStatus === 'loading') {
          // Keep a pending start/resume action across a deliberate device switch.
          this.stopCamera(false);
          void this.toggleCamera();
        }
      },
      onCameraMirroredChange: (mirrored) => {
        saveCameraMirrored(this.cameraDeviceId, mirrored);
        this.gesture?.setInputMirrored(mirrored);
        this.webcamProvider?.reset();
      },
      onMicrophoneDeviceChange: (id) => {
        this.microphoneDeviceId = id;
        saveMicrophoneDevice(id);
      },
      onLandscapeChange: (next) => {
        if (next === this.landscape) return;
        this.landscape = next;
        try { localStorage.setItem('palmstrike_landscape', next); } catch { /* Session only. */ }
        if (this.arena) this.refreshLandscape(this.arenaId);
      },
      onToggleDeviceTest: () => {
        if (this.deviceTest.running) this.deviceTest.stop(performance.now());
        else this.deviceTest.start(performance.now());
        this.hud.setDeviceTestState(this.deviceTest.running, true);
      },
      onDownloadDeviceTest: () => {
        const report = this.deviceTest.report(performance.now());
        const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], {type: 'application/json'}));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'strike-device-test.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      onGraphicsQualityChange: (quality) => {
        this.graphicsQuality = quality;
        saveGraphicsQuality(quality);
        this.graphicsScale = 1;
        this.adaptiveResolution.reset();
        this.graphicsDirty = true;
      },
      onUiTextSizeChange: (value) => {
        saveUiTextSize(value);
        applyUiTextSize(value);
      },
      onVisualComfortChange: (value) => {
        this.visualComfort = value;
        saveVisualComfort(value);
        this.updateVisualComfort();
      },
      onToggleVoiceChat: () => {
        this.sound.unlock();
        if (this.voiceChat.isJoined) {
          this.voiceChat.toggleMute();
          return;
        }
        const room = this.authClient.getSnapshot();
        if (!room.connected || room.selfTeam === 'spectator') {
          this.triggerCallout('JOIN A ROOM AS A FIGHTER TO USE VOICE');
          return;
        }
        void this.voiceChat.join({
          roomCode: room.roomCode,
          selfId: room.selfId,
          voiceToken: room.voiceToken,
        }, this.microphoneDeviceId).catch((error) => {
          this.triggerCallout(
            (this.voiceChat.getState().message || (error instanceof Error ? error.message : 'Voice chat unavailable')).toUpperCase().slice(0, 42),
          );
        });
      },
      onLeaveVoiceChat: () => {
        void this.voiceChat.leave();
      },
      onEnableVoicePlayback: () => this.voiceChat.enablePlayback(),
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
      onTogglePause: () => {
        if (this.phase === GamePhase.PAUSED) this.resumeFromPause();
        else this.pauseCurrentPhase();
      },
      onResume: () => this.resumeFromPause(),
      onReturnTitle: () => {
        if (this.mode === 'arcade') {
          this.mode = 'solo';
          this.difficulty = this.save.difficulty;
          this.arcadeStage = 1;
          this.loadArena(this.save.selectedArena);
        }
        if (this.mode === 'server_arena') {
          this.leaveServerRoom();
        }
        this.phase = GamePhase.TITLE;
        this.sound.setAmbianceIntensity('calm');
        this.resetPositions();
        this.pushHud();
      },
      onRematch: () => {
        this.sound.unlock();
        if (this.mode === 'arcade') {
          this.requestCameraThen(() => this.startArcadeStage(false));
          return;
        }
        if (this.mode === 'server_arena') {
          this.authClient.requestRoomRematch();
          return;
        }
        if (this.mode === 'daily') {
          this.startDailyTrial();
          return;
        }
        if (this.mode === 'online' && this.net.isConnected) {
          this.net.send({ type: 'rematch' });
        }
        this.startMatch(GamePhase.PLAYING);
      },
      onNextArena: () => {
        this.sound.unlock();
        const idx = ARENA_ORDER.indexOf(this.arenaId);
        const next = ARENA_ORDER[idx + 1];
        if (!next) return;
        if (this.mode === 'arcade') {
          this.requestCameraThen(() => this.startArcadeStage(false));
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
        if (this.mode === 'arcade') return;
        this.sound.unlock();
        if (this.phase === GamePhase.EXPLORE) {
          this.startMatch(GamePhase.PLAYING);
        } else {
          this.phase = GamePhase.EXPLORE;
          this.triggerCallout('EXPLORE · WALK INTO PORTALS');
          this.pushHud();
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
      onSettingsVisibilityChange: (open) => {
        this.settingsOpen = open;
        if (open) this.releaseNetworkInput();
        this.gesture?.setCalibrationOverlay(open);
        this.pushHud();
      },
      onTestAudio: () => {
        this.sound.unlock();
        this.sound.playHit('right', 3, 0);
      },
      onExportVrm: async slot => {
        downloadVrmBackup(await this.vrmStore.loadSlot(slot));
      },
      onLoadVrm: async (slot, file, signal, commit) => {
        const selection = ++this.vrmSelection[slot];
        const { VrmAvatarController } = await import('./vrmAvatar.ts');
        signal?.throwIfAborted();
        const { controller, buffer } = await VrmAvatarController.loadFromFile(file);
        if (signal?.aborted || selection !== this.vrmSelection[slot]) return controller.dispose();
        commit?.();
        this.attachLoadedVrm(slot, controller);
        const saved = await this.vrmStore.saveSlot({
          slot,
          kind: 'file',
          fileName: file.name,
          buffer,
          savedAt: Date.now(),
        });
        if (selection !== this.vrmSelection[slot]) return;
        this.sound.playUiConfirm();
        this.pushHud();
        if (!saved) throw new Error('VRM loaded for this session only. Browser storage could not save it.');
      },
      onLoadVrmUrl: async (slot, url, signal, commit) => {
        const selection = ++this.vrmSelection[slot];
        const { VrmAvatarController } = await import('./vrmAvatar.ts');
        signal?.throwIfAborted();
        const { controller, buffer } = await VrmAvatarController.loadFromUrl(url, signal);
        if (signal?.aborted || selection !== this.vrmSelection[slot]) return controller.dispose();
        commit?.();
        this.attachLoadedVrm(slot, controller);
        const saved = await this.vrmStore.saveSlot({
          slot,
          kind: 'file',
          fileName: controller.info.name,
          bundledModelId: controller.info.bundledModelId,
          buffer,
          savedAt: Date.now(),
        });
        if (selection !== this.vrmSelection[slot]) return;
        this.sound.playUiConfirm();
        this.pushHud();
        if (!saved) throw new Error('VRM loaded for this session only. Browser storage could not save it.');
      },
      onToggleAutoAiVrm: (enabled) => {
        this.autoAiVrm = enabled;
        this.vrmStore.setAutoAiEnabled(enabled);
        if (!this.p2PinnedCustomVrm) {
          if (enabled) {
            void this.syncArenaAiVrm(this.arenaId);
          } else {
            this.aiVrmLoadSeq++;
            this.enemyRig?.detachVrm(true);
            this.p2CustomVrm = null;
            this.pushHud();
          }
        } else {
          this.pushHud();
        }
      },
      onResetVrm: (slot) => {
        const selection = ++this.vrmSelection[slot];
        if (slot === 'p1') {
          this.playerRig.detachVrm(true);
          void this.loadDefaultPlayerVrm(selection);
        } else {
          const wasPinned = this.p2PinnedCustomVrm;
          this.aiVrmLoadSeq++;
          this.p2PinnedCustomVrm = false;
          this.enemyRig.detachVrm(true);
          this.p2CustomVrm = null;
          if (!wasPinned && this.autoAiVrm) {
            this.autoAiVrm = false;
            this.vrmStore.setAutoAiEnabled(false);
          } else if (wasPinned && this.autoAiVrm) {
            void this.syncArenaAiVrm(this.arenaId);
          }
        }
        void this.vrmStore.clearSlot(slot);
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
        this.requestCameraThen(() => {
          this.mode = 'online';
          this.net.send({
            type: 'player_meta',
            name: this.net.localName || this.save.fighterProfile.name || 'Host',
            styleId: this.styleId,
            arenaId: this.arenaId,
          });
          this.net.send({ type: 'start_match' });
          this.startMatch(GamePhase.PLAYING);
        });
      },
      onRotateOnlineChallenger: () => {
        this.net.rotateNextChallenger();
        this.pushHud();
      },
      onDisconnectOnline: () => {
        this.net.disconnect();
        if (this.mode === 'online') {
          this.mode = 'solo';
          this.phase = GamePhase.TITLE;
          this.sound.setAmbianceIntensity('calm');
        }
        this.pushHud();
      },
      sendVideo: msg => this.authClient.sendVideo(msg),
      cameraForCall: () => this.gesture?.cameraForCall(),
      onQuickChat: text => this.authClient.quickChat(text),
      onAnonymousDuel: (roomCode) => {
        this.sound.unlock();
        this.requestCameraThen(() => {
          this.setGamePack('hand_combat');
          this.authClient.connectAndJoin({
            action: roomCode ? 'join' : 'create', roomCode, anonymous: true,
            mode: '1v1', gamePack: 'hand_combat', name: 'Guest', styleId: this.styleId,
          });
        });
      },
      onServerCreateRoom: (mode, gamePack) => {
        this.sound.unlock();
        this.requestCameraThen(() => {
          this.setGamePack(gamePack);
          this.authClient.connectAndJoin({
            action: 'create',
            mode,
            gamePack,
            name: this.save.fighterProfile.name || 'Fighter',
            styleId: this.styleId,
          });
        });
      },
      onServerJoinRoom: (roomCode, spectate) => {
        this.sound.unlock();
        const join = () => this.authClient.connectAndJoin({
          action: 'join',
          roomCode,
          mode: '4v4',
          gamePack: this.gamePack,
          name: this.save.fighterProfile.name || 'Fighter',
          styleId: this.styleId,
          spectate,
        });
        if (spectate) join();
        else this.requestCameraThen(join);
      },
      onServerSwitchTeam: (team) => {
        this.authClient.switchTeam(team);
      },
      onServerSetReady: ready => this.authClient.setReady(ready),
      onServerStartMatch: () => {
        this.sound.unlock();
        this.authClient.startRoomMatch();
      },
      onServerLeaveRoom: () => {
        this.leaveServerRoom();
        this.pushHud();
      },
      onServerListRooms: () => this.authClient.listRooms(),
      onServerLeaderboard: () => this.authClient.listLeaderboard(10),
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
        if (this.phase === GamePhase.REPLAY && this.activeReplay) {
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
      onReplayExit: () => {
        this.exitReplayPlayback();
      },
    });

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
    window.addEventListener('pointerdown', this.onPointerDownBound, { passive: true });

    // Snap camera immediately to hero framing on first frame
    if (xb.core.camera instanceof THREE.PerspectiveCamera) {
      this.baseCamFov = xb.core.camera.fov;
    }
    xb.core.camera.position.set(0, 2.55, 5.6);
    xb.core.camera.lookAt(0, 1.2, 0);

    void this.replayStore.init().then(() => this.pushHud());
    void this.restoreSavedVrms();
    this.pushHud();

    // Auto-open Online Room modal when arriving via a ?room=CODE or ?invite=TOKEN link
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      const inviteParam = params.get('invite') || undefined;
      if (roomParam || inviteParam) {
        this.hud.openOnlineInvite(roomParam || '', inviteParam);
      }
    } catch {
      // Ignore URL parsing errors
    }
  }

  private refreshLandscape(id: ArenaId): void {
    if (this.arena) {
      this.remove(this.arena.group);
      this.arena.dispose();
    }
    const theme = this.landscape === 'original' ? undefined : landscapes[this.landscape];
    const cfg = { ...ARENAS[id], ...theme, fogDensity: this.landscape === "canyon" ? 0.042 : theme ? 0.028 : ARENAS[id].fogDensity };
    this.arena = buildArenaEnvironment(id, this.textures, this.save.unlockedArenas, this.landscape);
    this.add(this.arena.group);

    // Match fog, sky & lighting to arena mood
    xb.scene.background = new THREE.Color(cfg.fogColor);
    xb.scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
    this.keyLight.color.setHex(cfg.keyColor);
    this.keyLight.intensity = cfg.keyIntensity;
    // Preserve the shadow camera's coverage while changing sun angle per arena.
    if (id === ArenaId.MOUNTAIN_DOJO) this.sunOffset.set(-9, 10, 7);
    else if (id === ArenaId.SKY_SHRINE) this.sunOffset.set(4, 16, -5);
    else if (id === ArenaId.DARK_ARENA) this.sunOffset.set(-6, 12, -8);
    else this.sunOffset.set(7, 13, 8);
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.rimLight.color.setHex(theme?.accent ?? (id === ArenaId.DARK_ARENA ? 0xff6e3a : 0xaad0ff));
  }

  private loadArena(id: ArenaId): void {
    if (this.enemyRig) {
      if (this.p2CustomVrm) {
        if (this.p2PinnedCustomVrm) {
          this.enemyRig.detachVrm(false);
        } else {
          this.enemyRig.detachVrm(true);
          this.p2CustomVrm = null;
        }
      }
      this.remove(this.enemyRig.root);
      this.enemyRig.dispose();
    }

    this.arenaId = id;
    const cfg = ARENAS[id];
    this.refreshLandscape(id);

    // Create opponent rig (Boss Vaelor is larger & armored!)
    const isBoss = id === ArenaId.DARK_ARENA;
    this.enemyRig = new FighterRig(cfg.opponentPalette, this.textures, {
      isBoss,
      scale: isBoss ? 1.14 : 1.0,
      name: `Opponent_${cfg.opponentName}`,
    });
    this.enemyRig.setFightingStyle(id === ArenaId.MOUNTAIN_DOJO ? FighterStyleId.KARATE
      : id === ArenaId.SKY_SHRINE ? FighterStyleId.TEMPEST_CRANE
      : isBoss ? FighterStyleId.CRIMSON_DRAGON : FighterStyleId.BOXING);
    this.enemyRig.setGamePack(this.gamePack);
    const stageEquipmentSeed = (this.mode === 'arcade' ? this.save.arcadeRun?.seed : undefined)
      ?? stableRunSeed(this.save.fighterProfile.name || 'PalmStrike');
    this.enemyRig.setWeaponForStage(id, stageEquipmentSeed, 1);
    if (this.playerRig) this.playerRig.setWeaponForStage(id, stageEquipmentSeed, 0);
    if (this.p2CustomVrm && this.p2PinnedCustomVrm) {
      this.enemyRig.attachVrm(this.p2CustomVrm);
    } else if (this.autoAiVrm) {
      void this.syncArenaAiVrm(id);
    }
    this.add(this.enemyRig.root);

    const baseHp =
      id === ArenaId.TRAINING_VILLAGE
        ? 90
        : id === ArenaId.MOUNTAIN_DOJO
          ? 115
          : id === ArenaId.SKY_SHRINE
            ? 125
            : 150;
    this.enemyMaxHp =
      this.mode === 'versus'
        ? PLAYER_MAX_HP
        : Math.round(baseHp * DIFFICULTIES[this.difficulty].enemyHpMult);
    this.enemyHp = this.enemyMaxHp;
    this.ai.setSeed(stableRunSeed(`${this.save.fighterProfile.name || 'PalmStrike'}:${id}:${this.arcadeStage}`));
    this.ai.reset(cfg.difficulty, false, arenaCombatPersonality(id), isBoss);
    this.resetPositions();
  }

  private async ensureGestureEngine(): Promise<GestureEngine> {
    if (this.gesture) return this.gesture;
    if (this.gestureLoadPromise) return this.gestureLoadPromise;

    const loading = import('./gestureEngine.ts')
      .then(({ GestureEngine: GestureEngineClass }) => {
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
          },
          (status, label) => {
            this.cameraStatus = status;
            this.gestureLabel = label;
            if (status !== 'active') {
              this.webcamProvider?.reset();
              this.handTrails?.clear();
            }
            if (status === 'active') {
              if (this.pendingCameraAction) {
                const pending = this.pendingCameraAction;
                this.pendingCameraAction = null;
                pending();
              } else if (this.cameraPausePhase !== null) {
                this.phase = this.cameraPausePhase;
                this.cameraPausePhase = null;
                this.sound.setAmbianceIntensity(
                  this.phase === GamePhase.PLAYING ? 'combat' : 'calm',
                );
              }
            } else if (status === 'denied' || status === 'unavailable' || status === 'error') {
              this.pendingCameraAction = null;
              this.triggerCallout(
                status === 'denied'
                  ? 'ALLOW CAMERA ACCESS IN YOUR BROWSER'
                  : status === 'unavailable'
                    ? this.cameraDeviceId ? 'CHOOSE A CAMERA IN SETTINGS' : 'NO CAMERA FOUND'
                    : label.includes('timed out') || label.includes('interrupted')
                      ? 'CAMERA TRACKING INTERRUPTED · RETRY CAMERA'
                      : 'HAND TRACKING FAILED TO LOAD',
              );
            }
            const watchingServerRoom =
              this.mode === 'server_arena' && this.authClient?.getSnapshot().selfTeam === 'spectator';
            if (
              !this.keyboardMode &&
              status !== 'active' &&
              status !== 'loading' &&
              !watchingServerRoom &&
              (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING || this.phase === GamePhase.EXPLORE)
            ) {
              this.releaseNetworkInput();
              this.cameraPausePhase = this.phase;
              this.phase = GamePhase.PAUSED;
              this.sound.setAmbianceIntensity('calm');
              this.triggerCallout('CAMERA REQUIRED TO PLAY');
            }
            this.pushHud();
          },
          (left, right, move) => {
            const boostColor =
              move === MoveType.SPECIAL
                ? 0xfff0b3
                : move === MoveType.STRONG_GUARD
                  ? 0xf7dc9b
                  : null;
            if (!this.visualsReduced) {
              this.handTrails?.setTrackedFrame({ left, right, boostColor }, xb.core.camera);
            }
          },
          (gSnap) => {
            if (!this.settingsOpen && !document.hidden) this.deviceTest.gesture(gSnap);
            this.gestureLabel = gSnap.label;
            const marker = gSnap.trackedHands.left?.marker ?? gSnap.trackedHands.right?.marker;
            const weapon = marker && marker.confidence! >= 0.7 ? marker.weaponId : undefined;
            const localSwordMatch = this.gamePack === 'sword_duel' && !this.authClient?.isConnected &&
              this.mode !== 'server_arena' && weapon;
            if (localSwordMatch) {
              if (this.markerEquipCandidate !== weapon) {
                this.markerEquipCandidate = weapon;
                this.markerEquipSince = gSnap.timestamp;
              } else if (gSnap.timestamp - this.markerEquipSince >= 350 &&
                         this.playerRig && this.playerRig.getWeaponId() !== weapon) {
                this.playerRig.setWeapon(weapon);
                this.triggerCallout(`${WEAPONS[weapon].displayName.toUpperCase()} MARKER LOCKED`);
                this.markerEquipSince = Number.POSITIVE_INFINITY;
              }
            } else {
              this.markerEquipCandidate = null;
              this.markerEquipSince = 0;
            }
            if (this.tutorialOpen || this.settingsOpen) this.pushHud();
          },
        );

        engine.setCombatProfile(this.styleId, this.gamePack === 'sword_duel');
        engine.setInputMirrored(readCameraMirrored(this.cameraDeviceId));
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

  private requestCameraThen(action: () => void): void {
    if (this.keyboardMode || this.cameraStatus === 'active') {
      action();
      return;
    }
    this.pendingCameraAction = action;
    this.triggerCallout('ENABLE CAMERA TO PLAY');
    this.pushHud();
    if (this.cameraStatus !== 'loading') void this.toggleCamera();
  }

  private stopCamera(clearPendingAction = true): void {
    // Permission prompts can resolve after cancellation. The lease releases
    // any late stream and the generation prevents stale startup from taking it.
    this.cameraRequestGeneration++;
    this.cameraLease?.cancel();
    this.cameraLease = null;
    if (clearPendingAction) this.pendingCameraAction = null;
    this.gesture?.stop();
    this.cameraStatus = 'off';
    this.gestureLabel = 'Camera Off';
    this.pushHud();
  }

  private async toggleCamera(): Promise<void> {
    if (this.cameraStatus === 'loading' || this.cameraStatus === 'active') {
      this.stopCamera();
      return;
    }

    const accessIssue = browserMediaAccessIssue('camera');
    if (accessIssue) {
      this.pendingCameraAction = null;
      this.cameraStatus = 'error';
      this.gestureLabel = accessIssue;
      this.triggerCallout(accessIssue.includes('permissions policy')
        ? 'CAMERA BLOCKED BY PAGE POLICY' : 'CAMERA ACCESS UNAVAILABLE · CHECK HTTPS');
      this.pushHud();
      return;
    }

    const requestGeneration = ++this.cameraRequestGeneration;

    // Start getUserMedia synchronously in the click's activation window. Loading
    // MediaPipe first can outlive that window and suppress the browser permission prompt.
    let cameraRequest: Promise<MediaStream> | null = null;
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        cameraRequest = navigator.mediaDevices.getUserMedia({
          video: cameraVideoConstraints(this.cameraDeviceId),
          audio: false,
        });
        // A rejection can arrive while the hand-tracking module is still loading.
        // Attach a handler immediately; the original promise is still awaited below.
        void cameraRequest.catch(() => undefined);
      } catch (error) {
        cameraRequest = Promise.reject(error);
        void cameraRequest.catch(() => undefined);
      }
    }

    const lease = cameraRequest ? new CameraStreamLease(cameraRequest) : null;
    const permissionReady = lease ? cameraStartupStage(lease.ready, 30_000) : null;
    // Permission can fail while the hand-tracking module is still loading.
    if (permissionReady) void permissionReady.catch(() => undefined);
    this.cameraLease = lease;
    this.cameraStatus = 'loading';
    this.gestureLabel = cameraRequest ? 'Requesting camera permission' : 'Loading hand AI';
    this.pushHud();

    let startupPhase: CameraStartupPhase = 'model';
    try {
      const engine = await cameraStartupStage(this.ensureGestureEngine(), 20_000);
      if (lease) {
        startupPhase = 'permission';
        await permissionReady;
        if (requestGeneration !== this.cameraRequestGeneration) return;
        const stream = lease.take();
        if (!stream) return;
        await engine.start(stream);
      } else {
        if (requestGeneration !== this.cameraRequestGeneration) return;
        await engine.toggle();
      }
    } catch (error) {
      if (requestGeneration !== this.cameraRequestGeneration) return;
      this.pendingCameraAction = null;
      const name = error instanceof DOMException ? error.name : '';
      this.cameraStatus = cameraFailureStatus(name);
      this.gestureLabel = cameraStartupFailureMessage(startupPhase, name);
      this.triggerCallout(
        this.cameraStatus === 'denied'
          ? 'ALLOW CAMERA ACCESS IN YOUR BROWSER'
          : this.cameraStatus === 'unavailable'
            ? this.cameraDeviceId ? 'CHOOSE A CAMERA IN SETTINGS' : 'NO CAMERA FOUND'
            : name === 'TimeoutError' && startupPhase === 'permission'
              ? 'CAMERA PERMISSION TIMED OUT · RETRY CAMERA'
              : 'HAND TRACKING FAILED TO LOAD',
      );
      this.pushHud();
    } finally {
      lease?.cancel();
      if (this.cameraLease === lease) this.cameraLease = null;
    }
  }

  private attachLoadedVrm(
    slot: 'p1' | 'p2',
    avatar: VrmAvatarController,
    silent = false,
  ): void {
    if (slot === 'p1') {
      this.playerRig.attachVrm(avatar);
      if (!silent) {
        this.triggerCallout(`LOADED ${avatar.info.name.toUpperCase()}`);
      }
    } else {
      this.aiVrmLoadSeq++;
      this.p2PinnedCustomVrm = true;
      this.p2CustomVrm = avatar;
      this.enemyRig.attachVrm(avatar);
      if (!silent) {
        this.triggerCallout(`AI/P2: ${avatar.info.name.toUpperCase()}`);
      }
    }
  }

  private getArenaBuiltinVrm(id: ArenaId): BundledVrmModel {
    switch (id) {
      case ArenaId.TRAINING_VILLAGE:
        return BUNDLED_VRM_MODELS[0];
      case ArenaId.MOUNTAIN_DOJO:
        return BUNDLED_VRM_MODELS[1];
      case ArenaId.SKY_SHRINE:
        return BUNDLED_VRM_MODELS[2];
      case ArenaId.DARK_ARENA:
      default:
        return BUNDLED_VRM_MODELS[3];
    }
  }

  private async syncArenaAiVrm(id: ArenaId): Promise<void> {
    if (this.p2PinnedCustomVrm || !this.autoAiVrm) return;
    const seq = ++this.aiVrmLoadSeq;
    const model = this.getArenaBuiltinVrm(id);
    try {
      const { VrmAvatarController } = await import('./vrmAvatar.ts');
      const avatar = await VrmAvatarController.loadFromUrl(
        new URL(publicAssetUrl(model.url), window.location.origin).toString(),
      ).then(({ controller }) => controller);
      if (seq !== this.aiVrmLoadSeq || this.p2PinnedCustomVrm || !this.autoAiVrm) {
        avatar.dispose();
        return;
      }
      if (this.p2CustomVrm && !this.p2PinnedCustomVrm) {
        this.enemyRig?.detachVrm(true);
      }
      this.p2CustomVrm = avatar;
      this.enemyRig?.attachVrm(avatar);
      this.pushHud();
    } catch {
      // Fall back silently to stylized arena rig if preset generation fails
    }
  }

  private async restoreSavedVrms(): Promise<void> {
    const selection = { ...this.vrmSelection };
    const decode = async (record: StoredVrmRecord) => {
      const { VrmAvatarController } = await import('./vrmAvatar.ts');
      const avatar = record.kind === 'preset' && record.presetId
        ? await VrmAvatarController.loadPreset(record.presetId)
        : record.buffer ? await VrmAvatarController.loadFromBuffer(record.buffer, record.fileName) : null;
      if (avatar && isBundledVrmId(record.bundledModelId)) avatar.info.bundledModelId = record.bundledModelId;
      return avatar;
    };
    await Promise.all((['p1', 'p2'] as const).map(slot => restoreVrmSlot({
      read: () => this.vrmStore.loadSlot(slot),
      decode,
      current: () => selection[slot] === this.vrmSelection[slot],
      attach: avatar => { this.attachLoadedVrm(slot, avatar, true); this.pushHud(); },
      fallback: async () => {
        if (slot === 'p1') await this.loadDefaultPlayerVrm(selection.p1);
        else if (this.autoAiVrm && !this.p2CustomVrm && !this.p2PinnedCustomVrm) await this.syncArenaAiVrm(this.arenaId);
      },
    })));
    this.pushHud();
  }

  private async loadDefaultPlayerVrm(selection: number): Promise<void> {
    try {
      const { VrmAvatarController } = await import('./vrmAvatar.ts');
      const defaultPlayer = BUNDLED_VRM_MODELS[1];
      const { controller } = await VrmAvatarController.loadFromUrl(
        new URL(publicAssetUrl(defaultPlayer.url), window.location.origin).toString(),
      );
      if (selection === this.vrmSelection.p1) {
        this.attachLoadedVrm('p1', controller, true);
        this.pushHud();
      } else controller.dispose();
    } catch {
      // The procedural fighter remains available if the default VRM cannot load.
    }
  }

  private applyPlayerCustomization(): void {
    this.playerRig.setFightingStyle(this.styleId);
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
    this.gesture?.setCombatProfile(this.styleId, pack === 'sword_duel');
    this.sound.setGamePack(pack);
    this.playerRig?.setGamePack(pack);
    this.enemyRig?.setGamePack(pack);
    for (const rig of this.remoteRigs.values()) rig.setGamePack(pack);
  }

  private startArcadeStage(fresh: boolean): void {
    if (fresh || !this.save.arcadeRun) {
      this.save.arcadeRun = {
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
        stage: 1, score: 0, difficulty: this.save.difficulty,
      };
      persistSave(this.save);
    }
    const run = this.save.arcadeRun;
    const { arena, pack } = arcadeLoadout(run);
    this.mode = 'arcade';
    this.arcadeStage = run.stage;
    this.difficulty = run.difficulty;
    this.setGamePack(pack);
    this.loadArena(arena);
    if (run.playerWeapon) this.playerRig.setWeapon(run.playerWeapon);
    this.startMatch(GamePhase.PLAYING);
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
    this.playerFootwork.x = this.playerFootwork.z = this.enemyFootwork.x = this.enemyFootwork.z = 0;
    this.playerPos.set(0, 0, 1.35);
    this.enemyPos.set(0, 0, -1.05);
    this.playerRig.root.position.copy(this.playerPos);
    this.enemyRig.root.position.copy(this.enemyPos);
    this.playerRig.root.rotation.set(0, duelYaw(this.playerPos, this.enemyPos), 0);
    this.enemyRig.root.rotation.set(0, duelYaw(this.enemyPos, this.playerPos), 0);
  }

  private resetRoundState(preserveAiRead = false): void {
    this.bufferedMove = MoveType.NONE;
    this.bufferedPath = this.strikePath = undefined;
    this.playerHp = PLAYER_MAX_HP;
    this.playerChi = this.phase === GamePhase.TRAINING ? 65 : 25;
    this.enemyMaxHp =
      this.mode === 'versus'
        ? PLAYER_MAX_HP
        : Math.round(
            (this.arenaId === ArenaId.TRAINING_VILLAGE
              ? 90
              : this.arenaId === ArenaId.MOUNTAIN_DOJO
                ? 115
                : this.arenaId === ArenaId.SKY_SHRINE
                  ? 125
                  : 150) * DIFFICULTIES[this.difficulty].enemyHpMult,
          );
    this.enemyHp = this.enemyMaxHp;
    this.enemyChi = 25;
    this.playerStamina = 100;
    this.playerExhausted = false;
    this.enemyStamina = 100;
    this.enemyExhausted = false;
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
    this.ai.reset(ARENAS[this.arenaId].difficulty, preserveAiRead, arenaCombatPersonality(this.arenaId),
      this.arenaId === ArenaId.DARK_ARENA);
    this.resetPositions();
  }

  private startMatch(targetPhase: GamePhase): void {
    if (!this.keyboardMode && this.cameraStatus !== 'active') {
      this.requestCameraThen(() => this.startMatch(targetPhase));
      return;
    }
    if (this.mode !== 'server_arena') {
      this.clearRemoteRigs();
      this.enemyRig.root.visible = true;
      this.playerRig.root.visible = true;
    }
    this.cameraPausePhase = null;
    this.pausedFrom = GamePhase.PLAYING;
    this.phase = targetPhase;
    this.localFightCountdown = targetPhase === GamePhase.PLAYING && this.mode !== 'online' && this.mode !== 'server_arena' ? 3 : 0;
    this.roundNumber = 1;
    this.playerRounds = 0;
    this.enemyRounds = 0;
    this.roundBanner = '';
    this.pendingRoundWinner = null;
    this.pendingMatchVictory = null;
    this.pendingRoundTimedOut = false;
    this.matchEndedByTime = false;
    this.score = this.mode === 'arcade' ? this.save.arcadeRun?.score ?? 0 : 0;
    this.hitsLanded = 0;
    this.hitsBlocked = 0;
    this.unlockMessage = '';
    this.resetRoundState();
    if (this.localFightCountdown > 0) this.triggerCallout('');
    if (targetPhase === GamePhase.TRAINING) {
      this.sound.setAmbianceIntensity('calm');
      this.training = {
        leftPunch: false,
        rightPunch: false,
        block: false,
        strongGuard: false,
        special: false,
      };
      this.triggerCallout('TRAINING DOJO');
    } else {
    this.sound.setAmbianceIntensity('combat');
      if (!this.localFightCountdown) this.sound.playGong(true);
      if (!this.localFightCountdown) this.triggerCallout(this.mode === 'arcade'
        ? `STAGE ${this.arcadeStage} · ${ARENAS[this.arenaId].opponentName.toUpperCase()} · ${GAME_PACKS[this.gamePack].name.toUpperCase()}`
        : this.mode === 'versus' ? 'VERSUS · ROUND 1!' : 'ROUND 1 · FIGHT!');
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
        this.replayRecorder.pushEvent({
          kind: 'gong',
          x: 0,
          y: 1.3,
          z: 0,
          text: 'ROUND 1',
          callout: this.mode === 'versus' ? 'VERSUS · ROUND 1!' : 'ROUND 1 · FIGHT!',
        });
        this.captureReplayFrame(0, true);
      } else {
        this.replayRecorder.stop();
      }
    }
    this.pushHud();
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

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;

    if (this.settingsOpen || this.studioOpen) {
      if (code === 'Escape' && this.settingsOpen) this.hud.closeSettings();
      return;
    }

    if (this.phase === GamePhase.TITLE && this.tutorialOpen && code === 'Escape') {
      this.hud.closeTutorial();
      return;
    }

    // Replay shortcuts take priority over gameplay controls.
    if (this.phase === GamePhase.REPLAY) {
      if (code === 'Escape') {
        this.exitReplayPlayback();
      } else if (code === 'Space') {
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

    const target = e.target;
    if (this.keyboardMode && (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING ||
        this.phase === GamePhase.EXPLORE) && this.keyboard.handlesKey(code) &&
        !(target instanceof HTMLElement && (target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))) {
      e.preventDefault();
      if (!e.repeat) this.keyboard.setKeyState(code, true);
      return;
    }
    if (code !== 'Escape') return;
    if (
      this.phase === GamePhase.PLAYING ||
      this.phase === GamePhase.TRAINING ||
      this.phase === GamePhase.EXPLORE
    ) {
      this.pauseCurrentPhase();
    } else if (this.phase === GamePhase.PAUSED) {
      this.resumeFromPause();
    }
  }

  private releaseNetworkInput(): void {
    this.keyboard.clearKeys();
    this.webcamProvider?.reset();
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

  private pauseCurrentPhase(): void {
    if (this.phase !== GamePhase.PLAYING && this.phase !== GamePhase.TRAINING &&
        this.phase !== GamePhase.EXPLORE && this.phase !== GamePhase.ROUND_TRANSITION) return;
    this.cameraPausePhase = null;
    this.pausedFrom = pauseReturnPhase(this.phase);
    this.releaseNetworkInput();
    this.phase = GamePhase.PAUSED;
    this.sound.setAmbianceIntensity('calm');
    this.pushHud();
  }

  private resumeFromPause(): void {
    if (this.phase !== GamePhase.PAUSED) return;
    const target = this.cameraPausePhase ?? this.pausedFrom;
    this.requestCameraThen(() => {
      this.cameraPausePhase = null;
      this.phase = target;
      this.sound.setAmbianceIntensity(target === GamePhase.EXPLORE ? 'calm' :
        this.arenaId === ArenaId.DARK_ARENA && this.ai.getPhase() === 2 ? 'boss' : 'combat');
      this.pushHud();
    });
  }

  private handleBlur(): void {
    if (pauseOnFocusLoss(this.mode, this.phase)) this.pauseCurrentPhase();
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
    if (expected?.move === MoveType.SPECIAL && this.playerChi < MAX_CHI) {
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

  private queuePlayerAttack(move: MoveType, path?: StrikePath): void {
    if (this.phase !== GamePhase.PLAYING && this.phase !== GamePhase.TRAINING) return;
    if (this.bossCutsceneTimer > 0) return;
    if (this.mode === 'online' && this.net.role === 'guest') {
      this.net.sendAction(move, this.playerPos, this.playerRig.root.rotation.y, true);
      this.executePlayerMove(move, path);
      return;
    }
    if (this.mode === 'daily') {
      this.prepareDailyChiForCurrentStep();
    }
    if (move === MoveType.SPECIAL && this.playerChi < MAX_CHI) {
      this.triggerCallout('CHARGE CHI FIRST');
      return;
    }
    if (this.playerHitstunTimer > 0) return;

    if (this.playerMove !== MoveType.NONE) {
      // Input buffer for crisp combos
      this.bufferedPath = path;
      this.bufferedMove = move;
      this.bufferedTimer = 0.22;
      return;
    }

    this.executePlayerMove(move, path);
  }

  private queueP2Attack(move: MoveType): void {
    if ((this.mode !== 'versus' && this.mode !== 'online') || this.phase !== GamePhase.PLAYING) return;
    if (move === MoveType.SPECIAL && this.enemyChi < MAX_CHI) return;
    if (this.enemyHitstunTimer > 0 || this.enemyMove !== MoveType.NONE) return;
    const stamina = spendMoveStamina({ value: this.enemyStamina, exhausted: this.enemyExhausted }, move);
    if (!stamina) return;
    this.enemyStamina = stamina.value;
    this.enemyExhausted = stamina.exhausted;

    const data = MOVE_DATA[move];
    this.enemyMove = move;
    this.enemyMoveTimer = 0;
    this.enemyMoveHitDone = false;
    this.enemyMoveIsFinisher = false;
    const weaponSpeed = this.gamePack === 'sword_duel'
      ? weaponStatAdjustment(this.enemyRig.getWeaponId(), 'attackSpeedMultiplier')
      : 1;
    this.enemyMoveDuration = (data.windup + data.active + data.recover) / weaponSpeed;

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
      this.enemyChi = 0;
      this.sound.playSpecial();
      this.camZoomBoost = Math.max(this.camZoomBoost, 6.5);
      this.particles.spawnRing(this._scratchA.copy(this.enemyPos).setY(1.2), 0xff6f4a, 5.2);
    } else {
      this.sound.playWhoosh(move === MoveType.LEFT_PUNCH ? 1.04 : 0.88, 0.25);
    }
  }

  private executePlayerMove(move: MoveType, path?: StrikePath): void {
    const stamina = spendMoveStamina({ value: this.playerStamina, exhausted: this.playerExhausted }, move);
    if (!stamina) {
      this.triggerCallout(this.playerExhausted ? 'EXHAUSTED · RECOVER' : 'NOT ENOUGH STAMINA');
      return;
    }
    this.playerStamina = stamina.value;
    this.playerExhausted = stamina.exhausted;
    this.strikePath = this.gamePack === 'hand_combat' ? path : undefined;
    if (this.mode === 'online' && this.net.role === 'host' && this.net.isConnected) {
      this.net.sendAction(move, this.playerPos, this.playerRig.root.rotation.y, true);
    }
    const style = STYLES[this.styleId];
    const pack = GAME_PACKS[this.gamePack];
    const statBoost = this.getPlayerStatMultipliers();
    const data = MOVE_DATA[move];
    this.playerMove = move;
    this.playerMoveTimer = 0;
    this.playerMoveHitDone = false;
    this.p1MoveIsFinisher = false;
    this.p1MoveBranch = 'none';
    const weaponSpeed = this.gamePack === 'sword_duel'
      ? weaponStatAdjustment(this.playerRig.getWeaponId(), 'attackSpeedMultiplier')
      : 1;
    this.playerMoveDuration =
      (data.windup + data.active + data.recover) /
      (style.speedMult * statBoost.spdMult * pack.speedMult * weaponSpeed);

    if (move === MoveType.DODGE_LEFT || move === MoveType.DODGE_RIGHT) {
      this.p1DodgeTimer = DODGE_DURATION_SEC;
      this.p1DodgeSide = move === MoveType.DODGE_LEFT ? 'left' : 'right';
      this.sound.playDodge(move === MoveType.DODGE_LEFT ? -0.35 : 0.35);
      this.advanceDailyTrialStep(move);
      return;
    }

    if (move === MoveType.LEFT_PUNCH) this.markTraining('leftPunch');
    if (move === MoveType.RIGHT_PUNCH) this.markTraining('rightPunch');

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
      this.playerChi = 0;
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

    if (this.mode === 'solo' || this.mode === 'arcade') this.ai.recordPlayerMove(move);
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
      this.playerChi = Math.min(MAX_CHI, this.playerChi + 22);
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

  private stepIntoPunch(from: THREE.Vector3, to: THREE.Vector3, move: MoveType,
    elapsed: number, duration: number, dt: number, ringMax: number): void {
    if (this.gamePack !== 'hand_combat' || !Number.isFinite(handReach(move))) return;
    const gap = from.distanceTo(to);
    const windup = duration * 0.36;
    if (gap <= 1.38 || gap > 2.1 || elapsed >= windup) return;
    const step = Math.min(gap - 1.38, 0.30 * Math.min(dt, windup - elapsed) / windup);
    from.lerp(to, step / gap);
    if (from.length() > ringMax) from.setLength(ringMax);
  }

  private resolvePlayerHit(): void {
    if (this.mode === 'online' && this.net.role === 'guest') return;
    const move = this.playerMove;
    const isFinisher = this.p1MoveIsFinisher;
    const branch = this.p1MoveBranch;
    const data = MOVE_DATA[move];
    const pack = GAME_PACKS[this.gamePack];

    if (pack.projectileMode && move !== MoveType.NONE) {
      const handSide = move === MoveType.LEFT_PUNCH ? 'left' : 'right';
      const origin = this.playerRig.getGloveWorldPosition(handSide, new THREE.Vector3());
      const launchCount = move === MoveType.SPECIAL ? 2 : 1;
      for (let i = 0; i < launchCount; i++) {
        const offsetOrigin =
          launchCount === 1
            ? origin
            : origin.clone().add(new THREE.Vector3((i === 0 ? -1 : 1) * 0.25, 0.1, 0));
        this.packVfx.launchProjectile({
          owner: 'p1',
          origin: offsetOrigin,
          speed: move === MoveType.SPECIAL ? 12.2 : move === MoveType.HEAVY_STRIKE ? 9.2 : 11.0,
          colorHex: move === MoveType.SPECIAL ? 0xfff0b3 : pack.accentHex,
          scale: move === MoveType.SPECIAL ? 1.35 : move === MoveType.HEAVY_STRIKE ? 1.2 : 0.95,
          onImpact: (hitPos) => {
            this.resolvePlayerStrikeImpact(move, isFinisher, hitPos, branch);
          },
        });
      }
      return;
    }

    const dist = this.playerPos.distanceTo(this.enemyPos);
    const weaponReach = this.gamePack === 'sword_duel'
      ? weaponStatAdjustment(this.playerRig.getWeaponId(), 'reachMultiplier')
      : 1;
    const reach = data.range * pack.rangeMult * weaponReach;
    const side = move === MoveType.LEFT_PUNCH ? -0.22 : move === MoveType.RIGHT_PUNCH ? 0.22 : 0;
    if ((this.gamePack === 'hand_combat' && dist > handReach(move)) || !meleeStrikeHitsTarget(
      { x: this.playerPos.x, z: this.playerPos.z }, this.playerRig.root.rotation.y,
      { x: this.enemyPos.x, z: this.enemyPos.z }, reach, side,
      move === MoveType.KICK ? 0.28 : 0.18, 0.28,
    )) {
      if (this.mode === 'solo' || this.mode === 'arcade') this.ai.recordPlayerWhiff();
      return;
    }
    this.resolvePlayerStrikeImpact(move, isFinisher, undefined, branch);
  }

  private resolvePlayerStrikeImpact(
    strikeMove: MoveType,
    isFinisher: boolean,
    impactOverride?: THREE.Vector3,
    branch: FinisherBranchId = 'none',
  ): void {
    if (strikeMove === MoveType.NONE) return;
    const data = MOVE_DATA[strikeMove];
    const pack = GAME_PACKS[this.gamePack];
    const style = STYLES[this.styleId];
    const weaponDamage = this.gamePack === 'sword_duel'
      ? weaponStatAdjustment(this.playerRig.getWeaponId(), 'damageMultiplier')
      : 1;
    const impactPos = impactOverride
      ? this._scratchA.copy(impactOverride)
      : this._scratchA.copy(this.enemyPos).lerp(this.playerPos, 0.32).setY(1.28);

    // P2 dodge slip invulnerability
    if (this.p2DodgeTimer > 0 && ['versus', 'solo', 'arcade', 'daily'].includes(this.mode)) {
      this.enemyChi = Math.min(MAX_CHI, this.enemyChi + 14);
      this.p1CounterVulnTimer = 0.75;
      this.sound.playDodge(0.3);
      this.spawnWorldPopup(impactPos, 'SLIP!', 'slip', '+14 CHI');
      this.replayRecorder.pushEvent({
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
      this.mode === 'versus' ? this.enemyHeldBlock || this.enemyHeldStrongGuard : !this.enemyExhausted && this.ai.isBlocking();
    const isStrongBlock =
      this.mode === 'versus' ? this.enemyHeldStrongGuard : this.ai.getDefenseReduction() > 0.7;
    const guardBroken =
      enemyBlocking &&
      ((isFinisher && branch === 'seismic') || ((!!data.guardBreak || isFinisher) && !isStrongBlock));

    // P2 timed parry window
    const canParry = this.mode === 'versus'
      ? this.p2ParryTimer > 0
      : (this.mode === 'solo' || this.mode === 'arcade') && !isFinisher &&
        (strikeMove === MoveType.LEFT_PUNCH || strikeMove === MoveType.RIGHT_PUNCH) && this.ai.consumeParry();
    if (enemyBlocking && canParry && strikeMove !== MoveType.SPECIAL) {
      this.p2ParryTimer = 0;
      this.p2ParryAnimTimer = 0.32;
      this.enemyChi = Math.min(MAX_CHI, this.enemyChi + 22);
      this.p1CounterVulnTimer = 0.85;
      this.playerHitstunTimer = 0.45;
      this.playerMove = MoveType.NONE;
      this.sound.playParry(0.25);
      this.camZoomBoost = Math.max(this.camZoomBoost, 5.2);
      this.particles.spawnBurst(impactPos, 0xfff0b3, 18, 4.4, 1.0);
      this.particles.spawnRing(impactPos, 0xfff0b3, 3.4);
      this.spawnWorldPopup(impactPos, 'PARRY!', 'parry', 'COUNTER!');
      this.replayRecorder.pushEvent({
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
      const chip = Math.max(1, Math.round(data.damage * weaponDamage * (1 - red) * 0.6));
      this.enemyGuard = Math.min(MAX_GUARD, this.enemyGuard + (strikeMove === MoveType.HEAVY_STRIKE ? 34 : 16));
      if (this.enemyGuard >= MAX_GUARD) {
        this.enemyGuard = 0;
        this.enemyHitstunTimer = 0.72;
        this.enemyCounterVulnTimer = 1.05;
        this.enemyAnimState = 'guard_break';
        if (this.mode === 'solo' || this.mode === 'arcade') this.ai.forceHitstun(0.9);
        this.sound.playGuardBreak();
        this.camZoomBoost = Math.max(this.camZoomBoost, 6.2);
        this.particles.spawnBurst(impactPos, 0xff8f3a, 24, 5.2, 1.2);
        this.particles.spawnRing(impactPos, 0xff8f3a, 4.2);
        this.spawnWorldPopup(impactPos, 'CRUSH!', 'break', 'GUARD CRUSH');
        this.triggerCallout('GUARD CRUSH!');
        this.replayRecorder.pushEvent({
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
      this.playerChi = Math.min(MAX_CHI, this.playerChi + 5 * style.chiGainMult);
      const blockPan =
        strikeMove === MoveType.LEFT_PUNCH
          ? -0.25
          : strikeMove === MoveType.RIGHT_PUNCH
            ? 0.25
            : 0;
      this.sound.playBlock(isStrongBlock, blockPan);
      this.particles.spawnBurst(impactPos, 0x70d0ff, 12, 3.4, 0.85);
      this.particles.spawnRing(impactPos, 0x70d0ff, 2.2);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.06);
      this.spawnWorldPopup(impactPos, `-${chip}`, 'block', 'BLOCKED');
      this.triggerCallout('BLOCKED');
      this.replayRecorder.pushEvent({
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

    const statBoost = this.getPlayerStatMultipliers();
    let dmg = data.damage * style.damageMult * statBoost.dmgMult * pack.damageMult * weaponDamage;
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
        this.playerChi = Math.min(MAX_CHI, this.playerChi + 26);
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
      dmg *= 1.35;
      this.enemyCounterVulnTimer = 0;
    }
    if (guardBroken || (isFinisher && activeBranch === 'seismic')) {
      if (guardBroken) dmg *= 1.18;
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
      if (this.mode === 'solo' || this.mode === 'arcade') this.ai.forceHitstun(0.32);
      this.spawnWorldPopup(
        impactPos,
        `-${Math.round(dmg)}`,
        isCrit || strikeMove === MoveType.SPECIAL || strikeMove === MoveType.HEAVY_STRIKE ? 'crit' : 'hit',
        isCrit ? 'COUNTER CRIT!' : undefined,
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
    this.playerChi = Math.min(
      MAX_CHI,
      this.playerChi + data.chiGain * style.chiGainMult * statBoost.chiMult * pack.chiGainMult,
    );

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
      kind: hitKind,
      x: impactPos.x,
      y: impactPos.y,
      z: impactPos.z,
      text: `-${roundDmg}`,
      sub: isFinisher ? branchLabel : guardBroken ? 'GUARD BREAK!' : isCrit ? 'COUNTER CRIT!' : undefined,
      color: isFinisher ? branchColor : strikeMove === MoveType.SPECIAL ? (pack.accentHex || style.auraColor) : pack.accentHex,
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
        : this.gamePack !== 'hand_combat'
          ? pack.accentHex
          : strikeMove === MoveType.SPECIAL
            ? style.auraColor
            : 0xffbe55;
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
    this.enemyPos.addScaledVector(pushDir, pushDist);

    if (this.phase === GamePhase.PLAYING && this.mode !== 'daily' && this.enemyHp <= 0) {
      this.finishRound('p1');
    }
  }

  private resolveEnemyAttack(move: MoveType, isP2Finisher = false): void {
    const dist = this.playerPos.distanceTo(this.enemyPos);
    if (this.mode === 'online' && this.net.role === 'guest') return;
    const data = MOVE_DATA[move];
    const pack = GAME_PACKS[this.gamePack];
    const weaponDamage = this.gamePack === 'sword_duel'
      ? weaponStatAdjustment(this.enemyRig.getWeaponId(), 'damageMultiplier')
      : 1;
    const weaponReach = this.gamePack === 'sword_duel'
      ? weaponStatAdjustment(this.enemyRig.getWeaponId(), 'reachMultiplier')
      : 1;
    const reach = data.range * pack.rangeMult * weaponReach;
    const side = move === MoveType.LEFT_PUNCH ? -0.22 : move === MoveType.RIGHT_PUNCH ? 0.22 : 0;
    if ((this.gamePack === 'hand_combat' && dist > handReach(move)) || move !== MoveType.SPECIAL && !meleeStrikeHitsTarget(
      { x: this.enemyPos.x, z: this.enemyPos.z }, this.enemyRig.root.rotation.y,
      { x: this.playerPos.x, z: this.playerPos.z }, reach, side,
      move === MoveType.KICK ? 0.28 : 0.18, 0.28,
    )) return;

    const style = STYLES[this.styleId];
    const impactPos = this._scratchA
      .copy(this.playerPos)
      .lerp(this.enemyPos, 0.32)
      .setY(1.28);

    // P1 Dodge Slip invulnerability window
    if (this.p1DodgeTimer > 0) {
      this.playerChi = Math.min(MAX_CHI, this.playerChi + 14 * style.chiGainMult);
      this.enemyCounterVulnTimer = 0.8;
      this.sound.playDodge(-0.3);
      this.camZoomBoost = Math.max(this.camZoomBoost, 3.8);
      this.spawnWorldPopup(impactPos, 'SLIP!', 'slip', '+14 CHI');
      this.triggerCallout('SLIPPED! COUNTER!');
      this.replayRecorder.pushEvent({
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
      this.playerChi = Math.min(MAX_CHI, this.playerChi + 22 * style.chiGainMult);
      this.enemyCounterVulnTimer = 0.9;
      this.enemyHitstunTimer = 0.6;
      this.enemyMove = MoveType.NONE;
      if (this.mode === 'solo' || this.mode === 'arcade') this.ai.forceHitstun(0.85);
      this.sound.playParry(-0.2);
      this.hitstopTimer = 0.065;
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.14);
      this.camZoomBoost = Math.max(this.camZoomBoost, 5.4);
      this.particles.spawnBurst(impactPos, 0xfff0b3, 22, 4.8, 1.1);
      this.particles.spawnRing(impactPos, 0xfff0b3, 3.8);
      this.spawnWorldPopup(impactPos, 'PARRY!', 'parry', 'COUNTER!');
      this.triggerCallout('PERFECT PARRY!');
      this.replayRecorder.pushEvent({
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

    const guardBroken = isBlocking && (!!data.guardBreak || isP2Finisher) && !isStrong;

    if (isBlocking && !guardBroken) {
      const statBoost = this.getPlayerStatMultipliers();
      const baseRed = Math.min(0.92, style.guardReduction + statBoost.guardBonus);
      const red = isStrong ? Math.min(0.95, baseRed + 0.14) : baseRed;
      const chip = Math.max(0, Math.round(data.damage * weaponDamage * (1 - red) * 0.5));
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
        this.particles.spawnBurst(impactPos, 0xff8f3a, 20, 4.8, 1.1);
        this.spawnWorldPopup(impactPos, 'CRUSH!', 'break', 'GUARD CRUSH');
        this.triggerCallout('YOUR GUARD SHATTERED!');
        return;
      }
      if (this.phase === GamePhase.PLAYING) {
        this.playerHp = Math.max(1, this.playerHp - chip);
      }
      this.hitsBlocked++;
      this.playerChi = Math.min(
        MAX_CHI,
        this.playerChi + (isStrong ? 14 : 9) * style.chiGainMult * statBoost.chiMult,
      );
      this.sound.playBlock(isStrong, 0);
      this.particles.spawnBurst(impactPos, isStrong ? 0xf7dc9b : 0x5fb8ff, 14, 3.6, 0.9);
      this.particles.spawnRing(impactPos, isStrong ? 0xf7dc9b : 0x5fb8ff, 2.4);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.06);
      this.spawnWorldPopup(impactPos, chip > 0 ? `-${chip}` : '0', 'block', isStrong ? 'GUARD' : 'BLOCK');
      this.triggerCallout(isStrong ? 'PERFECT GUARD!' : 'BLOCKED');
      this.replayRecorder.pushEvent({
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
    let dmg = this.phase === GamePhase.TRAINING ? 0 : Math.round(data.damage * arenaScale * diffMult * weaponDamage);
    if (isP2Finisher) dmg = Math.round(dmg * FINISHER_DAMAGE_MULT);
    const isCrit = this.p1CounterVulnTimer > 0;
    if (isCrit) {
      dmg = Math.round(dmg * 1.3);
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
    this.enemyChi = Math.min(MAX_CHI, this.enemyChi + data.chiGain);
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
      this.sound.playPackStrike(this.gamePack, enemyVariant, this.mode === 'versus' ? this.enemyComboCount : 1, enemyPan);
      this.spawnWorldPopup(
        impactPos,
        `-${dmg}`,
        isP2Finisher ? 'finisher' : isCrit ? 'crit' : 'enemy',
        isP2Finisher ? 'FINISHER!' : undefined,
      );
      this.replayRecorder.pushEvent({
        kind: isP2Finisher ? 'finisher' : isCrit ? 'crit' : 'enemy',
        x: impactPos.x,
        y: impactPos.y,
        z: impactPos.z,
        text: `-${dmg}`,
        sub: isP2Finisher ? 'FINISHER!' : undefined,
        color: 0xff5a3c,
        pan: enemyPan,
      });
    }
    this.particles.spawnBurst(impactPos, 0xff5a3c, 16, 4.4, 1.0);

    if (this.phase === GamePhase.PLAYING && this.mode !== 'daily' && this.playerHp <= 0) {
      this.finishRound('p2');
    }
  }

  private finishRound(winner: RoundOutcome, timedOut = false): void {
    if (this.phase !== GamePhase.PLAYING) return;
    this.pendingRoundTimedOut = timedOut;
    if (winner === 'draw') {
      this.pendingRoundWinner = 'draw';
      this.roundBanner = 'DRAW · REPLAY ROUND';
      this.roundTransitionTimer = 1.3;
      this.phase = GamePhase.ROUND_TRANSITION;
      this.sound.playGong(false);
      this.replayRecorder.pushEvent({ kind: 'gong', x: 0, y: 1.3, z: 0, text: 'DRAW', callout: 'REPLAY ROUND' });
      this.pushHud();
      return;
    }
    if (timedOut) this.sound.playGong(false);
    else this.sound.playKo();
    this.enemyTelegraphKind = 'none';
    this.camZoomBoost = Math.max(this.camZoomBoost, 8.0);
    const koPos = winner === 'p1' ? this.enemyPos : this.playerPos;
    this.replayRecorder.pushEvent({
      kind: timedOut ? 'gong' : 'ko',
      x: koPos.x,
      y: 1.25,
      z: koPos.z,
      text: timedOut ? 'TIME' : 'K.O.!',
      color: 0xffd166,
      callout: timedOut ? 'TIME UP' : winner === 'p1' ? 'K.O.!' : 'DOWN!',
    });
    const result = resolveLocalRound({ p1: this.playerRounds, p2: this.enemyRounds }, winner, ROUNDS_TO_WIN);
    this.playerRounds = result.score.p1;
    this.enemyRounds = result.score.p2;
    if (winner === 'p1') {
      this.enemyAnimState = 'ko';
      this.enemyAnimProgress = 0;
    } else {
      this.playerKoProgress = 0;
    }

    if (result.matchWinner && this.mode !== 'online') {
      this.pendingRoundWinner = winner;
      this.pendingMatchVictory = result.matchWinner === 'p1';
      this.roundBanner = timedOut
        ? (this.mode === 'versus' ? `TIME · ${winner === 'p1' ? 'P1' : 'P2'} WINS` : `TIME · ${winner === 'p1' ? 'VICTORY' : 'DEFEAT'}`)
        : this.mode === 'versus'
        ? (winner === 'p1' ? 'P1 WINS · K.O.!' : 'P2 WINS · K.O.!')
        : winner === 'p1' ? 'K.O.! · MATCH' : 'DOWN! · MATCH';
      this.roundTransitionTimer = FINAL_KO_SECONDS;
      this.phase = GamePhase.ROUND_TRANSITION;
      this.pushHud();
      return;
    }

    if (result.matchWinner === 'p1') {
      this.finishMatch(true);
      return;
    }
    if (result.matchWinner === 'p2') {
      this.finishMatch(false);
      return;
    }

    this.pendingRoundWinner = winner;
    this.roundBanner = timedOut ? 'TIME · ROUND DECIDED' :
      this.mode === 'versus'
        ? winner === 'p1'
          ? 'P1 K.O.!'
          : 'P2 K.O.!'
        : winner === 'p1'
          ? 'K.O.!'
          : 'ROUND LOST';
    this.roundTransitionTimer = 1.75;
    this.phase = GamePhase.ROUND_TRANSITION;
    this.pushHud();
  }

  private finishMatch(victory: boolean): void {
    this.sound.setAmbianceIntensity('calm');
    this.sound.playGong(victory);
    if (this.mode === 'online' && this.net.role === 'host') {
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
        if (this.mode === 'arcade' && this.save.arcadeRun?.stage === this.arcadeStage) {
          const result = completeArcadeStage(this.save.arcadeRun, this.score, this.playerRounds, this.enemyRounds);
          this.save.arcadeRun = result.next;
          if (result.completed) {
            this.save.lastArcade = result.completed;
            this.save.arcadeClears += 1;
          }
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

  private handleNetMessage(msg: NetMessage): void {
    if (msg.type === 'start_match') {
      this.mode = 'online';
      this.startMatch(GamePhase.PLAYING);
      return;
    }
    if (msg.type === 'rematch') {
      this.startMatch(GamePhase.PLAYING);
      return;
    }
    if (msg.type === 'combat_action' && this.mode === 'online') {
      this.enemyPos.set(msg.position[0], msg.position[1], msg.position[2]);
      if (msg.action === MoveType.BLOCK) {
        this.enemyHeldBlock = !!msg.pressed;
        if (msg.pressed) this.p2ParryTimer = PARRY_WINDOW_SEC;
      } else if (msg.action === MoveType.STRONG_GUARD) {
        this.enemyHeldStrongGuard = !!msg.pressed;
        if (msg.pressed) this.p2ParryTimer = PARRY_WINDOW_SEC;
      } else {
        this.queueP2Attack(msg.action);
      }
      return;
    }
    if (msg.type === 'pose' && this.mode === 'online') {
      this.enemyPos.set(msg.position[0], msg.position[1], msg.position[2]);
      this.enemyHeldBlock = msg.blocking;
      this.enemyHeldStrongGuard = msg.strongGuard;
      return;
    }
    if (msg.type === 'state_sync' && this.mode === 'online' && this.net.role === 'guest') {
      this.enemyHp = msg.p1Hp;
      this.playerHp = msg.p2Hp;
      this.enemyChi = msg.p1Chi;
      this.playerChi = msg.p2Chi;
      this.enemyGuard = msg.p1Guard;
      this.playerGuard = msg.p2Guard;
      this.enemyStamina = msg.p1Stamina;
      this.playerStamina = msg.p2Stamina;
      this.enemyExhausted = msg.p1Exhausted;
      this.playerExhausted = msg.p2Exhausted;
      this.enemyRounds = msg.p1Rounds;
      this.playerRounds = msg.p2Rounds;
      this.roundNumber = msg.roundNumber;
      this.roundTimer = msg.roundTimer;
      this.enemyComboCount = msg.p1Combo;
      this.comboCount = msg.p2Combo;
      this.enemyFinisherReady = msg.p1Finisher;
      this.p1FinisherReady = msg.p2Finisher;
      this.roundBanner = msg.banner;
      this.enemyPos.set(msg.p1Pos[0], msg.p1Pos[1], msg.p1Pos[2]);
      if (msg.p2Rounds >= ROUNDS_TO_WIN && this.phase !== GamePhase.VICTORY) {
        this.finishMatch(true);
        return;
      }
      if (msg.p1Rounds >= ROUNDS_TO_WIN && this.phase !== GamePhase.DEFEAT) {
        this.finishMatch(false);
        return;
      }
      this.pushHud();
    }
  }

  private clearRemoteRigs(): void {
    this.playerRig?.setIdentityLabel('', '');
    for (const rig of this.remoteRigs.values()) {
      this.remove(rig.root);
      rig.dispose();
    }
    this.remoteRigs.clear();
    this.remotePositions.clear();
    this.remoteMotion.clear();
    this.onlineKnockouts.clear();
  }

  private leaveServerRoom(): void {
    void this.voiceChat?.leave();
    this.authClient?.disconnect();
    this.lastServerRoomPhase = 'lobby';
    this.clearRemoteRigs();
    if (this.mode === 'server_arena') {
      this.mode = 'solo';
      this.enemyRig.root.visible = true;
      this.playerRig.root.visible = true;
    }
  }

  private duelCount = 0;
  private handleServerRoomSnapshot(srv: AuthRoomSnapshot): void {
    if (!srv.connected || srv.phase !== 'fighting') this.duelCount = 0;
    const previousConnectionStatus = this.lastServerConnectionStatus;
    if (!srv.connected || srv.phase !== 'fighting') this.remoteMotion.clear();
    else {
      if (previousConnectionStatus !== 'connected' || this.lastServerRoomPhase !== 'fighting') this.remoteMotion.clear();
      this.remoteMotion.push(srv.fighters, performance.now(), srv.selfId);
    }
    this.lastServerConnectionStatus = srv.status;
    if (this.mode === 'server_arena' && srv.status === 'reconnecting' && previousConnectionStatus !== 'reconnecting') {
      this.triggerCallout('RECONNECTING');
    } else if (this.mode === 'server_arena' && srv.connected && previousConnectionStatus === 'reconnecting') {
      this.triggerCallout('CONNECTION RESTORED');
    }
    if (this.mode === 'server_arena' && !srv.connected &&
        (srv.status === 'disconnected' || srv.status === 'error')) {
      this.leaveServerRoom();
      this.phase = GamePhase.TITLE;
      this.sound.setAmbianceIntensity('calm');
      this.triggerCallout('ROOM CONNECTION LOST');
      this.pushHud();
      return;
    }
    const isServerRematch = this.mode === 'server_arena' && this.lastServerRoomPhase === 'ended' && srv.phase === 'fighting';
    this.lastServerRoomPhase = srv.phase;
    if (isServerRematch) {
      this.phase = srv.selfTeam === 'spectator' || this.keyboardMode || this.cameraStatus === 'active' ? GamePhase.PLAYING : GamePhase.PAUSED;
      this.roundNumber = 1;
      this.playerRounds = 0;
      this.enemyRounds = 0;
      this.score = 0;
      this.hitsLanded = 0;
      this.hitsBlocked = 0;
      this.enemyRig.root.visible = false;
      this.playerRig.root.visible = srv.selfTeam !== 'spectator';
      this.sound.setAmbianceIntensity(this.phase === GamePhase.PLAYING ? 'combat' : 'calm');
      if (this.phase === GamePhase.PLAYING && !srv.countdown) this.sound.playGong(true);
      this.triggerCallout(this.phase === GamePhase.PLAYING ? 'REMATCH · ROUND 1!' : 'ENABLE CAMERA TO FIGHT');
    }
    if ((!srv.connected || srv.phase === 'ended' || srv.selfTeam === 'spectator') &&
        (this.voiceChat?.isJoined || this.voiceChat?.getState().status === 'connecting')) {
      void this.voiceChat.leave();
    }
    if (srv.connected && srv.fighters.length && this.gamePack !== srv.gamePack) {
      this.setGamePack(srv.gamePack);
    }
    if (srv.mode === '1v1') {
      const nextPlayerRounds = srv.selfTeam === 'blue' ? srv.blueScore : srv.redScore;
      const nextEnemyRounds = srv.selfTeam === 'blue' ? srv.redScore : srv.blueScore;
      if (this.mode === 'server_arena') {
        if (nextPlayerRounds !== this.playerRounds || nextEnemyRounds !== this.enemyRounds) {
          this.triggerCallout(nextPlayerRounds > this.playerRounds ? 'ROUND WON' : 'ROUND LOST');
        } else if (srv.roundNumber !== this.roundNumber && srv.roundTransitionTimer <= 0) {
          this.sound.playGong(true);
          this.triggerCallout(`ROUND ${srv.roundNumber} · FIGHT!`);
        }
      }
      this.roundNumber = srv.roundNumber;
      this.playerRounds = nextPlayerRounds;
      this.enemyRounds = nextEnemyRounds;
    }
    if (srv.connected && srv.phase === 'fighting') {
      if (this.mode !== 'server_arena') {
        this.mode = 'server_arena';
        const spectating = srv.selfTeam === 'spectator';
        this.phase = spectating || this.keyboardMode || this.cameraStatus === 'active' ? GamePhase.PLAYING : GamePhase.PAUSED;
        this.roundNumber = 1;
        this.playerRounds = 0;
        this.enemyRounds = 0;
        this.score = 0;
        this.hitsLanded = 0;
        this.hitsBlocked = 0;
        this.unlockMessage = '';
        this.roundBanner = '';
        this.enemyRig.root.visible = false;
        this.playerRig.root.visible = srv.selfTeam !== 'spectator';
        this.sound.setAmbianceIntensity(this.phase === GamePhase.PLAYING ? 'combat' : 'calm');
        if (!srv.countdown) this.sound.playGong(true);
        this.triggerCallout(
          this.phase === GamePhase.PLAYING
            ? `${srv.mode.toUpperCase()} · ${GAME_PACKS[srv.gamePack]?.badge ?? 'FIGHT'}!`
            : 'ENABLE CAMERA TO FIGHT',
        );
      }
      const count = srv.countdown ?? 0;
      if (this.duelCount !== count) {
        this.duelCount = count;
        if (!count) { this.triggerCallout('FIGHT!'); this.sound.playGong(true); }
      }
      this.roundTimer = srv.roundTimer;
    } else if (
      this.mode === 'server_arena' &&
      srv.phase === 'ended' &&
      (this.phase === GamePhase.PLAYING || this.phase === GamePhase.PAUSED)
    ) {
      let won = false;
      if (srv.mode === 'royale') {
        won = !!srv.winnerId && srv.selfId === srv.winnerId;
      } else if (srv.selfTeam === 'red') {
        won = srv.redScore > srv.blueScore;
      } else if (srv.selfTeam === 'blue') {
        won = srv.blueScore > srv.redScore;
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
      this.spawnWorldPopup(this._scratchA, ev.text, popupKind);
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
        this.sound.playPackStrike(srv.gamePack, 'right', 2, 0);
        this.particles.spawnBurst(this._scratchA, 0xffbe55, 14, 4.0, 0.9);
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
    if (this.settingsOpen || document.hidden || this.duelCount > 0) {
      input.moveX = input.moveZ = 0;
      input.guardHeld = input.strongGuardHeld = false;
      input.actions = [];
    }
    this.playerRig.setTrackedHands(input.trackedHands, xb.core.camera);
    const srv = this.authClient.getSnapshot();
    if (!srv.countdown && srv.roundTransitionTimer <= 0) this.deviceTest.input(input);
    this.deviceTest.server(srv);
    const pack = GAME_PACKS[srv.gamePack] ?? GAME_PACKS.hand_combat;
    this.roundTimer = srv.roundTimer;
    if (srv.mode === '1v1') {
      this.roundNumber = srv.roundNumber;
      this.playerRounds = srv.selfTeam === 'blue' ? srv.blueScore : srv.redScore;
      this.enemyRounds = srv.selfTeam === 'blue' ? srv.redScore : srv.blueScore;
    }

    // Dispatch immediate action events (plus local audio feedback)
    let triggeredAction: MoveType = MoveType.NONE;
    for (const ev of input.actions) {
      if (srv.countdown) break;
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
    if (triggeredAction === MoveType.NONE && (this.srvInputTimer <= 0 || axisChanged)) {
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
    const activeIds = this.activeRemoteIds;
    activeIds.clear();
    const damp = 1 - Math.exp(-16 * dt);
    const renderTime = performance.now();
    const motion = this.remoteMotionSample;

    let selfFighter = null;
    let focusOpponent = null;
    let bestOppD2 = Infinity;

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
        rig.setFightingStyle(st.id);
        rig.setGamePack(srv.gamePack);
        this.add(rig.root);
        rPos = new THREE.Vector3(f.x, 0, f.z);
        rig.root.position.copy(rPos);
        this.remoteRigs.set(f.id, rig);
        this.remotePositions.set(f.id, rPos);
      }

      if (!this.remoteMotion.sample(f.id, renderTime, motion)) {
        motion.x = f.x; motion.z = f.z; motion.yaw = f.yaw;
        motion.vx = 0; motion.vz = 0;
        motion.move = f.move; motion.moveProgress = f.moveProgress;
        motion.blocking = f.blocking; motion.strongGuard = f.strongGuard;
        motion.hitstun = f.hitstun; motion.ko = f.ko;
      }
      // Derive gait from the snapshot segment, independent of render frame rate.
      const vx = motion.vx / 3.1;
      const vz = motion.vz / 3.1;
      const speed = Math.min(1, Math.hypot(vx, vz));
      const sin = Math.sin(motion.yaw);
      const cos = Math.cos(motion.yaw);
      rPos.set(motion.x, 0, motion.z);
      rig.root.position.copy(rPos);
      rig.root.rotation.y = motion.yaw;
      rig.root.visible = true;
      const koProgress = this.onlineKnockouts.update(f.id, motion.ko, dt);
      const anim: FighterAnimState = motion.ko
        ? 'ko'
        : motion.hitstun
          ? 'hit'
          : motion.move !== MoveType.NONE
            ? rig.mapMoveToAnim(motion.move)
            : motion.strongGuard
              ? 'strong_guard'
              : motion.blocking
                ? 'block'
                : speed > 0.12 ? 'walk' : 'idle';
      rig.setMoveState(anim, motion.ko ? koProgress : motion.moveProgress || 0, speed, vz * sin - vx * cos, vx * sin + vz * cos);
      if (srv.mode === '1v1') rig.setIdentityLabel((f.id === 'bot-hard' ? 'AI · ' : 'RIVAL · ') + f.name, f.team);
      rig.setWeapon(f.weaponId);
      rig.setChiAura(f.chi / MAX_CHI);
      rig.update(dt);

      const dx = f.x - this.playerPos.x;
      const dz = f.z - this.playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (!f.ko && (srv.mode === 'royale' || f.team !== srv.selfTeam) && d2 < bestOppD2) {
        bestOppD2 = d2;
        focusOpponent = f;
      }
    }

    for (const [id, rig] of this.remoteRigs.entries()) {
      if (!activeIds.has(id)) {
        this.remove(rig.root);
        rig.dispose();
        this.remoteRigs.delete(id);
        this.remotePositions.delete(id);
      }
    }
    this.onlineKnockouts.retain(activeIds, srv.selfId);

    if (selfFighter) {
      this.playerRig.setIdentityLabel(srv.mode === '1v1' ? 'YOU · ' + selfFighter.name : '', selfFighter.team);
      this.playerRig.setWeapon(selfFighter.weaponId);
      this._scratchA.set(selfFighter.x, 0, selfFighter.z);
      const respawned = this.onlineKnockouts.isDown(selfFighter.id) && !selfFighter.ko;
      this.playerPos.lerp(this._scratchA, this.playerRig.root.visible && !respawned ? damp : 1);
      this.playerRig.root.position.copy(this.playerPos);
      this.playerRig.root.rotation.y = lerpAngle(
        this.playerRig.root.rotation.y,
        selfFighter.yaw,
        damp,
      );
      this.playerRig.root.visible = true;
      const koProgress = this.onlineKnockouts.update(selfFighter.id, selfFighter.ko, dt);
      this.playerHp = selfFighter.hp;
      this.playerChi = selfFighter.chi;
      this.playerGuard = selfFighter.guard;
      if (typeof selfFighter.stamina === 'number') this.playerStamina = selfFighter.stamina;
      if (typeof selfFighter.exhausted === 'boolean') this.playerExhausted = selfFighter.exhausted;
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
      this.playerRig.setMoveState(selfAnim, selfFighter.ko ? koProgress : selfFighter.moveProgress || 0, Math.hypot(input.moveX, input.moveZ), input.moveX, input.moveZ);
      this.playerRig.setChiAura(selfFighter.chi / MAX_CHI);
      this.playerRig.update(dt);
    } else {
      this.playerRig.root.visible = false;
      this.onlineKnockouts.update(srv.selfId, false, 0);
    }

    if (focusOpponent) {
      this.enemyHp = focusOpponent.hp;
      this.enemyMaxHp = focusOpponent.maxHp;
      this.enemyChi = focusOpponent.chi;
      this.enemyGuard = focusOpponent.guard;
      this.enemyStamina = typeof focusOpponent.stamina === 'number' ? focusOpponent.stamina : 100;
      this.enemyExhausted = focusOpponent.exhausted === true;
      this.enemyPos.set(focusOpponent.x, 0, focusOpponent.z);
    }

    if (this.playerDamageFlash > 0) {
      this.playerDamageFlash = Math.max(0, this.playerDamageFlash - dt * 2.4);
    }

    this.particles.update(dt, xb.core.camera.position);
    this.updateCamera(dt);
    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.05) {
      this.hudThrottle = 0;
      this.pushHud();
    }
  }

  update() {
    const nowMs = performance.now();
    const renderer=xb.core.renderer;
    const rendererFrame=renderer instanceof THREE.WebGLRenderer?renderer.info.render.frame:null;
    if(rendererFrame===null&&!this.renderRateUnavailableShown){
      this.hud?.setRendererPerformance('Unavailable: the active renderer does not expose the WebGL render-frame counter.');
      this.renderRateUnavailableShown=true;
    }else if(rendererFrame!==null){
      this.renderRateUnavailableShown=false;
    }
    if(this.renderCallRate.record(nowMs,rendererFrame)){
      const rate=this.renderCallRate.snapshot();
      this.hud?.setRendererPerformance(`WebGL render submissions/s · median ${rate.medianCallsPerSecond!.toFixed(1)} · p95 ${rate.p95CallsPerSecond!.toFixed(1)} · ${rate.sampleCount} one-second windows.`);
    }
    const wasRecording = this.deviceTest.running;
    this.deviceTest.frame(nowMs, rendererFrame, !document.hidden && !this.settingsOpen &&
      (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING || this.phase === GamePhase.EXPLORE));
    if (wasRecording && !this.deviceTest.running) this.hud?.setDeviceTestState(false, true);
    const rawDt = this.lastFrameMs > 0 ? (nowMs - this.lastFrameMs) / 1000 : 1 / 60;
    this.lastFrameMs = nowMs;
    if (renderer instanceof THREE.WebGLRenderer && !renderer.xr.isPresenting) {
      const scale = this.graphicsQuality === 'auto' ? this.adaptiveResolution.update(rawDt * 1000, !document.hidden) : null;
      if (scale !== null) { this.graphicsScale = scale; this.graphicsDirty = true; }
      if (this.graphicsDirty) {
        const profile = graphicsProfile(this.graphicsQuality, window.devicePixelRatio, this.graphicsLowPower, this.graphicsScale);
        renderer.setPixelRatio(profile.pixelRatio);
        if (setAdaptiveShadowScale(this.keyLight, profile.shadowSize, 1)) {
          renderer.shadowMap.needsUpdate = true;
        }
        this.hud?.setGraphicsProfile(profile.pixelRatio, profile.shadowSize);
        this.graphicsDirty = false;
      }
    }
    const activeLocalPlay = this.mode !== 'online' && this.mode !== 'server_arena' &&
      (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TRAINING ||
       this.phase === GamePhase.EXPLORE || this.phase === GamePhase.ROUND_TRANSITION);
    const steps = localFrameSteps(rawDt, activeLocalPlay);
    const transitionDt = (this.phase === GamePhase.ROUND_TRANSITION || (this.phase === GamePhase.PLAYING && this.localFightCountdown > 0))
      ? transitionFrameSeconds(rawDt, !document.hidden) / steps.count : steps.dt;
    for (let i = 0; i < steps.count; i++) this.updateSimulation(steps.dt, nowMs, transitionDt);
    // Follow the rendered positions once per frame, including remote fighters.
    this.shadowFighters.length = 0;
    if (this.phase !== GamePhase.TITLE) {
      if (this.playerRig.root.visible) this.shadowFighters.push(this.playerPos);
      if (this.mode === 'server_arena') {
        for (const position of this.remotePositions.values()) this.shadowFighters.push(position);
      } else if (this.phase !== GamePhase.EXPLORE) {
        this.shadowFighters.push(this.enemyPos);
      }
    }
    this.shadowFraming.update(this.keyLight, this.sunOffset, this.shadowFighters);
    // Arena decoration is presentation-only. Update its instance matrices
    // once per rendered frame even when simulation needs catch-up steps.
    this.arena?.update(this.simTime, steps.dt * steps.count, this.graphicsQuality === "low" || (this.graphicsQuality === "auto" && (this.graphicsLowPower || this.graphicsScale < 0.8)));
    if (this.arena) for (const portal of this.arena.portals) {
      if (portal.ringMesh.parent) portal.ringMesh.parent.visible = this.phase === GamePhase.EXPLORE;
    }
  }

  private updateSimulation(dt: number, nowMs: number, transitionDt = dt): void {
    this.simTime += dt;

    // Hitstop freeze frame for crunchy fighting-game feel
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer -
        (this.phase === GamePhase.ROUND_TRANSITION ? transitionDt : dt));
      this.updateCamera(dt);
      return;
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
        this.enemyRig.setMoveState(this.matchEndedByTime ? 'idle' : 'ko', this.enemyAnimProgress, 0);
        this.playerRig.setMoveState('victory', 0, 0);
        this.playerRig.setChiAura(1.0);

        this.fireworkTimer -= dt;
        if (this.fireworkTimer <= 0) {
          this.launchVictoryFirework(false);
          this.fireworkTimer = 0.78 + Math.random() * 0.36;
        }
      } else if (this.phase === GamePhase.DEFEAT) {
        this.playerKoProgress = Math.min(1, this.playerKoProgress + dt * 2.2);
        this.playerRig.setMoveState(this.matchEndedByTime ? 'idle' : 'ko', this.playerKoProgress, 0);
        this.enemyRig.setMoveState('victory', 0, 0);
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
      this.roundTransitionTimer -= transitionDt;
      const draw = this.pendingRoundWinner === 'draw';
      const playerWon = this.pendingRoundWinner === 'p1';
      const pose = roundTransitionPose(this.roundTransitionTimer, this.pendingMatchVictory !== null, this.pendingRoundTimedOut);
      const standing = pose.state === 'get_up' || this.pendingRoundTimedOut;
      const state = draw ? 'idle' : pose.state;
      const progress = pose.progress;
      this.p1AnimState = draw || playerWon ? 'idle' : state;
      this.p2AnimState = draw ? 'idle' : playerWon ? state : 'idle';
      this.p1AnimP = playerWon ? 0 : progress;
      this.p2AnimP = playerWon ? progress : 0;
      this.playerRig.setMoveState(this.p1AnimState, this.p1AnimP, 0);
      this.enemyRig.setMoveState(this.p2AnimState, this.p2AnimP, 0);
      const poseDt = standing ? transitionDt : transitionDt * 0.55;
      this.playerRig.update(poseDt);
      this.enemyRig.update(poseDt);
      this.particles.update(dt * 0.65, xb.core.camera.position);
      this.updateCamera(dt);
      this.captureReplayFrame(dt);
      if (this.roundTransitionTimer <= 0) {
        if (this.pendingMatchVictory !== null) {
          const victory = this.pendingMatchVictory;
          this.pendingMatchVictory = null;
          this.pendingRoundWinner = null;
          this.matchEndedByTime = this.pendingRoundTimedOut;
          this.pendingRoundTimedOut = false;
          this.roundBanner = '';
          if (victory) this.enemyAnimProgress = 1;
          else this.playerKoProgress = 1;
          this.finishMatch(victory);
          return;
        }
        this.roundNumber = nextLocalRoundNumber(this.roundNumber, this.pendingRoundWinner ?? 'draw');
        this.roundBanner = '';
        this.pendingRoundWinner = null;
        this.pendingRoundTimedOut = false;
        this.phase = GamePhase.PLAYING;
        this.resetRoundState(true);
        this.sound.playGong(true);
        const isFinal =
          this.playerRounds === ROUNDS_TO_WIN - 1 &&
          this.enemyRounds === ROUNDS_TO_WIN - 1;
        const rCallout = draw ? `ROUND ${this.roundNumber} · REPLAY` :
          isFinal ? 'FINAL ROUND · FIGHT!' : `ROUND ${this.roundNumber} · FIGHT!`;
        this.triggerCallout(rCallout);
        this.replayRecorder.pushEvent({
          kind: 'gong',
          x: 0,
          y: 1.3,
          z: 0,
          text: `ROUND ${this.roundNumber}`,
          callout: rCallout,
        });
        this.captureReplayFrame(0.01, true);
      }
      this.pushHud();
      return;
    }

    // Pre-fight: consume gesture/key edges without advancing combat, AI, stamina or the clock.
    if (this.phase === GamePhase.PLAYING && this.localFightCountdown > 0) {
      const previous = Math.ceil(this.localFightCountdown - 1e-8);
      this.localFightCountdown = Math.max(0, this.localFightCountdown - transitionDt);
      if (this.localFightCountdown < 1e-8) this.localFightCountdown = 0;
      this.inputHub.poll(dt, nowMs);
      this.playerRig.setMoveState('idle', 0, 0);
      this.enemyRig.setMoveState('idle', 0, 0);
      this.playerRig.update(dt);
      this.enemyRig.update(dt);
      this.updateCamera(dt);
      if (this.localFightCountdown === 0) {
        this.sound.playGong(true);
        this.triggerCallout('FIGHT!');
      }
      if (previous !== Math.ceil(this.localFightCountdown - 1e-8)) this.pushHud();
      return;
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
    if (this.phase === GamePhase.PLAYING) {
      if (this.mode === 'daily') {
        if (this.dailyMistakeTimer > 0) {
          this.dailyMistakeTimer = Math.max(0, this.dailyMistakeTimer - dt);
        }
        this.dailyTimeLeft = Math.max(0, this.dailyTimeLeft - dt);
        this.roundTimer = this.dailyTimeLeft;
        if (this.dailyTimeLeft <= 0) {
          this.triggerCallout('TIME UP!');
          this.finishMatch(false);
          return;
        }
      } else {
        this.roundTimer = Math.max(0, this.roundTimer - dt);
        if (this.roundTimer <= 0) {
          // Peer-to-peer sessions retain their existing synchronized outcome protocol.
          const outcome = this.mode === 'online'
            ? this.playerHp >= this.enemyHp ? 'p1' : 'p2'
            : roundTimeoutOutcome(this.playerHp, PLAYER_MAX_HP, this.enemyHp, this.enemyMaxHp);
          this.finishRound(outcome, this.mode !== 'online');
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
    const pStamina = advanceStamina({ value: this.playerStamina, exhausted: this.playerExhausted }, dt,
      this.playerHeldStrongGuard ? 'strong' : this.playerHeldBlock ? 'block' : 'none', this.playerMove !== MoveType.NONE);
    this.playerStamina = pStamina.state.value;
    this.playerExhausted = pStamina.state.exhausted;
    if (pStamina.guard === 'none' && (this.playerHeldBlock || this.playerHeldStrongGuard)) {
      this.playerHeldBlock = false;
      this.playerHeldStrongGuard = false;
      if (this.mode === 'online' && this.net.isConnected) this.net.sendAction(MoveType.BLOCK, this.playerPos, this.playerRig.root.rotation.y, false);
    }
    const eStamina = advanceStamina({ value: this.enemyStamina, exhausted: this.enemyExhausted }, dt,
      this.enemyHeldStrongGuard ? 'strong' : this.enemyHeldBlock ? 'block' : 'none', this.enemyMove !== MoveType.NONE);
    this.enemyStamina = eStamina.state.value;
    this.enemyExhausted = eStamina.state.exhausted;
    if (eStamina.guard === 'none') { this.enemyHeldBlock = false; this.enemyHeldStrongGuard = false; }
    if (!this.playerHeldBlock && !this.playerHeldStrongGuard && this.playerGuard > 0) {
      this.playerGuard = Math.max(0, this.playerGuard - dt * 16);
    }
    if (!this.enemyHeldBlock && !this.enemyHeldStrongGuard && this.enemyGuard > 0) {
      this.enemyGuard = Math.max(0, this.enemyGuard - dt * 16);
    }

    // Periodic P2P state sync (Host -> Guest) & pose heartbeat
    if (this.mode === 'online' && this.net.isConnected) {
      this.netSyncTimer -= dt;
      if (this.netSyncTimer <= 0) {
        this.netSyncTimer = 0.08;
        if (this.net.role === 'host') {
          this.net.send({
            type: 'state_sync',
            p1Hp: this.playerHp,
            p2Hp: this.enemyHp,
            p1Chi: this.playerChi,
            p2Chi: this.enemyChi,
            p1Guard: this.playerGuard,
            p2Guard: this.enemyGuard,
            p1Stamina: this.playerStamina,
            p2Stamina: this.enemyStamina,
            p1Exhausted: this.playerExhausted,
            p2Exhausted: this.enemyExhausted,
            p1Rounds: this.playerRounds,
            p2Rounds: this.enemyRounds,
            roundNumber: this.roundNumber,
            roundTimer: this.roundTimer,
            p1Pos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
            p2Pos: [this.enemyPos.x, this.enemyPos.y, this.enemyPos.z],
            p1Combo: this.comboCount,
            p2Combo: this.enemyComboCount,
            p1Finisher: this.p1FinisherReady,
            p2Finisher: this.enemyFinisherReady,
            banner: this.roundBanner,
          });
        } else {
          this.net.send({
            type: 'pose',
            position: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
            rotation: this.playerRig.root.rotation.y,
            blocking: this.playerHeldBlock,
            strongGuard: this.playerHeldStrongGuard,
          });
        }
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

    const inputState = this.inputHub.poll(dt, nowMs);
    this.deviceTest.input(inputState);
    this.playerRig.setTrackedHands(inputState.trackedHands, xb.core.camera);

    const canGuard = !this.playerExhausted && this.playerStamina > 0;
    if (inputState.guardHeld && canGuard && !this.playerHeldBlock) {
      this.sound.playGuardRaise(false);
      this.p1ParryTimer = PARRY_WINDOW_SEC;
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.BLOCK, this.playerPos, this.playerRig.root.rotation.y, true);
      }
      this.advanceDailyTrialStep(MoveType.BLOCK);
      this.recordCustomAbilityInput(MoveType.BLOCK);
      this.markTraining('block');
    } else if ((!inputState.guardHeld || !canGuard) && this.playerHeldBlock) {
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.BLOCK, this.playerPos, this.playerRig.root.rotation.y, false);
      }
    }
    this.playerHeldBlock = inputState.guardHeld && canGuard;

    if (inputState.strongGuardHeld && canGuard && !this.playerHeldStrongGuard) {
      this.sound.playGuardRaise(true);
      this.p1ParryTimer = PARRY_WINDOW_SEC;
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.STRONG_GUARD, this.playerPos, this.playerRig.root.rotation.y, true);
      }
      this.advanceDailyTrialStep(MoveType.STRONG_GUARD);
      this.recordCustomAbilityInput(MoveType.STRONG_GUARD);
      this.markTraining('strongGuard');
    } else if ((!inputState.strongGuardHeld || !canGuard) && this.playerHeldStrongGuard) {
      if (this.mode === 'online' && this.net.isConnected) {
        this.net.sendAction(MoveType.STRONG_GUARD, this.playerPos, this.playerRig.root.rotation.y, false);
      }
    }
    this.playerHeldStrongGuard = inputState.strongGuardHeld && canGuard;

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
      this.queuePlayerAttack(ev.action, ev.strikePath);
    }

    const inputLength = Math.max(1, Math.hypot(inputState.moveX, inputState.moveZ));
    const moveForward = inputState.moveZ / inputLength;
    const moveStrafe = inputState.moveX / inputLength;

    const toEnemy = this.fightForward.subVectors(this.enemyPos, this.playerPos).setY(0);
    const dist = Math.max(0.001, toEnemy.length());
    toEnemy.divideScalar(dist);
    const rightVec = this.fightRight.set(-toEnemy.z, 0, toEnemy.x);

    const playerMoveSpeed = this.playerMove !== MoveType.NONE || this.playerHeldBlock || this.playerHeldStrongGuard ? 0.6 : 2.9;
    advanceFootwork(this.playerFootwork, this.playerPos,
      (toEnemy.x * moveForward + rightVec.x * moveStrafe * 0.85) * playerMoveSpeed,
      (toEnemy.z * moveForward + rightVec.z * moveStrafe * 0.85) * playerMoveSpeed,
      dt, this.playerHitstunTimer > 0);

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
      this.playerHitstunTimer = Math.max(0, this.playerHitstunTimer - dt);
      this.p1AnimState = 'hit';
      this.p1AnimP = 1 - this.playerHitstunTimer / 0.25;
    } else if (this.p1DodgeTimer > 0 && this.playerMove === MoveType.NONE) {
      this.p1AnimState = this.p1DodgeSide === 'left' ? 'dodge_left' : 'dodge_right';
      this.p1AnimP = 1 - this.p1DodgeTimer / DODGE_DURATION_SEC;
    } else if (this.playerMove !== MoveType.NONE) {
      if (moveForward >= 0) this.stepIntoPunch(this.playerPos, this.enemyPos, this.playerMove,
        this.playerMoveTimer, this.playerMoveDuration, dt, ringMax);
      this.playerMoveTimer += dt;
      const p = Math.min(1, this.playerMoveTimer / Math.max(0.01, this.playerMoveDuration));
      const isDodge =
        this.playerMove === MoveType.DODGE_LEFT || this.playerMove === MoveType.DODGE_RIGHT;
      if (!isDodge && !this.playerMoveHitDone && p >= 0.36) {
        this.playerMoveHitDone = true;
        this.resolvePlayerHit();
      }
      this.p1AnimState = this.p1MoveIsFinisher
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
          this.executePlayerMove(next, this.bufferedPath);
        }
      }
    } else if (this.playerHeldStrongGuard) {
      this.p1AnimState = 'strong_guard';
      this.p1AnimP = 1;
    } else if (this.playerHeldBlock) {
      this.p1AnimState = 'block';
      this.p1AnimP = 1;
    } else {
      const mag = Math.min(1, Math.hypot(this.playerFootwork.x, this.playerFootwork.z) / 2.9);
      this.p1AnimState = mag > 0.1 ? 'walk' : 'idle';
      this.p1AnimP = 0;
      this.p1MoveSpd = mag;
    }
    const gaitX = (this.playerFootwork.x * rightVec.x + this.playerFootwork.z * rightVec.z) / 2.9;
    const gaitZ = (this.playerFootwork.x * toEnemy.x + this.playerFootwork.z * toEnemy.z) / 2.9;
    this.playerRig.setMoveState(this.p1AnimState, this.p1AnimP, this.p1MoveSpd, gaitX, gaitZ, this.strikePath);
    if (this.playerSteps.update(dt, this.p1MoveSpd, this.p1AnimState === 'walk')) {
      this.sound.playFootstep(-0.25, this.p1MoveSpd);
    }

    // Update Opponent (Local 2P Keyboard Versus, Online P2P, OR Adaptive Combat AI)
    this.p2MoveSpd = 0;
    this.p2MoveX = 0;
    this.p2MoveZ = 0;
    if (this.mode === 'versus' || this.mode === 'online') {
      this.enemyTelegraphKind = 'none';

      if (this.p2ParryAnimTimer > 0 && this.enemyHitstunTimer <= 0) {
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
        this.stepIntoPunch(this.enemyPos, this.playerPos, this.enemyMove,
          this.enemyMoveTimer, this.enemyMoveDuration, dt, ringMax);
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
      this.enemyRig.setMoveState(this.p2AnimState, this.p2AnimP, this.p2MoveSpd, this.p2MoveX, this.p2MoveZ);
      if (this.opponentSteps.update(dt, this.p2MoveSpd, this.p2AnimState === 'walk')) {
        this.sound.playFootstep(0.25, this.p2MoveSpd);
      }
      this.enemyRig.setChiAura(this.enemyChi / MAX_CHI);
    } else {
      const diffCfg = DIFFICULTIES[this.difficulty];
      const decision = this.enemyHitstunTimer > 0
        ? this.ai.holdHitstun(dt, this.enemyHitstunTimer)
        : this.ai.update(
        dt,
        this.playerPos.distanceTo(this.enemyPos),
        this.enemyHp / this.enemyMaxHp,
        this.playerHeldBlock || this.playerHeldStrongGuard,
        this.phase === GamePhase.TRAINING || this.mode === 'daily',
        diffCfg.aiSpeedMult,
        diffCfg.aiAggression,
        this.playerMove === MoveType.NONE || this.playerMove === MoveType.DODGE_LEFT || this.playerMove === MoveType.DODGE_RIGHT
          ? 0
          : Math.min(1, this.playerMoveTimer / Math.max(0.01, this.playerMoveDuration)),
        this.playerMoveTimer,
        { easy: 0, normal: 1, master: 2, legend: 3 }[this.difficulty],
      );

      if (decision.bossPhase2Triggered) {
        this.bossCutsceneTimer = 2.0;
        this.camZoomBoost = 10.5;
        this.sound.setAmbianceIntensity('boss');
        this.sound.playBossSurge();
        this.triggerCallout('PHASE 2 · OBSIDIAN RAGE!');
        this.particles.spawnRing(this._scratchA.copy(this.enemyPos).setY(1.2), 0xff4a2a, 6.2);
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
      const guarding = !this.enemyExhausted && this.ai.isBlocking();
      this.enemyHeldStrongGuard = guarding && decision.move === MoveType.STRONG_GUARD;
      this.enemyHeldBlock = guarding && !this.enemyHeldStrongGuard;
      const payForAction = (move: MoveType) => {
        const next = spendMoveStamina({ value: this.enemyStamina, exhausted: this.enemyExhausted }, move);
        if (!next) return false;
        this.enemyStamina = next.value;
        this.enemyExhausted = next.exhausted;
        return true;
      };
      if (decision.triggerDodge && payForAction(decision.triggerDodge)) {
        this.p2DodgeTimer = DODGE_DURATION_SEC;
        this.p2DodgeSide = decision.triggerDodge === MoveType.DODGE_LEFT ? 'left' : 'right';
        this.sound.playDodge(decision.triggerDodge === MoveType.DODGE_LEFT ? -0.35 : 0.35);
      }
      if (decision.executeAttack && payForAction(decision.executeAttack)) {
        this.sound.playWhoosh(0.82);
        this.resolveEnemyAttack(decision.executeAttack, false);
      }

      // AI footwork
      const enemySpeed = this.enemyHitstunTimer > 0 ? 0 : 2.15;
      const strafe = this.gamePack === 'hand_combat' || this.gamePack === 'wrestling_brawl' ? decision.desiredStrafe : 0;
      advanceFootwork(this.enemyFootwork, this.enemyPos,
        (-toEnemy.x * decision.desiredAdvance + rightVec.x * strafe) * enemySpeed,
        (-toEnemy.z * decision.desiredAdvance + rightVec.z * strafe) * enemySpeed,
        dt, this.enemyHitstunTimer > 0);
      if (decision.state === AIState.DODGE && this.p2DodgeTimer > 0) {
        const side = decision.move === MoveType.DODGE_LEFT ? 1 : -1;
        this.enemyPos.addScaledVector(rightVec, side * 1.25 * dt);
      }
      if (this.enemyPos.length() > ringMax) {
        this.enemyPos.setLength(ringMax);
      }

      // Opponent animation state
      if (this.p2ParryAnimTimer > 0 && this.enemyHitstunTimer <= 0) {
        this.p2AnimState = 'parry';
        this.p2AnimP = 1 - this.p2ParryAnimTimer / 0.32;
      } else if (this.enemyHitstunTimer > 0) {
        this.enemyHitstunTimer = Math.max(0, this.enemyHitstunTimer - dt);
        this.p2AnimState = this.enemyAnimState === 'guard_break' ? 'guard_break' : 'hit';
        this.p2AnimP = 1 - Math.min(1, this.enemyHitstunTimer / 0.35);
      } else {
        const p = decision.stateElapsed / decision.stateDuration;
        let anim: typeof this.enemyAnimState = 'idle';
        if (decision.state === AIState.APPROACH || decision.state === AIState.RETREAT || decision.state === AIState.RECOVER ||
            Math.abs(strafe) > 0.02) anim = 'walk';
        else if (decision.state === AIState.DODGE && this.p2DodgeTimer > 0) anim = decision.move === MoveType.DODGE_LEFT ? 'dodge_left' : 'dodge_right';
        else if (decision.state === AIState.TELEGRAPH) anim = 'telegraph';
        else if (decision.state === AIState.DEFEND && guarding) anim = decision.move === MoveType.STRONG_GUARD ? 'strong_guard' : 'block';
        else if (decision.state === AIState.SPECIAL) anim = 'special';
        else if (decision.state === AIState.ATTACK) {
          anim = this.enemyRig.mapMoveToAnim(decision.move);
        }
        this.p2AnimState = anim;
        this.p2AnimP = p;
        this.p2MoveSpd = Math.min(1, Math.hypot(this.enemyFootwork.x, this.enemyFootwork.z) / 2.15);
        this.p2MoveX = -(this.enemyFootwork.x * rightVec.x + this.enemyFootwork.z * rightVec.z) / 2.15;
        this.p2MoveZ = -(this.enemyFootwork.x * toEnemy.x + this.enemyFootwork.z * toEnemy.z) / 2.15;
        if (this.p2AnimState === 'idle' && this.p2MoveSpd > 0.1) this.p2AnimState = 'walk';
      }
      this.enemyRig.setMoveState(this.p2AnimState, this.p2AnimP, this.p2MoveSpd, this.p2MoveX, this.p2MoveZ);
      if (this.opponentSteps.update(dt, this.p2MoveSpd, this.p2AnimState === 'walk')) {
        this.sound.playFootstep(0.25, this.p2MoveSpd);
      }

      this.lastEnemyAiState = decision.state;
      this.enemyRig.setChiAura(this.ai.getPhase() === 2 ? 1.0 : 0.0);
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
    this.playerRig.root.rotation.set(0, turnTowards(this.playerRig.root.rotation.y, duelYaw(this.playerPos, this.enemyPos), dt), 0);
    this.enemyRig.root.rotation.set(0, turnTowards(this.enemyRig.root.rotation.y, duelYaw(this.enemyPos, this.playerPos), dt), 0);

    this.playerRig.setChiAura(this.playerChi / MAX_CHI);

    this.playerRig.getHeadWorldPosition(this._headTargetA);
    this.enemyRig.getHeadWorldPosition(this._headTargetB);
    this.playerRig.setLookTarget(this._headTargetB);
    this.enemyRig.setLookTarget(this._headTargetA);

    this.playerRig.update(dt);
    this.enemyRig.update(dt);
    this.packVfx.update(dt, this.playerPos, this.enemyPos, this.particles);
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

  private captureReplayFrame(dt: number, force = false): void {
    if (!this.replayRecorder.isActive()) return;
    this.replayRecorder.recordStep(
      dt,
      {
        round: this.roundNumber,
        roundTimer: this.roundTimer,
        banner: this.roundBanner,
        combo: this.comboCount,
        enemyCombo: this.enemyComboCount,
        camZoom: this.camZoomBoost,
        shake: this.shakeIntensity,
        bossPhase2: this.arenaId === ArenaId.DARK_ARENA && this.ai.getPhase() === 2,
        p1: {
          weaponId: this.gamePack === 'sword_duel' ? this.playerRig.getWeaponId() : undefined,
          x: this.playerPos.x,
          z: this.playerPos.z,
          yaw: this.playerRig.root.rotation.y,
          hp: this.playerHp,
          maxHp: PLAYER_MAX_HP,
          chi: this.playerChi,
          guard: this.playerGuard,
          strikePath: this.p1AnimState === 'left_punch' || this.p1AnimState === 'right_punch' ? this.strikePath : undefined,
          anim: this.p1AnimState,
          animP: this.p1AnimP,
          speed: this.p1MoveSpd,
          ...this.playerRig.getMovementDirection(),
          rounds: this.playerRounds,
          hitFlash: this.p1HitFlashed,
        },
        p2: {
          weaponId: this.gamePack === 'sword_duel' ? this.enemyRig.getWeaponId() : undefined,
          x: this.enemyPos.x,
          z: this.enemyPos.z,
          yaw: this.enemyRig.root.rotation.y,
          hp: this.enemyHp,
          maxHp: this.enemyMaxHp,
          chi: this.enemyChi,
          guard: this.enemyGuard,
          anim: this.p2AnimState,
          animP: this.p2AnimP,
          speed: this.p2MoveSpd,
          ...this.enemyRig.getMovementDirection(),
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
    if (!replay || replay.keyframes.length === 0) return;

    this.replayReturnPhase =
      this.phase === GamePhase.VICTORY || this.phase === GamePhase.DEFEAT
        ? this.phase
        : GamePhase.TITLE;
    this.replayReturnArenaId = this.arenaId;
    this.replayReturnWeapons = [this.playerRig.getWeaponId(), this.enemyRig.getWeaponId()];
    this.activeReplay = replay;
    this.replayTime = 0;
    this.replayPlaying = true;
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
      this.loadArena(replay.arenaId);
    }
    const style = STYLES[replay.styleId] ?? STYLES[this.styleId];
    this.playerRig.setCustomPalette(
      replay.playerGi,
      replay.playerWrap,
      style.gloveColor,
      style.auraColor,
    );
    this.sound.setGamePack(replay.gamePack);
    this.playerRig.setFightingStyle(replay.styleId);
    this.playerRig.setGamePack(replay.gamePack);
    this.enemyRig.setGamePack(replay.gamePack);
    this.enemyRig.root.visible = true;
    this.playerRig.root.visible = true;

    this.phase = GamePhase.REPLAY;
    this.sound.setAmbianceIntensity('combat');
    this.applyReplaySample(0, true);
    this.pushHud();
  }

  private seekReplay(timeSec: number): void {
    if (!this.activeReplay || this.phase !== GamePhase.REPLAY) return;
    this.replayTime = Math.max(0, Math.min(this.activeReplay.durationSec, timeSec));
    const sampled = sampleReplayAt(this.activeReplay, this.replayTime);
    this.replayLastFrameIdx = sampled.index;
    this.applyReplaySample(this.replayTime, true);
    this.pushHud();
  }

  private exitReplayPlayback(): void {
    if (this.phase !== GamePhase.REPLAY) return;
    this.activeReplay = null;
    this.replayMarkers = [];
    this.sound.setAmbianceIntensity('calm');
    if (this.arenaId !== this.replayReturnArenaId) {
      this.loadArena(this.replayReturnArenaId);
    }
    this.applyPlayerCustomization();
    this.sound.setGamePack(this.gamePack);
    this.playerRig.setFightingStyle(this.styleId);
    this.playerRig.setGamePack(this.gamePack);
    this.enemyRig.setGamePack(this.gamePack);
    this.resetPositions();
    if (this.replayReturnWeapons) {
      this.playerRig.setWeapon(this.replayReturnWeapons[0]);
      this.enemyRig.setWeapon(this.replayReturnWeapons[1]);
      this.replayReturnWeapons = undefined;
    }
    this.phase = this.replayReturnPhase;
    this.pushHud();
  }

  private triggerReplayEvent(ev: ReplayEvent): void {
    this._scratchA.set(ev.x, ev.y, ev.z);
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
      this.sound.playPackStrike(this.activeReplay?.gamePack ?? this.gamePack, ev.kind === 'crit' ? 'heavy' : 'right', 2, ev.pan ?? 0);
      this.particles.spawnBurst(this._scratchA, ev.color ?? 0xffbe55, 14, 4.0, 0.9);
    }
  }

  private applyReplaySample(timeSec: number, suppressEvents: boolean): void {
    if (!this.activeReplay) return;
    const { frame, index } = sampleReplayAt(this.activeReplay, timeSec);

    if (this.activeReplay.gamePack === 'sword_duel') {
      const a = frame.p1.weaponId;
      const b = frame.p2.weaponId;
      if (a && WEAPON_ORDER.includes(a)) this.playerRig.setWeapon(a);
      if (b && WEAPON_ORDER.includes(b)) this.enemyRig.setWeapon(b);
    }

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

    this.playerRig.setMoveState(frame.p1.anim, frame.p1.animP, frame.p1.speed, frame.p1.moveX ?? 0, frame.p1.moveZ ?? 0, frame.p1.strikePath);
    this.playerRig.setChiAura(frame.p1.chi / MAX_CHI);
    if (frame.p1.hitFlash && !suppressEvents) this.playerRig.triggerHitFlash(1.0);

    this.enemyRig.setMoveState(frame.p2.anim, frame.p2.animP, frame.p2.speed, frame.p2.moveX ?? 0, frame.p2.moveZ ?? 0);
    this.enemyRig.setChiAura(frame.bossPhase2 ? 1.0 : frame.p2.chi / MAX_CHI);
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
    this.playerRig.setTrackedHands(input.trackedHands, xb.core.camera);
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
    const effects = cameraEffects(this.visualsReduced, this.shakeIntensity, this.camZoomBoost);
    const damp = 1 - Math.exp(-6.5 * dt);
    let duelView = false;
    let groupView = false;
    const aspect = cam instanceof THREE.PerspectiveCamera ? cam.aspect : 1.6;

    if (this.phase === GamePhase.REPLAY) {
      const midX = (this.playerPos.x + this.enemyPos.x) * 0.5;
      const midZ = (this.playerPos.z + this.enemyPos.z) * 0.5;
      const span = Math.max(2.1, this.playerPos.distanceTo(this.enemyPos));
      const mode: string =
        this.replayCameraAngle === 'director'
          ? (effects.cinematicMotion ? this.replayDirectorMode : 'neutral')
          : this.replayCameraAngle;

      if (mode === 'low_hero' || mode === 'push_p1') {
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
        this._camTarget.set(midX + 3.45 + span * 0.38, 2.35, midZ + 2.75 + span * 0.42);
        this._camLook.set(midX, 1.2, midZ);
      }
    } else if (this.phase === GamePhase.TITLE) {
      const orbitA = effects.cinematicMotion ? this.simTime * 0.22 : 0.65;
      this._camTarget.set(Math.sin(orbitA) * 5.6, 2.55, Math.cos(orbitA) * 5.6);
      this._camLook.set(0, 1.2, 0);
    } else if (this.phase === GamePhase.VICTORY) {
      // Sweeping slow-motion low-angle hero orbit framing both the winner and skyward fireworks
      const orbitA = this.victoryOrbitAngle + (effects.cinematicMotion ? this.victoryTime * 0.34 : 0);
      const radius = 4.6 + (effects.cinematicMotion ? Math.sin(this.victoryTime * 0.6) * 0.45 : 0);
      const camY = 1.65 + (effects.cinematicMotion ? Math.sin(this.victoryTime * 0.45) * 0.38 : 0);
      this._camTarget.set(
        this.playerPos.x + Math.sin(orbitA) * radius,
        camY,
        this.playerPos.z + Math.cos(orbitA) * radius,
      );
      this._camLook.set(this.playerPos.x, 2.05, this.playerPos.z);
    } else if (this.bossCutsceneTimer > 0 && effects.cinematicMotion) {
      // Dramatic low-angle push-in onto Boss Vaelor entering Phase 2
      this._camTarget.set(this.enemyPos.x + 2.4, 1.85, this.enemyPos.z + 2.6);
      this._camLook.set(this.enemyPos.x, 1.45, this.enemyPos.z);
    } else if (this.phase === GamePhase.EXPLORE) {
      this._camTarget.set(this.playerPos.x, 3.3, this.playerPos.z + 5.8);
      this._camLook.set(this.playerPos.x, 1.1, this.playerPos.z - 0.8);
    } else if (this.mode === 'server_arena') {
      // Tactical wide arena view framing up to 8 simultaneous fighters
      const srv = this.authClient.getSnapshot();
      if (srv.mode === '1v1' && srv.fighters.length === 2) {
        const first = srv.fighters[1].id === srv.selfId ? 1 : 0;
        frameDuel(this._camTarget, this._camLook, srv.fighters[first], srv.fighters[1 - first], aspect);
        duelView = true;
      } else {
        frameGroup(this._camTarget, this._camLook, srv.fighters, aspect);
        groupView = true;
      }
    } else {
      frameDuel(this._camTarget, this._camLook, this.playerPos, this.enemyPos, aspect);
      duelView = true;
    }

    if (duelView) dampDuelCamera(cam.position, this._camTarget, this._camLook, damp);
    else cam.position.lerp(this._camTarget, damp);

    // Dynamic FOV zoom punch on heavy hits, parries, finishers, specials & boss surge
    if (this.camZoomBoost > 0.01) {
      this.camZoomBoost = Math.max(0, this.camZoomBoost - dt * 14);
    }
    if (cam instanceof THREE.PerspectiveCamera) {
      const targetFov = groupView ? FIGHT_FOV
        : duelView ? FIGHT_FOV - Math.min(3, effects.zoom * 0.45) : this.baseCamFov - effects.zoom;
      if (Math.abs(cam.fov - targetFov) > 0.08) {
        cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-10 * dt));
        cam.updateProjectionMatrix();
      }
    }

    // Decaying camera shake on heavy strikes
    if (effects.shake > 0.002) {
      cam.position.x += (Math.random() - 0.5) * effects.shake;
      cam.position.y += (Math.random() - 0.5) * effects.shake;
    }
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.15);

    cam.lookAt(this._camLook);
    this.handTrails?.update(dt, cam);
  }

  private launchVictoryFirework(openingSalvo: boolean): void {
    if (this.visualsReduced) return;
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
    if (!this.hud) return;
    const gSnap = this.gesture?.getSnapshot();
    const isRep = this.phase === GamePhase.REPLAY && !!this.activeReplay;
    const snapshot: CombatSnapshot = {
      phase: this.phase,
      mode: isRep && this.activeReplay ? this.activeReplay.mode : this.mode,
      difficulty: isRep && this.activeReplay ? this.activeReplay.difficulty : this.difficulty,
      arenaId: isRep && this.activeReplay ? this.activeReplay.arenaId : this.arenaId,
      styleId: isRep && this.activeReplay ? this.activeReplay.styleId : this.styleId,
      playerHp: isRep ? this.replayP1Hp : this.playerHp,
      playerMaxHp: isRep ? this.replayP1MaxHp : PLAYER_MAX_HP,
      playerChi: isRep ? this.replayP1Chi : this.playerChi,
      playerStamina: this.playerStamina,
      playerExhausted: this.playerExhausted,
      enemyHp: isRep ? this.replayP2Hp : this.enemyHp,
      enemyMaxHp: isRep ? this.replayP2MaxHp : this.enemyMaxHp,
      enemyChi: isRep ? this.replayP2Chi : this.enemyChi,
      enemyAiState: this.lastEnemyAiState,
      enemyPhase: isRep ? (this.replayBossPhase2 ? 2 : 1) : this.ai.getPhase(),
      enemyTelegraphKind: isRep ? 'none' : this.enemyTelegraphKind,
      bossCutsceneActive: isRep ? false : this.bossCutsceneTimer > 0,
      roundNumber: isRep ? this.replayRoundNum : this.roundNumber,
      playerRounds: isRep ? this.replayP1Rounds : this.playerRounds,
      enemyRounds: isRep ? this.replayP2Rounds : this.enemyRounds,
      roundsToWin: ROUNDS_TO_WIN,
      roundBanner: isRep ? this.replayRoundBanner : this.roundBanner,
      fightCountdown: this.mode === 'server_arena' ? this.duelCount : Math.ceil(this.localFightCountdown - 1e-8),
      roundTimer: isRep ? this.replayTimerSec : this.roundTimer,
      comboCount: isRep ? this.replayComboCount : this.comboCount,
      enemyComboCount: this.enemyComboCount,
      score: isRep && this.activeReplay ? this.activeReplay.score : this.score,
      hitsLanded: this.hitsLanded,
      hitsBlocked: this.hitsBlocked,
      callout: this.callout,
      calloutId: this.calloutId,
      cameraStatus: this.cameraStatus,
      keyboardMode: this.keyboardMode,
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
      vrmP2Name: isRep && this.activeReplay ? this.activeReplay.opponentName : this.enemyRig?.getVrmInfo()?.name ?? '',
      vrmP1ModelId: this.playerRig?.getVrmInfo()?.bundledModelId,
      vrmP2ModelId: this.enemyRig?.getVrmInfo()?.bundledModelId,
      vrmP1Meta: (() => {
        const info = this.playerRig?.getVrmInfo();
        if (!info) return '';
        const s = info.retargetStats;
        return `${info.version} · ${s.mappedRequired}/${s.totalRequired} bones · ${Math.round(info.triangles / 1000)}k tris${s.hasSpringBones ? ' · Spring' : ''}`;
      })(),
      vrmP2Meta: (() => {
        const info = this.enemyRig?.getVrmInfo();
        if (!info) return '';
        const s = info.retargetStats;
        return `${info.version} · ${s.mappedRequired}/${s.totalRequired} bones · ${Math.round(info.triangles / 1000)}k tris${s.hasSpringBones ? ' · Spring' : ''}`;
      })(),
      vrmP1Warning: this.playerRig?.getVrmInfo()?.mobileWarning ?? '',
      vrmP2Warning: this.enemyRig?.getVrmInfo()?.mobileWarning ?? '',
      vrmAutoAi: this.autoAiVrm,
      onlineStatus: this.net?.status ?? 'idle',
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
      playerWeaponId:
        this.authClient?.getSnapshot().fighters.find((fighter) => fighter.id === this.authClient?.getSnapshot().selfId)?.weaponId ??
        this.playerRig?.getWeaponId() ??
        'chevalier_sword',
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
      training: this.training,
      customAbilityProgress: isRep ? null : this.customProgressSnap,
      unlockMessage: this.unlockMessage,
      save: this.save,
      isBoss: this.arenaId === ArenaId.DARK_ARENA,
    };
    this.hud.render(snapshot);
  }

  dispose() {
    this.reducedMotion.removeEventListener('change', this.onReducedMotionChange);
    this.releaseContextRecovery?.();
    this.vrmSelection.p1++;
    this.vrmSelection.p2++;
    this.aiVrmLoadSeq++;
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    window.removeEventListener('pointerdown', this.onPointerDownBound);
    this.inputHub?.dispose();
    this.authClient?.dispose();
    this.clearRemoteRigs();
    this.gesture?.dispose();
    this.net?.dispose();
    this.handTrails?.dispose();
    this.hud?.dispose();
    this.arena?.dispose();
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
  // Desktop play uses the game scene directly and needs no XR simulator assets.
  options.enableSimulator = false;
  options.simulator.instructions.enabled = false;
  options.simulator.instructions.overlayEnabled = false;
  options.simulator.simulatorSettingsPanel.enabled = false;
  xb.add(new PalmStrikeScript());
  xb.init(options).catch((err) => {
    console.error('PalmStrike initialization error:', err);
    const root = document.getElementById('root');
    if (root) showStartupFailure(root, err);
  });
});
