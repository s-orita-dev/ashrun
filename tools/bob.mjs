// 強敵の腰の高さを時間順に並べ、弾んで見えないかを確かめる。使い方: PORT=5199 node tools/bob.mjs
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu'] });
await Promise.all([0, 1].map(async (area) => {
  const p = await b.newPage({ viewport: { width: 200, height: 120 } });
  await p.goto(`http://localhost:${process.env.PORT ?? 5199}/lab.html`);
  await p.waitForFunction(() => window.lab, null, { timeout: 25000 });
  const rows = await p.evaluate(async (area) => {
    const { Run } = await import('/src/sim/run.ts'), { Pilot, PERFECT } = await import('/tests/bot.ts'), s = window.lab.stage;
    const run = new Run({ area, cycle: 0, seed: 5, stats: { vigor: 9, endurance: 5, strength: 0, faith: 0 }, stain: null, tutorial: false }), pilot = new Pilot(PERFECT), out = [];
    s.shot = 'run'; s.load(run);
    for (let i = 0; i < 60000 && out.length < 1200; i++) {
      pilot.drive(run); run.tick(); for (const e of run.events) s.handle(e); run.events = [];
      if (!run.boss || i % 2) continue;
      s.render(1 / 60);
      const f = s.bossFig, q = run.boss.queue[0];
      f.root.updateMatrixWorld(true);
      out.push([run.beat, (f.spine ?? f.j.hips).getWorldPosition(f.root.position.clone()).y, q ? q.contactAt - run.beat : 9, run.boss.mode]);
    }
    return out;
  }, area);
  const d = rows.slice(1).map((r, i) => [Math.abs(r[1] - rows[i][1]), ...r]).sort((a, c) => c[0] - a[0]);
  console.log(area, '大きく動いたコマ', d.slice(0, 6).map((r) => `${r[0].toFixed(3)}m(${r[4]} あと${r[3].toFixed(2)}拍)`).join(' '));
  const calm = rows.filter((r) => r[3] === 'fight' && r[2] > 1.7);
  let turns = 0, amp = 0, last = calm[0][1], dir = 0;
  for (const r of calm) { const e = r[1] - last; if (Math.abs(e) > 0.05) { if (dir && Math.sign(e) !== dir) { turns++; amp = Math.max(amp, Math.abs(e)); } dir = Math.sign(e); last = r[1]; } }
  console.log(area, `攻めの合間 ${calm.length}コマ 5cm以上の上下の折り返し ${turns}回`, calm.slice(0, 60).map((r) => r[1].toFixed(2)).join(' '));
}));
await b.close();
