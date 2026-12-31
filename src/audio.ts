/** Engine, tyres and wind, all synthesised so there is nothing to download. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode; private engine!: OscillatorNode; private sub!: OscillatorNode;
  private tone!: BiquadFilterNode; private engineGain!: GainNode; private tyre!: GainNode; private wind!: GainNode;
  mode = (localStorage.getItem("sound") ?? "all") as "all" | "effects" | "off";
  private music!: GainNode; private noise!: AudioBuffer; private step = 0; private nextNote = 0;

  /** Browsers only allow sound after a click, so call this from one. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    const gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    this.master = gain(this.mode === "off" ? 0 : 0.5, ctx.destination);
    this.music = gain(this.mode === "all" ? 0.55 : 0, this.master);
    this.engineGain = gain(0, this.master);
    this.tone = ctx.createBiquadFilter(); this.tone.type = "lowpass"; this.tone.Q.value = 3; this.tone.connect(this.engineGain);
    this.engine = ctx.createOscillator(); this.engine.type = "sawtooth"; this.engine.connect(this.tone); this.engine.start();
    this.sub = ctx.createOscillator(); this.sub.type = "square"; this.sub.connect(gain(0.4, this.tone)); this.sub.start();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf; this.nextNote = ctx.currentTime + 0.1; setInterval(() => this.schedule(), 60);
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true; noise.start();
    const band = (type: BiquadFilterType, f: number, q: number) => {
      const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; noise.connect(b);
      const g = gain(0, this.master); b.connect(g); return g;
    };
    this.tyre = band("bandpass", 1500, 5);
    this.wind = band("lowpass", 500, 0.5);
    this.rain = band("highpass", 2600, 0.4);
  }
  private wail: { o: OscillatorNode; g: GainNode } | null = null;
  /** A police siren, louder as it gets closer: 0 to 1. */
  siren(level: number) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    if (!this.wail) { if (level <= 0) return; const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(); o.type = "square"; f.type = "bandpass"; f.frequency.value = 1100; f.Q.value = 1.2; g.gain.value = 0; o.connect(f).connect(g).connect(this.master); o.start(); this.wail = { o, g }; }
    this.wail.o.frequency.setTargetAtTime(860 + 330 * Math.sin(t * 5.2), t, 0.03); this.wail.g.gain.setTargetAtTime(Math.max(0, level) ** 2 * 0.09, t, 0.1);
  }
  private chop: { g: GainNode } | null = null;
  /** The helicopter's blades, 0 to 1. */
  blades(level: number) {
    if (!this.ctx || (!this.chop && level <= 0)) return;
    if (!this.chop) { const c = this.ctx, n = c.createBufferSource(), f = c.createBiquadFilter(), beat = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(), g = c.createGain(); n.buffer = this.noise; n.loop = true; f.type = "lowpass"; f.frequency.value = 340; beat.gain.value = 0.5; lfo.type = "sawtooth"; lfo.frequency.value = 13; depth.gain.value = 0.5; g.gain.value = 0; lfo.connect(depth).connect(beat.gain); n.connect(f).connect(beat).connect(g).connect(this.master); n.start(); lfo.start(); this.chop = { g }; }
    this.chop.g.gain.setTargetAtTime(level ** 1.6 * 0.5, this.ctx.currentTime, 0.15);
  }
  /** A camera shutter. */
  shutter() { this.burst(0.05, "highpass", 3000, 6000, 0.35); this.burst(0.07, "highpass", 2400, 5000, 0.25, 0.7, 0.09); }
  private rain!: GainNode;
  setRain(level: number) { if (this.ctx) this.rain.gain.setTargetAtTime(level * 0.05, this.ctx.currentTime, 0.25); }
  setMode(m: Sound["mode"]) {
    this.mode = m; localStorage.setItem("sound", m);
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(m === "off" ? 0 : 0.5, this.ctx.currentTime, 0.05);
    this.music.gain.setTargetAtTime(m === "all" ? 0.55 : 0, this.ctx.currentTime, 0.1);
  }

  /** A looping synthwave backing track: kick, hats, bass and an arpeggio over four chords. */
  private schedule() {
    const ctx = this.ctx!, beat = 60 / 112 / 4;
    if (this.nextNote < ctx.currentTime) this.nextNote = ctx.currentTime + 0.05; // after the tab slept
    while (this.nextNote < ctx.currentTime + 0.25) {
      const t = this.nextNote, i = this.step % 16, bar = Math.floor(this.step / 16), root = [45, 41, 48, 43][bar % 4], minor = bar % 4 === 0;
      const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
      const note = (n: number, len: number, type: OscillatorType, vol: number, cut: number) => {
        const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = type; o.frequency.value = hz(n); f.type = "lowpass"; f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(cut * 0.3, t + len);
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
        o.connect(f).connect(g).connect(this.music); o.start(t); o.stop(t + len);
      };
      if (i % 4 === 0) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24); o.connect(g).connect(this.music); o.start(t); o.stop(t + 0.25);
      }
      if (i % 4 === 2 || i === 4 || i === 12) {
        const snare = i % 4 === 0, n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), len = snare ? 0.16 : 0.05;
        n.buffer = this.noise; f.type = "highpass"; f.frequency.value = snare ? 1400 : 7000;
        g.gain.setValueAtTime(snare ? 0.2 : 0.07, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); n.connect(f).connect(g).connect(this.music); n.start(t, Math.random()); n.stop(t + len);
      }
      if (i % 2 === 0 && i % 4) note(root - 12 + (i === 14 ? 12 : 0), 0.24, "sawtooth", 0.26, 700);
      const chord = [0, minor ? 3 : 4, 7, 12, 7, minor ? 3 : 4];
      if (bar % 8 > 1) note(root + 24 + chord[this.step % 6], 0.2, "square", 0.045, 2600);
      if (i === 0) for (const k of [0, minor ? 3 : 4, 7]) note(root + 12 + k, beat * 15, "sawtooth", 0.045, 900);
      this.nextNote += beat; this.step++;
    }
  }

  update(on: boolean, speed: number, gas: number, slide: number, boost: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.abs(speed);
    const gear = Math.min(5, Math.floor(v / 13)), rev = (v - gear * 13) / 13;
    const f = 48 + gear * 9 + Math.min(1.4, rev) * 62 + (boost ? 18 : 0);
    this.engine.frequency.setTargetAtTime(f, t, 0.05); this.sub.frequency.setTargetAtTime(f / 2, t, 0.05);
    this.tone.frequency.setTargetAtTime(260 + v * 14 + gas * 500 + (boost ? 900 : 0), t, 0.06);
    this.engineGain.gain.setTargetAtTime(on ? 0.1 + gas * 0.09 : 0, t, 0.08);
    this.tyre.gain.setTargetAtTime(on ? Math.min(0.35, Math.max(0, slide - 3) * 0.035) : 0, t, 0.05);
    this.wind.gain.setTargetAtTime(on ? v * 0.004 + (boost ? 0.2 : 0) : 0, t, 0.1);
  }
  private blip(freq: number, len: number, type: OscillatorType, vol: number, slide = 1) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), t = this.ctx.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * slide, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.master); o.start(); o.stop(t + len);
  }
  beep(go: boolean) { this.blip(go ? 880 : 440, go ? 0.6 : 0.2, "triangle", 0.4); }
  whoosh() { this.blip(260, 0.4, "sawtooth", 0.14, 3.2); }
  /** A burst of filtered noise: tearing metal, breaking glass, thunder. */
  private burst(len: number, type: BiquadFilterType, from: number, to: number, vol: number, q = 0.7, wait = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime + wait, n = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(); n.buffer = this.noise; n.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + len); n.connect(f).connect(g).connect(this.master); n.start(t, Math.random()); n.stop(t + len);
  }
  /** A collision, from a tap (0) to a wreck (1). */
  crash(k: number) { this.burst(0.16 + k * 0.3, "lowpass", 900 + k * 1200, 90, 0.35 + k * 0.6); this.burst(0.1 + k * 0.5, "bandpass", 2400, 700, 0.1 + k * 0.35, 3, 0.01); if (k > 0.35) { this.burst(0.7, "highpass", 5200, 8200, k * 0.3, 0.7, 0.04); this.burst(0.35, "bandpass", 420, 160, k * 0.6, 5, 0.03); } }
  horn(vol: number, high = false) { for (const f of high ? [440, 554] : [370, 466]) if (this.ctx) { const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain(), l = this.ctx.createBiquadFilter(), len = 0.35 + Math.random() * 0.4; o.type = "sawtooth"; o.frequency.value = f; l.type = "lowpass"; l.frequency.value = 1500; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * 0.14, t + 0.02); g.gain.setValueAtTime(vol * 0.14, t + len); g.gain.linearRampToValueAtTime(0.0001, t + len + 0.05); o.connect(l).connect(g).connect(this.master); o.start(t); o.stop(t + len + 0.06); } }
  thunder(far: number) { this.burst(3.5, "lowpass", 420, 50, 0.7 - far * 0.4, 0.6, 0.3 + far * 2.5); }
  tick() { this.blip(620, 0.05, "triangle", 0.12); }
  hit(k: number) { this.blip(120, 0.18, "square", Math.min(0.5, k), 0.4); }
}
