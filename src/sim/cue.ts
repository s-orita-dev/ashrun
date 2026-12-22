// これから避けるものと、押すべき拍。楽団の山、画面の合図、自動で走る検証役が、同じこの答えを見る。
import { BEAT_M, CONTACT_LAG } from './config.ts';
import { LANES } from './level.ts';
import type { Hazard, Lane } from './level.ts';
import type { Run, Verb } from './run.ts';

export type Cue = {
  key: object;
  beat: number; // 押すべき拍
  from: 'trap' | 'foe' | 'boss';
  /** 正解の操作。null はそのままの列で走ればよいか、狙いがまだ定まっていない */
  verb: Verb | null;
  need: 'jump' | 'roll' | 'side';
  /** 空いている列。跳ぶ・伏せるなら全部 */
  open: readonly Lane[];
};

/** いちばん近い空いた列へ向かう操作 */
export function toward(lane: Lane, open: readonly Lane[]): Verb | null {
  if (!open.length || open.includes(lane)) return null;
  const to = [...open].sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane) || Math.abs(a) - Math.abs(b))[0]!;
  return to < lane ? 'left' : 'right';
}
function trap(h: Hazard): { at: number; need: Cue['need']; open: readonly Lane[] } {
  if (h.kind === 'low') return { at: h.s - 0.6 * BEAT_M, need: 'jump', open: LANES };
  if (h.kind === 'high') return { at: h.s - CONTACT_LAG * BEAT_M, need: 'roll', open: LANES };
  if (h.kind === 'pit' && h.lanes.length === LANES.length) return { at: h.s - 0.27 * BEAT_M, need: 'jump', open: LANES };
  return { at: h.s - CONTACT_LAG * BEAT_M, need: 'side', open: LANES.filter((l) => !h.lanes.includes(l)) };
}
const NEED = { high: 'roll', low: 'jump', slam: 'side' } as const;

/** beat から ahead 拍先までの、避けるべきものを押す順に */
export function cuesAhead(run: Run, ahead: number): Cue[] {
  const out: Cue[] = [], to = run.beat + ahead, lane = run.lane;
  const put = (key: object, beat: number, from: Cue['from'], need: Cue['need'], open: readonly Lane[]): void => {
    if (beat > to) return;
    out.push({ key, beat, from, need, open, verb: need === 'side' ? toward(lane, open) : need });
  };
  for (const h of run.level.hazards) if (h.s > run.s && h.s < (to + 1) * BEAT_M) {
    const t = trap(h);
    put(h, t.at / BEAT_M, 'trap', t.need, t.open);
  }
  for (const f of run.foes) if (f.state === 'waiting' && f.spec.s < (to + 1) * BEAT_M) {
    const need = NEED[f.spec.strike];
    put(f, f.spec.s / BEAT_M - CONTACT_LAG, 'foe', need, need === 'side' && f.locked ? LANES.filter((l) => l !== f.lane) : need === 'side' ? [] : LANES);
  }
  for (const a of run.boss?.queue ?? []) {
    const need = NEED[a.strike];
    put(a, a.contactAt - CONTACT_LAG, 'boss', need, need === 'side' ? (a.lanes ? LANES.filter((l) => !a.lanes!.includes(l)) : []) : LANES);
  }
  return out.sort((p, q) => p.beat - q.beat);
}
