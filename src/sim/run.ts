import * as C from './config.ts';
import { aim, Boss, BOSSES } from './boss.ts';
import type { BossAttack } from './boss.ts';
import { LANES, makeCourse, SECTIONS } from './level.ts';
import type { Course, EnemySpec, ForkArm, Lane, Level, Strike } from './level.ts';
import type { Dir } from './path.ts';
import { offerRelics } from './relics.ts';
import type { RelicId } from './relics.ts';
import { makeRng } from './rng.ts';
import type { Rng } from './rng.ts';
import type { Cue } from './cue.ts';
import { ashRatio, healRatio, maxHp, maxStamina, power } from './stats.ts';
import type { Stats } from './stats.ts';

export type Verb = 'left' | 'right' | 'jump' | 'roll';
type Evade = { verb: 'side' | 'jump' | 'roll'; at: number; from: Lane };
export type Stain = { area: number; s: number; ash: number };
export type FoeState = 'waiting' | 'slain' | 'passed';
export type Foe = { spec: EnemySpec; state: FoeState; lane: Lane; locked: boolean; doneAt: number };

export type GameEvent =
  | { t: 'verb'; verb: Verb }
  | { t: 'tired' }
  | { t: 'land' }
  | { t: 'turned'; dir: Dir }
  | { t: 'fork'; dir: Dir; arm: ForkArm }
  | { t: 'wisp'; y: number }
  | { t: 'ash'; amount: number }
  | { t: 'perfect'; streak: number; strike: Strike }
  | { t: 'evade' }
  | { t: 'slain'; foe: Foe }
  | { t: 'hurt'; amount: number; cause: string; need: Need }
  | { t: 'blocked' }
  | { t: 'bite' }
  | { t: 'vial' }
  | { t: 'lamp'; banked: number }
  | { t: 'message'; text: string; hint?: string }
  | { t: 'stain'; ash: number }
  | { t: 'gate' }
  | { t: 'swing'; strike: Strike }
  | { t: 'boss'; what: 'phase' | 'stagger' | 'dead' }
  | { t: 'oath' }
  | { t: 'haul' }
  | { t: 'dead'; cause: string; fell: boolean; need: Need }
  | { t: 'areaClear' };

/** どう動けば避けられたか */
export type Need = Cue['need'] | null;
const NEED = { high: 'roll', low: 'jump', slam: 'side', wall: 'side', pit: 'jump' } as const;

export const GRACE_MAX = 8;
export const GRACE_STEP = 0.05;
const FOE_NAME = { thrall: '亡者', knight: '参道の騎士', hound: '痩せた犬' } as const;

export type RunOptions = {
  area: number; cycle: number; seed: number; stats: Stats; stain: Stain | null; tutorial: boolean;
  /** 霧の門の手前から始める */
  shortcut?: boolean;
  /** 灯の加護。同じ区域で倒れた数だけ、受ける傷が軽くなる */
  grace?: number;
};

export class Run {
  readonly stats: Stats;
  readonly cycle: number;
  readonly seed: number;
  area: number;
  course: Course;
  events: GameEvent[] = [];

  s = 0;
  time = 0;
  lane: Lane = 0;
  x = 0;
  private xFrom = 0;
  private laneT: number = C.LANE_TIME;
  y = 0;
  act: 'run' | 'jump' | 'roll' = 'run';
  actT = 0;
  private buffered: { verb: 'jump' | 'roll'; until: number } | null = null;
  private lastEvade: Evade | null = null;

  hp: number;
  stamina: number;
  private staminaWait = 0;
  rally = 0; // 取り戻せる体力の上限(hp より上の分)
  private rallyT = 0;
  vials: number;
  invuln = 0;
  beastT = 0;
  private shieldUp = true;
  private oathUp = true;
  relics: RelicId[] = [];
  dead = false;
  /** この地点まで、穴の縁を這い上がっている */
  private haulUntil = 0;

