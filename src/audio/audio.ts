import { GAITS } from '../render/gait.ts';
import type { Load } from '../render/gait.ts';
import { BEAT_M } from '../sim/config.ts';
import { cuesAhead } from '../sim/cue.ts';
import type { GameEvent, Run, Verb } from '../sim/run.ts';
import { pitched, store, zone } from './samples.ts';
import type { Bank, SampleId, Take } from './samples.ts';
import { accentAt, chordAt, energy, melodyAt, notesAt, pickupAt, tone } from './score.ts';
import type { Note, Scene } from './score.ts';

const AHEAD = 0.16; // 先に予約しておく秒数
/** dur と rel は秒。省くと鳴り終わるまで伸ばす */
type Play = { note?: number; gain: number; at?: number; dur?: number; rel?: number; pan?: number; send?: number; rate?: number; bus?: 'music' | 'sfx' };

export class Sound {
  readonly ctx: AudioContext;
  /** 仕上がりの出口。録って確かめるときにここへつなぐ */
  readonly output: AudioNode;
  readonly bank: Bank = {};
  private readonly master: GainNode;
  private readonly music: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly sfx: GainNode;
  private readonly verb: ConvolverNode;
  private readonly verbIn: GainNode;
  private readonly echo: DelayNode;
  private readonly loops = new Map<string, GainNode>();
  private anchor: { time: number; beat: number; spb: number } | null = null;
  private nextStep = 0;
  private scene: Scene = { area: 0, section: 0, boss: 0, streak: 0, origin: 0, calm: false };
  private readonly cued = new WeakSet<object>();
  private lastAccent = -Infinity;
  private nextFoot = 0;
  /** 装いの重さ。足音と鎧の鳴りが変わる */
  gear: Load = 'heavy';
  private restNext = 0;
  private restBar = 0;
  private wispRun = 0;
  private wispAt = 0;

