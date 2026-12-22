import { AREA_BPM, BEAT_M, CONTACT_LAG, CYCLE_BPM } from './config.ts';
import { Path } from './path.ts';
import type { Dir, Turn } from './path.ts';
import { offerRelics } from './relics.ts';
import type { RelicId } from './relics.ts';
import { makeRng, pick } from './rng.ts';
import type { Rng } from './rng.ts';

export type Lane = -1 | 0 | 1;
export const LANES: readonly Lane[] = [-1, 0, 1];
export type EnemyKind = 'thrall' | 'knight' | 'hound';
/** high=横薙ぎ(伏せる) low=足払い(跳ぶ) slam=縦(横へ) */
export type Strike = 'high' | 'low' | 'slam';
export type Hint = 'side' | 'jump' | 'roll' | 'turn';

export type Hazard =
  | { kind: 'pit'; s: number; len: number; lanes: readonly Lane[] }
  | { kind: 'low'; s: number }
  | { kind: 'high'; s: number; blade: boolean }
  | { kind: 'wall'; s: number; lanes: readonly Lane[] };
export type EnemySpec = { s: number; type: EnemyKind; lane: Lane; strike: Strike };
export type Wisp = { s: number; lane: Lane; y: number };
export type Message = { s: number; text: string; hint?: Hint };

export const ROUTES = {
  grave: { name: '盗掘坑', text: '遺灰が多い。敵も多い' },
  pilgrim: { name: '巡礼路', text: '敵が少ない。灯瓶が補充される' },
  gallows: { name: '処刑場通り', text: '騎士が多い。遺灰を多く落とす' },
  ruin: { name: '崩落した回廊', text: '敵はいない。罠が多い' },
} as const;
export const ROUTE_GLYPH: Record<keyof typeof ROUTES, string> = { grave: '墓', pilgrim: '祈', gallows: '刑', ruin: '崩' };
export type RouteId = keyof typeof ROUTES;
export type ForkArm = { route: RouteId; relic: RelicId };
export type Fork = { s: number; left: ForkArm; right: ForkArm };

export type Level = {
  area: number;
  cycle: number;
  bpm: number;
  speed: number;
  path: Path;
  turns: Turn[];
  hazards: Hazard[];
  enemies: EnemySpec[];
  wisps: Wisp[];
  messages: Message[];
  /** 区間の始まり。通ると持っている遺灰が灯に預けられる */
  lamps: number[];
  /** まだ選ばれていない分かれ道 */
  fork: Fork | null;
  /** 選び終えた分かれ道。描画が両側の口を残すために使う */
  forks: { s: number; dir: Dir }[];
  /** 霧の門(強敵の間の入口)。最後の区間ができるまで null */
  gate: number | null;
};

export const SECTIONS = 3;
const others = (lane: Lane): Lane[] => LANES.filter((l) => l !== lane);

/** b は常に「押すべき拍」を指す。実際の接触はその半拍あと。 */
class Builder {
  b: number;
  heading: -1 | 0 | 1 = 0;
  lane: Lane = 0;
  route: RouteId | null = null;
  readonly level: Level;
  readonly r: Rng;
  constructor(level: Level, r: Rng, b: number) {
    this.level = level;
    this.r = r;
    this.b = b;
  }
  private at(beat: number): number {
    return beat * BEAT_M;
  }
  get contact(): number {
    return this.at(this.b + CONTACT_LAG);
  }
  wait(beats: number): this {
    this.b += beats;
    return this;
  }
  /** 行き先の列へ導く遺灰。八分音符の上に並ぶので、拾うと分散和音になる */
  trail(lane: Lane, fromBeat: number, toBeat: number, y = 0.85): void {
    for (let b = fromBeat; b <= toBeat + 0.01; b += 0.5) this.level.wisps.push({ s: this.at(b), lane, y });
    this.lane = lane;
  }
  wall(open: Lane): this {
    this.level.hazards.push({ kind: 'wall', s: this.contact, lanes: others(open) });
    this.trail(open, this.b + 0.5, this.b + 1.5);
    return this;
  }
  low(): this {
    this.level.hazards.push({ kind: 'low', s: this.at(this.b + 0.6) });
    this.hop();
    return this;
  }
  high(blade = false): this {
    this.level.hazards.push({ kind: 'high', s: this.contact, blade });
    this.trail(this.lane, this.b + 0.5, this.b + 1, 0.4);
    return this;
  }
  pit(): this {
    this.level.hazards.push({ kind: 'pit', s: this.at(this.b + 0.27), len: BEAT_M * 0.68, lanes: LANES });
    this.hop();
    return this;
  }
  /** 一列だけ残して崩れた床 */
  ledge(open: Lane, beats: number): this {
    this.level.hazards.push({ kind: 'pit', s: this.contact, len: beats * BEAT_M, lanes: others(open) });
    this.trail(open, this.b + 0.5, this.b + 0.5 + beats);
    this.b += beats;
    return this;
  }
  private hop(): void {
    for (const k of [0.25, 0.625, 1]) {
      this.level.wisps.push({ s: this.at(this.b + k), lane: this.lane, y: 1 + 1.3 * (1 - ((k - 0.625) / 0.625) ** 2) });
    }
  }
  foe(type: EnemyKind, strike: Strike, lane: Lane = this.lane): this {
    this.level.enemies.push({ s: this.contact, type, strike, lane });
    return this;
  }
  say(text: string, hint?: Hint): this {
    this.level.messages.push(hint ? { s: this.at(this.b), text, hint } : { s: this.at(this.b), text });
    return this;
  }
  /** 向きを -1..1 に留めるので、道が自分自身と交わることはない */
  turn(): this {
    const dir: Dir = this.heading === 0 ? (this.r() < 0.5 ? -1 : 1) : this.heading === 1 ? -1 : 1;
    this.heading = (this.heading + dir) as -1 | 0 | 1;
    addTurn(this.level, { s: this.at(this.b), dir });
    this.b += 1;
    return this;
  }
}
function addTurn(level: Level, t: Turn): void {
  level.turns.push(t);
  level.path.add(t);
}

