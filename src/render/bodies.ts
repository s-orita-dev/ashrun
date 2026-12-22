// 人と獣の体。関節ごとの部位を、距離の式で彫る。前は -z、手足は -y へ伸びる。
import * as THREE from 'three';
import { take } from '../forge/stock.ts';
import { Geo } from './geo.ts';
import { between, cap, cut, ell, fold, lathe, mirror, noise, plate, slab, strap, turn, uni } from './sculpt.ts';
import type { F, V3 } from './sculpt.ts';
import type { Look } from './figures.ts';

/** 材質の置き場。steel と cloth は人物ごとの色、ほかは部位の色がそのまま出る */
export type Slot = 'steel' | 'mail' | 'cloth' | 'leather' | 'skin';
export type Part = Partial<Record<Slot, THREE.BufferGeometry>>;
export type BodyPart = 'torso' | 'hips' | 'head' | 'armL' | 'armR' | 'foreL' | 'foreR' | 'legL' | 'legR' | 'shinL' | 'shinR';
type Draft = Partial<Record<Slot, Geo>>;
const LEATHER = 0x5a3d2a, DARK = 0x33241a, BONE = 0xb5a88c, BRONZE = 0xb08a50, FLESH = 0x8d7f6b;
const add = (d: Draft, s: Slot): Geo => (d[s] ??= new Geo());
const gauss = (v: number, w: number): number => Math.exp(-((v / w) ** 2));

/** 点を式の表面へ寄せる */
function snap(f: F, p: V3, out = 0): V3 {
  let [x, y, z] = p;
  for (let i = 0; i < 14; i++) {
    const e = 0.003, d = f(x, y, z) - out;
    const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1;
    x -= (gx / l) * d * 0.8; y -= (gy / l) * d * 0.8; z -= (gz / l) * d * 0.8;
  }
  return [x, y, z];
}
/** 鋲。並べた点を表面に打つ */
function rivets(g: Geo, f: F, pts: readonly V3[], r = 0.0062, c = 0xffffff): void {
  for (const p of pts) g.ball(r, snap(f, p, 0.001), { c });
}
/** 革帯の留め金 */
function buckle(g: Geo, f: F, p: V3, ry: number, s = 1): void {
  const q = snap(f, p, 0.004);
  const loop = new THREE.TorusGeometry(0.017 * s, 0.0036 * s, 5, 4);
  loop.rotateZ(Math.PI / 4);
  g.add(loop, q, { r: [0, ry, 0], c: BRONZE }).box(0.004, 0.026 * s, 0.004, q, { r: [0, ry, 0], c: BRONZE });
}
/** 刺し縫いの下着。縫い目に沿って詰め物が膨らむ */
const quilt = (f: F, n: number, cx = 0, cz = 0): F => (x, y, z) => f(x, y, z) - 0.0045 * Math.sqrt(Math.abs(Math.sin(Math.atan2(z - cz, x - cx) * n))) - 0.002 * Math.sqrt(Math.abs(Math.sin(y * 48))) + noise(x * 14, y * 14, z * 14) * 0.003;

