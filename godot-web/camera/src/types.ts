import type { FightViewpoint } from './game/fightViewpoint.ts';
import type { GraphicsProfile } from './game/graphicsProfile.ts';
import type { AuthRoomSnapshot } from './authoritativeClient.ts';
import type { InputProviderInfo } from './input/types.ts';
import type { GamePackId } from './platform/gamePack.ts';
import type { ReplayCameraAngle, ReplaySummary } from './replay.ts';

export enum ArenaId {
  TRAINING_VILLAGE = 'training_village',
  MOUNTAIN_DOJO = 'mountain_dojo',
  SKY_SHRINE = 'sky_shrine',
  DARK_ARENA = 'dark_arena',
  AMBER_AQUEDUCT = 'amber_aqueduct',
  FROSTBELL_MONASTERY = 'frostbell_monastery',
}

export enum FighterStyleId {
  BOXING = 'boxing',
  KARATE = 'karate',
  IRON_MANTIS = 'iron_mantis',
  AEGIS_GUARD = 'aegis_guard',
  TEMPEST_CRANE = 'tempest_crane',
  CRIMSON_DRAGON = 'crimson_dragon',
}

export type DifficultyId = 'easy' | 'normal' | 'master' | 'legend';
export type FinisherBranchId = 'none' | 'tempest' | 'solar' | 'seismic';
export type MatchMode = 'solo' | 'arcade' | 'versus' | 'online' | 'daily' | 'server_arena';

export enum GamePhase {
  TITLE = 'title',
  PLAYING = 'playing',
  ROUND_TRANSITION = 'round_transition',
  EXPLORE = 'explore',
  TRAINING = 'training',
  PAUSED = 'paused',
  VICTORY = 'victory',
  DEFEAT = 'defeat',
  REPLAY = 'replay',
}

export enum AIState {
  IDLE = 'idle',
  APPROACH = 'approach',
  OBSERVE = 'observe',
  TELEGRAPH = 'telegraph',
  ATTACK = 'attack',
  DEFEND = 'defend',
  RECOVER = 'recover',
  SPECIAL = 'special',
}

export enum MoveType {
  NONE = 'none',
  LEFT_PUNCH = 'left_punch',
  RIGHT_PUNCH = 'right_punch',
  HEAVY_STRIKE = 'heavy_strike',
  BLOCK = 'block',
  STRONG_GUARD = 'strong_guard',
  DODGE_LEFT = 'dodge_left',
  DODGE_RIGHT = 'dodge_right',
  SPECIAL = 'special',
}

export interface ArenaConfig {
  id: ArenaId;
  name: string;
  subtitle: string;
  opponentName: string;
  opponentTitle: string;
  difficulty: number;
  unlockWins: number;
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  accentColor: number;
  ringRadius: number;
  opponentPalette: FighterPalette;
  taunts: string[];
}

export interface FighterPalette {
  skin: number;
  gi: number;
  trim: number;
  belt: number;
  gloves: number;
  boots: number;
  hair: number;
  eyeGlow: number;
  accent: number;
}

export interface StyleConfig {
  id: FighterStyleId;
  name: string;
  unlockWins: number;
  damageMult: number;
  speedMult: number;
  guardReduction: number;
  chiGainMult: number;
  gloveColor: number;
  trimColor: number;
  auraColor: number;
  finisherName: string;
}

export type HandPose = 'none' | 'fist' | 'palm' | 'neutral';

export interface GestureCalibration {
  punchVelocityThreshold: number;
  depthThrustThreshold: number;
  fistCurlThreshold: number;
  palmOpenThreshold: number;
}

export interface GestureSnapshot {
  move: MoveType;
  label: string;
  moveX: number;
  moveZ: number;
  leftSpeed: number;
  rightSpeed: number;
  leftPower: number;
  rightPower: number;
  leftPose: HandPose;
  rightPose: HandPose;
  leftCurlRatio: number;
  rightCurlRatio: number;
  avgHandScale: number;
  frameLuma: number;
  peakThrustVel: number;
  handsDetected: number;
  confidence: number;
  timestamp: number;
}

export type CameraStatus =
  | 'off'
  | 'loading'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'error';

export interface FighterStatAlloc {
  power: number;
  speed: number;
  guard: number;
  chi: number;
}

export interface FighterProfile {
  name: string;
  giColor: number;
  wrapColor: number;
  stats: FighterStatAlloc;
}

export type GroupMemberRole = 'champion' | 'challenger' | 'queued';

export interface GroupRoomMember {
  id: string;
  name: string;
  styleId: FighterStyleId;
  role: GroupMemberRole;
  wins: number;
  rttMs: number;
  isSelf?: boolean;
}

export interface DailyTrialProgress {
  lastCompletedDate: string;
  streak: number;
  clears: number;
  bestTimeLeft: number;
}

export interface DailyTrialStep {
  move: MoveType;
  label: string;
  short: string;
  keyHint: string;
}

export interface DailyTrialHudState {
  dateKey: string;
  planName: string;
  stageIndex: number;
  totalStages: number;
  stageTitle: string;
  steps: DailyTrialStep[];
  currentStep: number;
  timeLeft: number;
  timeLimit: number;
  mistakeFlash: boolean;
  alreadyClearedToday: boolean;
  dailyStreak: number;
}

export type CustomAbilityArchetype =
  | 'meteor_slam'
  | 'arcane_volley'
  | 'chi_vampire'
  | 'armor_shatter';

export interface CustomAbilityDef {
  id: string;
  name: string;
  sequence: MoveType[];
  archetype: CustomAbilityArchetype;
  colorHex: number;
  enabled: boolean;
}

