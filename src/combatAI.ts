import { AIState, MoveType } from './types.ts';
import { tacticalLevelFor } from './game/tacticalLevel.ts';
import { PunchSequenceRead } from './game/punchSequenceRead.ts';

export interface AIDecision {
  state: AIState;
  stateElapsed: number;
  stateDuration: number;
  move: MoveType;
  desiredAdvance: number; // -1 retreat, 0 hold, +1 approach
  desiredStrafe: number; // lateral footwork, in the opponent's facing frame
  triggerTelegraphAudio?: boolean;
  executeAttack?: MoveType;
  triggerDodge?: MoveType;
  bossPhase2Triggered?: boolean;
}

export type CombatPersonality = 'measured' | 'counter' | 'pressure' | 'adaptive';

const PERSONALITY_TUNING: Record<CombatPersonality, {
  attack: number;
  defend: number;
  heavy: number;
  strongGuard: number;
  observe: number;
}> = {
  measured: { attack: 0.9, defend: 1.0, heavy: 0.85, strongGuard: 0.9, observe: 1.15 },
  counter: { attack: 0.88, defend: 1.5, heavy: 1.08, strongGuard: 1.25, observe: 1.18 },
  pressure: { attack: 1.22, defend: 0.72, heavy: 0.82, strongGuard: 0.8, observe: 0.72 },
  adaptive: { attack: 1.0, defend: 1.0, heavy: 1.0, strongGuard: 1.0, observe: 1.0 },
};

// World units. Tune with scripts/tune-footwork.mjs against the local strike limits.
export const FOOTWORK = { entry: 2.1, plant: 1.38, speed: 1 };

export function handReach(move: MoveType): number {
  if (move === MoveType.HEAVY_STRIKE) return 1.69;
  if (move === MoveType.LEFT_PUNCH || move === MoveType.RIGHT_PUNCH) return 1.56;
  return Infinity;
}

export class CombatAI {
  private state: AIState = AIState.OBSERVE;
  private stateTimer = 0;
  private stateDuration = 0.8;
  private currentMove: MoveType = MoveType.NONE;
  private difficulty = 1;
  private personality: CombatPersonality = 'measured';
  private attackExecuted = false;
  private comboAttacksRemaining = 0;

  // Player pattern memory (sliding stats)
  private leftBias = 0;
  private rightBias = 0;
  private recentAttacks = 0;
  private playerBlockTime = 0;
  private patternDecayTimer = 0;
  private lastPlayerAttack: MoveType = MoveType.NONE;
  private sameSidePressure = 0;
  private readonly sequenceRead = new PunchSequenceRead();

  private alternations = 0;
  private reactionSpent = false;
  private parryRemaining = 0;
  private observedWhiffAge: number | null = null;
  private playerMoveAge = Infinity;
  private strafeSide = 1;

  // Boss phase tracking
  private phase = 1;
  private bossEnabled = false;
  private bossSpecialCooldown = 8.0;
  private bossTacticCooldown = 0;
  private bossLeadLeft = true;
  private randomState = 0x6d2b79f5;

  public setSeed(seed: number): void {
    this.randomState = seed >>> 0 || 0x6d2b79f5;
    this.strafeSide = this.randomState & 1 ? 1 : -1;
  }

  private random(): number {
    // xorshift32 keeps AI choices reproducible for a seeded stage.
    let value = this.randomState;
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    this.randomState = value >>> 0;
    return this.randomState / 0x1_0000_0000;
  }

  public reset(
    difficulty: number,
    preservePlayerRead = false,
    personality: CombatPersonality = 'measured',
    bossEnabled = false,
  ): void {
    this.difficulty = difficulty;
    this.personality = personality;
    this.bossEnabled = bossEnabled;
    this.state = AIState.IDLE;
    this.stateTimer = 0;
    this.stateDuration = 0.65;
    this.currentMove = MoveType.NONE;
    this.attackExecuted = false;
    this.comboAttacksRemaining = 0;
    this.reactionSpent = false;
    this.parryRemaining = 0;
    this.observedWhiffAge = null;
    this.playerMoveAge = Infinity;
    this.strafeSide = this.randomState & 1 ? 1 : -1;
    if (!preservePlayerRead) {
      this.sequenceRead.reset();
      this.alternations = 0;
      this.leftBias = 0;
      this.rightBias = 0;
      this.recentAttacks = 0;
      this.lastPlayerAttack = MoveType.NONE;
      this.sameSidePressure = 0;
      this.patternDecayTimer = 0;
    }
    this.playerBlockTime = 0;
    this.phase = 1;
    this.bossSpecialCooldown = 7.5;
    this.bossTacticCooldown = 0;
    this.bossLeadLeft = true;
  }