// ---- 胴 ----
function frame(look: Look, w: number): F {
  if (look === 'thrall') return uni(0.045,
    ell([0, 0.42, 0.005], [0.145, 0.185, 0.1]), cap([0, -0.05, 0.02], [0, 0.24, 0.025], 0.07, 0.066), ell([0, -0.03, 0.01], [0.112, 0.065, 0.08]),
    cap([-0.18, 0.525, 0.01], [0.18, 0.525, 0.01], 0.036), mirror(ell([0.205, 0.5, 0.005], [0.05, 0.05, 0.05])), cap([0, 0.53, 0.02], [0, 0.66, -0.025], 0.036, 0.034));
  const f = uni(0.07,
    ell([0, 0.41, 0.005], [0.182 * w, 0.2, 0.13 * w]), cap([0, -0.02, 0], [0, 0.22, 0], 0.128 * w, 0.128 * w), mirror(ell([0.095 * w, 0.47, -0.055 * w], [0.095 * w, 0.085, 0.07 * w])),
    mirror(cap([0.03, 0.6, 0.02], [0.2 * w, 0.52, 0.01], 0.05 * w, 0.058 * w)), mirror(ell([0.1 * w, 0.44, 0.075 * w], [0.09 * w, 0.12, 0.06 * w])), cap([0, 0.54, 0.01], [0, 0.67, -0.005], 0.06, 0.055));
  return look === 'giant' ? uni(0.08, f, ell([0, 0.17, -0.03], [0.186 * w, 0.2, 0.152 * w])) : f;
}
function torso(look: Look, w: number): Draft {
  const d: Draft = {}, body = frame(look, w);
  if (look === 'thrall') { // 骨の浮いた、飢えた体
    const flesh: F = (x, y, z) => {
      let v = body(x, y, z);
      if (v > 0.05) return v;
      const ax = Math.abs(x), a = Math.atan2(ax, -z);
      if (y > 0.25 && y < 0.53) v += Math.sin((y + ax * (z < 0 ? 0.42 : -0.2) + 0.012 * Math.sin(ax * 30)) * 122) * 0.0062 * gauss(y - 0.39, 0.115) * Math.min(1, ax * 16); // 肋
      v += 0.017 * gauss(ax * 0.9 + (y - 0.165) * 0.25, 0.075) * gauss(y - 0.175, 0.06) * (z < 0 ? 1 : 0); // 落ちくぼんだ腹
      v -= 0.011 * gauss(y - 0.558 + ax * 0.12, 0.0095) * (z < 0.01 && ax > 0.022 ? 1 : 0); // 鎖骨
      v += 0.013 * gauss(y - 0.582, 0.017) * gauss(ax - 0.085, 0.04) * (z < 0.02 ? 1 : 0);
      v -= 0.007 * gauss(ax, 0.012) * (z > 0 ? 0.4 + 0.6 * Math.abs(Math.sin(y * 78)) : 0); // 背骨
      if (z > 0) v -= 0.014 * gauss(ax - 0.088 - (y - 0.45) * 0.15, 0.016) * gauss(y - 0.45, 0.075) + 0.008 * gauss(y - 0.505, 0.012) * gauss(ax - 0.12, 0.05); // 肩甲骨
      v -= 0.01 * gauss(y + 0.005 - ax * 0.35, 0.014) * gauss(a - 0.95, 0.45); // 腰骨
      v -= 0.004 * gauss(ax - 0.02 - Math.abs(y - 0.6) * 0.32, 0.008) * (y > 0.565 && z < 0 ? 1 : 0); // 首筋
      return v + noise(x * 34, y * 34, z * 34) * 0.0018;
    };
    add(d, 'skin').carve(flesh, [-0.28, -0.12, -0.15], [0.28, 0.7, 0.16], 0.0072, { c: FLESH });
    const neck = cap([0, 0.56, 0.012], [0, 0.64, -0.016], 0.04, 0.038);
    add(d, 'steel').carve(plate(neck, (_x, y, z) => 0.013 + 0.004 * gauss(Math.abs(y - 0.6 + z * 0.3) - 0.017, 0.004), (_x, y, z) => Math.abs(y - 0.6 + z * 0.3) - 0.021, 0.004), [-0.09, 0.54, -0.1], [0.09, 0.66, 0.1], 0.0062, { c: 0x6e5a4c });
    const band: F = (x, y, z) => Math.abs(y - 0.43 - x * 0.78 - noise(x * 11, 3, z * 11) * 0.035) - 0.07 - 0.02 * noise(x * 40, y * 5, z * 40);
    add(d, 'cloth').carve(plate(body, (x, y, z) => 0.0135 + 0.0085 * fold((y - x * 0.75) * 62 + noise(x * 9, y * 9, z * 9) * 2.4) + noise(x * 9, y * 9, z * 9) * 0.008, band), [-0.27, 0.12, -0.17], [0.27, 0.7, 0.18], 0.0078);
    add(d, 'leather').carve(plate(body, 0.013, (x, y, z) => Math.abs(y + 0.005 - 0.01 * Math.sin(x * 20)) - 0.012 + 0.003 * Math.sin((x + z) * 160)), [-0.16, -0.05, -0.14], [0.16, 0.05, 0.14], 0.0065, { c: 0x6a5a44 });
    return d;
  }
  const giant = look === 'giant', h = giant ? 0.0118 : 0.0088, lo: V3 = [-0.36 * w, -0.14, -0.3 * w], hi: V3 = [0.36 * w, 0.76, 0.28 * w];
  add(d, 'cloth').carve(quilt(body, 13), lo, hi, h * 1.15, { c: 0xa89c90 });
  // 首と脇からのぞく鎖帷子
  add(d, 'mail').carve(plate(body, (x, y, z) => 0.0125 + noise(x * 16, y * 16, z * 16) * 0.004, (x, y) => Math.max(0.5 - y - Math.abs(x) * 0.6, y - 0.655)), lo, hi, h * 1.1, { c: 0x9a9a9c });
  const steel = add(d, 'steel');
  // 胸甲と背甲。首と脇をくり抜き、縁は外へ巻く
  const edge: F = (x, y, z) => {
    const neck = 0.115 * w - Math.hypot(x, (y - (z < 0 ? 0.6 : 0.625)) * 1.25), arm = 0.088 * w - Math.hypot((Math.abs(x) - 0.232 * w) * 0.95, (y - 0.475) * 0.72);
    return Math.max(neck, arm, 0.232 - y + (z < 0 ? -0.025 * gauss(x, 0.09) : 0), y - 0.6);
  };
  const face: F = (x, y, z) => {
    const m = edge(x, y, z), ax = Math.abs(x);
    let t = 0.021 + (m > -0.02 ? 0.0085 * Math.sqrt(Math.max(0, 1 - ((m + 0.0095) / 0.0095) ** 2)) : 0);
    if (z < 0) t += 0.019 * gauss(ax, 0.045 * w) * Math.min(1, (y - 0.2) * 7) + (look === 'pilgrim' ? 0 : 0.0045 * fold((ax / w + (0.62 - y) * 0.15) * 46) * gauss(y - 0.38, 0.12) * (ax > 0.045 ? 1 : 0));
    else t += 0.012 * gauss(ax - 0.085 * w, 0.05 * w) * gauss(y - 0.45, 0.09) - 0.008 * gauss(ax, 0.02);
    return t + noise(x * 11, y * 11, z * 11) * 0.0042; // 長く使われた歪み
  };
  const cuirass = plate(body, face, edge, 0.006);
  steel.carve(cuirass, lo, hi, h);
  // 肩を渡して前後を留める革帯
  const leather = add(d, 'leather');
  for (const s of [-1, 1]) {
    leather.carve(plate(body, 0.034, (x, y, z) => Math.max(Math.abs(s * x - 0.138 * w) - 0.017, Math.abs(z) - 0.105 * w, 0.5 - y), 0.006), lo, hi, h, { c: LEATHER });
    buckle(steel, body, [s * 0.138 * w, 0.565, -0.085 * w], 0, w);
  }
  // 腹の重ね板。一枚ずつ段になる
  const folds = giant ? 4 : 3;
  for (let i = 0; i < folds; i++) {
    const y1 = 0.247 - i * 0.056, lame = plate(body, (x, y, z) => 0.0235 + i * 0.0025 + (y1 - y) * 0.13 + (z < 0 ? 0.008 * gauss(x, 0.03) : 0), between(y1 - 0.072, y1), 0.006);
    steel.carve(lame, lo, hi, h, { c: i % 2 ? 0xdadada : 0xf2f2f2 });
    rivets(steel, lame, [-1, 1].flatMap((s) => [-1, 1].map((q): V3 => [s * 0.13 * w, y1 - 0.045, q * 0.085 * w])));
  }
  rivets(steel, cuirass, [-1, 1].flatMap((s) => [0.27, 0.315, 0.36].map((y): V3 => [s * 0.17 * w, y, -0.05 * w])));
  // 肩甲
  const plain = look === 'pilgrim', big = giant ? 1.3 : plain ? 1 : 1.2;
  for (const s of [-1, 1]) {
    const lames = plain && s < 0 ? 0 : plain ? 4 : 5;
    if (!lames) { // 左肩は煮た革の当て物
      const pad = ell([-0.232, 0.505, 0.0], [0.092, 0.088, 0.1]);
      leather.carve(plate(pad, (_x, y) => 0.006 + 0.006 * gauss(y - 0.475, 0.008), (_x, y) => 0.465 - y), [-0.35, 0.44, -0.13], [-0.1, 0.62, 0.13], 0.0075, { c: LEATHER });
      rivets(steel, pad, [-0.07, -0.035, 0, 0.035, 0.07].map((z): V3 => [-0.32, 0.482, z]), 0.006, BRONZE);
      continue;
    }
    for (let i = 0; i < lames; i++) {
      const r = (0.106 - i * 0.0055) * big, cx = s * (0.222 + i * 0.021) * w, cy = 0.532 - i * 0.043 * big;
      const dome = cut(ell([0, 0, 0], [r * 1.02, r * 0.94, r * 1.1]), ell([0, -0.02, 0], [r * 0.9, r * 0.84, r * 0.98]));
      const lame: F = (x, y, z) => Math.max(dome(x, y, z), -y - r * 0.1, i ? y - r * 0.62 : -1) - 0.0045 * gauss(y + r * 0.1, r * 0.075) - (i ? 0 : 0.006 * gauss(z, 0.012) + 0.005 * gauss(Math.hypot(y - r, z) - r * 0.95, 0.006)) + noise(x * 13 + i, y * 13, z * 13) * 0.0022;
      const shell = turn([cx, cy, 0], [0, 0, -s * (0.32 + i * 0.17)], lame);
      steel.carve(shell, [cx - r * 1.35, cy - r * 1.2, -r * 1.3], [cx + r * 1.35, cy + r * 1.25, r * 1.3], giant ? 0.0105 : 0.0082, { c: i % 2 ? 0xd6d6d6 : 0xffffff });
      if (i) for (const q of [-1, 1]) steel.ball(0.0065, [cx + s * r * 0.45, cy - r * 0.12, q * r * 0.98]);
    }
    if (look === 'knight' || look === 'king') steel.carve(turn([s * 0.3 * w, 0.62, 0.01], [0, 0, -s * 0.35], (x, y, z) => Math.max(Math.abs(x) - 0.007 - (0.1 - y) * 0.05, Math.hypot(y, z) - 0.105, -y - 0.02) * 0.9 - 0.004 * gauss(Math.hypot(y, z) - 0.1, 0.007)), [s * 0.3 * w - 0.12, 0.5, -0.14], [s * 0.3 * w + 0.12, 0.78, 0.15], 0.0088);
  }
  // 腰帯、斜めの革帯、留め金
  const belt = giant ? 0.026 : 0.018;
  leather.carve(plate(body, (_x, y) => 0.036 + 0.004 * gauss(Math.abs(y - 0.003) - belt * 0.72, 0.004), between(0.003 - belt, 0.003 + belt), 0.006), lo, hi, h * 0.9, { c: LEATHER });
  const buckleZ = snap(body, [0, 0.003, -0.3 * w], 0.04);
  steel.carve(turn(buckleZ, [0, 0, 0], cut(slab([0, 0, 0], [0.032 * w, 0.03 * w, 0.007], 0.007), slab([0, 0, 0], [0.02 * w, 0.018 * w, 0.03], 0.004))), [-0.05 * w, buckleZ[1] - 0.05, buckleZ[2] - 0.02], [0.05 * w, buckleZ[1] + 0.05, buckleZ[2] + 0.02], 0.0055, { c: BRONZE });
  if (look !== 'king') {
    const cross = plate(cuirass, 0.0075, (x, y, z) => Math.max(strap([0.78, 0.62, 0], 0.235, 0.019)(x, y, z), 0.0 - y, y - 0.575), 0.005);
    leather.carve(cross, lo, hi, h, { c: LEATHER });
    buckle(steel, cross, [0.075 * w, 0.285, -0.2 * w], 0, 1.2);
  }
  if (plain) {
    // 肩から背まで覆う襟布。裾は裂け、襞が首から放射に落ちる
    const cowl: F = (x, y, z) => {
      const a = Math.atan2(x, z), t = cl01((0.66 - y) / 0.27), wob = noise(x * 7, y * 7, z * 7);
      const R = 0.088 + 0.155 * Math.pow(t, 0.72), sx = 1 + 0.36 * t, sz = 0.97 - 0.05 * t;
      const f = fold(a * 6.5 + wob * 1.9 + Math.sin(a * 2.3) * 1.3) * 0.0155 * (0.35 + t) + fold(a * 13 + 1.1 + wob * 2.6) * 0.0045;
      const hem = 0.405 - 0.045 * Math.cos(a) + noise(Math.sin(a) * 7, 2.5, Math.cos(a) * 7) * 0.05 + noise(Math.sin(a) * 26, 7, Math.cos(a) * 26) * 0.02;
      return Math.max((Math.abs(Math.hypot(x / sx, z / sz - 0.012) - R - f) - 0.0105) * 0.66, hem - y, y - 0.67 - wob * 0.012);
    };
    add(d, 'cloth').carve(cowl, [-0.38, 0.29, -0.29], [0.38, 0.71, 0.3], 0.0083, { c: 0xe2d8d0 });
    // 首に二重に巻いた布
    add(d, 'cloth').carve((x, y, z) => {
      const a = Math.atan2(z, x), q = Math.hypot(x, z * 1.05) - 0.092;
      let v = 9;
      for (const [o, s, r] of [[0.655, 0.022, 0.032], [0.612, -0.026, 0.036]] as const) v = Math.min(v, Math.hypot(q - (o < 0.63 ? 0.016 : 0), (y - o - s * Math.sin(a + 0.6)) * 0.85) - r);
      return v + 0.0058 * fold(a * 2.2 + y * 120 + noise(x * 13, y * 13, z * 13) * 2.4) * 0.8 + noise(x * 13, y * 13, z * 13) * 0.007;
    }, [-0.18, 0.53, -0.17], [0.18, 0.74, 0.17], 0.0078, { c: 0xc8b8a8 });
    // 腰の物入れと、鞘
    for (const [x, z, ry] of [[0.168, 0.075, 0.9], [-0.115, 0.135, -0.5]] as const) {
      leather.carve(turn([x, -0.05, z], [0, ry, 0], uni(0.004, slab([0, -0.004, 0], [0.036, 0.042, 0.024], 0.014), slab([0, 0.022, 0.004], [0.039, 0.022, 0.026], 0.012))), [x - 0.07, -0.12, z - 0.07], [x + 0.07, 0.02, z + 0.07], 0.0065, { c: 0x6a4a34 });
      buckle(steel, slab([x, -0.05, z], [0.04, 0.045, 0.036], 0.014), [x * 1.4, -0.045, z * 1.4], ry, 0.6);
    }
    leather.carve(turn([-0.2, -0.02, 0.03], [0.62, 0.12, 0.1], (x, y, z) => Math.max(Math.hypot(Math.max(Math.abs(z) - 0.024 * (1 + y * 0.45), 0), x) - 0.0115, y - 0.05, -0.78 - y)), [-0.36, -0.75, -0.08], [-0.08, 0.06, 0.62], 0.0092, { c: DARK });
  }
  if (giant) { // 胸を渡る鎖。鐘楼に繋がれていた名残
    for (const s of [-1, 1]) for (let i = 0; i < 15; i++) {
      const k = i / 14, p = snap(cuirass, [s * (0.27 - k * 0.42), 0.57 - k * 0.45 - Math.sin(k * Math.PI) * 0.04, -0.34], 0.016), g = new THREE.TorusGeometry(0.029, 0.0085, 8, 18);
      g.scale(0.82, 1.3, 1);
      steel.add(g, p, { r: [0.12, i % 2 ? 1.15 : 0.1, s * -0.8], c: 0x9a8a78 });
    }
  }
  return d;
}
const cl01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 腰から垂れる布や帷子。襞を持ち、裾は裂ける */
function skirt(r0: number, r1: number, top: number, len: number, o: { folds: number; amp: number; rag: number; slit: number; thick: number; seed: number }): F {
  return (x, y, z) => {
    const a = Math.atan2(z, x), t = cl01((top - y) / len), ca = Math.cos(a), sa = Math.sin(a), wob = noise(ca * 2 + o.seed, y * 5, sa * 2);
    const R = r0 + (r1 - r0) * Math.pow(t, 0.8) + (fold(a * o.folds + wob * 2.2 + Math.sin(a * 3 + o.seed) * 1.2) * o.amp + fold(a * o.folds * 2.1 + wob * 3) * o.amp * 0.3) * (0.15 + t);
    const hem = (noise(ca * 5 + o.seed, sa * 5, 3) * 0.7 + noise(ca * 21, sa * 21, o.seed) * 0.42) * o.rag;
    const gap = o.slit ? Math.min(Math.abs(Math.abs(a) - 0.62), Math.abs(Math.abs(a) - 2.5)) * R - 0.02 * t * o.slit : 1;
    return Math.max((Math.abs(Math.hypot(x, z * 1.1) - R) - o.thick) * 0.62, y - top, top - len - hem - y, t > 0.3 ? -gap : -1);
  };
}
function hips(look: Look, b: number): Draft {
  const d: Draft = {}, thin = look === 'thrall', giant = look === 'giant';
  const L = thin ? 0.37 : giant ? 0.5 : 0.47, r0 = thin ? 0.098 : 0.146 * b, r1 = thin ? 0.165 : 0.24 * b, h = giant ? 0.0118 : 0.009;
  add(d, 'cloth').carve(skirt(r0, r1, 0.062, L, { folds: thin ? 5 : 6.5, amp: 0.019 * (thin ? 0.85 : b), rag: thin ? 0.12 : 0.085, slit: 1, thick: 0.0105 * (giant ? 1.2 : 1), seed: thin ? 4 : 1 }), [-0.36 * b, -L - 0.09, -0.36 * b], [0.36 * b, 0.07, 0.36 * b], h);
  if (thin) { add(d, 'skin').carve(uni(0.04, ell([0, 0.01, 0.01], [0.105, 0.07, 0.078]), mirror(ell([0.085, -0.02, 0.01], [0.055, 0.065, 0.06]))), [-0.17, -0.12, -0.11], [0.17, 0.1, 0.12], 0.0095, { c: FLESH }); return d; }
  add(d, 'mail').carve(skirt(0.132 * b, 0.21 * b, 0.05, 0.33, { folds: 4, amp: 0.012 * b, rag: 0.018, slit: 0, thick: 0.009, seed: 7 }), [-0.32 * b, -0.36, -0.32 * b], [0.32 * b, 0.06, 0.32 * b], h * 1.1, { c: 0x9a9a9c });
  // 腿を守る草摺。腰帯から革で吊る
  for (const s of [-1, 1]) {
    const n = giant ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const c: V3 = [s * (0.158 + i * 0.012) * b, -0.075 - i * 0.066, -0.045 * b], R = 0.135 * b;
      const f = turn(c, [0.05, s * 0.72, s * (0.2 + i * 0.03)], (x, y, z) => Math.max(Math.abs(Math.hypot(x, z - R * 0.9) - R - y * 0.1) - 0.0055, Math.abs(y + 0.006 * gauss(x, 0.04)) - 0.044, z - R * 0.5, Math.abs(x) - 0.098 * b) - 0.0025 - 0.0045 * gauss(y + 0.04, 0.006) - 0.004 * gauss(x, 0.012));
      add(d, 'steel').carve(f, [c[0] - 0.17 * b, c[1] - 0.075, c[2] - 0.17 * b], [c[0] + 0.17 * b, c[1] + 0.075, c[2] + 0.17 * b], 0.0082, { c: i % 2 ? 0xd2d2d2 : 0xf0f0f0 });
      rivets(add(d, 'steel'), f, [-1, 1].map((q): V3 => [c[0] + s * 0.015 + q * 0.05, c[1] + 0.02, c[2] - 0.06 * b]));
    }
    add(d, 'leather').limb([[s * 0.15 * b, 0.03, -0.085 * b], [s * 0.17 * b, -0.03, -0.1 * b]], 0.012, 0.012, { c: LEATHER });
  }
  if (giant || look === 'king' || look === 'knight') { // 前垂れ
    const f: F = (x, y, z) => Math.max((Math.abs(z + 0.238 * b * (0.84 - y * 0.22) + fold(x * 34 + noise(x * 5, y * 5, 1) * 2) * 0.011 * (0.12 - y)) - 0.01) * 0.75, Math.abs(x) - 0.088 * b + y * 0.03, y - 0.03, -0.57 - y - noise(x * 16, 1, 5) * 0.06 - noise(x * 60, 4, 5) * 0.03);
    add(d, 'cloth').carve(f, [-0.17 * b, -0.68, -0.42 * b], [0.17 * b, 0.05, -0.12 * b], 0.0092, { c: 0xf0dcd0 });
  }
  return d;
}
// ---- 頭 ----
function head(look: Look): Draft {
  const d: Draft = {};
  if (look === 'pilgrim') {
    // 面頬の付いた鉄兜に、外套の頭巾を深く被る
    const skull = ell([0, 0.135, 0.004], [0.09, 0.125, 0.108]);
    const visor = plate(skull, (x, y, z) => 0.012 + (z < 0 ? 0.019 * gauss(x, 0.022) + 0.004 * gauss(y - 0.178, 0.006) : 0), (_x, y) => 0.012 - y);
    const breaths = [0, 1, 2, 3].flatMap((i) => [0, 1].map((k) => ell([0.027 + k * 0.016, 0.105 - i * 0.017 - k * 0.006, -0.11], [0.0042, 0.0042, 0.05])));
    add(d, 'steel').carve(cut(visor, uni(0, slab([0, 0.152, -0.12], [0.068, 0.0062, 0.06], 0.004), mirror(uni(0, ...breaths))), 0.003), [-0.13, -0.02, -0.17], [0.13, 0.28, 0.14], 0.0062);
    const outer = uni(0.05, ell([0, 0.15, 0.018], [0.124, 0.153, 0.145]), cap([0, 0.21, 0.105], [0, 0.115, 0.245], 0.064, 0.013), cap([0, -0.01, 0.022], [0, 0.05, 0.022], 0.122, 0.108));
    const cloth: F = (x, y, z) => {
      const v = outer(x, y, z);
      if (v > 0.06) return v - 0.02;
      const n = noise(x * 9, y * 9, z * 9), ax = Math.abs(x);
      // 頂から後ろの尖りへ集まる襞と、首で溜まる皺
      return v - fold(Math.atan2(y - 0.13, z - 0.24) * 5.2 + ax * 17 + n * 1.7) * 0.0088 * cl01((z + 0.09) * 7) - fold(y * 56 + ax * 9 + n * 2.6) * 0.0075 * cl01((0.075 - y) * 12) + n * 0.0065 - 0.0095 * gauss(z + 0.088 - (y - 0.13) * 0.16, 0.013); // 顔の縁は折り返す
    };
    const hollow = uni(0.03, ell([0, 0.142, 0.0], [0.105, 0.131, 0.125]), cap([0, 0, 0], [0, -0.2, 0], 0.1));
    add(d, 'cloth').carve(cut(cut(cloth, hollow), ell([0, 0.125, -0.165], [0.094, 0.133, 0.108]), 0.014), [-0.18, -0.15, -0.19], [0.18, 0.35, 0.3], 0.0073);
  } else if (look === 'thrall') {
    const s = uni(0.028, ell([0, 0.15, 0.016], [0.076, 0.09, 0.098]), ell([0, 0.082, -0.042], [0.05, 0.062, 0.052]), mirror(cap([0.046, 0.1, -0.066], [0.066, 0.104, -0.005], 0.0135, 0.011)), cap([-0.034, 0.136, -0.078], [0.034, 0.136, -0.078], 0.0145), cap([0, 0.125, -0.085], [0, 0.092, -0.1], 0.008, 0.0105), cap([0, -0.03, 0.03], [0, 0.07, 0.028], 0.036));
    const jaw = uni(0.02, mirror(cap([0.052, 0.065, -0.012], [0.03, 0.012, -0.07], 0.012, 0.0125)), cap([-0.02, 0.006, -0.077], [0.02, 0.006, -0.077], 0.014));
    const holes = uni(0.006, mirror(ell([0.031, 0.114, -0.102], [0.0185, 0.0165, 0.03])), mirror(ell([0.0055, 0.0865, -0.112], [0.0042, 0.0062, 0.012])), ell([0, 0.043, -0.085], [0.026, 0.0165, 0.045]), mirror(ell([0.057, 0.07, -0.045], [0.014, 0.03, 0.026])));
    const flesh = cut(uni(0.012, s, jaw), holes, 0.01);
    add(d, 'skin').carve((x, y, z) => flesh(x, y, z) + noise(x * 42, y * 42, z * 42) * 0.0021 + 0.0016 * fold(y * 150 + Math.abs(x) * 40) * gauss(y - 0.172, 0.018) * (z < -0.03 ? 1 : 0), [-0.1, -0.07, -0.13], [0.1, 0.25, 0.13], 0.0054, { c: 0x9b8d76 });
    for (let i = 0; i < 9; i++) { const x = -0.021 + i * 0.0052; add(d, 'skin').ball(0.0034, [x, 0.055 - x * x * 6, -0.083 + x * x * 26], { s: [0.8, 1.7, 0.7], c: 0xb5a070 }).ball(0.0032, [x, 0.03 + x * x * 6, -0.082 + x * x * 26], { s: [0.8, 1.6, 0.7], c: 0xa59060 }); }
    for (let i = 0; i < 34; i++) { // まばらに残った髪
      const a = -1.7 + (i / 33) * 3.4 + Math.sin(i * 7.7) * 0.08, l = 0.14 + ((i * 0.618) % 1) * 0.13, q = Math.sin(i * 3.1) * 0.02;
      add(d, 'leather').limb([[Math.sin(a) * 0.05, 0.225 + q * 0.3, 0.02 + Math.cos(a) * 0.05], [Math.sin(a) * 0.088, 0.16, 0.024 + Math.cos(a) * 0.092], [Math.sin(a) * 0.09 + q, 0.21 - l, 0.03 + Math.cos(a) * 0.1 + q]], 0.0048, 0.0012, { c: 0x3a332a });
    }
  } else if (look === 'giant') {
    // 鐘をそのまま兜にしている
    const R = (y: number): number => 0.152 + 0.07 * Math.exp(-(y + 0.1) * 14) + 0.009 * gauss(y - 0.052, 0.008) + 0.006 * gauss(y - 0.078, 0.005) + 0.009 * gauss(y - 0.25, 0.008) + 0.005 * gauss(y - 0.272, 0.005) - Math.max(0, y - 0.24) ** 2 * 5.0;
    const eyes = uni(0, mirror(turn([0.058, 0.138, -0.17], [0, 0, 0.16], slab([0, 0, 0], [0.036, 0.0105, 0.09], 0.006))), slab([0, 0.045, -0.18], [0.0055, 0.06, 0.09], 0.004), ...[0.03, 0.058].map((x) => mirror(slab([x, 0.028, -0.175], [0.0042, 0.032, 0.09], 0.003))));
    const bell = cut(cut(lathe(R, -0.1, 0.405), lathe((y) => R(y) - 0.024, -0.3, 0.35)), eyes, 0.004);
    const relief: F = (x, y, z) => { // 胴を巡る鋳込みの文様
      const a = Math.atan2(x, -z), band = gauss(y - 0.215, 0.014);
      return bell(x, y, z) - 0.0045 * band * Math.max(0, Math.sin(a * 17)) * (Math.sin(y * 420 + a * 34) > -0.2 ? 1 : 0.2) + noise(x * 14, y * 14, z * 14) * 0.0042 + 0.012 * gauss(noise(x * 5, y * 9, z * 5) - 0.1, 0.022) * (x > 0.02 && y > 0.02 ? 1 : 0); // 斜めに走る古傷
    };
    add(d, 'steel').carve(relief, [-0.26, -0.13, -0.26], [0.26, 0.43, 0.26], 0.0078, { c: 0xd0b488 });
    const cross = plate(lathe(R, -0.1, 0.4), 0.011, (x, y, z) => Math.max(Math.min(Math.abs(x) - 0.014, Math.abs(y - 0.182) - 0.011), z, 0.09 - y, y - 0.34), 0.005);
    add(d, 'steel').carve(cross, [-0.2, 0.05, -0.24], [0.2, 0.38, 0.02], 0.0066, { c: 0xe8cc94 });
    rivets(add(d, 'steel'), cross, [[-0.12, 0.182, -0.12], [-0.08, 0.182, -0.15], [0.08, 0.182, -0.15], [0.12, 0.182, -0.12], [0, 0.28, -0.14], [0, 0.11, -0.17]], 0.0085, 0xe8cc94);
    for (const [x, r] of [[-0.035, 0.5], [0.035, -0.5]] as const) add(d, 'steel').add(new THREE.TorusGeometry(0.036, 0.013, 10, 24), [x, 0.425, 0], { r: [0, r, 0], c: 0xc0a878 });
    // 兜の下に垂れる鎖の錣
    add(d, 'mail').carve(skirt(0.13, 0.215, 0.02, 0.17, { folds: 5, amp: 0.012, rag: 0.03, slit: 0, thick: 0.01, seed: 3 }), [-0.27, -0.2, -0.27], [0.27, 0.04, 0.27], 0.0098, { c: 0x8a8478 });
    add(d, 'skin').carve(ell([0, 0.12, 0], [0.12, 0.15, 0.115]), [-0.15, -0.05, -0.15], [0.15, 0.29, 0.15], 0.018, { c: 0x040303 });
  } else {
    // 嘴のように尖った面頬の兜
    const base = uni(0.03, ell([0, 0.14, 0.01], [0.105, 0.145, 0.124]), cap([0, 0.0, 0.01], [0, 0.1, 0.01], 0.093, 0.1));
    const beak = uni(0.014, base, turn([0, 0.09, -0.112], [0.25, 0, 0], (x, y, z) => Math.max(Math.abs(x) * 0.8 - z * 0.62 - 0.054, Math.abs(y) - 0.082, z - 0.05) * 0.8));
    const holes = uni(0, mirror(turn([0.047, 0.158, -0.13], [0, 0, 0.12], slab([0, 0, 0], [0.034, 0.0062, 0.08], 0.004))), ...[0, 1, 2, 3].flatMap((i) => [0, 1].map((k) => mirror(ell([0.024 + i * 0.01, 0.088 - i * 0.014 - k * 0.02, -0.145], [0.0042, 0.0042, 0.06])))));
    const rim: F = (x, y, z) => beak(x, y, z) - (z < 0.03 ? 0.0085 * gauss(y - 0.182 - Math.abs(x) * 0.15, 0.0085) : 0) - 0.014 * gauss(x, 0.0095) * cl01((y - 0.15) * 12) - 0.003 * fold(Math.atan2(x, z - 0.01) * 9) * cl01((y - 0.19) * 18) + noise(x * 13, y * 13, z * 13) * 0.0028;
    add(d, 'steel').carve(cut(rim, holes, 0.003), [-0.15, -0.12, -0.23], [0.15, 0.33, 0.17], 0.0066);
    for (const s of [-1, 1]) add(d, 'steel').cyl(0.02, 0.022, 0.014, 10, [s * 0.112, 0.15, -0.008], { r: [0, 0, Math.PI / 2] });
    for (let i = 0; i < 3; i++) add(d, 'steel').carve(plate(base, (_x, y) => 0.013 + i * 0.004 + Math.max(0, 0.02 - i * 0.035 - y) * 0.2, between(-0.035 - i * 0.035, 0.012 - i * 0.035)), [-0.18, -0.13, -0.17], [0.18, 0.03, 0.18], 0.008, { c: 0xdadada });
    if (look === 'knight') for (const s of [-1, 1]) add(d, 'skin').limb([[s * 0.09, 0.22, 0.01], [s * 0.2, 0.27, 0.05], [s * 0.29, 0.36, 0.05], [s * 0.31, 0.5, -0.01]], 0.03, 0.004, { c: BONE }).limb([[s * 0.26, 0.32, 0.05], [s * 0.36, 0.35, 0.06], [s * 0.41, 0.44, 0.02]], 0.015, 0.003, { c: BONE });
  }
  return d;
}
// ---- 手足 ----
function fist(s: number, b: number, thin: boolean): F {
  // 柄を握り込んだ指。関節ごとに折れる
  const k = thin ? 0.8 : b * 0.92, r = thin ? 0.0105 : 0.0128, fs: F[] = [];
  for (let i = 0; i < 4; i++) {
    const z = (-0.034 + i * 0.0225) * k, q = i === 1 || i === 2 ? 1 : 0.93, A: V3 = [s * 0.02 * k, -0.303 - 0.026 * k * q, z], B: V3 = [s * -0.012 * k, -0.303 - 0.034 * k * q, z], C: V3 = [s * -0.032 * k, -0.303 - 0.012 * k, z];
    fs.push(cap(A, B, r * k * 1.06, r * k), cap(B, C, r * k, r * k * 0.88));
  }
  return uni(0.007, slab([s * 0.012 * k, -0.3, 0], [0.018 * k, 0.034 * k, 0.043 * k], 0.016 * k), cap([s * 0.004, -0.282, -0.045 * k], [s * -0.034 * k, -0.292, -0.036 * k], 0.0135 * k, 0.012 * k), ...fs);
}
/** 皮のすぐ下を縦に走る筋。上下でゆるくねじれる */
const sinew = (x: number, y: number, z: number, n: number): number => fold(Math.atan2(x, z) * n * 0.5 + y * 6 + noise(x * 6, y * 5, z * 6) * 1.4);
/** ぼろ布を斜めに巻き付ける。端はほつれる */
function rag(g: Geo, f: F, y0: number, half: number, lo: V3, hi: V3, seed: number): void {
  g.carve(plate(f, (x, y, z) => 0.006 + 0.0065 * Math.sqrt(Math.abs(Math.sin((y + Math.atan2(z, x) * 0.009) * 105 + seed))) + noise(x * 24 + seed, y * 24, z * 24) * 0.0042,
    (x, y, z) => Math.abs(y - y0 + noise(x * 13 + seed, 2, z * 13) * 0.016) - half - noise(x * 60, seed, z * 60) * 0.012), lo, hi, 0.0062, { c: 0xcbb9a0 });
}
function arm(look: Look, s: number, b: number): Draft {
  const d: Draft = {}, lo: V3 = [-0.11 * b, -0.4, -0.11 * b], hi: V3 = [0.11 * b, 0.09, 0.11 * b];
  if (look === 'thrall') {
    const f = uni(0.022, cap([0, 0.01, 0], [0, -0.3, 0], 0.026, 0.02), ell([s * 0.006, -0.035, 0], [0.041, 0.055, 0.042]), ell([0, -0.14, -0.013], [0.026, 0.075, 0.024]), ell([0, -0.15, 0.014], [0.024, 0.08, 0.022]), ell([0, -0.298, 0.008], [0.03, 0.026, 0.029]));
    const flesh: F = (x, y, z) => { const v = f(x, y, z); return v > 0.03 ? v : v + sinew(x, y, z, 3) * 0.0042 * gauss(y + 0.17, 0.12) + noise(x * 40, y * 26, z * 40) * 0.0026; };
    add(d, 'skin').carve(flesh, lo, hi, 0.0056, { c: FLESH });
    if (s > 0) rag(add(d, 'cloth'), f, -0.135, 0.05, lo, hi, 0);
    return d;
  }
  // 三角筋から肘へ細る腕に、刺し縫いの袖
  const flesh = uni(0.035, ell([s * 0.004, -0.03, 0], [0.066 * b, 0.075, 0.066 * b]), cap([0, 0, 0], [0, -0.3, 0], 0.05 * b, 0.04 * b), ell([0, -0.13, -0.014 * b], [0.048 * b, 0.085, 0.045 * b]), ell([0, -0.14, 0.016 * b], [0.044 * b, 0.09, 0.044 * b]));
  add(d, 'cloth').carve((x, y, z) => quilt(flesh, 7)(x, y, z) - 0.006 * fold(y * 70 + noise(x * 10, y * 6, z * 10) * 3) * gauss(y + 0.27, 0.05), lo, hi, 0.0085, { c: 0xb8aca0 });
  add(d, 'mail').carve(plate(flesh, (x, y, z) => 0.0125 + (-y - 0.02) * 0.06 + 0.005 * fold(Math.atan2(z, x) * 4), (x, y, z) => Math.max(-0.155 - y - noise(x * 12, 1, z * 12) * 0.012, y - 0.06)), lo, hi, 0.0085, { c: 0x9a9a9c });
  if (look === 'pilgrim' && s < 0) { // 左は革の腕帯だけ
    for (const y of [-0.19, -0.225]) add(d, 'leather').carve(plate(flesh, 0.013, between(y - 0.009, y + 0.009), 0.005), lo, hi, 0.0072, { c: LEATHER });
    buckle(add(d, 'steel'), flesh, [-0.08, -0.19, -0.02], -1.3, 0.7);
    return d;
  }
  const st = add(d, 'steel');
  // 上腕の板と、羽の付いた肘当て
  st.carve(plate(flesh, (x, y, z) => 0.0145 + 0.0055 * gauss(Math.abs(y + 0.165) - 0.068, 0.006) + 0.006 * gauss(z, 0.01) * (s * x > 0 ? 1 : 0), (x, y, z) => Math.max(between(-0.24, -0.09)(x, y, z), -s * x - 0.02), 0.005), lo, hi, 0.0078);
  for (const y of [-0.12, -0.21]) { add(d, 'leather').carve(plate(flesh, 0.0125, between(y - 0.008, y + 0.008), 0.005), lo, hi, 0.0076, { c: LEATHER }); buckle(st, flesh, [-s * 0.08, y, 0], s * 1.5, 0.6); }
  const cop = ell([0, -0.3, 0.006], [0.056 * b, 0.05 * b, 0.06 * b]);
  st.carve(plate(cop, (_x, y, z) => 0.005 + 0.008 * gauss(y + 0.3, 0.008) * (z > 0 ? 1 : 0.4), between(-0.345, -0.258)), lo, hi, 0.0078);
  st.carve(turn([s * 0.06 * b, -0.3, 0.004], [0, 0, s * 0.18], (x, y, z) => { const r = Math.hypot(y, z), a = Math.atan2(y, z); return Math.max(Math.abs(x - s * r * 0.24) - 0.0045, r - 0.057 * b * (1 + 0.07 * Math.sin(a * 5))) * 0.8 - 0.003 * gauss(r - 0.05 * b, 0.005) - 0.002 * fold(a * 4); }), [s * 0.06 * b - 0.05, -0.38, -0.085 * b], [s * 0.06 * b + 0.05, -0.22, 0.09 * b], 0.0066);
  st.ball(0.011, [s * 0.064 * b, -0.3, 0.004]);
  return d;
}
function fore(look: Look, s: number, b: number): Draft {
  const d: Draft = {}, thin = look === 'thrall', lo: V3 = [-0.11 * b, -0.32 - 0.06 * b, -0.11 * b], hi: V3 = [0.11 * b, 0.05, 0.11 * b];
  if (thin) {
    const f = uni(0.014, cap([s * 0.008, 0, 0.004], [s * 0.01, -0.262, 0], 0.017, 0.0125), cap([-s * 0.008, 0, -0.004], [-s * 0.008, -0.262, 0], 0.017, 0.0115), ell([0, -0.075, -0.004], [0.029, 0.075, 0.027]), fist(s, 1, true));
    add(d, 'skin').carve((x, y, z) => { const v = f(x, y, z); return v > 0.03 ? v : v + sinew(x, y, z, 4) * 0.0034 * gauss(y + 0.12, 0.1) + noise(x * 44, y * 30, z * 44) * 0.0022; }, lo, hi, 0.005, { c: FLESH });
    if (s < 0) rag(add(d, 'cloth'), f, -0.15, 0.085, lo, hi, 5);
    const iron = add(d, 'steel');
    iron.carve(plate(f, (_x, y) => 0.009 + 0.004 * gauss(Math.abs(y + 0.232) - 0.016, 0.004), (_x, y) => Math.abs(y + 0.232) - 0.019, 0.004), lo, hi, 0.0056, { c: 0x6e5a4c });
    for (let i = 0; i < 4; i++) { // 千切れた鎖が手首から垂れる
      const t = new THREE.TorusGeometry(0.0125, 0.0036, 6, 12); t.scale(0.72, 1.25, 1); if (i % 2) t.rotateY(Math.PI / 2);
      iron.add(t, [s * 0.034, -0.262 - i * 0.0245, 0.012], { c: 0x6a5648 });
    }
    return d;
  }
  const flesh = uni(0.025, cap([0, 0, 0], [0, -0.27, 0], 0.04 * b, 0.03 * b), ell([s * 0.004, -0.075, 0], [0.05 * b, 0.095, 0.048 * b]));
  const hand = fist(s, b, false);
  add(d, 'leather').carve(uni(0.01, (x, y, z) => flesh(x, y, z) + 0.004 * fold(y * 88 + noise(x * 12, y * 8, z * 12) * 3) * gauss(y + 0.255, 0.04), hand), lo, hi, 0.0066 * Math.sqrt(b), { c: LEATHER });
  const st = add(d, 'steel');
  if (look === 'pilgrim' && s < 0) { // 左腕は布を巻いただけ
    const wrap: F = (x, y, z) => 0.0075 + 0.006 * Math.sqrt(Math.abs(Math.sin((y + Math.atan2(z, x) * 0.0085) * 118))) + noise(x * 22, y * 22, z * 22) * 0.003;
    add(d, 'cloth').carve(plate(flesh, wrap, (x, y, z) => between(-0.262, -0.03)(x, y, z) + noise(x * 24, y * 6, z * 24) * 0.008), lo, hi, 0.0062, { c: 0xf4e8d8 });
    return d;
  }
  // 籠手。手首で絞り、口は広がる
  const flare: F = (x, y, z) => 0.0115 + Math.max(0, y + 0.075) * 0.16 + 0.005 * gauss(y + 0.034, 0.006) + 0.0065 * gauss(z, 0.009) * (s * x > 0 ? 1 : 0) + noise(x * 15, y * 15, z * 15) * 0.002;
  const vam = plate(flesh, flare, (x, y, z) => Math.max(between(-0.222, -0.028)(x, y, z), Math.abs(z) < 0.004 && s * x < 0 ? 0.004 - Math.abs(z) : -1), 0.005);
  st.carve(vam, lo, hi, 0.0072);
  rivets(st, vam, [-0.06, -0.12, -0.18].flatMap((y) => [-1, 1].map((q): V3 => [s * 0.03, y, q * 0.055 * b])), 0.0052);
  for (const y of [-0.085, -0.17]) { add(d, 'leather').carve(plate(vam, 0.0055, (x, yy) => Math.max(Math.abs(yy - y) - 0.0085, s * x - 0.02), 0.004), lo, hi, 0.0068, { c: DARK }); buckle(st, vam, [-s * 0.06 * b, y, 0.012], s * 1.5, 0.62); }
  // 手の甲の重ね板と袖口
  st.carve(plate(flesh, (_x, y) => 0.012 + Math.max(0, -0.215 - y) * 0.36 + 0.004 * gauss(y + 0.262, 0.005), between(-0.268, -0.205)), lo, hi, 0.0072, { c: 0xe4e4e4 });
  st.carve(plate(hand, (_x, y) => 0.005 + 0.003 * Math.abs(Math.sin(y * 170)), (x, y) => Math.max(-s * x + 0.008, -0.325 - y, y + 0.262), 0.004), lo, hi, 0.0066, { c: 0xd8d8d8 });
  return d;
}
function leg(look: Look, b: number): Draft {
  const d: Draft = {}, lo: V3 = [-0.13 * b, -0.56, -0.14 * b], hi: V3 = [0.13 * b, 0.1, 0.13 * b];
  if (look === 'thrall') {
    const f = uni(0.028, cap([0, 0, 0], [0, -0.45, 0], 0.044, 0.026), ell([0, -0.15, -0.016], [0.044, 0.13, 0.038]), ell([0, -0.18, 0.018], [0.036, 0.13, 0.032]), ell([0, -0.46, -0.01], [0.036, 0.036, 0.037]));
    add(d, 'skin').carve((x, y, z) => f(x, y, z) + sinew(x, y, z, 3) * 0.006 * gauss(y + 0.22, 0.13) + noise(x * 40, y * 28, z * 40) * 0.0028, lo, hi, 0.0066, { c: FLESH });
    return d;
  }
  const flesh = uni(0.045, cap([0, 0, 0], [0, -0.46, 0], 0.074 * b, 0.048 * b), ell([0, -0.16, -0.016], [0.08 * b, 0.15, 0.076 * b]), ell([0, -0.19, 0.022], [0.07 * b, 0.14, 0.064 * b]));
  add(d, 'cloth').carve((x, y, z) => flesh(x, y, z) - 0.0055 * fold(y * 48 + Math.atan2(z, x) * 1.2 + noise(x * 8, y * 6, z * 8) * 3.4) * (0.5 + gauss(y + 0.4, 0.09)), lo, hi, 0.0092, { c: 0xb0a498 });
  const st = add(d, 'steel');
  if (look === 'pilgrim') {
    for (const y of [-0.22, -0.31]) { add(d, 'leather').carve(plate(flesh, 0.0115, between(y - 0.0105, y + 0.0105), 0.005), lo, hi, 0.0078, { c: LEATHER }); buckle(st, flesh, [0.08, y, -0.045], 1.0, 0.7); }
    const guard = plate(flesh, (x, y) => 0.014 + 0.007 * gauss(x, 0.012) + 0.005 * gauss(Math.abs(y + 0.29) - 0.105, 0.006), (_x, y, z) => Math.max(Math.abs(y + 0.29) - 0.11, z + 0.012), 0.005);
    st.carve(guard, lo, hi, 0.008);
    rivets(st, guard, [-1, 1].flatMap((q) => [-0.21, -0.37].map((y): V3 => [q * 0.06, y, -0.05])));
    return d;
  }
  const cuisse = plate(flesh, (x, y) => 0.0155 + 0.008 * gauss(x, 0.014) + 0.005 * gauss(Math.abs(y + 0.25) - 0.145, 0.007), (_x, y, z) => Math.max(Math.abs(y + 0.25) - 0.15, z - 0.02), 0.005);
  st.carve(cuisse, lo, hi, 0.0088);
  rivets(st, cuisse, [-1, 1].flatMap((q) => [-0.14, -0.22, -0.3, -0.37].map((y): V3 => [q * 0.08 * b, y, -0.005])));
  return d;
}
function shin(look: Look, s: number, b: number): Draft {
  const d: Draft = {}, thin = look === 'thrall', lo: V3 = [-0.12 * b, -0.51, -0.24 * b], hi: V3 = [0.12 * b, 0.09, 0.13 * b], sole = -0.492;
  if (thin) {
    const toes = [0, 1, 2, 3, 4].map((i) => cap([s * (-0.022 + i * 0.0115), -0.474, -0.085 + i * 0.004], [s * (-0.024 + i * 0.0135), -0.483, -0.135 + i * 0.011], 0.0085, 0.007));
    const f = uni(0.014, uni(0.022, cap([0, 0, -0.006], [0, -0.43, 0], 0.027, 0.0165), ell([0, -0.12, 0.018], [0.029, 0.095, 0.028]), ell([0, -0.005, -0.01], [0.034, 0.032, 0.034]), mirror(ell([0.02, -0.425, 0.006], [0.0125, 0.0145, 0.014])), cap([0, -0.45, 0.032], [0, -0.468, -0.085], 0.021, 0.019)), ...toes);
    add(d, 'skin').carve((x, y, z) => Math.max(f(x, y, z) - 0.005 * gauss(x, 0.007) * (z < 0 && y > -0.4 ? 1 : 0) + sinew(x, y, z, 3) * 0.004 * gauss(y + 0.16, 0.1) + noise(x * 40, y * 28, z * 40) * 0.0024, sole - y), lo, hi, 0.006, { c: FLESH });
    rag(add(d, 'cloth'), f, s > 0 ? -0.24 : -0.33, s > 0 ? 0.13 : 0.06, lo, hi, 9);
    return d;
  }
  const calf = uni(0.03, cap([0, 0, 0], [0, -0.42, 0.002], 0.052 * b, 0.034 * b), ell([0, -0.13, 0.022 * b], [0.052 * b, 0.105, 0.05 * b]));
  // 先の尖った靴。踵と底を分ける
  const foot = uni(0.028, cap([0, -0.445, 0.026 * b], [0, -0.462, -0.085 * b], 0.037 * b, 0.031 * b), cap([0, -0.462, -0.085 * b], [s * 0.004, -0.474, -0.175 * b], 0.029 * b, 0.013 * b), cap([0, -0.38, 0], [0, -0.445, 0.014 * b], 0.037 * b));
  const boot: F = (x, y, z) => Math.max(uni(0.03, calf, foot)(x, y, z) - 0.0045 * fold(y * 95 + z * 40 + noise(x * 10, y * 10, z * 10) * 2.6) * gauss(y + 0.4, 0.035), sole + (z > -0.02 && z < 0.012 ? 0.012 : 0) - y);
  add(d, 'leather').carve(boot, lo, hi, 0.0086, { c: LEATHER });
  add(d, 'leather').carve(plate(foot, 0.007, (_x, y, z) => Math.max(y + 0.474, sole + (z > -0.02 && z < 0.012 ? 0.012 : 0) - y), 0.004), lo, hi, 0.0082, { c: DARK });
  const st = add(d, 'steel'), k = 0.0082 * Math.sqrt(b);
  // 膝当て。中央の峰と、外へ張り出す羽
  st.carve(plate(ell([0, 0.004, -0.008], [0.062 * b, 0.06 * b, 0.066 * b]), (x, y) => 0.004 + 0.012 * gauss(x, 0.013) * gauss(y - 0.004, 0.04) + 0.004 * gauss(Math.abs(y - 0.002) - 0.05, 0.006), (x, y, z) => Math.max(between(-0.056, 0.058)(x, y, z), z - 0.026), 0.005), lo, hi, k);
  st.carve(turn([s * 0.064 * b, 0.002, 0.002], [0, s * 0.2, 0], (x, y, z) => { const r = Math.hypot(y * 0.95, z); return Math.max(Math.abs(x - s * r * 0.16) - 0.0045, r - 0.05 * b) * 0.85 - 0.003 * gauss(r - 0.043 * b, 0.005); }), [s * 0.064 * b - 0.04, -0.07 * b, -0.075 * b], [s * 0.064 * b + 0.04, 0.075 * b, 0.075 * b], 0.007);
  for (const y of [-0.068]) st.carve(plate(calf, (x) => 0.021 + 0.007 * gauss(x, 0.012), (_x, yy, z) => Math.max(Math.abs(yy - y) - 0.026, z - 0.01), 0.005), lo, hi, k, { c: 0xdcdcdc });
  // 脛当てと、ふくらはぎを締める革
  const half = look === 'pilgrim', greave = plate(calf, (x, y, z) => 0.0125 + 0.0115 * gauss(x, 0.0125) * (z < 0 ? 1 : 0) + Math.max(0, -0.355 - y) * 0.2 + 0.0045 * gauss(y + 0.398, 0.006), (x, y, z) => Math.max(between(-0.405, -0.078)(x, y, z), z - (half ? 0.006 : 0.1)), 0.005);
  st.carve(greave, lo, hi, k);
  rivets(st, greave, [-1, 1].flatMap((q) => [-0.12, -0.22, -0.33].map((y): V3 => [q * 0.055 * b, y, -0.012])), 0.0052);
  for (const y of [-0.15, -0.29]) { add(d, 'leather').carve(plate(half ? calf : greave, half ? 0.0095 : 0.005, (_x, yy, z) => Math.max(Math.abs(yy - y) - 0.0095, -z), 0.004), lo, hi, k, { c: DARK }); buckle(st, half ? calf : greave, [s * 0.055 * b, y, 0.04], s * 1.1, 0.65); }
  // 鉄靴。甲に沿って細い板を重ねる
  const lames: F = (_x, y, z) => { const q = (z - y * 0.25) * 34; return 0.0065 + (q - Math.floor(q)) * 0.0062; };
  st.carve(plate(foot, lames, (_x, y, z) => Math.max(-0.468 - y, z - 0.026, y + 0.398), 0.004), lo, hi, k * 0.95, { c: 0xdedede });
  return d;
}

