/**
 * Reference audio, sung by Ison's choir engine (vendor/ison, by Akashic Trance Machines, MPL-2.0;
 * https://github.com/Akashic-Trance-Machines/Ison). Ison is a drone synth made for the Byzantine ison:
 * a small choir of singers, each with its own vibrato, pitch drift and breathing, through vowel
 * formants, chorus and reverb. Its C engine runs here as WebAssembly in an AudioWorklet.
 *
 * Two engines run side by side, so a reference tone at any (microtonal) pitch can sound over the
 * drone on Ni. Each sleeps, silent and costing nothing, while it isn't needed.
 */
import isonWasmUrl from './ison/ison.wasm?url';
import workletUrl from './ison/worklet.js?url';
import { DP_COUNT, DRONE_SETTINGS, MONKS_PRESET, NUM_LFOS, TONE_SETTINGS, pitchParams, type ParamSet } from './ison/voice';

/** Level of a reference tone, and of the drone (kept lower so it supports rather than covers). */
const TONE_LEVEL = 1;
const DRONE_LEVEL = 0.35;
/** The RMS level the tone engine evens every note out to. */
const TONE_RMS = 0.2;
/** Singers per note (Ison's default). */
const LAYERS = 6;
/**
 * Time between asking for a new note and letting it be heard: the choir moves to the new note within
 * Ison's shortest glide (50 ms) and the level control settles.
 */
const TONE_LEAD = 0.12;

interface Engine {
  node: AudioWorkletNode;
  gate: GainNode;
}

/** Reference tones: a held note on request and an optional ison drone on Ni. */
export class ReferenceAudio {
  private droneHz: number | null = null;
  private droneRunning = false;
  private toneSleep = 0;
  private droneSleep = 0;
  private engines: Promise<{ tone: Engine; drone: Engine }>;
  /** Everything goes through a limiter so a tone over the drone can't clip. */
  private readonly out: AudioNode;

  constructor(private ctx: AudioContext | OfflineAudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 4;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    this.out = limiter;
    this.engines = this.load();
    this.engines.catch((err) => console.error('Could not start the reference voice', err));
  }

  private async load(): Promise<{ tone: Engine; drone: Engine }> {
    const [bytes] = await Promise.all([
      fetch(isonWasmUrl).then((r) => {
        if (!r.ok) throw new Error(`ison.wasm: HTTP ${r.status}`);
        return r.arrayBuffer();
      }),
      this.ctx.audioWorklet.addModule(workletUrl),
    ]);
    const make = (params: ParamSet, level: number): Engine => {
      const node = new AudioWorkletNode(this.ctx, 'ison-voice', {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: { bytes, preset: MONKS_PRESET, paramCount: DP_COUNT, lfoCount: NUM_LFOS, params, layers: LAYERS, level },
      });
      const gate = this.ctx.createGain();
      gate.gain.value = 0;
      node.connect(gate).connect(this.out);
      return { node, gate };
    };
    return { tone: make(TONE_SETTINGS, TONE_RMS), drone: make(DRONE_SETTINGS, 0) };
  }

  /**
   * Sing a held note at `hz`. Returns how long scoring should stay paused (lead-in, tone and a 200 ms
   * tail), because the microphone hears the speakers when echo cancellation is off.
   */
  playTone(hz: number, seconds = 1.2): number {
    this.resume();
    void this.engines.then(({ tone }) => {
      const t = this.ctx.currentTime + TONE_LEAD;
      clearTimeout(this.toneSleep);
      // A fresh start for every tone: no tail of the last note under this one.
      tone.node.port.postMessage({ reset: true, params: pitchParams(hz), awake: true });
      const g = tone.gate.gain;
      g.cancelScheduledValues(this.ctx.currentTime);
      g.setValueAtTime(g.value, this.ctx.currentTime);
      g.linearRampToValueAtTime(0, t - 0.02);
      g.linearRampToValueAtTime(TONE_LEVEL, t + 0.08);
      g.setValueAtTime(TONE_LEVEL, t + seconds - 0.25);
      g.linearRampToValueAtTime(0, t + seconds);
      this.toneSleep = window.setTimeout(() => tone.node.port.postMessage({ awake: false }), (TONE_LEAD + seconds + 0.3) * 1000);
    });
    return (TONE_LEAD + seconds) * 1000 + 200;
  }

  get droneOn(): boolean {
    return this.droneRunning;
  }

  /** Hold the ison on Ni with Ison's monks, fading in over a second as singers do. */
  startDrone(hz: number): void {
    this.resume();
    const wasRunning = this.droneRunning;
    this.droneHz = hz;
    this.droneRunning = true;
    void this.engines.then(({ drone }) => {
      if (!this.droneRunning || this.droneHz !== hz) return;
      clearTimeout(this.droneSleep);
      // From silence, start the singers afresh; while singing, they glide to the new note.
      drone.node.port.postMessage({ reset: !wasRunning, params: pitchParams(hz), awake: true });
      const t = this.ctx.currentTime;
      const g = drone.gate.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(DRONE_LEVEL, t + 1.2);
    });
  }

  stopDrone(): void {
    if (!this.droneRunning) return;
    this.droneRunning = false;
    void this.engines.then(({ drone }) => {
      if (this.droneRunning) return;
      const t = this.ctx.currentTime;
      const g = drone.gate.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.setTargetAtTime(0, t, 0.08);
      clearTimeout(this.droneSleep);
      this.droneSleep = window.setTimeout(() => drone.node.port.postMessage({ awake: false }), 600);
    });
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