type Pattern = {
  beats: 2 | 4; // 次の拍まで含めた長さ
  /** 押す拍の並び。同じ並びを続けて使い、曲の節のように繰り返す */
  hits: string;
  min: number; // 難しさがこの値を超えてから出る
  w: Partial<Record<RouteId, number>> & { base: number };
  run: (b: Builder) => void;
};
const newLane = (b: Builder): Lane => pick(b.r, others(b.lane));
const FOE = { ruin: 0, pilgrim: 0.5, grave: 1.6 };
const KNIGHT = { ruin: 0, pilgrim: 0.3, gallows: 3.2 };
const TRAP = { ruin: 2, gallows: 0.6 };

const PATTERNS: readonly Pattern[] = ([
  { beats: 2, min: 0, w: { base: 3, ...TRAP }, run: (b) => b.wall(newLane(b)) },
  { beats: 2, min: 0, w: { base: 2, ...TRAP }, run: (b) => b.low() },
  { beats: 2, min: 0, w: { base: 2, ...TRAP }, run: (b) => b.high() },
  { beats: 2, min: 0, w: { base: 2.4, ...TRAP }, run: (b) => b.pit() },
  { beats: 2, min: 0, w: { base: 3, ...FOE }, run: (b) => b.foe('thrall', 'high') },
  { beats: 4, min: 0, w: { base: 1.6, ...FOE }, run: (b) => b.foe('thrall', 'high').wait(2).foe('thrall', 'high') },
  { beats: 4, min: 0.1, w: { base: 1.8, ...TRAP }, run: (b) => b.ledge(newLane(b), 2) },
  { beats: 2, min: 0.1, w: { base: 1.8, ...TRAP }, run: (b) => b.high(true) },
  { beats: 2, min: 0.12, w: { base: 2.2, ...FOE }, run: (b) => b.foe('hound', 'slam') },
  { beats: 4, min: 0.15, w: { base: 1.6, ...FOE }, run: (b) => b.wall(newLane(b)).wait(2).foe('thrall', 'high') },
  { beats: 2, min: 0.2, w: { base: 1.5, ...KNIGHT }, run: (b) => b.foe('knight', 'high', 0) },
  { beats: 2, min: 0.25, w: { base: 1.5, ...KNIGHT }, run: (b) => b.foe('knight', 'low', 0) },
  { beats: 2, min: 0.3, w: { base: 1.5, ...KNIGHT }, run: (b) => b.foe('knight', 'slam', 0) },
  // ここから下は、裏拍や付点を使う「節回し」
  { beats: 4, min: 0.25, w: { base: 1.6, ...TRAP }, run: (b) => b.high().wait(1.5).low() },
  { beats: 4, min: 0.3, w: { base: 1.6, ...TRAP }, run: (b) => b.wall(newLane(b)).wait(1).wall(newLane(b)).wait(1).wall(newLane(b)) },
  { beats: 4, min: 0.35, w: { base: 1.5, ...TRAP }, run: (b) => b.pit().wait(1.5).high(true) },
  { beats: 4, min: 0.35, w: { base: 1.6, ...FOE }, run: (b) => b.foe('hound', 'slam').wait(1.5).foe('hound', 'slam') },
  { beats: 4, min: 0.45, w: { base: 1.5, ...KNIGHT }, run: (b) => b.foe('knight', 'high', 0).wait(2).foe('knight', 'low', 0) },
  { beats: 4, min: 0.5, w: { base: 1.4, ...TRAP }, run: (b) => b.wall(newLane(b)).wait(1).pit().wait(1.5).high() },
  { beats: 4, min: 0.55, w: { base: 1.4, ...KNIGHT }, run: (b) => b.foe('knight', 'slam', 0).wait(1.5).foe('knight', 'high', 0) },
  { beats: 4, min: 0.6, w: { base: 1.3, ...TRAP }, run: (b) => b.ledge(newLane(b), 1).wait(0.5).high(true) },
  // 3・3・2。太鼓と同じ並びで、押すたびに体が前へ出る
  { beats: 4, min: 0.1, w: { base: 1.6, ...TRAP }, run: (b) => b.low().wait(1.5).low() },
  { beats: 4, min: 0.1, w: { base: 1.6, ...FOE }, run: (b) => b.foe('thrall', 'high').wait(1.5).foe('thrall', 'high') },
  { beats: 4, min: 0.22, w: { base: 1.8, ...TRAP }, run: (b) => b.high().wait(1.5).low().wait(1.5).wall(newLane(b)) },
  { beats: 4, min: 0.26, w: { base: 1.8, ...FOE }, run: (b) => b.foe('thrall', 'high').wait(1.5).foe('thrall', 'high').wait(1.5).wall(newLane(b)) },
] satisfies Omit<Pattern, 'hits'>[]).map((p) => ({ ...p, hits: hitsOf(p.run) }));

