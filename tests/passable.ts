import assert from 'node:assert/strict';
import test from 'node:test';
import { makeRng } from '../src/sim/rng.ts';
import { PERFECT, play } from './bot.ts';

/** 時間がかかるので種の範囲ごとにファイルを分け、node --test に並べて走らせる。 */
export function checkPassable(from: number, to: number): void {
  test(`拍どおりに押せば無傷で最後まで通れる(種 ${from}〜${to})`, () => {
    for (let seed = from; seed <= to; seed++) {
      const o = { area: 0, cycle: seed % 7, seed, stats: { vigor: 0, endurance: 0, strength: 0, faith: 0 }, stain: null, tutorial: false };
      const { run, hurt } = play(o, { ...PERFECT, rnd: makeRng(seed) });
      assert.deepEqual(hurt, [], `種 ${seed}`);
      assert.equal(run.bossesDown, 3, `種 ${seed}`);
    }
  });
}
