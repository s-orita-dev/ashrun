// 距離の式で形を彫り、なめらかな面に起こす。隙間の暗がりと角の擦れも、式から頂点色に焼き込む。
import * as THREE from 'three';

export type V3 = readonly [number, number, number];
export type F = (x: number, y: number, z: number) => number;
const sq = Math.sqrt;
const cl = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** 端末の力に合わせた細かさ。1 が標準で、大きいほど粗い */
export const DETAIL = { k: 1 };

// ---- 形 ----
export const cap = (a: V3, b: V3, ra: number, rb = ra): F => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], inv = 1 / (bx * bx + by * by + bz * bz || 1e-9);
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2], t = cl((px * bx + py * by + pz * bz) * inv, 0, 1);
    const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t;
    return sq(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t);
  };
};
export const ell = (c: V3, r: V3): F => {
  const m = Math.min(...r);
  return (x, y, z) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
    const k0 = sq(px * px + py * py + pz * pz);
    if (k0 < 1e-4) return -m;
    const qx = px / r[0], qy = py / r[1], qz = pz / r[2];
    return (k0 * (k0 - 1)) / sq(qx * qx + qy * qy + qz * qz);
  };
};
export const slab = (c: V3, half: V3, r = 0.01): F => (x, y, z) => {
  const qx = Math.abs(x - c[0]) - half[0] + r, qy = Math.abs(y - c[1]) - half[1] + r, qz = Math.abs(z - c[2]) - half[2] + r;
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0), az = Math.max(qz, 0);
  return sq(ax * ax + ay * ay + az * az) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
export const ring = (c: V3, R: number, r: number, flat = 1): F => (x, y, z) => {
  const q = sq((x - c[0]) ** 2 + (z - c[2]) ** 2) - R, h = (y - c[1]) / flat;
  return (sq(q * q + h * h) - r) * Math.min(1, flat);
};
/** y 軸まわりに回した形。R は高さごとの半径 */
export const lathe = (R: (y: number) => number, y0: number, y1: number, c: V3 = [0, 0, 0], squash = 1): F => (x, y, z) => {
  const dy = y - c[1], r = sq((x - c[0]) ** 2 + ((z - c[2]) / squash) ** 2);
  return Math.max((r - R(cl(dy, y0, y1))) * 0.8 * Math.min(1, squash), dy - y1, y0 - dy);
};
// ---- 組み合わせ ----
export const uni = (k: number, ...fs: readonly F[]): F => (x, y, z) => {
  let d = fs[0]!(x, y, z);
  for (let i = 1; i < fs.length; i++) {
    const e = fs[i]!(x, y, z);
    if (k <= 0) { d = Math.min(d, e); continue; }
    const h = Math.max(k - Math.abs(d - e), 0) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  return d;
};
export const cut = (a: F, b: F, k = 0.006): F => (x, y, z) => {
  const d = a(x, y, z), e = -b(x, y, z), h = Math.max(k - Math.abs(d - e), 0) / k;
  return Math.max(d, e) + h * h * k * 0.25;
};
/** 体の表面に、厚み t の板を重ねる。mask が負の所だけに付く */
export const plate = (base: F, t: number | F, mask: F, k = 0.008): F => (x, y, z) => {
  const m = mask(x, y, z);
  if (m > 0.12) return m;
  const d = base(x, y, z) - (typeof t === 'number' ? t : t(x, y, z)), h = Math.max(k - Math.abs(d - m), 0) / k;
  return Math.max(d, m) + h * h * k * 0.25;
};
export const between = (y0: number, y1: number): F => (_x, y) => Math.max(y0 - y, y - y1);
export const strap = (n: V3, d: number, half: number): F => {
  const l = Math.hypot(...n);
  return (x, y, z) => Math.abs((x * n[0] + y * n[1] + z * n[2]) / l - d) - half;
};
export const turn = (p: V3, r: V3, f: F): F => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1)).invert().elements;
  return (x, y, z) => f(m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
};
export const mirror = (f: F): F => (x, y, z) => f(Math.abs(x), y, z);
const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647 ^ 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
/** -1..1 のなめらかな乱れ */
export const noise: F = (x, y, z) => {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = hash(xi, yi, zi), b = hash(xi + 1, yi, zi), c = hash(xi, yi + 1, zi), d = hash(xi + 1, yi + 1, zi);
  const e = hash(xi, yi, zi + 1), f = hash(xi + 1, yi, zi + 1), g = hash(xi, yi + 1, zi + 1), h = hash(xi + 1, yi + 1, zi + 1);
  const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (h - g) * u;
  const m = p + (q - p) * v, n = r + (s - r) * v;
  return (m + (n - m) * w) * 2 - 1;
};
/** 布の襞。谷は鋭く、山は丸い。a は襞に直交する向きの座標 */
export const fold = (a: number): number => { const s = Math.abs(Math.sin(a)); return 1 - 2 * sq(1 - s * s * 0.96); };
export const worn = (f: F, amp: number, freq: number, seed = 0): F => (x, y, z) => {
  const d = f(x, y, z);
  if (d > amp * 4) return d - amp; // 遠い所では乱れを省く
  return d + (noise(x * freq + seed, y * freq, z * freq) * 0.65 + noise(x * freq * 2.7, y * freq * 2.7 + seed, z * freq * 2.7) * 0.35) * amp;
};