  carried = 0; // 死ねば落とす
  banked = 0; // 灯に預けた分。死んでも残る
  earned = 0;
  wispCount = 0;
  perfects = 0;
  streak = 0;
  bestStreak = 0;
  slain = 0;
  travelled = 0; // 前の区域までに走った距離
  bossesDown = 0;

  foes: Foe[] = [];
  taken = new Set<object>(); // 拾った遺灰
  boss: Boss | null = null;
  stain: Stain | null;
  private nextTurn = 0;
  private armed = false;
  private iHaz = 0;
  private iFoe = 0;
  private iWisp = 0;
  private iMsg = 0;
  private iLamp = 0;
  private clearAt = Infinity;
  private r: Rng;
  private readonly grace: number;
  readonly shortcut: boolean;

  constructor(o: RunOptions) {
    this.grace = Math.min(GRACE_MAX, o.grace ?? 0);
    this.shortcut = o.shortcut ?? false;
    this.stats = o.stats;
    this.cycle = o.cycle;
    this.seed = o.seed;
    this.area = o.area;
    this.stain = o.stain;
    this.r = makeRng(o.seed ^ 0x5bd1e995);
    // 途中の灯から発つ者には、飛ばした区域のぶんだけ遺物を渡す
    for (let i = 0; i < o.area + (this.shortcut ? 1 : 0); i++) this.relics.push(offerRelics(this.r, this.relics)[0]);
    this.hp = maxHp(o.stats);
    this.stamina = maxStamina(o.stats);
    this.vials = this.maxVials;
    this.course = this.build(o.tutorial, this.shortcut ? SECTIONS - 1 : 0);
    this.syncFoes();
  }
  private build(tutorial: boolean, from: number): Course {
    return makeCourse({ area: this.area, cycle: this.cycle, seed: this.seed, tutorial, from, owned: this.relics });
  }

  get level(): Level { return this.course.level; }
  get beat(): number { return this.s / C.BEAT_M; }
  get beatSec(): number { return 60 / this.level.bpm; }
  get maxHp(): number { return maxHp(this.stats); }
  get maxStamina(): number { return maxStamina(this.stats); }
  get maxVials(): number { return C.VIALS + (this.has('drop') ? 1 : 0); }
  get distance(): number { return this.travelled + this.s; }
  get jumpTime(): number { return C.JUMP_BEATS * this.beatSec; }
  get rollTime(): number { return C.ROLL_BEATS * this.beatSec; }
  get hauling(): boolean { return this.s < this.haulUntil; }
  get low(): boolean { return this.act === 'roll' && this.actT >= C.ROLL_LOW_FROM; }
  get score(): number { return Math.floor(this.distance + this.earned + this.perfects * 25 + this.bossesDown * 1000); }
  has(id: RelicId): boolean { return this.relics.includes(id); }
  /** 曲がり損ねて角を直進しているあいだの行き過ぎた距離。曲がっていれば 0 */
  get overrun(): number {
    const c = this.cornerS;
    return c !== null && !this.armed && this.s > c ? this.s - c : 0;
  }
  private get cornerS(): number | null {
    return this.level.turns[this.nextTurn]?.s ?? this.level.fork?.s ?? null;
  }
  /** いま左右の入力が「曲がる」になるか */
  get canTurn(): boolean {
    const c = this.cornerS;
    return c !== null && !this.armed && this.s >= c - C.TURN_EARLY && this.s <= c + C.TURN_LATE;
  }

  private emit(e: GameEvent): void { this.events.push(e); }
  private syncFoes(): void {
    for (let i = this.foes.length; i < this.level.enemies.length; i++) {
      const spec = this.level.enemies[i]!;
      this.foes.push({ spec, state: 'waiting', lane: spec.lane, locked: spec.strike !== 'slam', doneAt: 0 });
    }
  }

