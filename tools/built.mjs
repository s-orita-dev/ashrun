// 固めた1ファイルを、開発用の仕掛けなしで開いて遊び始められるかを見る。
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
await Promise.all([['pc', { viewport: { width: 1280, height: 720 } }], ['sp', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }]].map(async ([n, o]) => {
  const p = await (await b.newContext(o)).newPage(), errs = [], out = [];
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && errs.push(m.text().slice(0, 300)));
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  p.on('request', (r) => /^https?:/.test(r.url()) && out.push(r.url()));
  await p.goto(pathToFileURL('dist/index.html').href);
  await p.waitForSelector('#title.on', { timeout: 15000 }); await p.waitForTimeout(1500);
  await p.screenshot({ path: `shots/built-${n}-title.png` });
  if (n === 'sp') await p.tap('#title .nav'); else await p.keyboard.press('Space');
  await p.waitForSelector('#hud.on'); await p.waitForTimeout(3000);
  const d = await p.textContent('#hud .dist');
  await p.screenshot({ path: `shots/built-${n}-run.png` });
  await p.waitForSelector('#dead.on', { timeout: 25000 }); await p.waitForTimeout(600);
  await p.locator('#dead .nav', { hasText: '休む' }).click(); await p.waitForSelector('#rest.on'); await p.waitForTimeout(1500);
  await p.screenshot({ path: `shots/built-${n}-rest.png` });
  console.log(n, '3秒後', d, '外への通信', out.length, '問題', errs.join(' | ') || 'なし');
}));
await b.close();
