import { AREA_COUNT, OPEN_AREAS } from './config.ts';
import { GRACE_MAX } from './run.ts';
import type { Stain } from './run.ts';
import { STAT_CAP, STAT_IDS } from './stats.ts';
import type { Stats } from './stats.ts';

export type Save = {
  v: 1;
  ash: number; // 灯に預けた、使える遺灰
  stats: Stats;
  unlocked: number; // 発てる灯の数 - 1
  cycle: number;
  stain: Stain | null;
  deaths: number;
  grace: number; // 今の区域で続けて倒れた数
  shortcut: boolean; // 今の区域で霧の門まで着いたことがある
  best: number;
  bestDistance: number;
  taught: boolean;
  volume: number;
  reduce: boolean; // 揺れと明滅を抑える
  cue: boolean; // 避け方の合図を画面に出す
};
const KEY = 'knell.save.v1';

export function freshSave(): Save {
  return {
    v: 1, ash: 0, stats: { vigor: 0, endurance: 0, strength: 0, faith: 0 }, unlocked: 0, cycle: 0,
    stain: null, deaths: 0, grace: 0, shortcut: false, best: 0, bestDistance: 0, taught: false, volume: 0.8, reduce: false, cue: true,
  };
}

/** 保存データは外から来る値として扱い、項目ごとに確かめる。壊れた項目だけ初期値に戻す。 */
export function parseSave(raw: string | null): Save {
  const out = freshSave();
  if (!raw) return out;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch (e) {
    console.warn('保存データを読めないため、初めから始めます', e);
    return out;
  }
  if (typeof o !== 'object' || o === null) return out;
  const d = o as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number, def: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def;
  const int = (v: unknown, lo: number, hi: number, def: number): number => Math.floor(num(v, lo, hi, def));
  out.ash = int(d.ash, 0, 1e9, 0);
  const st = (typeof d.stats === 'object' && d.stats !== null ? d.stats : {}) as Record<string, unknown>;
  for (const k of STAT_IDS) out.stats[k] = int(st[k], 0, STAT_CAP, 0);
  out.unlocked = int(d.unlocked, 0, OPEN_AREAS - 1, 0);
  out.cycle = int(d.cycle, 0, 99, 0);
  if (typeof d.stain === 'object' && d.stain !== null) {
    const t = d.stain as Record<string, unknown>;
    const ash = int(t.ash, 0, 1e9, 0);
    if (ash > 0) out.stain = { area: int(t.area, 0, AREA_COUNT - 1, 0), s: num(t.s, 20, 1e5, 20), ash };
  }
  out.deaths = int(d.deaths, 0, 1e9, 0);
  out.grace = int(d.grace, 0, GRACE_MAX, 0);
  out.shortcut = d.shortcut === true;
  out.best = int(d.best, 0, 1e12, 0);
  out.bestDistance = int(d.bestDistance, 0, 1e9, 0);
  out.taught = d.taught === true;
  out.volume = num(d.volume, 0, 1, 0.8);
  out.reduce = d.reduce === true;
  out.cue = d.cue !== false;
  return out;
}

export function loadSave(): Save {
  try {
    return parseSave(localStorage.getItem(KEY));
  } catch (e) {
    console.warn('保存領域を使えないため、この場かぎりで遊びます', e);
    return freshSave();
  }
}
export function storeSave(s: Save): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch (e) {
    console.warn('保存に失敗しました', e);
    return false;
  }
}