/** 一度空の道で動かして、どの拍で押すことになるかを調べる */
function hitsOf(run: Pattern['run']): string {
  const at: number[] = [];
  const probe = new Builder(emptyLevel(0, 0, 120), makeRng(1), 0);
  for (const k of ['wall', 'low', 'high', 'pit', 'ledge', 'foe'] as const) {
    const real = probe[k] as (...a: unknown[]) => Builder;
    (probe as unknown as Record<string, unknown>)[k] = (...a: unknown[]): Builder => { at.push(probe.b); return real.apply(probe, a); };
  }
  run(probe);
  return at.join(' ');
}
function emptyLevel(area: number, cycle: number, bpm: number): Level {
  return {
    area, cycle, bpm, speed: (BEAT_M * bpm) / 60, path: new Path(),
    turns: [], hazards: [], enemies: [], wisps: [], messages: [], lamps: [], fork: null, forks: [], gate: null,
  };
}

/** 三小節ぶんの障害。一小節目の節を二小節目でなぞり、三小節目で変える(問い・問い・答え) */
function phrase(b: Builder, diff: number): void {
  const choose = (beats: 2 | 4, ok: (p: Pattern) => boolean, avoid: readonly Pattern[]): Pattern | null => {
    const weight = (p: Pattern): number => p.w.base * (b.route === null ? 1 : (p.w[b.route] ?? 1)) * (avoid.includes(p) ? 0.15 : 1);
    const usable = PATTERNS.filter((p) => p.beats === beats && p.min <= diff && ok(p) && weight(p) > 0);
    let roll = b.r() * usable.reduce((n, p) => n + weight(p), 0);
    for (const p of usable) if ((roll -= weight(p)) <= 0) return p;
    return usable.at(-1) ?? null;
  };
  const any = (): boolean => true;
  /** 一小節ぶん。二拍の型を二つ並べたものも、ひとつの節とみなす */
  const cell = (hits: string | null, not: string | null, avoid: readonly Pattern[]): Pattern[] => {
    const pair = (): Pattern[] => { const p = choose(2, any, avoid)!; return [p, choose(2, any, [...avoid, p])!]; };
    if (hits === '0 2') return pair();
    const one = choose(4, (p) => (hits === null || p.hits === hits) && p.hits !== not, avoid);
    return one && (hits !== null || not === '0 2' || b.r() < 0.35 + diff) ? [one] : pair();
  };
  const name = (c: readonly Pattern[]): string => (c.length === 2 ? '0 2' : c[0]!.hits);
  const ask = cell(null, null, []), again = cell(name(ask), null, ask), answer = cell(null, name(ask), [...ask, ...again]);
  for (const c of [ask, again, answer]) for (const p of c) {
    const start = b.b;
    p.run(b);
    b.b = start + p.beats;
  }
}

/** 初めての一区間だけは手で置く。床の言葉と地形で操作を一つずつ教える。 */
function tutorial(b: Builder): void {
  b.say('この先、行き止まり　横へ動け', 'side').wait(3).wall(1).wait(2).wall(-1).wait(2).wall(0).wait(3);
  b.say('この先、落とし穴　跳べ', 'jump').wait(3).pit().wait(2).low().wait(3);
  b.say('この先、頭上注意　伏せろ', 'roll').wait(3).high().wait(2).high().wait(2);
  b.say('この先、曲がり角', 'turn').wait(3).turn().wait(2);
  b.say('この先、敵　輪が重なったら伏せろ', 'roll').wait(3).foe('thrall', 'high').wait(3).foe('thrall', 'high').wait(3);
  b.say('縦斬りは、横へ', 'side').wait(3).foe('hound', 'slam').wait(3).foe('hound', 'slam').wait(3);
  b.say('足払いは、跳べ', 'jump').wait(3).foe('knight', 'low', 0).wait(3).turn().wait(1);
}