  public getState(): AIState {
    return this.state;
  }

  public getPhase(): number {
    return this.phase;
  }

  public getPersonality(): CombatPersonality {
    return this.personality;
  }

  public getCurrentMove(): MoveType {
    return this.currentMove;
  }

  public recordPlayerMove(move: MoveType): void {
    this.playerMoveAge = 0;
    this.sequenceRead.record(move);
    this.reactionSpent = false;
    this.observedWhiffAge = null;
    if (move === MoveType.LEFT_PUNCH || move === MoveType.RIGHT_PUNCH) {
      this.alternations = this.lastPlayerAttack !== MoveType.NONE && this.lastPlayerAttack !== move
        ? Math.min(5, this.alternations + 1) : 0;
    } else {
      this.alternations = 0;
      this.lastPlayerAttack = MoveType.NONE;
    }
    if (move === MoveType.LEFT_PUNCH) {
      this.sameSidePressure = this.lastPlayerAttack === move
        ? Math.min(3, this.sameSidePressure + 0.9)
        : Math.max(0, this.sameSidePressure - 0.55);
      this.lastPlayerAttack = move;
      this.leftBias = Math.min(6, this.leftBias + 1);
      this.recentAttacks = Math.min(6, this.recentAttacks + 1);
    } else if (move === MoveType.RIGHT_PUNCH) {
      this.sameSidePressure = this.lastPlayerAttack === move
        ? Math.min(3, this.sameSidePressure + 0.9)
        : Math.max(0, this.sameSidePressure - 0.55);
      this.lastPlayerAttack = move;
      this.rightBias = Math.min(6, this.rightBias + 1);
      this.recentAttacks = Math.min(6, this.recentAttacks + 1);
    } else if (move === MoveType.SPECIAL) {
      this.recentAttacks = Math.min(6, this.recentAttacks + 2);
    }
  }

  /** Called only after a strike has actually missed in the simulation. */
  public recordPlayerWhiff(): void {
    this.observedWhiffAge = 0;
  }

  public isBlocking(): boolean {
    return this.state === AIState.DEFEND;
  }

  public getDefenseReduction(): number {
    if (this.state !== AIState.DEFEND) return 0;
    return this.currentMove === MoveType.STRONG_GUARD ? 0.8 : 0.62;
  }

  public consumeParry(): boolean {
    if (!this.isBlocking() || this.parryRemaining <= 0) return false;
    this.parryRemaining = 0;
    this.stateDuration = this.stateTimer + 0.18;
    return true;
  }

  public forceHitstun(duration: number): void {
    this.parryRemaining = 0;
    this.observedWhiffAge = null;
    this.state = AIState.RECOVER;
    this.stateTimer = 0;
    this.stateDuration = duration;
    this.currentMove = MoveType.NONE;
    this.attackExecuted = false;
    this.comboAttacksRemaining = 0;
  }

  /** Keep the decision clock in recovery until the simulation releases hitstun. */
  public holdHitstun(dt: number, remaining: number): AIDecision {
    if (this.state !== AIState.RECOVER) this.forceHitstun(remaining);
    this.stateDuration = Math.max(this.stateDuration, this.stateTimer + remaining, 0.01);
    this.stateTimer = Math.min(this.stateDuration, this.stateTimer + dt);
    return {
      state: AIState.RECOVER,
      stateElapsed: this.stateTimer,
      stateDuration: this.stateDuration,
      move: MoveType.NONE,
      desiredAdvance: 0,
      desiredStrafe: 0,
    };
  }

