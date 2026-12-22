// 走り方。装いの重さごとに、歩調・沈み・揺れを変える。姿勢はすべてここの曲線から出す。
import type { V3 } from './blows.ts';
import type { Pose } from './figures.ts';

export type Load = 'heavy' | 'light';
export type Gait = {
  steps: number; // 1拍に踏む歩数
  sink: number; // 着地で腰が落ちる深さ
  rise: number; // 蹴り上げで浮く高さ
  lean: number; stride: number; roll: number; arms: number;
  follow: number; // 姿勢の追いつく速さ。小さいほど重い
  bank: number; // 列を移るときの体の傾き
  cam: number; dust: number;
};
export const GAITS: Record<Load, Gait> = {
  heavy: { steps: 1.5, sink: 0.135, rise: 0.035, lean: 0.13, stride: 1.0, roll: 0.1, arms: 0.55, follow: 20, bank: 0.2, cam: 0.075, dust: 1 },
  light: { steps: 2, sink: 0.06, rise: 0.07, lean: 0.0, stride: 1.06, roll: 0.035, arms: 1, follow: 30, bank: 0.11, cam: 0.028, dust: 0.35 },
};

/** 一周期を滑らかにつなぐ曲線。[位相, 値] を昇順に並べる */
function loop(keys: readonly (readonly [number, number])[], p: number): number {
  const n = keys.length, t = p - Math.floor(p);
  let i = n - 1;
  for (let k = 0; k < n; k++) if (keys[k]![0] <= t) i = k;
  const at = (k: number): readonly [number, number] => { const m = ((k % n) + n) % n; return [keys[m]![0] + Math.floor(k / n), keys[m]![1]]; };
  if (t < keys[0]![0]) i = -1;
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), w = c[0] - b[0], u = (t - b[0]) / w;
  const m0 = ((c[1] - a[1]) / (c[0] - a[0])) * w, m1 = ((d[1] - b[1]) / (d[0] - b[0])) * w, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * b[1] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * c[1] + (u3 - u2) * m1;
}
// 位相 0 で踵が着く。0〜0.38 が支える間、そのあと振り戻す
const HIP = [[0, 0.62], [0.16, 0.22], [0.38, -0.62], [0.52, -0.35], [0.72, 0.85], [0.86, 0.98]] as const;
const KNEE = [[0, -0.32], [0.12, -0.72], [0.36, -0.28], [0.56, -1.75], [0.74, -1.35], [0.92, -0.42]] as const;
/** 一歩ごとの腰の高さ。着いた直後に沈み、支えきってから浮く */
const DIP = [[0, 0.25], [0.2, 1], [0.48, 0.35], [0.75, -0.2]] as const;

export const phase = (g: Gait, beat: number): number => (beat * g.steps) / 2;
/** 着地の衝撃。踏んだ瞬間に 1、すぐ消える */
export const impact = (g: Gait, beat: number): number => { const q = beat * g.steps; return Math.exp(-(q - Math.floor(q)) * 7); };
export const stepIndex = (g: Gait, beat: number): number => Math.floor(beat * g.steps);

/** 敵の両足の置き場所 [横, 高さ, 走者へ向かう前後]。背丈 1 あたり。
 *  下がるときは、着いた足が地面に残り、浮いた足が後ろへ回る。firm で踏ん張った構えに移る */
export function footing(beat: number, firm: number, depth: number): [V3, V3] {
  const step = (q: number): V3 => {
    const p = q - Math.floor(q);
    return p < 0.5 ? [0, 0, -0.4 + p * 1.6] : [0, 0.17 * Math.sin((p - 0.5) * 2 * Math.PI), 0.4 * Math.cos((p - 0.5) * 2 * Math.PI)];
  };
  const put = (side: number, a: V3, b: V3): V3 => [side * (0.16 + (b[0] - 0.16) * firm), a[1] * (1 - firm), a[2] + (b[2] - a[2]) * firm];
  return [put(-1, step(beat), [0.2 + depth * 0.08, 0, 0.3 + depth * 0.14]), put(1, step(beat + 0.5), [0.24 + depth * 0.1, 0, -0.3 - depth * 0.08])];
}

export function runPose(g: Gait, beat: number): Pose {
  const p = phase(g, beat), dip = loop(DIP, p * 2), sway = Math.sin(p * Math.PI * 2);
  const hip = (q: number): number => loop(HIP, q) * g.stride + 0.12;
  const knee = (q: number): number => loop(KNEE, q);
  const drop = Math.max(0, dip);
  return {
    y: -0.04 - g.sink * drop + g.rise * Math.max(0, -dip * 4),
    hips: [-0.16 - g.lean * 0.5, sway * 0.2, sway * g.roll * 0.6],
    torso: [-0.2 - g.lean - g.sink * drop * 0.9, -sway * 0.3, -sway * g.roll],
    head: [0.3 + g.lean + g.sink * drop * 1.1, sway * 0.1, 0],
    legL: [hip(p), 0, -0.03], shinL: [knee(p), 0, 0], legR: [hip(p + 0.5), 0, 0.03], shinR: [knee(p + 0.5), 0, 0],
    armL: [-0.1 - sway * 0.85 * g.arms, 0, -0.22 - g.roll], foreL: [1.05 + sway * 0.25 * g.arms, 0, 0],
    // 剣を引きずるように低く構え、一歩ごとに重みで遅れて揺れる
    armR: [-0.42 + Math.sin(p * Math.PI * 2 - 0.7) * 0.3 * g.arms, 0, 0.36 + g.sink * drop * 0.7], foreR: [0.35, 0, 0], hand: [-1.72 + g.sink * drop * 1.1, 0, 0.1],
  };
}
