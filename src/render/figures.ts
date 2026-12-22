import * as THREE from 'three';
import type { Strike } from '../sim/level.ts';
import { Geo } from './geo.ts';
import { glow, setDissolve, surface } from './materials.ts';
import { hold, REACH, RELEASE, rest, swingAt } from './blows.ts';
import type { Held, V3 } from './blows.ts';
import { footing } from './gait.ts';
import { beast, body as sculpted, BULK } from './bodies.ts';
import type { BeastPart, BodyPart, Slot } from './bodies.ts';

type E3 = readonly [number, number, number];
const JOINTS = ['hips', 'torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR', 'hand'] as const;
type Joint = (typeof JOINTS)[number];
/** 指定のない関節は 0。y は腰の上下、spin は体ごとの前転 */
export type Pose = Partial<Record<Joint, E3>> & { y?: number; spin?: number };
type FullPose = Record<Joint, [number, number, number]> & { y: number; spin: number };

const blank = (): FullPose => {
  const o = { y: 0, spin: 0 } as FullPose;
  for (const j of JOINTS) o[j] = [0, 0, 0];
  return o;
};
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const ease = (k: number): number => k * k * (3 - 2 * k);
export const clamp01 = (k: number): number => Math.min(1, Math.max(0, k));

export function mix(a: Pose, b: Pose, k: number): Pose {
  const o = blank();
  for (const j of JOINTS) {
    const p = a[j] ?? [0, 0, 0], q = b[j] ?? [0, 0, 0];
    for (let i = 0; i < 3; i++) o[j][i] = lerp(p[i]!, q[i]!, k);
  }
  o.y = lerp(a.y ?? 0, b.y ?? 0, k);
  o.spin = lerp(a.spin ?? 0, b.spin ?? 0, k);
  return o;
}

// ---- 姿勢 ----
const ALONG: E3 = [-1.35, 0, 0]; // 武器を腕の延長に向ける手首
export const JUMP: Pose = {
  y: 0.05, hips: [-0.12, 0, 0], torso: [-0.3, 0.1, 0], head: [0.3, 0, 0],
  legL: [1.35, 0, 0], shinL: [-1.5, 0, 0], legR: [-0.35, 0, 0], shinR: [-0.95, 0, 0],
  armL: [0.6, 0, -1.0], foreL: [0.7, 0, 0], armR: [-0.7, 0, 0.9], foreR: [0.3, 0, 0], hand: [-1.6, 0, 0],
};
export const TUCK: Pose = {
  y: -0.52, hips: [-0.5, 0, 0], torso: [-0.95, 0, 0], head: [-0.6, 0, 0],
  legL: [2.0, 0, 0], shinL: [-2.2, 0, 0], legR: [1.8, 0, 0], shinR: [-2.1, 0, 0],
  armL: [1.3, 0, -0.2], foreL: [1.4, 0, 0], armR: [1.0, 0, 0.35], foreR: [1.2, 0, 0], hand: [-1.4, 0, 0],
};
export const SIT: Pose = {
  y: -0.62, hips: [-0.1, 0, 0], torso: [-0.28, 0, 0], head: [-0.22, 0, 0],
  legL: [1.75, 0, -0.35], shinL: [-1.9, 0, 0], legR: [1.35, 0, 0.3], shinR: [-1.05, 0, 0],
  armL: [0.85, 0, -0.1], foreL: [0.9, 0, 0], armR: [0.75, 0, 0.2], foreR: [0.75, 0, 0], hand: [-0.9, 0.3, 0],
};
export const COLLAPSE: Pose = {
  y: -0.72, hips: [-1.35, 0.2, 0.15], torso: [-0.15, 0.2, 0], head: [-0.4, 0.4, 0],
  legL: [0.1, 0, -0.2], shinL: [-0.3, 0, 0], legR: [0.5, 0, 0.1], shinR: [-0.9, 0, 0],
  armL: [2.4, 0, -0.5], foreL: [0.4, 0, 0], armR: [2.0, 0, 0.7], foreR: [0.3, 0, 0], hand: [-1.2, 0, 0],
};
export const STAND: Pose = {
  y: -0.05, torso: [-0.18, 0, 0], head: [0.05, 0, 0], legL: [0.18, 0, -0.1], shinL: [-0.25, 0, 0], legR: [-0.12, 0, 0.1], shinR: [-0.2, 0, 0],
  armL: [0.2, 0, -0.25], foreL: [0.45, 0, 0], armR: [0.05, 0, 0.25], foreR: [0.3, 0, 0], hand: [-1.5, 0, 0],
};
const SLASH_A: Pose = { ...STAND, torso: [-0.1, -0.9, 0], armR: [2.5, 0, 0.6], foreR: [0.5, 0, 0], hand: ALONG, armL: [0.5, 0, -0.9] };
const SLASH_B: Pose = { ...STAND, torso: [-0.45, 0.9, 0], armR: [0.35, 0, -0.55], foreR: [0.15, 0, 0], hand: ALONG, armL: [-0.7, 0, -0.7] };

