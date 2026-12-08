// Procedural sound engine: every effect is synthesised with the Web Audio API,
// so the game ships with no audio assets and no licensing cost.
export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfxBus!: GainNode;
  ambBus!: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  volumes = { master: 0.8, sfx: 0.75, amb: 0.55 };
  private lastFootstep = 0;

  init() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volumes.master;
    this.master.connect(this.ctx.destination);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.volumes.sfx;
    this.sfxBus.connect(this.master);

    this.ambBus = this.ctx.createGain();
    this.ambBus.gain.value = this.volumes.amb;
    this.ambBus.connect(this.master);

    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.startAmbience();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolumes(v: { master: number; sfx: number; amb: number }) {
    this.volumes = v;
    if (!this.ctx) return;
    this.master.gain.value = v.master;
    this.sfxBus.gain.value = v.sfx;
    this.ambBus.gain.value = v.amb;
  }

  private noise(dur: number, gain: number, filterType: BiquadFilterType, freq: number, q = 1, sweepTo?: number) {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, this.ctx.currentTime);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), this.ctx.currentTime + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    src.connect(filter).connect(g).connect(this.sfxBus);
    src.start();
    src.stop(this.ctx.currentTime + dur + 0.02);
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, sweepTo?: number, delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (sweepTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private startAmbience() {
    if (!this.ctx || !this.noiseBuf) return;
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuf;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 420;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.05;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.ambBus);
    windSrc.start();

    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuf;
    rainSrc.loop = true;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1500;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(hp).connect(this.rainGain).connect(this.ambBus);
    rainSrc.start();
  }

  /** Continuous ambience follows weather and time of day. */
  setAmbience(opts: { rain: number; wind: number }) {
    if (!this.ctx || !this.windGain || !this.rainGain || !this.windFilter) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.02 + opts.wind * 0.09, now, 0.6);
    this.windFilter.frequency.setTargetAtTime(280 + opts.wind * 520, now, 0.8);
    this.rainGain.gain.setTargetAtTime(0.02 + opts.rain * 0.24, now, 0.8);
  }

  footstep(sprinting = false) {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this.lastFootstep < (sprinting ? 240 : 380)) return;
    this.lastFootstep = now;
    this.noise(0.1, 0.16, 'bandpass', 320 + Math.random() * 380, 1.4, 180);
    this.tone(70 + Math.random() * 20, 0.07, 'sine', 0.05);
  }

  play(name: string, distance = 0) {
    if (!this.ctx) return;
    const atten = 1 / (1 + distance * 0.09);
    if (atten < 0.12) return;
    switch (name) {
      case 'swing':
        this.noise(0.18, 0.22 * atten, 'bandpass', 1200, 1.2, 300);
        break;
      case 'hit':
        this.noise(0.12, 0.3 * atten, 'lowpass', 900, 1, 200);
        this.tone(120, 0.12, 'square', 0.08 * atten, 60);
        break;
      case 'rifle':
        this.noise(0.25, 0.5 * atten, 'lowpass', 3800, 0.8, 300);
        this.tone(90, 0.18, 'square', 0.14 * atten, 40);
        break;
      case 'bow':
        this.noise(0.16, 0.18 * atten, 'highpass', 1800, 1, 600);
        this.tone(420, 0.14, 'triangle', 0.07 * atten, 180);
        break;
      case 'empty':
        this.tone(900, 0.03, 'square', 0.06);
        break;
      case 'reload':
        this.noise(0.06, 0.12, 'bandpass', 1600, 2);
        setTimeout(() => this.noise(0.07, 0.12, 'bandpass', 900, 2), 220);
        break;
      case 'gather':
        this.noise(0.16, 0.2 * atten, 'bandpass', 700, 1.2, 400);
        break;
      case 'build':
        this.noise(0.22, 0.26 * atten, 'lowpass', 700, 1, 180);
        this.tone(110, 0.16, 'sine', 0.07 * atten, 60);
        break;
      case 'craft':
        this.noise(0.06, 0.14, 'bandpass', 2200, 3);
        setTimeout(() => this.noise(0.06, 0.14, 'bandpass', 1700, 3), 110);
        setTimeout(() => this.noise(0.08, 0.16, 'bandpass', 1200, 3), 230);
        break;
      case 'damage':
        this.tone(90, 0.22, 'sawtooth', 0.12, 50);
        this.noise(0.18, 0.2, 'lowpass', 500, 1, 120);
        break;
      case 'death':
        this.tone(160, 0.9, 'sawtooth', 0.12, 55);
        break;
      case 'eat':
        this.noise(0.08, 0.1, 'bandpass', 900, 2);
        setTimeout(() => this.noise(0.09, 0.09, 'bandpass', 700, 2), 140);
        break;
      case 'drink':
        this.tone(300, 0.12, 'sine', 0.06, 500);
        this.noise(0.16, 0.06, 'lowpass', 900);
        break;
      case 'heal':
        this.tone(660, 0.22, 'sine', 0.08, 880);
        setTimeout(() => this.tone(880, 0.28, 'sine', 0.07), 120);
        break;
      case 'thunder':
        this.noise(1.6, 0.42, 'lowpass', 260, 0.7, 60);
        this.tone(46, 1.4, 'sine', 0.14, 30);
        break;
      case 'water':
        this.noise(0.3, 0.1, 'bandpass', 800, 0.8, 500);
        break;
      case 'wolf':
        this.tone(560, 0.5, 'sine', 0.1 * atten, 780);
        setTimeout(() => this.tone(780, 0.6, 'sine', 0.08 * atten, 420), 320);
        break;
      case 'zombie':
        this.tone(110, 0.55, 'sawtooth', 0.08 * atten, 80);
        this.noise(0.4, 0.06 * atten, 'lowpass', 500);
        break;
      case 'bear':
        this.tone(70, 0.6, 'sawtooth', 0.14 * atten, 45);
        this.noise(0.5, 0.14 * atten, 'lowpass', 400);
        break;
      case 'equip':
        this.noise(0.06, 0.1, 'bandpass', 1800, 2);
        break;
      case 'broken':
        this.noise(0.3, 0.2, 'lowpass', 700, 1, 120);
        break;
      case 'box':
        this.noise(0.12, 0.14, 'bandpass', 600, 2);
        break;
      case 'enemy_hit':
        this.noise(0.1, 0.16 * atten, 'bandpass', 800, 1.5, 300);
        break;
      case 'kill':
        this.tone(180, 0.25, 'square', 0.06 * atten, 90);
        break;
      default:
        break;
    }
  }
}

export const audio = new AudioEngine();
