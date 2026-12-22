import * as THREE from 'three';
import { BEAT_M } from '../sim/config.ts';
import { makeRng } from '../sim/rng.ts';
import type { Rng } from '../sim/rng.ts';
import { Geo } from './geo.ts';
import { cap, cut, DETAIL, ell, fold, mirror, noise, turn, uni } from './sculpt.ts';
import type { F, V3 } from './sculpt.ts';

/** 区域ごとの光と色。ここを見れば、その区域の空気がわかる */
export type Mood = {
  fog: number; fogDensity: number; skyTop: number; skyLow: number;
  key: number; keyPower: number; keyDir: readonly [number, number, number];
  hemiSky: number; hemiGround: number; hemi: number;
  floor: number; stone: number; wet: number; abyss: number; abyssPower: number;
  disc: { color: number; size: number; power: number; eclipse: boolean; dir: readonly [number, number, number] };
  lamp: number; lantern: number; rim: number; rimPower: number; mote: number; moteRise: number;
  grade: { lift: number; gain: number; sat: number };
};
export const MOODS: readonly Mood[] = [
  { // ヴェルガン旧参道: 色の抜けた夕暮れ
    fog: 0x6f7d80, fogDensity: 0.021, skyTop: 0x2c363c, skyLow: 0x8f9a94,
    key: 0xd9e2dc, keyPower: 2.1, keyDir: [-0.45, 0.62, -0.62],
    hemiSky: 0x8fa0a6, hemiGround: 0x2b2a26, hemi: 0.95,
    floor: 0x8b8a80, stone: 0x83857d, wet: 0.35, abyss: 0x7f9492, abyssPower: 0.16,
    disc: { color: 0xf3efdc, size: 0.045, power: 1.6, eclipse: false, dir: [-0.25, 0.26, -1] },
    lamp: 0xff9a4a, lantern: 3.5, rim: 0xc4d4d4, rimPower: 0.5, mote: 0xd8d8cc, moteRise: -0.35, grade: { lift: 0x0a1416, gain: 0xfff6e6, sat: 0.82 },
  },
  { // ハルムの下町: 青い夜と、窓の灯
    fog: 0x2f4366, fogDensity: 0.023, skyTop: 0x060a16, skyLow: 0x334866,
    key: 0xa9c4ff, keyPower: 3.4, keyDir: [0.35, 0.6, -0.72],
    hemiSky: 0x6484bc, hemiGround: 0x26242e, hemi: 3.5,
    floor: 0x6c7080, stone: 0x858a9c, wet: 1, abyss: 0x35507d, abyssPower: 0.28,
    disc: { color: 0xf2ecd8, size: 0.17, power: 1.15, eclipse: false, dir: [0.13, 0.3, -1] },
    lamp: 0xffa040, lantern: 6, rim: 0x86aaff, rimPower: 0.9, mote: 0x9db4e0, moteRise: -0.5, grade: { lift: 0x050816, gain: 0xf2f4ff, sat: 1.0 },
  },
  { // カルドラ大聖堂: 蝕の下の熾火
    fog: 0x47251a, fogDensity: 0.018, skyTop: 0x120605, skyLow: 0x8a3714,
    key: 0xffa869, keyPower: 2.2, keyDir: [-0.2, 0.55, -0.8],
    hemiSky: 0x8f7d86, hemiGround: 0x2a1c1c, hemi: 1.7,
    floor: 0x7d706a, stone: 0x7a6c64, wet: 0.1, abyss: 0xff4a10, abyssPower: 1.1,
    disc: { color: 0xffb060, size: 0.13, power: 2.6, eclipse: true, dir: [0, 0.4, -1] },
    lamp: 0xff7a28, lantern: 7, rim: 0xff9a5a, rimPower: 0.8, mote: 0xff8a3a, moteRise: 1.1, grade: { lift: 0x140504, gain: 0xfff0dc, sat: 1.05 },
  },
];

type Side = 1 | -1;
export type SidePiece = { stone: THREE.BufferGeometry; lit: THREE.BufferGeometry | null; flame: readonly [number, number, number] | null };
const L = BEAT_M;
const E = 3.35; // 壁の内側の面

const shade = (r: Rng, base = 0.85, range = 0.3): THREE.Color => {
  const k = base + (r() - 0.5) * range;
  return new THREE.Color(k, k, k);
};

