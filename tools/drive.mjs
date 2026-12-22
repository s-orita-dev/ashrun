// 製品の画面をそのまま開き、自動走者に遊ばせて要所を撮る。区間ごとに別のページで並行に流す。
// 使い方: node tools/drive.mjs <出力先> [--mobile] [--url=...] 区間...
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
const args = process.argv.slice(2);
const [out, ...parts] = args.filter((a) => !a.startsWith('--'));
const mobile = args.includes('--mobile');
const url = args.find((a) => a.startsWith('--url='))?.slice(6) ?? 'http://localhost:5199/';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

// skip=早送りする条件  shots=[名前, 条件]  end=終える条件
const PARTS = {
  start: { shots: [['start', 's.s>18'], ['teach', 's.s>36'], ['jump', 's.s>100'], ['foe', 's.s>235']], end: 's.s>250' },
  fork: { seen: true, skip: 'r.level.fork&&r.level.fork.s-r.s<75', shots: [['fork', 's.fork!==null&&s.fork<34'], ['relic', 's.relics>0'], ['lamp', 's.s>s.lamp+9&&s.relics>0']], end: 's.relics>0&&s.s>s.lamp+60' },
  boss: { seen: true, skip: 'r.level.gate!==null&&r.level.gate-r.s<25', shots: [['gate', 's.boss!==null&&s.beat>s.org-6'], ['wait', 's.boss!==null&&s.beat>s.org-1.5'], ['side', 's.boss!==null&&s.beat>s.org-0.55'], ['roll', 's.boss!==null&&s.beat>s.org+2.5'], ['jump', 's.boss!==null&&s.beat>s.org+5.5'], ['later', 's.boss!==null&&s.beat>s.org+18']], end: 's.boss!==null&&s.beat>s.gate+42' },
  win: { seen: true, skip: 'r.boss&&r.boss.hp<45', shots: [['win', 's.mode==="dead"']], end: 's.state==="rest"', cross: true },
  start2: { save: { unlocked: 1 }, shots: [['start', 's.s>30'], ['mid', 's.s>120'], ['foe', 's.s>235']], end: 's.s>250' },
  boss2: { save: { unlocked: 1 }, skip: 'r.level.gate!==null&&r.level.gate-r.s<25', shots: [['wait', 's.boss!==null&&s.beat>s.org-1.5'], ['roll', 's.boss!==null&&s.beat>s.org+2.5'], ['later', 's.boss!==null&&s.beat>s.org+18']], end: 's.boss!==null&&s.beat>s.gate+42' },
  win2: { save: { unlocked: 1 }, skip: 'r.boss&&r.boss.hp<45', shots: [['win', 's.mode==="dead"']], end: 's.state==="end"', after: true },
  die: { seen: true, idle: true, shots: [['hurt', 's.hp<100']], end: 's.state==="dead"', after: true },
};
await Promise.all(parts.map(async (name) => {
  const q = PARTS[name], errs = [];
  const cx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
  const p = await cx.newPage();
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && errs.push(m.text().slice(0, 400)));
  p.on('pageerror', (e) => errs.push(`例外 ${e.stack?.slice(0, 500)}`));
  const snap = async (n) => args.includes('--nosnap') || p.screenshot({ path: `${out}/${name}-${n}.png` });
  if (q.seen || q.save) await p.addInitScript((s) => { if (!localStorage.getItem('knell.save.v1')) localStorage.setItem('knell.save.v1', JSON.stringify({ v: 1, taught: true, ...s })); }, q.save ?? {});
  try {
    await p.goto(url);
    await p.waitForSelector('#title.on', { timeout: 12000 });
    await p.waitForTimeout(1300);
    await snap('title');
    if (mobile) await p.tap('#title .nav'); else await p.keyboard.press('Space');
    if (q.save) { await p.waitForSelector('#rest.on', { timeout: 6000 }); await p.waitForTimeout(700); await snap('camp'); await p.locator('#rest .nav', { hasText: 'はじめから' }).click({ timeout: 3000 }); }
    await p.waitForSelector('#hud.on', { timeout: 6000 });
    await p.evaluate(async ({ skip, idle }) => {
      const { Pilot, PERFECT } = await import('/tests/bot.ts');
      const pilot = new Pilot(PERFECT), k = window.knell;
      const go = skip && new Function('r', `return !!(${skip})`);
      for (let i = 0; go && i < 40000 && !go(k.run); i++) { pilot.drive(k.run); k.run.tick(); for (const e of k.run.events) if (e.t === 'gate') { k.stage.handle(e); } k.run.events = []; }
      let n = 0, t0 = performance.now(), worst = 0, drift = 0, last = t0;
      const loop = () => {
        const r = k.run, now = performance.now();
        if (k.state === 'run') { if (!idle) pilot.drive(r); n++; if (n > 30) { worst = Math.max(worst, now - last); drift = Math.max(drift, Math.abs(k.sound.drift(r))); } window.fps = (1000 * n) / (now - t0); }
        last = now;
        window.stat = { state: k.state, s: r.s, beat: r.beat, hp: r.hp, boss: r.boss?.hp ?? null, mode: r.boss?.mode, gate: (r.level.gate ?? 0) / 6.2, org: r.boss?.origin ?? 1e9, lamp: r.level.lamps.at(-1), fork: r.level.fork ? r.level.fork.s - r.s : null, relics: r.relics.length, fps: Math.round(window.fps), worst: Math.round(worst), drift: +drift.toFixed(3) };
        requestAnimationFrame(loop);
      };
      loop();
    }, { skip: q.skip, idle: q.idle });
    const done = new Set(), until = Date.now() + 40000;
    const is = (c, s) => new Function('s', `return ${c}`)(s);
    let s;
    while (Date.now() < until) {
      s = await p.evaluate(() => window.stat);
      for (const [n, c] of q.shots) if (!done.has(n) && is(c, s)) { done.add(n); await snap(n); }
      if (is(q.end, s)) break;
      await p.waitForTimeout(60);
    }
    console.log(name, JSON.stringify(s), '撮れなかった:', q.shots.map((x) => x[0]).filter((x) => !done.has(x)).join() || 'なし');
    if (q.cross) { // 灯で休んでから次の区域へ進む
      await p.waitForTimeout(1800); await snap('camp');
      const t = Date.now();
      await p.locator('#rest .nav', { hasText: '先へ進む' }).click({ timeout: 3000 });
      await p.waitForFunction(() => window.stat.state === 'run' && window.stat.s > 12, null, { timeout: 15000 });
      console.log(name, '次の区域へ', Date.now() - t, 'ms', await p.evaluate(() => JSON.stringify({ area: window.knell.run.area, worst: window.stat.worst })));
      await p.waitForTimeout(3000); await snap('next');
    }
    if (q.after) {
      await p.waitForTimeout(1500);
      await snap('result');
      await p.locator('.screen.on .nav', { hasText: '共有' }).click({ timeout: 3000 });
      await p.waitForTimeout(700);
      await snap('share');
      await p.locator('#share .nav', { hasText: '閉じる' }).click({ timeout: 3000 });
      await p.locator('.screen.on .nav', { hasText: /休む|周目へ/ }).first().click({ timeout: 3000 });
      await p.waitForTimeout(2200);
      await snap('rest');
      console.log(name, '保存', await p.evaluate(() => localStorage.getItem('knell.save.v1')));
    }
  } catch (e) { errs.push(`手順 ${String(e).slice(0, 300)}`); await snap('error').catch(() => {}); }
  console.log(name, errs.length ? `問題 ${[...new Set(errs)].join(' | ')}` : '問題なし');
}));
await b.close();
