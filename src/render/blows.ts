// 敵の刃が通る道筋。姿勢はここから逆算するので、刃は必ず「避け方どおりの高さ」を通って走者に届く。
// 座標は敵を中心に、x=敵の右手側 y=高さ f=走者へ向かう向き(すべてメートル)。
import { CONTACT_LAG } from '../sim/config.ts';
import type { Strike } from '../sim/level.ts';

export type V3 = [x: number, y: number, f: number];
export type Reach = {
  /** 刃先を引いて構えるときの、体からの距離 */
  draw: number;
  /** 縦斬りの回転の中心の高さ */
  pivot: number;
  /** 刃の中心が走者を通る高さ */
  y: Record<Strike, number>;
  /** 刃の太さ(中心から縁まで) */
  thick: number;
};
/** 走者の体の高さ。立てば頭がここ、伏せれば頭がここ */
export const BODY = { stand: 1.7, tuck: 1.0 } as const;
export const REACH = {
  giant: { draw: 3.1, pivot: 2.7, y: { high: 1.75, low: 0.62, slam: 0.62 }, thick: 0.6 },
  king: { draw: 2.7, pivot: 2.2, y: { high: 1.4, low: 0.32, slam: 0.25 }, thick: 0.25 },
  moon: { draw: 2.2, pivot: 2.2, y: { high: 1.45, low: 0.4, slam: 0.3 }, thick: 0.35 },
  knight: { draw: 1.9, pivot: 1.7, y: { high: 1.4, low: 0.32, slam: 0.25 }, thick: 0.25 },
  thrall: { draw: 1.2, pivot: 1.35, y: { high: 1.35, low: 0.32, slam: 0.25 }, thick: 0.15 },
} as const satisfies Record<string, Reach>;

/** 振り始め。押すべき拍とぴったり同じにして、「動いたら押す」で避けられるようにする */
export const RELEASE = CONTACT_LAG;
/** 振り抜いて止まるまでの拍数 */
export const THROUGH = 0.45;

// 引いた角度。横振りは真横に張り出し、走者から見て体の陰に隠れないようにする
const WIND = { sweep: 1.62, slam: 2.0 };
const SWEEP_END = -1.9;
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** 振りの進み。構え 0、届く瞬間 1、振り抜き 2 */
export function swingAt(beats: number): number {
  if (beats >= RELEASE) return 0;
  if (beats >= 0) return ((RELEASE - beats) / RELEASE) ** 1.7;
  const q = Math.min(1, -beats / THROUGH);
  return 1 + (1 - (1 - q) ** 2);
}
/** 進み u のときの刃先の位置と、刃の進む向き。at は走者のいる場所(敵から見た横のずれと距離) */
export function blow(strike: Strike, u: number, at: { x: number; f: number }, r: Reach): { tip: V3; edge: V3 } {
  const aim = Math.atan2(at.x, at.f), far = Math.hypot(at.x, at.f), k = Math.min(1, u), e = Math.max(0, u - 1);
  if (strike === 'slam') {
    // 頭上の後ろから、走者のいる列へまっすぐ落ちる。落ちたあとは地面に残る
    const hit = Math.atan2(r.y.slam - r.pivot, far), a = lerp(WIND.slam, hit, k), len = lerp(r.draw, Math.hypot(far, r.y.slam - r.pivot), k * k);
    const c = Math.cos(a) * len, sx = Math.sin(aim), sf = Math.cos(aim);
    return { tip: [sx * c, r.pivot + Math.sin(a) * len + e * 0.1, sf * c], edge: [sx * Math.sin(a), -Math.cos(a), sf * Math.sin(a)] };
  }
  const a = e > 0 ? lerp(aim, SWEEP_END, e) : lerp(WIND.sweep, aim, k), len = e > 0 ? lerp(far, r.draw, e) : lerp(r.draw, far, k);
  return { tip: [Math.sin(a) * len, r.y[strike] + e * e * 0.5, Math.cos(a) * len], edge: [-Math.cos(a), 0, Math.sin(a)] };
}

export type Held = { tip: V3; edge: V3 };
const clamp01 = (k: number): number => Math.min(1, Math.max(0, k));
const ease = (k: number): number => k * k * (3 - 2 * k);
/** 攻めていないときの持ち方。右肩に担ぐ */
export const rest = (r: Reach): Held => ({ tip: [r.draw * 0.42, r.pivot * 1.45, -0.7], edge: [0.2, -0.75, -0.6] });
/** 体勢を崩したとき。武器を前の地面に突いて、体を支える */
export const lean = (r: Reach): Held => ({ tip: [r.draw * 0.3, r.y.slam, r.draw * 0.75], edge: [0, -1, 0.2] });
/** 構えへ移る途中も含めた刃の位置。w は構えの深さ、u は振りの進み */
export function hold(strike: Strike, beats: number, tell: number, at: { x: number; f: number }, r: Reach, from: Held): Held & { w: number; u: number } {
  const u = swingAt(beats), w = ease(clamp01((tell - beats) / Math.max(0.15, Math.min(1, tell - RELEASE - 0.1))));
  if (w <= 0) return { ...from, w, u };
  const b = blow(strike, u, at, r);
  if (w >= 1) return { ...b, w, u };
  const tip = from.tip.map((v, i) => lerp(v, b.tip[i]!, w)) as V3, edge = from.edge.map((v, i) => lerp(v, b.edge[i]!, w)) as V3;
  // 自分の体を突き抜けないよう、胴のまわりをよけて回す
  const d = Math.hypot(tip[0], tip[2]), near = r.draw * 0.5;
  if (d < near && tip[1] < r.pivot * 1.2) { const k = near / Math.max(0.05, d); tip[0] *= k; tip[2] *= k; }
  return { tip, edge, w, u };
}
/** 踏み込みの深さ。届く瞬間に 1、離れると 0 */
export function closing(beats: number): number {
  return beats >= 0 ? ease(clamp01((0.8 - beats) / 0.8)) : 1 - ease(clamp01((-beats - 0.25) / 0.8));
}
/** 足を止めて踏ん張る度合い。地面を滑りながら構える */
export function bracing(beats: number): number {
  return beats >= 0 ? ease(clamp01((1.35 - beats) / 0.5)) : 1 - ease(clamp01((-beats - 0.3) / 0.4));
}
