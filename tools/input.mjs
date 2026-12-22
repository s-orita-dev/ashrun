// 本物の鍵盤と指の動きを送り、走者が正しく動くかを見る。
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const url = 'http://localhost:5199/';
const seen = (p) => p.evaluate(() => ({ lane: window.knell.run.lane, act: window.knell.run.act }));
// 障害物に当たって判定が乱れないよう、道を空にして確かめる
const clear = (p) => p.evaluate(() => { const r = window.knell.run; r.level.hazards.length = 0; r.foes.length = 0; });
async function open(o) {
  const cx = await b.newContext(o); const p = await cx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.addInitScript(() => { if (!localStorage.getItem('knell.save.v1')) localStorage.setItem('knell.save.v1', JSON.stringify({ v: 1, taught: true })); });
  await p.goto(url); await p.waitForSelector('#title.on'); await p.waitForTimeout(500);
  return { p, cx, errs };
}
const check = (n, got, want) => console.log(got === want ? '合' : '否', n, JSON.stringify(got), got === want ? '' : `期待 ${want}`);
async function keys() {
  const { p, errs } = await open({ viewport: { width: 640, height: 360 } });
  await p.keyboard.press('Space'); await p.waitForSelector('#hud.on'); await p.waitForTimeout(400); await clear(p);
  for (const [k, f, want] of [['a', 'lane', -1], ['d', 'lane', 0], ['ArrowRight', 'lane', 1], ['ArrowLeft', 'lane', 0], [' ', 'act', 'jump'], ['s', 'act', 'roll'], ['w', 'act', 'roll']]) {
    await p.keyboard.press(k); await p.waitForTimeout(40); check(`鍵 ${k}`, (await seen(p))[f], want); await p.waitForTimeout(800);
  }
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  const s0 = await p.evaluate(() => window.knell.run.s); await p.waitForTimeout(400);
  check('一時停止で止まる', await p.evaluate(() => window.knell.run.s), s0);
  await p.keyboard.press('Space'); await p.waitForTimeout(400);
  check('続きから動く', (await p.evaluate(() => window.knell.run.s)) > s0, true);
  await p.evaluate(() => { window.knell.run.carried = 33; }); await p.reload(); await p.waitForSelector('#title.on');
  check('途中で閉じても遺灰が残る', JSON.parse(await p.evaluate(() => localStorage.getItem('knell.save.v1'))).stain?.ash, 33);
  check('鍵盤の例外', errs.length, 0);
}
async function swipes() {
  const { p, cx, errs } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await p.tap('#title .nav'); await p.waitForSelector('#hud.on'); await p.waitForTimeout(400); await clear(p);
  const c = await cx.newCDPSession(p);
  const swipe = async (dx, dy) => {
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 500 }] });
    for (let i = 1; i <= 4; i++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 + (dx * i) / 4, y: 500 + (dy * i) / 4 }] });
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  for (const [n, dx, dy, f, want] of [['左', -90, 8, 'lane', -1], ['右', 90, -8, 'lane', 0], ['右', 90, 0, 'lane', 1], ['上', 6, -90, 'act', 'jump'], ['下', -6, 90, 'act', 'roll']]) {
    await swipe(dx, dy); await p.waitForTimeout(40); check(`指 ${n}`, (await seen(p))[f], want); await p.waitForTimeout(800);
  }
  check('指の例外', errs.length, 0);
}
await Promise.all([keys(), swipes()]);
await b.close();
