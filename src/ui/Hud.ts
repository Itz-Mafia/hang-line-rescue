import {
  STAGES,
  type DeathCategory,
  type GameMode,
  type HudSnapshot,
} from '../game/types';

export interface HudCallbacks {
  onStart: (mode: GameMode, stageIdx: number) => void;
  onSelectStage: (idx: number) => void;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onToggleMute: () => void;
}

const HELICOPTER_SVG = `
  <svg class="heli-svg" viewBox="0 0 28 20" width="22" height="16" aria-hidden="true" focusable="false">
    <path d="M5 3.5h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <path d="M14 3.5v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <path d="M18.5 10.5H25l2-2.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none" />
    <rect x="6" y="6.5" width="13" height="7" rx="3.5" fill="currentColor" />
    <path d="M9.5 8.5h4.5a2 2 0 0 1 0 3H9.5z" fill="#bfe7ff" />
    <path d="M7.5 16.5h10.5M9.5 13.5v3M16 13.5v3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
  </svg>
`;

const PAUSE_SVG = `
  <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false">
    <rect x="4" y="3.5" width="4" height="13" rx="1.2" fill="currentColor" />
    <rect x="12" y="3.5" width="4" height="13" rx="1.2" fill="currentColor" />
  </svg>
`;

const HEART_SHIELD_SVG = `
  <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" focusable="false">
    <path d="M10 17.2S3 12.9 3 7.7A3.9 3.9 0 0 1 10 5.3a3.9 3.9 0 0 1 7 2.4c0 5.2-7 9.5-7 9.5z" fill="currentColor" />
  </svg>
`;

const DEATH_META: Record<Exclude<DeathCategory, null>, { label: string; cls: string; icon: string }> = {
  fall: {
    label: 'FATAL FALL',
    cls: 'cat-fall',
    icon: `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 2v9m0 0-3.5-3.5M8 11l3.5-3.5M3 13.5h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  },
  boulder: {
    label: 'BOULDER IMPACT',
    cls: 'cat-boulder',
    icon: `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 11.5 5 5l4.5-2L13 6.5l-.5 5L8 13.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" fill="none"/></svg>`,
  },
  goat: {
    label: 'GOAT KNOCKBACK',
    cls: 'cat-goat',
    icon: `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 5.5C3.5 3.5 5 2 6.8 2c1.2 0 2.1.7 2.5 1.8m3.2 1.7c0-2-1.5-3.5-3.3-3.5M4 13.5l1.5-4.5h5l1.5 4.5M5.5 9 4 7m6.5 2L12 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  },
  bounds: {
    label: 'OFF RIDGE',
    cls: 'cat-bounds',
    icon: `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 2.2 14 13H2zM8 6.5v3.2M8 11.4v.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  },
};

export class Hud {
  private root: HTMLElement;
  private cb: HudCallbacks;

  private currentStageIndex = 0;
  private lastMuted: boolean | null = null;
  private lastStageIdx = -1;
  private lastBanner: string | null = null;
  private lastBoundsWarning: string | null = null;
  private lastMaxHp = -1;
  private lastHp = -1;
  private lastEndSignature = '';

  private titleOverlay: HTMLElement;
  private pauseOverlay: HTMLElement;
  private endOverlay: HTMLElement;
  private playHud: HTMLElement;

  private dangerVignette: HTMLElement;
  private boundsBanner: HTMLElement;
  private altBadge: HTMLElement;
  private scoreBadge: HTMLElement;
  private rescueBadge: HTMLElement;
  private comboBadge: HTMLElement;
  private hpBar: HTMLElement;
  private hpPips: HTMLElement[] = [];
  private pauseBtn: HTMLButtonElement;
  private muteBtn: HTMLButtonElement;

  private boostFill: HTMLElement;
  private boostPill: HTMLElement;
  private telemetryPill: HTMLElement;
  private speedValue: HTMLElement;
  private tensionState: HTMLElement;
  private tensionFill: HTMLElement;

  private progressFill: HTMLElement;
  private progressWrap: HTMLElement;
  private progressAltLabel: HTMLElement;
  private bannerEl: HTMLElement;

