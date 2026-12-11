import { MicError } from '../pitch';
import { esc } from './dom';

export function micErrorMessage(e: unknown): string {
  if (e instanceof MicError) {
    return {
      denied:
        'Microphone access is blocked. Click the microphone or lock icon in your browser’s address bar, allow the microphone for this site, then try again.',
      'no-device': 'No microphone was found. Plug one in or check your system sound settings, then try again.',
      busy: 'The microphone is busy or could not start. Close other apps that use it (video calls, recorders) and try again.',
      unsupported: 'This browser can’t use the microphone. Try a current version of Chrome, Edge, Firefox or Safari.',
      insecure: 'The microphone only works on a secure (https://) page or on localhost.',
      other: `Could not open the microphone: ${e.message}`,
    }[e.kind];
  }
  return `Something went wrong: ${(e as Error)?.message ?? String(e)}`;
}

export function showError(root: ParentNode, e: unknown): void {
  const box = root.querySelector('#error');
  if (box) box.innerHTML = `<div class="error"><strong>Microphone problem.</strong> ${esc(micErrorMessage(e))}</div>`;
}