const FLAVOR: readonly (readonly string[])[] = [
  ['振り返るな', 'この先、騎士に注意', '墓ばかり', 'この先、鐘楼'],
  ['獣に注意', '屋根の上を見ろ', 'この先、良い景色', '灯を絶やすな'],
  ['この先、王の間', '熱い…', '引き返せ', 'よくぞここまで'],
];
const ROUTE_IDS = Object.keys(ROUTES) as RouteId[];

export type Course = { level: Level; choose: (dir: Dir, owned: readonly RelicId[]) => ForkArm };

/** 道は分かれ道まで作っておき、選ばれたら続きを足す。 */
export function makeCourse(opt: { area: number; cycle: number; seed: number; tutorial: boolean; owned: readonly RelicId[]; from?: number }): Course {
  const { area, cycle } = opt;
  const bpm = AREA_BPM[area]! + Math.min(cycle, 6) * CYCLE_BPM;
  const level = emptyLevel(area, cycle, bpm);
  const r = makeRng(opt.seed + area * 7919 + cycle * 104729);
  const b = new Builder(level, r, 0);
  const flavor = [...FLAVOR[area]!];
  let section = opt.from ?? 0; // 近道を使うと、最後の区間から始まる

  const addSection = (owned: readonly RelicId[]): void => {
    level.lamps.push(b.b * BEAT_M);
    const wispFrom = level.wisps.length;
    b.wait(4);
    if (opt.tutorial && section === 0) {
      tutorial(b);
      b.b = Math.ceil(b.b / 4) * 4;
    } else {
      const ease = b.route === 'pilgrim' ? -0.15 : b.route === null ? 0 : 0.06;
      const diff = Math.max(0, Math.min(1, area * 0.28 + section * 0.14 + cycle * 0.25 + ease));
      for (let k = 0; k < 3; k++) {
        if (k === 1 && flavor.length) b.say(flavor.splice(Math.floor(r() * flavor.length), 1)[0]!);
        phrase(b, diff);
        b.wait(2).turn().wait(1); // 四小節目は太鼓が転げ落ちる中を曲がる
      }
    }
    // 分かれ道は左右どちらへも曲がれるよう、向きを正面に戻してから置く
    if (b.heading !== 0) b.wait(2).turn().wait(1);
    if (b.route === 'grave') enrich(level, wispFrom);
    section++;
    if (section < SECTIONS) {
      b.wait(8); // 左右の札を読む間
      const [ra, rb] = offerRelics(r, owned);
      const left = pick(r, ROUTE_IDS);
      const right = pick(r, ROUTE_IDS.filter((x) => x !== left));
      level.fork = { s: b.b * BEAT_M, left: { route: left, relic: ra }, right: { route: right, relic: rb } };
    } else {
      b.wait(4);
      level.gate = b.b * BEAT_M;
    }
    tidy(level);
  };

  addSection(opt.owned);
  return {
    level,
    choose(dir, owned) {
      const fork = level.fork;
      if (!fork) throw new Error('選べる分かれ道がない');
      const arm = dir === -1 ? fork.left : fork.right;
      level.fork = null;
      level.forks.push({ s: fork.s, dir });
      addTurn(level, { s: fork.s, dir });
      b.heading = dir;
      b.b += 4; // 角の1拍と、小節の頭にそろえるための3拍
      b.route = arm.route;
      b.lane = 0;
      addSection([...owned, arm.relic]);
      return arm;
    },
  };
}

/** 遺灰の多い道。八分の隙間を十六分で埋める */
function enrich(level: Level, from: number): void {
  const src = level.wisps.slice(from);
  for (const w of src) level.wisps.push({ s: w.s + BEAT_M / 4, lane: w.lane, y: w.y });
}

/** 壁や穴の中に浮かぶ遺灰は、取りに行くと傷を負う嘘の道しるべになるので消す。 */
function tidy(level: Level): void {
  level.wisps = level.wisps.filter((w) => !level.hazards.some((h) =>
    h.kind === 'wall' ? h.lanes.includes(w.lane) && Math.abs(h.s - w.s) < 2.4
    : h.kind === 'pit' ? h.lanes.includes(w.lane) && w.y < 0.95 && w.s > h.s - 1 && w.s < h.s + h.len + 1
    : false)).sort((p, q) => p.s - q.s);
}
