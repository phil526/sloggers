// Sounds. Every effect is first worked out in code when the game starts, so there is sound from the first press; then
// the recorded ElevenLabs takes in assets/audio (0.6.0) are decoded and swapped in as they arrive: effects (sfx/),
// a looping bed for each ground (amb/) and music for the menu, a match and the Nana boss match (music/). The menu tick
// and three-bell chime stay the PALAX ones, made in code.

import { type Buf, SR, amp, clang, decay, fade, filt, fm, grains, hump, line, mix, noise, norm, osc, pluck, rng, slide } from './palaxdsp';
import { menuTick, menuChime, CHIME_LEVEL } from './chimes';
import { fetchBytes } from '../render/assets';

const recorded = import.meta.glob('../../assets/audio/*/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export type Bed = 'village' | 'seaside' | 'stadium';
export type Track = 'menu' | 'match' | 'boss';

export type Sfx = 'bat' | 'batBig' | 'edge' | 'bounce' | 'stumps' | 'glove' | 'whoosh' | 'cheer' | 'roar' | 'groan' | 'ooh' | 'applause' |
  'glass' | 'alarm' | 'pop' | 'thud' | 'fire' | 'coin' | 'tick' | 'chime' | 'win' | 'lose' | 'beep' | 'super' | 'release' | 'heart';

const done = (x: Buf, peak = 0.9, tail = 0.03): Buf => fade(norm(filt(x, 'hp', 30), peak), 0.001, tail);

function make(): Record<Sfx, Buf> {
  const r = rng(99);
  const wood = (f: number, d: number) => mix([amp(filt(noise(d, r), 'bp', f, 3), decay(0.012)), 1], [amp(osc(d, f * 0.62), decay(0.035)), 0.8], [amp(osc(d, f * 1.71), decay(0.02)), 0.4]);
  const crowd = (dur: number, shape: (t: number) => number, bright = 1600) => amp(mix([filt(noise(dur, r, 'pink'), 'bp', bright, 0.6), 1], [filt(noise(dur, r, 'pink'), 'bp', bright * 1.7, 0.8), 0.6]), shape);
  return {
    bat: done(mix([wood(1150, 0.25), 1], [amp(filt(noise(0.06, r), 'hp', 2500), decay(0.006)), 0.5])),
    batBig: done(mix([wood(950, 0.45), 1], [amp(osc(0.4, slide(180, 90, 0.1)), decay(0.08)), 0.7], [amp(filt(noise(0.08, r), 'hp', 2000), decay(0.01)), 0.6])),
    edge: done(mix([amp(filt(noise(0.1, r), 'bp', 2600, 4), decay(0.008)), 1], [amp(osc(0.1, 2100), decay(0.015)), 0.3]), 0.6),
    bounce: done(mix([amp(osc(0.18, slide(140, 60, 0.04)), decay(0.04)), 1], [amp(filt(noise(0.08, r), 'lp', 900), decay(0.01)), 0.6]), 0.7),
    stumps: done(mix([wood(1500, 0.3), 1], [wood(1900, 0.3), 0.8, 0.03], [wood(1300, 0.3), 0.7, 0.07], [grains(0.5, 10, r, { f0: 1500, f1: 4000 }), 0.5, 0.05])),
    glove: done(mix([amp(filt(noise(0.12, r), 'lp', 700), decay(0.02)), 1], [amp(osc(0.12, slide(220, 120, 0.03)), decay(0.03)), 0.8]), 0.8),
    whoosh: done(amp(filt(noise(0.3, r), 'bp', slide(600, 1800, 0.12), 1.4), hump(0.28, 1.5)), 0.5, 0.05),
    cheer: done(crowd(2.6, t => Math.min(1, t / 0.15) * Math.exp(-Math.max(0, t - 0.6) / 0.8)), 0.7, 0.4),
    roar: done(mix([crowd(4.0, t => Math.min(1, t / 0.2) * Math.exp(-Math.max(0, t - 1.4) / 1.0), 1400), 1], [grains(4, 260, r, { f0: 1500, f1: 4500, tau0: 0.002, tau1: 0.006, fall: 1.2 }), 0.25]), 0.85, 0.5),
    groan: done(amp(filt(noise(2.0, r, 'pink'), 'bp', slide(700, 380, 0.8), 1.2), t => Math.min(1, t / 0.2) * Math.exp(-t / 0.9)), 0.6, 0.3),
    ooh: done(amp(filt(noise(1.4, r, 'pink'), 'bp', line(450, 620, 0.6), 2.5), hump(1.4, 0.8)), 0.6, 0.3),
    applause: done(grains(3.0, 700, r, { f0: 1200, f1: 4000, tau0: 0.002, tau1: 0.008, fall: 1.4 }), 0.6, 0.4),
    glass: done(mix([grains(1.2, 90, r, { f0: 3000, f1: 9000, tau0: 0.004, tau1: 0.02, fall: 3 }), 1], [amp(filt(noise(0.25, r), 'hp', 3500), decay(0.04)), 0.8], [clang(1.0, 2400, [1, 2.76, 5.4, 8.9], 0.25, r), 0.3])),
    alarm: done(amp(osc(1.6, t => (Math.floor(t * 6) % 2 ? 1300 : 950), 'sq'), t => (t % 0.166 < 0.14 ? 0.5 : 0) * Math.min(1, (1.6 - t) * 3)), 0.35, 0.05),
    pop: done(mix([amp(filt(noise(0.4, r), 'lp', slide(4000, 400, 0.08)), decay(0.06)), 1], [amp(osc(0.9, slide(500, 120, 0.4), 'saw'), t => Math.exp(-t / 0.4) * 0.6), 0.6, 0.05])),
    thud: done(mix([amp(osc(0.3, slide(110, 45, 0.08)), decay(0.07)), 1], [amp(filt(noise(0.2, r), 'lp', 500), decay(0.03)), 0.7])),
    fire: done(mix([amp(filt(noise(0.9, r, 'brown'), 'lp', 900), hump(0.9, 0.6)), 1], [grains(0.9, 40, r, { f0: 600, f1: 2500 }), 0.4]), 0.6, 0.1),
    coin: done(mix([amp(osc(0.35, 1568), pluck(0.002, 0.08)), 1], [amp(osc(0.35, 2093), pluck(0.002, 0.12)), 0.8, 0.07]), 0.5),
    tick: done(menuTick(), CHIME_LEVEL.tick * 2, 0.004),
    chime: done(menuChime(), CHIME_LEVEL.chime * 2.6, 0.15),
    win: done(mix(...[0, 4, 7, 12, 16].map((s, i) => [amp(fm(0.8, 523 * Math.pow(2, s / 12), 2, decay(0.2)), pluck(0.003, 0.3)), 0.7, i * 0.09] as [Buf, number, number]))),
    lose: done(mix(...[7, 4, 0, -5].map((s, i) => [amp(osc(0.7, 392 * Math.pow(2, s / 12), 'tri'), pluck(0.01, 0.25)), 0.7, i * 0.18] as [Buf, number, number])), 0.6),
    beep: done(mix([amp(osc(0.08, 1760, 'sq'), decay(0.03)), 1], [amp(osc(0.08, 1760, 'sq'), decay(0.03)), 1, 0.12]), 0.3),
    super: done(mix([amp(osc(1.0, slide(200, 900, 0.5), 'saw'), hump(1.0, 0.7)), 0.4], [amp(filt(noise(1.0, r), 'bp', slide(400, 3000, 0.5), 1.5), hump(1.0, 0.7)), 1]), 0.7, 0.2),
    heart: done(mix([amp(osc(0.16, slide(70, 42, 0.06)), decay(0.05)), 1], [amp(osc(0.16, slide(64, 38, 0.06)), decay(0.05)), 0.75, 0.17]), 0.8),
    release: done(amp(filt(noise(0.18, r), 'bp', 900, 1.2), hump(0.18)), 0.35),
  };
}

export class Audio {
  ctx: AudioContext | null = null;
  private bufs: Partial<Record<Sfx, AudioBuffer>> = {};
  private master: GainNode | null = null;
  private amb: AudioBufferSourceNode | null = null;
  private ambGain: GainNode | null = null;
  private ambSynth: GainNode | null = null;
  private ambRec: GainNode | null = null;
  volume = 0.8;
  crowdVolume = 0.8;
  musicVolume = 0.6;
  private musicGain: GainNode | null = null;
  private recBeds = new Map<string, AudioBuffer>();
  private recMusic = new Map<string, AudioBuffer>();
  private bed: { key: string; src: AudioBufferSourceNode; g: GainNode } | null = null;
  private song: { key: string; src: AudioBufferSourceNode; g: GainNode } | null = null;
  private wantBed: Bed = 'village';
  private wantSong: Track | null = 'menu';
  private duckUntil = 0;

  /** Called on every press: browsers (and Edge on Xbox) only allow sound after the player has done something. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new C();
        this.master = this.ctx.createGain(); this.master.gain.value = this.volume; this.master.connect(this.ctx.destination);
        const raw = make();
        for (const [k, b] of Object.entries(raw) as [Sfx, Buf][]) {
          const ab = this.ctx.createBuffer(1, b.length, SR); ab.copyToChannel(b as Float32Array<ArrayBuffer>, 0); this.bufs[k] = ab;
        }
        this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = this.musicVolume * 0.55; this.musicGain.connect(this.master);
        this.startAmbience();
        void this.loadRecorded();
      }
      if (this.ctx.state !== 'running') void this.ctx.resume();
    } catch { /* no sound on this device */ }
  }

  /** Decode the ElevenLabs takes and swap them in; anything that fails keeps its made-in-code sound. */
  private async loadRecorded(): Promise<void> {
    const ctx = this.ctx!;
    await Promise.all(Object.entries(recorded).map(async ([path, u]) => {
      const parts = path.split('/'), dir = parts[parts.length - 2], name = parts[parts.length - 1].replace(/\.mp3$/, '');
      try {
        const bytes = await fetchBytes(u);
        const buf = await new Promise<AudioBuffer>((res, rej) => { const p = ctx.decodeAudioData(bytes, res, rej); if (p && p.catch) p.catch(rej); });
        if (dir === 'sfx') { if (name in this.bufs) this.bufs[name as Sfx] = buf; }
        else if (dir === 'amb') { this.recBeds.set(name.replace(/^amb_/, ''), buf); this.refresh(); }
        else if (dir === 'music') { this.recMusic.set(name.replace(/^music_/, ''), buf); this.refresh(); }
      } catch { /* keep the made-in-code sound */ }
    }));
  }

  /** The ground's background bed and the music that goes with this screen (null = no music). */
  setScene(bed: Bed, song: Track | null): void { this.wantBed = bed; this.wantSong = song; this.refresh(); }

  /** Pull the music down for a moment (under a win or lose jingle). */
  duck(sec: number): void {
    const ctx = this.ctx; if (!ctx || !this.song) return;
    this.duckUntil = ctx.currentTime + sec;
    const g = this.song.g.gain; g.cancelScheduledValues(ctx.currentTime); g.setTargetAtTime(0.25, ctx.currentTime, 0.08); g.setTargetAtTime(1, this.duckUntil, 0.6);
  }

  private loop(buf: AudioBuffer, out: AudioNode, fadeIn: number): { src: AudioBufferSourceNode; g: GainNode } {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    // skip the few milliseconds of encoder padding at each end of an mp3 so the loop has no gap
    src.loopStart = Math.min(0.03, buf.duration / 4); src.loopEnd = Math.max(src.loopStart + 0.1, buf.duration - 0.03);
    const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1, ctx.currentTime, fadeIn / 3);
    src.connect(g); g.connect(out); src.start(0, src.loopStart);
    return { src, g };
  }

  private fadeOut(n: { src: AudioBufferSourceNode; g: GainNode }, sec: number): void {
    const ctx = this.ctx!;
    n.g.gain.cancelScheduledValues(ctx.currentTime); n.g.gain.setTargetAtTime(0, ctx.currentTime, sec / 3);
    try { n.src.stop(ctx.currentTime + sec + 0.2); } catch { /* already stopped */ }
  }

  private refresh(): void {
    const ctx = this.ctx; if (!ctx || !this.ambGain || !this.musicGain) return;
    const bb = this.recBeds.get(this.wantBed);
    if (bb && this.bed?.key !== this.wantBed) {
      if (this.bed) this.fadeOut(this.bed, 1.5);
      if (this.amb) { const a = this.amb; this.amb = null; this.ambSynth?.gain.setTargetAtTime(0, ctx.currentTime, 0.4); try { a.stop(ctx.currentTime + 2); } catch { /* */ } }
      this.bed = { key: this.wantBed, ...this.loop(bb, this.ambRec!, 1.5) };
    }
    const sk = this.wantSong, sb = sk ? this.recMusic.get(sk) : undefined;
    if (!sk && this.song) { this.fadeOut(this.song, 1.2); this.song = null; }
    else if (sk && sb && this.song?.key !== sk) {
      if (this.song) this.fadeOut(this.song, 1.2);
      this.song = { key: sk, ...this.loop(sb, this.musicGain, 1.2) };
    }
  }

  setMusic(v: number): void { this.musicVolume = v; if (this.musicGain) this.musicGain.gain.value = v * 0.55; }

  setVolume(v: number): void { this.volume = v; if (this.master) this.master.gain.value = v; }
  private boost = 0;
  setCrowd(v: number): void { this.crowdVolume = v; if (this.ambGain) this.ambGain.gain.value = 0.18 * v * (1 + this.boost * 2); }
  /** Last-ball tension: the murmur swells (0 calm .. 1 everyone on their feet). */
  crowdBoost(k: number): void { if (Math.abs(k - this.boost) < 0.01) return; this.boost = k; this.setCrowd(this.crowdVolume); }

  play(name: Sfx, gain = 1, rate = 1, pan = 0): void {
    const ctx = this.ctx, b = this.bufs[name];
    if (!ctx || !b || !this.master || ctx.state !== 'running') return;
    const src = ctx.createBufferSource(); src.buffer = b; src.playbackRate.value = rate;
    const g = ctx.createGain();
    const crowdy = name === 'cheer' || name === 'roar' || name === 'groan' || name === 'ooh' || name === 'applause';
    g.gain.value = gain * (crowdy ? this.crowdVolume : 1);
    let node: AudioNode = src;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(p); node = p; }
    node.connect(g); g.connect(this.master);
    src.start();
  }

  /** Birdsong over a quiet murmur, looped. */
  private startAmbience(): void {
    const ctx = this.ctx!;
    const r = rng(5);
    const dur = 8;
    const murmur = filt(noise(dur, r, 'pink'), 'bp', 700, 0.4);
    const birds = new Float32Array(murmur.length);
    for (let n = 0; n < 14; n++) {
      const start = r() * (dur - 0.6), f0 = 2600 + r() * 2200;
      const chirp = amp(osc(0.25, t => f0 + Math.sin(t * 60) * 500 + t * 2000), hump(0.12 + r() * 0.12, 0.8));
      const s = Math.floor(start * SR);
      for (let i = 0; i < chirp.length && s + i < birds.length; i++) birds[s + i] += chirp[i] * 0.25;
    }
    const loop = norm(mix([murmur, 0.7], [birds, 1]), 0.6);
    // cross-fade the ends so the loop has no seam
    const x = Math.floor(0.5 * SR);
    for (let i = 0; i < x; i++) { const k = i / x; loop[i] = loop[i] * k + loop[loop.length - x + i] * (1 - k); }
    const buf = ctx.createBuffer(1, loop.length - x, SR); buf.copyToChannel(loop.subarray(0, loop.length - x) as Float32Array<ArrayBuffer>, 0);
    this.amb = ctx.createBufferSource(); this.amb.buffer = buf; this.amb.loop = true;
    this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0.18 * this.crowdVolume;
    this.ambSynth = ctx.createGain(); this.ambRec = ctx.createGain(); this.ambRec.gain.value = 1.6;
    this.amb.connect(this.ambSynth); this.ambSynth.connect(this.ambGain); this.ambRec.connect(this.ambGain); this.ambGain.connect(this.master!);
    this.amb.start();
  }
}