  private markersLayer: HTMLElement;
  private warningsLayer: HTMLElement;
  private calloutsLayer: HTMLElement;
  private markerNodes = new Map<number, HTMLElement>();
  private warningNodes = new Map<number, HTMLElement>();
  private calloutNodes = new Map<number, HTMLElement>();

  private endTitle: HTMLElement;
  private endReason: HTMLElement;
  private endStats: HTMLElement;
  private nextBtn: HTMLButtonElement;
  private stageBtns: NodeListOf<HTMLButtonElement>;

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.root = root;
    this.cb = cb;
    this.root.innerHTML = this.template();

    this.titleOverlay = this.q('#title-overlay');
    this.pauseOverlay = this.q('#pause-overlay');
    this.endOverlay = this.q('#end-overlay');
    this.playHud = this.q('#play-hud');

    this.dangerVignette = this.q('#danger-vignette');
    this.boundsBanner = this.q('#bounds-banner');
    this.altBadge = this.q('#alt-badge');
    this.scoreBadge = this.q('#score-badge');
    this.rescueBadge = this.q('#rescue-badge');
    this.comboBadge = this.q('#combo-badge');
    this.hpBar = this.q('#hp-bar');
    this.pauseBtn = this.q('#pause-btn') as HTMLButtonElement;
    this.muteBtn = this.q('#mute-btn') as HTMLButtonElement;

    this.boostFill = this.q('#boost-fill');
    this.boostPill = this.q('#boost-pill');
    this.telemetryPill = this.q('#telemetry-pill');
    this.speedValue = this.q('#speed-value');
    this.tensionState = this.q('#tension-state');
    this.tensionFill = this.q('#tension-fill');

    this.progressFill = this.q('#progress-fill');
    this.progressWrap = this.q('#progress-wrap');
    this.progressAltLabel = this.q('#progress-alt');
    this.bannerEl = this.q('#banner');

    this.markersLayer = this.q('#markers-layer');
    this.warningsLayer = this.q('#warnings-layer');
    this.calloutsLayer = this.q('#callouts-layer');

    this.endTitle = this.q('#end-title');
    this.endReason = this.q('#end-reason');
    this.endStats = this.q('#end-stats');
    this.nextBtn = this.q('#next-stage-btn') as HTMLButtonElement;
    this.stageBtns = this.root.querySelectorAll('[data-stage]');

