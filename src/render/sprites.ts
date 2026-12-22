import * as THREE from 'three';

export const KIND = { dot: 0, star: 1, wisp: 2, flame: 3, streak: 4 } as const;
type Kind = (typeof KIND)[keyof typeof KIND];

/** 光るもの全部(火、火の粉、遺灰、刃の光)を1回の描画でまとめて出す。毎フレーム積み直す。 */
export class Sprites {
  readonly mesh: THREE.Mesh;
  readonly time = { value: 0 };
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly pos: THREE.InstancedBufferAttribute;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly col: THREE.InstancedBufferAttribute;
  private readonly meta: THREE.InstancedBufferAttribute;
  private n = 0;
  private readonly max: number;

  constructor(max: number, fog: { value: number }) {
    this.max = max;
    const dyn = (k: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.pos = dyn(3);
    this.size = dyn(2);
    this.col = dyn(3);
    this.meta = dyn(3); // 種類, 乱数, 回転
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('aPos', this.pos);
    this.geo.setAttribute('aSize', this.size);
    this.geo.setAttribute('aCol', this.col);
    this.geo.setAttribute('aMeta', this.meta);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.time, uFog: fog },
      vertexShader: `
        attribute vec3 aPos, aCol, aMeta; attribute vec2 aSize;
        varying vec2 vUv; varying vec3 vCol; varying vec3 vMeta; varying float vFade;
        uniform float uFog;
        void main(){
          vUv = position.xy; vMeta = aMeta;
          vec4 mv = viewMatrix * vec4(aPos,1.);
          float c = cos(aMeta.z), s = sin(aMeta.z);
          vec2 q = position.xy * aSize;
          if (aMeta.x > 2.5 && aMeta.x < 3.5) { // 炎は根元を支点に真上へ
            vec3 up = (viewMatrix * vec4(0.,1.,0.,0.)).xyz;
            mv.xyz += vec3(q.x,0.,0.) + up*(q.y + aSize.y*.8);
          } else mv.xy += mat2(c,s,-s,c)*q;
          float d = -mv.z; vFade = exp(-uFog*uFog*d*d) * (aMeta.x > 2.5 && aMeta.x < 3.5 ? smoothstep(.3,1.6,d) : smoothstep(1.1,3.6,d)); // 目の前を横切る粒が画面を覆わないように
          vCol = aCol; gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec2 vUv; varying vec3 vCol; varying vec3 vMeta; varying float vFade; uniform float uTime;
        float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
        float ns(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){
          float r = length(vUv); float a = 0.; vec3 c = vCol; float k = vMeta.x;
          if (k < .5) { a = pow(max(0.,1.-r),2.); }
          else if (k < 1.5) { vec2 q = abs(vUv); a = max(0.,1.-r)*(.05/(q.x*q.y*9.+.035)) + pow(max(0.,1.-r),6.)*2.; }
          else if (k < 2.5) { a = pow(max(0.,1.-r),3.)*1.1 + smoothstep(.24,.12,r)*1.7; c = mix(c, vec3(1.), smoothstep(.26,.06,r)*.6); }
          else if (k < 3.5) {
            vec2 p = vec2(vUv.x, vUv.y*.5+.5);
            float t = uTime*1.6 + vMeta.y*17.;
            float n = ns(vec2(p.x*2.2+vMeta.y*9., p.y*2.4-t*1.5))*.65 + ns(vec2(p.x*5., p.y*5.-t*2.6))*.35;
            float w = mix(.62,.05,pow(p.y,.8)) ;
            float x = p.x + (n-.5)*.75*p.y;
            float b = smoothstep(w, w*.15, abs(x)) * smoothstep(0.,.1,p.y) * smoothstep(1.,.35,p.y+(n-.5)*.7);
            a = b*1.5; c = mix(vCol, vec3(1.,.82,.5)*max(vCol.r,1.), b*b*.75*(1.-p.y));
          } else { a = pow(max(0.,1.-abs(vUv.y)),2.)*pow(max(0.,1.-abs(vUv.x)),.8); }
          gl_FragColor = vec4(c*a*vFade, 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }
  begin(t: number): void {
    this.n = 0;
    this.time.value = t;
  }
  add(kind: Kind, x: number, y: number, z: number, w: number, h: number, c: THREE.Color, k = 1, seed = 0, rot = 0): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.setXYZ(i, x, y, z);
    this.size.setXY(i, w, h);
    this.col.setXYZ(i, c.r * k, c.g * k, c.b * k);
    this.meta.setXYZ(i, kind, seed, rot);
  }
  end(): void {
    this.geo.instanceCount = this.n;
    for (const a of [this.pos, this.size, this.col, this.meta]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

type P = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; g: number; drag: number; c: THREE.Color; k: number; kind: Kind };
/** 使い捨ての粒。火花、灰、砂ぼこり */
export class Particles {
  private readonly ps: P[] = [];
  burst(n: number, at: THREE.Vector3, o: { speed: number; up?: number; size: number; life: number; color: THREE.Color; k?: number; g?: number; drag?: number; spread?: number; drift?: THREE.Vector3; kind?: Kind }): void {
    for (let i = 0; i < n && this.ps.length < 700; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, r = Math.sqrt(1 - u * u), v = o.speed * (0.3 + Math.random() * 0.9), sp = o.spread ?? 0.2;
      const life = o.life * (0.5 + Math.random() * 0.8);
      this.ps.push({
        x: at.x + (Math.random() - 0.5) * sp, y: at.y + (Math.random() - 0.5) * sp, z: at.z + (Math.random() - 0.5) * sp,
        vx: r * Math.cos(a) * v + (o.drift?.x ?? 0), vy: u * v + (o.up ?? 0), vz: r * Math.sin(a) * v + (o.drift?.z ?? 0),
        life, max: life, size: o.size * (0.5 + Math.random()), g: o.g ?? 0, drag: o.drag ?? 1.5, c: o.color, k: o.k ?? 1, kind: o.kind ?? KIND.dot,
      });
    }
  }
  update(dt: number, out: Sprites): void {
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.ps[i] = this.ps[this.ps.length - 1]!;
        this.ps.pop();
        continue;
      }
      const f = Math.exp(-p.drag * dt);
      p.vx *= f; p.vz *= f; p.vy = p.vy * f + p.g * dt;
      p.x += p.vx * dt; p.y = Math.max(0.03, p.y + p.vy * dt); p.z += p.vz * dt;
      const q = p.life / p.max;
      out.add(p.kind, p.x, p.y, p.z, p.size * (0.4 + 0.6 * q), p.size * (0.4 + 0.6 * q), p.c, p.k * q);
    }
  }
  clear(): void { this.ps.length = 0; }
}