/** 刃の道筋に合わせた胴の動き。右腕と武器は wield が刃から逆算する */
function bodyFor(strike: Strike, h: Held & { w: number; u: number }): { torso: E3; head: E3; armL: E3; foreL: E3; depth: number } {
  const k = Math.min(1, h.u), az = Math.max(-1.9, Math.min(2.2, Math.atan2(h.tip[0], h.tip[2])));
  if (strike === 'slam') {
    const pitch = lerp(0.3, -0.95, k * k);
    return { torso: [pitch, -0.35 * (1 - k), 0], head: [-pitch * 0.75, 0.3 * (1 - k), 0], armL: [lerp(2.6, 1.0, k), 0, -0.2], foreL: [0.35, 0, 0], depth: lerp(0.15, 0.95, k) };
  }
  const low = strike === 'low', pitch = low ? lerp(-0.72, -0.95, k) : lerp(-0.22, -0.5, k);
  return { torso: [pitch, -az * 0.5, 0], head: [-pitch * 0.7, az * 0.42, 0], armL: [0.7, 0, -0.75], foreL: [0.9, 0, 0], depth: low ? 1 : 0.35 };
}
export function slashPose(k: number): Pose {
  return k < 0.25 ? SLASH_A : mix(SLASH_A, SLASH_B, ease(clamp01((k - 0.25) / 0.35)));
}