const CARVERS: Record<BodyPart, (look: Look, b: number) => Draft> = {
  torso, hips, head, armL: (l, b) => arm(l, -1, b), armR: (l, b) => arm(l, 1, b), foreL: (l, b) => fore(l, -1, b), foreR: (l, b) => fore(l, 1, b),
  legL: leg, legR: leg, shinL: (l, b) => shin(l, -1, b), shinR: (l, b) => shin(l, 1, b),
};
export const BODY_PARTS = Object.keys(CARVERS) as BodyPart[];
/** 体つきの太さ */
export const BULK: Record<Look, number> = { pilgrim: 1, thrall: 0.78, knight: 1.22, giant: 1.5, king: 1.22 };
export function bodyPart(look: Look, name: BodyPart): Part {
  return Object.fromEntries(Object.entries(CARVERS[name](look, BULK[look])).filter(([, g]) => !g.empty).map(([k, g]) => [k, g.build()])) as Part;
}
/** 同じ見た目の体は一度だけ彫る */
export const body = (look: Look): Record<BodyPart, Part> =>
  Object.fromEntries(BODY_PARTS.map((n) => [n, take(`body/${look}/${n}`, () => bodyPart(look, n))])) as Record<BodyPart, Part>;

// ---- 四つ足の部位 ----
export type BeastPart = 'loin' | 'chest' | 'neck' | 'jaw' | 'foreUp' | 'foreLow' | 'hindUp' | 'hindLow' | 'tail';
export type BeastKind = 'hound' | 'pursuer' | 'moon';
export const beast = (kind: BeastKind): Record<BeastPart, Part> => take(`beast/${kind}`, () => beastBody(kind));
export function beastBody(kind: BeastKind): Record<BeastPart, Part> {
  const lean = kind === 'hound';
  const fur = (f: F, amp: number, dir: V3 = [0, 0.2, 1]): F => (x, y, z) => { // 毛並みに沿って伸びた細かな凹凸
    const d = f(x, y, z);
    if (d > 0.06) return d - amp;
    return d + (noise(x * 34 - dir[0] * 20 * x, y * 34, z * (34 - 24 * dir[2])) * 0.7 + noise(x * 70, y * 70, z * 24) * 0.4) * amp + (lean ? 0.0055 * fold(Math.atan2(x, y) * 2.2 + z * 11 + noise(x * 5, y * 5, z * 5) * 2) * (d < 0.03 ? 1 : 0) : 0);
  };
  const A = lean ? 0.007 : 0.017;
  const one = (g: Geo): Part => ({ cloth: g.build() });
  const shag = (g: Geo, n: number, at: (i: number) => { p: V3; q: V3 }, r: number): Geo => { for (let i = 0; i < n; i++) { const { p, q } = at(i); g.limb([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + Math.min(0.025, r * 1.6), (p[2] + q[2]) / 2], q], r, Math.min(0.002, r * 0.3), { c: 0xb8b0a8 }); } return g; };
  const rnd = (i: number, k: number): number => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453 % 1 + 1) % 1;
  const loin = uni(0.08, ell([0, 0.0, 0.42], [0.145, 0.175, 0.24]), cap([0, 0.02, -0.18], [0, 0.0, 0.42], 0.15, lean ? 0.098 : 0.125), mirror(ell([0.1, -0.05, 0.5], [0.075, 0.15, 0.13])), cap([0, 0.13, -0.2], [0, 0.14, 0.6], 0.03));
  const chest = uni(0.07, ell([0, -0.01, 0.0], [0.185, 0.245, 0.29]), mirror(ell([0.13, 0.03, -0.06], [0.085, 0.17, 0.13])), cap([0, 0.17, -0.12], [0, 0.16, 0.2], 0.06));
  const ribs: F = lean ? (x, y, z) => fur(chest, A)(x, y, z) + (z > 0.02 ? Math.sin((z - Math.abs(y) * 0.3) * 80) * 0.007 : 0) : fur(chest, A);
  const skull = uni(0.045, cap([0, -0.01, 0.06], [0, 0.12, -0.24], lean ? 0.165 : 0.15, lean ? 0.118 : 0.105), ell([0, 0.17, -0.34], [0.098, 0.09, 0.12]), cap([0, 0.145, -0.44], [0, 0.105, -0.68], 0.058, 0.036), mirror(cap([0.05, 0.215, -0.38], [0.07, 0.2, -0.3], 0.024)), mirror(ell([0.066, 0.13, -0.36], [0.045, 0.055, 0.07])));
  const face = cut(skull, uni(0, mirror(ell([0.07, 0.19, -0.448], [0.02, 0.014, 0.03])), slab([0, 0.066, -0.6], [0.05, 0.012, 0.14], 0.005), mirror(ell([0.016, 0.118, -0.712], [0.008, 0.007, 0.014]))), 0.01);
  const neck = new Geo().carve(fur(face, A * 0.7), [-0.2, -0.16, -0.76], [0.2, 0.32, 0.22], 0.0115);
  for (const s of [-1, 1]) neck.carve(uni(0.012, turn([s * 0.07, 0.222, -0.255], [1.0, 0, -s * 0.5], cut(uni(0.02, ell([0, 0.03, 0], [0.036, 0.06, 0.018]), cap([0, 0.04, 0], [0, 0.115, 0.006], 0.022, 0.004)), ell([0, 0.045, -0.018], [0.02, 0.055, 0.014]))), ell([s * 0.066, 0.215, -0.262], [0.034, 0.026, 0.036])), [s * 0.07 - 0.12, 0.16, -0.42], [s * 0.07 + 0.12, 0.44, -0.1], 0.0085);
  const chestG = new Geo().carve(ribs, [-0.26, -0.3, -0.36], [0.26, 0.28, 0.36], 0.0135);
  const loinG = new Geo().carve(lean ? (x, y, z) => fur(loin, A)(x, y, z) - 0.008 * gauss(x, 0.014) * (y > 0 ? 0.35 + 0.65 * Math.abs(Math.sin(z * 34)) : 0) + 0.012 * gauss(y + 0.02, 0.05) * gauss(z - 0.13, 0.09) : fur(loin, A), [-0.24, -0.28, -0.36], [0.24, 0.24, 0.72], 0.0135);
  const N = lean ? 70 : 120, len = lean ? 0.13 : 0.24;
  shag(chestG, lean ? 110 : N, (i) => { const a = (rnd(i, 1) - 0.5) * 3.4, z = -0.26 + rnd(i, 2) * 0.5, k = 0.92 - Math.abs(z) * 0.5; const p: V3 = [Math.sin(a) * 0.19 * k, Math.cos(a) * 0.235 * k, z]; return { p, q: [p[0] * (lean ? 1.1 : 1.3), p[1] * (lean ? 1.04 : 1.12) + (lean ? 0 : 0.02), z + len * (0.7 + rnd(i, 3) * 0.7)] }; }, lean ? 0.0062 : 0.017);
  shag(neck, lean ? 50 : 70, (i) => { const a = (rnd(i, 5) - 0.5) * 4.4, k = rnd(i, 6); const p: V3 = [Math.sin(a) * 0.11, 0.08 + Math.cos(a) * 0.1 - k * 0.05, -0.18 + k * 0.18]; return { p, q: [p[0] * 1.7, p[1] + Math.cos(a) * 0.06, p[2] + 0.2 + rnd(i, 7) * 0.12] }; }, 0.015);
  if (lean) { // 痩せた体に、まだらに残った短い毛
    shag(chestG, 260, (i) => { const a = (rnd(i, 11) - 0.5) * 4.6, z = -0.24 + rnd(i, 12) * 0.5, k = Math.sqrt(Math.max(0.1, 1 - (z / 0.31) ** 2)); const p: V3 = [Math.sin(a) * 0.186 * k, -0.01 + Math.cos(a) * 0.243 * k, z]; return { p, q: [p[0] * 1.03, p[1] * 1.0 - 0.012, z + 0.06 + rnd(i, 13) * 0.05] }; }, 0.0036);
    shag(loinG, 240, (i) => { const a = (rnd(i, 14) - 0.5) * 4.2, z = -0.14 + rnd(i, 15) * 0.74, h = z > 0.25 ? 0.165 : 0.125 + Math.max(0, 0.02 - z) * 0.12; const p: V3 = [Math.sin(a) * h * 0.86, 0.01 + Math.cos(a) * h, z]; return { p, q: [p[0] * 1.03, p[1] * 1.0 - 0.012, z + 0.06 + rnd(i, 16) * 0.05] }; }, 0.0036);
    shag(loinG, 44, (i) => { const z = -0.2 + (i / 44) * 0.82; return { p: [(rnd(i, 17) - 0.5) * 0.04, 0.15, z], q: [(rnd(i, 18) - 0.5) * 0.06, 0.155 + rnd(i, 19) * 0.02, z + 0.12] }; }, 0.0055);
    shag(neck, 170, (i) => { const a = (rnd(i, 21) - 0.5) * 4.8, k = rnd(i, 22), R = 0.165 - k * 0.05; const p: V3 = [Math.sin(a) * R, -0.01 + k * 0.12 + Math.cos(a) * R, 0.04 - k * 0.26]; return { p, q: [p[0] * 1.06, p[1] + Math.cos(a) * 0.004 - 0.014, p[2] + 0.07 + rnd(i, 23) * 0.05] }; }, 0.0038);
  }
  const foreUp = uni(0.04, cap([0, 0.06, 0], [0, -0.36, 0.015], 0.085, 0.043), ell([0, -0.08, 0.01], [0.068, 0.15, 0.095]));
  const foreLow = uni(0.025, cap([0, 0, 0], [0, -0.35, -0.01], 0.044, 0.028), ell([0, -0.385, -0.045], [0.05, 0.028, 0.075]), ...[-1, 0, 1].map((i) => cap([i * 0.026, -0.385, -0.07], [i * 0.032, -0.393, -0.115], 0.017)));
  const hindUp = uni(0.05, cap([0, 0.05, 0], [0, -0.36, -0.02], 0.1, 0.045), ell([0, -0.1, 0.02], [0.075, 0.19, 0.125]));
  const L: V3 = [-0.14, -0.45, -0.17], H: V3 = [0.14, 0.19, 0.19];
  return {
    loin: one(loinG), chest: one(chestG), neck: one(neck),
    jaw: one(new Geo().carve(uni(0.02, cap([0, -0.012, 0.0], [0, -0.03, -0.27], 0.042, 0.024), mirror(cap([0.045, 0.0, 0.02], [0.02, -0.025, -0.25], 0.014))), [-0.08, -0.08, -0.32], [0.08, 0.05, 0.07], 0.0095)),
    foreUp: one(new Geo().carve(fur(foreUp, A, [0, 1, 0]), L, H, 0.0115)), foreLow: one(new Geo().carve(fur(foreLow, A * 0.5), L, H, 0.0105)),
    hindUp: one(new Geo().carve(fur(hindUp, A, [0, 1, 0]), L, H, 0.0115)), hindLow: one(new Geo().carve(fur(foreLow, A * 0.5), L, H, 0.0105)),
    tail: one(shag(new Geo().limb([[0, 0, 0], [0, -0.05, 0.25], [0, 0.02, 0.5], [0, 0.12, 0.7]], 0.045, 0.008), lean ? 0 : 30, (i) => { const k = rnd(i, 8), a = rnd(i, 9) * 6.3; return { p: [0, -0.04 + k * 0.1, k * 0.6], q: [Math.cos(a) * 0.09, -0.04 + k * 0.1 + Math.sin(a) * 0.09, k * 0.6 + 0.18] }; }, 0.012)),
  };
}
