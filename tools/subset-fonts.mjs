// 画面に出る文字だけを抜き出して、書体を1つの小さなファイルにする。
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import subsetFont from 'subset-font';

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const text = [...walk('src').filter((f) => /\.ts$/.test(f)), 'index.html'].map((f) => readFileSync(f, 'utf8')).join('');
let ascii = '';
for (let i = 32; i < 127; i++) ascii += String.fromCharCode(i);
const need = [...new Set(ascii + text.replace(/\s/g, '') + '　')].join('');
const dir = 'node_modules/@fontsource/shippori-mincho-b1/files';
const src = ['japanese', 'latin'].map((s) => join(dir, `shippori-mincho-b1-${s}-400-normal.woff2`));
const out = [];
for (const [i, f] of src.entries()) {
  const chars = i === 0 ? [...need].filter((c) => c.codePointAt(0) > 0x2000).join('') : [...need].filter((c) => c.codePointAt(0) <= 0x2000).join('');
  const buf = await subsetFont(readFileSync(f), chars, { targetFormat: 'woff2' });
  out.push(`@font-face{font-family:Shippori;font-weight:400;font-display:block;${i ? 'unicode-range:U+0000-1FFF;' : 'unicode-range:U+2000-FFFF;'}src:url(data:font/woff2;base64,${buf.toString('base64')}) format("woff2")}`);
  console.log(f.split('/').pop(), chars.length, '文字', (buf.length / 1024).toFixed(0), 'KB');
}
writeFileSync('src/ui/font.css', `${out.join('\n')}\n`);
