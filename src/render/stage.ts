import * as THREE from 'three';
import { GAITS, impact, runPose, stepIndex } from './gait.ts';
import type { Load } from './gait.ts';
import { BEAT_M, LANE_W, TELL_BEATS } from '../sim/config.ts';
import type { Strike } from '../sim/level.ts';
import { straight } from '../sim/path.ts';
import type { Pose as PathPose } from '../sim/path.ts';
import type { Foe, GameEvent, Run } from '../sim/run.ts';
import { makeSkyline, MOODS } from './areas.ts';
import type { Mood } from './areas.ts';
import { Beast, clamp01, COLLAPSE, Humanoid, JUMP, meet, SIT, slashPose, TUCK } from './figures.ts';
import { Geo } from './geo.ts';
import { RIM, softDot, surface } from './materials.ts';
import { Post } from './post.ts';
import { KIND, Particles, Sprites } from './sprites.ts';
import { World } from './world.ts';
import { Arc } from './arc.ts';
import { bracing, closing, hold, lean, REACH, RELEASE, rest, THROUGH } from './blows.ts';
import type { Held, V3 } from './blows.ts';
import type { BossAttack } from '../sim/boss.ts';

const COL = {
  ash: new THREE.Color(0.62, 0.95, 0.9), ember: new THREE.Color(1, 0.45, 0.14), spark: new THREE.Color(1, 0.78, 0.45), blood: new THREE.Color(0.5, 0.03, 0.02),
  dust: new THREE.Color(0.16, 0.16, 0.15), stain: new THREE.Color(0.35, 1, 0.62), relic: new THREE.Color(1, 0.84, 0.5),
  // 三つの構えは、輪郭に加えて光の色でも見分けられる
  high: new THREE.Color(0.55, 0.82, 1), low: new THREE.Color(1, 0.72, 0.2), slam: new THREE.Color(1, 0.22, 0.14),
};
export type Quality = 'low' | 'high';
export type Shot = 'run' | 'rest' | 'title';
type Actor = { foe: Foe; fig: Humanoid | Beast; key: string };

/** 灰と骨の山に、割れた鐘を伏せた篝火 */
function campfireGeo(): THREE.BufferGeometry {
  const g = new Geo().cone(0.62, 0.2, 10, [0, 0.08, 0], { c: 0x6a645c, rough: 0.03 });
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7;
    g.cyl(0.028, 0.035, 0.55 + (i % 3) * 0.12, 5, [Math.cos(a) * 0.2, 0.2, Math.sin(a) * 0.2], { r: [Math.sin(a) * 0.95, 0, -Math.cos(a) * -0.95], c: i % 3 ? 0x3a2a20 : 0xcabfa8 });
  }
  g.ball(0.1, [0.42, 0.1, 0.22], { s: [0.9, 0.9, 1.1], c: 0xcabfa8 }).cyl(0.1, 0.24, 0.34, 10, [-0.42, 0.2, 0.28], { r: [0.3, 0, 0.9], c: 0xa07a3c });
  return g.build();
}

