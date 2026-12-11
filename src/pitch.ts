import { PitchDetector } from 'pitchy';
import { median } from './calibrate';

export interface PitchFrame {
  /** Timestamp in ms (performance.now()). */
  t: number;
  /** Detected fundamental in Hz, or null when there is no clear, loud-enough pitch. */
  hz: number | null;
  clarity: number;
  /** Root-mean-square level of the input, 0–1. */
  rms: number;
}

export type MicErrorKind = 'denied' | 'no-device' | 'busy' | 'unsupported' | 'insecure' | 'other';

export class MicError extends Error {
  constructor(
    public kind: MicErrorKind,
    message: string,
  ) {
    super(message);
  }
}

const MIN_CLARITY = 0.85;
const MIN_RMS = 0.015;
const MIN_HZ = 65;
const MAX_HZ = 1100;
/** Pitch analysis rate: ~30 Hz is plenty for singing and spares CPU on 120 Hz displays. */
const ANALYSIS_INTERVAL_MS = 33;
/** Median smoothing window over recent voiced readings. */
const SMOOTHING_MS = 150;

/**
 * Analysis buffer length: 2048 samples is ~43 ms at 48 kHz, enough periods to resolve
 * a bass's low C (65 Hz). High-rate interfaces (88.2/96 kHz) need 4096 for the same span.
 */
export function bufferSizeFor(sampleRate: number): number {
  return sampleRate > 48000 ? 4096 : 2048;
}

/**
 * Wraps the Web Audio graph: a source (microphone, or a simulated voice for demos/tests)
 * → AnalyserNode → McLeod pitch detection on every animation frame.
 */
export class PitchTracker {
  readonly ctx: AudioContext;
  private analyser: AnalyserNode;
  private detector: PitchDetector<Float32Array<ArrayBuffer>>;
  private buffer: Float32Array<ArrayBuffer>;
  private stream: MediaStream | null = null;
  private source: AudioNode | null = null;
  private raf = 0;
  private lastAnalysis = 0;
  private recent: { t: number; hz: number }[] = [];
  private listeners = new Set<(f: PitchFrame) => void>();
  /** Simulated voice oscillator (only when created with `simulate`). */
  simVoice: SimulatedVoice | null = null;

  private constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = bufferSizeFor(ctx.sampleRate);
    this.buffer = new Float32Array(this.analyser.fftSize);
    this.detector = PitchDetector.forFloat32Array(this.analyser.fftSize);
    this.detector.minVolumeAbsolute = MIN_RMS / 2;
  }

  /** Must be called from a user gesture so the AudioContext may start (Safari/iOS). */
  static async create(ctx: AudioContext, simulate = false): Promise<PitchTracker> {
    const tracker = new PitchTracker(ctx);
    if (ctx.state === 'suspended') await ctx.resume();
    if (simulate) {
      tracker.simVoice = new SimulatedVoice(ctx);
      tracker.simVoice.output.connect(tracker.analyser);
      tracker.source = tracker.simVoice.output;
    } else {
      await tracker.openMic();
    }
    return tracker;
  }

  private async openMic(): Promise<void> {
    if (!window.isSecureContext) {
      throw new MicError('insecure', 'The microphone only works over HTTPS or on localhost.');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new MicError('unsupported', 'This browser cannot access the microphone.');
    }
    try {
      // Turn off voice processing: echo cancellation, noise suppression and auto gain smear pitch.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) {
      const name = (e as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new MicError('denied', 'Microphone access was blocked.');
      }
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        throw new MicError('no-device', 'No microphone was found.');
      }
      if (name === 'NotReadableError' || name === 'AbortError') {
        throw new MicError('busy', 'The microphone is in use by another app or could not be started.');
      }
      throw new MicError('other', (e as Error)?.message ?? 'Could not open the microphone.');
    }
    const src = this.ctx.createMediaStreamSource(this.stream);
    src.connect(this.analyser);
    this.source = src;
  }

  onFrame(fn: (f: PitchFrame) => void): () => void {
    this.listeners.add(fn);
    if (!this.raf) this.loop();
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Forget smoothing history, e.g. when the target note changes. */
  resetSmoothing(): void {
    this.recent = [];
  }

  private loop = (now: number = performance.now()): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (now - this.lastAnalysis < ANALYSIS_INTERVAL_MS - 2) return;
    this.lastAnalysis = now;
    this.analyser.getFloatTimeDomainData(this.buffer);
    let sum = 0;
    for (let i = 0; i < this.buffer.length; i++) sum += this.buffer[i] * this.buffer[i];
    const rms = Math.sqrt(sum / this.buffer.length);
    const [pitch, clarity] = this.detector.findPitch(this.buffer, this.ctx.sampleRate);
    const t = performance.now();
    let hz: number | null = null;
    if (rms >= MIN_RMS && clarity >= MIN_CLARITY && pitch >= MIN_HZ && pitch <= MAX_HZ) {
      // Median over the last ~150 ms of voiced readings tames single-frame glitches.
      this.recent.push({ t, hz: pitch });
      while (this.recent.length && this.recent[0].t < t - SMOOTHING_MS) this.recent.shift();
      hz = median(this.recent.map((r) => r.hz));
    } else {
      this.recent = [];
    }
    const frame: PitchFrame = { t, hz, clarity, rms };
    this.listeners.forEach((fn) => fn(frame));
  };

  /** Pause analysis (e.g. while the tab is hidden). */
  suspend(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  resume(): void {
    if (!this.raf && this.listeners.size) this.loop();
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.listeners.clear();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.simVoice?.stop();
  }
}

/**
 * A harmonic-rich oscillator standing in for a singer. Used with `?sim=1` (dev builds, or
 * builds with VITE_ENABLE_SIM=1) for demos and automated tests, so the real analyser and
 * pitch detector run without a microphone.
 */
export class SimulatedVoice {
  readonly output: GainNode;
  private osc: OscillatorNode;

  private muted = true;
  private hz = 147;

  constructor(private ctx: AudioContext) {
    this.osc = ctx.createOscillator();
    this.osc.type = 'sawtooth';
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1500;
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    this.osc.connect(lowpass).connect(this.output);
    this.osc.start();
  }

  /** Never routed to the speakers: it only feeds the analyser. */
  setFrequency(hz: number): void {
    this.hz = hz;
    this.osc.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.03);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.output.gain.setTargetAtTime(muted ? 0 : 0.3, this.ctx.currentTime, 0.02);
  }

  get state(): { hz: number; muted: boolean } {
    return { hz: this.hz, muted: this.muted };
  }

  stop(): void {
    this.osc.stop();
  }
}
