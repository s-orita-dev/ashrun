// 引っかかり(35ミリ秒を超える1コマ)がいつ、何の処理で起きるかを測る。
// 使い方: node tools/hitch.mjs [--mobile] [秒数]
import { chromium } from 'playwright-core';
const mobile = process.argv.includes('--mobile'), sec = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 30);
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const cx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
const p = await cx.newPage();
await p.addInitScript(() => localStorage.setItem('knell.save.v1', JSON.stringify({ v: 1, taught: true })));
const t0 = Date.now();
await p.goto('http://localhost:5199/');
await p.waitForSelector('#title.on', { timeout: 20000 });
console.log('題字まで', Date.now() - t0, 'ms');
await p.waitForTimeout(3000);
if (mobile) await p.tap('#title .nav'); else await p.keyboard.press('Space');
await p.waitForSelector('#hud.on');
const cdp = await cx.newCDPSession(p);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
await cdp.send('Profiler.start');
const r = await p.evaluate(async (sec) => {
  const { Pilot, PERFECT } = await import('/tests/bot.ts');
  const k = window.knell, pilot = new Pilot(PERFECT), out = [], cost = {};
  for (const [o, m] of [[k.stage, 'render'], [k.stage.world, 'update'], [k.stage, 'handle'], [k.sound, 'update'], [k.sound, 'handle'], [k.stage.post.composer, 'render']]) {
    const f = o[m].bind(o), n = `${o.constructor.name}.${m}`;
    o[m] = (...a) => { const t = performance.now(), v = f(...a); cost[n] = (cost[n] ?? 0) + performance.now() - t; return v; };
  }
  let last = performance.now(), n = 0; const start = last;
  await new Promise((ok) => {
    const loop = () => {
      const now = performance.now(), d = now - last; last = now; n++;
      if (d > 35) out.push(`${((now - start) / 1000).toFixed(1)}秒 ${Math.round(d)}ms 拍${k.run.beat.toFixed(1)} ${Object.entries(cost).filter(([, v]) => v > 4).map(([a, v]) => `${a}=${Math.round(v)}`).join(' ')} 描画${k.stage.renderer.info.programs.length}種`);
      for (const q in cost) cost[q] = 0;
      pilot.drive(k.run);
      now - start < sec * 1000 ? requestAnimationFrame(loop) : ok();
    };
    requestAnimationFrame(loop);
  });
  return { fps: Math.round((n * 1000) / (performance.now() - start)), out };
}, sec);
console.log('毎秒', r.fps, 'コマ\n' + r.out.join('\n'));
// 止まっている間に走っていた関数を、呼び出し元までまとめて並べる
const { profile } = await cdp.send('Profiler.stop');
const node = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id);
let at = profile.startTime; const runs = []; let cur = null;
profile.samples.forEach((id, i) => {
  at += profile.timeDeltas[i];
  const names = []; for (let q = id; q; q = up.get(q)) { const f = node.get(q).callFrame; if (f.functionName) names.push(f.functionName); }
  const root = names.at(-2) ?? names[0], idle = names[0] === '(idle)' || names[0] === '(program)';
  if (cur && cur.root === (idle ? names[0] : root)) { cur.ms += profile.timeDeltas[i] / 1000; cur.top[names.slice(0, 3).join('<')] = (cur.top[names.slice(0, 3).join('<')] ?? 0) + profile.timeDeltas[i] / 1000; }
  else { cur = { root: idle ? names[0] : root, t: (at - profile.startTime) / 1e6, ms: profile.timeDeltas[i] / 1000, top: {} }; runs.push(cur); }
});
for (const x of runs.filter((x) => x.ms > 25)) console.log(x.t.toFixed(1) + '秒', Math.round(x.ms) + 'ms', x.root, Object.entries(x.top).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, v]) => n + '=' + Math.round(v)).join(' / '));
await b.close();