  // ---- 入力 ----
  input(verb: Verb): void {
    if (this.dead) return;
    if (verb === 'left' || verb === 'right') this.sideways(verb === 'left' ? -1 : 1);
    else this.commit(verb);
  }
  private sideways(dir: Dir): void {
    if (this.canTurn) {
      const t = this.level.turns[this.nextTurn];
      if (!t) { this.takeFork(dir); return; }
      if (t.dir === dir) {
        this.armed = true;
        this.emit({ t: 'turned', dir });
        return;
      }
    }
    const to = this.lane + dir;
    if (to < -1 || to > 1) return;
    this.lastEvade = { verb: 'side', at: this.time, from: this.lane };
    this.lane = to as Lane;
    this.xFrom = this.x;
    this.laneT = 0;
    this.emit({ t: 'verb', verb: dir === -1 ? 'left' : 'right' });
  }
  private takeFork(dir: Dir): void {
    const arm = this.course.choose(dir, this.relics);
    this.relics.push(arm.relic);
    if (arm.relic === 'drop') this.vials++;
    if (arm.route === 'pilgrim') this.vials = this.maxVials;
    this.syncFoes();
    this.armed = true;
    this.emit({ t: 'turned', dir });
    this.emit({ t: 'fork', dir, arm });
  }
  private commit(verb: 'jump' | 'roll'): void {
    // 空中での伏せは急降下になる。地上で動作中なら、終わりぎわの入力だけ覚えておく
    if (this.act !== 'run' && !(this.act === 'jump' && verb === 'roll')) {
      this.buffered = { verb, until: this.time + C.INPUT_BUFFER };
      return;
    }
    if (this.stamina <= 0) {
      this.emit({ t: 'tired' });
      return;
    }
    this.stamina -= C.COST[verb];
    this.staminaWait = C.STAMINA_DELAY;
    this.act = verb;
    this.actT = 0;
    this.lastEvade = { verb, at: this.time, from: this.lane };
    this.emit({ t: 'verb', verb });
  }

  // ---- 1刻み ----
  tick(): void {
    if (this.dead) return;
    const dt = C.TICK;
    this.time += dt;
    this.s += this.level.speed * dt;
    this.move(dt);
    this.recover(dt);
    this.corner();
    this.pickups();
    this.lamps();
    this.hazards();
    if (!this.dead) this.fight();
    if (!this.dead) this.arena();
  }

  private move(dt: number): void {
    if (this.laneT < C.LANE_TIME) {
      this.laneT = Math.min(C.LANE_TIME, this.laneT + dt);
      const k = this.laneT / C.LANE_TIME;
      this.x = this.xFrom + (this.lane * C.LANE_W - this.xFrom) * (1 - (1 - k) ** 2);
    }
    this.actT += dt;
    if (this.act === 'jump') {
      const k = this.actT / this.jumpTime;
      this.y = Math.max(0, 4 * C.JUMP_H * k * (1 - k));
      if (k >= 1) this.finish(true);
    } else if (this.act === 'roll') {
      this.y = Math.max(0, this.y - 16 * dt);
      if (this.actT >= this.rollTime) this.finish(false);
    }
  }
  private finish(landed: boolean): void {
    this.act = 'run';
    this.actT = 0;
    this.y = 0;
    if (landed) this.emit({ t: 'land' });
    const b = this.buffered;
    this.buffered = null;
    if (b && b.until >= this.time) this.commit(b.verb);
  }
  private recover(dt: number): void {
    this.invuln = Math.max(0, this.invuln - dt);
    this.beastT = Math.max(0, this.beastT - dt);
    if (this.staminaWait > 0) this.staminaWait -= dt;
    else if (this.act === 'run') {
      this.stamina = Math.min(this.maxStamina, this.stamina + C.STAMINA_REGEN * (this.has('lung') ? 1.4 : 1) * dt);
    }
    if (this.rallyT > 0) {
      this.rallyT -= dt;
      if (this.rallyT <= 0) this.rally = 0;
    }
  }