/** 墓地の起伏。奥行きは L で一周するので、どの組を並べても継ぎ目が合う */
const TAU = Math.PI * 2;
function hill(x: number, z: number): number { // x は壁からの距離
  const p = (z / L) * TAU, far = Math.min(1, Math.max(0, (x - 1) / 9));
  return -0.2 + far * (0.32 * Math.sin(x * 0.55 + Math.sin(p) * 0.9) + 0.22 * Math.sin(p + x * 0.31) + 0.12 * Math.sin(p * 2 - x * 1.1)) + Math.max(0, x - 18) ** 1.2 * 0.042 + 0.05 * Math.sin(p * 3 + x * 2.3) * Math.sin(x * 1.7);
}
function ground(side: Side, r: Rng): THREE.BufferGeometry {
  const xs = [-0.1, 0.4, 0.9, 1.4, 1.9, 2.5, 3.1, 3.8, 4.5, 5.3, 6.1, 7, 8, 9.2, 10.5, 12, 14, 17, 21, 27, 36, 50, 70], nz = 14;
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (const x of xs) pos.push(side * (E + 0.3 + x), hill(x, (j / nz) * L), -(j / nz) * L);
  for (let j = 0; j < nz; j++) for (let i = 0; i + 1 < xs.length; i++) {
    const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
    if (side > 0) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // 端の法線も一周ぶんの式から求め、隣の組となめらかにつなぐ
  const nor: number[] = [], col: number[] = [];
  for (let k = 0; k < pos.length; k += 3) {
    const x = Math.abs(pos[k]!) - E - 0.3, z = -pos[k + 2]!, e = 0.05;
    const n = new THREE.Vector3((-side * (hill(x + e, z) - hill(x - e, z))) / (2 * e), 1, (hill(x, z + e) - hill(x, z - e)) / (2 * e)).normalize();
    nor.push(n.x, n.y, n.z);
    const w = 0.85 + 0.25 * Math.sin((z / L) * TAU + x * 0.9);
    col.push(0.105 * w, 0.1 * w, 0.072 * w);
  }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array((pos.length / 3) * 2), 2, true));
  return tufts(g, side, makeRng(Math.floor(r() * 1e6)));
}
/** 枯れ草。壁ぎわと墓の周りに寄せて生やす */
function tufts(base: THREE.BufferGeometry, side: Side, r: Rng): THREE.BufferGeometry {
  const pos = Array.from(base.attributes.position!.array), nor = Array.from(base.attributes.normal!.array), col = Array.from(base.attributes.color!.array), idx = Array.from(base.index!.array);
  for (let i = 0; i < 230 / DETAIL.k ** 1.5; i++) {
    const x = r() ** 1.9 * 15 + 0.25, z = r() * L, y = hill(x, z), n = 4 + Math.floor(r() * 5), big = 0.55 + r() * 0.75, hue = r();
    for (let k = 0; k < n; k++) {
      const a = r() * TAU, h = (0.16 + r() * 0.34) * big, lean = (0.12 + r() * 0.5) * h, w = 0.011 + r() * 0.012, bx = side * (E + 0.3 + x) + (r() - 0.5) * 0.22, bz = -z + (r() - 0.5) * 0.22;
      const dx = Math.cos(a), dz = Math.sin(a), o = pos.length / 3;
      // 根元2点、中ほど2点、先1点。表と裏の両方を張る
      for (const [t, q, up] of [[-1, 0, 0], [1, 0, 0], [-0.8, 0.35, 0.6], [0.8, 0.35, 0.6], [0, 1, 1]] as const) {
        pos.push(bx - dz * w * t + dx * lean * q, y - 0.03 + h * up, bz + dx * w * t + dz * lean * q);
        nor.push(dx * 0.35, 0.9, dz * 0.35);
        const s = 0.35 + up * 0.95;
        col.push((0.17 + hue * 0.07) * s, (0.155 + hue * 0.035) * s, 0.085 * s);
      }
      idx.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4, o + 1, o, o + 3, o + 3, o, o + 2, o + 3, o + 2, o + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array((pos.length / 3) * 2), 2, true));
  g.setIndex(idx);
  return g;
}
/** 頭を垂れて祈る石像。風雨で顔は失われている */
export function mourner(g: Geo, p: V3, s: number, ry: number, c: THREE.Color): void {
  const robe: F = (x, y, z) => {
    const a = Math.atan2(x, z), t = Math.min(1, Math.max(0, (1.45 - y) / 1.45)), n = noise(x * 3, y * 2, z * 3);
    const R = 0.17 + 0.25 * t ** 1.4 + fold(a * 6 + n * 1.6 + Math.sin(a * 2) * 1.1) * 0.028 * (0.25 + t);
    return Math.max((Math.hypot(x, (z - 0.05 * t) * 1.12) - R) * 0.7, y - 1.5, -y);
  };
  const bodyF = uni(0.07, robe, cap([-0.2, 1.36, 0], [0.2, 1.36, 0], 0.13), mirror(cap([0.25, 1.3, 0], [0.24, 1.02, -0.16], 0.085, 0.075)), mirror(cap([0.24, 1.02, -0.16], [0.03, 1.22, -0.31], 0.072, 0.05)), cap([0.012, 1.2, -0.31], [0.0, 1.4, -0.34], 0.052, 0.03));
  const hood = uni(0.06, ell([0, 1.66, -0.06], [0.155, 0.19, 0.18]), cap([0, 1.42, 0.02], [0, 1.6, 0], 0.16, 0.14), cap([0, 1.78, 0.04], [0, 1.62, 0.19], 0.08, 0.03));
  const face = cut(hood, ell([0, 1.62, -0.24], [0.105, 0.15, 0.13]), 0.02);
  const whole = uni(0.04, bodyF, face, ell([0, 1.61, -0.08], [0.1, 0.13, 0.11]));
  const old: F = (x, y, z) => whole(x, y, z) + noise(x * 7, y * 7, z * 7) * 0.012 + Math.max(0, noise(x * 3.1 + 5, y * 3.1, z * 3.1) - 0.35) * 0.09;
  const q = turn([0, 0, 0], [0, -ry, 0], (x, y, z) => old(x / s, y / s, z / s) * s);
  g.carve((x, y, z) => q(x, y, z), [-0.6 * s, -0.02, -0.6 * s], [0.6 * s, 1.95 * s, 0.6 * s], 0.034 * s, { p, c });
}
/** 積み石の柱。胴は継ぎ目ごとに少しずれる */
function drumPillar(g: Geo, r: Rng, x: number, z: number, h: number, whole: boolean): void {
  g.box(1.0, 0.34, 1.0, [x, 0.12, z], { c: shade(r), rough: 0.045 }).box(0.84, 0.26, 0.84, [x, 0.42, z], { c: shade(r), rough: 0.035 });
  const n = Math.max(2, Math.round(h / 0.82));
  for (let i = 0; i < n; i++) {
    const y = 0.55 + ((i + 0.5) * h) / n, R = 0.335 - 0.05 * (i / Math.max(1, n - 1)) * (whole ? 1 : h / 5.2), H = h / n, last = !whole && i === n - 1, seed = r() * 50, tilt = last ? r() * 3 : 0;
    const f: F = (a, b, c) => {
      const t = Math.atan2(c, a), d = Math.hypot(a, c) - R + 0.016 * Math.max(0, Math.cos(t * 12)) ** 3 + 0.02 * Math.exp(-(((Math.abs(b) - H / 2) / 0.028) ** 2));
      const top = last ? b - H * 0.28 - 0.3 * (a * Math.cos(tilt) + c * Math.sin(tilt)) - noise(a * 5 + seed, b * 5, c * 5) * 0.14 : b - H / 2 + 0.004;
      return Math.max(d + noise(a * 5 + seed, b * 5, c * 5) * 0.022 + Math.max(0, noise(a * 2.4, b * 2.4 + seed, c * 2.4) - 0.4) * 0.13, top, -b - H / 2 + 0.004);
    };
    g.carve(f, [-R - 0.06, -H / 2 - 0.03, -R - 0.06], [R + 0.06, H / 2 + 0.03, R + 0.06], 0.05, { p: [x + (r() - 0.5) * 0.03, y, z + (r() - 0.5) * 0.03], r: [0, r() * 6, 0], c: shade(r, 0.92, 0.26) });
  }
  if (!whole) return;
  const y = 0.55 + h; // 葉飾りの柱頭
  g.carve((a, b, c) => {
    const t = Math.min(1, Math.max(0, b / 0.42)), R = 0.29 + 0.19 * t * t, l = Math.max(Math.abs(a), Math.abs(c)), d = (Math.hypot(a, c) * (1 - t * 0.5) + l * t * 0.5) - R;
    return Math.max(d - 0.035 * Math.max(0, Math.sin(Math.atan2(c, a) * 8)) * Math.sin(t * Math.PI) + noise(a * 6, b * 6, c * 6) * 0.018, b - 0.42, -b) * 0.8;
  }, [-0.56, -0.02, -0.56], [0.56, 0.45, 0.56], 0.045, { p: [x, y, z], c: shade(r) });
  g.box(1.02, 0.17, 1.02, [x, y + 0.5, z], { c: shade(r), rough: 0.03 });
}
function graveStone(g: Geo, r: Rng, x: number, z: number): void {
  const s = 0.72 + r() * 0.75, y = hill(Math.abs(x) - E - 0.3, -z) - 0.1, t = (r() - 0.5) * 0.4, rot: V3 = [t * 0.6, (r() - 0.5) * 0.8, t], c = shade(r, 0.8), seed = r() * 40, kind = r();
  const w = 0.36, h = 1.18, chip: F = (a, b, q) => noise(a * 6 + seed, b * 6, q * 6) * 0.014 + Math.max(0, noise(a * 2.6 + seed, b * 2.6, q * 2.6) - 0.34) * 0.16;
  let f: F;
  if (kind < 0.55) { // 尖頭の墓石。縁取りと、消えかけた碑文
    const out = (a: number, b: number, m: number): number => b < h * 0.6 ? Math.abs(a) - w + m : Math.hypot(Math.abs(a) + w * 0.9, (b - h * 0.6) * 0.98) - w * 1.9 + m;
    f = (a, b, q) => {
      const o = out(a, b, 0), inner = out(a, b, 0.065);
      const text = q < 0 && inner < -0.02 && b > 0.3 && b < 0.78 && Math.sin(b * 92) > 0.35 && noise(a * 34, Math.floor((b * 92) / TAU) * 7 + seed, 1) > -0.15 ? 0.011 : 0;
      return Math.max(o, Math.abs(q) - 0.085 + (inner < 0 && q < 0 ? 0.021 : 0) + text, -b) * 0.85 + chip(a, b, q);
    };
  } else { // 輪の付いた石十字
    f = (a, b, q) => {
      const arm = Math.min(Math.max(Math.abs(a) - 0.085 - 0.03 * Math.max(0, Math.abs(b - 1.12) - 0.2), -b, b - 1.62), Math.max(Math.abs(b - 1.12) - 0.085 - 0.05 * Math.max(0, Math.abs(a) - 0.15), Math.abs(a) - 0.42));
      const halo = Math.abs(Math.hypot(a, b - 1.12) - 0.265) - 0.038, base = Math.max(Math.abs(a) - 0.27 + b * 0.35, b - 0.3, -b);
      return Math.min(Math.max(arm, Math.abs(q) - 0.075), Math.max(halo, Math.abs(q) - 0.048), Math.max(base, Math.abs(q) - 0.17 + b * 0.2)) * 0.85 + chip(a, b, q) * 0.7;
    };
  }
  g.carve((a, b, q) => f(a / s, b / s, q / s) * s, [-0.5 * s, -0.02, -0.24 * s], [0.5 * s, 1.72 * s, 0.24 * s], 0.042 * s, { p: [x, y, z], r: rot, c });
}
function graves(side: Side, v: number): SidePiece {
  const r = makeRng(100 + v * 13 + (side + 1)), g = new Geo(), x = (n: number): number => side * n;
  g.add(ground(side, r));
  // 腰高の崩れた壁。二段に積み、笠石がところどころ残る
  let z = 0;
  while (z < L - 0.2) {
    const w = Math.min(0.75 + r() * 0.65, L - z), h = 0.42 + r() * 0.16, up = r() < (v % 2 ? 0.72 : 0.5);
    g.box(0.58, h, w - 0.035, [x(E + 0.32), h / 2 - 0.05, -z - w / 2], { c: shade(r), rough: 0.05, r: [0, (r() - 0.5) * 0.07, 0] });
    if (up) {
      const h2 = 0.3 + r() * 0.28;
      g.box(0.5, h2, w * (0.72 + r() * 0.26), [x(E + 0.33 + (r() - 0.5) * 0.05), h + h2 / 2 - 0.06, -z - w / 2], { c: shade(r), rough: 0.05, r: [(r() - 0.5) * 0.04, (r() - 0.5) * 0.12, (r() - 0.5) * 0.05] });
      if (r() < 0.45) g.box(0.7, 0.13, w * 0.95, [x(E + 0.32), h + h2, -z - w / 2], { c: shade(r, 0.95), rough: 0.03, r: [0, (r() - 0.5) * 0.08, side * -0.03] });
    } else if (r() < 0.6) g.box(0.4, 0.3, 0.45, [x(E + 0.95 + r() * 0.5), 0.0, -z - w / 2], { c: shade(r, 0.8), rough: 0.07, r: [r(), r() * 3, r()] });
    z += w;
  }
  // 拍ごとに立つ柱。折れたものと、回廊のアーチが残るもの
  if (v === 0 || v === 2) {
    drumPillar(g, r, x(E + 0.45), -0.5, 4.95, true);
    g.arch(3.9, 3.9, 0.42, 0.62, [x(E + 0.5), 0, -0.5 - 2.6], { r: [0, Math.PI / 2, 0], c: shade(r) });
  } else drumPillar(g, r, x(E + 0.45), -0.5, 1.5 + r() * 2.4, false);
  for (let i = 0; i < 8; i++) graveStone(g, r, x(E + 1.75 + r() ** 1.3 * 12), -0.5 - r() * (L - 1));
  if (v === 1 || v === 3) deadTree(g, r, x(E + 3.6 + r() * 4), -L * 0.6, 1.05 + r() * 0.55);
  if (v === 0) { // 台座に立つ祈りの像
    const y = hill(2.4, L * 0.8), c = shade(r, 0.9);
    g.box(1.15, 0.5, 1.15, [x(E + 2.7), y + 0.2, -L * 0.8], { c, rough: 0.04 }).box(0.92, 0.3, 0.92, [x(E + 2.7), y + 0.6, -L * 0.8], { c, rough: 0.03 });
    mourner(g, [x(E + 2.7), y + 0.74, -L * 0.8], 1.05, side * 1.1, c);
  }
  if (v === 3) mausoleum(g, r, side, E + 11.5);
  const flame = v === 2 ? ([x(E + 0.35), 1.9, -L * 0.62] as const) : null;
  if (flame) brazier(g, flame[0], flame[2]);
  return { stone: g.build(), lit: null, flame };
}
/** 三脚に載せた鉄の火皿 */
function brazier(g: Geo, x: number, z: number): void {
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.4, c = Math.cos(a), s = Math.sin(a); g.limb([[x + c * 0.27, 0.3, z + s * 0.27], [x + c * 0.09, 0.95, z + s * 0.09], [x + c * 0.2, 1.68, z + s * 0.2]], 0.026, 0.02, { c: 0x2a2624 }); }
  const bowl = [[0.03, 0], [0.16, 0.02], [0.27, 0.1], [0.33, 0.21], [0.355, 0.22], [0.355, 0.25], [0.31, 0.25], [0.25, 0.13], [0.0, 0.07]].map(([a, b]) => new THREE.Vector2(a, b));
  g.add(new THREE.LatheGeometry(bowl, 22), [x, 1.6, z], { c: 0x35302c });
  const hoop = new THREE.TorusGeometry(0.13, 0.014, 6, 18); hoop.rotateX(Math.PI / 2);
  g.add(hoop, [x, 0.98, z], { c: 0x2a2624 });
  for (let i = 0; i < 6; i++) { const a = i * 1.05; g.limb([[x - Math.cos(a) * 0.2, 1.76, z - Math.sin(a) * 0.2], [x + Math.cos(a) * 0.18, 1.86 + (i % 3) * 0.03, z + Math.sin(a) * 0.18]], 0.035, 0.025, { c: 0x15100d }); }
}
/** 遠くの霊廟。破風と柱と、暗い入口 */
function mausoleum(g: Geo, r: Rng, side: Side, d: number): void {
  const X = side * d, y = hill(d - E, 3) - 0.2, Z = -3.1, c = shade(r, 0.78), at = (u: number, h: number, w: number): V3 => [X + side * u, y + h, Z + w];
  g.box(5.0, 0.6, 5.0, at(0, 0.1, 0), { c, rough: 0.05 }).box(4.2, 3.4, 4.2, at(0.15, 2.1, 0), { c, rough: 0.05 });
  for (const w of [-1.95, -0.85, 0.85, 1.95]) g.cyl(0.2, 0.24, 3.0, 9, at(-2.15, 1.9, w), { c: shade(r, 0.9), rough: 0.02 });
  g.box(0.7, 0.45, 4.9, at(-2.05, 3.6, 0), { c, rough: 0.04 });
  const gable = new THREE.CylinderGeometry(2.75, 2.75, 4.9, 3, 1); gable.rotateY(Math.PI / 6); gable.rotateX(Math.PI / 2); gable.rotateZ(Math.PI); gable.scale(0.98, 0.52, 1); gable.rotateY(Math.PI / 2);
  g.add(gable, at(0, 4.5, 0), { c: shade(r, 0.62) });
  g.lancet(1.35, 2.7, 0.3, at(-2.02, 0.4, 0), { r: [0, Math.PI / 2, 0], c: 0x0c0c0c });
  for (const w of [-2.35, 0, 2.35]) g.box(0.14, 0.95, 0.14, at(-0.2, w ? 4.2 : 6.3, w), { c }).box(0.14, 0.14, 0.55, at(-0.2, w ? 4.35 : 6.45, w), { c });
}
function deadTree(g: Geo, r: Rng, x: number, z: number, s: number): void {
  // 幹はねじれ、枝は先へ行くほど細かく裂ける
  const grow = (p: V3, a: number, tilt: number, len: number, rad: number, n: number): void => {
    const pts: V3[] = [p];
    let [cx, cy, cz] = p, ta = a, tt = tilt;
    for (let i = 0; i < 3; i++) {
      ta += (r() - 0.5) * 0.9; tt += (r() - 0.45) * 0.34;
      cx += (Math.sin(tt) * Math.cos(ta) * len) / 3; cy += (Math.cos(tt) * len) / 3; cz += (Math.sin(tt) * Math.sin(ta) * len) / 3;
      pts.push([cx, cy, cz]);
    }
    g.limb(pts, rad, rad * (n ? 0.62 : 0.12), { c: 0x34302b });
    if (n === 0) return;
    const k = n > 3 ? 3 : 2 + (r() < 0.55 ? 1 : 0);
    for (let i = 0; i < k; i++) {
      const from = pts[i === 0 ? 3 : 2 + (r() < 0.5 ? 1 : 0)]!;
      grow(from, ta + (i - (k - 1) / 2) * 2.1 + (r() - 0.5) * 1.2, Math.min(1.9, tt + 0.18 + r() * 0.62), len * (0.6 + r() * 0.24), rad * (i ? 0.5 : 0.62), n - 1);
    }
  };
  const y = hill(Math.abs(x) - E - 0.3, -z);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + r(), l = 0.55 + r() * 0.5; g.limb([[x, y + 0.38, z], [x + Math.cos(a) * l * 0.42, y + 0.12, z + Math.sin(a) * l * 0.42], [x + Math.cos(a) * l * s, y - 0.12, z + Math.sin(a) * l * s]], 0.13 * s, 0.03, { c: 0x34302b }); }
  grow([x, y - 0.1, z], r() * 6, 0.1, 2.1 * s, 0.23 * s, 5);
}