// ---- 布 ----
/** 肩から垂れる外套。風と走りで裾ほど大きくなびく */
class Cloth {
  readonly mesh: THREE.Mesh;
  private readonly nx = 41;
  private readonly ny = 25;
  private readonly tear: number[] = [];
  private readonly w: number;
  private readonly h: number;
  constructor(w: number, h: number, mat: THREE.Material) {
    this.w = w;
    this.h = h;
    const g = new THREE.PlaneGeometry(1, 1, this.nx - 1, this.ny - 1);
    const col = new Float32Array(this.nx * this.ny * 3).fill(1);
    for (let i = 0; i < this.nx; i++) this.tear.push(0.8 + 0.12 * Math.sin(i * 0.9) + 0.16 * Math.abs(Math.sin(i * 12.9898) * 43758.5 % 1));
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) col.fill((1 - (j / this.ny) * 0.45) * (0.72 + 0.34 * (0.5 + 0.5 * Math.cos((i / (this.nx - 1) - 0.5) * 34))), (j * this.nx + i) * 3, (j * this.nx + i) * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }
  update(t: number, wind: number, sway: number): void {
    const p = this.mesh.geometry.attributes.position!;
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      const u = i / (this.nx - 1) - 0.5;
      const v = (j / (this.ny - 1)) * (1 + (this.tear[i]! - 1) * Math.max(0, (j / (this.ny - 1) - 0.7) / 0.3));
      const lift = wind * v * v;
      const flap = Math.sin(t * 11 - v * 5 + u * 3) * 0.09 * v * (0.3 + wind) + Math.sin(t * 7.3 + u * 8 - v * 3) * 0.05 * v * (0.3 + wind);
      const width = this.w * (0.62 + v * 0.62);
      p.setXYZ(j * this.nx + i,
        u * width + sway * v * v * 0.5,
        -this.h * v * (1 - lift * 0.33),
        0.13 - Math.cos(u * 2.6) * 0.0 + (1 - Math.cos(u * 2.4)) * -0.22 * (1 - v * 0.4) + lift * this.h * 0.72 + flap + v * 0.08 + Math.cos(u * 34 + Math.sin(v * 5) * 0.8) * 0.026 * (0.25 + v)); // 縦に走る襞
    }
    p.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

const V = { a: new THREE.Vector3(), b: new THREE.Vector3(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), r: new THREE.Quaternion() };
/** 関節を、世界から見た向き m に合わせる */
function orient(g: THREE.Object3D, m: THREE.Matrix4): void {
  g.quaternion.copy(g.parent!.getWorldQuaternion(V.q).invert()).multiply(V.r.setFromRotationMatrix(m));
  g.updateMatrixWorld(true);
}
/** 付け根から先端 to へ、同じ長さ bone の二本の骨を曲げて届かせる。pole は関節を張り出す側、knee は膝のように後ろへ折れる向き */
function bend(up: THREE.Object3D, low: THREE.Object3D, to: THREE.Vector3, bone: number, pole: THREE.Vector3, knee = false): void {
  const from = up.getWorldPosition(new THREE.Vector3()), u = to.clone().sub(from), d = Math.min(bone * 1.99, Math.max(bone * 0.5, u.length())), half = d / 2;
  u.normalize();
  const end = from.clone().addScaledVector(u, d), side = pole.clone().sub(from);
  side.addScaledVector(u, -side.dot(u)).normalize();
  const mid = from.clone().addScaledVector(u, half).addScaledVector(side, Math.sqrt(Math.max(0, bone * bone - half * half)));
  const x = new THREE.Vector3().crossVectors(u, side).multiplyScalar(knee ? 1 : -1).normalize();
  for (const [j, a, b] of [[up, from, mid], [low, mid, end]] as const) {
    const y = a.clone().sub(b).normalize();
    orient(j, V.m.makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
  }
}

/** 道中の敵。その場で構え、すれ違いざまに振る */
export function meet(fig: Humanoid, kind: 'thrall' | 'knight', strike: Strike, beats: number, tell: number, at: { x: number; f: number }, t: number, floor: number): void {
  const r = REACH[kind];
  fig.fight(strike, hold(strike, beats, tell, at, r, rest(r)), { back: null, firm: 1, face: fig.root.rotation.y, floor, t, both: kind === 'knight', k: 1, sink: 1 });
}

// ---- 人の形 ----
export type Look = 'pilgrim' | 'thrall' | 'knight' | 'giant' | 'king';
export class Humanoid {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly j = {} as Record<Joint, THREE.Group>;
  readonly tip = new THREE.Object3D(); // 刃先。光らせる位置
  readonly mats: THREE.MeshStandardMaterial[] = [];
  readonly blade: THREE.MeshStandardMaterial;
  private readonly plates: THREE.Mesh[] = [];
  /** 軽装では鉄の板を外す */
  bare(on: boolean): void { for (const m of this.plates) if (m.parent !== this.j.head) m.visible = !on; }
  private readonly cloth: Cloth | null = null;
  private cur: Pose = STAND;
  get pose(): Pose { return this.cur; }
  readonly height: number;

  constructor(look: Look) {
    this.height = look === 'giant' ? 2.55 : look === 'king' ? 1.95 : look === 'knight' ? 1.32 : 1;
    const armor = this.mat(look === 'thrall' ? { kind: 'leather' as const, color: 0x7d766a, rough: 0.95 }
      : look === 'king' ? { color: 0x54443c, rough: 0.42, metal: 0.8, bump: 0.03 }
      : look === 'giant' ? { color: 0x6b6862, rough: 0.56, metal: 0.85 }
      : look === 'knight' ? { color: 0x7c8086, rough: 0.4, metal: 0.85 } : { color: 0x9a9ea4, rough: 0.36, metal: 0.85 });
    const cloth = this.mat({
      kind: 'cloth',
      color: look === 'pilgrim' ? 0x3d3a42 : look === 'king' ? 0x5a1c10 : look === 'knight' ? 0x4a2622 : 0x4b463c, rough: 0.95, bump: 0.03, side: THREE.DoubleSide,
      ...(look === 'king' ? { emissive: 0xff4a10, glow: 0.35 } : {}),
    });
    this.blade = this.mat({ kind: 'steel', color: 0xb9bcc0, rough: 0.28, metal: 0.9, bump: 0.015, contrast: 0.5, emissive: look === 'king' ? 0xff6a1a : 0x9fd0ff, glow: look === 'king' ? 2.2 : 0 });
    const eye = glow(look === 'king' ? 0xffa040 : look === 'giant' ? 0xffc070 : 0xff5a30, look === 'pilgrim' ? 0 : 5);

    const J = (n: Joint, parent: THREE.Object3D, p: E3): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(...p);
      parent.add(g);
      this.j[n] = g;
      return g;
    };
    const put = (parent: THREE.Object3D, geo: Geo, m: THREE.Material): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo.build(), m);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.body);
    this.body.scale.setScalar(this.height);
    const b = BULK[look];
    const hips = J('hips', this.body, [0, 0.95, 0]);
    const torso = J('torso', hips, [0, 0.06, 0]);
    const head = J('head', torso, [0, 0.62, 0]);
    J('armL', torso, [-0.25 * b, 0.5, 0]);
    J('armR', torso, [0.25 * b, 0.5, 0]);
    J('foreL', this.j.armL, [0, -0.3, 0]);
    J('foreR', this.j.armR, [0, -0.3, 0]);
    J('legL', hips, [-0.12 * b, 0, 0]);
    J('legR', hips, [0.12 * b, 0, 0]);
    J('shinL', this.j.legL, [0, -0.46, 0]);
    J('shinR', this.j.legR, [0, -0.46, 0]);
    J('hand', this.j.foreR, [0, -0.3, 0]);

