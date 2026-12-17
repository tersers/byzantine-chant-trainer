/**
 * Reference audio: a held note on request and an optional ison drone on Ni, sung by a real singer:
 * the recorded scale (./notes.ts), each note moved to the exact pitch the trainer asks for by
 * Signalsmith Stretch (./stretch.ts), which keeps the voice sounding like the same person at any
 * pitch. The ison drone is the singer's Ni, looped seamlessly. If the stretcher can't load, PSOLA
 * (./psola.ts) does the shifting instead.
 */
import meta from './notes.json';
import { noteForDegree, noteSource, parseWav16, type VoiceMeta } from './notes';
import { renderLoop, renderTone, type LoopOptions, type NoteSource, type ToneOptions } from './psola';

/** Whatever does the pitch shifting: Signalsmith Stretch, or PSOLA as a fallback. */
interface Shifter {
  renderTone(src: NoteSource, opts: ToneOptions): Float32Array;
  renderLoop(src: NoteSource, opts: LoopOptions): Float32Array;
}

const PSOLA: Shifter = { renderTone, renderLoop };

async function loadShifter(): Promise<Shifter> {
  try {
    const { Stretcher } = await import('./stretch');
    return await Stretcher.load();
  } catch (err) {
    console.warn('Signalsmith Stretch did not load; using PSOLA', err);
    return PSOLA;
  }
}

const NOTE_URLS = import.meta.glob<string>('./notes/*.wav', { query: '?url', import: 'default', eager: true });