function town(side: Side, v: number): SidePiece {
  const r = makeRng(300 + v * 17 + (side + 1));
  const g = new Geo(), lit = new Geo();
  let any = false;
  const x = (n: number): number => side * n;
  const h = 4.9 + r() * 3.4;
  const setback = v === 3 ? 1.6 : 0.35;
  const f = E + setback;
  g.box(3.6, 0.3, L, [x(E + 1.75), -0.08, -L / 2], { c: 0x9a9aa4 }); // 歩道
  g.box(6, h, L - 0.12, [x(f + 3), h / 2, -L / 2], { c: shade(r, 0.72), rough: 0.02 });
  for (const z of [0.12, L - 0.12]) g.box(0.4, h + 0.4, 0.42, [x(f + 0.05), h / 2, -z], { c: shade(r, 0.95) });
  for (const y of [3.3]) g.box(0.3, 0.22, L, [x(f - 0.02), y, -L / 2], { c: shade(r, 1.0) });
  g.box(0.7, 0.4, L + 0.05, [x(f - 0.15), h, -L / 2], { c: shade(r, 0.9) });
  // 尖った切妻屋根
  const roof = new THREE.CylinderGeometry(0.02, 4.3, 4.6, 4, 1);
  roof.rotateY(Math.PI / 4);
  roof.scale(0.8, 0.85, (L * 0.72) / 4.3);
  g.add(roof, [x(f + 3), h + 1.95, -L / 2], { c: 0x4a4b58 });
  if (v % 2 === 0) { // 屋根窓と尖塔
    g.cyl(0.55, 0.7, 4, 6, [x(f + 0.7), h + 1.6, -1.2], { c: shade(r, 0.8) });
    g.cone(0.95, 4.2, 6, [x(f + 0.7), h + 5.6, -1.2], { c: 0x44465a });
  } else {
    for (let i = 0; i < 2; i++) g.box(0.6, 2.4, 0.6, [x(f + 2 + i * 1.4), h + 2.6, -1.4 - i * 2.6], { c: shade(r, 0.6) });
  }
  for (const y of [1.0, 4.0, 7.2]) for (const z of [1.7, 4.5]) {
    if (y + 2 > h) continue;
    g.lancet(1.15, 2.15, 0.24, [x(f - 0.02), y - 0.12, -z], { r: [0, Math.PI / 2, 0], c: shade(r, 1.05) });
    const on = r() < 0.24;
    g.lancet(0.8, 1.75, 0.28, [x(f - 0.04), y + 0.05, -z], { r: [0, Math.PI / 2, 0], c: 0x0b0b10 });
    any ||= on;
    // 鉛の桟で組んだ小窓。灯は下ほど明るく、硝子は一枚ずつ色が違う
    const drape = r() < 0.6 ? 0.1 + r() * 0.12 : 0;
    for (let row = 0; row < 9; row++) for (let col = 0; col < 4; col++) {
      const w = -0.3 + col * 0.2, u = 0.17 + row * 0.187, top = 1.75 - 2.1 * Math.abs(w) ** 1.25;
      if (u + 0.07 > top) continue;
      const near = Math.exp(-((w * 1.5) ** 2 + (u - 0.45) ** 2 * 1.1) * 1.5), k = (0.05 + near * 1.5) * (0.62 + r() * 0.6) * (Math.abs(w) > 0.4 - drape ? 0.3 : 1);
      if (on) lit.box(0.02, 0.165, 0.176, [x(f - 0.185), y + 0.05 + u, -z + w], { c: new THREE.Color(k * 1.15, k * (0.62 + r() * 0.16), k * (0.2 + r() * 0.16)) });
      else g.box(0.02, 0.165, 0.176, [x(f - 0.185), y + 0.05 + u, -z + w], { c: new THREE.Color(0.1, 0.12, 0.17).multiplyScalar(0.6 + r() * 1.1) });
    }
    g.box(0.36, 0.14, 1.3, [x(f - 0.08), y - 0.16, -z], { c: shade(r, 0.95) }); // 窓台
    if (y > 3 && r() < 0.55) for (const q of [-1, 1]) { // 傾いだ鎧戸
      const open = 0.25 + r() * 0.5;
      g.box(0.05, 1.45, 0.44, [x(f - 0.24 - Math.sin(open) * 0.2), y + 0.8, -z + q * (0.72 + Math.cos(open) * 0.1)], { r: [0, q * side * open, (r() - 0.5) * 0.05], c: 0x5e4e40 });
      for (let i = 0; i < 6; i++) g.box(0.02, 0.05, 0.36, [x(f - 0.29 - Math.sin(open) * 0.2), y + 0.24 + i * 0.22, -z + q * (0.72 + Math.cos(open) * 0.1)], { r: [0, q * side * open, 0], c: 0x7c6856 });
    }
  }
  // 隅石、軒の持ち送り、二階を渡る梁
  for (let i = 0; i < Math.floor(h / 0.46); i++) for (const z of [0.12, L - 0.12]) g.box(0.12, 0.38, i % 2 ? 0.5 : 0.36, [x(f - 0.19), 0.26 + i * 0.46, -z], { c: shade(r, 0.98), rough: 0.012 });
  for (let i = 0; i < 11; i++) g.box(0.3, 0.3, 0.17, [x(f - 0.42), h - 0.34, -0.35 - i * ((L - 0.7) / 10)], { c: shade(r, 0.86) });
  if (v === 1 || v === 2) {
    const wood = 0x54443a;
    g.box(0.14, 0.2, L - 0.5, [x(f - 0.08), 3.62, -L / 2], { c: wood });
    for (const z of [0.55, 3.1, L - 0.55]) g.box(0.12, h - 3.9, 0.2, [x(f - 0.07), (h + 3.5) / 2, -z], { c: wood });
    for (const [z, q] of [[0.95, 1], [L - 0.95, -1]] as const) g.box(0.1, 1.5, 0.15, [x(f - 0.06), h - 1.0, -z], { r: [q * 0.62, 0, 0], c: wood });
  }
  // 雨樋
  g.cyl(0.07, 0.07, h - 0.2, 7, [x(f - 0.16), h / 2, -0.62], { c: 0x24262c });
  for (const y of [0.9, 2.7, 4.6]) if (y < h - 0.4) g.box(0.1, 0.07, 0.24, [x(f - 0.12), y, -0.62], { c: 0x1c1c22 });
  // 路肩に積まれた物。棺、樽、木箱
  const coffin = (z: number, tilt: number, turnY: number): void => {
    for (const [w, y0, y1] of [[0.62, 1.2, 1.62], [0.72, 0.8, 1.22], [0.58, 0.4, 0.82], [0.44, 0, 0.42]] as const) g.box(0.34, y1 - y0, w, [x(f - 0.42 + (y0 + y1) * 0.5 * tilt), 0.12 + (y0 + y1) / 2, z], { r: [0, turnY, side * -tilt], c: 0x8a6c50, rough: 0.01 });
    g.box(0.05, 0.95, 0.07, [x(f - 0.62 + 0.95 * tilt), 1.05, z], { r: [0, 0, side * -tilt], c: 0xa8a294 }).box(0.05, 0.07, 0.36, [x(f - 0.62 + 1.2 * tilt), 1.28, z], { r: [0, 0, side * -tilt], c: 0xa8a294 });
  };
  if (v === 3) { coffin(-1.2, 0.16, 0); coffin(-2.05, 0.2, 0.1); coffin(-5.2, 0.14, -0.08); }
  if (v === 1 || v === 3) for (const [z, y] of [[3.1, 0], [3.62, 0], [3.36, 0.72]] as const) {
    const n = v === 3 ? f - 0.55 : E + 0.42, q = [[0.17, 0], [0.22, 0.12], [0.245, 0.35], [0.22, 0.58], [0.17, 0.7], [0, 0.7]].map(([a, b]) => new THREE.Vector2(a, b));
    if (y && v === 1) continue;
    g.add(new THREE.LatheGeometry(q, 14), [x(n), 0.07 + y, -z], { c: 0x8c6e52 });
    for (const b of [0.14, 0.54]) g.cyl(0.24, 0.24, 0.05, 14, [x(n), 0.07 + y + b, -z], { c: 0x5a5a62 });
  }
  if (v === 0) for (const [z, y, a] of [[3.0, 0.32, 0.2], [3.6, 0.3, -0.15], [3.2, 0.86, 0.5]] as const) { g.box(0.52, 0.5, 0.52, [x(E + 0.42), y, -z], { r: [0, a, 0], c: 0x8e7054, rough: 0.012 }); for (const q of [-0.2, 0.2]) g.box(0.55, 0.07, 0.55, [x(E + 0.42), y + q, -z], { r: [0, a, 0], c: 0x6a5440 }); }
  // 鉄柵
  for (let i = 0; i < 12; i++) {
    const z = 0.3 + (i * L) / 12;
    g.cyl(0.025, 0.025, 1.15, 4, [x(E + 0.05), 0.6, -z], { c: 0x1c1c22 });
    g.cone(0.055, 0.2, 4, [x(E + 0.05), 1.25, -z], { c: 0x1c1c22 });
  }
  g.box(0.05, 0.05, L, [x(E + 0.05), 1.02, -L / 2], { c: 0x1c1c22 });
  g.box(0.05, 0.05, L, [x(E + 0.05), 0.25, -L / 2], { c: 0x1c1c22 });
  let flame: SidePiece['flame'] = null;
  if (v === 0 || v === 2) { // 街灯
    g.cyl(0.055, 0.1, 3.5, 6, [x(E - 0.05), 1.7, -0.3], { c: 0x18181e });
    g.box(0.42, 0.05, 0.42, [x(E - 0.05), 3.45, -0.3], { c: 0x18181e });
    g.cone(0.34, 0.4, 4, [x(E - 0.05), 4.2, -0.3], { r: [0, Math.PI / 4, 0], c: 0x18181e });
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) g.box(0.03, 0.55, 0.03, [x(E - 0.05) + a * 0.17, 3.73, -0.3 + b * 0.17], { c: 0x18181e });
    flame = [x(E - 0.05), 3.7, -0.3];
  }
  return { stone: g.build(), lit: any ? lit.build() : null, flame };
}