    // 彫った部位を関節に載せる
    const slots = {
      steel: armor, cloth, mail: this.mat({ kind: 'mail', color: look === 'king' ? 0x6a5048 : 0x8e9298, rough: 0.42, metal: 0.8 }),
      leather: this.mat({ kind: 'leather', color: 0xffffff, rough: 0.6 }), skin: this.mat({ kind: 'skin', color: 0xffffff, rough: 0.6 }),
    };
    for (const [name, part] of Object.entries(sculpted(look))) for (const [slot, geo] of Object.entries(part)) {
      const mesh = new THREE.Mesh(geo, slots[slot as Slot]);
      mesh.castShadow = true;
      this.j[name as BodyPart].add(mesh);
      if (slot === 'steel' || slot === 'mail') this.plates.push(mesh);
    }
    if (look !== 'pilgrim') {
      const [ex, ey, ez] = look === 'thrall' ? [0.033, 0.112, -0.085] : look === 'giant' ? [0.058, 0.138, -0.135] : [0.046, 0.158, -0.112];
      const er = look === 'thrall' ? 0.0085 : 0.0125;
      put(head, new Geo().ball(er, [ex!, ey!, ez!]).ball(er, [-ex!, ey!, ez!]), eye).castShadow = false;
    }
    if (look === 'king') {
      const crown = new Geo();
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; crown.limb([[Math.sin(a) * 0.12, 0.24, Math.cos(a) * 0.13], [Math.sin(a) * 0.17, 0.36, Math.cos(a) * 0.18], [Math.sin(a) * 0.15, 0.52 + (i % 2) * 0.09, Math.cos(a) * 0.16]], 0.018, 0.003); }
      put(head, crown, glow(0xff8a2a, 2.6));
    }
    if (look === 'pilgrim') { // 腰に下げた小さな灯
      put(hips, new Geo().cyl(0.032, 0.036, 0.014, 10, [-0.2, -0.17, 0.07]).cyl(0.034, 0.03, 0.014, 10, [-0.2, -0.075, 0.07]).cone(0.03, 0.03, 8, [-0.2, -0.055, 0.07]).limb([[-0.2, -0.04, 0.07], [-0.185, 0.0, 0.055], [-0.16, 0.02, 0.04]], 0.004, 0.004), armor);
      put(hips, new Geo().ball(0.02, [-0.2, -0.122, 0.07], { s: [0.8, 1.5, 0.8] }), glow(0xffa850, 5)).castShadow = false;
    }
    this.weapon(look, put);
    if (look !== 'thrall' && look !== 'giant') {
      this.cloth = new Cloth(look === 'pilgrim' ? 0.72 : 0.95, look === 'pilgrim' ? 1.12 : 1.3, cloth);
      this.cloth.mesh.position.set(0, look === 'pilgrim' ? 0.53 : 0.57, look === 'pilgrim' ? 0.045 : 0.07);
      torso.add(this.cloth.mesh);
    }
    this.set(STAND);
  }
  private mat(o: Parameters<typeof surface>[0]): THREE.MeshStandardMaterial {
    const m = surface({ scale: 1.6, ...o, local: true });
    this.mats.push(m);
    return m;
  }
  private weapon(look: Look, put: (p: THREE.Object3D, g: Geo, m: THREE.Material) => THREE.Mesh): void {
    const hand = this.j.hand;
    const g = new Geo();
    const grip = new Geo().cyl(0.018, 0.018, 0.26, 5, [0, 0, -0.02], { r: [Math.PI / 2, 0, 0], c: 0x3a2a20 });
    let len = 1.05;
    if (look === 'giant') { // 撞木と鐘をひとつにした槌
      len = 1.25;
      grip.cyl(0.03, 0.036, 1.5, 10, [0, 0, -0.45], { r: [Math.PI / 2, 0, 0], c: 0x4a3a2c });
      const z = Math.PI / 2, pts = [[0, 0.3], [0.09, 0.3], [0.135, 0.27], [0.15, 0.2], [0.155, 0.13], [0.172, 0.125], [0.172, 0.1], [0.158, 0.095], [0.165, 0.0], [0.185, -0.1], [0.205, -0.105], [0.21, -0.135], [0.2, -0.14], [0.235, -0.22], [0.275, -0.255], [0.265, -0.285], [0.22, -0.27], [0.15, -0.1], [0.0, -0.05]].map(([x, y]) => new THREE.Vector2(x, y));
      pts.reverse(); // 下から上へ並べると、面が外を向く
      g.add(new THREE.LatheGeometry(pts, 36), [0, 0, -1.2], { r: [0, 0, z], c: 0xb08a50 });
      g.cyl(0.1, 0.13, 0.2, 12, [-0.36, 0, -1.2], { r: [0, 0, z], c: 0x6a5a40 }).cyl(0.045, 0.045, 0.34, 10, [0, 0, -1.2], { r: [z, 0, 0], c: 0x6a5a40 });
      for (let i = 0; i < 9; i++) { const l = new THREE.TorusGeometry(0.036, 0.011, 6, 12); l.scale(1, 1.4, 1); grip.add(l, [0.02 * (i % 2), -0.05 - Math.sin((i / 8) * Math.PI) * 0.2, -0.95 + i * 0.105], { r: [i % 2 ? 1.57 : 0.3, 0, 0.5], c: 0x8a7a68 }); }
    } else if (look === 'knight') { // 斧槍
      len = 1.45;
      grip.cyl(0.02, 0.022, 1.8, 6, [0, 0, -0.55], { r: [Math.PI / 2, 0, 0], c: 0x3a2a20 });
      g.cone(0.05, 0.42, 4, [0, 0, -1.6], { r: [-Math.PI / 2, 0, 0] });
      const s = new THREE.Shape();
      s.moveTo(0, -0.12);
      s.quadraticCurveTo(0.22, -0.18, 0.34, -0.36);
      s.quadraticCurveTo(0.42, 0, 0.34, 0.36);
      s.quadraticCurveTo(0.22, 0.18, 0, 0.12);
      const blade = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 12 });
      blade.rotateX(Math.PI / 2);
      g.add(blade, [0, 0.012, -1.25]);
    } else {
      len = look === 'king' ? 1.5 : look === 'thrall' ? 0.85 : 1.08;
      const w = look === 'king' ? 0.075 : 0.034;
      g.edge(len - 0.13, w, look === 'king' ? 0.016 : 0.009, -0.13, look === 'thrall' ? { c: 0x9a7a60 } : {});
      // 反った鍔、革を巻いた柄、柄頭
      grip.limb([[-0.125, 0, -0.155], [-0.06, 0, -0.13], [0, 0, -0.125], [0.06, 0, -0.13], [0.125, 0, -0.155]], 0.014, 0.014, { c: 0x8a8070 }).ball(0.02, [0.128, 0, -0.157], { c: 0x9a9080 }).ball(0.02, [-0.128, 0, -0.157], { c: 0x9a9080 }).ball(0.029, [0, 0, 0.125], { s: [1, 0.7, 1], c: 0x9a9080 });
      for (let i = 0; i < 9; i++) { const t = new THREE.TorusGeometry(0.0195, 0.0035, 5, 12); grip.add(t, [0, 0, -0.09 + i * 0.022], { r: [0.25, 0, 0], c: 0x2a1c14 }); }
    }
    put(hand, grip, this.mats[0]!);
    put(hand, g, this.blade);
    this.tip.position.set(0, 0, -len);
    hand.add(this.tip);
  }
  /** k=1 で即座に、小さいほど遅れてその姿勢へ移る */
  set(p: Pose, k = 1): void {
    this.cur = k >= 1 ? p : mix(this.cur, p, k);
    const c = this.cur;
    for (const n of JOINTS) {
      const r = c[n];
      if (r) this.j[n].rotation.set(r[0], r[1], r[2]);
      else this.j[n].rotation.set(0, 0, 0);
    }
    this.j.hips.position.y = 0.95 + (c.y ?? 0);
    const spin = c.spin ?? 0;
    // 前転は腰を中心に回す
    this.body.rotation.x = -spin;
    const cy = 0.42 * this.height;
    this.body.position.set(0, cy - Math.cos(spin) * cy, Math.sin(spin) * cy);
  }
  /** 腰の沈み。急に変えず、重さのぶん遅れて落とす */
  private depth = 0;
  /** 刃 h を持って戦う姿勢をとる。back は下がる足の拍、firm は踏ん張りの度合い、face は走者へ向く角度 */
  fight(strike: Strike, h: Held & { w: number; u: number }, o: { back: number | null; firm: number; face: number; floor: number; t: number; both: boolean; k: number; sink: number; kneel?: boolean }): void {
    const f = bodyFor(strike, h), idle: E3 = [-0.3 + Math.sin(o.t * 2.2) * 0.03, -0.25, 0];
    // 腰の高さは沈み込みだけで決め、足は地面の上の置き場所から逆算する。歩みで体が弾まない
    const firm = o.back === null ? 1 : o.firm;
    this.depth += ((o.kneel ? 1.45 : f.depth * h.w * firm) - this.depth) * o.sink;
    const legs = { y: -0.1 - 0.27 * this.depth, hips: [-0.12, -0.12 * firm, 0] as const };
    const pose = mix(
      { ...legs, torso: idle, head: [0.25, 0.2, 0], armL: [0.35, 0, -0.4], foreL: [0.7, 0, 0] },
      { ...legs, torso: f.torso, head: f.head, armL: f.armL, foreL: f.foreL }, h.w);
    this.set(pose, o.k);
    this.root.position.y = o.floor;
    this.root.updateMatrixWorld(true);
    const feet = footing(o.back ?? 0, firm, this.depth), s = this.height, turned = this.root.localToWorld(V.b.set(0, 1, -30)).clone();
    for (const [leg, shin, [x, y, fwd]] of [[this.j.legL, this.j.shinL, feet[0]], [this.j.legR, this.j.shinR, feet[1]]] as const)
      bend(leg, shin, this.root.localToWorld(new THREE.Vector3(x * s, (y + 0.035) * s, -fwd * s)), 0.46 * s, turned, true);
    this.wield(h, o.face, o.floor, o.both);
  }
  /** 刃先がちょうど h の位置に来るよう、右腕と武器(両手持ちなら左腕も)の向きを決める */
  private wield(h: Held, face: number, floor: number, both: boolean): void {
    this.root.updateMatrixWorld(true);
    const s = this.height, bone = 0.3 * s, len = -this.tip.position.z * s, c = Math.cos(face), n = Math.sin(face), at = this.root.position;
    const out = (v: V3, o: THREE.Vector3): THREE.Vector3 => o.set(v[0] * c - v[2] * n, v[1], -v[0] * n - v[2] * c);
    const tip = out(h.tip, new THREE.Vector3()).add(V.a.set(at.x, floor, at.z)), edge = out(h.edge, new THREE.Vector3()).normalize();
    const sh = this.j.armR.getWorldPosition(new THREE.Vector3()), chest = this.j.torso.localToWorld(new THREE.Vector3(0.05, 0.34, -0.3));
    // 握る位置は、胸の前と刃先を結ぶ線の上。腕の届く範囲に収める
    const grip = chest.clone().sub(tip).setLength(len).add(tip).sub(sh);
    grip.setLength(Math.min(bone * 1.96, Math.max(bone * 0.9, grip.length()))).add(sh);
    const shaft = tip.clone().sub(grip).normalize();
    bend(this.j.armR, this.j.foreR, grip, bone, this.j.torso.localToWorld(V.b.set(0.9, -0.5, 0.5)));
    // 刃の向きを、進む向きへそろえる
    const x = edge.addScaledVector(shaft, -edge.dot(shaft));
    if (x.lengthSq() < 1e-4) x.set(shaft.y, -shaft.x, 0);
    x.normalize();
    const z = shaft.clone().negate();
    orient(this.j.hand, V.m.makeBasis(x, V.a.crossVectors(z, x), z));
    if (!both) return;
    const l = this.j.armL.getWorldPosition(new THREE.Vector3()), g2 = grip.addScaledVector(shaft, 0.3 * s).sub(l);
    g2.setLength(Math.min(bone * 1.96, Math.max(bone * 0.9, g2.length()))).add(l);
    bend(this.j.armL, this.j.foreL, g2, bone, this.j.torso.localToWorld(V.b.set(-0.9, -0.5, 0.4)));
  }
  drape(t: number, wind: number, sway = 0): void {
    this.cloth?.update(t, wind, sway);
  }
  dissolve(v: number): void {
    for (const m of this.mats) setDissolve(m, v);
  }
}

