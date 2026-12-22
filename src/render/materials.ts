import * as THREE from 'three';
import { makeRng } from '../sim/rng.ts';

/** R=色むら G=高さ B=粗さ A未使用。継ぎ目なく並ぶ石肌を作る */
function makeDetail(size: number, cracks: boolean): { detail: THREE.DataTexture; slope: THREE.DataTexture } {
  const r = makeRng(77);
  const layer = (cells: number): ((x: number, y: number) => number) => {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = r();
    return (u, v) => {
      const x = u * cells, y = v * cells;
      const xi = Math.floor(x), yi = Math.floor(y);
      const fx = x - xi, fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const at = (a: number, b: number): number => g[(b % cells) * cells + (a % cells)]!;
      const p = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx;
      const q = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
      return p + (q - p) * sy;
    };
  };
  const oct = [4, 8, 16, 32, 64, 128].map(layer);
  const warp = layer(6);
  const CELL = 7;
  const seeds = Array.from({ length: CELL * CELL }, () => [r(), r()] as const);
  const data = new Uint8Array(size * size * 4);
  const high = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    let n = 0, amp = 0.5;
    for (const f of oct) { n += f(u, v) * amp; amp *= 0.55; }
    n /= 1.08;
    // ひび: 最も近い二つの核までの距離の差が小さい所
    const cu = (u + (warp(u, v) - 0.5) * 0.06 + 1) % 1 * CELL, cv = (v + (warp(v, u) - 0.5) * 0.06 + 1) % 1 * CELL;
    let d1 = 9, d2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = Math.floor(cu) + i, gy = Math.floor(cv) + j;
      const s = seeds[((gy + CELL) % CELL) * CELL + ((gx + CELL) % CELL)]!;
      const d = Math.hypot(gx + s[0] - cu, gy + s[1] - cv);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    const crack = !cracks ? 0 : Math.max(0, 1 - (d2 - d1) * 22) * (oct[1]!(u, v) > 0.48 ? 1 : 0);
    const pit = Math.max(0, oct[4]!(u, v) - 0.72) * (cracks ? 2 : 0.9);
    const o = (y * size + x) * 4;
    data[o] = 255 * Math.min(1, Math.max(0, n * 1.25 - crack * 0.45 - pit * 0.3));
    data[o + 1] = 255 * Math.min(1, Math.max(0, n - crack * 0.6 - pit * 0.6));
    data[o + 2] = 255 * oct[2]!(v, u);
    data[o + 3] = 255;
    high[y * size + x] = n - crack * 0.6 - pit * 0.6;
  }
  // 高さの傾きを別の一枚に持つ。画面上の差分で求めるより、近くで見ても荒れない
  const slope = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const h = (a: number, b: number): number => high[((b + size) % size) * size + ((a + size) % size)]!;
    const k = size / 512, dx = (h(x + 1, y) - h(x - 1, y)) * k, dy = (h(x, y + 1) - h(x, y - 1)) * k;
    slope.set([Math.max(0, Math.min(255, 127.5 + dx * 640)), Math.max(0, Math.min(255, 127.5 + dy * 640)), 0, 255], (y * size + x) * 4);
  }
  return { detail: tile(data, size), slope: tile(slope, size) };
}
function tile(data: Uint8Array, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
/** 石にはひびがあり、人や獣の体にはない */
const sets: { stone?: ReturnType<typeof makeDetail>; body?: ReturnType<typeof makeDetail> } = {};
/** 動く物の縁に入る逆光の色。区域ごとに変える */
export const RIM = { value: new THREE.Color(0.5, 0.5, 0.5) };

/** 体の材質。汚れ方、擦れ方、目の細かい模様が変わる */
export type Kind = 'steel' | 'mail' | 'cloth' | 'leather' | 'skin' | 'fur';
type StoneOpt = {
  kind?: Kind;
  color: THREE.ColorRepresentation; rough: number; metal?: number; scale?: number; bump?: number; contrast?: number;
  wet?: number; local?: boolean; moss?: number; emissive?: THREE.ColorRepresentation; glow?: number; side?: THREE.Side;
};

// cav=くぼみ wr=角の擦れ。どちらも彫ったときに焼き込んだ値
const BODY: Record<Kind, { color: string; rough: string; metal?: string; bump: string }> = {
  steel: {
    color: `grime = smoothstep(.2,.75, cav*.95 + (td.g-.5)*1.5 + (tb.g-.5)*.8);
        vec3 sq = vec3(vTP.x+vTP.y*.7, vTP.y-vTP.x*.7, vTP.z);
        float scr = smoothstep(.74,.86, tri(sq*vec3(.8,17.,.8),tn).r)*smoothstep(.5,.62,tb.r) + smoothstep(.76,.88, tri(vec3(vTP.x-vTP.y*.25,vTP.y+vTP.x*.25,vTP.z)*vec3(.6,21.,.7)+.4,tn).r)*smoothstep(.5,.4,tb.r);
        diffuseColor.rgb *= .72 + td.r*.55;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.115,.058,.03)*(.4+td.r*1.2), grime*.88);
        diffuseColor.rgb += (wr*.5 + scr*.075*(1.-grime)) * vec3(.62,.6,.56);`,
    rough: 'roughnessFactor = clamp(uRough + (td.b-.5)*.42 + grime*.45 - wr*.16, .16, 1.);',
    metal: 'metalnessFactor *= 1.-grime*.85;',
    bump: 'slopes(vTP*.55, tn)*.34 + slopes(vTP*3.1, tn)*(.16+grime*.5)',
  },
  mail: {
    color: `vec3 an = abs(tn); vec2 rp = (an.x>an.y&&an.x>an.z ? vTP.zy : an.y>an.z ? vTP.xz : vTP.xy)/.0135;
        rp.x += step(1., mod(rp.y,2.))*.5; vec2 rc = fract(rp)-.5; float rd = abs(length(rc*vec2(1.,.92))-.36);
        float far = smoothstep(.35,1.1, length(fwidth(vTP))/.0135);
        ringK = mix(smoothstep(.2,.06,rd), .5, far); ringD = rc*(1.-far);
        grime = smoothstep(.3,.9, cav + (tb.g-.5)*1.2);
        diffuseColor.rgb *= mix(.1, 1.15, ringK)*(.7+td.r*.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09,.05,.03), grime*.6);`,
    rough: 'roughnessFactor = clamp(uRough + (1.-ringK)*.4 + grime*.3, .2, 1.);', metal: 'metalnessFactor *= mix(.2,1.,ringK)*(1.-grime*.6);',
    bump: 'vec3(ringD.x, ringD.y, ringD.x)*1.3*ringK',
  },
  cloth: {
    color: `float wd = length(fwidth(vTP)); vec3 th = vTP*760.; vec3 wb = pow(abs(tn),vec3(4.)); wb /= wb.x+wb.y+wb.z;
        float weave = (sin(th.z)*sin(th.y))*wb.x + (sin(th.x)*sin(th.z))*wb.y + (sin(th.x)*sin(th.y))*wb.z;
        float wk = 1.-smoothstep(.0016,.0042,wd);
        float nap = tri(vTP*vec3(9.,5.,9.),tn).r;
        diffuseColor.rgb *= (.55+nap*.62+td.r*.32)*(1.+weave*.34*wk);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.55,.45,.36), smoothstep(.5,.75,tb.g)*.6);
        diffuseColor.rgb += diffuseColor.rgb*wr*1.1 + vec3(.05,.045,.035)*smoothstep(.62,.8,td.g)*(1.-cav);`,
    rough: 'roughnessFactor = 1.;',
    bump: 'slopes(vTP*6.5, tn)*.4 + slopes(vTP*1.7, tn)*.26 + vec3(cos(th.x),cos(th.y),cos(th.z))*wk*.22',
  },
  leather: {
    color: `diffuseColor.rgb *= .5+td.r*.95;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*.28, smoothstep(.15,.7,cav));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.36,.22,.12), clamp(wr*.9+smoothstep(.66,.82,tri(vTP*vec3(4.,11.,4.),tn).r)*.35,0.,.8));`,
    rough: 'roughnessFactor = clamp(.62 + (td.b-.5)*.4 + cav*.2 - wr*.12, .3, 1.);',
    bump: 'slopes(vTP*7., tn)*.55 + slopes(vTP*2.3, tn)*.3',
  },
  skin: {
    color: `float ve = 1.-abs(tri(vTP*1.15+.3,tn).g*2.-1.); ve = smoothstep(.955,1.,ve)*smoothstep(.45,.6,tb.r);
        diffuseColor.rgb *= .68+td.r*.55;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.95,.52,.44), smoothstep(.46,.68,tb.g)*.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.42,.46,.55), ve*.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.055,.028,.02), smoothstep(.22,.95,cav+(td.g-.5)*.5)*.82);
        float pore = tri(vTP*13.,tn).g; diffuseColor.rgb *= .72 + pore*.56;
        float cr = 1.-abs(tri(vTP*vec3(3.4,8.,3.4)+.6,tn).g*2.-1.); diffuseColor.rgb *= 1.-smoothstep(.9,1.,cr)*.42;
        diffuseColor.rgb += wr*vec3(.1,.085,.06);`,
    rough: 'roughnessFactor = clamp(.58 + (td.b-.5)*.5 + cav*.2, .28, 1.);',
    bump: 'slopes(vTP*5.5, tn)*.62 + slopes(vTP*1.9, tn)*.4 + slopes(vTP*vec3(9.,21.,9.), tn)*.34',
  },
  fur: {
    color: `float st = tri(vec3(vTP.x*7.,vTP.y*7.,vTP.z*1.3),tn).g; float bare = smoothstep(.6,.7, tri(vTP*1.05+.21,tn).r + (st-.5)*.16);
        diffuseColor.rgb *= .22+st*1.4; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.15,.082,.066)*(.55+tri(vTP*6.,tn).g*.9), bare*.75);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*.3, cav);`,
    rough: 'roughnessFactor = mix(.92,.55,bare);', bump: 'slopes(vec3(vTP.x*7.,vTP.y*7.,vTP.z*1.3), tn)*vec3(1.,1.,.2)*.9 + slopes(vec3(vTP.x*19.,vTP.y*19.,vTP.z*3.), tn)*vec3(1.,1.,.2)*.5',
  },
};

/** UV を使わず三方向から石肌を貼る標準材質。local は動く物用で、柄が体に付いて動く */
export function surface(o: StoneOpt): THREE.MeshStandardMaterial {
  const maps = o.local ? (sets.body ??= makeDetail(256, false)) : (sets.stone ??= makeDetail(512, true));
  const m = new THREE.MeshStandardMaterial({
    color: o.color, roughness: o.rough, metalness: o.metal ?? 0, vertexColors: true,
    emissive: o.emissive ?? 0, emissiveIntensity: o.glow ?? 0, side: o.side ?? THREE.FrontSide,
  });
  const u = {
    uDetail: { value: maps.detail }, uSlope: { value: maps.slope }, uMoss: { value: o.moss ?? 0 }, uScale: { value: o.scale ?? 0.35 }, uBump: { value: o.bump ?? 0.05 },
    uContrast: { value: o.contrast ?? 0.75 }, uWet: { value: o.wet ?? 0 }, uDissolve: { value: 0 }, uRim: RIM,
  };
  const body = o.local ? BODY[o.kind ?? (o.metal ? 'steel' : 'leather')] : null;
  if (body) Object.assign(u, { uRough: { value: o.rough } });
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTP; varying vec3 vTN; attribute vec2 bake; varying vec2 vBake;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBake = bake;
        ${o.local ? 'vTP = position; vTN = normal;' : 'vTP = (modelMatrix * vec4(position,1.)).xyz; vTN = mat3(modelMatrix) * normal;'}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTP; varying vec3 vTN; varying vec2 vBake; ${body ? 'uniform float uRough; float grime = 0., ringK = 1., cav, wr; vec2 ringD = vec2(0.);' : ''}
        uniform sampler2D uDetail, uSlope; uniform float uScale, uBump, uContrast, uWet, uDissolve, uMoss; ${o.local ? 'uniform mat3 normalMatrix;' : ''} uniform vec3 uRim;
        vec4 tri(vec3 p, vec3 n){ vec3 b = pow(abs(n), vec3(4.)); b /= (b.x+b.y+b.z);
          return texture2D(uDetail,p.zy)*b.x + texture2D(uDetail,p.xz)*b.y + texture2D(uDetail,p.xy)*b.z; }
        vec3 slopes(vec3 p, vec3 n){ vec3 b = pow(abs(n), vec3(4.)); b /= (b.x+b.y+b.z);
          vec2 x = texture2D(uSlope,p.zy).rg*2.-1., y = texture2D(uSlope,p.xz).rg*2.-1., z = texture2D(uSlope,p.xy).rg*2.-1.;
          return vec3(0.,x.y,x.x)*b.x + vec3(y.x,0.,y.y)*b.y + vec3(z.x,z.y,0.)*b.z; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tn = normalize(vTN);
        vec4 td = tri(vTP*uScale, tn);
        vec4 tb = tri(vTP*uScale*0.23+.37, tn);
        if (uDissolve > 0.) { float e = td.g*.6+tb.g*.4; if (e < uDissolve*.95) discard; }
        ${body ? `cav = vBake.x; wr = vBake.y; ${body.color}` : `float shade = mix(1., td.r*1.5*(.55+tb.r), uContrast);
        diffuseColor.rgb *= shade;
        // 上を向いた面の苔、壁を伝う雨だれ、地面ぎわの湿り
        float up = smoothstep(.35,.85, tn.y + (td.g-.5)*.7);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105,.12,.06)*(.5+td.r*1.3), up*smoothstep(.42,.62,tb.g)*uMoss);
        float run = texture2D(uDetail, vec2((vTP.x+vTP.z)*.45, vTP.y*.035)).r;
        diffuseColor.rgb *= mix(1., .5+run*.85, (1.-abs(tn.y))*.7);
        diffuseColor.rgb *= mix(.55, 1., smoothstep(-.1,.75, vTP.y + td.r*.35 + step(.9,tn.y)*2.));`}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float puddle = uWet * smoothstep(.5,.62, tb.b) * smoothstep(.8,1.,tn.y);
        ${body ? body.rough : 'roughnessFactor = clamp(mix(roughnessFactor + (td.b-.5)*.35, .08, puddle), .05, 1.);'}
        diffuseColor.rgb *= 1. - puddle*.55;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${body?.metal ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 rimN;
        { rimN = normal; float fade = (1.-puddle) * uBump * 13.;
          vec3 sl = ${body ? body.bump : 'slopes(vTP*uScale, tn)*fade + slopes(vTP*uScale*3.7+.19, tn)*fade*.6/(1.+vViewPosition.z*.12)'};
          sl -= tn*dot(sl,tn);
          normal = normalize(${o.local ? 'normalMatrix' : 'mat3(viewMatrix)'} * normalize(tn - sl)) * faceDirection; }`)
      // 水たまりに映る月や灯が強すぎると、にじみが画面を覆う。照り返しだけに上限を設ける
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${body ? '' : 'reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(.85));'}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${o.local ? `totalEmissiveRadiance += uRim * ${o.kind === 'cloth' ? '.3' : '1.'} * pow(1.-clamp(dot(rimN, normalize(vViewPosition)),0.,1.), 2.6) * (.35+.65*smoothstep(-.2,.9,tn.y));` : ''}
        if (uDissolve > 0.) { float e = td.g*.6+tb.g*.4; totalEmissiveRadiance += vec3(3.,1.1,.35)*smoothstep(.1,.0,e-uDissolve*.95); }`);
  };
  m.customProgramCacheKey = () => (o.local ? `surface-${o.kind ?? (o.metal ? 'steel' : 'leather')}` : 'surface-world');
  return m;
}
export const setDissolve = (m: THREE.Material, v: number): void => {
  (m.userData.u as { uDissolve: { value: number } }).uDissolve.value = v;
};
export const glow = (color: THREE.ColorRepresentation, k: number): THREE.MeshBasicMaterial => {
  const m = new THREE.MeshBasicMaterial({ color });
  m.color.multiplyScalar(k); // 1 を超えた分がにじみ(ブルーム)になる
  return m;
};

let dot: THREE.Texture | null = null;
/** 柔らかい丸。霧、火の粉、光のにじみに使う */
export function softDot(): THREE.Texture {
  if (dot) return dot;
  const n = 64;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.min(1, Math.hypot(x - 31.5, y - 31.5) / 31.5);
    const v = 255 * (1 - r) ** 2 * (1 + 2 * r);
    d.set([v, v, v, v], (y * n + x) * 4);
  }
  dot = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  dot.magFilter = dot.minFilter = THREE.LinearFilter;
  dot.needsUpdate = true;
  return dot;
}
