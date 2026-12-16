// The one Node API the tests use (to load the recorded notes), declared here rather than adding Node's types
// to the whole project, whose code runs in the browser.
declare module 'node:fs' {
  export function readFileSync(path: URL): Uint8Array<ArrayBuffer>;
}
