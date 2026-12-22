import * as THREE from 'three';
import { BEAT_M, CORNER_R, LANE_W } from '../sim/config.ts';
import type { Hazard, Level } from '../sim/level.ts';
import { arc, straight } from '../sim/path.ts';
import type { Dir, Pose } from '../sim/path.ts';
import { makeRng } from '../sim/rng.ts';
import type { Rng } from '../sim/rng.ts';
import { take } from '../forge/stock.ts';
import { FAR, makeSide, MOODS, sideKey, mourner, VARIANTS } from './areas.ts';
import type { SidePiece } from './areas.ts';
import { Geo } from './geo.ts';
import { glow, surface } from './materials.ts';

const M = BEAT_M;
const AHEAD = 17;
const BEHIND = 2;
const HALF = 3.35;

/** 敷石を並べた床。穴の区間は石ごと抜く */
class Slabs {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly c: number[] = [];
  private quad(a: number[], b: number[], c: number[], d: number[], k: number): void {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = d[0]! - a[0]!, vy = d[1]! - a[1]!, vz = d[2]! - a[2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    for (const q of [a, b, c, a, c, d]) {
      this.p.push(q[0]!, q[1]!, q[2]!);
      this.n.push(nx / l, ny / l, nz / l);
      this.c.push(k, k, k);
    }
  }
  /** x0..x1, 奥行きは手前 z0 から奥 z1(どちらも正で、-z 方向へ伸びる) */
  slab(x0: number, x1: number, z0: number, z1: number, y: number, k: number, deep = 0.9): void {
    const g = 0.018, b = 0.045;
    x0 += g; x1 -= g; z0 += g; z1 -= g;
    if (x1 - x0 < 0.12 || z1 - z0 < 0.12) return;
    const o = [[x0, y - b, -z0], [x1, y - b, -z0], [x1, y - b, -z1], [x0, y - b, -z1]];
    const t = [[x0 + b, y, -z0 - b], [x1 - b, y, -z0 - b], [x1 - b, y, -z1 + b], [x0 + b, y, -z1 + b]];
    const d = o.map((v) => [v[0]!, y - deep, v[2]!]);
    this.quad(t[0]!, t[1]!, t[2]!, t[3]!, k);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(o[i]!, o[j]!, t[j]!, t[i]!, k * 1.12);
      this.quad(d[i]!, d[j]!, o[j]!, o[i]!, k * 0.55);
    }
  }
  pier(x0: number, x1: number, z0: number, z1: number): void {
    const t = -0.12, b = -5;
    const c = [[x0, -z0], [x1, -z0], [x1, -z1], [x0, -z1]];
    this.quad([x0, -0.12, -z0], [x1, -0.12, -z0], [x1, -0.12, -z1], [x0, -0.12, -z1], 0.22);
    for (let i = 0; i < 4; i++) {
      const p = c[i]!, q = c[(i + 1) % 4]!;
      this.quad([p[0]!, b, p[1]!], [q[0]!, b, q[1]!], [q[0]!, t, q[1]!], [p[0]!, t, p[1]!], 0.3);
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}

type Near = { mesh: THREE.Mesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry };
type Tile = { group: THREE.Group; flames: Flame[]; own: THREE.BufferGeometry[]; lod?: Near[] };
const NEAR = 4; // ここまでの組は細かい形で描く
export type Flame = { x: number; y: number; z: number; size: number; seed: number };
type Swing = { obj: THREE.Object3D; s: number };

export class World {
  readonly root = new THREE.Group();
  readonly flames: Flame[] = [];
  readonly swings: Swing[] = [];
  readonly fogGate: THREE.Mesh;
  readonly level: Level;
  private readonly tiles = new Map<number, Tile>();
  private readonly stubs = new Map<number, { group: THREE.Group; tiles: Tile[]; side: Record<string, THREE.Group> }>();
  private readonly sides: Record<1 | -1, SidePiece[]>;
  private readonly coarse: Record<1 | -1, SidePiece[]>;
  private readonly floorMat: THREE.Material;
  private readonly stoneMat: THREE.Material;
  private readonly litMat: THREE.Material;
  private readonly ironMat: THREE.Material;
  private readonly abyssMat: THREE.Material;
  private readonly markMat: Record<string, THREE.MeshBasicMaterial>;
  private readonly props = new Map<string, THREE.BufferGeometry>();
  private readonly gateU: { uTime: { value: number }; uOpen: { value: number }; uColor: { value: THREE.Color } } = { uTime: { value: 0 }, uOpen: { value: 0 }, uColor: { value: new THREE.Color() } };
  private readonly area: number;

  constructor(level: Level) {
    this.level = level;
    this.area = level.area;
    const m = MOODS[this.area]!;
    this.floorMat = surface({ color: m.floor, rough: 0.82, bump: 0.06, wet: m.wet, scale: 0.4, moss: [0.5, 0.15, 0][this.area] ?? 0 });
    this.stoneMat = surface({ color: m.stone, rough: 0.9, bump: 0.08, scale: 0.3, moss: [0.85, 0.35, 0][this.area] ?? 0 });
    this.ironMat = surface({ color: 0x4a4646, rough: 0.45, metal: 0.75, bump: 0.03, scale: 0.9 });
    this.litMat = glow(this.area === 2 ? 0xfff0d8 : m.lamp, this.area === 2 ? 1.5 : 1.7);
    (this.litMat as THREE.MeshBasicMaterial).vertexColors = true;
    this.abyssMat = abyssMaterial(m.abyss, m.abyssPower, this.gateU.uTime);
    this.markMat = Object.fromEntries((['rune', 'left', 'right', 'both'] as const).map((k) => [k, markMaterial(k)]));
    const mk = (side: 1 | -1, k: number): SidePiece[] => Array.from({ length: VARIANTS }, (_, v) => take(sideKey(this.area, side, v, k), () => makeSide(this.area, side, v, k)));
    this.sides = { 1: mk(1, 1), [-1]: mk(-1, 1) } as Record<1 | -1, SidePiece[]>;
    this.coarse = { 1: mk(1, FAR), [-1]: mk(-1, FAR) } as Record<1 | -1, SidePiece[]>;
    this.gateU.uColor.value.set(m.skyLow).lerp(new THREE.Color(0xffffff), 0.45);
    this.fogGate = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 6), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.gateU,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime,uOpen; uniform vec3 uColor;
        float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
        float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ vec2 p=vUv*vec2(5.,4.); float w=ns(p*.7+vec2(0.,uTime*.25));
          float n=ns(p+vec2(w*2.,-uTime*.5))*.6+ns(p*2.6+vec2(-uTime*.3,w*3.))*.4;
          float e=smoothstep(0.,.12,vUv.x)*smoothstep(1.,.88,vUv.x)*smoothstep(1.,.7,vUv.y);
          gl_FragColor=vec4(uColor*(.55+n*1.1), e*(.5+n*.5)*(1.-uOpen)); }`,
    }));
    this.fogGate.visible = false;
    this.root.add(this.fogGate);
  }

  update(s: number, t: number): void {
    const at = Math.floor(s / M);
    const forkAt = this.level.fork ? Math.round(this.level.fork.s / M) : Infinity;
    let dirty = false;
    for (let i = at - BEHIND; i <= at + AHEAD && i < forkAt; i++) {
      if (this.tiles.has(i)) continue;
      this.tiles.set(i, this.makeTile(i));
      dirty = true;
    }
    if (forkAt <= at + AHEAD && !this.stubs.has(forkAt)) {
      this.stubs.set(forkAt, this.makeJunction(forkAt));
      dirty = true;
    }
    for (const f of this.level.forks) { // 選ばれた側の仮の道を消し、本物の道に譲る
      const st = this.stubs.get(Math.round(f.s / M));
      const g = st?.side[f.dir];
      if (g?.visible) { g.visible = false; dirty = true; }
    }
    for (const [i, tile] of this.tiles) if (i < at - BEHIND - 1) { this.drop(tile); this.tiles.delete(i); dirty = true; }
    for (const [i, st] of this.stubs) if (i < at - 4) {
      this.root.remove(st.group);
      st.tiles.forEach((x) => this.drop(x));
      this.stubs.delete(i);
      dirty = true;
    }
    if (dirty) {
      this.flames.length = 0;
      for (const x of this.tiles.values()) this.flames.push(...x.flames);
      for (const st of this.stubs.values()) for (const x of st.tiles) if (x.group.parent?.visible) this.flames.push(...x.flames);
      for (let i = this.swings.length - 1; i >= 0; i--) if (this.swings[i]!.s < s - 15) this.swings.splice(i, 1);
    }
    if (dirty || at !== this.lodAt) {
      this.lodAt = at;
      for (const [i, tile] of this.tiles) for (const l of tile.lod ?? []) l.mesh.geometry = i - at <= NEAR ? l.near : l.far;
    }
    for (const w of this.swings) w.obj.rotation.z = Math.sin(((s - w.s) / M) * (Math.PI / 2)) * 1.15;
    this.gateU.uTime.value = t;
    const g = this.level.gate;
    if (g !== null && !this.fogGate.visible && g - s < 90) {
      this.fogGate.visible = true;
      this.place(this.fogGate, this.level.path.pose(g), 0, 2.9);
    }
  }
  /** 霧の門やまだ出ていない印も、描画の準備に含める */
  warm(on: boolean): void {
    this.fogGate.visible = on;
    if (on && !this.warmed) {
      this.warmed = true;
      const g = new THREE.Group();
      const m = new THREE.Mesh(MARK_GEO, this.abyssMat);
      const i = new THREE.Mesh(MARK_GEO, this.markMat.rune!);
      g.add(m, i);
      g.position.y = -50;
      this.root.add(g);
    }
  }
  private warmed = false;
  private lodAt = -1;
  set gateOpen(k: number) { this.gateU.uOpen.value = k; }

  private drop(t: Tile): void {
    t.group.removeFromParent();
    t.own.forEach((g) => g.dispose());
  }
  private place(o: THREE.Object3D, p: Pose, x = 0, y = 0): void {
    o.position.set(p.x + Math.cos(p.h) * x, y, p.z - Math.sin(p.h) * x);
    o.rotation.y = p.h;
  }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, cast = false): THREE.Mesh {
    const x = new THREE.Mesh(g, m);
    x.receiveShadow = true;
    x.castShadow = cast;
    parent.add(x);
    return x;
  }
  private flameAt(group: THREE.Group, f: readonly [number, number, number], size: number, seed: number): Flame {
    group.updateMatrixWorld(true);
    const v = new THREE.Vector3(...f).applyMatrix4(group.matrixWorld);
    return { x: v.x, y: v.y, z: v.z, size, seed };
  }

  private makeTile(i: number): Tile {
    const s0 = i * M;
    const turn = this.level.turns.find((t) => Math.abs(t.s - s0) < 0.1);
    const pose = this.level.path.pose(s0 - 0.001);
    if (turn) return this.cornerTile(pose, i, [turn.dir]);
    const tile = this.straightTile(this.level.path.pose(s0 + 0.001), i, s0);
    this.decorate(tile, s0);
    return tile;
  }

  private straightTile(pose: Pose, i: number, s0: number | null): Tile {
    const group = new THREE.Group();
    this.place(group, pose);
    this.root.add(group);
    const own: THREE.BufferGeometry[] = [];
    const flames: Flame[] = [], lod: Near[] = [];
    const r = makeRng(i * 733 + this.area * 97 + 5);
    const pits = s0 === null ? [] : this.level.hazards.filter((h): h is Extract<Hazard, { kind: 'pit' }> => h.kind === 'pit' && h.s < s0 + M && h.s + h.len > s0);
    own.push(this.floor(r, s0 ?? 0, pits));
    this.mesh(own[0]!, this.floorMat, group);
    if (pits.length) {
      const a = new THREE.PlaneGeometry(HALF * 2 + 3, M + 6);
      a.rotateX(-Math.PI / 2);
      own.push(a);
      this.mesh(a, this.abyssMat, group).position.set(0, -4.2, -M / 2);
      const w = new Geo().box(0.5, 7, M, [HALF + 0.2, -3.75, -M / 2]).box(0.5, 7, M, [-HALF - 0.2, -3.75, -M / 2]).build();
      own.push(w);
      this.mesh(w, this.stoneMat, group);
    }
    for (const side of [1, -1] as const) {
      const v = Math.floor(r() * VARIANTS), p = this.sides[side][v]!, far = this.coarse[side][v]!.stone;
      lod.push({ mesh: this.mesh(far, this.stoneMat, group, true), near: p.stone, far });
      if (p.lit) this.mesh(p.lit, this.litMat, group);
      if (p.flame) flames.push(this.flameAt(group, p.flame, this.area === 1 ? 0.16 : 0.34, r() * 9));
    }
    return { group, flames, own, lod };
  }
  private floor(r: Rng, s0: number, pits: readonly { s: number; len: number; lanes: readonly number[] }[]): THREE.BufferGeometry {
    const f = new Slabs();
    const xs = [-HALF, -2, -1, 0, 1, 2, HALF];
    for (let c = 0; c < 6; c++) {
      const lane = Math.floor(c / 2) - 1;
      const cut = pits.filter((p) => p.lanes.includes(lane)).map((p) => [p.s - s0, p.s + p.len - s0] as const);
      let z = 0;
      let first = true;
      while (z < M - 0.01) {
        const len = first && c % 2 ? 0.52 : 1.033 * (0.85 + r() * 0.3);
        first = false;
        const z1 = M - z - len < 0.45 ? M : z + len;
        const y = (r() - 0.5) * 0.045, k = 0.72 + r() * 0.42;
        let spans: [number, number][] = [[z, z1]];
        for (const [a, b] of cut) {
          // 縁は不揃いに欠けさせる。見た目の穴が判定より少し大きくなる向きにだけ崩す
          const a1 = a - r() * 0.22, b1 = b + r() * 0.22;
          spans = spans.flatMap(([p, q]): [number, number][] => {
            const out: [number, number][] = [];
            if (p < a1) out.push([p, Math.min(q, a1)]);
            if (q > b1) out.push([Math.max(p, b1), q]);
            return out;
          });
        }
        for (const [p, q] of spans) {
          f.slab(xs[c]!, xs[c + 1]!, p, q, y, k);
          f.pier(xs[c]! - (c === 0 ? 0.3 : 0), xs[c + 1]! + (c === 5 ? 0.3 : 0), p, q); // 目地から空が透けないよう、下に岩盤を敷く
        }
        z = z1;
      }
    }
    return f.build();
  }

  /** 角。一辺が直径ちょうどの広間を置き、曲がる側だけ壁を開ける */
  private cornerTile(pose: Pose, i: number, open: readonly Dir[]): Tile {
    const group = new THREE.Group();
    this.place(group, pose);
    this.root.add(group);
    const r = makeRng(i * 733 + 11);
    const f = new Slabs();
    const D = CORNER_R * 2, n = 7, w = D / n;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) f.slab(-CORNER_R + a * w, -CORNER_R + (a + 1) * w, b * w, (b + 1) * w, (r() - 0.5) * 0.04, 0.72 + r() * 0.42);
    f.pier(-CORNER_R - 0.3, CORNER_R + 0.3, 0, D);
    const own = [f.build()];
    this.mesh(own[0]!, this.floorMat, group);
    const g = new Geo();
    const tall = this.area === 0 ? 4.6 : 11;
    const wall = (x: number, z: number, ry: number): void => {
      const c = Math.cos(ry), s = Math.sin(ry);
      const at = (u: number, y: number, v: number): [number, number, number] => [x + c * u + s * v, y, z - s * u + c * v];
      g.box(D + 0.8, tall, 0.8, at(0, tall / 2 - 0.1, -0.4), { r: [0, ry, 0], c: 0xb0b0b0, rough: 0.05 });
      for (const u of [-3.6, 0, 3.6]) g.box(0.7, tall + 0.6, 0.5, at(u, tall / 2, 0.1), { r: [0, ry, 0], c: 0xe0e0e0, rough: 0.03 });
      for (const u of [-1.8, 1.8]) g.lancet(1.9, Math.min(tall - 1, 5), 0.2, at(u, 0.4, 0.02), { r: [0, ry, 0], c: 0x505050 });
    };
    wall(0, -D, 0);
    if (!open.includes(1)) wall(CORNER_R, -CORNER_R, -Math.PI / 2);
    if (!open.includes(-1)) wall(-CORNER_R, -CORNER_R, Math.PI / 2);
    const flames: Flame[] = [];
    // 開いている側の口に大きな篝を焚く。遠くからでも曲がる向きがわかる
    for (const d of open) for (const z of [-0.75, -D + 0.75]) {
      const x = d * (CORNER_R - 0.55);
      g.cyl(0.1, 0.2, 1.5, 7, [x, 0.75, z], { c: 0x4a4440 }).cyl(0.42, 0.2, 0.35, 8, [x, 1.6, z], { c: 0x4a4440 });
      flames.push(this.flameAt(group, [x, 1.72, z], 0.5, r() * 9));
    }
    own.push(g.build());
    this.mesh(own[1]!, this.stoneMat, group, true);
    const mark = this.mark(open.length > 1 ? 'both' : open[0] === 1 ? 'right' : 'left', 3.6);
    mark.position.set(0, 0.06, 3.2);
    group.add(mark);
    return { group, flames, own };
  }
  private makeJunction(i: number): { group: THREE.Group; tiles: Tile[]; side: Record<string, THREE.Group> } {
    const pose = this.level.path.pose(i * M - 0.001);
    const group = new THREE.Group();
    this.root.add(group);
    const corner = this.cornerTile(pose, i, [-1, 1]);
    group.add(corner.group);
    const tiles = [corner];
    const side: Record<string, THREE.Group> = {};
    for (const d of [-1, 1] as const) {
      const g = new THREE.Group();
      group.add(g);
      side[d] = g;
      const from = arc(pose, M, d);
      for (let k = 0; k < 7; k++) {
        const t = this.straightTile(straight(from, k * M), i + 1000 + k * 3 + d, null);
        g.add(t.group);
        tiles.push(t);
      }
    }
    return { group, tiles, side };
  }
  private mark(kind: string, size: number): THREE.Mesh {
    const m = new THREE.Mesh(MARK_GEO, this.markMat[kind]!);
    m.scale.setScalar(size);
    m.renderOrder = 5;
    return m;
  }

  private prop(key: string, make: () => Geo): THREE.BufferGeometry {
    let g = this.props.get(key);
    if (!g) this.props.set(key, (g = make().build()));
    return g;
  }
  private decorate(tile: Tile, s0: number): void {
    const { group } = tile;
    const inside = (s: number): boolean => s >= s0 - 0.001 && s < s0 + M - 0.001;
    const r = makeRng(Math.round(s0 * 10) + 3);
    const at = (o: THREE.Object3D, s: number, x = 0, y = 0): void => { o.position.set(x, y, -(s - s0)); };
    for (const h of this.level.hazards) {
      if (h.kind === 'pit' || !inside(h.s)) continue;
      if (h.kind === 'wall') {
        for (const l of h.lanes) {
          const v = Math.floor(r() * 2);
          const m = this.mesh(this.prop(`wall${v}`, () => this.blockGeo(v)), this.stoneMat, group, true);
          at(m, h.s + 0.5, l * LANE_W);
          m.rotation.y = r() < 0.5 ? 0 : Math.PI;
        }
      } else if (h.kind === 'low') at(this.mesh(this.prop('low', () => this.lowGeo()), this.stoneMat, group, true), h.s + 0.15);
      else if (h.blade) {
        const pivot = new THREE.Group();
        at(pivot, h.s, 0, 7.4);
        group.add(pivot);
        this.mesh(this.prop('blade', bladeGeo), this.ironMat, pivot, true);
        at(this.mesh(this.prop('bladeFrame', () => new Geo().box(8.4, 0.5, 0.6, [0, 7.6, 0], { rough: 0.04 }).box(0.6, 7.6, 0.6, [-3.75, 3.8, 0], { rough: 0.04 }).box(0.6, 7.6, 0.6, [3.75, 3.8, 0], { rough: 0.04 })), this.stoneMat, group, true), h.s);
        this.swings.push({ obj: pivot, s: h.s });
      } else {
        at(this.mesh(this.prop('gateStone', gateGeo), this.stoneMat, group, true), h.s);
        at(this.mesh(this.prop('gateIron', spikesGeo), this.ironMat, group, true), h.s);
      }
    }
    for (const m of this.level.messages) if (inside(m.s)) {
      const k = this.mark('rune', 1.9);
      at(k, m.s, 0, 0.05);
      group.add(k);
    }
    for (const [i, s] of this.level.lamps.entries()) if (i > 0 && inside(s + 0.5)) {
      at(this.mesh(this.prop('lamp', lampGeo), this.stoneMat, group, true), s + 0.5);
      for (const x of [-2.95, 2.95]) tile.flames.push(this.flameAt(group, [x, 1.75, -(s + 0.5 - s0)], 0.8, r() * 9));
    }
  }
  private blockGeo(v: number): Geo {
    const g = new Geo();
    if (this.area === 0) {
      if (v === 0) { // 祈る像の残骸
        g.box(1.55, 0.42, 1.15, [0, 0.18, 0], { rough: 0.05 }).box(1.3, 0.34, 0.95, [0, 0.54, 0], { rough: 0.04 });
        mourner(g, [0, 0.68, 0], 1.12, Math.PI, new THREE.Color(1, 1, 1));
      } else g.box(1.65, 1.0, 1.0, [0, 0.5, 0], { rough: 0.05 }).lancet(1.3, 2.3, 0.35, [0, 0.4, 0], { r: [-0.08, 0, 0.06] }).box(1.8, 0.22, 1.2, [0, 1.05, 0.1], { r: [0.08, 0.1, 0], rough: 0.03 });
    } else if (this.area === 1) {
      if (v === 0) { // 積まれた棺
        for (let i = 0; i < 3; i++) g.box(0.85 - i * 0.05, 0.5, 1.9, [(i - 1) * 0.12, 0.27 + i * 0.52, 0.1], { r: [0, (i - 1) * 0.22, 0], c: 0x7a5a44, rough: 0.02 });
        g.box(1.5, 0.3, 0.5, [0, 1.75, 0], { r: [0, 0.4, 0.1], c: 0x7a5a44 });
      } else { // 横転した馬車
        g.box(1.6, 1.35, 1.3, [0, 0.8, 0], { r: [0, 0.2, 0.16], c: 0x6a5248, rough: 0.02 });
        for (const x of [-0.78, 0.78]) { const w = new THREE.TorusGeometry(0.62, 0.06, 5, 14); w.rotateY(Math.PI / 2); g.add(w, [x, 0.7, 0.35], { c: 0x3a2c26 }); }
        g.box(1.7, 0.12, 1.4, [0.1, 1.55, 0], { r: [0, 0.2, 0.16], c: 0x3a3030 });
      }
    } else if (v === 0) { // 倒れた柱の胴
      g.cyl(0.78, 0.82, 1.1, 10, [0, 0.55, 0], { rough: 0.05 }).cyl(0.74, 0.78, 0.9, 10, [0.08, 1.52, 0.04], { r: [0.06, 0.3, -0.08], rough: 0.06 });
    } else g.box(1.6, 1.3, 1.1, [0, 0.6, 0], { r: [0, 0.2, 0.12], rough: 0.08 }).box(1.1, 1.1, 1.0, [0.12, 1.6, 0], { r: [0.2, 0.7, 0.3], rough: 0.08 }).ball(0.4, [-0.7, 0.2, 0.5], { n: 0, rough: 0.05 });
    return g;
  }
  private lowGeo(): Geo {
    const g = new Geo();
    if (this.area === 0) for (let i = 0; i < 6; i++) g.box(1.12, 0.62 + (i % 3) * 0.07, 0.55, [-2.8 + i * 1.12, 0.33, 0], { r: [0, (i % 2) * 0.06, 0], rough: 0.05 });
    else if (this.area === 1) {
      g.box(6.6, 0.16, 0.16, [0, 0.72, 0], { c: 0x8a6a4c }).box(6.6, 0.14, 0.14, [0, 0.38, 0], { c: 0x8a6a4c });
      for (let i = 0; i < 5; i++) g.box(0.13, 1.15, 0.13, [-2.8 + i * 1.4, 0.45, 0.12], { r: [0.75, 0, 0], c: 0x8a6a4c }).box(0.13, 1.15, 0.13, [-2.8 + i * 1.4, 0.45, -0.12], { r: [-0.75, 0, 0], c: 0x8a6a4c });
    } else g.cyl(0.4, 0.42, 6.5, 9, [0, 0.38, 0], { r: [0, 0.03, Math.PI / 2], rough: 0.04 }).cyl(0.47, 0.47, 0.25, 9, [-2.2, 0.4, 0], { r: [0, 0, Math.PI / 2] }).cyl(0.47, 0.47, 0.25, 9, [1.4, 0.4, 0], { r: [0, 0, Math.PI / 2] });
    return g;
  }
  dispose(): void {
    for (const t of this.tiles.values()) this.drop(t);
    for (const st of this.stubs.values()) st.tiles.forEach((t) => this.drop(t));
    for (const g of this.props.values()) g.dispose();
    for (const m of [this.floorMat, this.stoneMat, this.litMat, this.ironMat, this.abyssMat, ...Object.values(this.markMat)]) m.dispose();
    this.fogGate.geometry.dispose();
    (this.fogGate.material as THREE.Material).dispose();
    this.root.removeFromParent();
  }
}

/** 穴の底。暗がりの中を、霧か熾火がゆっくり渦を巻く */
function abyssMaterial(color: number, power: number, time: { value: number }): THREE.Material {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(power) }, uTime: time },
    vertexShader: 'varying vec3 w; void main(){ w=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }',
    fragmentShader: `varying vec3 w; uniform vec3 uColor; uniform float uTime;
      float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
      float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec2 p=w.xz*.55; float q=ns(p+uTime*.15); float n=ns(p*1.7+q*2.-uTime*.12)*.6+ns(p*4.+q*3.)*.4;
        gl_FragColor=vec4(uColor*(.06+pow(n,2.2)*1.7),1.); }`,
  });
}

// ---- 障害物の形(区域を問わないもの) ----
function gateGeo(): Geo {
  const g = new Geo();
  for (const x of [-3.45, 3.45]) g.box(0.8, 4.6, 0.9, [x, 2.3, 0], { rough: 0.05 });
  g.box(7.7, 1.0, 0.8, [0, 4.3, 0], { rough: 0.05 });
  return g;
}
function spikesGeo(): Geo {
  const g = new Geo();
  for (const y of [1.75, 2.6, 3.4]) g.box(6.4, 0.12, 0.12, [0, y, 0]);
  for (let i = 0; i < 13; i++) g.box(0.09, 2.7, 0.09, [-3 + i * 0.5, 2.75, 0]).cone(0.09, 0.42, 4, [-3 + i * 0.5, 1.22, 0], { r: [Math.PI, 0, 0] });
  return g;
}
function bladeGeo(): Geo {
  const s = new THREE.Shape();
  s.moveTo(-1.5, 0.55);
  s.quadraticCurveTo(0, -0.95, 1.5, 0.55);
  s.quadraticCurveTo(0.6, 0.35, 0.18, 0.9);
  s.lineTo(-0.18, 0.9);
  s.quadraticCurveTo(-0.6, 0.35, -1.5, 0.55);
  const e = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1, curveSegments: 10 });
  return new Geo().add(e, [0, -6.15, -0.04], { c: 0xd8d4cc }).cyl(0.06, 0.08, 5.6, 6, [0, -2.6, 0], { c: 0x8a8480 }).cyl(0.2, 0.2, 0.5, 8, [0, 0, 0], { r: [Math.PI / 2, 0, 0], c: 0x8a8480 });
}
function lampGeo(): Geo {
  const g = new Geo();
  for (const x of [-2.95, 2.95]) {
    g.cyl(0.28, 0.42, 0.5, 8, [x, 0.25, 0], { rough: 0.03 }).cyl(0.11, 0.15, 1.1, 7, [x, 0.95, 0], { c: 0x6a625a }).cyl(0.46, 0.2, 0.36, 9, [x, 1.6, 0], { c: 0x6a625a });
  }
  return g;
}
const MARK_GEO = ((): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
})();

/** 床に残された、指で書いたように光る印 */
function markMaterial(kind: 'rune' | 'left' | 'right' | 'both'): THREE.MeshBasicMaterial {
  const n = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const c = cv.getContext('2d')!;
  c.lineCap = c.lineJoin = 'round';
  const r = makeRng(41);
  const stroke = (pts: readonly (readonly [number, number])[], w: number): void => {
    for (let k = 0; k < 3; k++) {
      c.lineWidth = w * (1 - k * 0.28);
      c.strokeStyle = `rgba(${150 + k * 20},${84 + k * 26},${34 + k * 30},${0.35 + k * 0.2})`; // 曲がる先を示すだけなので、床が白く飛ばない明るさにする
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x + (r() - 0.5) * 4, y + (r() - 0.5) * 4) : c.moveTo(x, y)));
      c.stroke();
    }
  };
  if (kind === 'rune') {
    for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
      const x = 38 + i * 34, y = 62 + row * 58;
      for (let k = 0; k < 3; k++) stroke([[x + r() * 22, y + r() * 34], [x + r() * 22, y + r() * 34], [x + r() * 22, y + r() * 34]], 6);
    }
  } else {
    const chevron = (dir: number, ox: number, n = 3): void => {
      for (let i = 0; i < n; i++) {
        const x = ox + dir * i * 34;
        stroke([[x - dir * 14, 74], [x + dir * 22, 128], [x - dir * 14, 182]], 15);
      }
    };
    if (kind === 'both') { chevron(-1, 86, 2); chevron(1, 170, 2); } else chevron(kind === 'right' ? 1 : -1, kind === 'right' ? 92 : 164);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
  m.color.setScalar(2.4);
  return m;
}
