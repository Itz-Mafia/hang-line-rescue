export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private paused = false;

  // Continuous ambient wind/drag loop nodes
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Continuous rope tension creak nodes
  private tensionOsc: OscillatorNode | null = null;
  private tensionFilter: BiquadFilterNode | null = null;
  private tensionGain: GainNode | null = null;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.48;
      this.masterGain.connect(this.ctx.destination);
      this.makeNoise();
      this.initLoops();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.48, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (paused) {
      if (this.windGain) {
        this.windGain.gain.setTargetAtTime(0, now, 0.08);
      }
      if (this.tensionGain) {
        this.tensionGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
  }

  public updateWind(speed: number, falling: boolean, active: boolean): void {
    if (!this.ctx || !this.windGain || !this.windFilter) return;
    const now = this.ctx.currentTime;
    if (!active || this.paused || this.muted || this.ctx.state !== 'running') {
      this.windGain.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    const clampedSpeed = Math.max(0, Math.min(speed, 32));
    const norm = Math.min(1, clampedSpeed / 26);
    const baseGain = 0.02 + norm * norm * (falling ? 0.24 : 0.15);
    const targetCutoff = falling
      ? 280 + norm * 1650
      : 220 + norm * 1150;
    const targetQ = falling ? 1.15 : 0.75;

    this.windGain.gain.setTargetAtTime(baseGain, now, 0.09);
    this.windFilter.frequency.setTargetAtTime(targetCutoff, now, 0.09);
    this.windFilter.Q.setTargetAtTime(targetQ, now, 0.09);
  }

  public updateRopeTension(tension: number, hooked: boolean): void {
    if (!this.ctx || !this.tensionGain || !this.tensionOsc || !this.tensionFilter) return;
    const now = this.ctx.currentTime;
    if (!hooked || this.paused || this.muted || this.ctx.state !== 'running') {
      this.tensionGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const t = Math.max(0, Math.min(1, tension));
    if (t < 0.35) {
      this.tensionGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const strain = (t - 0.35) / 0.65;
    const gain = strain * strain * 0.11;
    const freq = 95 + strain * 175;
    const cutoff = 320 + strain * 1200;

    this.tensionGain.gain.setTargetAtTime(gain, now, 0.06);
    this.tensionOsc.frequency.setTargetAtTime(freq, now, 0.06);
    this.tensionFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
  }

  public playHookLaunch(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.07);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.095);
    this.noise(0.06, 2600, 0.09, 'bandpass');
  }

  public playLatch(crumble: boolean): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = crumble ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(crumble ? 280 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(crumble ? 120 : 88, now + 0.11);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.13);
    this.noise(0.08, crumble ? 1900 : 850, 0.16, 'lowpass');
  }

  public playClink(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1420, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.08);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playRopeSnap(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.14);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.17);
    this.noise(0.11, 3100, 0.22, 'bandpass');
  }

  public playIceBreak(): void {
    if (!this.ok()) return;
    this.noise(0.24, 2400, 0.24, 'bandpass');
    const now = this.ctx!.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(600 + i * 240, now + i * 0.03);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.14 + i * 0.03);
      g.gain.setValueAtTime(0.1, now + i * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15 + i * 0.03);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.03);
      osc.stop(now + 0.16 + i * 0.03);
    }
  }

  public playRescue(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  public playBoost(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.18);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.23);
    this.noise(0.22, 1100, 0.18, 'highpass');
  }

  public playGoatBleat(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const lfo = this.ctx!.createOscillator();
    const lfoG = this.ctx!.createGain();
    const g = this.ctx!.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.linearRampToValueAtTime(290, now + 0.22);
    lfo.frequency.value = 26;
    lfoG.gain.value = 28;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.26);
    lfo.stop(now + 0.26);
  }

  public playGoatHeadbutt(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.14);
    g.gain.setValueAtTime(0.3, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.17);
    this.noise(0.09, 980, 0.22, 'bandpass');
    this.playGoatBleat();
  }

  public playBoulderHit(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const sub = this.ctx!.createOscillator();
    const subG = this.ctx!.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    subG.gain.setValueAtTime(0.42, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    sub.connect(subG);
    subG.connect(this.masterGain!);
    sub.start(now);
    sub.stop(now + 0.38);

    this.noise(0.28, 360, 0.3, 'lowpass');
    this.noise(0.14, 1450, 0.16, 'bandpass');
  }

  public playFatalFall(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    // Brief descending wind whistle into heavy impact
    const whistle = this.ctx!.createOscillator();
    const wG = this.ctx!.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(520, now);
    whistle.frequency.exponentialRampToValueAtTime(120, now + 0.28);
    wG.gain.setValueAtTime(0.1, now);
    wG.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    whistle.connect(wG);
    wG.connect(this.masterGain!);
    whistle.start(now);
    whistle.stop(now + 0.31);

    const thud = this.ctx!.createOscillator();
    const tG = this.ctx!.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(98, now + 0.04);
    thud.frequency.exponentialRampToValueAtTime(24, now + 0.42);
    tG.gain.setValueAtTime(0.45, now + 0.04);
    tG.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    thud.connect(tG);
    tG.connect(this.masterGain!);
    thud.start(now + 0.04);
    thud.stop(now + 0.47);
    this.noise(0.32, 320, 0.32, 'lowpass');
  }

  public playGameOver(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    // Descending minor fail sting (A4 -> F4 -> D4 -> A3)
    const notes = [440, 349.23, 293.66, 220];
    notes.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.14;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, t + 0.36);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }

  public playHit(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.22);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.25);
    this.noise(0.16, 480, 0.22, 'lowpass');
  }

  public playVictory(): void {
    if (!this.ok()) return;
    const now = this.ctx!.currentTime;
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.52);
    });
  }

  public dispose(): void {
    try {
      this.windSource?.stop();
    } catch {
      // Ignore if already stopped
    }
    try {
      this.tensionOsc?.stop();
    } catch {
      // Ignore if already stopped
    }
    this.windSource?.disconnect();
    this.windFilter?.disconnect();
    this.windGain?.disconnect();
    this.tensionOsc?.disconnect();
    this.tensionFilter?.disconnect();
    this.tensionGain?.disconnect();
    this.masterGain?.disconnect();

    this.windSource = null;
    this.windFilter = null;
    this.windGain = null;
    this.tensionOsc = null;
    this.tensionFilter = null;
    this.tensionGain = null;
    this.masterGain = null;
    this.noiseBuffer = null;

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private ok(): boolean {
    return Boolean(this.ctx && this.masterGain && !this.muted && this.ctx.state === 'running');
  }

  private initLoops(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // Continuous wind/drag loop
    const wSrc = this.ctx.createBufferSource();
    wSrc.buffer = this.noiseBuffer;
    wSrc.loop = true;
    const wFilter = this.ctx.createBiquadFilter();
    wFilter.type = 'bandpass';
    wFilter.frequency.value = 320;
    wFilter.Q.value = 0.75;
    const wGain = this.ctx.createGain();
    wGain.gain.value = 0;
    wSrc.connect(wFilter);
    wFilter.connect(wGain);
    wGain.connect(this.masterGain);
    wSrc.start();
    this.windSource = wSrc;
    this.windFilter = wFilter;
    this.windGain = wGain;

    // Continuous rope tension creak oscillator
    const tOsc = this.ctx.createOscillator();
    tOsc.type = 'sawtooth';
    tOsc.frequency.value = 110;
    const tFilter = this.ctx.createBiquadFilter();
    tFilter.type = 'bandpass';
    tFilter.frequency.value = 420;
    tFilter.Q.value = 4.2;
    const tGain = this.ctx.createGain();
    tGain.gain.value = 0;
    tOsc.connect(tFilter);
    tFilter.connect(tGain);
    tGain.connect(this.masterGain);
    tOsc.start();
    this.tensionOsc = tOsc;
    this.tensionFilter = tFilter;
    this.tensionGain = tGain;
  }

  private makeNoise(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  private noise(dur: number, cutoff: number, vol: number, type: BiquadFilterType): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(cutoff, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.3, dur + 0.02);
  }
}
