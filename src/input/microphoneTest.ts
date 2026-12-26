import { requestMicrophone } from './microphoneDevice.ts';
import { browserMediaAccessIssue } from './mediaAccess.ts';
import { microphoneFailureMessage } from '../voiceChat.ts';

export type MicrophoneTestState = {
  status: 'off' | 'requesting' | 'testing' | 'error';
  level: number;
  message: string;
};

export function microphoneRms(samples: Uint8Array<ArrayBuffer>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) {
    const value = (sample - 128) / 128;
    sum += value * value;
  }
  return Math.sqrt(sum / samples.length);
}

/** AudioContext.resume can remain pending when browser autoplay is suspended. */
export async function waitForAudioResume(resumed: Promise<boolean>, signal: AbortSignal, timeoutMs = 5000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void = () => {};
  const interrupted = new Promise<boolean>(resolve => {
    cancel = () => resolve(false);
    timer = setTimeout(cancel, timeoutMs);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    return await Promise.race([resumed, interrupted]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

/** Local-only preview. No audio is played, stored or sent to a server. */
export class MicrophoneTest {
  private generation = 0;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private frame: number | null = null;
  private timer: number | null = null;
  private controller: AbortController | null = null;

  constructor(private readonly onState: (state: MicrophoneTestState) => void) {}

  public async start(deviceId: string): Promise<void> {
    this.stop();
    const generation = ++this.generation;
    const controller = this.controller = new AbortController();
    this.onState({ status: 'requesting', level: 0, message: 'Requesting microphone permission…' });
    try {
      const issue = browserMediaAccessIssue('microphone');
      if (issue) throw new Error(issue);
      if (typeof AudioContext === 'undefined') throw new Error('Microphone testing requires browser audio processing support.');
      // Resume within the user gesture, before awaiting the permission prompt.
      const context = this.context = new AudioContext();
      const resumed = context.resume().then(() => true, () => false);
      const stream = await requestMicrophone(deviceId, 30_000, controller.signal);
      if (generation !== this.generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error('No microphone audio track was found.');
      if (!(await waitForAudioResume(resumed, controller.signal))) {
        throw new Error('Audio processing could not start. Check browser audio permissions and retry.');
      }
      if (generation !== this.generation) return;
      track.addEventListener('ended', () => {
        if (generation !== this.generation) return;
        this.stop();
        this.onState({ status: 'error', level: 0, message: 'Microphone disconnected. Select a device and retry.' });
      }, { once: true });
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let lastUpdate = -Infinity;
      const sample = (time: number) => {
        if (generation !== this.generation) return;
        if (time - lastUpdate >= 100) {
          analyser.getByteTimeDomainData(samples);
          const level = Math.min(1, microphoneRms(samples) * 4);
          this.onState({ status: 'testing', level, message: 'Speak to check the input level. Audio stays on this device.' });
          lastUpdate = time;
        }
        this.frame = requestAnimationFrame(sample);
      };
      this.onState({ status: 'testing', level: 0, message: 'Speak to check the input level. Audio stays on this device.' });
      this.frame = requestAnimationFrame(sample);
      this.timer = window.setTimeout(() => {
        if (generation === this.generation) this.stop();
      }, 15_000);
    } catch (error) {
      if (generation !== this.generation) return;
      this.stop();
      this.onState({ status: 'error', level: 0, message: microphoneFailureMessage(error) });
    }
  }

  public stop(): void {
    this.generation++;
    this.controller?.abort();
    this.controller = null;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.frame = this.timer = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    if (this.context) void this.context.close().catch(() => undefined);
    this.context = null;
    this.onState({ status: 'off', level: 0, message: 'Microphone test stopped.' });
  }
}
