import { BOSS_LOCK_BEATS, CONTACT_LAG, TELL_BEATS } from './config.ts';
import type { Lane, Strike } from './level.ts';
import { LANES } from './level.ts';
import type { Rng } from './rng.ts';

/** two は縦斬りの二列版。隣の一列だけが空く */
type Move = readonly [beat: number, strike: Strike | 'two'];
type Chain = readonly Move[]; // 8拍ひとかたまり。最後の隙間が息継ぎになる

export type BossSpec = { name: string; hp: number; first: readonly Chain[]; second: readonly Chain[] };

export const BOSSES: readonly BossSpec[] = [
  {
    name: '鐘楼の番兵、ドルガン', hp: 240,
    first: [
      [[0, 'slam'], [2, 'slam'], [4, 'high']],
      [[0, 'high'], [3, 'low']],
      [[0, 'slam'], [2, 'high'], [4, 'low']],
    ],
    second: [
      [[0, 'slam'], [1.5, 'slam'], [4, 'low']],
      [[0, 'high'], [2, 'low'], [4, 'two']],
      [[0, 'two'], [2, 'slam'], [3.5, 'high']],
    ],
  },
  {
    name: '猟犬公イゼル', hp: 270,
    first: [
      [[0, 'slam'], [1.5, 'slam'], [3, 'slam'], [5, 'high']],
      [[0, 'low'], [2, 'high'], [4, 'slam']],
      [[0, 'two'], [2, 'low'], [4, 'low']],
    ],
    second: [
      [[0, 'slam'], [1, 'slam'], [2, 'slam'], [4, 'low'], [5.5, 'high']],
      [[0, 'high'], [1.5, 'low'], [4, 'two']],
      [[0, 'two'], [1.5, 'two'], [3, 'high'], [5, 'slam']],
    ],
  },
  {
    name: '最後の王、オルドヴァン', hp: 360,
    first: [
      [[0, 'high'], [1.5, 'slam'], [4, 'low'], [5.5, 'slam']],
      [[0, 'slam'], [2, 'slam'], [3, 'slam'], [5, 'high']],
      [[0, 'low'], [1.5, 'high'], [3.5, 'two'], [5.5, 'high']],
    ],
    second: [
      [[0, 'two'], [1, 'slam'], [2, 'two'], [4, 'high'], [5.5, 'low']],
      [[0, 'high'], [1.5, 'low'], [3, 'high'], [5, 'two']],
      [[0, 'slam'], [1, 'slam'], [2, 'slam'], [3, 'slam'], [5, 'low']],
    ],
  },
];

export const HIT = { evade: 2.2, perfect: 6, critical: 26 } as const;
const POSTURE = { evade: 7, perfect: 24, hurt: -20 } as const;
export const STAGGER_BEATS = 4;
const INTRO_BEATS = 8;
/** どの強敵も、最初のひと続きは三つの避け方をゆっくり一つずつ見せる */
const LESSON: Chain = [[0, 'slam'], [3, 'high'], [6, 'low']];

export type BossAttack = {
  strike: Strike;
  wide: boolean;
  tellAt: number; // すべて拍
  lockAt: number;
  contactAt: number;
  lanes: readonly Lane[] | null; // 縦斬りの狙い。決まるまで null
};
export type BossMode = 'intro' | 'fight' | 'stagger' | 'dead';

export class Boss {
  readonly spec: BossSpec;
  readonly max: number;
  hp: number;
  posture = 0;
  phase: 1 | 2 = 1;
  mode: BossMode = 'intro';
  /** 届く順。先頭が次の一撃 */
  queue: BossAttack[] = [];
  modeUntil: number;
  /** 曲の頭。最初の一撃と、本気になった直後の一撃に合わせる */
  origin: number;
  private nextChain: number;
  private lastChain = -1;
  private taught = false;
  private readonly r: Rng;

  constructor(area: number, cycle: number, beat: number, r: Rng) {
    this.spec = BOSSES[area]!;
    this.max = this.hp = Math.round(this.spec.hp * (1 + 0.35 * cycle));
    this.r = r;
    this.nextChain = Math.ceil(beat / 4) * 4 + INTRO_BEATS;
    this.origin = this.nextChain;
    this.modeUntil = this.nextChain - 3;
  }

  /** 次の一撃が届いたら、それを返す。避けられたかどうかは走者側が決める。 */
  update(beat: number, playerLane: Lane): BossAttack | null {
    if (this.mode === 'dead') return null;
    if (this.mode !== 'fight' && beat >= this.modeUntil) this.mode = 'fight';
    if (this.mode !== 'fight') return null;
    if (this.queue.length === 0 || this.nextChain - beat < TELL_BEATS) this.enqueue(beat);
    const a = this.queue[0]!;
    if (a.strike === 'slam' && !a.lanes && beat >= a.lockAt) a.lanes = aim(playerLane, a.wide, this.r);
    if (beat < a.contactAt) return null;
    this.queue.shift();
    return a;
  }

  private enqueue(beat: number): void {
    while (this.nextChain - beat < TELL_BEATS) this.nextChain += 4;
    const chains = this.phase === 1 ? this.spec.first : this.spec.second;
    let i = Math.floor(this.r() * chains.length);
    if (i === this.lastChain) i = (i + 1) % chains.length;
    this.lastChain = i;
    let prev = this.queue.length ? this.queue[this.queue.length - 1]!.contactAt : -Infinity;
    const chain = this.taught ? chains[i]! : LESSON;
    this.taught = true;
    for (const [b, kind] of chain) {
      const contactAt = this.nextChain + b + CONTACT_LAG;
      this.queue.push({
        strike: kind === 'two' ? 'slam' : kind, wide: kind === 'two',
        contactAt, tellAt: Math.max(contactAt - TELL_BEATS, prev + 0.1), lockAt: Math.max(contactAt - BOSS_LOCK_BEATS, prev + 0.05), lanes: null,
      });
      prev = contactAt;
    }
    this.nextChain += 8;
  }

  hurtPlayer(): void {
    this.posture = Math.max(0, this.posture + POSTURE.hurt);
  }

  /** 返り値は、この一太刀で起きた節目 */
  strike(kind: 'evade' | 'perfect', power: number, beat: number): 'none' | 'phase' | 'stagger' | 'dead' {
    this.posture += POSTURE[kind];
    let dmg = HIT[kind] * power;
    const broke = this.posture >= 100;
    if (broke) {
      dmg += HIT.critical * power;
      this.posture = 0;
    }
    this.hp = Math.max(0, this.hp - dmg);
    if (this.hp === 0) {
      this.mode = 'dead';
      this.queue = [];
      return 'dead';
    }
    const turned = this.phase === 1 && this.hp <= this.max * 0.5;
    if (turned) this.phase = 2;
    if (broke || turned) {
      this.mode = 'stagger';
      this.queue = [];
      this.modeUntil = beat + STAGGER_BEATS - 2;
      this.nextChain = Math.ceil((beat + STAGGER_BEATS) / 4) * 4;
      if (turned) this.origin = this.nextChain;
      return turned ? 'phase' : 'stagger';
    }
    return 'none';
  }
}

export function aim(lane: Lane, wide: boolean, r: Rng): Lane[] {
  if (!wide) return [lane];
  const open: Lane = lane === 0 ? (r() < 0.5 ? -1 : 1) : 0; // 必ず隣を空ける
  return LANES.filter((l) => l !== open);
}