    this.bind();
  }

  public update(s: HudSnapshot): void {
    this.currentStageIndex = s.stageIndex;

    this.titleOverlay.classList.toggle('hidden', s.phase !== 'title');
    this.pauseOverlay.classList.toggle('hidden', s.phase !== 'paused');
    this.endOverlay.classList.toggle('hidden', s.phase !== 'victory' && s.phase !== 'gameover');
    this.playHud.classList.toggle('hidden', s.phase !== 'playing');

    if (this.lastMuted !== s.muted) {
      this.lastMuted = s.muted;
      this.muteBtn.textContent = s.muted ? 'SOUND OFF' : 'SOUND ON';
      this.muteBtn.setAttribute('aria-pressed', s.muted ? 'true' : 'false');
    }

    if (this.lastStageIdx !== s.stageIndex) {
      this.lastStageIdx = s.stageIndex;
      this.stageBtns.forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.stage) === s.stageIndex);
      });
    }

    if (s.phase === 'victory' || s.phase === 'gameover') {
      const won = s.phase === 'victory';
      const sig = `${s.phase}|${s.stageIndex}|${s.stageName}|${s.deathCategory ?? ''}|${s.deathReason}|${s.score}|${s.bestScore}|${s.altitude}|${s.rescued}|${s.totalSurvivors}|${s.maxSpeed.toFixed(1)}`;
      if (sig !== this.lastEndSignature) {
        this.lastEndSignature = sig;
        this.endTitle.textContent = won ? 'SUMMIT CLEARED!' : 'RESCUE FAILED';
        this.endTitle.className = won ? 'end-title won' : 'end-title lost';
        this.renderEndReason(won, s.stageName, s.deathReason, s.deathCategory);
        this.nextBtn.classList.toggle(
          'hidden',
          !won || s.mode !== 'stage' || s.stageIndex >= STAGES.length - 1,
        );
        this.endStats.innerHTML = `
          <div class="stat"><span>SCORE</span><strong>${s.score}</strong></div>
          <div class="stat"><span>BEST</span><strong>${s.bestScore}</strong></div>
          <div class="stat"><span>MAX ALTITUDE</span><strong>${s.altitude}m</strong></div>
          <div class="stat"><span>RESCUED</span><strong>${s.rescued}${s.totalSurvivors > 0 ? '/' + s.totalSurvivors : ''}</strong></div>
          <div class="stat stat-wide"><span>MAX SPEED</span><strong>${s.maxSpeed.toFixed(1)} m/s</strong></div>
        `;
      }
    } else {
      this.lastEndSignature = '';
    }

    if (s.phase !== 'playing') {
      this.dangerVignette.style.setProperty('--danger-alpha', '0');
      this.dangerVignette.classList.remove('edge-amber', 'danger-crimson');
      this.boundsBanner.classList.add('hidden');
      this.lastBoundsWarning = null;
      return;
    }

    const curAlt = Math.max(0, Math.round(s.currentAltitude));
    this.altBadge.textContent = `${curAlt}m`;
    this.scoreBadge.textContent = `${s.score}`;
    this.rescueBadge.textContent =
      s.mode === 'stage' ? `SAVED ${s.rescued}/${s.totalSurvivors}` : `SAVED ${s.rescued}`;

    if (s.combo > 1) {
      this.comboBadge.textContent = `${s.combo}x COMBO`;
      this.comboBadge.classList.remove('hidden');
    } else {
      this.comboBadge.classList.add('hidden');
    }

    this.updateHpBar(s.hp, s.maxHp);

    // Boost meter
    const boostPct = Math.round(Math.max(0, Math.min(1, s.boostCharge)) * 100);
    this.boostFill.style.width = `${boostPct}%`;
    this.boostPill.classList.toggle('ready', s.boostCharge >= 0.99);

    // Speed & rope tension telemetry
    const speed = Math.max(0, s.speed);
    this.speedValue.textContent = `${speed.toFixed(1)}`;
    this.telemetryPill.classList.toggle('speed-fast', speed >= 13 && speed < 20);
    this.telemetryPill.classList.toggle('speed-danger', speed >= 20);

    const tension = Math.max(0, Math.min(1, s.ropeTension));
    const hooked = s.isHooked;
    this.telemetryPill.classList.toggle('unhooked', !hooked);
    this.telemetryPill.classList.toggle('taut', hooked && tension >= 0.35 && tension < 0.78);
    this.telemetryPill.classList.toggle('strain', hooked && tension >= 0.78);
    this.tensionFill.style.width = hooked ? `${Math.round(tension * 100)}%` : '0%';
    this.tensionState.textContent = !hooked
      ? 'UNHOOKED'
      : tension >= 0.78
        ? 'STRAIN'
        : tension >= 0.35
          ? 'TAUT'
          : 'SLACK';

    // Summit progress rail tracks live altitude so drops are immediately visible
    if (s.summitHeight > 0) {
      this.progressWrap.classList.remove('hidden');
      const pct = Math.max(0, Math.min(100, (s.currentAltitude / s.summitHeight) * 100));
      this.progressFill.style.height = `${pct.toFixed(1)}%`;
      this.progressAltLabel.textContent = `${curAlt}m`;
    } else {
      this.progressWrap.classList.add('hidden');
    }

    // Screen-edge danger vignette
    const clampedDanger = Math.max(0, Math.min(1, s.dangerLevel));
    const vignetteAlpha = s.dangerEdge
      ? Math.max(0.28, clampedDanger * 0.72)
      : clampedDanger * 0.78;
    this.dangerVignette.style.setProperty('--danger-alpha', vignetteAlpha.toFixed(3));
    this.dangerVignette.classList.toggle('edge-amber', s.dangerEdge && clampedDanger < 0.65);
    this.dangerVignette.classList.toggle('danger-crimson', clampedDanger >= 0.65 || (clampedDanger > 0.15 && !s.dangerEdge));

    // Bounds / Freefall warning banner
    if (s.boundsWarning !== this.lastBoundsWarning) {
      this.lastBoundsWarning = s.boundsWarning;
      if (s.boundsWarning) {
        this.boundsBanner.textContent = s.boundsWarning;
        this.boundsBanner.classList.remove('hidden');
      } else {
        this.boundsBanner.classList.add('hidden');
      }
    }
    if (s.boundsWarning) {
      this.boundsBanner.classList.toggle('is-edge', s.dangerEdge);
    }

    // Center banner
    if (s.banner !== this.lastBanner) {
      this.lastBanner = s.banner;
      if (s.banner) {
        this.bannerEl.textContent = s.banner;
        this.bannerEl.classList.remove('hidden');
      } else {
        this.bannerEl.classList.add('hidden');
      }
    }

    // Diffed overlay layers (no innerHTML thrashing so CSS animations run smoothly)
    this.syncMarkers(s.survivorMarkers);
    this.syncWarnings(s.boulderWarnings);
    this.syncCallouts(s.callouts);
  }

  private updateHpBar(hp: number, maxHp: number): void {
    if (maxHp <= 0) {
      this.hpBar.classList.add('hidden');
      return;
    }
    this.hpBar.classList.remove('hidden');

    if (maxHp !== this.lastMaxHp) {
      this.lastMaxHp = maxHp;
      this.lastHp = -1;
      this.hpBar.innerHTML = '';
      this.hpPips = [];
      for (let i = 0; i < maxHp; i++) {
        const pip = document.createElement('span');
        pip.className = 'hp-pip';
        pip.innerHTML = HEART_SHIELD_SVG;
        this.hpBar.appendChild(pip);
        this.hpPips.push(pip);
      }
    }

    const clampedHp = Math.max(0, Math.min(maxHp, Math.round(hp)));
    if (clampedHp !== this.lastHp) {
      this.lastHp = clampedHp;
      this.hpPips.forEach((pip, i) => {
        pip.classList.toggle('lost', i >= clampedHp);
      });
      this.hpBar.classList.toggle('critical', clampedHp === 1);
      this.hpBar.setAttribute('aria-label', `Health: ${clampedHp} of ${maxHp}`);
    }
  }

  private renderEndReason(
    won: boolean,
    stageName: string,
    deathReason: string,
    category: DeathCategory,
  ): void {
    this.endReason.innerHTML = '';
    if (won) {
      this.endReason.className = 'end-reason-badge cat-victory';
      this.endReason.textContent = stageName;
      return;
    }

    const meta = category ? DEATH_META[category] : null;
    this.endReason.className = `end-reason-badge ${meta ? meta.cls : 'cat-fall'}`;
    if (meta) {
      const iconWrap = document.createElement('span');
      iconWrap.className = 'reason-icon';
      iconWrap.innerHTML = meta.icon;
      const tag = document.createElement('strong');
      tag.textContent = meta.label;
      this.endReason.append(iconWrap, tag);
      if (deathReason) {
        const sep = document.createElement('span');
        sep.className = 'reason-sep';
        sep.textContent = '·';
        const detail = document.createElement('span');
        detail.className = 'reason-detail';
        detail.textContent = deathReason;
        this.endReason.append(sep, detail);
      }
    } else {
      this.endReason.textContent = deathReason || 'MISSION ABORTED';
    }
  }

  private syncMarkers(markers: HudSnapshot['survivorMarkers']): void {
    const activeIds = new Set<number>();
    for (const m of markers) {
      activeIds.add(m.id);
      let el = this.markerNodes.get(m.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'help-tag';
        this.markersLayer.appendChild(el);
        this.markerNodes.set(m.id, el);
      }
      el.style.left = `${(m.screenX * 100).toFixed(2)}%`;
      el.style.top = `${(m.screenY * 100).toFixed(2)}%`;
      if (el.textContent !== m.label) el.textContent = m.label;
    }
    for (const [id, el] of this.markerNodes) {
      if (!activeIds.has(id)) {
        el.remove();
        this.markerNodes.delete(id);
      }
    }
  }

  private syncWarnings(warnings: HudSnapshot['boulderWarnings']): void {
    const activeIds = new Set<number>();
    for (const w of warnings) {
      activeIds.add(w.id);
      let el = this.warningNodes.get(w.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'rock-warn';
        el.textContent = '▼ !';
        this.warningsLayer.appendChild(el);
        this.warningNodes.set(w.id, el);
      }
      el.style.left = `${(w.screenX * 100).toFixed(2)}%`;
    }
    for (const [id, el] of this.warningNodes) {
      if (!activeIds.has(id)) {
        el.remove();
        this.warningNodes.delete(id);
      }
    }
  }

  private syncCallouts(callouts: HudSnapshot['callouts']): void {
    const activeIds = new Set<number>();
    for (const c of callouts) {
      activeIds.add(c.id);
      let el = this.calloutNodes.get(c.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'callout';
        this.calloutsLayer.appendChild(el);
        this.calloutNodes.set(c.id, el);
      }
      const op = Math.max(0, 1 - c.age / Math.max(0.01, c.duration)).toFixed(2);
      el.style.left = `${(c.screenX * 100).toFixed(2)}%`;
      el.style.top = `${(c.screenY * 100).toFixed(2)}%`;
      el.style.color = c.color;
      el.style.opacity = op;
      if (el.textContent !== c.text) el.textContent = c.text;
    }
    for (const [id, el] of this.calloutNodes) {
      if (!activeIds.has(id)) {
        el.remove();
        this.calloutNodes.delete(id);
      }
    }
  }

  private bind(): void {
    this.q('#play-stage-btn').addEventListener('click', () => {
      this.cb.onStart('stage', this.currentStageIndex);
    });
    this.q('#play-endless-btn').addEventListener('click', () => this.cb.onStart('endless', 0));
    this.stageBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onSelectStage(Number(btn.dataset.stage)));
    });
    this.pauseBtn.addEventListener('click', () => this.cb.onPause());
    this.q('#resume-btn').addEventListener('click', () => this.cb.onResume());
    this.q('#pause-restart-btn').addEventListener('click', () => this.cb.onRestart());
    this.q('#pause-title-btn').addEventListener('click', () => this.cb.onTitle());
    this.q('#end-retry-btn').addEventListener('click', () => this.cb.onRestart());
    this.q('#end-title-btn').addEventListener('click', () => this.cb.onTitle());
    this.nextBtn.addEventListener('click', () => {
      const next = Math.min(STAGES.length - 1, this.currentStageIndex + 1);
      this.cb.onStart('stage', next);
    });
    this.muteBtn.addEventListener('click', () => this.cb.onToggleMute());
  }

  private q(sel: string): HTMLElement {
    return this.root.querySelector(sel) as HTMLElement;
  }

  private template(): string {
    const stagesHtml = STAGES.map(
      (st, i) => `
        <button type="button" class="stage-btn ${i === 0 ? 'active' : ''}" data-stage="${i}">
          <strong>${st.name}</strong>
          <span>${st.subtitle}</span>
        </button>
      `,
    ).join('');

    return `
      <div id="danger-vignette" aria-hidden="true"></div>

      <div id="play-hud" class="hidden">
        <div id="markers-layer"></div>
        <div id="warnings-layer"></div>
        <div id="callouts-layer"></div>

        <div class="top-bar">
          <div class="hud-group hud-left">
            <div class="badge alt" id="alt-badge">0m</div>
            <div class="badge hp-bar" id="hp-bar" role="status" aria-label="Health"></div>
            <div class="badge" id="rescue-badge">SAVED 0/3</div>
            <div class="badge combo hidden" id="combo-badge">2x COMBO</div>
          </div>
          <div class="hud-group hud-right">
            <div class="badge score" id="score-badge">0</div>
            <button type="button" id="mute-btn" class="badge btn">SOUND ON</button>
            <button type="button" id="pause-btn" class="badge btn icon-btn" aria-label="Pause game" title="Pause (P / Esc)">${PAUSE_SVG}</button>
          </div>
        </div>

        <div id="bounds-banner" class="bounds-banner hidden" role="alert"></div>

        <div id="progress-wrap" class="progress-rail" aria-hidden="true">
          <div class="progress-icon">${HELICOPTER_SVG}</div>
          <div class="progress-track"><div id="progress-fill"></div></div>
          <div class="progress-alt" id="progress-alt">0m</div>
        </div>

        <div id="banner" class="banner hidden"></div>

        <div class="bottom-bar">
          <div class="bottom-left">
            <div id="telemetry-pill" class="telemetry-pill unhooked">
              <div class="tele-metric speed-metric">
                <span class="tele-label">SPD</span>
                <strong id="speed-value">0.0</strong>
                <span class="tele-unit">m/s</span>
              </div>
              <div class="tele-divider" aria-hidden="true"></div>
              <div class="tele-metric tension-metric">
                <span class="tele-label" id="tension-state">UNHOOKED</span>
                <div class="tension-track"><div id="tension-fill"></div></div>
              </div>
            </div>
            <div id="boost-pill" class="boost-pill ready">
              <span>BOOST</span>
              <div class="boost-track"><div id="boost-fill"></div></div>
              <kbd>SPACE</kbd>
            </div>
          </div>
          <div class="hint-pill">
            <span class="hint-desktop">CLICK/HOLD GRAPPLE · A/D SWING · W/S REEL/DEPTH · Q/E ORBIT · SPACE BOOST · P/ESC PAUSE · R RETRY</span>
            <span class="hint-mobile">HOLD GRAPPLE · A/D SWING · W/S REEL · SPACE BOOST</span>
          </div>
        </div>
      </div>

      <div id="title-overlay" class="overlay">
        <div class="title-card">
          <div class="eyebrow">ALPINE GRAPPLE RESCUE</div>
          <h1>HANG <span>LINE</span></h1>
          <p class="subtitle">
            Fire your grappling hook into snow patches, manage 3D rope tension and air drag, dodge boulders and goats, and rescue stranded climbers!
          </p>
          <div class="stage-list">${stagesHtml}</div>
          <div class="cta-row">
            <button type="button" id="play-stage-btn" class="primary-btn">CLIMB PEAK</button>
            <button type="button" id="play-endless-btn" class="secondary-btn">ENDLESS</button>
          </div>
          <div class="controls-row">
            <span><kbd>Click/Hold</kbd> Grapple</span>
            <span><kbd>A/D</kbd> Swing</span>
            <span><kbd>W/S</kbd> Reel/Depth</span>
            <span><kbd>Q/E</kbd> Orbit</span>
            <span><kbd>Space</kbd> Boost</span>
            <span><kbd>P/Esc</kbd> Pause</span>
            <span><kbd>R</kbd> Retry</span>
          </div>
        </div>
      </div>

      <div id="pause-overlay" class="overlay center hidden">
        <div class="modal-card">
          <h2>PAUSED</h2>
          <div class="modal-actions">
            <button type="button" id="resume-btn" class="primary-btn">RESUME</button>
            <button type="button" id="pause-restart-btn" class="secondary-btn">RETRY</button>
            <button type="button" id="pause-title-btn" class="secondary-btn">MENU</button>
          </div>
        </div>
      </div>

      <div id="end-overlay" class="overlay center hidden">
        <div class="modal-card">
          <h2 id="end-title" class="end-title">SUMMIT CLEARED!</h2>
          <div id="end-reason" class="end-reason-badge"></div>
          <div id="end-stats" class="stats-grid"></div>
          <div class="modal-actions">
            <button type="button" id="next-stage-btn" class="primary-btn hidden">NEXT PEAK</button>
            <button type="button" id="end-retry-btn" class="primary-btn">RETRY</button>
            <button type="button" id="end-title-btn" class="secondary-btn">MENU</button>
          </div>
        </div>
      </div>
    `;
  }
}
