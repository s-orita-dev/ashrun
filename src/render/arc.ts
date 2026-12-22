// 刃の通り道。構えのあいだは「どの高さを通るか」を薄い帯で予告し、振ると同じ帯を刃の跡が走る。
import * as THREE from 'three';
import type { Strike } from '../sim/level.ts';
import { blow } from './blows.ts';
import type { Reach } from './blows.ts';

const N = 56;
export class Arc {
  readonly mesh: THREE.Mesh;
  private readonly pos = new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3);
  private readonly u = { uU: { value: 0 }, uPre: { value: 0 }, uC: { value: new THREE.Color() }, uT: { value: 0 }, uFlat: { value: 0 }, uUp: { value: 0 } };
  constructor() {
    const g = new THREE.BufferGeometry(), v = new Float32Array(N * 4), ix: number[] = [];
    for (let i = 0; i < N; i++) {
      v.set([(i / (N - 1)) * 2, 0, (i / (N - 1)) * 2, 1], i * 4);
      if (i < N - 1) ix.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    this.pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('aV', new THREE.BufferAttribute(v, 2));
    g.setIndex(ix);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: 'attribute vec2 aV; varying vec2 v; void main(){ v=aV; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 v; uniform float uU,uPre,uT,uFlat,uUp; uniform vec3 uC;
        float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
        float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){
          float e=abs(v.y-.5)*2., q=uUp>.5?v.y:1.-v.y; // q=0 が、くぐる(または跳び越す)縁
          float rim=smoothstep(.0,.03,q)*(exp(-q*22.)*1.3+exp(-q*5.)*.3);
          float mid=smoothstep(.45,.8,v.x)*smoothstep(1.55,1.2,v.x); // 走者の近くだけを見せる
          float flow=.55+.45*sin(v.x*46.-uT*9.);
          float pre=uPre*mid*(rim+(1.-q)*(1.-q)*.12*flow)*(1.-uFlat);
          float back=uU-v.x, tail=smoothstep(0.,.09,back)*exp(-back*3.4)*step(.02,uU);
          float streak=pow(ns(vec2(v.x*7.,v.y*15.)),2.)*2.+.25;
          float cut=tail*streak*smoothstep(1.,.55,e)*smoothstep(2.,1.6,uU+.001);
          gl_FragColor=vec4(uC*pre+mix(uC,vec3(1.),.45)*cut*1.25,1.); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  hide(): void { this.mesh.visible = false; }
  show(strike: Strike, at: { x: number; f: number }, r: Reach, o: { x: number; z: number; face: number; u: number; pre: number; color: THREE.Color; t: number }): void {
    this.mesh.visible = o.pre > 0.01 || (o.u > 0 && o.u < 2);
    if (!this.mesh.visible) return;
    const slam = strike === 'slam', n = Math.hypot(at.x, at.f), sx = (at.f / n) * r.thick, sf = (-at.x / n) * r.thick;
    for (let i = 0; i < N; i++) {
      const [x, y, f] = blow(strike, (i / (N - 1)) * 2, at, r).tip;
      for (const s of [-1, 1]) this.pos.setXYZ(i * 2 + (s > 0 ? 1 : 0), x + (slam ? s * sx : 0), Math.max(0.05, y + (slam ? 0 : s * r.thick)), -(f + (slam ? s * sf : 0)));
    }
    this.pos.needsUpdate = true;
    this.mesh.position.set(o.x, 0, o.z);
    this.mesh.rotation.y = o.face;
    this.u.uU.value = o.u;
    this.u.uPre.value = o.pre;
    this.u.uC.value.copy(o.color);
    this.u.uT.value = o.t;
    this.u.uFlat.value = slam ? 1 : 0;
    this.u.uUp.value = strike === 'high' ? 1 : 0;
  }
}
