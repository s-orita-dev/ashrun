import assert from 'node:assert/strict';
import test from 'node:test';
import { BEAT_M, TICK } from '../src/sim/config.ts';
import { makeCourse } from '../src/sim/level.ts';
import { makeRng } from '../src/sim/rng.ts';
import { Run } from '../src/sim/run.ts';
import { freshSave, parseSave } from '../src/sim/save.ts';
import { PERFECT, play } from './bot.ts';

const zero = { vigor: 0, endurance: 0, strength: 0, faith: 0 };
const opts = (seed: number, cycle = 0) => ({ area: 0, cycle, seed, stats: { ...zero }, stain: null, tutorial: false });

test('手ほどきの区間も無傷で通れる', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { hurt } = play({ ...opts(seed), tutorial: true }, { ...PERFECT, rnd: makeRng(seed) });
    assert.deepEqual(hurt, []);
  }
});
test('種が違えば道が変わり、同じ種なら同じ道になる', () => {
  const lv = (seed: number) => makeCourse({ area: 0, cycle: 0, seed, tutorial: false, owned: [] }).level.hazards;
  assert.deepEqual(lv(5), lv(5));
  assert.notDeepEqual(lv(5), lv(6));
});
test('角と霧の門は小節の区切りに乗る', () => {
  const c = makeCourse({ area: 1, cycle: 0, seed: 3, tutorial: true, owned: [] });
  c.choose(1, []);
  c.choose(-1, []);
  for (const s of [...c.level.lamps, c.level.gate!]) assert.ok(Math.abs((s / BEAT_M) % 4) < 1e-6 || Math.abs((s / BEAT_M) % 4 - 4) < 1e-6);
});
test('何もしなければ死に、持っていた遺灰をその場に落とす', () => {
  const run = new Run({ ...opts(4), stain: null });
  run.carried = 50;
  for (let i = 0; i < 120 / TICK && !run.dead; i++) {
    run.tick();
    if (run.s > 5 && run.carried === 0) run.carried = 50;
  }
  assert.ok(run.dead);
  assert.ok(run.stain && run.stain.ash >= 50 && run.stain.area === 0);
});
test('落とした遺灰は、その場所まで戻れば取り戻せる', () => {
  const run = new Run({ ...opts(4), stain: { area: 0, s: 20, ash: 123 } });
  while (run.s < 20.5) run.tick();
  assert.equal(run.stain, null);
  assert.ok(run.carried >= 123);
});
test('拾う前に死ねば、前の遺灰は失われる', () => {
  const run = new Run({ ...opts(4), stain: { area: 0, s: 9000, ash: 123 } });
  for (let i = 0; i < 120 / TICK && !run.dead; i++) run.tick();
  assert.ok(run.dead);
  assert.notEqual(run.stain?.ash, 123);
});
test('疲れきると跳べない', () => {
  const run = new Run(opts(1));
  run.stamina = 0;
  run.input('jump');
  assert.equal(run.act, 'run');
  assert.equal(run.events[0]?.t, 'tired');
});
test('壊れた保存データは、壊れた項目だけ初期値になる', () => {
  assert.deepEqual(parseSave('{{{'), freshSave());
  const s = parseSave(JSON.stringify({ ...freshSave(), ash: 500, stats: { vigor: 999, strength: 'x' }, stain: { ash: -1 }, volume: null }));
  assert.equal(s.ash, 500);
  assert.equal(s.stats.vigor, 20);
  assert.equal(s.stats.strength, 0);
  assert.equal(s.stain, null);
  assert.equal(s.volume, 0.8);
});
test('落ちても一度では死なず、深手を負って這い上がる', () => {
  const run = new Run(opts(4));
  const from = run.level.hazards.find((h) => h.kind === 'pit')!;
  run.level.hazards = [from];
  run.level.enemies.length = 0;
  run.foes.length = 0;
  while (run.s < from.s + 2) run.tick();
  assert.equal(run.dead, false);
  assert.ok(run.hauling && run.hp < run.maxHp);
});
test('近道は霧の門のある最後の区間から始まり、遠くに落とした遺灰も門の手前で拾える', () => {
  const run = new Run({ ...opts(9), shortcut: true, stain: { area: 0, s: 5000, ash: 77 } });
  assert.ok(run.level.gate !== null && run.level.fork === null);
  assert.ok(run.stainS(run.stain!) < run.level.gate!);
  assert.equal(run.relics.length, 1);
});
test('灯の加護があるほど、受ける傷が軽い', () => {
  const hit = (grace: number): number => {
    const run = new Run({ ...opts(4), grace });
    while (run.hp === run.maxHp && !run.dead) run.tick();
    return run.maxHp - run.hp;
  };
  assert.ok(hit(6) < hit(0));
});
test('挑戦をやめても、持っていた遺灰はその場に残る', () => {
  const run = new Run(opts(4));
  while (run.s < 40) run.tick();
  run.carried = 60;
  run.abandon();
  assert.equal(run.stain?.ash, 60);
});
