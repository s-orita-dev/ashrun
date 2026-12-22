// ボスの一撃を、届く前後の拍で連続撮影する。上段=遊ぶ画角 下段=横から
// 使い方: node tools/film.mjs <出力先> <名前=要求JSON>... [--port=5199]
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const args = process.argv.slice(2), port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? 5199;
const [out, ...reqs] = args.filter((a) => !a.startsWith('--'));
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  await Promise.all(reqs.map(async (r) => {
    const i = r.indexOf('='), name = r.slice(0, i), p = await b.newPage({ viewport: { width: 640, height: 400 } });
    p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${name}]`, m.text().slice(0, 600)));
    p.on('pageerror', (e) => console.log(`[${name}] 例外`, String(e).slice(0, 600)));
    await p.goto(`http://localhost:${port}/lab.html`);
    await p.waitForFunction(() => window.lab, null, { timeout: 25000 });
    const { info, png } = await p.evaluate((q) => window.lab.film(q), JSON.parse(r.slice(i + 1)));
    writeFileSync(`${out}/${name}.png`, Buffer.from(png.split(',')[1], 'base64'));
    console.log(name, info);
  }));
} finally { await b.close(); }
