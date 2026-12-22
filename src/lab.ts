// 開発用の撮影台。自動走者で狙った場面まで進めて1枚描く。製品には含めない。
import { Beast, Humanoid, strikePose } from './render/figures.ts';
import { Stage } from './render/stage.ts';
import type { Shot } from './render/stage.ts';
import { TICK } from './sim/config.ts';
import { makeRng } from './sim/rng.ts';
import { Run } from './sim/run.ts';
import { PERFECT, Pilot } from '../tests/bot.ts';

type Req = { area: number; seed?: number; until: string; plus?: number; shot?: Shot; idle?: boolean; tutorial?: boolean; lineup?: string; eye?: [number, number, number, number, number, number]; ry?: number; gear?: 'heavy' | 'light'; beside?: [number, number, number] };
const stage = new Stage(document.querySelector('canvas')!, 'high');
stage.fade = 0;
stage.resize(innerWidth, innerHeight, 1);

function go(q: Req): string {
  const cond = new Function('r', `return (${q.until})`) as (r: Run) => boolean;
  const seed = q.seed ?? 5;
  const fresh = (): { run: Run; step: () => void } => {
    const run = new Run({ area: q.area, cycle: 0, seed, stats: { vigor: 9, endurance: 5, strength: 0, faith: 0 }, stain: null, tutorial: q.tutorial ?? false });
    const pilot = new Pilot({ ...PERFECT, rnd: makeRng(seed) });
    return { run, step: () => { if (!q.idle) pilot.drive(run); run.tick(); } };
  };
  // 1周目で狙った瞬間を探し、2周目はその手前3秒から実際に描いて、カメラや布の動きをなじませる
  const scout = fresh();
  let hit = 0;
  while (!cond(scout.run) && hit < 300 / TICK && !(scout.run.dead && !q.until.includes('dead'))) { scout.step(); scout.run.events = []; hit++; }
  hit += Math.round(((q.plus ?? 0) * scout.run.beatSec) / TICK);
  const { run, step } = fresh();
  stage.gear = q.gear ?? 'heavy';
  stage.shot = q.shot ?? 'run';
  stage.load(run);
  for (let i = 0; i < hit; i++) {
    step();
    for (const e of run.events) if (i > hit - 3 / TICK || ['gate', 'dead'].includes(e.t)) stage.handle(e);
    run.events = [];
    if (i > hit - 3 / TICK && i % 2 === 0) stage.render(1 / 60);
  }
  for (let i = 0; i < 20 && q.shot; i++) stage.render(1 / 60);
  if (q.lineup) {
    const mk = { hero: () => new Humanoid('pilgrim'), thrall: () => new Humanoid('thrall'), knight: () => new Humanoid('knight'), giant: () => new Humanoid('giant'), king: () => new Humanoid('king'), hound: () => new Beast('hound'), moon: () => new Beast('moon'), pursuer: () => new Beast('pursuer') };
    const names = q.lineup.split(',') as (keyof typeof mk)[];
    const figs = names.map((n, i) => ({ fig: mk[n](), x: (i - (names.length - 1) / 2) * 2.4, z: -3.5, ry: Math.PI + (q.ry ?? 0.35) }));
    for (const f of figs) if (f.fig instanceof Humanoid) { f.fig.set(strikePose('high', 9, 2, 0)); f.fig.drape(1, 0.15); } else f.fig.gallop(0.8, 0.5);
    stage.lineup(figs);
    stage.hero.root.visible = false;
  }
  if (q.beside) { const p = stage.hero.root.position, [a, b, c] = q.beside; stage.eye = { from: [p.x + a, b, p.z + c], to: [p.x, 0.95, p.z] }; }
  if (q.eye) { const [a, b, c, d, e, f] = q.eye; stage.eye = { from: [a, b, c], to: [d, e, f] }; }
  stage.render(1 / 60);
  return `s=${run.s.toFixed(1)} beat=${run.beat.toFixed(2)} hp=${run.hp}`;
}
Object.assign(window, { lab: { stage, go } });
