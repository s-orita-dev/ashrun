import assert from 'node:assert/strict';
import test from 'node:test';
import { SOUNDS, store, synth } from '../src/audio/samples.ts';
import type { Bank } from '../src/audio/samples.ts';

type Fake = { data: Float32Array[]; sampleRate: number };
const ctx = { sampleRate: 48000, createBuffer: (_ch: number, _n: number, sr: number) => { const data: Float32Array[] = []; return { data, sampleRate: sr, copyToChannel: (d: Float32Array, c: number) => { data[c] = d; } }; } } as unknown as BaseAudioContext;
const bank: Bank = {};
for (const { id, root } of SOUNDS) store(ctx, bank, id, root, synth(id, root, 48000));

/** ある高さの純音がどれだけ含まれるか */
const power = (d: Float32Array, sr: number, f: number, from: number, n: number): number => {
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) { const w = (Math.PI * 2 * f * i) / sr, h = 0.5 - 0.5 * Math.cos((Math.PI * 2 * i) / n); re += d[from + i]! * Math.cos(w) * h; im += d[from + i]! * Math.sin(w) * h; }
  return re * re + im * im;
};
test('音程のある楽器は、録った高さどおりに鳴る', () => {
  for (const id of ['strings', 'spic', 'cello', 'choir', 'ooh', 'chant', 'horn', 'brass', 'organ'] as const) for (const z of bank[id]!) {
    const { data, sampleRate: sr } = z.buf as unknown as Fake, long = data[0]!.length > sr * 2, from = Math.floor(sr * (long ? 1 : 0.05)), n = Math.floor(sr * (long ? 1.2 : 0.3));
    // 半音ずつ上下にずらした高さと、二倍音までの合計で比べる
    const at = (k: number): number => [1, 2, 3].reduce((s, h) => s + power(data[0]!, sr, 440 * 2 ** ((z.root + k - 69) / 12) * h, from, n), 0);
    const here = at(0);
    for (const k of [-2, -1, 1, 2]) assert.ok(here > at(k), `${id} ${z.root} は ${k} 半音ずれている`);
  }
});
test('音は割れず、数でない値も混じらない', () => {
  for (const [id, zs] of Object.entries(bank)) for (const z of zs!) for (const d of (z.buf as unknown as Fake).data) {
    if (id === 'impulse') continue;
    let max = 0;
    for (const v of d) max = Math.max(max, Number.isFinite(v) ? Math.abs(v) : Infinity);
    assert.ok(max > 0.3 && max < 1.6, `${id} ${z.root} 最大 ${max}`);
  }
});
