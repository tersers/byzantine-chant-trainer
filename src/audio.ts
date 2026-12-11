/** Reference tones: a short "give me the note" tone and an optional ison drone on Ni. */
export class ReferenceAudio {
  private drone: { oscs: OscillatorNode[]; gain: GainNode } | null = null;
  private droneHz: number | null = null;

  constructor(private ctx: AudioContext) {}

  /**
   * Play a soft tone at `hz`. Returns how long scoring should stay paused (tone plus a
   * 200 ms tail), because the microphone hears the speakers when echo cancellation is off.
   */
  playTone(hz: number, seconds = 0.9): number {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const t = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.22, t + 0.02);
    gain.gain.setValueAtTime(0.22, t + seconds - 0.02);
    gain.gain.linearRampToValueAtTime(0, t + seconds);
    gain.connect(this.ctx.destination);
    for (const [type, level] of [
      ['triangle', 0.6],
      ['sine', 0.4],
    ] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      const g = this.ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(gain);
      osc.start(t);
      osc.stop(t + seconds + 0.05);
    }
    return seconds * 1000 + 200;
  }

  get droneOn(): boolean {
    return this.drone !== null;
  }

  /** Start a quiet, warm drone on Ni, like the isokratema held under a melody. */
  startDrone(hz: number): void {
    this.stopDrone();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 900;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.07, this.ctx.currentTime + 0.4);
    lowpass.connect(gain).connect(this.ctx.destination);
    const oscs = (['triangle', 'sine'] as const).map((type) => {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      osc.connect(lowpass);
      osc.start();
      return osc;
    });
    this.drone = { oscs, gain };
    this.droneHz = hz;
  }

  stopDrone(): void {
    if (!this.drone) return;
    const { oscs, gain } = this.drone;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    oscs.forEach((o) => o.stop(this.ctx.currentTime + 0.5));
    this.drone = null;
  }

  /** Temporarily silence the drone (tab hidden) and bring it back later. */
  muteDrone(muted: boolean): void {
    if (muted) this.stopDrone();
    else if (this.droneHz !== null && !this.drone) this.startDrone(this.droneHz);
  }

  forgetDrone(): void {
    this.stopDrone();
    this.droneHz = null;
  }
}
