import assert from 'node:assert/strict';
import test from 'node:test';
import { blow, BODY, REACH, RELEASE, swingAt } from '../src/render/blows.ts';
import type { Reach } from '../src/render/blows.ts';
import { CONTACT_LAG, JUMP_BEATS, JUMP_H, LANE_W } from '../src/sim/config.ts';

const all = Object.entries(REACH) as [string, Reach][];
const spots = [-LANE_W, 0, LANE_W].flatMap((x) => [2.4, 3.4, 4.6].map((f) => ({ x, f })));
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(...a.map((v, i) => v - b[i]!));

test('刃は、届く拍ちょうどに走者のいる場所を通る', () => {
  for (const [name, r] of all) for (const at of spots) for (const s of ['high', 'low', 'slam'] as const) {
    const { tip } = blow(s, swingAt(0), at, r);
    assert.ok(dist([tip[0], tip[2]], [at.x, at.f]) < 0.01, `${name} ${s}`);
  }
});
test('高い刃は立つ走者に当たり、伏せれば頭の上を通る', () => {
  for (const [name, r] of all) {
    const y = blow('high', 1, spots[4]!, r).tip[1];
    assert.ok(y - r.thick < BODY.stand && y - r.thick > BODY.tuck, name);
  }
});
test('低い刃は足元を通り、押すべき拍で跳べば下を抜ける', () => {
  const q = CONTACT_LAG / JUMP_BEATS, foot = 4 * JUMP_H * q * (1 - q);
  for (const [name, r] of all) {
    const y = blow('low', 1, spots[4]!, r).tip[1];
    assert.ok(y - r.thick < 0.2 && y + r.thick < foot, name);
  }
});
test('縦の刃は、狙った列だけに落ちる', () => {
  for (const [name, r] of all) for (const at of spots) for (let b = 0.2; b >= -0.4; b -= 0.05) {
    const { tip } = blow('slam', swingAt(b), at, r);
    if (tip[1] < BODY.stand) assert.ok(Math.abs(tip[0] - at.x) + r.thick < LANE_W, `${name} ${b}`);
  }
});
test('刃は押すべき拍までは止まっていて、そこから目に見えて動き出す', () => {
  assert.equal(RELEASE, CONTACT_LAG);
  for (const [name, r] of all) for (const s of ['high', 'low', 'slam'] as const) {
    const p = (b: number) => blow(s, swingAt(b), spots[4]!, r).tip;
    assert.equal(dist(p(1), p(CONTACT_LAG)), 0);
    assert.ok(dist(p(CONTACT_LAG), p(CONTACT_LAG - 0.15)) > 0.3, `${name} ${s}`);
  }
});
