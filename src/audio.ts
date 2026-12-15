/**
 * Reference audio: a held note on request and an optional ison drone on Ni, in one of two voices.
 *
 * - "recorded" (default): a real singer's recorded scale, moved to the exact pitch (src/voice/).
 * - "choir": Ison's synthesised choir (src/ison/), the earlier voice.
 *
 * Each voice is only loaded once it's chosen.
 */
import { ChoirAudio } from './ison/choir';
import type { VoiceKind } from './settings';
import { RecordedAudio } from './voice/recorded';

/** What every reference voice can do. */
export interface VoiceEngine {
  /**
   * Sing scale degree `degree` (0 = Ni) at `hz` for `seconds`. Returns how long scoring should stay
   * paused, in ms, because the microphone hears the speakers when echo cancellation is off.
   */
  playTone(hz: number, seconds?: number, degree?: number): number;
  readonly droneOn: boolean;
  startDrone(hz: number): void;
  stopDrone(): void;
  /** Temporarily silence the drone (tab hidden) and bring it back later. */
  muteDrone(muted: boolean): void;
  forgetDrone(): void;
}

export class ReferenceAudio implements VoiceEngine {
  private readonly engines = new Map<VoiceKind, VoiceEngine>();
  private current: VoiceEngine;
  private kind: VoiceKind;

  constructor(
    private ctx: AudioContext | OfflineAudioContext,
    kind: VoiceKind,
  ) {
    this.kind = kind;
    this.current = this.engine(kind);
  }

  private engine(kind: VoiceKind): VoiceEngine {
    let e = this.engines.get(kind);
    if (!e) {
      e = kind === 'choir' ? new ChoirAudio(this.ctx) : new RecordedAudio(this.ctx);
      this.engines.set(kind, e);
    }
    return e;
  }

  get voice(): VoiceKind {
    return this.kind;
  }

  /** Switch voice; a running drone carries on in the new one. */
  setVoice(kind: VoiceKind, droneHz: number | null = null): void {
    if (kind === this.kind) return;
    const wasOn = this.current.droneOn;
    this.current.forgetDrone();
    this.kind = kind;
    this.current = this.engine(kind);
    if (wasOn && droneHz !== null) this.current.startDrone(droneHz);
  }

  playTone(hz: number, seconds = 1.2, degree = 0): number {
    return this.current.playTone(hz, seconds, degree);
  }

  get droneOn(): boolean {
    return this.current.droneOn;
  }

  startDrone(hz: number): void {
    this.current.startDrone(hz);
  }

  stopDrone(): void {
    this.current.stopDrone();
  }

  muteDrone(muted: boolean): void {
    this.current.muteDrone(muted);
  }

  forgetDrone(): void {
    this.current.forgetDrone();
  }
}
