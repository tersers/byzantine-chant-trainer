# Ison's engine

This folder is the DSP core of **Ison**, a drone choir synth by Akashic Trance Machines:
<https://github.com/Akashic-Trance-Machines/Ison> (web version: <https://akashic-trance-machines.github.io/Ison/>).

- `core/` is Ison's `core/` folder from commit `7eafe9e02bfd41f6110bd67e8706f09f24d3540d` (Ison 1.2,
  7 December 2026), **unmodified**.
- `LICENSE` is Ison's licence, the Mozilla Public License 2.0, which covers these files and
  `src/ison/ison.wasm` and `src/ison/worklet.js` built from or adapted from them.
- `../../src/ison/ison.wasm` is Ison's own WebAssembly build of this core (`webapp/ison.wasm` from the
  same commit), compiled with the flags in `build.sh`.
- `build.sh` rebuilds it from `core/` with those flags. It needs Emscripten (`brew install emscripten`).

To update Ison: replace `core/` with the new version's, run `./build.sh`, then `pnpm test` (the tests
render the engine and check its pitch) and listen.