function nave(side: Side, v: number): SidePiece {
  const r = makeRng(500 + v * 19 + (side + 1));
  const g = new Geo(), lit = new Geo();
  const x = (n: number): number => side * n;
  // 束ね柱。拍の頭ごとに一本
  g.box(1.7, 0.8, 1.7, [x(E + 0.75), 0.35, -0.7], { c: shade(r, 0.95), rough: 0.03 });
  g.cyl(0.55, 0.62, 12, 8, [x(E + 0.75), 6.5, -0.7], { c: shade(r) });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.cyl(0.15, 0.15, 12, 5, [x(E + 0.75) + Math.cos(a) * 0.62, 6.5, -0.7 + Math.sin(a) * 0.62], { c: shade(r, 0.95) });
  }
  g.box(1.8, 0.5, 1.8, [x(E + 0.75), 12.6, -0.7], { c: shade(r, 1) });
  // 側廊との間の尖頭アーチと、その上の壁
  g.arch(3.9, 5.2, 0.45, 0.8, [x(E + 0.9), 0, -0.7 - L / 2], { r: [0, Math.PI / 2, 0], c: shade(r) });
  if (v !== 1) g.box(0.6, 3.2, L - 1.2, [x(E + 1.0), 11.2, -0.7 - L / 2], { c: shade(r, 0.75), rough: 0.05 });
  // 外壁と焼けるステンドグラス
  g.box(0.8, 13, L, [x(E + 5.6), 6, -L / 2], { c: shade(r, 0.5), rough: 0.03 });
  for (let i = 0; i < 24; i++) { // 色硝子。一枚ずつ焼け具合を変える
    const row = Math.floor(i / 4), col = i % 4;
    lit.box(0.12, 1.08, 0.42, [x(E + 5.12), 2.45 + row * 1.15, -0.7 - L / 2 - 0.72 + col * 0.48], { c: new THREE.Color().setHSL(0.02 + r() * 0.055, 0.95, 0.16 + r() * 0.26 + row * 0.02) });
  }
  lit.lancet(1.9, 1.9, 0.12, [x(E + 5.12), 8.9, -0.7 - L / 2], { r: [0, Math.PI / 2, 0], c: 0xffb060 });
  for (let i = -1; i <= 1; i++) g.box(0.18, 8.4, 0.09, [x(E + 5.0), 5.9, -0.7 - L / 2 + i * 0.48], { c: 0x120a08 });
  for (let y = 3; y < 9; y += 1.15) g.box(0.18, 0.09, 1.9, [x(E + 5.0), y, -0.7 - L / 2], { c: 0x120a08 });
  g.box(5.2, 0.4, L, [x(E + 2.9), -0.18, -L / 2], { c: shade(r, 0.8) });
  // 天井へ伸びる肋骨。折れて途中で終わるものもある
  const reach = v === 1 ? 4 : v === 3 ? 6 : 9;
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= reach; i++) {
    const k = i / 9;
    pts.push([x((E + 0.75) * (1 - k)), 12.8 + Math.sin((k * Math.PI) / 2) * 5, -0.7]);
  }
  g.limb(pts, 0.3, 0.24, { c: shade(r) });
  // 瓦礫と、壁ぎわの長椅子
  for (let i = 0; i < 5; i++) g.ball(0.18 + r() * 0.32, [x(E + 0.2 + r() * 2.6), 0.1, -1.6 - r() * 4], { c: shade(r, 0.7), n: 0, rough: 0.05 });
  if (v === 2) {
    g.box(0.5, 0.12, 2.6, [x(E + 1.9), 0.55, -3.6], { r: [0.1, 0.2, 0.25], c: 0x4a3024 });
    g.box(0.1, 0.9, 2.6, [x(E + 2.2), 0.8, -3.6], { r: [0.1, 0.2, 0.25], c: 0x4a3024 });
  }
  let flame: SidePiece['flame'] = null;
  if (v === 0 || v === 3) {
    flame = [x(E + 0.05), 1.7, -L * 0.62];
    g.cyl(0.05, 0.05, 1.5, 5, [flame[0], 0.75, flame[2]], { c: 0x2a201c });
    g.cyl(0.34, 0.12, 0.22, 8, [flame[0], 1.5, flame[2]], { c: 0x2a201c });
  }
  return { stone: g.build(), lit: lit.build(), flame };
}
export const VARIANTS = 4;
const MAKERS = [graves, town, nave] as const;
/** 遠くに置く組の粗さ */
export const FAR = 2.3;
export const sideKey = (area: number, side: Side, v: number, coarse: number): string => `side/${area}/${side}/${v}/${coarse}`;
/** 遠くに置く組は、同じ配置のまま粗く彫る */
export function makeSide(area: number, side: Side, v: number, coarse = 1): SidePiece {
  const k = DETAIL.k;
  DETAIL.k = k * coarse;
  try { return MAKERS[area]!(side, v); } finally { DETAIL.k = k; }
}