type Duel = { next: BossAttack | null; prev: BossAttack | null; cur: BossAttack | null; down: boolean; from: Held; held: Held & { w: number; u: number }; since: number; far: number; x: number; tx: number; turn: number };
const freshDuel = (): Duel => ({ next: null, prev: null, cur: null, down: false, from: rest(REACH.giant), held: { ...rest(REACH.giant), w: 0, u: 0 }, since: 0, far: 24, x: 0, tx: 0, turn: 0 });
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const slide = (a: Held, b: Held, k: number): Held => {
  const q = clamp01(k), e = q * q * (3 - 2 * q);
  return { tip: a.tip.map((v, i) => lerp(v, b.tip[i]!, e)) as V3, edge: a.edge.map((v, i) => lerp(v, b.edge[i]!, e)) as V3 };
};

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 900);
  readonly post: Post;
  private readonly fogK = { value: 0.02 };
  readonly sprites = new Sprites(1800, this.fogK);
  private readonly parts = new Particles();
  world: World | null = null;
  private run: Run | null = null;
  readonly hero = new Humanoid('pilgrim');
  private pursuer = new Beast('pursuer');
  private bossFig: Humanoid | Beast | null = null;
  private readonly pool = new Map<string, (Humanoid | Beast)[]>();
  private actors: Actor[] = [];
  private readonly key = new THREE.DirectionalLight(0xffffff, 1);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0, 1);
  private readonly lantern = new THREE.PointLight(0xff9a50, 14, 13, 1.7);
  private readonly lights: THREE.PointLight[] = [];
  private readonly bossLight = new THREE.PointLight(0xffffff, 0, 16, 1.6);
  private readonly sky: THREE.Mesh;
  private skyline: THREE.Mesh | null = null;
  private readonly skyU = { uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uDisc: { value: new THREE.Color() }, uDir: { value: new THREE.Vector3() }, uSize: { value: 0.1 }, uEcl: { value: 0 }, uTime: { value: 0 } };
  private readonly mist: THREE.InstancedMesh;
  private readonly laneMarks: THREE.Mesh[] = [];
  private readonly slashArc: THREE.Mesh;
  private readonly pit = new THREE.Vector3();
  private mood: Mood = MOODS[0]!;
  private quality: Quality;
  reduce = false;
  /** 曲の熱(0〜1)。灯りと空が、拍に合わせてこの強さで脈打つ */
  heat = 0;
  private pulse = 0;

  private t = 0;
  private camH = 0;
  private camPos = new THREE.Vector3();
  private slip = new THREE.Vector3();
  private heading = 0;
  private wasOver = 0;
  private slashT = 9;
  private slashStrike: Strike = 'high';
  private hurtK = 0;
  private flash = 0;
  private shake = 0;
  private deadT = -1;
  private fell = false;
  private bossHurt = 0;
  private bossDeadT = -1;
  private readonly arc = new Arc();
  /** 撮影台用。刃先が、道筋のとおりの場所からどれだけ離れているか */
  bladeGap(): number {
    const f = this.bossFig!, a = this.arc.mesh.rotation.y, [x, y, z] = this.duel.held.tip, p = f.root.position;
    f.root.updateMatrixWorld(true);
    return f.tip.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(p.x + x * Math.cos(a) - z * Math.sin(a), y, p.z - x * Math.sin(a) - z * Math.cos(a)));
  }
  /** 強敵の立ち回り。刃の位置を覚え、次の構えへ途切れずにつなぐ */
  private duel = freshDuel();
  private rollSpin = 0;
  private landK = 0;
  private lastStep = 0;
  private load_: Load = 'heavy';
  /** 装いの重さ。走り方と、鉄の板の有無が変わる */
  set gear(v: Load) { this.load_ = v; this.hero.bare(v === 'light'); }
  fade = 1;
  /** 撮影台用。カメラをここに固定する */
  eye: { from: [number, number, number]; to: [number, number, number] } | null = null;
  shot: Shot = 'title';
  private restT = 0;
  private readonly campfire = new THREE.Mesh(campfireGeo(), surface({ color: 0x8a8178, rough: 0.9, bump: 0.04, scale: 1.2 }));

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.fog = new THREE.FogExp2(0, 0.02);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyU,
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 uTop,uLow,uDisc,uDir; uniform float uSize,uEcl,uTime;
        float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
        float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float a=0.,k=.5; for(int i=0;i<5;i++){ a+=ns(p)*k; p=p*2.03+7.1; k*=.5; } return a; }
        void main(){ vec3 v=normalize(d); float y=max(v.y,0.);
          vec3 c=mix(uLow,uTop,pow(smoothstep(0.,.75,y),.62));
          vec2 q=v.xz/(y+.22); float cl=fbm(q*1.1+vec2(uTime*.012,0.)); float cl2=fbm(q*2.3-vec2(uTime*.02,3.));
          float a=acos(clamp(dot(v,normalize(uDir)),-1.,1.));
          float halo=exp(-a*3.2)*.55+exp(-a*11.)*.7;
          c+=uDisc*halo*(.35+cl*.7);
          float disc=smoothstep(uSize,uSize*.965,a);
          vec3 u=normalize(cross(normalize(uDir),vec3(0,1,0))); vec3 w=cross(u,normalize(uDir));
          vec2 m=vec2(dot(v,u),dot(v,w))/uSize; float crater=fbm(m*1.7+4.)*.75+.4;
          if(uEcl>.5){ float ring=exp(-abs(a-uSize)*46.)*1.5+exp(-max(a-uSize,0.)*(9.+7.*fbm(vec2(atan(m.y,m.x)*3.,uTime*.12))))*.8; c=mix(c,vec3(.012,.004,.004),disc); c+=uDisc*ring*(1.-disc*.9); }
          else c=mix(c,uDisc*crater*crater*1.25,disc);
          float dark=smoothstep(.42,.78,cl*.6+cl2*.5); c=mix(c, mix(uTop*.6,uLow*.75,.35)+uDisc*halo*.35, dark*.75*smoothstep(0.02,.25,y)*(1.-disc*mix(.75,1.,uEcl)));
          gl_FragColor=vec4(c,1.); }`,
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky, this.hemi, this.key, this.key.target, this.lantern, this.bossLight, this.sprites.mesh, this.arc.mesh, this.hero.root, this.pursuer.root);
    this.key.castShadow = quality === 'high';
    this.key.shadow.mapSize.set(1536, 1536);
    const sc = this.key.shadow.camera;
    sc.left = -13; sc.right = 13; sc.top = 20; sc.bottom = -12; sc.near = 1; sc.far = 90;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.05;
    for (let i = 0; i < (quality === 'high' ? 4 : 2); i++) {
      const l = new THREE.PointLight(0xff9040, 0, 15, 1.6);
      this.lights.push(l);
      this.scene.add(l);
    }
    const g = new THREE.PlaneGeometry(1, 1);
    this.mist = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: softDot(), transparent: true, depthWrite: false, opacity: 0.16, fog: false, alphaMap: softDot() }), 26);
    this.mist.frustumCulled = false;
    this.mist.renderOrder = 8;
    this.scene.add(this.mist);
    for (let i = 0; i < 3; i++) {
      const p = new THREE.PlaneGeometry(1.8, 1);
      p.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(p, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 }, uC: { value: new THREE.Color() } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `varying vec2 vUv; uniform float uK; uniform vec3 uC; void main(){ float x=abs(vUv.x-.5)*2.; float e=smoothstep(.72,.98,x)*smoothstep(1.,.98,x)*2.2+.35*(1.-x*.5);
          float y=smoothstep(0.,.08,vUv.y)*smoothstep(1.,.75,vUv.y); gl_FragColor=vec4(uC*e*y*uK,1.); }`,
      }));
      m.visible = false;
      this.laneMarks.push(m);
      this.scene.add(m);
    }
    const ring = new THREE.RingGeometry(1.0, 1.7, 40, 1, 0, Math.PI * 1.25);
    this.slashArc = new THREE.Mesh(ring, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 } },
      vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 p; uniform float uK; void main(){ float a=atan(p.y,p.x); if(a<0.) a+=6.2832; a/=3.927; float r=clamp((length(p)-1.)/.75,0.,1.);
        float head=uK*1.5; float tail=smoothstep(head-.75,head,a)*step(a,head); gl_FragColor=vec4(vec3(.75,.95,1.15)*tail*(pow(r,7.)*1.5+r*r*r*.1)*(1.-uK)*smoothstep(1.,.94,r),1.); }`,
    }));
    this.slashArc.visible = false;
    this.scene.add(this.slashArc);
    this.campfire.position.set(0.35, 0, -0.55);
    this.campfire.castShadow = this.campfire.receiveShadow = true;
    this.scene.add(this.campfire);
    this.post = new Post(this.renderer, this.scene, this.camera, quality === 'high' ? 4 : 0);
  }

  resize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 74 : 62;
    this.camera.updateProjectionMatrix();
    this.post.resize(w, h, ratio);
  }

  /** 新しい挑戦、または次の区域に入るとき */
  load(run: Run): void {
    this.run = run;
    this.world?.dispose();
    for (const a of this.actors) this.release(a);
    this.actors = [];
    if (this.bossFig) { this.scene.remove(this.bossFig.root); this.bossFig = null; }
    this.arc.hide();
    this.world = new World(run.level);
    this.scene.add(this.world.root);
    this.parts.clear();
    this.applyMood(MOODS[run.area]!);
    this.slip.set(0, 0, 0);
    this.camH = this.heading = 0;
    this.deadT = this.bossDeadT = -1;
    this.slashT = 9;
    this.hurtK = this.flash = this.shake = this.bossHurt = 0;
    this.fell = false;
    this.wasOver = 0;
    this.camPos.set(0, 3, 6);
    this.prewarm();
    this.world.update(0, 0);
  }
  /** 敵が初めて出る瞬間に止まらないよう、体と描画の準備を先に済ませる */
  private prewarm(): void {
    for (const key of ['thrall', 'knight', 'hound'] as const) {
      const l = this.pool.get(key) ?? [];
      while (l.length < 2) l.push(key === 'hound' ? new Beast('hound') : new Humanoid(key));
      this.pool.set(key, l);
    }
    const boss = this.makeBoss();
    const figs = [...[...this.pool.values()].map((l) => l[0]!), boss];
    for (const f of figs) this.scene.add(f.root);
    this.pursuer.root.visible = this.campfire.visible = true;
    this.world!.warm(true);
    // 一度だけ全部を実際に描き、形と影の準備まで画面の外で済ませる
    const seen: THREE.Object3D[] = [];
    this.scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; seen.push(o); } });
    this.laneMarks.forEach((m) => { m.visible = true; });
    this.slashArc.visible = this.arc.mesh.visible = true;
    this.post.composer.render(0);
    for (const o of seen) o.frustumCulled = true;
    this.laneMarks.forEach((m) => { m.visible = false; });
    this.slashArc.visible = this.arc.mesh.visible = false;
    this.world!.warm(false);
    for (const f of figs) this.scene.remove(f.root);
    this.bossReady = boss;
  }
  private bossReady: Humanoid | Beast | null = null;
  private makeBoss(): Humanoid | Beast {
    return this.run!.area === 0 ? new Humanoid('giant') : this.run!.area === 1 ? new Beast('moon') : new Humanoid('king');
  }
  private applyMood(m: Mood): void {
    this.mood = m;
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.set(m.fog);
    fog.density = this.fogK.value = m.fogDensity;
    this.key.color.set(m.key);
    this.key.intensity = m.keyPower;
    this.hemi.color.set(m.hemiSky);
    this.hemi.groundColor.set(m.hemiGround);
    this.hemi.intensity = m.hemi;
    this.skyU.uTop.value.set(m.skyTop);
    this.skyU.uLow.value.set(m.skyLow);
    this.skyU.uDisc.value.set(m.disc.color).multiplyScalar(m.disc.power);
    this.skyU.uDir.value.set(...m.disc.dir).normalize();
    this.skyU.uSize.value = m.disc.size;
    this.skyU.uEcl.value = m.disc.eclipse ? 1 : 0;
    for (const l of this.lights) l.color.set(m.lamp);
    RIM.value.set(m.rim).multiplyScalar(m.rimPower);
    (this.mist.material as THREE.MeshBasicMaterial).color.set(m.fog).lerp(new THREE.Color(m.skyLow), 0.5);
    this.post.mood(m);
    if (this.skyline) { this.scene.remove(this.skyline); this.skyline.geometry.dispose(); (this.skyline.material as THREE.Material).dispose(); }
    const sil = new THREE.Color(m.fog).lerp(new THREE.Color(m.skyTop), 0.45);
    this.skyline = new THREE.Mesh(makeSkyline(this.world!.level.area), new THREE.MeshBasicMaterial({ color: sil, fog: false }));
    this.skyline.renderOrder = -5;
    this.scene.add(this.skyline);
    // 空の色を映り込みに使う。濡れた床と鎧がここで光る
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(this.sky.geometry, this.sky.material as THREE.Material));
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment?.dispose();
    this.scene.environment = pm.fromScene(env, 0.02, 1, 900).texture;
    this.scene.environmentIntensity = 0.55;
    pm.dispose();
  }

  // ---- 出来事 ----
  handle(e: GameEvent): void {
    const run = this.run!;
    const p = this.hero.root.position;
    const chest = new THREE.Vector3(p.x, p.y + 1, p.z);
    const fwd = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading)).multiplyScalar(run.level.speed);
    switch (e.t) {
      case 'verb':
        if (e.verb === 'roll') this.rollSpin = 0;
        this.parts.burst(6, p, { speed: 1.4, up: 0.6, size: 0.35, life: 0.6, color: COL.dust, drift: fwd.clone().multiplyScalar(0.5) });
        break;
      case 'land':
        this.landK = 1;
        this.shake = Math.max(this.shake, this.load_ === 'heavy' ? 0.3 : 0.12);
        this.parts.burst(9, p, { speed: 2, up: 0.4, size: 0.4, life: 0.6, color: COL.dust, drift: fwd.clone().multiplyScalar(0.5) });
        break;
      case 'wisp':
        this.parts.burst(4, chest, { speed: 1.6, size: 0.09, life: 0.4, color: COL.ash, k: 2, drift: fwd });
        break;
      case 'perfect':
        this.slashT = 0;
        this.slashStrike = e.strike;
        this.flash = 1;
        this.shake = Math.max(this.shake, 0.22);
        this.parts.burst(26, chest.clone().addScaledVector(fwd, 0.1), { speed: 7, up: 1, size: 0.07, life: 0.5, color: COL.spark, k: 5, g: -9, drift: fwd, drag: 1 });
        if (run.boss) this.bossHurt = 1;
        break;
      case 'evade': if (run.boss) { this.slashT = 0.02; this.bossHurt = 0.45; } break;
      case 'slain': {
        const a = this.actors.find((x) => x.foe === e.foe);
        if (a) this.parts.burst(38, a.fig.root.position.clone().setY(1), { speed: 2.6, up: 1.4, size: 0.12, life: 1.1, color: COL.ash, k: 1.6, spread: 0.9, drift: fwd.clone().multiplyScalar(0.55) });
        break;
      }
      case 'hurt':
        this.hurtK = 1;
        this.shake = 0.6;
        this.parts.burst(22, chest, { speed: 3.5, up: 1.2, size: 0.13, life: 0.7, color: COL.blood, k: 1.6, g: -9, drift: fwd });
        break;
      case 'blocked':
        this.shake = 0.35;
        this.parts.burst(26, chest, { speed: 6, size: 0.08, life: 0.5, color: COL.high, k: 4, g: -8, drift: fwd });
        break;
      case 'vial': this.parts.burst(26, p, { speed: 0.9, up: 2.2, size: 0.12, life: 1, color: COL.relic, k: 2.4, spread: 0.8, drift: fwd }); break;
      case 'lamp': this.parts.burst(50, p, { speed: 2.4, up: 3, size: 0.12, life: 1.3, color: COL.ember, k: 3, spread: 5, drift: fwd.clone().multiplyScalar(0.8) }); break;
      case 'fork': this.parts.burst(24, chest, { speed: 3, up: 1, size: 0.12, life: 0.9, color: COL.relic, k: 3, drift: fwd }); break;
      case 'stain': this.parts.burst(60, chest, { speed: 3.4, up: 1.4, size: 0.14, life: 1.2, color: COL.stain, k: 2.5, drift: fwd }); break;
      case 'oath': this.flash = 1.6; this.parts.burst(60, chest, { speed: 5, up: 1, size: 0.14, life: 1, color: COL.relic, k: 3, drift: fwd }); break;
      case 'swing': this.shake = Math.max(this.shake, run.boss ? 0.26 : 0.08); break;
      case 'gate': this.spawnBoss(); break;
      case 'boss':
        this.flash = 1.4;
        this.shake = 0.8;
        if (e.what === 'dead') this.bossDeadT = 0;
        break;
      case 'dead': this.deadT = 0; this.fell = e.fell; break;
      default: break;
    }
  }
  private spawnBoss(): void {
    this.duel = freshDuel();
    this.bossFig = this.bossReady ?? this.makeBoss();
    this.bossReady = null;
    this.scene.add(this.bossFig.root);
    this.bossLight.color.set(this.run!.area === 1 ? 0x9fc4ff : this.run!.area === 2 ? 0xff7a30 : 0xffc890);
  }
  private acquire(foe: Foe): Actor {
    const key = foe.spec.type;
    const fig = this.pool.get(key)?.pop() ?? (key === 'hound' ? new Beast('hound') : new Humanoid(key));
    fig.dissolve(0);
    this.scene.add(fig.root);
    return { foe, fig, key };
  }
  private release(a: Actor): void {
    this.scene.remove(a.fig.root);
    const l = this.pool.get(a.key) ?? [];
    l.push(a.fig);
    this.pool.set(a.key, l);
  }

  /** 撮影台用。全員を並べて形を確かめる */
  lineup(figs: readonly { fig: Humanoid | Beast; x: number; z: number; ry: number }[]): void {
    for (const f of figs) {
      f.fig.root.position.set(f.x, 0, f.z);
      f.fig.root.rotation.y = f.ry;
      this.scene.add(f.fig.root);
    }
  }

  // ---- 毎フレーム ----
  render(dt: number): void {
    const run = this.run, world = this.world;
    if (!run || !world) return;
    this.t += dt;
    const t = this.t;
    this.sprites.begin(t);
    world.update(run.s, t);
    const decay = (v: number, k: number): number => v * Math.exp(-k * dt);
    this.hurtK = decay(this.hurtK, 3.2);
    this.flash = decay(this.flash, 9);
    this.shake = decay(this.shake, 6);
    this.bossHurt = decay(this.bossHurt, 5);
    this.slashT += dt;
    // 小節の頭でいちばん強く、拍ごとに光がふくらんで消える
    const inBeat = run.beat - Math.floor(run.beat), head = Math.floor(run.beat) % 4 === 0 ? 1 : 0.6;
    this.pulse = this.shot === 'run' && !run.dead ? Math.exp(-inBeat * 4.2) * head * this.heat * (this.reduce ? 0.25 : 1) : 0;

    this.campfire.visible = false;
    if (this.shot === 'run') this.poseHero(run, dt);
    else this.poseRest(run, dt);
    if (this.eye) { this.camera.position.set(...this.eye.from); this.camera.lookAt(...this.eye.to); }
    const me = this.hero.root.position;
    this.foes(run, dt);
    this.boss(run, dt);
    this.beast(run);
    this.wisps(run);
    for (const f of world.flames) {
      const d = Math.hypot(f.x - this.camera.position.x, f.z - this.camera.position.z);
      if (d > 75) continue;
      this.sprites.add(KIND.flame, f.x, f.y - 0.05, f.z, f.size * (0.75 + this.pulse * 0.25), f.size * (1.5 + this.pulse * 0.9), COL.ember, 3.2 + this.pulse * 2, f.seed);
      this.sprites.add(KIND.dot, f.x, f.y + f.size * 0.6, f.z, f.size * 5, f.size * 5, COL.ember, 0.2 + this.pulse * 0.1 + 0.04 * Math.sin(t * 13 + f.seed * 5));
      if (f.size > 0.5 && Math.random() < dt * 5) this.parts.burst(1, new THREE.Vector3(f.x, f.y + f.size, f.z), { speed: 0.5, up: 1.6, size: 0.05, life: 1.6, color: COL.ember, k: 5, drag: 0.4 });
    }
    this.nearLights(me);
    this.atmosphere(me, dt);
    this.parts.update(dt, this.sprites);
    this.sprites.end();

    // 空と遠景は常に進む先にある
    this.sky.position.copy(this.camera.position);
    this.sky.rotation.y = 0;
    if (this.skyline) this.skyline.position.set(this.camera.position.x * 0.96, -9, this.camera.position.z - 260);
    this.skyU.uTime.value = t;
    this.skyU.uDisc.value.set(this.mood.disc.color).multiplyScalar(this.mood.disc.power * (1 + this.pulse * 0.4));
    const kd = this.mood.keyDir;
    this.key.position.set(me.x + kd[0] * 40, kd[1] * 40, me.z + kd[2] * 40);
    this.key.target.position.set(me.x, 0, me.z);
    this.lantern.position.set(me.x + Math.cos(this.heading) * -0.5 - Math.sin(this.heading) * 0.8, me.y + 1.5, me.z + Math.sin(this.heading) * 0.5 - Math.cos(this.heading) * 0.8);
    this.lantern.intensity = this.mood.lantern + Math.sin(t * 9) * 0.8 + Math.sin(t * 23) * 0.6 + this.pulse * 5;
    const low = run.dead || this.shot !== 'run' ? 0 : clamp01((0.35 - run.hp / run.maxHp) * 4);
    this.post.set({ time: t, hurt: this.hurtK * 0.8, low, fade: this.fade, dead: this.deadT >= 0 ? clamp01(this.deadT / 1.2) : 0, flash: this.reduce ? this.flash * 0.25 : this.flash, sun: this.sunOnScreen(), exposure: 1 });
    this.post.composer.render(dt);
  }

  private heroPlace(run: Run, dt: number): PathPose {
    const over = run.overrun;
    const at = over > 0 ? straight(run.level.path.pose(run.s - over), over) : run.level.path.pose(run.s);
    // 遅れて曲がったときのずれは、なめらかに吸収する
    if (this.wasOver > 0 && over === 0) {
      const x = this.hero.root.position;
      const c = Math.cos(at.h), s = Math.sin(at.h);
      this.slip.set(x.x - (at.x + c * run.x), 0, x.z - (at.z - s * run.x));
    }
    this.wasOver = over;
    this.slip.multiplyScalar(Math.exp(-7 * dt));
    return at;
  }
  private poseHero(run: Run, dt: number): void {
    const at = this.heroPlace(run, dt);
    const h = this.hero;
    let y = run.y;
    if (this.deadT >= 0) {
      this.deadT += dt;
      if (this.fell) y = -9 * this.deadT * this.deadT;
    } else if (run.hauling) y = -0.7 + 0.55 * Math.abs(Math.sin(run.beat * Math.PI));
    h.root.position.set(at.x + Math.cos(at.h) * run.x + this.slip.x, y, at.z - Math.sin(at.h) * run.x + this.slip.z);
    const dh = Math.atan2(Math.sin(at.h - this.heading), Math.cos(at.h - this.heading));
    this.heading += dh * (1 - Math.exp(-22 * dt));
    const strafe = run.lane * LANE_W - run.x;
    h.root.rotation.set(0, this.heading - strafe * 0.28, 0);
    const g = GAITS[this.load_], running = run.act === 'run' && this.deadT < 0 && !run.hauling;
    let pose = runPose(g, run.beat);
    let k = 1 - Math.exp(-g.follow * 1.4 * dt);
    // 跳んで着いた直後は、重さのぶん深く沈む
    this.landK *= Math.exp(-(this.load_ === 'heavy' ? 6 : 11) * dt);
    if (this.landK > 0.02) pose = { ...pose, y: (pose.y ?? 0) - this.landK * (this.load_ === 'heavy' ? 0.3 : 0.14), torso: [pose.torso![0] - this.landK * 0.4, pose.torso![1], pose.torso![2]] };
    const step = stepIndex(g, run.beat);
    if (running && step !== this.lastStep) this.parts.burst(Math.random() < g.dust ? 4 : 1, h.root.position, { speed: 1.5 * g.dust + 0.4, up: 0.5, size: 0.2 + 0.16 * g.dust, life: 0.55, color: COL.dust, drift: this.forward(run.level.speed * 0.35) });
    this.lastStep = step;
    if (this.deadT >= 0) { pose = this.fell ? { ...JUMP, armL: [2.4, 0, -0.8], armR: [2.2, 0, 0.8] } : COLLAPSE; k = 1 - Math.exp(-5 * dt); }
    else if (run.act === 'roll') {
      const q = clamp01(run.actT / run.rollTime);
      this.rollSpin = Math.PI * 2 * (q < 0.5 ? 2 * q * q : 1 - 2 * (1 - q) * (1 - q)) * 1.0;
      pose = q > 0.86 ? runPose(g, run.beat) : TUCK;
      k = 1 - Math.exp(-38 * dt);
    } else if (run.act === 'jump') pose = JUMP;
    if (run.act !== 'roll') this.rollSpin = 0;
    if (this.slashT < 0.42 && this.deadT < 0) {
      const s = slashPose(this.slashT / 0.42);
      const r = run.act === 'run' ? runPose(g, run.beat) : pose;
      pose = { ...r, ...(s.torso ? { torso: s.torso } : {}), ...(s.armR ? { armR: s.armR } : {}), ...(s.foreR ? { foreR: s.foreR } : {}), ...(s.hand ? { hand: s.hand } : {}), ...(s.armL ? { armL: s.armL } : {}) };
      k = 1 - Math.exp(-45 * dt);
    }
    h.set({ ...pose, spin: 0 }, k);
    h.set({ ...h.pose, spin: this.rollSpin });
    h.root.rotation.z = -strafe * g.bank;
    h.drape(this.t, run.dead ? 0.1 : run.act === 'jump' ? 1.15 : run.act === 'roll' ? 0.2 : this.load_ === 'heavy' ? 0.62 + 0.12 * Math.sin(run.beat * 4) : 0.9, strafe * 0.8);
    this.drawSlash();
    this.moveCamera(run, dt);
  }
  private drawSlash(): void {
    const k = this.slashT / 0.3;
    this.slashArc.visible = k < 1 && this.shot === 'run';
    if (!this.slashArc.visible) return;
    const p = this.hero.root.position;
    this.slashArc.position.set(p.x - Math.sin(this.heading) * 0.9, p.y + 1.05, p.z - Math.cos(this.heading) * 0.9);
    this.slashArc.rotation.set(-Math.PI / 2 + (this.slashStrike === 'slam' ? 0.9 : 0.25), this.slashStrike === 'low' ? -0.35 : 0.3, 0, 'YXZ');
    this.slashArc.rotation.y += this.heading;
    (this.slashArc.material as THREE.ShaderMaterial).uniforms.uK!.value = k;
  }

  private moveCamera(run: Run, dt: number): void {
    const p = this.hero.root.position;
    const dh = Math.atan2(Math.sin(this.heading - this.camH), Math.cos(this.heading - this.camH));
    this.camH += dh * (1 - Math.exp(-7.5 * dt));
    const boss = run.boss && run.boss.mode !== 'dead';
    const portrait = this.camera.aspect < 0.8;
    const back = (boss ? 5.4 : 4.9) + (portrait ? 0.9 : 0), up = boss ? 3.0 : 3.35;
    const fx = -Math.sin(this.camH), fz = -Math.cos(this.camH), rx = Math.cos(this.camH), rz = -Math.sin(this.camH);
    const side = -run.x * 0.38; // 列の移動には半分だけついていく
    const want = new THREE.Vector3(p.x - fx * back + rx * side, Math.max(0.6, up + Math.max(-1.2, p.y) * 0.25), p.z - fz * back + rz * side);
    if (this.deadT >= 0) {
      want.set(p.x - fx * (back - 1.2), 3.6, p.z - fz * (back - 1.2));
      this.camPos.lerp(want, 1 - Math.exp(-1.6 * dt));
    } else this.camPos.copy(want);
    const k = this.reduce ? 0 : this.shake * 0.24;
    this.camera.position.set(this.camPos.x + Math.sin(this.t * 71) * k, this.camPos.y + Math.sin(this.t * 83) * k + (run.act === 'run' && !run.dead && !this.reduce ? -impact(GAITS[this.load_], run.beat) * GAITS[this.load_].cam - this.landK * 0.16 : 0), this.camPos.z + Math.sin(this.t * 67) * k);
    const look = this.deadT >= 0 ? 0 : boss ? 7 : 6;
    this.camera.lookAt(p.x + fx * look + rx * side * 0.5, this.deadT >= 0 ? 0.4 : boss ? 1.45 : 0.85, p.z + fz * look + rz * side * 0.5);
    if (!this.reduce) this.camera.rotateZ(dh * 0.16);
  }

  /** 篝火の前の場面。題字と休息で使う */
  private poseRest(run: Run, dt: number): void {
    this.restT += dt;
    const h = this.hero;
    this.hero.root.position.set(-0.95, 0, 0.35);
    h.root.rotation.set(0, -0.95, 0);
    h.set({ ...SIT, spin: 0, torso: [-0.28 + Math.sin(this.t * 1.1) * 0.025, 0, 0] });
    h.drape(this.t * 0.35, 0.12);
    this.heading = 0;
    this.camH = 0;
    this.slashArc.visible = false;
    this.campfire.visible = true;
    const fire = new THREE.Vector3(0.35, 0.1, -0.55);
    for (let i = 0; i < 6; i++) this.sprites.add(KIND.flame, fire.x + Math.sin(i * 2.4) * 0.17, 0.16, fire.z + Math.cos(i * 2.4) * 0.12, 0.3, 0.42 + (i % 3) * 0.13, COL.ember, 1.15, i * 1.7);
    this.sprites.add(KIND.dot, fire.x, 0.55, fire.z, 2.6, 2.6, COL.ember, 0.13 + 0.03 * Math.sin(this.t * 11));
    if (Math.random() < dt * 14) this.parts.burst(1, fire.clone().setY(0.7), { speed: 0.4, up: 1.5, size: 0.045, life: 2.4, color: COL.ember, k: 5, drag: 0.3 });
    const a = Math.sin(this.restT * 0.12) * 0.16;
    const portrait = this.camera.aspect < 0.8;
    const d = portrait ? 5.6 : 4.4;
    this.camera.position.set(Math.sin(a) * d - (portrait ? 0 : 0.4), portrait ? 1.7 : 1.45, Math.cos(a) * d + 0.4);
    // 縦画面では文字が下に来るので、人物を上に寄せる
    this.camera.lookAt(portrait ? -0.25 : -1.7, portrait ? (this.shot === 'title' ? -0.4 : -2.2) : 1.55, -3);
    void run;
  }

  private foes(run: Run, dt: number): void {
    const path = run.level.path;
    for (const f of run.foes) {
      const ahead = f.spec.s - run.s;
      if (ahead < -9 || ahead > BEAT_M * 12) continue;
      if (!this.actors.some((a) => a.foe === f)) this.actors.push(this.acquire(f));
    }
    for (const m of this.laneMarks) m.visible = false;
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i]!, f = a.foe;
      const ahead = f.spec.s - run.s;
      const gone = f.state === 'slain' && run.time - f.doneAt > 0.9;
      if (ahead < -9 || gone || !run.foes.includes(f)) {
        this.release(a);
        this.actors.splice(i, 1);
        continue;
      }
      const beats = ahead / BEAT_M;
      const hound = a.fig instanceof Beast;
      let s = f.spec.s + (f.spec.type === 'knight' ? 2.1 : 1.5);
      if (hound) s = f.spec.s + 1.2 + Math.max(0, beats) * 4.4; // 猟犬は向こうから駆けてくる
      const p = path.pose(Math.max(0, s));
      const lane = f.locked ? f.lane : f.spec.lane;
      const goal = f.spec.strike === 'slam' && f.locked ? lane * LANE_W : f.spec.lane * LANE_W;
      const u = a.fig.root.userData as { x?: number; f?: Foe };
      if (u.f !== f) { u.f = f; u.x = goal; }
      // 振り抜きながら半身ずれ、走者とすれ違う
      const dodge = beats < 0.15 ? (run.x > goal ? -1 : 1) * 0.95 : 0;
      u.x = u.x! + (goal + dodge - u.x!) * (1 - Math.exp(-11 * dt));
      const slain = f.state === 'slain' ? run.time - f.doneAt : 0;
      a.fig.root.position.set(p.x + Math.cos(p.h) * u.x, slain * 0.8, p.z - Math.sin(p.h) * u.x);
      a.fig.root.rotation.set(slain * -1.4, p.h + Math.PI, 0);
      if (a.fig instanceof Humanoid) {
        const reach = f.spec.type === 'knight' ? 2.1 : 1.5;
        meet(a.fig, f.spec.type as 'thrall' | 'knight', f.spec.strike, beats, TELL_BEATS, { x: u.x - (f.spec.strike === 'slam' ? goal : run.x), f: reach }, this.t, slain * 0.8);
        a.fig.drape(this.t, 0.15);
      } else a.fig.pounce(beats, 1.5, run.beat * Math.PI * 2);
      if (slain) a.fig.dissolve(clamp01(slain / 0.8));
      if (f.state === 'waiting') this.warn(a.fig, f.spec.strike, beats, hound ? 0.5 : 1);
      if (f.spec.strike === 'slam' && f.locked && f.state === 'waiting') this.markLane(run, f.lane, beats, f.spec.s);
    }
  }
  /** 押すべき拍に向けて刃が光る。光がいちばん強い瞬間が、押す瞬間 */
  private warn(fig: Humanoid | Beast, strike: Strike, beats: number, size: number, line = true): void {
    if (beats > 1.6 || beats < 0) return;
    fig.root.updateMatrixWorld(true);
    const p = fig.tip.getWorldPosition(this.pit);
    const c = COL[strike];
    const k = clamp01((1.6 - beats) / 1.1), g = Math.exp(-(((beats - 0.55) / 0.13) ** 2));
    this.sprites.add(KIND.dot, p.x, p.y, p.z, 0.4 + g * 0.35, 0.4 + g * 0.35, c, k * 0.9);
    this.sprites.add(KIND.star, p.x, p.y, p.z, (0.45 + g * 1.5) * Math.sqrt(size), (0.45 + g * 1.5) * Math.sqrt(size), c, k * 0.4 + g * 0.8, 0, 0.4 - beats * 0.5);
    // 構えの高さを示す光の線
    if (line && strike !== 'slam' && beats < 1.2) this.sprites.add(KIND.streak, fig.root.position.x, strike === 'high' ? 1.45 : 0.3, fig.root.position.z, 3.1 * k, 0.07 + g * 0.1, c, 0.5 + g * 1.6);
  }
  /** 走者の胸が画面のどこに映っているか(0〜1)。操作の合図をここに重ねる */
  heroOnScreen(): { x: number; y: number } {
    const p = this.hero.root.position, v = new THREE.Vector3(p.x, 0.95, p.z).project(this.camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }
  private markLane(run: Run, lane: number, beats: number, contact: number, safe = false): void {
    const m = this.laneMarks[lane + 1]!;
    m.visible = true;
    const p = run.level.path.pose(contact + 1);
    m.position.set(p.x + Math.cos(p.h) * lane * LANE_W, 0.07, p.z - Math.sin(p.h) * lane * LANE_W);
    m.rotation.y = p.h;
    m.scale.set(1, 1, 9);
    const u = (m.material as THREE.ShaderMaterial).uniforms;
    if (safe) (u.uC!.value as THREE.Color).setRGB(0.25, 0.85, 0.75); else (u.uC!.value as THREE.Color).setRGB(1.6, 0.22, 0.1);
    u.uK!.value = clamp01(1.6 - beats) * (safe ? 0.5 : 1.1);
  }

  private boss(run: Run, dt: number): void {
    const b = run.boss, fig = this.bossFig;
    if (this.world && run.level.gate !== null) this.world.gateOpen = clamp01((run.s - run.level.gate) / 6);
    this.bossLight.intensity = b ? 26 * (1 + this.pulse * 0.8) : 0;
    if (!b || !fig) return;
    if (this.bossDeadT >= 0) this.bossDeadT += dt;
    const r = REACH[run.area === 0 ? 'giant' : run.area === 1 ? 'moon' : 'king'], d = this.duel;
    // 届いた一撃は列から外れるので、振り抜きを見せるために覚えておく
    const next = b.queue[0] ?? null;
    if (next !== d.next) {
      if (d.next && run.beat >= d.next.contactAt - 0.05) { d.prev = d.next; this.crash(run, d.next); }
      d.next = next;
    }
    const since = d.prev ? run.beat - d.prev.contactAt : 99, until = next ? next.contactAt - run.beat : 99;
    const cur = d.prev && since < Math.min(THROUGH + 0.05, since + until - RELEASE - 0.2) ? d.prev : next;
    const beats = cur === d.prev && cur ? -since : until;
    // 崩れるのは、最後の一撃を振り抜いてから
    const down = (b.mode === 'stagger' || b.mode === 'dead') && since > 0.3;
    if (cur !== d.cur || down !== d.down) { d.cur = cur; d.down = down; d.from = { tip: [...d.held.tip], edge: [...d.held.edge] }; d.since = run.beat; }

    // 間合い。攻めるときは足を止めて走者に追いつかせ、終わるとまた離れる
    const step = Math.max(closing(until), since < 2 ? closing(-since) : 0), intro = b.mode === 'intro' ? clamp01((b.modeUntil - run.beat) / 5) : 0;
    const farGoal = b.mode === 'dead' ? 6 : b.mode === 'stagger' ? 4.6 : 7.4 + intro * 16;
    d.far += (farGoal - d.far) * (1 - Math.exp(-(b.mode === 'dead' ? 1 : 6) * dt));
    const near = run.area === 1 ? 3.7 : run.area === 0 ? 4.3 : 3.9, gap = down ? d.far : lerp(d.far, near, step);
    const strike = cur?.strike ?? 'high', lanes = cur?.lanes ?? null;
    const target = strike === 'slam' && lanes ? lanes[lanes.length - 1]! * LANE_W : run.x;
    d.tx += (target - d.tx) * (1 - Math.exp(-(beats > RELEASE + 0.1 ? 14 : 40) * dt));
    const side = strike === 'slam' && beats < 2 ? d.tx * 0.55 : Math.sin(run.beat * 0.4) * 0.5;
    d.x += (side - d.x) * (1 - Math.exp(-5 * dt));
    const p = run.level.path.pose(run.s + gap), face = p.h + Math.PI;
    fig.root.position.set(p.x + Math.cos(p.h) * d.x, 0, p.z - Math.sin(p.h) * d.x);

    const at = { x: d.x - d.tx, f: near }, tell = cur ? Math.max(RELEASE + 0.25, Math.min(TELL_BEATS, cur.contactAt - d.since)) : 0;
    d.held = down || !cur ? { ...slide(d.from, down ? lean(r) : rest(r), (run.beat - d.since) / 0.8), w: 0, u: 0 } : hold(strike, beats, tell, at, r, d.from);
    const quake = Math.sin(this.t * 50) * this.bossHurt * 0.05, firm = Math.max(bracing(until), since < 2 ? bracing(-since) : 0);
    const dead = this.bossDeadT >= 0 ? clamp01((this.bossDeadT - 0.5) / 2.6) : 0;
    if (fig instanceof Humanoid) {
      fig.root.rotation.set(0, face + quake, 0);
      fig.fight(down ? 'low' : strike, down ? { ...d.held, w: 1 } : d.held, { back: run.beat, firm: down ? 1 : firm, face, floor: 0, t: this.t, both: run.area === 0 && !(cur?.wide ?? false), k: 1 - Math.exp(-(down ? 9 : 24) * dt), sink: 1 - Math.exp(-(d.held.u > 0 ? 16 : 7) * dt), kneel: down });
      fig.drape(this.t, 0.55);
      if (run.area === 2) this.burnKing(fig);
    } else {
      // 攻めの合間は脇腹を見せて駆け、構えに入ると向き直る
      const goal = down ? 0 : 1.9 * clamp01((until - 1.5) / 0.7) * clamp01((since - 0.35) / 0.4);
      d.turn += (goal - d.turn) * (1 - Math.exp(-9 * dt));
      fig.root.rotation.set(0, face + d.turn + quake, 0);
      fig.fight(down ? 'low' : strike, down ? { ...d.held, w: 0.6 } : d.held, { ph: run.beat * Math.PI * 2, turn: d.turn, face, k: 1 - Math.exp(-(d.held.u > 0 ? 40 : 16) * dt) });
    }
    // 踏ん張って滑る足元から、土煙と火花を引く
    if (!dead && firm > 0.4 && b.mode === 'fight' && Math.random() < dt * 40) this.parts.burst(1, fig.root.position.clone().setY(0.1), { speed: 1.2, up: 0.7, size: 0.34, life: 0.7, color: COL.dust, spread: 1.6, drift: this.forward(run.level.speed * 0.25) });
    fig.dissolve(dead);
    if (dead > 0 && dead < 1) this.parts.burst(3, fig.root.position.clone().setY(1.6), { speed: 1.4, up: 2, size: 0.14, life: 1.4, color: COL.ash, k: 1.8, spread: 2.4, drift: this.forward(run.level.speed * 0.7) });
    if (dead >= 1) fig.root.visible = false;
    if (cur && b.mode === 'fight') {
      const pre = beats > 0 ? clamp01((1.7 - beats) / 0.6) * (1 - 0.6 * Math.min(1, d.held.u * 2)) * d.held.w : 0;
      this.arc.show(strike, at, r, { x: fig.root.position.x, z: fig.root.position.z, face, u: d.held.u, pre, color: COL[strike], t: this.t });
      this.warn(fig, strike, beats, 1.5, false);
      if (lanes && beats > 0) for (const l of [-1, 0, 1]) this.markLane(run, l, beats, cur.contactAt * BEAT_M, !lanes.includes(l as -1 | 0 | 1));
      // 低い構えの刃は石畳を削り、火花を散らす
      if (strike === 'low' && d.held.w > 0.7 && beats > -0.2 && Math.random() < dt * 90) {
        fig.root.updateMatrixWorld(true);
        this.parts.burst(2, fig.tip.getWorldPosition(new THREE.Vector3()).setY(0.08), { speed: 3, up: 2, size: 0.06, life: 0.45, color: COL.spark, k: 5, g: -9, drift: this.forward(run.level.speed * 0.5) });
      }
    } else this.arc.hide();
    this.bossLight.position.set(fig.root.position.x, fig instanceof Beast ? 3.6 : 4.4, fig.root.position.z).add(this.forward(fig instanceof Beast ? -2.8 : -3.6));
  }
  /** 縦の一撃が落ちた列を、走者の前後にわたって割る */
  private crash(run: Run, a: BossAttack): void {
    if (a.strike !== 'slam') return;
    for (const l of a.lanes ?? []) for (let i = 0; i < 5; i++) {
      const p = run.level.path.pose(run.s + i * 1.1 - 0.4), x = l * LANE_W, at = new THREE.Vector3(p.x + Math.cos(p.h) * x, 0.1, p.z - Math.sin(p.h) * x), go = this.forward(run.level.speed * 0.75);
      this.parts.burst(4, at, { speed: 2.2, up: 3.4, size: 0.42, life: 0.6, color: COL.dust, g: -6, spread: 1.1, drift: go });
      this.parts.burst(5, at, { speed: 3, up: 5, size: 0.08, life: 0.55, color: COL.spark, k: 5, g: -13, spread: 1.2, drift: go });
    }
    this.shake = Math.max(this.shake, 0.45);
  }
  private forward(v: number): THREE.Vector3 {
    return new THREE.Vector3(-Math.sin(this.heading) * v, 0, -Math.cos(this.heading) * v);
  }
  private burnKing(fig: Humanoid): void {
    fig.root.updateMatrixWorld(true);
    const hand = fig.j.hand.getWorldPosition(new THREE.Vector3()), tip = fig.tip.getWorldPosition(new THREE.Vector3());
    for (let i = 1; i <= 7; i++) {
      const p = hand.clone().lerp(tip, i / 7);
      this.sprites.add(KIND.flame, p.x, p.y - 0.12, p.z, 0.2, 0.55, COL.ember, 1.5, i * 1.3);
    }
    const h = fig.j.head.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < 3; i++) this.sprites.add(KIND.flame, h.x + (i - 1) * 0.16, h.y + 0.55, h.z, 0.25, 0.6, COL.ember, 1.9, i * 2.7);
  }

  /** 追う獣。ふだんは気配だけで、傷を負うと背後に迫る */
  private beast(run: Run): void {
    const r = this.pursuer.root;
    const intro = this.shot === 'run' ? clamp01(1 - run.s / 34) : 0;
    const k = Math.max(clamp01(run.beastT / 1.4), run.travelled === 0 ? intro : 0);
    const show = this.shot === 'run' && k > 0.02 && !run.boss && this.deadT < 3;
    r.visible = show;
    if (!show) return;
    const back = run.dead ? 2.4 : 4.3 + (1 - k) * 5;
    const p = run.level.path.pose(Math.max(0.01, run.s - back));
    const x = (run.x > 0.5 ? -1 : 1) * 2.0;
    r.position.set(p.x + Math.cos(p.h) * x, 0, p.z - Math.sin(p.h) * x);
    r.rotation.set(0, p.h + (x > 0 ? 0.2 : -0.2), 0);
    r.scale.setScalar(1.55);
    this.pursuer.gallop(run.beat * Math.PI * 2, run.dead ? 0.15 : 1);
  }

  private wisps(run: Run): void {
    const path = run.level.path;
    if (this.shot !== 'run') return;
    for (const w of run.level.wisps) {
      const d = w.s - run.s;
      if (d > 62) break;
      if (d < -2 || run.taken.has(w)) continue;
      const p = path.pose(w.s);
      const pulse = 1 + 0.35 * Math.max(0, Math.cos(run.beat * Math.PI * 2)) ** 6; // 拍で脈打つ
      const x = w.lane * LANE_W;
      const y = w.y + Math.sin(this.t * 2.2 + w.s) * 0.06;
      this.sprites.add(KIND.wisp, p.x + Math.cos(p.h) * x, y, p.z - Math.sin(p.h) * x, 0.3 * pulse, 0.3 * pulse, COL.ash, 0.62);
      this.sprites.add(KIND.flame, p.x + Math.cos(p.h) * x, y - 0.1, p.z - Math.sin(p.h) * x, 0.13, 0.34, COL.ash, 0.5, w.s);
    }
    const st = run.stain;
    if (st && st.area === run.area && Math.abs(run.stainS(st) - run.s) < 80 && (!run.level.fork || run.stainS(st) < run.level.fork.s)) {
      const p = path.pose(run.stainS(st));
      const k = run.dead ? 0.25 : 1; // 倒れた画面では、文字を邪魔しない明るさに
      this.sprites.add(KIND.wisp, p.x, 0.9, p.z, 1.1, 1.1, COL.stain, 0.9 * k);
      this.sprites.add(KIND.streak, p.x, 3, p.z, 0.4, 5, COL.stain, 0.35 * k);
      for (let i = 0; i < 5; i++) this.sprites.add(KIND.flame, p.x + Math.sin(i * 1.3 + this.t) * 0.7, 0, p.z + Math.cos(i * 1.3 + this.t) * 0.7, 0.3, 0.9, COL.stain, 0.8 * k, i);
    }
    const f = run.level.fork;
    if (f && f.s - run.s < 95) {
      const at = path.pose(f.s);
      for (const d of [-1, 1]) {
        const c = straight(at, 3.95);
        const x = c.x + Math.cos(at.h) * d * 5.2, z = c.z - Math.sin(at.h) * d * 5.2, y = 1.7 + Math.sin(this.t * 2) * 0.1;
        this.sprites.add(KIND.wisp, x, y, z, 0.7, 0.7, COL.relic, 0.7);
        this.sprites.add(KIND.star, x, y, z, 1.2, 1.2, COL.relic, 0.35, 0, this.t * 0.4);
        this.sprites.add(KIND.streak, x, 3, z, 0.5, 4, COL.relic, 0.14);
      }
    }
  }

  private nearLights(me: THREE.Vector3): void {
    if (this.shot !== 'run') {
      this.lights[0]!.position.set(0.35, 0.85, -0.45);
      this.lights[0]!.intensity = (this.mood.wet > 0.9 ? 11 : 24) + Math.sin(this.t * 11) * 2.5 + Math.sin(this.t * 27) * 1.5;
      for (const l of this.lights.slice(1)) l.intensity = 0;
      return;
    }
    const fx = -Math.sin(this.heading), fz = -Math.cos(this.heading);
    const near = this.world!.flames.map((f) => ({ f, d: Math.hypot(f.x - me.x - fx * 7, f.z - me.z - fz * 7) })).sort((a, b) => a.d - b.d);
    this.lights.forEach((l, i) => {
      const n = near[i];
      if (!n || n.d > 30) { l.intensity = 0; return; }
      l.position.set(n.f.x - (n.f.x - me.x) * 0.06, n.f.y + 0.5, n.f.z);
      // 角の灯は通り過ぎるときに近すぎるので、寄るほど弱めて白飛びを防ぐ
      const close = 0.3 + 0.7 * clamp01((Math.hypot(n.f.x - me.x, n.f.z - me.z) - 1.5) / 5);
      l.intensity = close * (16 + Math.min(0.4, n.f.size) * 30) * clamp01((30 - n.d) / 9) * (0.92 + 0.08 * Math.sin(this.t * 12 + n.f.seed * 7)) * (1 + this.pulse * 0.55);
    });
  }

  private readonly motes = Array.from({ length: 130 }, () => [Math.random(), Math.random(), Math.random(), Math.random()] as const);
  private readonly moteCol = new THREE.Color();
  private readonly dummy = new THREE.Object3D();
  private atmosphere(me: THREE.Vector3, dt: number): void {
    void dt;
    const c = this.camera.position, B = 26, m = this.mood;
    this.moteCol.set(m.mote);
    const wrap = (v: number, o: number): number => o + ((((v - o) % B) + B) % B) - B / 2;
    const hot = m.moteRise > 0;
    this.motes.forEach(([a, b, d, e], i) => {
      if (this.quality === 'low' && i % 2) return;
      const x = wrap(a * B + Math.sin(this.t * 0.6 + e * 9) * 1.2, c.x), z = wrap(b * B + Math.cos(this.t * 0.5 + e * 7) * 1.2, c.z);
      const y = (((d * 9 + this.t * m.moteRise * (0.6 + e)) % 9) + 9) % 9;
      const s = 0.02 + e * 0.03;
      this.sprites.add(KIND.dot, x, y, z, s * 1.6, s * 1.6, this.moteCol, hot ? 2.6 + Math.sin(this.t * 6 + i) : 0.75);
    });
    // 地を這う霧
    for (let i = 0; i < this.mist.count; i++) {
      const R = 52;
      const w = (v: number, o: number): number => o + ((((v - o) % R) + R) % R) - R / 2;
      const x = w(((i * 0.618) % 1) * R + this.t * 0.7, me.x), z = w(((i * 0.381) % 1) * R, me.z - 12);
      this.dummy.position.set(x, 0.5 + (i % 3) * 0.35, z);
      this.dummy.quaternion.copy(this.camera.quaternion);
      const d = Math.hypot(x - c.x, z - c.z);
      const k = clamp01((d - 5) / 8);
      this.dummy.scale.set(13 * k, 2.7 * k, 1);
      this.dummy.updateMatrix();
      this.mist.setMatrixAt(i, this.dummy.matrix);
    }
    this.mist.instanceMatrix.needsUpdate = true;
  }

  private readonly sun = new THREE.Vector3();
  private sunOnScreen(): THREE.Vector3 {
    const d = this.sun.set(...this.mood.disc.dir).normalize();
    const facing = d.dot(this.camera.getWorldDirection(this.pit));
    const p = d.multiplyScalar(500).add(this.camera.position).project(this.camera);
    p.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, this.quality === 'low' ? 0 : clamp01((facing - 0.35) * 2.5));
    return p;
  }
}
