import type { GamePackId } from './platform/gamePack.ts';
import type { FinisherBranchId } from './types.ts';

export type HitVariant = 'light' | 'right' | 'heavy';

// D-major / pentatonic intervals for bright, non-clashing combo arpeggios
const PENTATONIC_SCALE_HZ = [
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0, // A5
  987.77, // B5
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6
  1760.0, // A6
];

export type AmbianceMode = 'calm' | 'combat' | 'boss';

const MASTER_GAIN_LEVEL = 0.9;
const RESUME_MAX_STALE_MS = 250;

const bladeSamples = ['knifeSlice', 'metalClick', 'drawKnife2'] as const;
type BladeSample = typeof bladeSamples[number];

export class SoundEngine {
  private bladesActive = false;
  private readonly bladeBuffers = new Map<BladeSample, AudioBuffer>();
  private bladeController: AbortController | null = null;

  public setGamePack(pack: GamePackId): void {
    this.bladesActive = pack === 'sword_duel';
    if (this.bladesActive && this.ctx) this.loadBlades(this.ctx);
  }

  private loadBlades(ctx: AudioContext): void {
    if (this.bladeController || this.bladeBuffers.size === bladeSamples.length) return;
    const controller = this.bladeController = new AbortController();
    void Promise.allSettled(bladeSamples.map(async name => {
      if (this.bladeBuffers.has(name)) return;
      const response = await fetch('/audio/blades/' + name + '.ogg', { signal: controller.signal });
      if (!response.ok || controller.signal.aborted) return;
      const audio = await ctx.decodeAudioData(await response.arrayBuffer());
      if (!controller.signal.aborted && this.ctx === ctx) this.bladeBuffers.set(name, audio);
    })).finally(() => {
      if (this.bladeController === controller) this.bladeController = null;
    });
  }

  // Leave the synthesized attack intact when an optional sample is unavailable.
  private blade(ctx: AudioContext, dest: AudioNode, name: BladeSample, rate: number, level: number): void {
    if (!this.bladesActive) return;
    const buffer = this.bladeBuffers.get(name);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.value = level;
    source.connect(gain);
    gain.connect(dest);
    source.start();
  }

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambianceGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private driveCurve: Float32Array<ArrayBuffer> | null = null;
  private heavyDriveCurve: Float32Array<ArrayBuffer> | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private sfxVolume = 0.85;
  private ambianceVolume = 0.45;
  private ambianceMode: AmbianceMode = 'calm';
  private ambianceNodes: {
    droneOscA: OscillatorNode;
    droneOscB: OscillatorNode;
    windSrc: AudioBufferSourceNode;
    windFilter: BiquadFilterNode;
    lfo: OscillatorNode;
    droneGain: GainNode;
    windGain: GainNode;
  } | null = null;
  private ambiancePulseTimer: number | null = null;
  private ambianceBeatStep = 0;
  private lastGuardRaiseMs = 0;

