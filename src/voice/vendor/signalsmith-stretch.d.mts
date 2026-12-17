/** The parts of the Signalsmith Stretch WASM module (Emscripten) that ./stretch.ts uses. */
export interface StretchWasm {
  HEAP8: Int8Array;
  _main(): void;
  _presetDefault(channels: number, sampleRate: number): void;
  _inputLatency(): number;
  _outputLatency(): number;
  /** Allocates the input and output buffers; returns a byte pointer to them (inputs, then outputs). */
  _setBuffers(channels: number, length: number): number;
  _reset(): void;
  _setTransposeSemitones(semitones: number, tonalityLimit: number): void;
  _setFormantSemitones(semitones: number, compensate: boolean): void;
  _setFormantBase(baseFrequency: number): void;
  _seek(inputLength: number, rate: number): void;
  _process(inputLength: number, outputLength: number): void;
}

export const StretchModule: () => Promise<StretchWasm>;
