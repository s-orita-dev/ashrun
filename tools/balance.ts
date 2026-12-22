// 腕前の違う自動走者で、難しさと遺灰の入りを測る。
import { makeRng } from '../src/sim/rng.ts';
import { play } from '../tests/bot.ts';
// 使い方: node tools/balance.ts <0|1|2>  腕前ごとに別プロセスで並べて流す
const SKILLS = [['初心者', 0.16, 0.16], ['慣れた人', 0.11, 0.07], ['上級者', 0.07, 0.02]] as const;
for (const [name, jitter, miss] of [SKILLS[Number(process.argv[2] ?? 0)]!])
  for (const lv of [0, 3, 7]) {
    const by = [0, 0, 0, 0]; let ash = 0, t = 0, per = 0; const N = 100; const causes: Record<string, number> = {};
    for (let i = 1; i <= N; i++) {
      const { run, hurt } = play({ area: 0, cycle: 0, seed: i, stats: { vigor: lv, endurance: lv, strength: lv, faith: lv }, stain: null, tutorial: false }, { jitter, miss, rnd: makeRng(i * 31) });
      by[run.bossesDown]!++; ash += run.earned; t += run.time; per += run.perfects;
      const d = hurt.find((h) => h.startsWith('死')); if (d) causes[d] = (causes[d] ?? 0) + 1;
    }
    console.log(name, `強化${lv}`, '倒した強敵0/1/2/3:', by.join('/'), '遺灰', Math.round(ash / N), '秒', Math.round(t / N), '見切り', Math.round(per / N), JSON.stringify(Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 4)));
  }