  constructor(muted = false, sfxVolume = 0.85, ambianceVolume = 0.45) {
    this.muted = muted;
    this.sfxVolume = Math.min(1, Math.max(0, sfxVolume));
    this.ambianceVolume = Math.min(1, Math.max(0, ambianceVolume));
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : MASTER_GAIN_LEVEL,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = Math.min(1, Math.max(0, vol));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.025);
    }
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public setAmbianceVolume(vol: number): void {
    this.ambianceVolume = Math.min(1, Math.max(0, vol));
    if (this.ambianceGain && this.ctx) {
      this.ambianceGain.gain.setTargetAtTime(
        this.ambianceVolume * 0.48,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  public getAmbianceVolume(): number {
    return this.ambianceVolume;
  }

  public setAmbianceIntensity(mode: AmbianceMode): void {
    if (this.ambianceMode === mode) return;
    this.ambianceMode = mode;
    if (!this.ctx || !this.ambianceNodes) return;
    const now = this.ctx.currentTime;
    const targetDrone = mode === 'boss' ? 0.14 : mode === 'combat' ? 0.1 : 0.06;
    const targetWind = mode === 'boss' ? 0.14 : mode === 'combat' ? 0.11 : 0.085;
    const targetCutoff = mode === 'boss' ? 760 : mode === 'combat' ? 580 : 420;
    this.ambianceNodes.droneGain.gain.setTargetAtTime(targetDrone, now, 0.35);
    this.ambianceNodes.windGain.gain.setTargetAtTime(targetWind, now, 0.35);
    this.ambianceNodes.windFilter.frequency.setTargetAtTime(targetCutoff, now, 0.45);
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 5;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : MASTER_GAIN_LEVEL;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;

      this.ambianceGain = this.ctx.createGain();
      this.ambianceGain.gain.value = this.ambianceVolume * 0.48;

      this.sfxGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.ambianceGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.buildNoiseBuffer();
      this.driveCurve = this.buildDriveCurve(14);
      this.heavyDriveCurve = this.buildDriveCurve(26);
      this.startAmbianceBed();
      if (this.bladesActive) this.loadBlades(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private get outNode(): AudioNode | null {
    return this.sfxGain ?? this.compressor ?? this.ctx?.destination ?? null;
  }

  private startAmbianceBed(): void {
    if (!this.ctx || !this.ambianceGain || !this.noiseBuffer || this.ambianceNodes) return;
    const ctx = this.ctx;

    // Warm D2 + A2 temple fifth harmonic pad
    const droneGain = ctx.createGain();
    droneGain.gain.value = this.ambianceMode === 'boss' ? 0.14 : this.ambianceMode === 'combat' ? 0.1 : 0.06;

    const droneLp = ctx.createBiquadFilter();
    droneLp.type = 'lowpass';
    droneLp.frequency.value = 260;

    const droneOscA = ctx.createOscillator();
    droneOscA.type = 'triangle';
    droneOscA.frequency.value = 73.42; // D2

    const droneOscB = ctx.createOscillator();
    droneOscB.type = 'sine';
    droneOscB.frequency.value = 110.0; // A2

    droneOscA.connect(droneLp);
    droneOscB.connect(droneLp);
    droneLp.connect(droneGain);
    droneGain.connect(this.ambianceGain);

    // Subtle mountain wind / dojo air bed
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 1.4;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 135;
    lfo.connect(lfoGain);
    lfoGain.connect(windFilter.frequency);

    const windGain = ctx.createGain();
    windGain.gain.value = 0.085;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.ambianceGain);

    droneOscA.start();
    droneOscB.start();
    windSrc.start();
    lfo.start();

    this.ambianceNodes = {
      droneOscA,
      droneOscB,
      windSrc,
      windFilter,
      lfo,
      droneGain,
      windGain,
    };

    // Subtle taiko war-drum rhythmic accent during active combat / boss phase
    this.ambiancePulseTimer = window.setInterval(() => {
      if (
        !this.ctx ||
        !this.ambianceGain ||
        this.ctx.state !== 'running' ||
        this.muted ||
        this.ambianceVolume <= 0.01 ||
        this.ambianceMode === 'calm'
      ) {
        return;
      }
      const step = this.ambianceBeatStep++ % 8;
      const isBoss = this.ambianceMode === 'boss';
      const hitDownbeat = step === 0 || step === 4;
      const hitSyncopated = isBoss ? step === 2 || step === 6 || step === 7 : step === 3;
      if (!hitDownbeat && !hitSyncopated) return;

      const now = this.ctx.currentTime;
      const drum = this.ctx.createOscillator();
      drum.type = 'sine';
      const baseHz = hitDownbeat ? (isBoss ? 86 : 78) : 112;
      drum.frequency.setValueAtTime(baseHz, now);
      drum.frequency.exponentialRampToValueAtTime(34, now + 0.18);

      const g = this.ctx.createGain();
      const amp = hitDownbeat ? (isBoss ? 0.32 : 0.24) : 0.14;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      drum.connect(g);
      g.connect(this.ambianceGain);
      drum.start(now);
      drum.stop(now + 0.24);
    }, 310);
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const length = Math.floor(this.ctx.sampleRate * 1.4);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private buildDriveCurve(k: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buf = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
    const curve = new Float32Array(buf);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  /**
   * Executes sound scheduling immediately when running, or briefly awaits
   * resume() so the very first click/punch/block after page load is never dropped.
   */
  private withAudio(fn: (ctx: AudioContext, out: AudioNode) => void): void {
    if (this.muted || !this.ctx || !this.outNode) return;
    if (this.ctx.state === 'running') {
      fn(this.ctx, this.outNode);
      return;
    }
    if (this.ctx.state === 'suspended') {
      const requestedAt = performance.now();
      const ctx = this.ctx;
      ctx
        .resume()
        .then(() => {
          if (
            this.muted ||
            this.ctx !== ctx ||
            ctx.state !== 'running' ||
            !this.outNode
          ) {
            return;
          }
          if (performance.now() - requestedAt <= RESUME_MAX_STALE_MS) {
            fn(ctx, this.outNode);
          }
        })
        .catch(() => {});
    }
  }

  /**
   * Routes a sound through an optional StereoPannerNode for left/right strike separation.
   */
  private routeOutput(ctx: AudioContext, out: AudioNode, pan = 0): AudioNode {
    if (
      Math.abs(pan) > 0.01 &&
      typeof ctx.createStereoPanner === 'function'
    ) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      panner.connect(out);
      return panner;
    }
    return out;
  }

  public playUiConfirm(): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const freqs = [659.25, 987.77]; // E5 -> B5
      freqs.forEach((f, idx) => {
        const start = now + idx * 0.055;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, start);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.09, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
        osc.connect(gain);
        gain.connect(out);
        osc.start(start);
        osc.stop(start + 0.18);
      });
    });
  }

  public playFootstep(pan = 0, speed = 0.5): void {
    this.withAudio((ctx, out) => {
      if (!this.noiseBuffer) return;
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420 + Math.min(1.2, Math.max(0, speed)) * 220;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      source.connect(filter);
      filter.connect(gain);
      const dest = this.routeOutput(ctx, out, pan);
      gain.connect(dest);
      source.onended = () => {
        source.disconnect(); filter.disconnect(); gain.disconnect();
        if (dest !== out) dest.disconnect();
      };
      source.start(now, Math.random() * 0.5);
      source.stop(now + 0.1);
    });
  }

  public playWhoosh(pitch = 1.0, pan = 0): void {
    this.withAudio((ctx, out) => {
      if (!this.noiseBuffer) return;
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);
      this.blade(ctx, dest, 'knifeSlice', pitch, 0.32);
      const jitter = 1 + (Math.random() - 0.5) * 0.08;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(420 * pitch * jitter, now);
      filter.frequency.exponentialRampToValueAtTime(
        1950 * pitch * jitter,
        now + 0.072,
      );
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.17);
      filter.Q.value = 1.65;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.19, now + 0.032);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.185);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + 0.21);
    });
  }

  /**
   * Layered punch synthesis: sub-bass body thump + waveshaped crunch +
   * leather slap transient + chest resonance + stereo separation.
   */
  public playHit(
    variant: boolean | HitVariant = 'light',
    combo = 1,
    pan = 0,
  ): void {
    this.withAudio((ctx, out) => {
      const kind: HitVariant =
        typeof variant === 'boolean' ? (variant ? 'heavy' : 'light') : variant;
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);

      const isHeavy = kind === 'heavy';
      const isRight = kind === 'right';
      const comboStep = Math.min(Math.max(0, combo - 1), 8);
      const pitchBoost = comboStep * 6.5;
      const jitter = 1 + (Math.random() - 0.5) * 0.07;

      // 1. Sub-bass punch body drop with combo-scaled soft saturation
      const sub = ctx.createOscillator();
      sub.type = isHeavy ? 'triangle' : 'sine';
      const startFreq =
        ((isHeavy ? 150 : isRight ? 172 : 202) + pitchBoost) * jitter;
      const endFreq = isHeavy ? 32 : isRight ? 40 : 50;
      const subDur = isHeavy ? 0.25 : isRight ? 0.17 : 0.13;
      sub.frequency.setValueAtTime(startFreq, now);
      sub.frequency.exponentialRampToValueAtTime(endFreq, now + subDur);

      const subGain = ctx.createGain();
      const subLevel =
        (isHeavy ? 0.56 : isRight ? 0.43 : 0.34) + comboStep * 0.012;
      subGain.gain.setValueAtTime(subLevel, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + subDur + 0.025);

      const curve =
        isHeavy || combo >= 5 ? this.heavyDriveCurve : this.driveCurve;
      if (curve) {
        const shaper = ctx.createWaveShaper();
        shaper.curve = curve;
        sub.connect(shaper);
        shaper.connect(subGain);
      } else {
        sub.connect(subGain);
      }
      subGain.connect(dest);
      sub.start(now);
      sub.stop(now + subDur + 0.045);

      // 2. Crisp mid-range impact crack
      const crack = ctx.createOscillator();
      crack.type = 'sawtooth';
      crack.frequency.setValueAtTime(
        ((isHeavy ? 295 : isRight ? 345 : 390) + pitchBoost * 2.2) * jitter,
        now,
      );
      crack.frequency.exponentialRampToValueAtTime(84, now + 0.068);

      const crackFilt = ctx.createBiquadFilter();
      crackFilt.type = 'bandpass';
      crackFilt.frequency.value = isHeavy ? 640 : isRight ? 820 : 980;
      crackFilt.Q.value = 1.9;

      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(
        isHeavy ? 0.25 : isRight ? 0.17 : 0.14,
        now,
      );
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);

      crack.connect(crackFilt);
      crackFilt.connect(crackGain);
      crackGain.connect(dest);
      crack.start(now);
      crack.stop(now + 0.085);

      // 3. Tight chest/bone thump harmonic on right crosses, heavies, or 4+ combos
      if (isHeavy || isRight || combo >= 4) {
        const body = ctx.createOscillator();
        body.type = 'triangle';
        body.frequency.setValueAtTime((isHeavy ? 112 : 138) * jitter, now);
        body.frequency.exponentialRampToValueAtTime(58, now + 0.09);

        const bodyGain = ctx.createGain();
        bodyGain.gain.setValueAtTime(isHeavy ? 0.26 : 0.15, now);
        bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

        body.connect(bodyGain);
        bodyGain.connect(dest);
        body.start(now);
        body.stop(now + 0.12);
      }

      // 4. Leather glove slap transient
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(
          (isHeavy ? 1600 : isRight ? 1950 : 2350) * jitter,
          now,
        );
        filt.frequency.exponentialRampToValueAtTime(
          420,
          now + (isHeavy ? 0.145 : 0.088),
        );
        filt.Q.value = 0.85;

        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(isHeavy ? 0.44 : isRight ? 0.35 : 0.27, now);
        nGain.gain.exponentialRampToValueAtTime(
          0.001,
          now + (isHeavy ? 0.165 : 0.098),
        );

        src.connect(filt);
        filt.connect(nGain);
        nGain.connect(dest);
        src.start(now);
        src.stop(now + 0.19);
      }

      // 5. Escalating combo multiplier chime/fanfare
      if (combo >= 2) {
        this.playComboMultiplier(combo);
      }
    });
  }

  /**
   * Escalating D-major pentatonic combo multiplier cue with stereo arpeggio spread:
   * 2 hits -> crisp ping | 3-4 -> golden dyad | 5-7 -> blitz triad | 8+ -> master fanfare.
   */
  public playComboMultiplier(combo: number): void {
    if (combo < 2) return;
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const baseIdx = Math.min(combo - 2, 4);
      const isMilestone =
        combo === 3 || combo === 5 || combo === 8 || combo % 5 === 0;

      const notes: Array<{
        offset: number;
        idx: number;
        gain: number;
        dur: number;
        type: OscillatorType;
        pan: number;
      }> = [];

      if (combo === 2) {
        notes.push({
          offset: 0.02,
          idx: baseIdx,
          gain: 0.095,
          dur: 0.17,
          type: 'sine',
          pan: 0,
        });
      } else if (combo <= 4) {
        notes.push({
          offset: 0.015,
          idx: baseIdx,
          gain: 0.115,
          dur: 0.21,
          type: 'triangle',
          pan: -0.25,
        });
        notes.push({
          offset: 0.068,
          idx: baseIdx + 2,
          gain: 0.125,
          dur: 0.28,
          type: 'sine',
          pan: 0.25,
        });
      } else if (combo <= 7) {
        notes.push({
          offset: 0.01,
          idx: baseIdx,
          gain: 0.12,
          dur: 0.19,
          type: 'triangle',
          pan: -0.35,
        });
        notes.push({
          offset: 0.052,
          idx: baseIdx + 1,
          gain: 0.13,
          dur: 0.23,
          type: 'triangle',
          pan: 0,
        });
        notes.push({
          offset: 0.095,
          idx: baseIdx + 3,
          gain: 0.145,
          dur: 0.36,
          type: 'sine',
          pan: 0.35,
        });
      } else {
        notes.push({
          offset: 0.0,
          idx: 3,
          gain: 0.12,
          dur: 0.22,
          type: 'triangle',
          pan: -0.42,
        });
        notes.push({
          offset: 0.042,
          idx: 5,
          gain: 0.13,
          dur: 0.25,
          type: 'triangle',
          pan: -0.14,
        });
        notes.push({
          offset: 0.085,
          idx: 6,
          gain: 0.14,
          dur: 0.3,
          type: 'sine',
          pan: 0.14,
        });
        notes.push({
          offset: 0.128,
          idx: 8,
          gain: 0.165,
          dur: 0.48,
          type: 'sine',
          pan: 0.42,
        });
      }

      for (const n of notes) {
        const freq =
          PENTATONIC_SCALE_HZ[Math.min(n.idx, PENTATONIC_SCALE_HZ.length - 1)];
        const dest = this.routeOutput(ctx, out, n.pan);
        const start = now + n.offset;

        const osc = ctx.createOscillator();
        osc.type = n.type;
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.014, start + n.dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(n.gain, start + 0.011);
        g.gain.exponentialRampToValueAtTime(0.001, start + n.dur);

        osc.connect(g);
        g.connect(dest);
        osc.start(start);
        osc.stop(start + n.dur + 0.025);

        // Bright octave shimmer overtone on 3+ combos / milestone hits
        if (combo >= 3 && (isMilestone || n === notes[notes.length - 1])) {
          const ov = ctx.createOscillator();
          ov.type = 'sine';
          ov.frequency.setValueAtTime(freq * 2, start);
          const og = ctx.createGain();
          og.gain.setValueAtTime(0.001, start);
          og.gain.linearRampToValueAtTime(
            isMilestone ? 0.052 : 0.032,
            start + 0.01,
          );
          og.gain.exponentialRampToValueAtTime(0.001, start + n.dur * 0.85);
          ov.connect(og);
          og.connect(dest);
          ov.start(start);
          ov.stop(start + n.dur + 0.02);
        }
      }
    });
  }

  /**
   * Subtle downward dual-tone fade when an active combo streak (3+) drops.
   */
  public playComboBreak(): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const notes = [392.0, 293.66]; // G4 -> D4
      notes.forEach((f, idx) => {
        const start = now + idx * 0.075;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, start);
        osc.frequency.exponentialRampToValueAtTime(f * 0.88, start + 0.14);

        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.value = 950;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.085, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);

        osc.connect(filt);
        filt.connect(gain);
        gain.connect(out);
        osc.start(start);
        osc.stop(start + 0.18);
      });
    });
  }

  /**
   * Subtle leather/cloth cue when the player raises their open-palm block or cross guard.
   */
  public playGuardRaise(strong = false): void {
    const nowMs = performance.now();
    if (nowMs - this.lastGuardRaiseMs < 210) return;
    this.lastGuardRaiseMs = nowMs;

    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;

      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(strong ? 1100 : 750, now);
        filt.frequency.exponentialRampToValueAtTime(
          strong ? 2100 : 1250,
          now + 0.065,
        );
        filt.Q.value = 1.4;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.001, now);
        nGain.gain.linearRampToValueAtTime(strong ? 0.11 : 0.075, now + 0.015);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        src.connect(filt);
        filt.connect(nGain);
        nGain.connect(out);
        src.start(now);
        src.stop(now + 0.095);
      }

      const lockTone = ctx.createOscillator();
      lockTone.type = strong ? 'triangle' : 'sine';
      lockTone.frequency.setValueAtTime(strong ? 293.66 : 220, now);
      lockTone.frequency.exponentialRampToValueAtTime(
        strong ? 440 : 277.18,
        now + 0.085,
      );
      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(0.001, now);
      tGain.gain.linearRampToValueAtTime(strong ? 0.085 : 0.055, now + 0.012);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      lockTone.connect(tGain);
      tGain.connect(out);
      lockTone.start(now);
      lockTone.stop(now + 0.13);
    });
  }

  /**
   * Block deflection (open palm) vs metallic cross-guard parry clang with shimmer tail.
   */
  public playBlock(strong = false, pan = 0): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);
      this.blade(ctx, dest, 'metalClick', strong ? 0.82 : 1, 0.45);
      const jitter = 1 + (Math.random() - 0.5) * 0.05;

      // 1. Damped forearm impact thud
      const thud = ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime((strong ? 186 : 152) * jitter, now);
      thud.frequency.exponentialRampToValueAtTime(62, now + 0.095);
      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(strong ? 0.3 : 0.24, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.105);
      thud.connect(tGain);
      tGain.connect(dest);
      thud.start(now);
      thud.stop(now + 0.12);

      // 2. Deflection harmonics (bell-like bronze parry for strong cross-guard)
      const freqs = strong
        ? [370, 554.37, 932.33, 1480, 2217.46]
        : [270, 460];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = strong
          ? idx % 2 === 0
            ? 'triangle'
            : 'sine'
          : 'square';
        osc.frequency.setValueAtTime(f * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(
          f * jitter * (strong ? 0.968 : 0.78),
          now + (strong ? 0.31 : 0.125),
        );

        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.value = f * 1.28;
        filt.Q.value = strong ? 4.6 : 2.6;

        const gain = ctx.createGain();
        const peak = (strong ? 0.15 : 0.095) / (idx * 0.48 + 1);
        gain.gain.setValueAtTime(peak, now);
        gain.gain.exponentialRampToValueAtTime(
          0.001,
          now + (strong ? 0.32 : 0.135),
        );

        osc.connect(filt);
        filt.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + (strong ? 0.35 : 0.16));
      });

      // 3. Sharp leather/wrist slap noise
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filt = ctx.createBiquadFilter();
        filt.type = 'highpass';
        filt.frequency.value = strong ? 1950 : 1200;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(strong ? 0.2 : 0.13, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
        src.connect(filt);
        filt.connect(nGain);
        nGain.connect(dest);
        src.start(now);
        src.stop(now + 0.075);
      }
    });
  }

  public playGuardBreak(): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(350, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.35);

      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(2300, now);
      filt.frequency.exponentialRampToValueAtTime(180, now + 0.35);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.34, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      osc.connect(filt);
      filt.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.4);

      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(3200, now);
        hp.frequency.exponentialRampToValueAtTime(620, now + 0.25);
        hp.Q.value = 1.2;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.3, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
        src.connect(hp);
        hp.connect(nGain);
        nGain.connect(out);
        src.start(now);
        src.stop(now + 0.29);
      }
    });
  }

  public playSpecial(): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;

      // 1. Rising-to-dropping energy roar
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(50, now + 0.58);

      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(2100, now);
      filt.frequency.exponentialRampToValueAtTime(200, now + 0.58);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

      osc.connect(filt);
      filt.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.64);

      // 2. Deep chi shockwave sub-boom
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(140, now + 0.06);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.45);
      const sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.001, now);
      sGain.gain.linearRampToValueAtTime(0.38, now + 0.09);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      sub.connect(sGain);
      sGain.connect(out);
      sub.start(now);
      sub.stop(now + 0.5);

      // 3. Swirling chi wind burst
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(500, now);
        bp.frequency.exponentialRampToValueAtTime(2600, now + 0.16);
        bp.frequency.exponentialRampToValueAtTime(360, now + 0.55);
        bp.Q.value = 1.1;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.001, now);
        nGain.gain.linearRampToValueAtTime(0.24, now + 0.08);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
        src.connect(bp);
        bp.connect(nGain);
        nGain.connect(out);
        src.start(now);
        src.stop(now + 0.58);
      }

      // 4. Shimmering golden chord
      [587.33, 880.0, 1174.66].forEach((f, idx) => {
        const cOsc = ctx.createOscillator();
        cOsc.type = 'triangle';
        cOsc.frequency.setValueAtTime(f, now + 0.05 + idx * 0.025);
        const cGain = ctx.createGain();
        cGain.gain.setValueAtTime(0.001, now + 0.05);
        cGain.gain.linearRampToValueAtTime(0.08, now + 0.1);
        cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        cOsc.connect(cGain);
        cGain.connect(out);
        cOsc.start(now + 0.05);
        cOsc.stop(now + 0.58);
      });
    });
  }

  public playGong(victory = true): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const partials = victory ? [130, 195, 260, 392] : [98, 146, 207, 293];
      partials.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 1.8);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.18 / (idx + 1), now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 1.9);
        osc.connect(gain);
        gain.connect(out);
        osc.start(now);
        osc.stop(now + 1.95);
      });
    });
  }

  public playTelegraph(): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.16);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.2);
    });
  }

  public playFireworkPop(): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;

      const boom = ctx.createOscillator();
      boom.type = 'sine';
      boom.frequency.setValueAtTime(160 + Math.random() * 50, now);
      boom.frequency.exponentialRampToValueAtTime(42, now + 0.22);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.16, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      boom.connect(bGain);
      bGain.connect(out);
      boom.start(now);
      boom.stop(now + 0.26);

      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2400 + Math.random() * 900, now);
        bp.frequency.exponentialRampToValueAtTime(800, now + 0.36);
        bp.Q.value = 0.9;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.001, now);
        nGain.gain.linearRampToValueAtTime(0.11, now + 0.02);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        src.connect(bp);
        bp.connect(nGain);
        nGain.connect(out);
        src.start(now);
        src.stop(now + 0.4);
      }
    });
  }

  public playParry(pan = 0): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);
      this.blade(ctx, dest, 'drawKnife2', 1.15, 0.48);
      // Resonant crystalline-bronze perfect parry ring
      [587.33, 880, 1318.51, 2093].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 1.008, now + 0.36);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.16 / (idx * 0.45 + 1), now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + 0.45);
      });
      // Tight snap transient
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2600;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.22, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        src.connect(hp);
        hp.connect(ng);
        ng.connect(dest);
        src.start(now);
        src.stop(now + 0.07);
      }
    });
  }

  public playDodge(pan = 0): void {
    this.withAudio((ctx, out) => {
      if (!this.noiseBuffer) return;
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(320, now);
      bp.frequency.exponentialRampToValueAtTime(1600, now + 0.09);
      bp.frequency.exponentialRampToValueAtTime(280, now + 0.22);
      bp.Q.value = 2.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(now);
      src.stop(now + 0.26);
    });
  }

  public playFinisher(pan = 0): void {
    this.playHit('heavy', 6, pan);
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);
      const sweep = ctx.createOscillator();
      sweep.type = 'sawtooth';
      sweep.frequency.setValueAtTime(180, now);
      sweep.frequency.exponentialRampToValueAtTime(52, now + 0.34);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, now);
      lp.frequency.exponentialRampToValueAtTime(220, now + 0.34);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      sweep.connect(lp);
      lp.connect(g);
      g.connect(dest);
      sweep.start(now);
      sweep.stop(now + 0.38);
    });
  }

  public playFinisherBranch(branch: FinisherBranchId, pan = 0): void {
    this.playFinisher(pan);
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);
      if (branch === 'tempest') {
        // Ascending shimmering wind-vortex chord
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq * 0.85, now + i * 0.03);
          osc.frequency.exponentialRampToValueAtTime(freq * 1.35, now + 0.32);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now + i * 0.03);
          g.gain.linearRampToValueAtTime(0.11, now + i * 0.03 + 0.04);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
          osc.connect(g);
          g.connect(dest);
          osc.start(now + i * 0.03);
          osc.stop(now + 0.44);
        });
      } else if (branch === 'seismic') {
        // Deep earth-splitting sub impact + resonance
        const sub = ctx.createOscillator();
        sub.type = 'triangle';
        sub.frequency.setValueAtTime(115, now);
        sub.frequency.exponentialRampToValueAtTime(34, now + 0.48);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.36, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        sub.connect(g);
        g.connect(dest);
        sub.start(now);
        sub.stop(now + 0.52);
      } else {
        // Solar Overhand: bright metallic blast harmonic
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(310, now);
        osc.frequency.exponentialRampToValueAtTime(92, now + 0.36);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1400, now);
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.24, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(bp);
        bp.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + 0.4);
      }
    });
  }

  public playBossSurge(): void {
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      [65.41, 98.0, 130.81].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(f * 0.9, now);
        osc.frequency.exponentialRampToValueAtTime(f * 1.45, now + 0.55);
        osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 1.35);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(420, now);
        lp.frequency.exponentialRampToValueAtTime(1600, now + 0.55);
        lp.frequency.exponentialRampToValueAtTime(200, now + 1.35);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.18 / (idx * 0.5 + 1), now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
        osc.connect(lp);
        lp.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 1.45);
      });
    });
  }

  public playPackStrike(
    pack: GamePackId,
    variant: HitVariant,
    combo = 1,
    pan = 0,
  ): void {
    this.playHit(variant, combo, pan);
    if (pack === 'hand_combat') return;

    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const dest = this.routeOutput(ctx, out, pan);

      if (pack === 'sword_duel') {
        // Crisp metallic katana ring & air cut
        [1046.5, 1760, 2793.8].forEach((f, idx) => {
          const osc = ctx.createOscillator();
          osc.type = idx === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(f * (variant === 'heavy' ? 0.88 : 1.02), now);
          osc.frequency.exponentialRampToValueAtTime(f * 0.94, now + 0.24);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime((variant === 'heavy' ? 0.14 : 0.095) / (idx + 1), now + 0.006);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
          osc.connect(g);
          g.connect(dest);
          osc.start(now);
          osc.stop(now + 0.28);
        });
      } else if (pack === 'wrestling_brawl') {
        // Heavy mat slam thump & crowd bass impact
        const sub = ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(variant === 'heavy' ? 86 : 104, now);
        sub.frequency.exponentialRampToValueAtTime(28, now + 0.26);
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(variant === 'heavy' ? 0.36 : 0.24, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        sub.connect(sg);
        sg.connect(dest);
        sub.start(now);
        sub.stop(now + 0.3);
      } else if (pack === 'sorcery_clash') {
        // Crystalline arcane resonance burst
        [523.25, 783.99, 1174.66].forEach((f, idx) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + idx * 0.015);
          osc.frequency.exponentialRampToValueAtTime(f * 1.18, now + 0.22);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.085 / (idx * 0.4 + 1), now + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
          osc.connect(g);
          g.connect(dest);
          osc.start(now + idx * 0.015);
          osc.stop(now + 0.27);
        });
      }
    });
  }

  public playCustomAbility(): void {
    this.playSpecial();
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      [440, 659.25, 880, 1318.5].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        const start = now + idx * 0.032;
        osc.frequency.setValueAtTime(f, start);
        osc.frequency.exponentialRampToValueAtTime(f * 1.06, start + 0.35);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.11, start + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.38);
        osc.connect(g);
        g.connect(out);
        osc.start(start);
        osc.stop(start + 0.4);
      });
    });
  }

  public playKo(): void {
    this.playGong(false);
    this.withAudio((ctx, out) => {
      const now = ctx.currentTime;
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(150, now);
      sub.frequency.exponentialRampToValueAtTime(30, now + 0.52);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
      sub.connect(g);
      g.connect(out);
      sub.start(now);
      sub.stop(now + 0.6);
    });
  }

  public dispose(): void {
    this.bladeController?.abort();
    this.bladeController = null;
    this.bladeBuffers.clear();
    if (this.ambiancePulseTimer !== null) {
      window.clearInterval(this.ambiancePulseTimer);
      this.ambiancePulseTimer = null;
    }
    if (this.ambianceNodes) {
      try {
        this.ambianceNodes.droneOscA.stop();
        this.ambianceNodes.droneOscB.stop();
        this.ambianceNodes.windSrc.stop();
        this.ambianceNodes.lfo.stop();
      } catch {
        // Ignore already stopped oscillators
      }
      this.ambianceNodes = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.ambianceGain = null;
      this.compressor = null;
      this.noiseBuffer = null;
      this.driveCurve = null;
      this.heavyDriveCurve = null;
    }
  }
}
