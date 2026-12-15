# Byzantine Chant Trainer

A browser tool for practising Byzantine chant intonation. You sing your **Ni**, then follow a line of
neumes up and down the diatonic scale while the app listens through your microphone and shows whether
each note is too high, too low or in tune.

This first version covers the three basic quantity neumes:

| Neume | Greek | Meaning |
| --- | --- | --- |
| Ison | Ίσον | Repeat the same note |
| Olígon | Ολίγον | Up one step |
| Apóstrophos | Απόστροφος | Down one step |

## Running it

Requires Node 22 or later and [pnpm](https://pnpm.io) (`corepack enable` picks up the version pinned in `package.json`).

```bash
pnpm install
pnpm dev           # http://localhost:5173/byzantine-chant/
pnpm test          # unit tests (Vitest)
pnpm lint          # ESLint
pnpm build         # type-check and build to dist/byzantine-chant/
```

The microphone only works on `https://` pages or on `localhost`.

## Hosting

The live site is **https://tasos.ca/byzantine-chant/**, served by Cloudflare.

- The app is built with the base path `/byzantine-chant/` into `dist/byzantine-chant/`.
- `wrangler.jsonc` defines a Cloudflare Worker, `byzantine-chant`, that serves `dist/` as static assets
  on the routes `tasos.ca/byzantine-chant` and `tasos.ca/byzantine-chant/*`. This is Cloudflare's
  successor to Pages. The rest of tasos.ca is a separate project and isn't affected.
- Cloudflare's Git integration (Workers Builds) is connected to this repository and deploys every push to
  `main`: build command `pnpm build`, deploy command `npx wrangler deploy`. The Worker's name in
  Cloudflare must stay `byzantine-chant` to match `wrangler.jsonc`.
- To deploy by hand: `pnpm build && npx wrangler deploy`.

Headphones are recommended if you use the Ison drone. Browser echo cancellation is switched off
(it distorts pitch), so the microphone would otherwise hear the drone.

### Simulated voice (for demos and testing)

In development, open `http://localhost:5173/byzantine-chant/?sim=1` to replace the microphone with a synthetic voice.
On-screen buttons sing the target, sharp, flat or silence, and `window.__bctSim.setFrequency(hz)` /
`setMuted(bool)` drive it from scripts. The same audio analysis code runs as with a real microphone.
Add `&seed=3` for a repeatable melody. Production builds ignore `?sim` unless built with
`VITE_ENABLE_SIM=1`.

## Reference voice

Two voices, chosen under Practice settings → Reference voice.

### Recorded singer (default)

Celeste Lingas sang the scale from Ni up to the upper Ni, one note name at a time. That
recording is cut into one sample per note (`src/voice/notes/*.wav`, 32 kHz mono), and each note is
moved to the exact pitch the trainer needs from the user's Ni, so the singer's own tuning doesn't
matter. Lower notes (Di, Ke, Zo below Ni) use the same names from the octave above.

- **Pitch shifting** is PSOLA (`src/voice/psola.ts`): the note is cut into grains, one per vocal-cord
  cycle, which are laid down closer together or further apart. The shape of the singer's mouth (the
  formants) stays put, so a note moved down an octave still sounds like a person rather than a slowed
  tape, and the note keeps its length. Half of the singer's own pitch movement (the scoop into a note,
  small wobbles) is kept, so it stays natural.
- **The ison** is the singer's Ni, looped: 12 seconds of grains taken from the held part of the note,
  each evened out to the same level and laid around a circle, so the loop's end runs straight into its
  start with no click and no crossfade.
