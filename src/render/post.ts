import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Mood } from './areas.ts';

/** にじみ、光の筋、色調、周辺減光、粒子。すべての画はここを通って仕上がる */
export class Post {
  readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly final: ShaderPass;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples: number) {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.5, 0.75, 1.0);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null }, uTime: { value: 0 }, uSun: { value: new THREE.Vector3() }, uLift: { value: new THREE.Color() }, uGain: { value: new THREE.Color() },
        uSat: { value: 1 }, uHurt: { value: 0 }, uLow: { value: 0 }, uFade: { value: 0 }, uDead: { value: 0 }, uFlash: { value: 0 }, uAspect: { value: 1 }, uExposure: { value: 1 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec3 uSun,uLift,uGain; uniform float uTime,uSat,uHurt,uLow,uFade,uDead,uFlash,uAspect,uExposure;
        float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
        void main(){
          vec2 c = vUv-.5; float r2 = dot(c,c);
          float ca = .0016 + uHurt*.012 + uFlash*.004;
          vec3 col = vec3(texture2D(tDiffuse,vUv-c*ca*2.).r, texture2D(tDiffuse,vUv).g, texture2D(tDiffuse,vUv+c*ca*2.).b);
          if (uSun.z > 0.) { // 光源へ向かって明るい所だけを引き伸ばす
            vec2 d = (uSun.xy-vUv)/22.; vec2 p = vUv + d*h(vUv*vec2(531.,297.)); vec3 g = vec3(0.);
            for (int i=0;i<22;i++){ vec2 q = (p-uSun.xy)*vec2(uAspect,1.); float near = smoothstep(.42,.05,length(q)); if(near>0.){ vec3 s = min(texture2D(tDiffuse,p).rgb, vec3(1.6)); g += max(s-.5,0.)*near; } p+=d; }
            col += min(g*.045, vec3(.42))*uSun.z;
          }
          col = aces(col*uExposure*uGain);
          col = col + uLift*(1.-col);
          float l = dot(col,vec3(.299,.587,.114));
          col = mix(vec3(l), col, uSat*(1.-uDead*.85)*(1.-uLow*.35));
          col = mix(col, col*col*(3.-2.*col), .35);
          float edge = smoothstep(.12,.62,r2*1.15);
          col *= 1.-edge*.72;
          float beat = .75+.25*sin(uTime*7.);
          col = mix(col, vec3(.42,.015,.01), edge*(uHurt*.9+uLow*.42*beat));
          col += vec3(1.,.95,.85)*uFlash*.22;
          col += (h(vUv*vec2(913.,711.)+fract(uTime*3.17))-.5)*.035;
          gl_FragColor = vec4(pow(max(col,0.),vec3(1./1.12))*(1.-uFade), 1.);
        }`,
    });
    this.composer.addPass(this.final);
  }
  private u(k: string): THREE.IUniform { return this.final.uniforms[k]!; }
  mood(m: Mood): void {
    (this.u('uLift').value as THREE.Color).set(m.grade.lift);
    (this.u('uGain').value as THREE.Color).set(m.grade.gain);
    this.u('uSat').value = m.grade.sat;
  }
  set(v: { time: number; hurt: number; low: number; fade: number; dead: number; flash: number; sun: THREE.Vector3; exposure: number }): void {
    this.u('uTime').value = v.time % 100;
    this.u('uHurt').value = v.hurt;
    this.u('uLow').value = v.low;
    this.u('uFade').value = v.fade;
    this.u('uDead').value = v.dead;
    this.u('uFlash').value = v.flash;
    this.u('uExposure').value = v.exposure;
    (this.u('uSun').value as THREE.Vector3).copy(v.sun);
  }
  resize(w: number, h: number, ratio: number): void {
    this.u('uAspect').value = w / h;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
  }
}