/** 式を面に起こす(サーフェスネット)。h は目の細かさ */
export function carve(f: F, lo: V3, hi: V3, step: number, ao = 1): THREE.BufferGeometry {
  const h = step * DETAIL.k, B = 6;
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / h / B) * B + 1) as [number, number, number];
  const [nx, ny, nz] = n;
  const v = new Float32Array(nx * ny * nz).fill(1e3);
  const id = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const reach = h * B * 0.87 * 1.35 + h;
  const live: number[] = [];
  for (let c = 0; c < nz - 1; c += B) for (let b = 0; b < ny - 1; b += B) for (let a = 0; a < nx - 1; a += B) {
    if (Math.abs(f(lo[0] + (a + B / 2) * h, lo[1] + (b + B / 2) * h, lo[2] + (c + B / 2) * h)) > reach) continue;
    live.push(a, b, c);
    for (let k = c; k <= c + B; k++) for (let j = b; j <= b + B; j++) for (let i = a; i <= a + B; i++) {
      const q = id(i, j, k);
      if (v[q] === 1e3) v[q] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
    }
  }
  const at = new Map<number, number>();
  const pos: number[] = [], idx: number[] = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  const g = new Float32Array(8);
  for (let q = 0; q < live.length; q += 3) for (let k = live[q + 2]!; k < live[q + 2]! + B; k++) for (let j = live[q + 1]!; j < live[q + 1]! + B; j++) for (let i = live[q]!; i < live[q]! + B; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { g[c] = v[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!; if (g[c]! < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of E) {
      if ((g[a]! < 0) === (g[b]! < 0)) continue;
      const t = g[a]! / (g[a]! - g[b]!);
      x += (a & 1) + ((b & 1) - (a & 1)) * t;
      y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      m++;
    }
    at.set(id(i, j, k), pos.length / 3);
    pos.push(lo[0] + (i + x / m) * h, lo[1] + (j + y / m) * h, lo[2] + (k + z / m) * h);
  }
  const quad = (a: number | undefined, b: number | undefined, c: number | undefined, d: number | undefined, flip: boolean): void => {
    if (a === undefined || b === undefined || c === undefined || d === undefined) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  const X = 1, Y = nx, Z = nx * ny;
  for (const q of at.keys()) {
    const s = v[q]! < 0;
    if (s !== v[q + X]! < 0) quad(at.get(q), at.get(q - Y), at.get(q - Y - Z), at.get(q - Z), !s);
    if (s !== v[q + Y]! < 0) quad(at.get(q), at.get(q - Z), at.get(q - Z - X), at.get(q - X), !s);
    if (s !== v[q + Z]! < 0) quad(at.get(q), at.get(q - X), at.get(q - X - Y), at.get(q - Y), !s);
  }
  const nv = pos.length / 3, nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), bake = new Uint8Array(nv * 2), e = h * 0.6;
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
    let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
    const l = sq(gx * gx + gy * gy + gz * gz) || 1;
    gx /= l; gy /= l; gz /= l;
    nor.set([gx, gy, gz], i * 3);
    let occ = 0, w = 0.55;
    for (const t of [2.2, 5, 10]) { const r = t * h * ao; occ += w * cl((r - f(x + gx * r, y + gy * r, z + gz * r)) / r, 0, 1.2); w *= 0.62; }
    const r = h * 1.6, wear = cl((f(x - gx * r, y - gy * r, z - gz * r) + r) / r, 0, 1); // 出っ張った角ほど大きい
    const s = cl(1 - occ * 0.95, 0.16, 1) * (1 + wear * 0.55);
    col.set([s, s, s], i * 3);
    bake.set([cl(occ, 0, 1) * 255, wear * 255], i * 2);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('bake', new THREE.BufferAttribute(bake, 2, true));
  out.setIndex(idx);
  return out;
}
