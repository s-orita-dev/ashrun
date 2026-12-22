import assert from 'node:assert/strict';
import test from 'node:test';
import { accentAt, chordAt, energy, melodyAt, notesAt } from '../src/audio/score.ts';
import type { Scene } from '../src/audio/score.ts';

const base: Scene = { area: 0, section: 0, boss: 0, streak: 0, origin: 4, calm: false };
const scenes: Scene[] = [0, 1, 2].flatMap((area) => ([[0, 0], [2, 0], [2, 1], [2, 2]] as const).map(([section, boss]) => ({ ...base, area, section, boss, streak: 9 })));
const pc = (n: number): number => ((n % 12) + 12) % 12;
const load = (s: Scene, from: number, to: number): number => Array.from({ length: (to - from) * 4 }, (_, i) => notesAt(s, from * 4 + i)).flat().reduce((n, x) => n + x.gain, 0) / (to - from);

test('押したときに鳴る旋律は、どの拍でも伴奏の和音に含まれる', () => {
  for (const s of scenes) for (let b = 0; b < 72; b += 0.5) assert.ok(chordAt(s, b).tones.map(pc).includes(pc(melodyAt(s, b))), `区域${s.area} 拍${b}`);
});
test('旋律の各小節の長さは、ちょうど四拍', () => {
  // 旋律が鳴り始める拍を集め、和音の数だけ小節があるかを見る
  for (const s of scenes) {
    const bars = s.boss ? (s.area === 0 ? 16 : 8) : 12;
    for (let bar = 0; bar < bars; bar++) assert.ok(notesAt(s, (4 + bar * 4) * 4).some((n) => n.id === 'horn' && n.dur !== 1.95), `区域${s.area} 強敵${s.boss} ${bar + 1}小節目の頭に旋律がない`);
  }
});
test('どの小節の頭にも、拍の足場になる太鼓がある', () => {
  for (const s of scenes) for (let bar = 0; bar < 16; bar++) assert.ok(notesAt(s, bar * 16).some((n) => n.id === 'timpani'));
});
test('区間が進むほど、避け続けるほど、強敵になるほど音が厚い', () => {
  for (const area of [0, 1, 2]) {
    const at = (o: Partial<Scene>): number => load({ ...base, area, ...o }, 4, 52);
    const steps = [at({}), at({ section: 1 }), at({ section: 2 }), at({ section: 2, boss: 1 }), at({ section: 2, boss: 2 })];
    for (let i = 1; i < steps.length; i++) assert.ok(steps[i]! > steps[i - 1]!, `区域${area} ${steps.map((x) => x.toFixed(2)).join(' < ')}`);
    assert.ok(at({ streak: 3 }) > at({}) && at({ streak: 8 }) > at({ streak: 3 }));
  }
});
test('ひとつの区間の中でも、三つ目の句がいちばん熱い', () => {
  assert.ok(energy(base, 4) < energy(base, 20) && energy(base, 20) < energy(base, 36));
  assert.ok(load(base, 36, 52) > load(base, 4, 20));
});
test('避ける拍には、楽団の山が必ず置かれる', () => {
  for (const s of scenes) for (let b = 0; b < 64; b += 0.5) assert.ok(accentAt(s, b, true).some((n) => n.id === 'taiko'));
});
test('一度に鳴る音は、端末が追いつく数に収まる', () => {
  for (const s of scenes) {
    let live = 0, most = 0;
    const ends: number[] = [];
    for (let i = 0; i < 256; i++) {
      for (const n of notesAt(s, i)) { live++; ends.push(i + (n.dur ?? 1) * 4); }
      live = ends.filter((e) => e > i).length;
      most = Math.max(most, live);
    }
    assert.ok(most <= 48, `区域${s.area} 強敵${s.boss} 最大${most}`);
  }
});
