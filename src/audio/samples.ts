// 楽器はすべて波形から計算して作る。外部の音源は使わない。
// 弦・声・金管は、一人ずつ音程も揺れも出だしもずらした奏者を何人も重ね、左右に座らせて録る。
import { makeRng } from '../sim/rng.ts';

export type SampleId =
  | 'strings' | 'spic' | 'cello' | 'choir' | 'ooh' | 'chant' | 'horn' | 'brass' | 'organ'
  | 'timpani' | 'taiko' | 'boom' | 'drum' | 'crash' | 'swell' | 'clang' | 'bell' | 'edge'
  | 'whoosh' | 'step' | 'plate' | 'cloth' | 'thud' | 'growl' | 'breath' | 'fire' | 'wind' | 'impulse';
export type Zone = { root: number; buf: AudioBuffer };
export type Bank = Partial<Record<SampleId, Zone[]>>;

const TAU = Math.PI * 2;
const hz = (n: number): number => 440 * 2 ** ((n - 69) / 12);
type Rnd = () => number;
type Fn = (L: Float32Array, R: Float32Array, sr: number, r: Rnd, root: number, variant: number) => void;
/** roots を複数持つ楽器は、高さごとに録り分ける。take は同じ高さの録り直しの数 */
type Def = { sec: number; roots?: readonly number[]; sr?: number; mono?: boolean; loop?: boolean; make: Fn };

const bump = (f: number, c: number, w: number): number => Math.exp(-(((f - c) / w) ** 2));

// ---- 奏者を重ねる ----
type Players = {
  n: number; cents: number; width: number;
  soft: (f: number, h: number) => number; // 弱く鳴らしたときの倍音
  loud: (f: number, h: number) => number; // 強く鳴らしたときの倍音
  bite: (t: number) => number; // 0=弱い音色 1=強い音色
  env: (t: number, left: number) => number;
  vib: number; vibRate: number; vibIn: number; // 揺れの深さ(セント)、速さ、始まるまで
  late: number; // 出だしのばらつき(秒)
  scoop?: number; // しゃくり上げ(セント)
  air?: (t: number) => number; // 息や弓の擦れる音
};
const SIZE = 2048;
function table(f: number, sr: number, amp: (f: number, h: number) => number, phases: readonly number[]): Float32Array {
  const t = new Float32Array(SIZE + 1);
  for (let h = 1; h < phases.length && f * h < sr * 0.44; h++) {
    const a = amp(f * h, h);
    if (a < 0.0006) continue;
    for (let i = 0; i <= SIZE; i++) t[i]! += Math.sin((TAU * h * i) / SIZE + phases[h]!) * a;
  }
  return t;
}
const players = (o: Players): Fn => (L, R, sr, r, root) => {
  const f = hz(root), n = L.length, phases = Array.from({ length: 90 }, () => r() * TAU);
  const soft = table(f, sr, o.soft, phases), loud = table(f, sr, o.loud, phases);
  for (let v = 0; v < o.n; v++) {
    const seat = o.n === 1 ? 0 : (v / (o.n - 1)) * 2 - 1, pan = (seat * o.width + 1) * (Math.PI / 4), gl = Math.cos(pan) / Math.sqrt(o.n), gr = Math.sin(pan) / Math.sqrt(o.n);
    const det = (r() * 2 - 1) * o.cents, rate = o.vibRate * (0.9 + r() * 0.2), vp = r() * TAU, delay = Math.floor(r() * o.late * sr), depth = o.vib * (0.75 + r() * 0.5), dp = r() * TAU, dr = 0.3 + r() * 0.5;
    let p = r() * SIZE, inc = 0, dInc = 0, mix = 0, dMix = 0, g = 0, dG = 0, y = 0;
    for (let i = delay; i < n; i++) {
      const k = i - delay;
      if (k % 32 === 0) { // 揺れや強さは細かく刻まず、間を直線でつなぐ
        const at = (q: number): [number, number, number] => {
          const t = q / sr, c = det + Math.sin(TAU * rate * t + vp) * depth * Math.min(1, t / o.vibIn) ** 2 + Math.sin(TAU * dr * t + dp) * 3 - (o.scoop ?? 0) * Math.exp(-t / 0.035);
          return [(f * 2 ** (c / 1200) * SIZE) / sr, Math.min(1, Math.max(0, o.bite(t) + Math.sin(TAU * dr * 1.7 * t + vp) * 0.06)), o.env(t, (n - i - (q - k)) / sr) * (1 + 0.07 * Math.sin(TAU * dr * 2.3 * t + dp * 2))];
        };
        const [a, b, c] = at(k), [d, e, h] = at(k + 32);
        inc = a; dInc = (d - a) / 32; mix = b; dMix = (e - b) / 32; g = c; dG = (h - c) / 32;
      }
      const q = p | 0, u = p - q;
      const s = (soft[q]! + (soft[q + 1]! - soft[q]!) * u) * (1 - mix) + (loud[q]! + (loud[q + 1]! - loud[q]!) * u) * mix;
      let out = s * g;
      if (o.air) { y += (r() * 2 - 1 - y) * 0.5; out += y * o.air(k / sr) * g; }
      L[i]! += out * gl; R[i]! += out * gr;
      p += inc; if (p >= SIZE) p -= SIZE;
      inc += dInc; mix += dMix; g += dG;
    }
  }
};
const swellEnv = (a: number, rel: number, pow = 1.4) => (t: number, left: number): number => Math.min(1, t / a) ** pow * Math.min(1, Math.max(0, left) / rel);
const hit = (a: number, dec: number) => (t: number): number => Math.min(1, t / a) * Math.exp(-Math.max(0, t - a) / dec);

