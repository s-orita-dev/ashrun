import { BEAT_M, TICK } from '../src/sim/config.ts';
import { cuesAhead } from '../src/sim/cue.ts';
import { Run } from '../src/sim/run.ts';
import type { GameEvent, RunOptions, Verb } from '../src/sim/run.ts';

export type Skill = { jitter: number; miss: number; rnd: () => number };
export const PERFECT: Skill = { jitter: 0, miss: 0, rnd: () => 0.5 };

/** 画面に見えている情報だけを使い、押すべき拍で押す走者。道が通れることの証明と撮影に使う。 */
export class Pilot {
  private readonly done = new Set<object>();
  private plan: { s: number; act: () => void }[] = [];
  private readonly skill: Skill;
  constructor(skill: Skill) { this.skill = skill; }
  /** 次の区域に入り、距離が 0 に戻ったとき */
  reset(): void { this.plan = []; }

  drive(run: Run): void {
    const { skill, done, plan } = this;
    const verb = (v: Verb) => () => run.input(v);
    const see = run.s + BEAT_M * 2.4;
    for (const t of run.level.turns) if (!done.has(t) && t.s < see) {
      done.add(t);
      plan.push({ s: t.s - BEAT_M * 0.5, act: verb(t.dir === -1 ? 'left' : 'right') });
    }
    const f = run.level.fork;
    if (f && !done.has(f) && f.s < see) {
      done.add(f);
      plan.push({ s: f.s - BEAT_M * 0.5, act: verb(skill.rnd() < 0.5 ? 'left' : 'right') });
    }
    for (const c of cuesAhead(run, 2.4)) if (!done.has(c.key)) {
      done.add(c.key);
      if (skill.rnd() < skill.miss) continue;
      const off = (skill.rnd() + skill.rnd() - 1) * skill.jitter * run.level.speed;
      plan.push({ s: c.beat * BEAT_M + off, act: () => this.follow(run, c.key) });
    }
    plan.sort((p, q) => p.s - q.s);
    while (plan.length && plan[0]!.s <= run.s) plan.shift()!.act();
  }
  /** 押す瞬間に出ている合図のとおりに動く。二列離れていれば二度押す */
  private follow(run: Run, key: object): void {
    for (let i = 0; i < 2; i++) {
      const v = cuesAhead(run, 2.4).find((c) => c.key === key)?.verb;
      if (!v) return;
      run.input(v);
      if (v === 'jump' || v === 'roll') return;
    }
  }
}

export function play(o: RunOptions, skill: Skill, maxSec = 900): { run: Run; log: GameEvent[]; hurt: string[] } {
  const run = new Run(o);
  const pilot = new Pilot(skill);
  const log: GameEvent[] = [];
  let finished = false;
  for (let i = 0; i < maxSec / TICK && !run.dead && !finished; i++) {
    pilot.drive(run);
    run.tick();
    const events = run.events;
    run.events = [];
    for (const e of events) {
      log.push(e);
      if (e.t !== 'areaClear') continue;
      if (run.area === 2) finished = true;
      else {
        run.nextArea();
        pilot.reset();
      }
    }
  }
  return { run, log, hurt: log.flatMap((e) => (e.t === 'hurt' ? [e.cause] : e.t === 'dead' ? [`死:${e.cause}`] : [])) };
}
