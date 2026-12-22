// 耳の代わりに、実際に出る音を録って確かめる(音割れ、音量、帯域の偏り、無音、周波数の絵)。
// 使い方: node tools/listen.mjs [録音を残すフォルダ] [--area=1]
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const args = process.argv.slice(2), out = args.find((a) => !a.startsWith('--')), area = Number(args.find((a) => a.startsWith('--area='))?.slice(7) ?? 0);
if (out) mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const PARTS = { road1: '', road3: 'r.level.lamps.length===3&&r.s>r.level.lamps[2]+31*6.2', boss1: 'r.boss&&r.beat>=r.boss.origin-4', boss2: 'r.boss&&r.boss.phase===2&&r.beat>=r.boss.origin-2' };
await Promise.all(Object.entries(PARTS).map(async ([name, skip]) => {
  const p = await b.newPage({ viewport: { width: 480, height: 270 } });
  p.on('pageerror', (e) => { console.log(name, '画面の誤り', e.message); process.exit(1); }); // 誤りが出たら録っても無駄なので、すぐ止める
  await p.addInitScript((unlocked) => localStorage.setItem('knell.save.v1', JSON.stringify({ v: 1, taught: true, volume: 0.8, unlocked })), area);
  await p.goto('http://localhost:5199/');
  await p.waitForSelector('#title.on', { timeout: 40000 });
  await p.waitForFunction(() => window.knell.sound.bank?.swell, null, { timeout: 30000 });
  await p.keyboard.press('Space');
  if (area) { await p.waitForSelector('#rest.on'); await p.waitForTimeout(600); await p.locator('#rest .nav', { hasText: 'はじめから' }).click(); }
  await p.waitForSelector('#hud.on');
  const r = await p.evaluate(async (skip) => {
    const { Pilot, PERFECT } = await import('/tests/bot.ts');
    const k = window.knell, pilot = new Pilot(PERFECT), c = k.sound.ctx;
    const go = skip && new Function('r', `return !!(${skip})`);
    for (let i = 0; go && i < 60000 && !go(k.run); i++) { pilot.drive(k.run); k.run.tick(); for (const e of k.run.events) if (e.t === 'gate') k.stage.handle(e); k.run.events = []; }
    k.sound.realign(k.run); k.sound.nextStep = Math.ceil(k.run.beat * 4); k.sound.nextFoot = Math.ceil(k.run.beat * 1.5);
    const rec = c.createScriptProcessor(4096, 2, 2), L = [], R = [];
    rec.onaudioprocess = (e) => { L.push(new Float32Array(e.inputBuffer.getChannelData(0))); R.push(new Float32Array(e.inputBuffer.getChannelData(1))); };
    k.sound.output.connect(rec); rec.connect(c.destination);
    let on = true;
    const loop = () => { if (on && k.state === 'run') pilot.drive(k.run); if (on) requestAnimationFrame(loop); };
    loop();
    await new Promise((r) => setTimeout(r, 13500));
    on = false;
    const join = (ch) => { const d = new Float32Array(ch.length * 4096); ch.forEach((x, i) => d.set(x, i * 4096)); return d; };
    const d = join(L), e = join(R);
    let peak = 0, sq = 0, clip = 0; for (const v of d) { const a = Math.abs(v); peak = Math.max(peak, a); sq += v * v; if (a >= 0.999) clip++; }
    const band = (lo, hi) => { let a = 0, z = 0, s = 0; const ka = 1 - Math.exp(-6.283 * hi / c.sampleRate), kb = 1 - Math.exp(-6.283 * lo / c.sampleRate); for (const v of d) { a += (v - a) * ka; z += (a - z) * kb; s += (a - z) ** 2; } return Math.sqrt(s / d.length); };
    const db = (v) => (20 * Math.log10(v || 1e-9)).toFixed(1);
    let quiet = 0; for (const x of L) { let s = 0; for (const v of x) s += v * v; if (Math.sqrt(s / 4096) < 0.004) quiet++; }
    // 録音を 16bit の WAV にする
    const buf = new ArrayBuffer(44 + d.length * 4), w = new DataView(buf), str = (o, t) => [...t].forEach((q, i) => w.setUint8(o + i, q.charCodeAt(0)));
    str(0, 'RIFF'); w.setUint32(4, 36 + d.length * 4, true); str(8, 'WAVEfmt '); w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, 2, true);
    w.setUint32(24, c.sampleRate, true); w.setUint32(28, c.sampleRate * 4, true); w.setUint16(32, 4, true); w.setUint16(34, 16, true); str(36, 'data'); w.setUint32(40, d.length * 4, true);
    for (let i = 0; i < d.length; i++) { w.setInt16(44 + i * 4, Math.max(-1, Math.min(1, d[i])) * 32767, true); w.setInt16(46 + i * 4, Math.max(-1, Math.min(1, e[i])) * 32767, true); }
    let bin = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode(...u.subarray(i, i + 32768));
    // 周波数の絵(縦は対数、40Hz〜12kHz)
    const N = 4096, cols = 700, rows = 260, cv = document.createElement('canvas'); cv.width = cols; cv.height = rows; const g = cv.getContext('2d'), im = g.createImageData(cols, rows);
    const hop = Math.floor((d.length - N) / cols), re = new Float32Array(N), ii = new Float32Array(N);
    const fft = () => { for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [ii[i], ii[j]] = [ii[j], ii[i]]; } } for (let len = 2; len <= N; len <<= 1) { const an = -2 * Math.PI / len; for (let i = 0; i < N; i += len) for (let j = 0; j < len / 2; j++) { const cs = Math.cos(an * j), sn = Math.sin(an * j), q = i + j + len / 2, tr = re[q] * cs - ii[q] * sn, ti = re[q] * sn + ii[q] * cs; re[q] = re[i + j] - tr; ii[q] = ii[i + j] - ti; re[i + j] += tr; ii[i + j] += ti; } } };
    for (let x = 0; x < cols; x++) { for (let i = 0; i < N; i++) { re[i] = d[x * hop + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); ii[i] = 0; } fft(); for (let y = 0; y < rows; y++) { const f = 40 * (300 ** (1 - y / rows)), q = Math.min(N / 2 - 1, Math.round(f * N / c.sampleRate)), m = Math.max(0, Math.min(1, (20 * Math.log10(Math.hypot(re[q], ii[q]) / N + 1e-7) + 82) / 62)), o = (y * cols + x) * 4; im.data[o] = 255 * Math.min(1, m * 1.6); im.data[o + 1] = 255 * m ** 1.8; im.data[o + 2] = 255 * (m < 0.4 ? m : 0.4 + (m - 0.4) * 0.2); im.data[o + 3] = 255; } }
    g.putImageData(im, 0, 0);
    return { wav: btoa(bin), png: cv.toDataURL().split(',')[1], 値: { 拍: k.run.beat.toFixed(0), 連: k.run.streak, 秒: (d.length / c.sampleRate).toFixed(1), 最大: db(peak), 平均: db(Math.sqrt(sq / d.length)), 音割れ: clip, 低: db(band(30, 200)), 中: db(band(200, 2000)), 高: db(band(2000, 9000)), 無音の塊: quiet } };
  }, skip);
  console.log(name, JSON.stringify(r.値));
  if (out) { writeFileSync(`${out}/${name}.wav`, Buffer.from(r.wav, 'base64')); writeFileSync(`${out}/${name}.png`, Buffer.from(r.png, 'base64')); }
}));
await b.close();