// 胴の響き。どの高さを弾いても同じ所が膨らむので、弦らしく聞こえる
const wood = (f: number): number => 0.5 + 0.9 * bump(f, 290, 90) + 0.8 * bump(f, 470, 110) + 0.55 * bump(f, 760, 160) + 0.65 * bump(f, 1250, 330) + 0.5 * bump(f, 2700, 700);
const bow = (f: number, h: number): number => (1 / h) * wood(f) / (1 + (f / 5200) ** 4);
const bowSoft = (f: number, h: number): number => (1 / h ** 1.35) * wood(f) / (1 + (f / 2300) ** 4);
/** 母音。[中心, 幅, 強さ] を高さで男声・女声に寄せる */
const vowel = (open: number) => (f: number, h: number): number => {
  const src = 1 / h ** 0.85, m = open;
  const A = [[640, 130, 1], [1080, 150, 0.62], [2600, 300, 0.3], [3200, 340, 0.2]] as const, U = [[370, 110, 1], [760, 130, 0.34], [2500, 260, 0.08], [3100, 300, 0.04]] as const;
  let g = 0.05 * (f < 1200 ? 1 : 0.2);
  for (let i = 0; i < 4; i++) { const c = U[i]![0] + (A[i]![0] - U[i]![0]) * m; g += bump(f, c * (f > 520 ? 1.12 : 1), U[i]![1] + (A[i]![1] - U[i]![1]) * m) * (U[i]![2] + (A[i]![2] - U[i]![2]) * m); }
  return src * g * 2;
};
const pipe = (power: number, top: number, c: number) => (f: number, h: number): number => (1 / h ** power) * (1 + 0.9 * bump(f, c, c * 0.4)) / (1 + (f / top) ** 4);

