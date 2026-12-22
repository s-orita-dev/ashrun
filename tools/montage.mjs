// 使い方: node tools/montage.mjs <出力.png> <列数> <1枚の幅> <高さ> 画像...
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const [out, cols, w, h, ...files] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'msedge', headless: true });
const rows = Math.ceil(files.length / +cols);
const p = await b.newPage({ viewport: { width: +cols * +w, height: rows * +h } });
await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${w}px)">` + files.map((f) => `<img style="width:${w}px;height:${h}px;object-fit:cover;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join(''));
await p.screenshot({ path: out });
await b.close();