export interface SaveData {
  wins: number;
  totalHits: number;
  bestCombo: number;
  highScore: number;
  unlockedArenas: ArenaId[];
  unlockedStyles: FighterStyleId[];
  selectedStyle: FighterStyleId;
  selectedArena: ArenaId;
  sensitivity: number;
  calibration: GestureCalibration;
  difficulty: DifficultyId;
  muted: boolean;
  graphicsProfile: GraphicsProfile;
  fightViewpoint: FightViewpoint;
  sfxVolume: number;
  ambianceVolume: number;
  fighterProfile: FighterProfile;
  dailyTrial: DailyTrialProgress;
  arcadeClears: number;
  winStreak: number;
  bestStreak: number;
  customAbilities: CustomAbilityDef[];
}

export interface TrainingChecklist {
  hit: boolean;
  leftPunch: boolean;
  rightPunch: boolean;
  kick: boolean;
  move: boolean;
  block: boolean;
  strongGuard: boolean;
  special: boolean;
}

export interface FloatingPopupEvent {
  id: number;
  text: string;
  sub?: string;
  kind: 'hit' | 'crit' | 'finisher' | 'parry' | 'slip' | 'block' | 'enemy' | 'break';
  screenX: number; // 0..100%
  screenY: number; // 0..100%
}

export interface ReplayMarkerPoint {
  timeSec: number;
  kind: 'round' | 'parry' | 'special' | 'ko' | 'finisher';
  label: string;
}

export interface ReplayHudState {
  replayId: string;
  title: string;
  playing: boolean;
  cleanView: boolean;
  castLoading: boolean;
  castNotice: string;
  castRetryable: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  cameraAngle: ReplayCameraAngle;
  activeDirectorShot: string;
  markers: ReplayMarkerPoint[];
}

export interface CombatSnapshot {
  duelChat?: import('./game/duelChat.ts').DuelChatSnapshot;
  phase: GamePhase;
  mode: MatchMode;
  difficulty: DifficultyId;
  arenaId: ArenaId;
  styleId: FighterStyleId;
  playerHp: number;
  playerMaxHp: number;
  playerChi: number;
  playerChiReserve?:boolean;
  enemyHp: number;
  enemyMaxHp: number;
  enemyChi: number;
  enemyChiReserve?:boolean;
  enemyAiState: AIState;
  enemyPhase: number;
  enemyTelegraphKind: 'none' | 'normal' | 'heavy' | 'special';
  bossCutsceneActive: boolean;
  roundNumber: number;
  playerRounds: number;
  enemyRounds: number;
  roundsToWin: number;
  roundCountdown: number;
  roundBanner: string;
  roundTimer: number;
  comboCount: number;
  enemyComboCount: number;
  score: number;
  hitsLanded: number;
  hitsBlocked: number;
  callout: string;
  calloutId: number;
  cameraStatus: CameraStatus;
  lastFightTracking?: string;
  cameraTiming?: { processingMs: number; cadenceMs: number; pressureMs: number; edge: number; rawHands: number | null };
  renderTiming?: import('./game/cameraRenderPacer.ts').CameraRenderTiming;
  cameraReady: boolean;
  cameraWaiting: boolean;
  publicFighterStatus?: 'loading' | 'failed';
  gestureLabel: string;
  handsDetected: number;
  leftSpeed: number;
  rightSpeed: number;
  leftPower: number;
  rightPower: number;
  leftPose: HandPose;
  rightPose: HandPose;
  leftCurlRatio: number;
  rightCurlRatio: number;
  avgHandScale: number;
  frameLuma: number;
  peakThrustVel: number;
  p1FinisherReady: boolean;
  p2FinisherReady: boolean;
  p1ComboRoute: number; // 0..3 jab-cross-jab chain pips
  p1FinisherBranch: FinisherBranchId;
  p1FinisherWindow: number; // 0..1 remaining branch window ratio
  playerGuard: number; // 0..100 posture pressure
  enemyGuard: number; // 0..100 posture pressure
  arcadeStage: number; // 1..N when mode === 'arcade'
  arcadeTotalStages: number;
  playerDamageFlash: number; // 0..1 vignette intensity
  vrmP1Name: string;
  vrmP2Name: string;
  vrmP1Meta: string;
  vrmP2Meta: string;
  vrmP1Warning: string;
  vrmP2Warning: string;
  vrmAutoAi: boolean;
  vrmAutoPlayer: boolean;
  vrmP1Pinned: boolean;
  vrmP2Pinned: boolean;
  vrmP1Loading: boolean;
  vrmP2Loading: boolean;
  vrmP1Queued: boolean;
  vrmP2Queued: boolean;
  onlineStatus: string;
  onlineBoutState: string;
  onlineBoutReady: boolean;
  onlineCanReady: boolean;
  onlineRole: string;
  onlineRoomCode: string;
  onlineOfferToken: string;
  onlineAnswerToken: string;
  onlineInviteUrl: string;
  onlineSignalMode: string;
  onlineRttMs: number;
  onlineError: string;
  onlineLocalName: string;
  onlinePeerName: string;
  onlinePeerStyle: FighterStyleId;
  onlineRoster: GroupRoomMember[];
  onlineMaxPlayers: number;
  onlineMyGroupRole: GroupMemberRole | 'none';
  gamePack: GamePackId;
  inputProviders: InputProviderInfo[];
  serverRoom: AuthRoomSnapshot | null;
  replays: ReplaySummary[];
  lastReplayId: string;
  lastReplaySaved: boolean;
  replayState: ReplayHudState | null;
  dailyTrial: DailyTrialHudState | null;
  customAbilityProgress: {
    name: string;
    matched: number;
    total: number;
    colorHex: number;
  } | null;
  manualPractice?: boolean;
  training: TrainingChecklist;
  unlockMessage: string;
  save: SaveData;
  isBoss: boolean;
}
