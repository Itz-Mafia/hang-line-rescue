/// <reference types="vite/client" />
import './style.css';
import { GameEngine } from './game/GameEngine';
import { Hud } from './ui/Hud';

function renderFallback(root: HTMLElement, title: string, detail: string): void {
  root.innerHTML = '';
  const overlay = document.createElement('div');
  overlay.className = 'overlay center';

  const card = document.createElement('div');
  card.className = 'modal-card webgl-fallback';

  const badge = document.createElement('div');
  badge.className = 'fallback-badge';
  badge.textContent = '3D RENDERER UNAVAILABLE';

  const heading = document.createElement('h2');
  heading.textContent = title;

  const message = document.createElement('p');
  message.className = 'fallback-text';
  message.textContent = detail;

  const actions = document.createElement('div');
  actions.className = 'modal-actions';

  const retryBtn = document.createElement('button');
  retryBtn.className = 'primary-btn';
  retryBtn.type = 'button';
  retryBtn.textContent = 'RELOAD';
  retryBtn.addEventListener('click', () => window.location.reload());

  actions.appendChild(retryBtn);
  card.append(badge, heading, message, actions);
  overlay.appendChild(card);
  root.appendChild(overlay);
}

const canvasEl = document.getElementById('game-canvas');
const hudRootEl = document.getElementById('hud-root');

if (!(canvasEl instanceof HTMLCanvasElement) || !(hudRootEl instanceof HTMLElement)) {
  const target = hudRootEl instanceof HTMLElement ? hudRootEl : document.body;
  renderFallback(
    target,
    'Mount Error',
    'Required game container elements could not be found. Please reload the page.',
  );
} else {
  let engine: GameEngine | null = null;

  const hud = new Hud(hudRootEl, {
    onStart: (mode, stageIdx) => engine?.startGame(mode, stageIdx),
    onSelectStage: (idx) => engine?.selectStage(idx),
    onPause: () => engine?.pause(),
    onResume: () => engine?.resume(),
    onRestart: () => engine?.restart(),
    onTitle: () => engine?.returnToTitle(),
    onToggleMute: () => engine?.toggleMute(),
  });

  try {
    engine = new GameEngine(canvasEl, (snapshot) => hud.update(snapshot));
  } catch (err) {
    const reason =
      err instanceof Error && err.message
        ? err.message
        : 'WebGL could not be initialized on this device or browser.';
    console.error('[Hang Line Rescue] Failed to initialize 3D engine:', err);
    renderFallback(
      hudRootEl,
      'WebGL Required',
      `Enable hardware acceleration or switch to a WebGL-capable browser to play. (${reason})`,
    );
  }

  import.meta.hot?.dispose(() => {
    engine?.dispose();
    engine = null;
  });
}
