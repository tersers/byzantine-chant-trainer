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
  /**
   * True when the input has been digital silence (every sample exactly 0) for a while. A real
   * microphone always has some noise, so this means no audio is reaching the page at all.
   */
  silent: boolean;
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
/** Digital silence this long counts as a dead input, and triggers a reopen of the microphone. */
const DEAD_INPUT_MS = 2000;
/** How often a dead input is reopened before the tracker gives up and just reports it. */
const MAX_REOPENS = 3;
/** An AudioContext whose clock hasn't moved for this long, while "running", is stuck (iOS). */
const STUCK_CLOCK_MS = 1000;
/** How long to wait for `AudioContext.resume()`, which on iOS can stay pending forever. */
const RESUME_TIMEOUT_MS = 1500;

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
  /** Most recent analysis, for the `?debug=1` panel. */
  lastFrame: PitchFrame | null = null;
  /** Start of the current run of digital silence (ms), or null while there is signal. */
  private zeroSince: number | null = null;
  /** Like `zeroSince`, but not restarted by a reopen: how long the page has been deaf. */
  private silentSince: number | null = null;
  private clock = { time: -1, at: 0 };
  private reopening = false;
  /** Reopens since the input last carried signal. */
  private reopenTries = 0;
  private stopped = false;
  /** Counters shown in the `?debug=1` panel. */
  readonly stats = { reopens: 0, clockRestarts: 0, lastReopenError: '' };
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

  /**
   * Must be called from a user gesture so the AudioContext may start (Safari/iOS).
   *
   * The microphone is opened before waiting on the context: on iOS, `resume()` can stay pending
   * until capture starts (or forever), and opening the microphone switches the audio session to
   * play-and-record, which can suspend or interrupt a context that was already running. So the
   * context is resumed again once the microphone is live, with a time limit.
   */
  static async create(ctx: AudioContext, simulate = false): Promise<PitchTracker> {
    const tracker = new PitchTracker(ctx);
    void resumeContext(ctx);
    if (simulate) {
      tracker.simVoice = new SimulatedVoice(ctx);
      tracker.simVoice.output.connect(tracker.analyser);
      tracker.source = tracker.simVoice.output;
    } else {
      await tracker.openMic();
      document.addEventListener('visibilitychange', tracker.onVisibility);
    }
    await resumeContext(ctx, RESUME_TIMEOUT_MS);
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
    // iOS ends the track when Safari is backgrounded for a while or a phone call takes the mic.
    this.stream.getAudioTracks()[0]?.addEventListener('ended', () => {
      if (!document.hidden) void this.reopenMic();
    });
  }

  /** Close the current microphone stream and open a fresh one (iOS recovery). */
  private async reopenMic(): Promise<void> {
    if (this.reopening || this.stopped || this.simVoice) return;
    this.reopening = true;
    this.stats.reopens++;
    try {
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.source = null;
      this.stream = null;
      await this.openMic();
      // stop() may have run while the new stream was opening.
      if (this.stopped) (this.stream as MediaStream | null)?.getTracks().forEach((t) => t.stop());
      await resumeContext(this.ctx, RESUME_TIMEOUT_MS);
    } catch (e) {
      this.stats.lastReopenError = (e as Error)?.message ?? String(e);
    } finally {
      this.reopening = false;
    }
  }

  private onVisibility = (): void => {
    if (document.hidden || this.stopped) return;
    void resumeContext(this.ctx);
    const track = this.stream?.getAudioTracks()[0];
    if (!track || track.readyState === 'ended') void this.reopenMic();
  };

  /**
   * Watch for the ways iOS Safari leaves a page deaf without telling it: a context that says
   * "running" while its clock is frozen (after Safari loses focus), a context left suspended or
   * "interrupted" by an audio-session change, and a live track that delivers only zeros.
   */
  private checkHealth(now: number, digitalSilence: boolean): void {
    if (this.simVoice || document.hidden || this.reopening) return;
    const state = this.ctx.state as string;
    if (state !== 'running') {
      void resumeContext(this.ctx);
      this.clock = { time: -1, at: now };
    } else if (this.ctx.currentTime !== this.clock.time) {
      this.clock = { time: this.ctx.currentTime, at: now };
    } else if (now - this.clock.at > STUCK_CLOCK_MS) {
      this.clock.at = now;
      this.stats.clockRestarts++;
      void this.ctx
        .suspend()
        .then(() => this.ctx.resume())
        .catch(() => {});
    }
    if (!digitalSilence) {
      this.zeroSince = null;
      this.silentSince = null;
      this.reopenTries = 0;
      return;
    }
    this.zeroSince ??= now;
    this.silentSince ??= now;
    if (now - this.zeroSince > DEAD_INPUT_MS && state === 'running' && this.reopenTries < MAX_REOPENS) {
      this.zeroSince = now;
      this.reopenTries++;
      void this.reopenMic();
    }
  }

  /** What the `?debug=1` panel shows. */
  diagnostics(): [string, string][] {
    const track = this.stream?.getAudioTracks()[0];
    const settings = (track?.getSettings?.() ?? {}) as MediaTrackSettings & { latency?: number };
    const f = this.lastFrame;
    const session = (navigator as { audioSession?: { type?: string } }).audioSession;
    const rows: [string, string][] = [
      ['context', `${this.ctx.state} · ${this.ctx.sampleRate} Hz · t=${this.ctx.currentTime.toFixed(1)} s`],
      ['audio session', session?.type ?? 'n/a'],
      ['input', this.simVoice ? 'simulated voice' : track ? `${track.label || '(no label)'}` : 'none'],
      ['track', track ? `${track.readyState}${track.muted ? ' · muted' : ''}${track.enabled ? '' : ' · disabled'}` : '–'],
      [
        'track settings',
        track
          ? [
              settings.sampleRate && `${settings.sampleRate} Hz`,
              settings.channelCount && `${settings.channelCount} ch`,
              `ec ${settings.echoCancellation}`,
              `ns ${settings.noiseSuppression}`,
              `agc ${settings.autoGainControl}`,
            ]
              .filter(Boolean)
              .join(' · ')
          : '–',
      ],
      ['level', f ? (f.rms > 0 ? `${(20 * Math.log10(f.rms)).toFixed(1)} dBFS` : 'digital silence') : '–'],
      ['pitch', f ? `${f.hz ? f.hz.toFixed(1) + ' Hz' : '–'} · clarity ${f.clarity.toFixed(2)}` : '–'],
      ['recoveries', `mic reopened ${this.stats.reopens} · clock restarted ${this.stats.clockRestarts}`],
    ];
    if (this.stats.lastReopenError) rows.push(['reopen error', this.stats.lastReopenError]);
    return rows;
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
    this.checkHealth(now, sum === 0);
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
    const silent = this.silentSince !== null && now - this.silentSince > DEAD_INPUT_MS;
    const frame: PitchFrame = { t, hz, clarity, rms, silent };
    this.lastFrame = frame;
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
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.listeners.clear();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.simVoice?.stop();
  }
}

/**
 * Ask a context to run, and wait at most `timeoutMs` for it. iOS Safari can leave `resume()`
 * pending indefinitely, so callers must never block on it without a limit. Also handles
 * WebKit's non-standard "interrupted" state, which `resume()` clears.
 */
export async function resumeContext(ctx: BaseAudioContext, timeoutMs = 0): Promise<void> {
  const state = ctx.state as string;
  if (state === 'running' || state === 'closed' || !(ctx instanceof AudioContext)) return;
  const resumed = ctx.resume().catch(() => {});
  if (timeoutMs > 0) await Promise.race([resumed, new Promise((r) => setTimeout(r, timeoutMs))]);
}

/**
 * Tell Safari (17 and later) that this page plays and records audio, before the AudioContext
 * exists. Otherwise iOS starts the page in a playback session and switches to play-and-record
 * when the microphone opens, which can interrupt or silence a context that is already running.
 */
export function preferPlayAndRecord(): void {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (!session || session.type === 'play-and-record') return;
  try {
    session.type = 'play-and-record';
  } catch {
    // Read-only or unsupported value: nothing to do.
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
