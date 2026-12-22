// 使い方: node tools/shoot.mjs <出力先> <名前=要求JSON>... [--size=WxH]
// 要求ごとにページを分けて並行に撮る。
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
const args = process.argv.slice(2);
const size = (args.find((a) => a.startsWith('--size='))?.slice(7) ?? '1280x720').split('x').map(Number);
const [out, ...reqs] = args.filter((a) => !a.startsWith('--'));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  await Promise.all(reqs.map(async (r) => {
    const name = r.slice(0, r.indexOf('='));
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${name}]`, m.text().slice(0, 600)));
    page.on('pageerror', (e) => console.log(`[${name}] 例外`, String(e).slice(0, 600)));
    await page.goto(`http://localhost:${process.env.PORT ?? 5199}/lab.html`);
    await page.waitForFunction(() => window.lab, null, { timeout: 12000 });
    const info = await page.evaluate((q) => { const r = window.lab.go(q); window.lab.stage.render(1/60); return r; }, JSON.parse(r.slice(r.indexOf('=') + 1)));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => { window.lab.stage.render(1 / 60); r(); })));
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, info);
  }));
} finally {
  await browser.close();
}