/** 遠景。空に刺さる大聖堂の影。段ごとに細り、縁に小さな尖塔が並ぶ */
export function makeSkyline(area: number): THREE.BufferGeometry {
  const r = makeRng(900 + area), g = new Geo();
  const spire = (x: number, z: number, w: number, h: number): void => {
    let y = -80, k = w;
    const tiers = 3 + Math.floor(r() * 2);
    for (let i = 0; i < tiers; i++) {
      const top = (h * (i + 1)) / tiers, H = top - y;
      g.box(k, H, k, [x, y + H / 2, z]);
      for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) { // 控え壁と小尖塔
        g.box(k * 0.17, H + k * 0.25, k * 0.17, [x + a * k * 0.52, y + H / 2, z + b * k * 0.52]);
        g.cone(k * 0.13, k * (0.75 + r() * 0.3), 4, [x + a * k * 0.52, top + k * 0.48, z + b * k * 0.52], { r: [0, Math.PI / 4, 0] });
      }
      g.box(k * 1.12, k * 0.07, k * 1.12, [x, top, z]);
      for (let q = -2; q <= 2; q++) g.cone(k * 0.05, k * 0.22, 4, [x + q * k * 0.2, top + k * 0.13, z + k * 0.52]);
      y = top; k *= 0.87;
    }
    g.cone(k * 0.66, h * 0.5 + w, 8, [x, y + (h * 0.5 + w) / 2, z]);
    for (let q = 1; q < 5; q++) for (const s of [-1, 1]) g.cone(k * 0.05, k * 0.2, 4, [x + s * k * 0.56 * (1 - q / 5), y + ((h * 0.5 + w) * q) / 5, z], { r: [0, 0, -s * 0.9] }); // 稜線の拳葉
    g.box(k * 0.05, k * 0.5, k * 0.05, [x, y + h * 0.5 + w + k * 0.2, z]).box(k * 0.26, k * 0.05, k * 0.05, [x, y + h * 0.5 + w + k * 0.25, z]);
  };
  spire(-10, 0, 12, 40);
  spire(10, 0, 12, 36);
  g.box(18, 116, 44, [0, -32, 22]).cone(14, 13, 4, [0, 32, 20], { r: [0, Math.PI / 4, 0] });
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { // 身廊を支える飛び梁
    g.box(1.6, 104, 2, [s * 19, -34, 8 + i * 10]).cone(1.2, 5, 4, [s * 19, 20.5, 8 + i * 10], { r: [0, Math.PI / 4, 0] });
    g.limb([[s * 19, 13, 8 + i * 10], [s * 14, 19, 8 + i * 10], [s * 9, 22, 8 + i * 10]], 0.8, 0.8);
  }
  spire(0, 34, 11, 54);
  for (let i = 0; i < 16; i++) {
    const s = i % 2 ? 1 : -1;
    spire(s * (26 + i * 9 + r() * 9), r() * 34, 4 + r() * 6, 8 + r() ** 2 * 26);
  }
  for (let i = 0; i < 30; i++) { const s = i % 2 ? 1 : -1, w = 5 + r() * 9, h = 3 + r() * 9; const X = s * (20 + r() * 150), Z = r() * 30; g.box(w, h + 80, w, [X, h / 2 - 40, Z]).cone(w * 0.75, w * 0.8, 4, [X, h + w * 0.4, Z], { r: [0, Math.PI / 4, 0] }); } // 麓の屋根
  return g.build();
}
