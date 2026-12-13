import type { App } from '../app';
import { esc } from './dom';

/**
 * `?debug=1`: a small panel with the audio context and microphone state, refreshed four times a
 * second, so a problem on a phone (where there is no console) can be read off a screenshot.
 */
export function showMicDebug(app: App): void {
  const panel = document.createElement('aside');
  panel.className = 'mic-debug';
  panel.setAttribute('aria-hidden', 'true');
  document.body.append(panel);
  const render = () => {
    const ctx = app.context;
    const rows: [string, string][] = app.tracker
      ? app.tracker.diagnostics()
      : [['context', ctx ? `${ctx.state} · ${ctx.sampleRate} Hz` : 'not created yet (tap Start)']];
    rows.push(['browser', navigator.userAgent]);
    panel.innerHTML = `<table>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
  };
  render();
  window.setInterval(render, 250);
}