// ---- 打つ音 ----
const partials = (ps: readonly (readonly [ratio: number, gain: number, dec: number])[], attack = 0.002, beat = 0): Fn => (L, R, sr, r, root) => {
  const f = hz(root);
  for (const [k, a, dec] of ps) for (const [D, s] of [[L, -1], [R, 1]] as const) {
    const w = (TAU * f * k) / sr, w2 = w * (1 + beat * (0.6 + r())), ph = r() * TAU, ph2 = r() * TAU, n = Math.min(D.length, Math.ceil(dec * 7 * sr));
    for (let i = 0; i < n; i++) D[i]! += (Math.sin(w * i + ph) + (beat ? Math.sin(w2 * i + ph2 + s) * 0.7 : 0)) * a * Math.exp(-i / sr / dec) * Math.min(1, i / sr / attack);
  }
};
const noise = (color: number, env: (t: number) => number, g = 1, hp = 0): Fn => (L, R, sr, r) => {
  for (const D of [L, R]) {
    let y = 0, z = 0;
    for (let i = 0; i < D.length; i++) { y += (r() * 2 - 1 - y) * color; z += (y - z) * hp; D[i]! += (y - z) * env(i / sr) * g; }
  }
};
const drop = (f0: number, f1: number, fall: number, dec: number, g: number, bend = 0): Fn => (L, R, sr) => {
  let p = 0;
  for (let i = 0; i < L.length; i++) {
    const t = i / sr;
    p += (TAU * (f1 + (f0 - f1) * Math.exp(-t / fall))) / sr;
    const s = Math.tanh(Math.sin(p) * (1 + bend)) * g * Math.exp(-t / dec) * Math.min(1, t / 0.002);
    L[i]! += s; R[i]! += s;
  }
};
const all = (...fs: Fn[]): Fn => (L, R, sr, r, root, v) => fs.forEach((f) => f(L, R, sr, r, root, v));
/** 同じ打音を、少しずつずらして何人かで打つ */
const crowd = (n: number, spread: number, f: Fn): Fn => (L, R, sr, r, root, v) => {
  for (let k = 0; k < n; k++) {
    const a = new Float32Array(L.length), b = new Float32Array(L.length), o = Math.floor(r() * spread * sr), rate = 0.94 + r() * 0.12, p = (r() * 1.4 + 0.3) / 2;
    f(a, b, sr * rate, r, root, v);
    for (let i = 0; i + o < L.length; i++) { L[i + o]! += (a[i]! * (1 - p) * 2) / n ** 0.6; R[i + o]! += (b[i]! * p * 2) / n ** 0.6; }
  }
};
/** 鉄の触れ合う音。小さな板がばらばらに鳴る */
const jingle = (n: number, spread: number, base: number, dec: number): Fn => (L, R, sr, r) => {
  for (let k = 0; k < n; k++) {
    const o = Math.floor((r() ** 1.4) * spread * sr), f = base * (0.7 + r() * 1.5), a = 0.3 + r() * 0.7, p = r();
    for (const q of [1, 1.71, 2.53, 3.9]) { const w = (TAU * f * q) / sr, ph = r() * TAU, d = dec * (0.5 + r()) / q ** 0.6; for (let i = 0; i + o < L.length && i / sr < d * 6; i++) { const s = Math.sin(w * i + ph) * a * Math.exp(-i / sr / d) / q; L[i + o]! += s * (1 - p); R[i + o]! += s * p; } }
  }
};

