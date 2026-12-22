import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { carve, DETAIL, noise, slab, worn } from './sculpt.ts';
import type { F, V3 } from './sculpt.ts';

type Opt = { r?: V3; c?: THREE.ColorRepresentation; rough?: number };

/** 折れ目の浅い所だけ面をなめらかにつなぐ */
function crease(src: THREE.BufferGeometry, limit = 0.72): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src;
  const p = g.attributes.position!, n = p.count;
  const face = new Float32Array(n * 3), near = new Map<string, number[]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    b.sub(a); c.sub(a); b.cross(c); // 長さが面積に比例するので、そのまま重みになる
    for (let k = 0; k < 3; k++) {
      face.set([b.x, b.y, b.z], (i + k) * 3);
      const key = `${Math.round(p.getX(i + k) * 2e3)},${Math.round(p.getY(i + k) * 2e3)},${Math.round(p.getZ(i + k) * 2e3)}`;
      const l = near.get(key);
      if (l) l.push(i + k); else near.set(key, [i + k]);
    }
  }
  const out = new Float32Array(n * 3), cos = Math.cos(limit);
  for (const l of near.values()) for (const i of l) {
    const x = face[i * 3]!, y = face[i * 3 + 1]!, z = face[i * 3 + 2]!, len = Math.hypot(x, y, z) || 1;
    let sx = 0, sy = 0, sz = 0;
    for (const j of l) {
      const u = face[j * 3]!, v = face[j * 3 + 1]!, w = face[j * 3 + 2]!;
      if (u * x + v * y + w * z >= cos * len * Math.hypot(u, v, w) - 1e-12) { sx += u; sy += v; sz += w; }
    }
    const s = Math.hypot(sx, sy, sz) || 1;
    out.set([sx / s, sy / s, sz / s], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

/** 立体を並べて、頂点色つきの一枚の形にまとめる。 */
export class Geo {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, p: V3 = [0, 0, 0], o: Opt = {}): this {
    let geo = g;
    const baked = geo.attributes.color; // 彫った形は、暗がりを持っている
    geo.deleteAttribute('uv');
    geo.deleteAttribute('uv1');
    if (!baked) {
      if (o.rough) {
        const a = geo.attributes.position!, q = o.rough * 1.4;
        for (let i = 0; i < a.count; i++) {
          const x = a.getX(i), y = a.getY(i), z = a.getZ(i), u = x * 1.9 + p[0], v = y * 1.9 + p[1], w = z * 1.9 + p[2];
          a.setXYZ(i, x + noise(u, v, w) * q, y + noise(u + 31, v, w) * q * 0.6, z + noise(u, v + 47, w) * q);
        }
      }
      geo = crease(geo);
    }
    const r = o.r ?? [0, 0, 0];
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2])), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(o.c ?? 0xffffff), n = geo.attributes.position!.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = baked ? baked.getX(i) : 1; col.set([c.r * k, c.g * k, c.b * k], i * 3); }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (!geo.attributes.bake) geo.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(n * 2), 2, true));
    if (!geo.index) geo.setIndex(Array.from({ length: n }, (_, i) => i));
    this.parts.push(geo);
    return this;
  }
  /** 式で彫った形を足す */
  carve(f: F, lo: V3, hi: V3, step: number, o: Opt & { ao?: number; p?: V3 } = {}): this {
    return this.add(carve(f, lo, hi, step, o.ao), o.p, o);
  }
  box(w: number, h: number, d: number, p: V3, o: Opt = {}): this {
    const m = Math.min(w, h, d);
    if (o.rough && m > 0.15) { // 角の欠けた石
      const a = Math.min(m * 0.16, o.rough * 1.1), H: V3 = [w / 2, h / 2, d / 2], e = a * 1.2 + 0.02;
      const f = worn(slab([0, 0, 0], H, Math.min(0.09, m * 0.16)), a, Math.min(2.6, 1.6 / m), p[0] * 3.1 + p[2] * 1.7 + p[1]);
      return this.carve(f, [-H[0] - e, -H[1] - e, -H[2] - e], [H[0] + e, H[1] + e, H[2] + e], Math.max(0.055, Math.min(0.2, Math.max(m / 7, Math.max(w, h, d) / 34))), { ...o, p });
    }
    const b = Math.min(0.05, m * 0.16), s = new THREE.Shape(); // 面取りした角材
    s.moveTo(-w / 2 + b, -h / 2 + b); s.lineTo(w / 2 - b, -h / 2 + b); s.lineTo(w / 2 - b, h / 2 - b); s.lineTo(-w / 2 + b, h / 2 - b); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
    g.translate(0, 0, -d / 2 + b);
    return this.add(g, p, o);
  }
  cyl(rt: number, rb: number, h: number, n: number, p: V3, o: Opt = {}): this {
    const seg = Math.round(Math.max(n * 2.4, 12) / Math.sqrt(DETAIL.k)), b = Math.min(0.04, Math.min(rt, rb) * 0.22, h * 0.25), pts: THREE.Vector2[] = [new THREE.Vector2(0, -h / 2), new THREE.Vector2(rb - b, -h / 2)];
    const rows = o.rough ? Math.max(1, Math.round(h / 0.3)) : 1;
    for (let i = 0; i <= rows; i++) pts.push(new THREE.Vector2(rb + ((rt - rb) * i) / rows, -h / 2 + b + ((h - 2 * b) * i) / rows));
    pts.push(new THREE.Vector2(rt - b, h / 2), new THREE.Vector2(0, h / 2));
    return this.add(new THREE.LatheGeometry(pts, seg), p, o);
  }
  cone(r: number, h: number, n: number, p: V3, o: Opt = {}): this {
    return this.add(new THREE.ConeGeometry(r, h, n <= 4 ? n : n * 2, 1), p, o);
  }
  ball(r: number, p: V3, o: Opt & { s?: V3; n?: number } = {}): this {
    const g = new THREE.IcosahedronGeometry(r, r < 0.03 ? 1 : 3);
    if (o.s) g.scale(...o.s);
    return this.add(g, p, o);
  }
  /** 尖頭アーチ。切石を一つずつ積む。開口の幅 w、柱頭までの高さ h、厚み t、奥行き d。原点は床の中央 */
  arch(w: number, h: number, t: number, d: number, p: V3, o: Opt = {}): this {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r ?? [0, 0, 0]))), base = new THREE.Color(o.c ?? 0xffffff);
    const block = (x: number, y: number, a: number, bw: number, bh: number, bd: number, i: number): void => {
      const c = new THREE.Vector3(x, y, 0).applyQuaternion(q), e = new THREE.Euler().setFromQuaternion(q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a))));
      const k = 0.86 + ((i * 0.618) % 1) * 0.28;
      this.box(bw, bh, bd, [p[0] + c.x, p[1] + c.y, p[2] + c.z], { r: [e.x, e.y, e.z], c: base.clone().multiplyScalar(k), rough: 0.022 });
    };
    const half = w / 2 + t / 2, rise = w * 0.95 + t * 0.8, rows = Math.max(3, Math.round(h / 0.75));
    for (const s of [-1, 1]) {
      for (let i = 0; i < rows; i++) block(s * half, ((i + 0.5) * h) / rows, 0, t * (i % 2 ? 1 : 1.1), h / rows - 0.02, d, i + (s > 0 ? 7 : 0));
      block(s * half, h + 0.02, 0, t * 1.45, 0.17, d * 1.18, 3); // 柱頭
      const N = 6, at = (k: number): [number, number] => { const u = 1 - k; return [s * (u * u * half + 2 * u * k * half * 1.02), h + 0.1 + 2 * u * k * rise * 0.68 + k * k * rise]; };
      for (let i = 0; i < N; i++) {
        const a = at(i / N), b = at((i + 1) / N), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        block((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0]), len * 1.02, t * 0.92, d * 0.95, i * 3 + (s > 0 ? 5 : 1));
      }
    }
    block(0, h + rise + 0.08, 0, t * 0.8, t * 1.25, d * 1.08, 2); // 要石
    return this;
  }
  /** 尖頭形の板。窓や扉や墓石に使う */
  lancet(w: number, h: number, d: number, p: V3, o: Opt = {}): this {
    const b = Math.min(0.045, d * 0.24, w * 0.08), W = w / 2 - b, s = new THREE.Shape();
    s.moveTo(-W, b);
    s.lineTo(-W, h * 0.62);
    s.quadraticCurveTo(-W, h * 0.88, 0, h - b);
    s.quadraticCurveTo(W, h * 0.88, W, h * 0.62);
    s.lineTo(W, b);
    const g = new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 9 });
    g.translate(0, 0, -d / 2 + b);
    return this.add(g, p, o);
  }
  /** 点をなめらかにつなぐ、先細りの枝 */
  limb(pts: readonly V3[], r0: number, r1: number, o: Opt = {}): this {
    const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)));
    const rows = Math.max(2, (pts.length - 1) * (pts.length > 2 ? 4 : 2)), m = r0 > 0.12 ? 11 : r0 > 0.03 ? 8 : 5;
    const fr = curve.computeFrenetFrames(rows, false), pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const c = curve.getPoint(i / rows), r = r0 + ((r1 - r0) * i) / rows, N = fr.normals[i]!, B = fr.binormals[i]!;
      for (let k = 0; k < m; k++) {
        const a = (k / m) * Math.PI * 2, u = Math.cos(a) * r, v = Math.sin(a) * r;
        pos.push(c.x + N.x * u + B.x * v, c.y + N.y * u + B.y * v, c.z + N.z * u + B.z * v);
        if (i < rows) { const p = i * m + k, q = i * m + ((k + 1) % m); idx.push(p, q, q + m, p, q + m, p + m); }
      }
    }
    for (const [row, flip] of [[0, 1], [rows, 0]] as const) for (let k = 1; k + 1 < m; k++) idx.push(row * m, row * m + (flip ? k + 1 : k), row * m + (flip ? k : k + 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return this.add(g, [0, 0, 0], o);
  }
  /** 両刃の刀身。中央に樋を持つ。-z へ伸びる */
  edge(len: number, w: number, t: number, z0: number, o: Opt = {}): this {
    const sec = (k: number, z: number): number[][] => [[-w * k, 0], [-w * 0.42 * k, t], [-w * 0.18 * k, t * 0.55], [w * 0.18 * k, t * 0.55], [w * 0.42 * k, t], [w * k, 0], [w * 0.42 * k, -t], [w * 0.18 * k, -t * 0.55], [-w * 0.18 * k, -t * 0.55], [-w * 0.42 * k, -t]].map(([x, y]) => [x!, y!, z]);
    const rows = [sec(1, z0), sec(0.93, z0 - len * 0.4), sec(0.82, z0 - len * 0.82), sec(0.5, z0 - len * 0.94), sec(0.01, z0 - len)], pos: number[] = [];
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < 10; k++) {
      const a = rows[i]![k]!, b = rows[i]![(k + 1) % 10]!, c = rows[i + 1]![(k + 1) % 10]!, d = rows[i + 1]![k]!;
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return this.add(g, [0, 0, 0], o);
  }
  get empty(): boolean { return this.parts.length === 0; }
  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    if (!g) throw new Error('形をまとめられなかった');
    for (const p of this.parts) p.dispose();
    g.computeBoundingSphere();
    return g;
  }
}