/** Level of a reference tone, and of the drone (lower, so it supports rather than covers). */
const TONE_RMS = 0.3;
const DRONE_RMS = 0.2;
/** The drone's level while a tone sounds over it (about −9 dB). */
const DRONE_DUCK = 0.35;
/** Time between asking for a note and hearing it, so the start can be scheduled cleanly. */
const TONE_LEAD = 0.05;
/** Length of the ison loop, in seconds (rounded to whole cycles). */
const LOOP_SECONDS = 12;
/** Rendered tones kept for reuse (a melody only uses a handful of pitches). */
const CACHE_SIZE = 24;

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class ReferenceAudio {
  private readonly notes: Promise<NoteSource[]>;
  private readonly shifter: Promise<Shifter>;
  private readonly out: AudioNode;
  private readonly droneDuck: GainNode;
  private readonly tones = new Map<string, AudioBuffer>();
  private loop: { hz: number; buffer: AudioBuffer } | null = null;
  private tone: Playing | null = null;
  private drone: Playing | null = null;
  private droneHz: number | null = null;
  private droneRunning = false;

  constructor(private ctx: AudioContext | OfflineAudioContext) {
    // Everything goes through a limiter so a tone over the drone can't clip.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 4;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    this.out = limiter;
    this.droneDuck = ctx.createGain();
    this.droneDuck.connect(limiter);
    this.notes = this.load();
    this.notes.catch((err) => console.error('Could not load the recorded voice', err));
    this.shifter = loadShifter();
  }

  /** The notes and the shifter, once both are ready. */
  private ready(): Promise<[NoteSource[], Shifter]> {
    return Promise.all([this.notes, this.shifter]);
  }

  private async load(): Promise<NoteSource[]> {
    const { notes } = meta as unknown as VoiceMeta;
    return Promise.all(
      notes.map(async (n) => {
        const url = NOTE_URLS[`./notes/${n.file}`];
        if (!url) throw new Error(`Missing recording ${n.file}`);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${n.file}: HTTP ${res.status}`);
        const { data, sampleRate } = parseWav16(await res.arrayBuffer());
        return noteSource(n, data, sampleRate);
      }),
    );
  }

  private buffer(data: Float32Array, sampleRate: number): AudioBuffer {
    const b = this.ctx.createBuffer(1, data.length, sampleRate);
    b.getChannelData(0).set(data);
    return b;
  }

  private toneBuffer([notes, shifter]: [NoteSource[], Shifter], hz: number, seconds: number, degree: number): AudioBuffer {
    const key = `${degree}:${hz.toFixed(2)}:${seconds}`;
    let b = this.tones.get(key);
    if (!b) {
      const src = notes[noteForDegree(degree)];
      b = this.buffer(shifter.renderTone(src, { hz, seconds, rms: TONE_RMS }), src.sampleRate);
      if (this.tones.size >= CACHE_SIZE) this.tones.delete(this.tones.keys().next().value!);
      this.tones.set(key, b);
    }
    return b;
  }

  private loopBuffer([notes, shifter]: [NoteSource[], Shifter], hz: number): AudioBuffer {
    if (this.loop?.hz !== hz) {
      const src = notes[0];
      this.loop = { hz, buffer: this.buffer(shifter.renderLoop(src, { hz, seconds: LOOP_SECONDS, rms: DRONE_RMS }), src.sampleRate) };
    }
    return this.loop.buffer;
  }

  private fadeOut(p: Playing, at: number, time: number): void {
    p.gain.gain.cancelScheduledValues(at);
    p.gain.gain.setValueAtTime(p.gain.gain.value, at);
    p.gain.gain.setTargetAtTime(0, at, time);
    p.source.stop(at + time * 8);
  }

  /**
   * Sing scale degree `degree` (0 = Ni) at `hz`, using the singer's recording of that note's name.
   * Returns how long scoring should stay paused (lead-in, tone and a 200 ms tail), because the
   * microphone hears the speakers when echo cancellation is off.
   */
  playTone(hz: number, seconds = 1.2, degree = 0): number {
    this.resume();
    void this.ready().then((voice) => {
      const buffer = this.toneBuffer(voice, hz, seconds, degree);
      const now = this.ctx.currentTime;
      const t = now + TONE_LEAD;
      if (this.tone) this.fadeOut(this.tone, now, 0.015);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      const gain = this.ctx.createGain();
      source.connect(gain).connect(this.out);
      source.start(t);
      this.tone = { source, gain };
      source.onended = () => {
        if (this.tone?.source === source) this.tone = null;
        source.disconnect();
        gain.disconnect();
      };
      // The drone steps back while the tone sounds, so the note asked for stands out.
      const d = this.droneDuck.gain;
      d.cancelScheduledValues(now);
      d.setValueAtTime(d.value, now);
      d.linearRampToValueAtTime(DRONE_DUCK, t);
      d.setValueAtTime(DRONE_DUCK, t + seconds - 0.1);
      d.linearRampToValueAtTime(1, t + seconds + 0.4);
    });
    return (TONE_LEAD + seconds) * 1000 + 200;
  }

  get droneOn(): boolean {
    return this.droneRunning;
  }

  /** Hold the ison on Ni, fading in over a second as singers do; a new Ni crossfades. */
  startDrone(hz: number): void {
    this.resume();
    this.droneHz = hz;
    this.droneRunning = true;
    void this.ready().then((voice) => {
      if (!this.droneRunning || this.droneHz !== hz) return;
      const now = this.ctx.currentTime;
      const old = this.drone;
      if (old && old.source.buffer === this.loop?.buffer && this.loop?.hz === hz) return;
      const source = this.ctx.createBufferSource();
      source.buffer = this.loopBuffer(voice, hz);
      source.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + (old ? 0.3 : 1.2));
      source.connect(gain).connect(this.droneDuck);
      source.start(now);
      if (old) this.fadeOut(old, now, 0.1);
      this.drone = { source, gain };
    });
  }

  stopDrone(): void {
    if (!this.droneRunning) return;
    this.droneRunning = false;
    if (this.drone) this.fadeOut(this.drone, this.ctx.currentTime, 0.08);
    this.drone = null;
  }

  /** Temporarily silence the drone (tab hidden) and bring it back later. */
  muteDrone(muted: boolean): void {
    if (muted) this.stopDrone();
    else if (this.droneHz !== null && !this.droneRunning) this.startDrone(this.droneHz);
  }

  forgetDrone(): void {
    this.stopDrone();
    this.droneHz = null;
  }

  private resume(): void {
    if (typeof AudioContext !== 'undefined' && this.ctx instanceof AudioContext && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }
}