const LONG = 5.2;
const DEFS: Record<SampleId, Def> = {
  impulse: { sec: 4.4, loop: true, make: (L, R, sr, r) => { // 石の大聖堂。低い所ほど長く残る
    for (const D of [L, R]) {
      for (let k = 0; k < 14; k++) { const t = 0.012 + (k / 14) ** 1.3 * 0.11 + r() * 0.006; D[Math.floor(t * sr)]! += (r() < 0.5 ? -1 : 1) * 0.55 * Math.exp(-t * 9); }
      let a = 0, b = 0, c = 0;
      for (let i = 0; i < D.length; i++) {
        const t = i / sr, w = r() * 2 - 1, inn = Math.min(1, Math.max(0, (t - 0.02) / 0.05));
        a += (w - a) * 0.035; b += (w - b) * 0.22; c += (w - c) * 0.75;
        D[i]! += inn * (a * 1.9 * Math.exp(-t / 1.0) + (b - a) * 0.95 * Math.exp(-t / 0.72) + (c - b) * 0.42 * Math.exp(-t / 0.3));
      }
    }
  } },
  strings: { sec: LONG, roots: [38, 46, 54, 62, 70, 78, 86], make: players({ n: 10, cents: 8, width: 0.85, soft: bowSoft, loud: bow, bite: (t) => 0.35 + 0.35 * Math.min(1, t / 0.5), env: swellEnv(0.16, 0.5, 1.2), vib: 13, vibRate: 5.5, vibIn: 0.45, late: 0.045, air: (t) => 0.05 + 0.12 * Math.exp(-t / 0.08) }) },
  spic: { sec: 0.62, roots: [38, 44, 50, 56, 62, 68, 74, 80], make: players({ n: 8, cents: 7, width: 0.8, soft: bowSoft, loud: bow, bite: (t) => Math.exp(-t / 0.12), env: hit(0.007, 0.115), vib: 3, vibRate: 5.5, vibIn: 0.2, late: 0.012, air: (t) => 1.1 * Math.exp(-t / 0.014) + 0.05 }) },
  cello: { sec: LONG, roots: [48, 56, 64, 72], make: players({ n: 2, cents: 3, width: 0.25, soft: bowSoft, loud: bow, bite: (t) => 0.3 + 0.4 * Math.min(1, t / 0.6), env: swellEnv(0.12, 0.45, 1.1), vib: 21, vibRate: 5.2, vibIn: 0.55, late: 0.02, air: (t) => 0.06 + 0.16 * Math.exp(-t / 0.06) }) },
  ooh: { sec: LONG, roots: [50, 58, 66, 74], make: players({ n: 9, cents: 11, width: 0.9, soft: vowel(0), loud: vowel(0.45), bite: () => 0.35, env: swellEnv(0.4, 0.9), vib: 22, vibRate: 5.0, vibIn: 0.7, late: 0.09, air: () => 0.02 }) },
  horn: { sec: LONG, roots: [43, 51, 59, 67], make: players({ n: 4, cents: 5, width: 0.5, soft: pipe(1.9, 1100, 420), loud: pipe(1.15, 2100, 520), bite: (t) => 0.75 * Math.min(1, t / 0.09) * (0.65 + 0.35 * Math.exp(-t / 0.5)), env: swellEnv(0.07, 0.35, 1.1), vib: 4, vibRate: 4.6, vibIn: 0.9, late: 0.02, scoop: 22 }) },
  timpani: { sec: 2.6, roots: [38, 45], make: all(partials([[1, 0.9, 0.62], [1.504, 0.55, 0.5], [1.742, 0.16, 0.3], [2.0, 0.34, 0.36], [2.45, 0.16, 0.22], [2.98, 0.1, 0.16]], 0.0015), noise(0.1, (t) => Math.exp(-t / 0.028), 2.2), drop(170, 74, 0.018, 0.09, 0.8)) },
  taiko: { sec: 1.3, roots: [60], make: crowd(3, 0.012, all(drop(175, 62, 0.028, 0.24, 1, 0.9), drop(360, 150, 0.01, 0.045, 0.45), noise(0.35, (t) => Math.exp(-t / 0.016), 1.3), noise(0.06, (t) => Math.exp(-t / 0.13), 1.5))) },
  boom: { sec: 2.4, roots: [60], make: all(drop(120, 38, 0.07, 0.62, 1.1, 0.7), noise(0.05, (t) => Math.exp(-t / 0.3), 2.4), noise(0.4, (t) => Math.exp(-t / 0.02), 0.7)) },
  drum: { sec: 0.5, roots: [60], make: all(drop(260, 172, 0.012, 0.06, 0.6), noise(0.85, (t) => Math.exp(-t / 0.055), 0.85, 0.1), noise(0.95, (t) => Math.exp(-t / 0.006), 0.6)) },
  bell: { sec: 7, roots: [50], make: partials([[0.5, 0.7, 3.0], [1, 0.85, 2.3], [1.183, 0.62, 1.8], [1.506, 0.34, 1.4], [2, 0.7, 1.3], [2.514, 0.26, 0.8], [2.662, 0.24, 0.75], [3.011, 0.26, 0.6], [4.166, 0.2, 0.36], [5.433, 0.15, 0.22], [6.796, 0.12, 0.13], [8.215, 0.09, 0.08]], 0.0015, 0.0011) },
  clang: { sec: 1.9, roots: [74], sr: 44100, make: all(partials([[1, 0.4, 0.42], [1.48, 0.34, 0.36], [2.41, 0.5, 0.3], [3.57, 0.42, 0.24], [4.86, 0.36, 0.17], [6.9, 0.26, 0.1], [9.3, 0.2, 0.06]], 0.0006, 0.002), noise(0.98, (t) => Math.exp(-t / 0.01), 1.1, 0.2), noise(0.9, (t) => 0.13 * Math.exp(-t / 0.16), 1, 0.5)) },
  edge: { sec: 0.8, roots: [74], sr: 44100, make: (L, R, sr, r) => { // 刃が鞘を走る、低めの擦れ
    for (const D of [L, R]) { let a = 0, b = 0; for (let i = 0; i < D.length; i++) { const t = i / sr, k = 0.3 + 0.45 * Math.min(1, t / 0.22); a += (r() * 2 - 1 - a) * k; b += (a - b) * 0.18; D[i]! += (a - b) * Math.min(1, t / 0.1) ** 2 * Math.exp(-Math.max(0, t - 0.16) / 0.07); } }
    partials([[1.02, 0.12, 0.2], [2.73, 0.12, 0.13], [4.4, 0.07, 0.09]], 0.1)(L, R, sr, r, 74, 0);
  } },
  whoosh: { sec: 0.5, make: (L, R, sr, r) => {
    for (const D of [L, R]) {
      let a = 0, b = 0;
      for (let i = 0; i < D.length; i++) { const t = i / sr / 0.5, k = 0.03 + 0.3 * Math.sin(Math.PI * Math.min(1, t * 1.25)) ** 2; a += (r() * 2 - 1 - a) * k; b += (a - b) * 0.03; D[i] = (a - b) * Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 2 * 1.5; }
    }
  } },
  step: { sec: 0.34, roots: [60], make: all(drop(135, 58, 0.018, 0.055, 0.9, 0.5), noise(0.16, (t) => Math.exp(-t / 0.02), 1.5), noise(0.7, (t) => 0.32 * bump(t, 0.036, 0.013) + 0.16 * bump(t, 0.075, 0.02), 1, 0.12)) },
  plate: { sec: 0.42, sr: 44100, make: all(jingle(9, 0.075, 1500, 0.035), noise(0.8, (t) => 0.2 * bump(t, 0.03, 0.02), 1, 0.3)) },
  cloth: { sec: 0.4, make: noise(0.45, (t) => bump(t, 0.05, 0.03) + 0.6 * bump(t, 0.14, 0.04) + 0.3 * bump(t, 0.23, 0.05), 1, 0.1) },
  thud: { sec: 0.9, make: all(drop(128, 42, 0.05, 0.19, 1, 0.8), noise(0.3, (t) => Math.exp(-t / 0.05), 1.2)) },
  breath: { sec: 1.6, make: (L, R, sr, r) => { // 拾った魂が耳元を過ぎる、息まじりの声
    for (const [D, d] of [[L, 0], [R, 0.05]] as const) { let a = 0, b = 0, c = 0; for (let i = 0; i < D.length; i++) { const t = i / sr - d, e = t < 0 ? 0 : Math.min(1, t / 0.12) * Math.exp(-Math.max(0, t - 0.12) / 0.3); a += (r() * 2 - 1 - a) * 0.28; b += (a - b) * 0.07; c += ((a - b) - c) * 0.5; D[i]! += c * e; } }
  } },
  growl: { sec: 2.2, make: (L, R, sr, r) => {
    let p = 0, q = 0, y = 0;
    for (let i = 0; i < L.length; i++) {
      const t = i / sr;
      p += (TAU * (46 + 12 * Math.sin(t * 4) + (r() - 0.5) * 50)) / sr; q += (TAU * (61 + 9 * Math.sin(t * 5.3) + (r() - 0.5) * 60)) / sr;
      y += (Math.tanh(Math.sin(p) * 3) * 0.55 + Math.tanh(Math.sin(q) * 3) * 0.4 + (r() * 2 - 1) * 0.5 - y) * 0.1;
      L[i] = R[i] = y * Math.sin(Math.min(1, t / 2.2) * Math.PI) ** 0.7 * (0.7 + 0.3 * Math.sin(t * 84));
    }
  } },
  fire: { sec: 4, loop: true, mono: true, make: (L, _R, sr, r) => {
    let y = 0, pop = 0;
    for (let i = 0; i < L.length; i++) { if (r() < 9 / sr) pop = 0.4 + r() * 0.9; pop *= 0.996; y += (r() * 2 - 1 - y) * 0.03; L[i] = y * 0.7 + (r() * 2 - 1) * pop * 0.5; }
    seam(L, sr);
  } },
  wind: { sec: 9, loop: true, mono: true, make: (L, _R, sr, r) => {
    let a = 0, b = 0;
    for (let i = 0; i < L.length; i++) { const t = (i / L.length) * TAU; a += (r() * 2 - 1 - a) * (0.018 + 0.012 * Math.sin(t * 2) + 0.008 * Math.sin(t * 5 + 1)); b += (a - b) * 0.4; L[i] = b * 3.2 * (0.7 + 0.3 * Math.sin(t * 3 + 2)); }
    seam(L, sr);
  } },
  choir: { sec: LONG, roots: [43, 50, 57, 64, 71, 78], make: players({ n: 12, cents: 13, width: 1, soft: vowel(0.45), loud: vowel(1), bite: (t) => 0.4 + 0.5 * Math.min(1, t / 0.5), env: swellEnv(0.15, 0.6, 1.2), vib: 26, vibRate: 5.3, vibIn: 0.6, late: 0.06, scoop: 30, air: (t) => 0.025 + 0.1 * Math.exp(-t / 0.05) }) },
  chant: { sec: 0.95, roots: [43, 50, 57, 64, 71], make: players({ n: 11, cents: 14, width: 1, soft: vowel(0.6), loud: vowel(1), bite: (t) => 0.45 + 0.55 * Math.exp(-t / 0.18), env: hit(0.018, 0.21), vib: 10, vibRate: 5.5, vibIn: 0.3, late: 0.022, scoop: 70, air: (t) => 1.5 * Math.exp(-t / 0.013) + 0.03 }) },
  brass: { sec: LONG, roots: [34, 41, 48, 55, 62, 69], make: players({ n: 5, cents: 6, width: 0.6, soft: pipe(1.35, 1700, 560), loud: pipe(0.72, 3600, 900), bite: (t) => Math.min(1, t / 0.05) * (0.45 + 0.55 * Math.exp(-t / 0.32)), env: (t, left) => Math.min(1, t / 0.035) * (0.62 + 0.38 * Math.exp(-t / 0.28)) * Math.min(1, left / 0.3), vib: 5, vibRate: 4.8, vibIn: 0.8, late: 0.014, scoop: 26 }) },
  organ: { sec: LONG, roots: [38, 48, 58, 68], make: players({ n: 4, cents: 3, width: 0.9, soft: (f, h) => ({ 1: 1, 2: 0.8, 3: 0.3, 4: 0.62, 6: 0.26, 8: 0.36, 12: 0.12, 16: 0.12 }[h] ?? 0.03 / h) / (1 + (f / 5000) ** 4), loud: (_f, h) => 1 / h, bite: () => 0.12, env: swellEnv(0.05, 0.14, 1), vib: 0, vibRate: 1, vibIn: 1, late: 0.01, air: (t) => 0.3 * Math.exp(-t / 0.03) + 0.015 }) },
  crash: { sec: 3.6, sr: 44100, make: all(noise(0.95, (t) => Math.exp(-t / 0.75) * 0.7 + Math.exp(-t / 0.05), 1, 0.35), partials([[4.1, 0.1, 0.7], [5.77, 0.09, 0.6], [7.93, 0.08, 0.5], [9.31, 0.07, 0.42], [11.7, 0.06, 0.3]], 0.002, 0.004)) },
  swell: { sec: 2.4, sr: 44100, make: noise(0.9, (t) => (t < 2.14 ? (t / 2.14) ** 3 : Math.exp(-(t - 2.14) / 0.05)), 1, 0.3) },
};
/** 繰り返しの継ぎ目を、終わりと始まりを重ねて消す */
function seam(d: Float32Array, sr: number): void {
  const n = Math.floor(sr * 0.4);
  for (let i = 0; i < n; i++) { const k = i / n; d[i] = d[i]! * k + d[d.length - n + i]! * (1 - k); }
}

