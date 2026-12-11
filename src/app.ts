import { ReferenceAudio } from './audio';
import { PitchTracker, type SimulatedVoice } from './pitch';
import { loadNi, loadSettings, saveNi, saveSettings, type Settings } from './settings';
import type { Trainer } from './trainer';

export type Screen =
  | { name: 'welcome' }
  | { name: 'calibrate' }
  | { name: 'train' }
  | { name: 'summary'; trainer: Trainer };

/** Shared state and services for all screens. */
export class App {
  settings: Settings = loadSettings();
  niHz: number | null = loadNi();
  /** Ni from before this visit to the Set-Ni screen, offered as "Use last Ni". */
  readonly simulate: boolean;
  readonly seed: number | null;
  private ctx: AudioContext | null = null;
  tracker: PitchTracker | null = null;
  ref: ReferenceAudio | null = null;
  /** Teardown functions for the current screen. */
  private cleanups: (() => void)[] = [];
  private renderers = new Map<Screen['name'], (app: App, screen: Screen) => void>();

  constructor(
    readonly root: HTMLElement,
    params: URLSearchParams,
    simAllowed: boolean,
  ) {
    this.simulate = simAllowed && params.get('sim') === '1';
    this.seed = params.has('seed') ? Number(params.get('seed')) : null;
  }

  register(name: Screen['name'], render: (app: App, screen: Screen) => void): void {
    this.renderers.set(name, render);
  }

  go(screen: Screen): void {
    this.teardown();
    this.renderers.get(screen.name)!(this, screen);
    this.root.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }

  onLeave(fn: () => void): void {
    this.cleanups.push(fn);
  }

  private teardown(): void {
    this.cleanups.splice(0).forEach((fn) => fn());
  }

  updateSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
  }

  setNi(hz: number): void {
    this.niHz = hz;
    saveNi(hz);
  }

  /** Create the AudioContext synchronously inside a user gesture (Safari/iOS), then open the input. */
  audioContext(): AudioContext {
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.ref ??= new ReferenceAudio(this.ctx);
    return this.ctx;
  }

  async ensureInput(): Promise<PitchTracker> {
    const ctx = this.audioContext();
    if (!this.tracker) {
      this.tracker = await PitchTracker.create(ctx, this.simulate);
      if (this.simulate) this.exposeSimulator();
    }
    return this.tracker;
  }

  get simVoice(): SimulatedVoice | null {
    return this.tracker?.simVoice ?? null;
  }

  private exposeSimulator(): void {
    const voice = () => this.tracker?.simVoice;
    (window as unknown as { __bctSim: unknown }).__bctSim = {
      setFrequency: (hz: number) => voice()?.setFrequency(hz),
      setMuted: (m: boolean) => voice()?.setMuted(m),
      state: () => voice()?.state,
    };
  }
}
