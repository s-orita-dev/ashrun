// 開いている面を、死んでは強化してまた挑む流れで測る。何回目・何分で初めて勝てるかを見る。
// 使い方: node tools/campaign.ts <0..3>
import { OPEN_AREAS, TICK } from '../src/sim/config.ts';
import { makeRng } from '../src/sim/rng.ts';
import { GRACE_MAX, Run } from '../src/sim/run.ts';
import { freshSave } from '../src/sim/save.ts';
import { levelCost, soulLevel, STAT_IDS } from '../src/sim/stats.ts';
import { Pilot } from '../tests/bot.ts';

const SKILLS = [['はじめて', 0.21, 0.26], ['初心者', 0.16, 0.16], ['慣れた人', 0.11, 0.07], ['上級者', 0.07, 0.02]] as const;
const [name, jitter, miss] = SKILLS[Number(process.argv[2] ?? 0)]!;
const N = 60, each = Array.from({ length: OPEN_AREAS }, (): number[] => []), tries: number[] = [], mins: number[] = [], first: number[] = [], lv: number[] = [];
const died: Record<string, number> = {};
for (let n = 1; n <= N; n++) {
  const save = freshSave(), rnd = makeRng(n * 97);
  let t = 0, i = 0, won = false, from = 0;
  /** 遺灰があるだけ、強さに換える */
  const raise = (): void => {
    for (;;) {
      const c = levelCost(save.stats);
      if (save.ash < c) break;
      save.ash -= c;
      save.stats[STAT_IDS[(soulLevel(save.stats) - 1) % 3]!]++;
    }
  };
  while (!won && i < 60) {
    i++;
    const run = new Run({ area: save.unlocked, cycle: 0, seed: n * 1000 + i, stats: save.stats, stain: save.stain, tutorial: !save.taught && save.unlocked === 0, shortcut: save.shortcut, grace: save.grace });
    // 続けて遊ぶうちに少しずつ上手くなる。10回で押し忘れが3割減る程度に見積もる
    const k = 1 - 0.3 * Math.min(1, (i - 1) / 10);
    const pilot = new Pilot({ jitter: jitter * k, miss: miss * k, rnd });
    while (!run.dead && !won) {
      pilot.drive(run);
      run.tick();
      t += TICK;
      for (const e of run.events) {
        if (e.t === 'lamp') { save.ash += e.banked; save.taught = true; }
        else if (e.t === 'gate') save.shortcut = true;
        else if (e.t === 'stain') save.stain = null;
        else if (e.t === 'areaClear') {
          each[run.area]!.push(i - from);
          from = i - 1; // 続きの面は、同じ挑戦から数え始める
          save.ash += run.carried; run.carried = 0; save.grace = 0; save.shortcut = false;
          if (run.area === OPEN_AREAS - 1) { won = true; break; }
          save.unlocked = run.area + 1;
          raise();
          run.nextArea();
          break;
        }
        else if (e.t === 'dead') died[e.cause] = (died[e.cause] ?? 0) + 1;
      }
      run.events = [];
    }
    if (i === 1) first.push(run.distance);
    if (won) break;
    save.grace = Math.min(GRACE_MAX, save.grace + 1);
    save.stain = run.stain;
    raise();
  }
  tries.push(won ? i : 99); mins.push(t / 60); lv.push(soulLevel(save.stats));
}
const q = (a: number[], p: number): number => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]!;
const f = (a: number[], d = 0): string => [0.25, 0.5, 0.75, 0.9].map((p) => q(a, p).toFixed(d)).join('/');
console.log(name, '面ごとの挑戦', each.map((a) => f(a)).join(' → '), '| '+'初回の距離', f(first), '| 勝つまでの挑戦(25/50/75/90%)', f(tries), '| 走った分', f(mins, 1), '| 位階', f(lv), '|', Object.entries(died).sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x.join(' ')).join('、'));
