// 時間のかかる計算の一覧。画面にも音の装置にも触れないので、裏方(ワーカー)でも本体でも同じように動く。
import * as THREE from 'three';
import { synth } from '../audio/samples.ts';
import { makeSide } from '../render/areas.ts';
import { beastBody, bodyPart } from '../render/bodies.ts';
import { DETAIL } from '../render/sculpt.ts';

export const WORK = { bodyPart, beastBody, makeSide, synth } as const;
export type Task = { [K in keyof typeof WORK]: { job: K; args: Parameters<(typeof WORK)[K]> } }[keyof typeof WORK];
export type Order = Task & { id: number; detail: number };
export type Reply = { id: number; out: unknown };
export function perform(o: Task, detail: number): unknown {
  DETAIL.k = detail;
  return (WORK[o.job] as (...a: unknown[]) => unknown)(...o.args);
}

// ---- 形は、そのままでは裏方と受け渡しできないので、数の並びにほどく ----
type Packed = { $geo: { name: string; array: THREE.TypedArray; size: number; norm: boolean }[]; index: THREE.TypedArray | null };
export function pack(v: unknown, move: Transferable[]): unknown {
  if (v instanceof THREE.BufferGeometry) {
    const list = Object.entries(v.attributes as Record<string, THREE.BufferAttribute>).map(([name, a]) => ({ name, array: a.array as THREE.TypedArray, size: a.itemSize, norm: a.normalized }));
    const index = (v.index?.array ?? null) as THREE.TypedArray | null;
    for (const a of [...list.map((x) => x.array), ...(index ? [index] : [])]) move.push(a.buffer as ArrayBuffer);
    return { $geo: list, index } satisfies Packed;
  }
  if (ArrayBuffer.isView(v)) { if (!move.includes(v.buffer as ArrayBuffer)) move.push(v.buffer as ArrayBuffer); return v; }
  if (Array.isArray(v)) return v.map((x) => pack(x, move));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x, move)]));
  return v;
}
export function unpack(v: unknown): unknown {
  if (typeof v !== 'object' || v === null || ArrayBuffer.isView(v)) return v;
  if (Array.isArray(v)) return v.map(unpack);
  if ('$geo' in v) {
    const p = v as Packed, g = new THREE.BufferGeometry();
    for (const a of p.$geo) g.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.size, a.norm));
    if (p.index) g.setIndex(new THREE.BufferAttribute(p.index, 1));
    g.computeBoundingSphere();
    return g;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
}