// ---- 四つ足 ----
export type BeastLook = 'hound' | 'pursuer' | 'moon';
export class Beast {
  readonly root = new THREE.Group();
  readonly mats: THREE.MeshStandardMaterial[] = [];
  readonly tip = new THREE.Object3D();
  private readonly spine = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly jaw = new THREE.Group();
  private readonly legs: { up: THREE.Group; low: THREE.Group; front: boolean; side: number }[] = [];
  private readonly tail = new THREE.Group();
  readonly size: number;

  constructor(look: BeastLook) {
    this.size = look === 'hound' ? 1.3 : look === 'pursuer' ? 2.5 : 2.2;
    const m = surface({ color: look === 'hound' ? 0x3b302a : look === 'pursuer' ? 0x1d1a1c : 0x8f93a0, kind: 'fur', rough: 0.92, bump: 0.06, scale: 1.5, local: true });
    const bone = surface({ kind: 'skin', color: 0xb8ae98, rough: 0.7, bump: 0.03, scale: 2, local: true });
    this.mats.push(m, bone);
    const eye = glow(look === 'moon' ? 0xbfe0ff : 0xff3a1a, look === 'hound' ? 4 : 7);
    const put = (p: THREE.Object3D, g: Geo, mt: THREE.Material): void => {
      const mesh = new THREE.Mesh(g.build(), mt);
      mesh.castShadow = true;
      p.add(mesh);
    };
    this.root.scale.setScalar(this.size);
    this.spine.position.set(0, 0.78, 0);
    this.root.add(this.spine);
    const parts = beast(look);
    const lay = (p: THREE.Object3D, k: BeastPart): void => {
      for (const geo of Object.values(parts[k])) { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; p.add(mesh); }
    };
    lay(this.spine, 'loin');
    this.chest.position.set(0, 0.02, -0.25);
    this.spine.add(this.chest);
    lay(this.chest, 'chest');
    this.neck.position.set(0, 0.12, -0.24);
    this.chest.add(this.neck);
    if (look === 'hound') this.neck.scale.set(1.08, 1.04, 0.74);
    lay(this.neck, 'neck');
    const bn = new Geo();
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) bn.cone(0.0085, i === 1 ? 0.075 : 0.045, 5, [s * (0.03 + i * 0.004), 0.052 + (i === 1 ? -0.012 : 0), -0.695 + i * 0.04], { r: [Math.PI, 0, 0] });
    if (look !== 'hound') for (const s of [-1, 1]) { // 枝角
      bn.limb([[s * 0.07, 0.26, -0.3], [s * 0.24, 0.46, -0.24], [s * 0.3, 0.78, -0.3], [s * 0.22, 1.02, -0.36]], 0.032, 0.006);
      bn.limb([[s * 0.24, 0.46, -0.24], [s * 0.46, 0.56, -0.32], [s * 0.56, 0.78, -0.38]], 0.022, 0.005);
      bn.limb([[s * 0.29, 0.66, -0.27], [s * 0.46, 0.86, -0.22]], 0.016, 0.004);
      bn.limb([[s * 0.17, 0.38, -0.26], [s * 0.2, 0.42, -0.42], [s * 0.16, 0.52, -0.52]], 0.015, 0.003);
    }
    put(this.neck, bn, bone);
    this.neck.add(new THREE.Mesh(new Geo().ball(0.013, [0.07, 0.19, -0.44]).ball(0.013, [-0.07, 0.19, -0.44]).build(), eye));
    this.jaw.position.set(0, 0.075, -0.38);
    this.neck.add(this.jaw);
    lay(this.jaw, 'jaw');
    const tooth = new Geo();
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) tooth.cone(0.008, i === 0 ? 0.07 : 0.04, 5, [s * (0.02 + i * 0.006), 0.012, -0.25 + i * 0.045]);
    put(this.jaw, tooth, bone);
    if (look === 'pursuer') { // 首に下がる弔いの鐘
      const bell = new THREE.Mesh(new Geo().cyl(0.05, 0.13, 0.2, 9, [0, -0.3, -0.12]).cyl(0.14, 0.145, 0.03, 9, [0, -0.41, -0.12]).build(), surface({ color: 0xa8803a, rough: 0.35, metal: 0.9, local: true }));
      this.neck.add(bell);
    }
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const up = new THREE.Group(), low = new THREE.Group();
      up.position.set(side * 0.15, front ? 0 : -0.02, front ? 0 : 0.5);
      low.position.set(0, -0.38, 0);
      up.add(low);
      (front ? this.chest : this.spine).add(up);
      lay(up, front ? 'foreUp' : 'hindUp');
      lay(low, front ? 'foreLow' : 'hindLow');
      const claws = new Geo();
      for (const c of [-1, 0, 1]) claws.limb([[c * 0.032, -0.385, -0.12], [c * 0.036, -0.38, -0.15 - (look === 'hound' ? 0 : 0.04)], [c * 0.038, -0.41, look === 'hound' ? -0.17 : -0.25]], 0.012, 0.002);
      put(low, claws, bone);
      this.legs.push({ up, low, front, side });
      if (front && side === 1) { this.tip.position.set(0, -0.4, -0.18); low.add(this.tip); }
    }
    this.tail.position.set(0, 0.08, 0.66);
    this.spine.add(this.tail);
    lay(this.tail, 'tail');
  }
  gallop(ph: number, k = 1): void {
    const a = Math.sin(ph);
    this.spine.position.y = 0.78 + a * 0.08 * k;
    this.spine.rotation.set(Math.cos(ph) * 0.14 * k, 0, 0);
    this.chest.rotation.set(-Math.cos(ph) * 0.2 * k, 0, 0);
    this.neck.rotation.set((this.size < 2 ? -0.32 : 0.1) + a * 0.12 * k, 0, 0);
    this.jaw.rotation.x = -0.25 - 0.2 * Math.max(0, a);
    for (const l of this.legs) {
      const p = ph + (l.front ? 0 : 2.4) + l.side * 0.28;
      l.up.rotation.set(Math.sin(p) * 1.0 * k + (l.front ? 0.05 : 0.15), 0, 0);
      l.low.rotation.set((l.front ? -1 : 0.25) * (0.25 + 1.1 * Math.max(0, Math.cos(p))) * k - (l.front ? 0 : 0.3), 0, 0);
    }
    this.tail.rotation.set(0.2 + a * 0.3, Math.sin(ph * 0.5) * 0.3, 0);
  }
  /** 猟犬。低く構え、振り始めの拍で跳びかかる */
  pounce(beats: number, tell: number, ph: number): void {
    this.gallop(ph, 0.6);
    if (beats > tell) return;
    const u = swingAt(beats), hit = u <= 1 ? u : 2 - u, w = ease(clamp01((tell - beats) / Math.max(0.2, tell - RELEASE - 0.1))) * (1 - Math.min(1, u));
    this.spine.rotation.x += w * -0.25 + hit * 0.35;
    this.spine.position.y += -0.22 * w + 0.35 * hit;
    this.jaw.rotation.x = -0.9 * Math.max(w, hit);
  }
  /** 強敵の獣。turn は走者から体をそらした角度。そらしているあいだは駆け、向き直ると爪を立てて滑りながら襲う */
  fight(strike: Strike, h: Held & { w: number; u: number }, o: { ph: number; turn: number; face: number; k: number }): void {
    const before = this.joints.map((j) => j.quaternion.clone());
    const { w, u } = h, hit = Math.min(1, u), az = Math.max(-1.3, Math.min(1.5, Math.atan2(h.tip[0], h.tip[2]))), away = Math.min(1, Math.abs(o.turn) / 1.2), firm = 1 - away;
    this.gallop(o.ph, away);
    this.spine.rotation.x = Math.cos(o.ph) * 0.07 * away - 0.05 * firm;
    this.chest.rotation.y = -o.turn * 0.2;
    this.neck.rotation.y = -o.turn * 0.78; // 顔は走者から離さない
    this.jaw.rotation.x = -0.25 - 0.65 * w;
    const paws: THREE.Group[] = [];
    if (strike === 'slam') { // 後ろ足で立ち上がり、両の爪を列へ叩きつける
      this.spine.rotation.x += w * lerp(1.0, 0.12, hit * hit);
      this.neck.rotation.x += w * lerp(-0.5, -0.25, hit);
      paws.push(this.legs[0]!.up, this.legs[1]!.up);
    } else if (strike === 'high') { // 上体を起こし、横へ広げた爪で頭の高さを薙ぐ
      this.spine.rotation.x += 0.5 * w;
      this.chest.rotation.y = lerp(this.chest.rotation.y, -az * 0.4, w);
      this.neck.rotation.set(this.neck.rotation.x - 0.2 * w, lerp(this.neck.rotation.y, az * 0.35, w), 0);
      paws.push(this.legs[1]!.up);
    } else { // 頭を地面まで下げ、枝角で足元を掬う
      this.spine.rotation.x -= 0.2 * w;
      this.chest.rotation.y = lerp(this.chest.rotation.y, -az * 0.3, w);
      this.neck.rotation.set(lerp(this.neck.rotation.x, -1.05, w), lerp(this.neck.rotation.y, -az * 0.45, w), -az * 0.25 * w);
    }
    this.joints.forEach((j, i) => { j.quaternion.copy(before[i]!.slerp(j.quaternion, o.k)); });
    this.spine.position.y = 0.78;
    // 後ろ足の付け根をいつも同じ高さに据える。上体は起きても沈んでも、腰は弾まない
    this.root.position.y = 0;
    this.root.updateMatrixWorld(true);
    const s = this.size, hips = this.legs.filter((l) => !l.front).map((l) => l.up.getWorldPosition(new THREE.Vector3()).y);
    this.root.position.y = 0.66 * s - (hips[0]! + hips[1]!) / 2;
    const base = this.root.position.y;
    this.root.updateMatrixWorld(true);
    for (const l of this.legs) {
      const q = o.ph + (l.front ? 0 : 2.4) + l.side * 0.28, hold = l.front ? -0.62 + l.side * 0.08 : 0.3 + l.side * 0.1;
      const z = lerp(hold, (l.front ? -0.32 : 0.42) + Math.cos(q) * 0.42, away), y = 0.3 * Math.max(0, Math.sin(q)) * away;
      const to = this.root.localToWorld(new THREE.Vector3(l.side * lerp(0.27, 0.14, away), 0, z)).setY((y + 0.02) * s);
      bend(l.up, l.low, to, 0.39 * s, this.root.localToWorld(V.b.set(l.side * 0.2, 0.4 - base / s, l.front ? 6 : -6)).clone(), !l.front);
    }
    if (!paws.length) return;
    const c = Math.cos(o.face), n = Math.sin(o.face), p = this.root.position, [tx, ty, tf] = h.tip;
    paws.forEach((g) => {
      const side = paws.length > 1 ? (g === this.legs[0]!.up ? -0.3 : 0.3) : 0, x = tx + side;
      const at = V.a.set(p.x + x * c - tf * n, ty, p.z - x * n - tf * c).sub(g.getWorldPosition(V.b)).normalize();
      g.parent!.getWorldQuaternion(V.q).invert();
      const low = g.children[0]!;
      const want = V.r.setFromUnitVectors(new THREE.Vector3(0, -1, 0), at.applyQuaternion(V.q));
      g.quaternion.slerp(want, w);
      low.rotation.set(lerp(low.rotation.x, -0.12, w), 0, 0);
    });
  }
  private get joints(): THREE.Group[] { return [this.spine, this.chest, this.neck, this.jaw, this.tail, ...this.legs.flatMap((l) => [l.up, l.low])]; }
  dissolve(v: number): void {
    for (const m of this.mats) setDissolve(m, v);
  }
}