- **Rebuilding the samples** from a new recording (needs ffmpeg):
  `node --experimental-strip-types scripts/build-voice.mjs recording.m4a`. It finds the eight notes,
  prints how far each step is from the 72-moria scale, trims and evens out each note, and writes the
  WAVs and `src/voice/notes.json` (each note's pitch and pitch marks).

### Synth choir (Ison)

**[Ison](https://github.com/Akashic-Trance-Machines/Ison)** is a drone choir synth by Akashic Trance
Machines, made for the Byzantine ison ([web version](https://akashic-trance-machines.github.io/Ison/)).
Its choir is a handful of singers per note, each with its own vibrato, pitch drift and breathing,
through vowel formants, chorus and reverb.

- `vendor/ison/` holds Ison's engine (C, unmodified, from commit `7eafe9e`) and its licence, the
  [Mozilla Public License 2.0](vendor/ison/LICENSE). See [vendor/ison/README.md](vendor/ison/README.md).
- `src/ison/ison.wasm` is that engine compiled to WebAssembly (Ison's own web build).
- `src/ison/worklet.js` (MPL-2.0, adapted from Ison's web app) runs it in an AudioWorklet.
- `src/ison/voice.ts` sets it up for the trainer: the "Monks in a Cave" preset with only the choir,
  no shimmer, and exact microtonal pitches (nearest semitone in the key, the rest in the tuning
  reference). Two engines run, one for the drone and one for the reference tones, each asleep when
  silent.

MPL-2.0 applies file by file: the Ison files keep their licence, and the rest of this project is
unaffected.

## Notation font

Neumes are drawn with the [Neanes](https://github.com/neanes/neanes) Byzantine music font
(`src/fonts/Neanes.woff2`), using its SBMuFL codepoints. Its licence has not been confirmed yet;
see [src/fonts/README.md](src/fonts/README.md).

## The music theory it uses

**Scale.** The diatonic scale follows the 1881 Patriarchal Music Committee, which divides the octave into
72 *moria* (1 morion ≈ 16.7 cents):

```
Ni –12– Pa –10– Vou –8– Ga –12– Di –12– Ke –10– Zo –8– Ni'
```

This is not equal temperament: Vou sits about 33 cents below a piano's E above C, and Zo about 33 cents
below B. Chrysanthos's older 68-moria scale (12-9-7-12-12-9-7) is in `src/scale.ts` as data but isn't
used yet. Lower-octave notes are written with a comma (Di, Ke, Zo,) and upper-octave notes with an
apostrophe (Ni' Pa').

**Neumes are relative.** Each neume says how to move from the previous note. An exercise starts with the
Ni *martyria* (the red sign that states the starting note, not sung) and an Ison on Ni.

**Grading** is against the theoretical intervals, as in introductory scale drills. Melodic attractions
(*elxeis*, such as a lowered Zo when the line doesn't rise to Ni') are out of scope for now.

## How it works

| File | Role |
| --- | --- |
| `src/scale.ts` | Moria tables, degree names, pitch maths |
| `src/neumes.ts` | Neume registry and SVG glyphs (drawn for this project) |
| `src/exercise.ts` | "Scale up and down" and random-melody generators |
| `src/pitch.ts` | Microphone, analyser and [pitchy](https://github.com/ianprime0509/pitchy) (McLeod pitch method) |
| `src/calibrate.ts` | Captures a steady Ni (1.3 s window, tolerant of vibrato and glitches) |
| `src/trainer.ts` | Pure state machine: in tune / high / low, hold-to-advance, per-note stats |
| `src/feedback.ts` | Smoothed five-band feedback ("A bit high", "Too low") and the gauge needle's easing |
| `src/audio.ts` | Reference tone and ison drone, in the chosen voice |
| `src/voice/` | The recorded singer: samples, pitch-mark analysis, PSOLA pitch shifting and the ison loop |
| `src/ison/` | The synth choir: Ison's engine (`vendor/ison/`) in an AudioWorklet |
| `src/ui/` | Screens: welcome, set Ni, trainer, summary |

A note is accepted after it has been held within the in-tune range for 0.8 s. The range is set in
moria under Practice settings (±½ to ±4, standard ±1½). Scoring pauses while the reference tone
plays, so the speaker can't pass a note for you.

Pitch feedback comes in two styles, switchable in settings or with the button under the display:
**Simple words** (the default) lights one of *Too high / A bit high / In tune / A bit low / Too low*,
and **Gauge** shows a needle against a moria scale. Both are eased so a wobbly voice doesn't make
them flicker; "a bit" ends at the in-tune range plus the same again (and never less than about 2 moria more).

**Tuning** (Practice settings) is Byzantine by default: the 72-moria diatonic scale, 12-10-8-12-12-10-8.
**Western** rounds each step to the nearest piano step, so 12 and 10 become a whole tone and 8 a
semitone: a major scale from Ni. Only Vou and Zo move (each 2 moria higher). Targets, reference notes,
the in-tune check and the scale ladder all follow the choice; the ladder labels steps "tone" and
"semitone" and marks with dashes where Vou and Zo sit in Byzantine tuning.
The welcome page shows both scales side by side, with the Western one labelled by the step it was
rounded from ("10 → tone"), and marks the one in use.

**Flat Zo going down** (Practice settings, off by default) sings Zo lower when the line comes down
from Ni and keeps going down, as in Ni' Zo Ke: Zo leans toward Ke. If the line stops on Zo or turns
back up to Ni, Zo keeps its normal pitch. A repeated Zo (Ison) is treated as one held note. A slider
sets how much lower, 2 to 6 moria (4 by default). It works in both tunings, and the target, the
"Play note" sound and the in-tune check all use the lowered Zo. The trainer shows a ♭ next to that
note in the notation and on the target line, and the scale ladder draws a red ♭ line where to sing
it, with Zo's normal rung dashed.

## Adding a neume

Add an entry to `NEUMES` in `src/neumes.ts` with its interval in diatonic steps and an SVG path in a
100 × 60 viewBox. Single-note neumes (Petasti +1, Kentimata +1, Elaphron −2, Ypsili +4, Chamili −4)
fit as they are. Multi-note neumes such as Hyporroe (two descending steps) will need `interval` to
become a list of steps.