export type Take = { L: Float32Array<ArrayBuffer>; R: Float32Array<ArrayBuffer> | null; sr: number };
/** 1音を波形に起こす。rate は音の装置の細かさ */
export function synth(id: SampleId, root: number, rate: number): Take {
  const def = DEFS[id], seed = 1000 + root * 31 + id.length * 7 + id.charCodeAt(0);
  const sr = id === 'impulse' ? rate : (def.sr ?? 32000); // 残響だけは装置の決まりで本体と同じ細かさにする
  const n = Math.floor(def.sec * sr), L = new Float32Array(n), R = def.mono ? L : new Float32Array(n);
  def.make(L, R, sr, makeRng(seed), root, 0);
  let max = 1e-6, sq = 0;
  for (let i = 0; i < n; i++) { max = Math.max(max, Math.abs(L[i]!), Math.abs(R[i]!)); sq += L[i]! ** 2 + R[i]! ** 2; }
  // 伸ばす楽器は録り分けた高さごとの音量がそろうよう、頂点ではなく平均でそろえる
  const g = id === 'impulse' ? 1 : def.sec === LONG ? 0.2 / Math.sqrt(sq / n / 2) : 0.9 / max, tail = Math.min(n, Math.floor(sr * 0.02));
  for (const D of def.mono ? [L] : [L, R]) for (let i = 0; i < n; i++) D[i]! *= g * (def.loop ? 1 : Math.min(1, (n - i) / tail));
  return { L, R: def.mono ? null : R, sr };
}
/** 作る音の一覧 */
export const SOUNDS = (Object.keys(DEFS) as SampleId[]).flatMap((id) => (DEFS[id].roots ?? [60]).map((root) => ({ id, root })));
export function store(ctx: BaseAudioContext, bank: Bank, id: SampleId, root: number, t: Take): void {
  const buf = ctx.createBuffer(t.R ? 2 : 1, t.L.length, t.sr);
  buf.copyToChannel(t.L, 0);
  if (t.R) buf.copyToChannel(t.R, 1);
  (bank[id] ??= []).push({ root, buf });
}
/** いちばん近い高さで録った音 */
export function zone(bank: Bank, id: SampleId, note: number | undefined): Zone | null {
  const zs = bank[id];
  if (!zs?.length) return null;
  if (note === undefined) return zs[0]!;
  return zs.reduce((a, b) => (Math.abs(b.root - note) < Math.abs(a.root - note) ? b : a));
}
/** 高さで弾き分ける楽器か(そうでなければ note を無視する) */
export const pitched = (id: SampleId): boolean => (DEFS[id].roots?.length ?? 0) > 1 || id === 'bell' || id === 'clang';