  constructor(volume: number) {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const c = this.ctx;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    this.master = c.createGain();
    this.master.gain.value = volume;
    // 山が重なっても割れないよう、最後に頭を抑える
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -5;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.001;
    limit.release.value = 0.08;
    const out = c.createGain();
    out.gain.value = 0.72;
    const air = c.createBiquadFilter(); // 弓の擦れや子音が埋もれないよう、上だけ少し明るくする
    air.type = 'highshelf';
    air.frequency.value = 3200;
    air.gain.value = 4;
    this.master.connect(air).connect(comp).connect(out).connect(limit).connect(c.destination);
    this.output = limit;
    this.tone = c.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 18000;
    this.music = c.createGain();
    this.music.connect(this.tone).connect(this.master);
    this.sfx = c.createGain();
    this.sfx.connect(this.master);
    this.verb = c.createConvolver();
    this.verbIn = c.createGain();
    const wet = c.createGain();
    wet.gain.value = 0.55;
    this.verbIn.connect(this.verb).connect(wet).connect(this.tone);
    this.echo = c.createDelay(1);
    const back = c.createGain();
    back.gain.value = 0.32;
    this.echo.connect(back).connect(this.echo);
    this.echo.connect(this.verbIn);
    const e = c.createGain();
    e.gain.value = 0.35;
    this.echo.connect(e).connect(this.master);
  }
  learn(id: SampleId, root: number, t: Take): void { store(this.ctx, this.bank, id, root, t); }
  /** 音がそろったあとに一度だけ呼ぶ */
  tune(): void {
    this.verb.buffer = this.bank.impulse![0]!.buf;
    this.loop('wind', 0.0);
    this.loop('fire', 0.0);
  }
  /** 端末の決まりで、最初に触られるまで音は出せない */
  async wake(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }
  set volume(v: number) { this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  pause(on: boolean): void {
    void (on ? this.ctx.suspend() : this.ctx.resume());
  }

  private loop(id: 'wind' | 'fire', g: number): void {
    const s = this.ctx.createBufferSource(), n = this.ctx.createGain();
    s.buffer = this.bank[id]![0]!.buf;
    s.loop = true;
    s.loopEnd = s.buffer.duration - 0.4;
    n.gain.value = g;
    s.connect(n).connect(this.sfx);
    s.start();
    this.loops.set(id, n);
  }
  private setLoop(id: 'wind' | 'fire', g: number): void {
    this.loops.get(id)?.gain.setTargetAtTime(g, this.ctx.currentTime, 0.6);
  }

  play(id: SampleId, o: Play): void {
    const z = zone(this.bank, id, o.note);
    if (!z || this.ctx.state !== 'running') return;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), at = Math.max(c.currentTime, o.at ?? 0);
    s.buffer = z.buf;
    s.playbackRate.value = (o.rate ?? 1) * (o.note !== undefined && pitched(id) ? 2 ** ((o.note - z.root) / 12) : 1);
    g.gain.value = o.gain;
    s.connect(g);
    s.start(at);
    if (o.dur !== undefined) { // 弓を返す、息を止める
      const rel = o.rel ?? 0.1;
      g.gain.setValueAtTime(o.gain, at + o.dur);
      g.gain.setTargetAtTime(0, at + o.dur, rel);
      s.stop(at + o.dur + rel * 6);
    }
    let out: AudioNode = g;
    if (o.pan) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      out = g.connect(p);
    }
    out.connect(o.bus === 'music' ? this.music : this.sfx);
    if (o.send) {
      const w = c.createGain();
      w.gain.value = o.send;
      out.connect(w).connect(this.verbIn);
    }
  }
  /** 譜面の音を鳴らす。長さは拍で書かれているので、秒に直す */
  private perform(notes: readonly Note[], at: number, bus: 'music' | 'sfx' = 'music'): void {
    const spb = this.anchor?.spb ?? 0.5;
    for (const { dur, ...n } of notes) this.play(n.id, {
      ...n, at, bus, ...(dur === undefined ? {} : { dur: dur * spb }),
      ...(n.id === 'swell' ? { rate: 2.14 / (4 * spb) } : {}), // 寄せる波の頂点を、次の小節の頭に合わせる
    });
  }

  // ---- 曲 ----
  startRun(run: Run): void {
    this.anchor = { time: this.ctx.currentTime + 0.05, beat: run.beat, spb: run.beatSec };
    this.nextStep = Math.ceil(run.beat * 4 - 1e-6);
    this.nextFoot = Math.ceil(run.beat * GAITS[this.gear].steps);
    this.lastAccent = -Infinity;
    this.watch(run);
    this.music.gain.cancelScheduledValues(this.ctx.currentTime);
    this.music.gain.setTargetAtTime(1, this.ctx.currentTime, 0.05);
    this.tone.frequency.cancelScheduledValues(this.ctx.currentTime);
    this.tone.frequency.setTargetAtTime(18000, this.ctx.currentTime, 0.1);
    this.echo.delayTime.value = Math.min(0.9, run.beatSec * 0.75); // 付点八分のこだま
    this.setLoop('wind', 0.16);
    this.setLoop('fire', 0);
  }
  stopMusic(sec: number): void {
    this.anchor = null;
    this.music.gain.setTargetAtTime(0, this.ctx.currentTime, sec / 3);
  }
  /** 走者の拍と音の拍のずれ(秒)。正なら走者が遅れている */
  drift(run: Run): number {
    if (!this.anchor || this.ctx.state !== 'running') return 0;
    const heard = this.anchor.beat + (this.ctx.currentTime - this.latency - this.anchor.time) / this.anchor.spb;
    return (heard - run.beat) * this.anchor.spb;
  }
  /** 画面が長く止まったときは、曲のほうを走者に合わせ直す */
  realign(run: Run): void {
    if (!this.anchor) return;
    this.anchor = { time: this.ctx.currentTime - this.latency, beat: run.beat, spb: run.beatSec };
    this.nextStep = Math.max(this.nextStep, Math.ceil(run.beat * 4));
    this.nextFoot = Math.max(this.nextFoot, Math.ceil(run.beat * GAITS[this.gear].steps));
  }
  private get latency(): number {
    // 予約した音が耳に届くまでの遅れ。無線の耳あてでは大きくなるので上限を置く
    return Math.min(0.25, (this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0));
  }
  private timeOf(beat: number): number {
    const a = this.anchor!;
    return a.time + (beat - a.beat) * a.spb;
  }
  /** いまの場面を、曲の言葉に置き換える */
  private watch(run: Run): void {
    const lv = run.level, passed = lv.lamps.filter((s) => s <= run.s + 0.1), b = run.boss;
    const fighting = b !== null && b.mode !== 'dead';
    const end = lv.fork?.s ?? lv.gate;
    this.scene = {
      area: run.area, streak: run.streak, section: Math.max(0, passed.length - 1) + (run.shortcut ? 2 : 0),
      boss: fighting ? b.phase : 0,
      origin: fighting ? b.origin : Math.round((passed.at(-1) ?? 0) / BEAT_M) + 4,
      calm: b?.mode === 'dead' || (!fighting && end !== null && run.beat > end / BEAT_M - 9),
    };
  }
  /** いま鳴っている曲の熱(0〜1)。画面の火や空の脈にも使う */
  get heat(): number { return this.anchor ? energy(this.scene, this.nextStep / 4) / 7 : 0; }

  update(run: Run): void {
    if (!this.anchor) return;
    this.watch(run);
    const now = this.ctx.currentTime;
    while (this.timeOf(this.nextStep / 4) < now + AHEAD) {
      const at = this.timeOf(this.nextStep / 4);
      if (at > now - 0.03) this.perform(notesAt(this.scene, this.nextStep), at);
      this.nextStep++;
    }
    this.feet(run, now);
    this.accents(run);
  }
  /** 足音は走りの型の歩調に合わせる。画面で踵が着く拍とそろう */
  private feet(run: Run, now: number): void {
    const { steps } = GAITS[this.gear], heavy = this.gear === 'heavy';
    for (; this.timeOf(this.nextFoot / steps) < now + 0.05; this.nextFoot++) {
      const at = this.timeOf(this.nextFoot / steps);
      if (at < now - 0.03 || run.act !== 'run') continue;
      const pan = this.nextFoot % 2 ? 0.14 : -0.14, vary = 0.94 + ((this.nextFoot * 7) % 5) * 0.03;
      this.play('step', { gain: heavy ? 0.3 : 0.15, at, rate: vary * (heavy ? 0.86 : 1.25), pan, send: 0.08 });
      if (heavy) this.play('plate', { gain: 0.05 + (this.nextFoot % 2) * 0.02, at: at + 0.02, rate: vary, pan: -pan, send: 0.08 });
      else this.play('cloth', { gain: 0.05, at, rate: 1.3 * vary, pan });
    }
  }
  /** 避ける拍に楽団の山を置き、その手前に「タ・タ」と前触れを入れる */
  private accents(run: Run): void {
    for (const c of cuesAhead(run, 1.5)) {
      if (this.cued.has(c.key) || c.beat < run.beat - 0.1) continue;
      this.cued.add(c.key);
      const strong = c.from !== 'trap', gap = c.beat - this.lastAccent;
      this.lastAccent = c.beat;
      for (const p of pickupAt(this.scene, c.beat, strong, gap)) if (p.beat > run.beat - 0.05) this.perform(p.notes, this.timeOf(p.beat));
      this.perform(accentAt(this.scene, c.beat, strong), this.timeOf(c.beat));
    }
  }

  // ---- 押した音、起きた音 ----
  /** 押した瞬間に、旋律のその音を弦と合唱が打つ。拍に乗っているほど、鳴る人数が増える */
  private verbSound(verb: Verb, run: Run): void {
    const now = this.ctx.currentTime, beat = Math.round(run.beat * 2) / 2, c = chordAt(this.scene, beat), n = melodyAt(this.scene, beat);
    const off = Math.abs(run.beat - beat) * (this.anchor?.spb ?? 0.5), tight = Math.max(0, 1 - off / 0.13), E = energy(this.scene, beat);
    const pan = verb === 'left' ? -0.35 : verb === 'right' ? 0.35 : 0;
    this.play('spic', { note: n, gain: 0.34 + 0.12 * tight, pan, send: 0.3 });
    this.play('spic', { note: n - 12, gain: 0.34, pan: -pan, send: 0.25 });
    this.play('taiko', { gain: 0.24 + 0.2 * tight, rate: verb === 'roll' ? 0.86 : 1.05, pan: pan * 0.5, send: 0.12 });
    if (tight > 0.2) {
      this.play('chant', { note: n, gain: (0.13 + E * 0.025) * tight, send: 0.4 });
      if (E >= 2) this.play('chant', { note: this.near(c, n, -1), gain: (0.08 + E * 0.02) * tight, pan: -0.3, send: 0.4 });
    }
    // 跳べば駆け上がり、伏せれば駆け下りる。次の十六分に乗せる
    if (verb === 'jump' || verb === 'roll') {
      const next = this.anchor ? this.timeOf((Math.floor(run.beat * 4 + 0.5) + 1) / 4) : now + 0.12, dir = verb === 'jump' ? 1 : -1;
      const n2 = this.near(c, n, dir), step = (this.anchor?.spb ?? 0.5) / 4;
      this.play('spic', { note: n2, gain: 0.22, at: next, pan: 0.2, send: 0.3 });
      this.play('spic', { note: this.near(c, n2, dir), gain: 0.2, at: next + step, pan: -0.2, send: 0.35 });
    }
    const heavy = this.gear === 'heavy';
    this.play('cloth', { gain: 0.2, rate: verb === 'jump' ? 1.1 : 0.85, pan });
    if (heavy) this.play('plate', { gain: verb === 'roll' ? 0.2 : 0.12, rate: 0.9, pan, send: 0.1 });
    if (verb === 'roll') this.play('thud', { gain: heavy ? 0.26 : 0.12, rate: 1.3, at: now + 0.12 });
    else this.play('step', { gain: 0.35, rate: 0.75, pan });
  }
  /** 今の和音の中で、n のすぐ上(下)の音 */
  private near(c: ReturnType<typeof chordAt>, n: number, dir: 1 | -1): number {
    for (let d = 1; d <= 12; d++) if (c.tones.some((t) => (t - (n + d * dir)) % 12 === 0)) return n + d * dir;
    return n;
  }
  /** 剣戟。見切りが続くほど和音が上へ積み上がり、節目では楽団ごと鳴る */
  private slash(streak: number, run: Run): void {
    const c = chordAt(this.scene, run.beat + 0.05), k = Math.min(5, streak - 1), big = streak % 4 === 0;
    this.play('clang', { note: 62 + (k % 3) * 2, gain: 0.34, send: 0.4, pan: 0.1 });
    this.play('edge', { gain: 0.2, rate: 1.1, send: 0.25, pan: -0.2 });
    this.play('boom', { gain: 0.42, send: 0.12 });
    for (let i = 0; i < 3; i++) this.play('chant', { note: tone(c, 1 + i + (k >> 1)), gain: 0.15 + k * 0.018, pan: (i - 1) * 0.5, send: 0.45 });
    this.play('spic', { note: tone(c, 3 + k), gain: 0.26, send: 0.35 });
    if (big) {
      this.play('crash', { gain: 0.2, send: 0.35 });
      for (let i = 0; i < 3; i++) this.play('brass', { note: tone(c, i), gain: 0.17, dur: 0.5, rel: 0.2, pan: (i - 1) * 0.4, send: 0.45 });
    }
  }
  handle(e: GameEvent, run: Run): void {
    const now = this.ctx.currentTime;
    const c = chordAt(this.scene, run.beat + 0.05);
    const voices = (id: 'choir' | 'ooh' | 'brass' | 'horn', up: number, gain: number, dur: number, at = now): void => {
      for (let i = 0; i < 3; i++) this.play(id, { note: tone(c, i + up), gain, dur, rel: 0.4, at, pan: (i - 1) * 0.5, send: 0.7 });
    };
    switch (e.t) {
      case 'verb': this.verbSound(e.verb, run); break;
      case 'turned': this.verbSound(e.dir === -1 ? 'left' : 'right', run); this.play('whoosh', { gain: 0.16, rate: 0.8, pan: e.dir * 0.4 }); break;
      case 'tired': this.play('thud', { gain: 0.2, rate: 1.5 }); this.play('cloth', { gain: 0.2 }); break;
      case 'land': this.play('step', { gain: this.gear === 'heavy' ? 0.75 : 0.35, rate: 0.62, send: 0.12 }); if (this.gear === 'heavy') this.play('plate', { gain: 0.22, rate: 0.8, send: 0.12 }); break;
      case 'wisp': {
        // 続けて拾うほど、低い弦と吐息が一段ずつ上がる。旋律の邪魔をしない高さに留める
        this.wispRun = now - this.wispAt < 0.7 ? Math.min(4, this.wispRun + 1) : 0;
        this.wispAt = now;
        this.play('breath', { gain: 0.13, rate: 0.85 + this.wispRun * 0.07, pan: run.lane * 0.3, send: 0.35 });
        this.play('spic', { note: tone(c, 1 + this.wispRun), gain: 0.085, send: 0.5, pan: run.lane * 0.3 });
        break;
      }
      case 'perfect': this.slash(e.streak, run); break;
      case 'swing':
        this.play('whoosh', { gain: run.boss ? 0.42 : 0.24, rate: run.boss ? 0.55 : 0.85, send: 0.2 });
        if (run.boss && e.strike === 'slam') { this.play('boom', { gain: 0.6, send: 0.3 }); this.play('thud', { gain: 0.5, rate: 0.7, send: 0.3 }); }
        break;
      case 'evade': if (run.boss) this.play('clang', { note: 58, gain: 0.13, send: 0.3 }); break;
      case 'slain': this.play('breath', { gain: 0.34, rate: 0.7, at: now + 0.05, send: 0.7 }); this.play('thud', { gain: 0.22, at: now + 0.16, rate: 0.9 }); break;
      case 'blocked': this.play('clang', { note: 50, gain: 0.5, send: 0.5 }); this.play('thud', { gain: 0.5 }); break;
      case 'hurt':
        this.play('thud', { gain: 0.9 });
        this.play('plate', { gain: 0.4, rate: 0.7, send: 0.2 });
        this.play('clang', { note: 52, gain: 0.14, send: 0.3 });
        // 傷を負うと、耳がふさがったように曲がくぐもる
        this.tone.frequency.cancelScheduledValues(now);
        this.tone.frequency.setValueAtTime(420, now);
        this.tone.frequency.exponentialRampToValueAtTime(18000, now + 1.3);
        break;
      case 'bite': this.play('growl', { gain: 0.6, rate: 1.15, send: 0.3 }); break;
      case 'vial': voices('ooh', 1, 0.17, 1.4); this.play('breath', { gain: 0.3, rate: 0.8, send: 0.6 }); break;
      case 'lamp':
        this.play('bell', { note: c.bass + 24, gain: 0.3, send: 0.7 });
        voices('choir', 1, 0.16, 2);
        this.play('breath', { gain: 0.35, rate: 0.6, send: 0.7 });
        break;
      case 'fork': this.play('bell', { note: tone(c, 0), gain: 0.22, send: 0.7 }); voices('horn', 0, 0.14, 1.2); break;
      case 'stain': voices('choir', 1, 0.2, 1.6); this.play('breath', { gain: 0.5, rate: 0.55, send: 0.8 }); this.play('boom', { gain: 0.4, send: 0.3 }); break;
      case 'gate': this.play('growl', { gain: 0.7, rate: 0.6, send: 0.7 }); this.play('bell', { note: c.bass + 12, gain: 0.5, send: 0.8 }); this.play('boom', { gain: 0.7, send: 0.4 }); break;
      case 'boss':
        this.play('bell', { note: c.bass + 12, gain: 0.45, send: 0.8 });
        this.play('crash', { gain: 0.3, send: 0.5 });
        this.play('boom', { gain: 0.8, rate: 0.8, send: 0.4 });
        if (e.what !== 'stagger') this.play('growl', { gain: 0.7, rate: 0.55, send: 0.8 });
        if (e.what === 'dead') { voices('choir', 1, 0.3, 4.4); voices('brass', 0, 0.16, 3); }
        break;
      case 'oath': voices('choir', 1, 0.3, 2.4); this.play('bell', { note: tone(c, 0), gain: 0.4, send: 1 }); break;
      case 'dead':
        this.stopMusic(0.5);
        this.play('thud', { gain: 0.9, rate: 0.7 });
        this.play('plate', { gain: 0.4, rate: 0.6, at: now + 0.2, send: 0.4 });
        this.play('bell', { note: 38, gain: 0.55, at: now + 0.9, send: 1 });
        for (const n of [45, 50, 53, 57]) this.play('choir', { note: n, gain: 0.16, at: now + 1.0, dur: 3.4, rel: 0.7, send: 0.9 });
        for (const n of [38, 50]) this.play('strings', { note: n, gain: 0.16, at: now + 1.0, dur: 3.4, rel: 0.7, send: 0.7 });
        break;
      default: break;
    }
  }

  // ---- 篝火 ----
  startRest(): void {
    this.stopMusic(1.2);
    this.setLoop('wind', 0.11);
    this.setLoop('fire', 0.2);
    this.restNext = this.ctx.currentTime + 1.4;
    this.restBar = 0;
  }
  /** 篝火では、独奏のチェロと遠い声だけが鳴る */
  updateRest(): void {
    if (this.ctx.state !== 'running' || this.ctx.currentTime < this.restNext - 0.2) return;
    const bars = [
      { low: 38, pad: [57, 62], tune: [[62, 0, 2.4], [65, 2.4, 1.8]] }, { low: 34, pad: [58, 62], tune: [[65, 0, 1.4], [64, 1.4, 0.7], [62, 2.1, 2.1]] },
      { low: 43, pad: [58, 62], tune: [[58, 0, 2.1], [57, 2.1, 0.7], [55, 2.8, 1.4]] }, { low: 45, pad: [57, 61], tune: [[57, 0, 4]] },
      { low: 38, pad: [53, 57], tune: [[69, 0, 2.8], [67, 2.8, 1.4]] }, { low: 41, pad: [57, 60], tune: [[65, 0, 2.1], [60, 2.1, 2.1]] },
      { low: 43, pad: [55, 58], tune: [[62, 0, 1.4], [58, 1.4, 1.4], [55, 2.8, 1.4]] }, { low: 45, pad: [52, 57], tune: [[57, 0, 2.1], [61, 2.1, 2.1]] },
    ] as const;
    const b = bars[this.restBar % bars.length]!, at = this.restNext;
    for (const [i, n] of b.pad.entries()) this.play('ooh', { note: n, gain: 0.075, at, dur: 4.1, rel: 0.6, pan: i - 0.5, send: 0.8 });
    this.play('strings', { note: b.low + 12, gain: 0.09, at, dur: 4.1, rel: 0.5, send: 0.6 });
    // 最初のひと巡りは、旋律を伏せておく
    if (this.restBar >= 2) for (const [n, t, d] of b.tune) this.play('cello', { note: n, gain: 0.15, at: at + t, dur: d * 0.97, rel: 0.2, send: 0.7 });
    if (this.restBar % 4 === 0) this.play('bell', { note: 38, gain: 0.08, at, send: 1 });
    this.restBar++;
    this.restNext += 4.2;
  }
  ui(kind: 'move' | 'ok' | 'level' | 'no'): void {
    if (kind === 'move') this.play('cloth', { gain: 0.16, rate: 1.4 });
    else if (kind === 'ok') { this.play('taiko', { gain: 0.26, rate: 0.8, send: 0.5 }); this.play('edge', { gain: 0.07, send: 0.5 }); }
    else if (kind === 'no') this.play('thud', { gain: 0.24, rate: 1.4 });
    else {
      this.play('boom', { gain: 0.4, send: 0.5 });
      for (const n of [50, 57, 62, 65]) this.play('choir', { note: n, gain: 0.13, dur: 1.2, rel: 0.5, send: 0.8 });
    }
  }
}
