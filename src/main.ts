import './style.css';
import { App } from './app';
import { renderCalibrate } from './ui/calibrateView';
import { renderSummary } from './ui/summaryView';
import { renderTrainer } from './ui/trainerView';
import { renderWelcome } from './ui/welcomeView';

/** The simulated voice is available in dev, or in builds made with VITE_ENABLE_SIM=1. */
const SIM_ALLOWED = import.meta.env.DEV || import.meta.env.VITE_ENABLE_SIM === '1';

const app = new App(document.querySelector<HTMLDivElement>('#app')!, new URLSearchParams(location.search), SIM_ALLOWED);
app.register('welcome', renderWelcome);
app.register('calibrate', renderCalibrate);
app.register('train', renderTrainer);
app.register('summary', renderSummary);
app.go({ name: 'welcome' });