  private corner(): void {
    const c = this.cornerS;
    if (c === null) return;
    if (this.armed) {
      if (this.s >= c) {
        this.nextTurn++;
        this.armed = false;
      }
      return;
    }
    if (this.s <= c + C.TURN_LATE) return;
    // 曲がり損ね。壁に叩きつけられ、開いているほうへ弾かれる
    this.streak = 0;
    this.damage(C.DMG.crash * this.trapRatio, '曲がり角の壁', false, 'side');
    if (this.dead) return;
    if (this.level.fork) this.takeFork(this.r() < 0.5 ? -1 : 1);
    this.nextTurn++;
    this.armed = false;
  }
  private get trapRatio(): number { return this.has('bone') ? 0.5 : 1; }

  private pickups(): void {
    const reach = this.has('hand') ? 3 : 1.05;
    const ws = this.level.wisps;
    while (this.iWisp < ws.length && ws[this.iWisp]!.s <= this.s) {
      const w = ws[this.iWisp++]!;
      if (Math.abs(this.x - w.lane * C.LANE_W) > reach || Math.abs(this.y + 0.8 - w.y) > 1.35) continue;
      this.taken.add(w);
      this.wispCount++;
      this.gain(C.REWARD.wisp);
      this.emit({ t: 'wisp', y: w.y });
    }
    const st = this.stain;
    if (st && st.area === this.area && this.s >= this.stainS(st)) {
      this.stain = null;
      this.carried += st.ash;
      this.emit({ t: 'stain', ash: st.ash });
    }
    const ms = this.level.messages;
    while (this.iMsg < ms.length && ms[this.iMsg]!.s <= this.s + 6) {
      const m = ms[this.iMsg++]!;
      this.emit(m.hint ? { t: 'message', text: m.text, hint: m.hint } : { t: 'message', text: m.text });
    }
  }
  /** 道は毎回変わるので、落とし物の場所は距離で決める。門を越える分は門の手前に寄せる */
  stainS(st: Stain): number {
    return this.level.gate === null ? st.s : Math.min(st.s, this.level.gate - 12);
  }
  private gain(base: number): void {
    const n = Math.round(base * ashRatio(this.stats) * (this.has('greed') ? 1.5 : 1) * (1 + 0.1 * Math.min(10, this.streak)));
    this.carried += n;
    this.earned += n;
    if (base > C.REWARD.wisp) this.emit({ t: 'ash', amount: n });
  }
  private lamps(): void {
    if (this.iLamp >= this.level.lamps.length || this.s < this.level.lamps[this.iLamp]!) return;
    const first = this.iLamp === 0;
    this.iLamp++;
    this.shieldUp = true;
    const banked = this.carried;
    this.banked += banked;
    this.carried = 0;
    if (first) return; // 出発点の灯では何も起こさない
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.3);
    this.emit({ t: 'lamp', banked });
  }

  private hazards(): void {
    const hs = this.level.hazards;
    while (this.iHaz < hs.length) {
      const h = hs[this.iHaz]!;
      if (this.s < h.s) return;
      if (h.kind === 'pit') {
        if (this.s <= h.s + h.len) {
          const over = h.lanes.some((l) => Math.abs(this.x - l * C.LANE_W) < 0.8);
          if (over && this.y <= 0 && !this.hauling) this.fall(h.s + h.len, h.lanes.length === LANES.length ? 'jump' : 'side');
          return;
        }
      } else {
        const hit = h.kind === 'wall' ? h.lanes.some((l) => Math.abs(this.x - l * C.LANE_W) < 1)
          : h.kind === 'low' ? this.y < 0.5
          : !this.low;
        if (hit && this.invuln <= 0) {
          this.damage(C.DMG.obstacle * this.trapRatio, h.kind === 'high' ? (h.blade ? '振り子の刃' : '落とし格子') : '崩れた石', true, NEED[h.kind]);
          if (this.dead) return;
        }
      }
      this.iHaz++;
    }
  }
  /** 落ちても即死ではなく、深手を負って縁を這い上がる。曲とずれるので位置は飛ばさない。 */
  private fall(exit: number, need: Need): void {
    this.haulUntil = exit + 1;
    this.damage(C.DMG.fall, '奈落', false, need);
    if (!this.dead) this.emit({ t: 'haul' });
  }
  private saveByOath(): void {
    this.oathUp = false;
    this.hp = Math.round(this.maxHp * 0.4);
    this.invuln = 1.6;
    this.emit({ t: 'oath' });
  }

  /** 攻撃が届いた瞬間の判定。敵にも強敵にも同じ規則を使う。 */
  private judge(strike: Strike, lanes: readonly Lane[] | null): 'hit' | 'perfect' | 'evade' | 'clear' {
    const inLanes = lanes === null || lanes.some((l) => Math.abs(this.x - l * C.LANE_W) < 1);
    const e = this.lastEvade;
    const window = C.CONTACT_LAG * this.beatSec + C.PERFECT_EARLY + (this.has('knell') ? 0.06 : 0);
    const fresh = e !== null && this.time - e.at <= window;
    if (!inLanes) {
      const slipped = fresh && e.verb === 'side' && lanes!.includes(e.from);
      return slipped ? 'perfect' : 'clear';
    }
    const dodged = strike === 'high' ? this.low : strike === 'low' ? this.y > 0.45 : false;
    if (dodged) return fresh && e.verb === (strike === 'high' ? 'roll' : 'jump') ? 'perfect' : 'evade';
    return this.invuln > 0 ? 'clear' : 'hit';
  }
  private onPerfect(strike: Strike): void {
    this.perfects++;
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.stamina = Math.min(this.maxStamina, Math.max(0, this.stamina) + 22);
    const back = Math.min(this.rally, 14);
    this.rally -= back;
    this.hp = Math.min(this.maxHp, this.hp + back + (this.has('fang') ? 4 : 0));
    this.emit({ t: 'perfect', streak: this.streak, strike });
  }

  private fight(): void {
    const lockAhead = C.LOCK_BEATS * C.BEAT_M;
    for (let i = this.iFoe; i < this.foes.length; i++) {
      const f = this.foes[i]!;
      if (f.spec.s - this.s > lockAhead) break;
      if (!f.locked) {
        f.locked = true;
        f.lane = aim(this.lane, false, this.r)[0]!;
      }
      if (this.s < f.spec.s) continue;
      this.iFoe = i + 1;
      f.doneAt = this.time;
      this.emit({ t: 'swing', strike: f.spec.strike });
      const wide = f.spec.type === 'knight' && f.spec.strike !== 'slam';
      const res = this.judge(f.spec.strike, wide ? null : [f.lane]);
      f.state = res === 'perfect' ? 'slain' : 'passed';
      if (res === 'perfect') {
        this.slain++;
        this.onPerfect(f.spec.strike);
        this.gain(C.REWARD[f.spec.type]);
        this.emit({ t: 'slain', foe: f });
      } else if (res === 'evade') this.emit({ t: 'evade' });
      else if (res === 'hit') {
        this.damage(C.DMG[f.spec.type], FOE_NAME[f.spec.type], true, NEED[f.spec.strike]);
        if (this.dead) return;
      }
    }
  }

  private arena(): void {
    const gate = this.level.gate;
    if (gate === null || this.s < gate) return;
    if (!this.boss) {
      this.boss = new Boss(this.area, this.cycle, this.beat, this.r);
      this.emit({ t: 'gate' });
      return;
    }
    if (this.boss.mode === 'dead') {
      if (this.beat >= this.clearAt) {
        this.clearAt = Infinity;
        this.emit({ t: 'areaClear' });
      }
      return;
    }
    const a = this.boss.update(this.beat, this.lane);
    if (a) this.answer(this.boss, a);
  }
  private answer(boss: Boss, a: BossAttack): void {
    this.emit({ t: 'swing', strike: a.strike });
    const res = this.judge(a.strike, a.strike === 'slam' ? a.lanes : null);
    if (res === 'hit') {
      boss.hurtPlayer();
      this.damage(C.DMG.boss, BOSSES[this.area]!.name, true, NEED[a.strike]);
      return;
    }
    // 列を外して避けた縦斬りも、強敵には一太刀返せる
    const kind = res === 'perfect' ? 'perfect' : 'evade';
    if (kind === 'perfect') this.onPerfect(a.strike);
    else this.emit({ t: 'evade' });
    const what = boss.strike(kind, power(this.stats) * (this.has('blade') ? 1.3 : 1), this.beat);
    if (what === 'none') return;
    this.emit({ t: 'boss', what });
    if (what === 'dead') {
      this.bossesDown++;
      this.gain(C.BOSS_REWARD[this.area]!);
      this.clearAt = Math.ceil((this.beat + 10) / 4) * 4;
    }
  }

  private damage(base: number, cause: string, canBlock: boolean, need: Need): void {
    this.streak = 0;
    if (canBlock && this.has('shield') && this.shieldUp) {
      this.shieldUp = false;
      this.invuln = C.HURT_INVULN;
      this.emit({ t: 'blocked' });
      return;
    }
    let amount = base * C.AREA_DMG[this.area]! * (1 + 0.2 * this.cycle) * (this.has('greed') ? 1.2 : 1) * (1 - this.grace * GRACE_STEP);
    if (this.beastT > 0 && !this.has('incense')) {
      amount += C.DMG.beast;
      this.emit({ t: 'bite' });
    }
    amount = Math.round(amount);
    this.hp -= amount;
    this.invuln = C.HURT_INVULN;
    this.beastT = C.BEAST_TIME;
    this.rally = Math.round(amount * (this.has('cloak') ? 1 : 0.7));
    this.rallyT = C.RALLY_TIME;
    this.emit({ t: 'hurt', amount, cause, need });
    if (this.hp <= 0) {
      if (this.has('oath') && this.oathUp) this.saveByOath();
      else this.die(cause, this.hauling, need);
    } else if (this.hp < this.maxHp * C.VIAL_AT && this.vials > 0) {
      this.vials--;
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * healRatio(this.stats));
      this.emit({ t: 'vial' });
    }
  }
  private die(cause: string, fell: boolean, need: Need): void {
    this.hp = 0;
    this.dead = true;
    this.stain = this.drop();
    this.emit({ t: 'dead', cause, fell, need });
  }
  /** いま倒れたら残る落とし物。次の挑戦でも必ず通る場所(霧の門の手前)に置く */
  drop(): Stain | null {
    if (this.carried <= 0) return null;
    const gate = this.level.gate;
    const s = gate !== null ? Math.min(this.s, gate - 12) : this.s;
    return { area: this.area, s: Math.max(20, s), ash: this.carried };
  }
  /** 自分から挑戦をやめる。倒れたのと同じ扱い */
  abandon(): void {
    if (!this.dead) this.die('諦め', false, null);
  }

  /** 強敵を倒したあと、休息を挟んで次の区域へ */
  nextArea(): void {
    this.travelled += this.s;
    this.area++;
    this.s = 0;
    this.haulUntil = 0;
    this.lane = 0;
    this.x = this.xFrom = 0;
    this.y = 0;
    this.act = 'run';
    this.actT = 0;
    this.buffered = null;
    this.boss = null;
    this.foes = [];
    this.taken.clear();
    this.nextTurn = this.iHaz = this.iFoe = this.iWisp = this.iMsg = this.iLamp = 0;
    this.armed = false;
    this.shieldUp = true;
    this.beastT = this.rally = this.rallyT = 0;
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.vials = this.maxVials;
    this.course = this.build(false, 0);
    this.syncFoes();
  }
}