  public update(
    dt: number,
    distance: number,
    enemyHpRatio: number,
    playerIsBlocking: boolean,
    isTrainingMode: boolean,
    speedMult = 1.0,
    aggressionMult = 1.0,
    playerAttackProgress = 0,
    attackSeconds = playerAttackProgress * 0.4,
    selectedSkill = 1,
  ): AIDecision {
    const tacticalLevel = tacticalLevelFor(this.difficulty, selectedSkill);
    this.stateTimer += dt;
    this.sequenceRead.advance(dt);
    this.playerMoveAge += dt;
    if (this.observedWhiffAge !== null) this.observedWhiffAge += dt;
    this.patternDecayTimer += dt;
    if (this.bossSpecialCooldown > 0) this.bossSpecialCooldown -= dt;
    this.bossTacticCooldown = Math.max(0, this.bossTacticCooldown - dt);

    if (this.patternDecayTimer >= 1.6) {
      this.patternDecayTimer = 0;
      this.alternations = Math.max(0, this.alternations - 1);
      this.leftBias = Math.max(0, this.leftBias - 0.5);
      this.rightBias = Math.max(0, this.rightBias - 0.5);
      this.recentAttacks = Math.max(0, this.recentAttacks - 0.6);
      this.sameSidePressure = Math.max(0, this.sameSidePressure - 0.25);
    }

    if (playerIsBlocking) {
      this.playerBlockTime += dt;
    } else {
      this.playerBlockTime = Math.max(0, this.playerBlockTime - dt * 1.5);
    }

    let bossPhase2Triggered = false;
    // Boss enters Phase 2 below 50% HP
    if (this.bossEnabled && !isTrainingMode && enemyHpRatio < 0.5 && this.phase === 1) {
      this.phase = 2;
      this.bossSpecialCooldown = 2.0;
      this.bossTacticCooldown = 0.7;
      bossPhase2Triggered = true;
      // The cinematic interrupts the current action. Never resume an old
      // attack or counter after the presentation has changed the pose.
      this.state = AIState.OBSERVE;
      this.stateTimer = 0;
      this.stateDuration = 0.75;
      this.currentMove = MoveType.NONE;
      this.attackExecuted = false;
      this.comboAttacksRemaining = 0;
      this.parryRemaining = 0;
      this.observedWhiffAge = null;
      this.reactionSpent = true;
    }

    const personality = PERSONALITY_TUNING[this.personality];
    let triggerTelegraphAudio = false;
    let executeAttack: MoveType | undefined;
    let triggerDodge: MoveType | undefined;

    // One roll per swing. The player resolves contact before this update.
    this.parryRemaining = Math.max(0, this.parryRemaining - dt);
    if (playerAttackProgress <= 0) this.reactionSpent = false;
    const predictable = this.alternations >= 3 || this.sameSidePressure >= 1.5 || this.sequenceRead.isPredictable();
    const delay = Math.max(0.09, (0.175 - tacticalLevel * 0.02 - (predictable ? 0.025 : 0)) / speedMult);
    const free = this.state === AIState.IDLE || this.state === AIState.APPROACH || this.state === AIState.OBSERVE;
    if (!this.reactionSpent && playerAttackProgress > 0 && attackSeconds >= delay) {
      this.reactionSpent = true;
      const chance = Math.min(0.82, (0.18 + tacticalLevel * 0.12 + (predictable ? 0.14 : 0))
        * personality.defend * speedMult);
      if (free && !isTrainingMode && distance <= 2.65 && playerAttackProgress < 0.36 && this.random() < chance) {
        this.stateTimer = 0;
        this.attackExecuted = false;
        if (predictable && speedMult >= 1 && this.lastPlayerAttack !== MoveType.NONE) {
          this.state = AIState.DEFEND;
          this.currentMove = MoveType.BLOCK;
          this.stateDuration = 0.38;
          this.parryRemaining = 0.105;
        } else {
          this.state = AIState.DODGE;
          // Repeated observed sides give a directional cue. The opponent's
          // left is the player's right when they face each other.
          const readSide = tacticalLevel >= 2 && Math.abs(this.leftBias - this.rightBias) >= 1.5;
          this.currentMove = readSide && this.lastPlayerAttack === MoveType.LEFT_PUNCH ? MoveType.DODGE_LEFT
            : readSide && this.lastPlayerAttack === MoveType.RIGHT_PUNCH ? MoveType.DODGE_RIGHT
              : this.random() < 0.5 ? MoveType.DODGE_LEFT : MoveType.DODGE_RIGHT;
          this.stateDuration = 0.34;
          triggerDodge = this.currentMove;
        }
      }
    }

    // React once to a visible miss, after a delay. A new player action clears
    // the observation, and every counter retains its normal telegraph.
    if (this.observedWhiffAge !== null) {
      const age = this.observedWhiffAge;
      const reactionDelay = Math.max(0.13, (0.27 - tacticalLevel * 0.035) / speedMult);
      // A short strike can finish before the opponent's reaction delay.
      // Keep the observed miss until it expires or a new action cancels it.
      if (age > 0.45) {
        this.observedWhiffAge = null;
      } else if (age >= reactionDelay && free) {
        this.observedWhiffAge = null;
        if (!isTrainingMode && distance <= FOOTWORK.entry &&
            this.random() < Math.min(0.8, 0.22 + tacticalLevel * 0.13)) {
          this.state = AIState.TELEGRAPH;
          this.stateTimer = 0;
          this.currentMove = this.random() < 0.5 ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH;
          this.comboAttacksRemaining = 0;
          this.attackExecuted = false;
          this.stateDuration = Math.max(0.3, (0.49 - tacticalLevel * 0.04) / speedMult);
          triggerTelegraphAudio = true;
        }
      }
    }

    // In Training mode, the opponent mostly holds guard / throws gentle telegraphed jabs
    const speedFactor = isTrainingMode
      ? 0.55
      : (0.85 + tacticalLevel * 0.22 + (this.phase === 2 ? 0.22 : 0)) * speedMult;

    if (this.state === AIState.ATTACK && !this.attackExecuted && this.stateTimer >= this.stateDuration * 0.42) {
      this.attackExecuted = true;
      executeAttack = this.currentMove;
    }
    if (this.state === AIState.SPECIAL && !this.attackExecuted && this.stateTimer >= this.stateDuration * 0.48) {
      this.attackExecuted = true;
      executeAttack = MoveType.SPECIAL;
    }

    let desiredAdvance = 0;
    if (distance > FOOTWORK.entry) {
      desiredAdvance = 1;
    } else if (distance < 1.55) {
      desiredAdvance = -0.35;
    }

    // Stop backing away once the fighters have regained useful spacing.
    if (this.state === AIState.RETREAT && distance >= 1.76) this.stateTimer = this.stateDuration;
    let decisionBoundary = false;
    if (this.stateTimer >= this.stateDuration) {
      decisionBoundary = true;
      this.stateTimer = 0;
      this.attackExecuted = false;

      if (this.state === AIState.DODGE) {
        if (distance > FOOTWORK.entry) {
          this.state = AIState.APPROACH;
          this.currentMove = MoveType.NONE;
          this.comboAttacksRemaining = 0;
          this.stateDuration = 0.4;
        } else if (distance < 1.35) {
          this.state = AIState.RETREAT;
          this.currentMove = MoveType.NONE;
          this.comboAttacksRemaining = 0;
          this.stateDuration = 0.4;
        } else {
          // A nearby opponent creates a counter opportunity with a normal telegraph.
          this.state = AIState.TELEGRAPH;
          this.currentMove = this.random() < 0.5 ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH;
          this.comboAttacksRemaining = !isTrainingMode && tacticalLevel >= 2 &&
            this.random() < Math.min(0.55, 0.12 + tacticalLevel * 0.12) * personality.attack
            ? 1
            : 0;
          this.stateDuration = Math.max(0.24, (0.38 - tacticalLevel * 0.035) / speedMult);
          triggerTelegraphAudio = true;
        }
      } else if (this.state === AIState.TELEGRAPH) {
        if (distance > FOOTWORK.entry) {
          // A retreat during wind-up can spoil the attack. Close the gap and
          // give a fresh warning before committing, without extending the hit.
          this.state = AIState.APPROACH;
          this.currentMove = MoveType.NONE;
          this.comboAttacksRemaining = 0;
          this.stateDuration = 0.32;
        } else {
          this.state = AIState.ATTACK;
          this.stateDuration = (this.currentMove === MoveType.HEAVY_STRIKE ? 0.46 : 0.34) / (0.85 + speedFactor * 0.15);
        }
      } else if (this.state === AIState.ATTACK || this.state === AIState.SPECIAL) {
        if (this.state === AIState.ATTACK && this.comboAttacksRemaining > 0 && !isTrainingMode) {
          const previousMove = this.currentMove;
          if (distance > FOOTWORK.entry || distance < 1.35) {
            // Reassess spacing before committing to the next strike. The
            // previous attack has finished, so there is no need to swing air.
            this.state = distance > FOOTWORK.entry ? AIState.APPROACH : AIState.RETREAT;
            this.currentMove = MoveType.NONE;
            this.comboAttacksRemaining = 0;
            this.stateDuration = 0.4;
          } else {
            this.state = AIState.TELEGRAPH;
            this.currentMove = previousMove === MoveType.LEFT_PUNCH ? MoveType.RIGHT_PUNCH : MoveType.LEFT_PUNCH;
            this.comboAttacksRemaining--;
            this.stateDuration = Math.max(0.28, (0.42 - tacticalLevel * 0.03) / speedMult);
            triggerTelegraphAudio = true;
          }
        } else {
          this.state = AIState.RECOVER;
          this.stateDuration = isTrainingMode
            ? 1.15
            : Math.max(0.26, (0.7 - tacticalLevel * 0.12) / (this.phase === 2 ? 1.2 : 1.0));
          this.currentMove = MoveType.NONE;
          this.comboAttacksRemaining = 0;
        }
      } else {
        // Decision tree based on range & observed player habits
        if (distance > FOOTWORK.entry) {
          this.state = AIState.APPROACH;
          this.stateDuration = 0.55;
          this.currentMove = MoveType.NONE;
        } else if (!isTrainingMode && distance < 1.35) {
          this.state = AIState.RETREAT;
          this.stateDuration = 0.4;
          this.currentMove = MoveType.NONE;
        } else if (
          !isTrainingMode &&
          this.bossEnabled &&
          this.bossSpecialCooldown <= 0 &&
          this.random() < (this.phase === 2 ? 0.55 : 0.25)
        ) {
          this.state = AIState.SPECIAL;
          this.currentMove = MoveType.SPECIAL;
          this.stateDuration = 0.85;
          this.bossSpecialCooldown = this.phase === 2 ? 6.5 : 10.0;
          triggerTelegraphAudio = true;
        } else if (!isTrainingMode && this.bossEnabled && this.phase === 2 && this.bossTacticCooldown <= 0) {
          // Each boss uses a recognizable, bounded tactic at decision boundaries.
          // These choices depend only on already observed behavior.
          this.bossTacticCooldown = 4.5;
          this.comboAttacksRemaining = 0;
          if (this.personality === 'measured') {
            this.state = distance < 2.1 ? AIState.RETREAT : AIState.OBSERVE;
            this.currentMove = MoveType.NONE;
            this.stateDuration = 0.48;
          } else if (this.personality === 'counter') {
            this.state = AIState.DEFEND;
            this.currentMove = MoveType.BLOCK;
            this.stateDuration = 0.62;
          } else {
            this.state = AIState.TELEGRAPH;
            const respondToGuard = this.personality === 'adaptive' && this.playerBlockTime > 0.65;
            this.currentMove = respondToGuard ? MoveType.HEAVY_STRIKE :
              this.bossLeadLeft ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH;
            this.bossLeadLeft = !this.bossLeadLeft;
            this.comboAttacksRemaining = this.personality === 'pressure' && tacticalLevel >= 2 ? 1 : 0;
            this.stateDuration = Math.max(0.46, (respondToGuard ? 0.64 : 0.5) / speedMult);
            triggerTelegraphAudio = true;
          }
        } else if (
          // A newly started move cannot influence a boundary decision before
          // the same observation delay used by the direct reaction path.
          this.playerMoveAge >= delay && this.recentAttacks >= 2.2 &&
          this.random() < (0.22 + tacticalLevel * 0.14) * aggressionMult * personality.defend
        ) {
          // Adapt: defend against rapid combo spam!
          this.state = AIState.DEFEND;
          this.comboAttacksRemaining = 0;
          const strongBias = this.sameSidePressure >= 1.35 || Math.abs(this.leftBias - this.rightBias) > 1.8;
          this.currentMove =
            strongBias && tacticalLevel >= 2 && this.random() < personality.strongGuard
              ? MoveType.STRONG_GUARD
              : MoveType.BLOCK;
          this.stateDuration = 0.55 + this.random() * 0.3;
        } else if (this.random() < (isTrainingMode ? 0.28 : (0.45 + tacticalLevel * 0.12) * aggressionMult * personality.attack)) {
          // Telegraph an attack; use heavy guard-break if player turtles too long
          this.state = AIState.TELEGRAPH;
          const guardBreak =
            !isTrainingMode &&
            (this.playerBlockTime > 1.05 ||
              (this.phase === 2 && this.random() < 0.45) ||
              (tacticalLevel >= 1 && this.random() < (0.1 + tacticalLevel * 0.035) * personality.heavy));
          if (guardBreak) {
            this.currentMove = MoveType.HEAVY_STRIKE;
            this.comboAttacksRemaining = 0;
            this.stateDuration = Math.max(0.46, 0.64 / speedMult);
          } else {
            this.currentMove =
              this.random() < 0.5 ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH;
            const comboChance = Math.min(0.62, 0.12 + tacticalLevel * 0.12) * personality.attack;
            this.comboAttacksRemaining = !isTrainingMode && tacticalLevel >= 2 && this.random() < comboChance
              ? tacticalLevel >= 2.5 && this.random() < 0.38 ? 2 : 1
              : 0;
            this.stateDuration = isTrainingMode
              ? 0.78
              : Math.max(0.34, (0.54 - tacticalLevel * 0.065) / speedMult);
          }
          triggerTelegraphAudio = true;
        } else {
          this.state = AIState.OBSERVE;
          this.currentMove = MoveType.NONE;
          this.comboAttacksRemaining = 0;
          this.stateDuration = isTrainingMode ? 0.85 : Math.max(0.24, (0.62 - tacticalLevel * 0.1) * personality.observe / speedMult);
        }
      }
    }

    // Brake before the minimum separation. Root movement is integrated at 2.15 units/s.
    const step = Math.max(0, (distance - FOOTWORK.plant) / Math.max(0.001, 2.15 * dt));
    const canStrafe = !isTrainingMode && (this.state === AIState.APPROACH ||
      this.state === AIState.RETREAT || this.state === AIState.OBSERVE);
    if (decisionBoundary && canStrafe) this.strafeSide *= -1;
    const stridePhase = Math.max(0, Math.min(1, this.stateTimer / this.stateDuration));
    const strafeAmount = this.state === AIState.APPROACH ? 0.32 : this.state === AIState.RETREAT ? 0.24 : 0.2;
    const desiredStrafe = canStrafe && stridePhase > 0 && stridePhase < 1
      ? this.strafeSide * strafeAmount * Math.sin(Math.PI * stridePhase) : 0;
    return {
      state: this.state,
      stateElapsed: this.stateTimer,
      stateDuration: Math.max(0.01, this.stateDuration),
      move: this.currentMove,
      desiredStrafe,
      desiredAdvance:
        this.state === AIState.APPROACH
          ? Math.min(1, step)
          : this.state === AIState.TELEGRAPH
            ? Math.min(FOOTWORK.speed, step)
          : this.state === AIState.ATTACK
            ? 0
          : this.state === AIState.SPECIAL
            ? 0.2
          : this.state === AIState.RECOVER
            ? -0.25
            : this.state === AIState.RETREAT
              ? -0.8
              : desiredAdvance * 0.3,
      triggerTelegraphAudio,
      executeAttack,
      triggerDodge,
      bossPhase2Triggered,
    };
  }
}
