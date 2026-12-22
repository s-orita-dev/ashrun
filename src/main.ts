import './ui/font.css';
import { Sound } from './audio/audio.ts';
import { SOUNDS } from './audio/samples.ts';
import type { Take } from './audio/samples.ts';
import { forge } from './forge/forge.ts';
import { has, put } from './forge/stock.ts';
import type { Task } from './forge/work.ts';
import { listen } from './input.ts';
import { FAR, sideKey, VARIANTS } from './render/areas.ts';
import { BODY_PARTS } from './render/bodies.ts';
import { DETAIL } from './render/sculpt.ts';
import { Stage } from './render/stage.ts';
import { AREA_COUNT, BEAT_M, OPEN_AREAS, TICK } from './sim/config.ts';
import { GRACE_MAX, GRACE_STEP, Run } from './sim/run.ts';
import type { GameEvent, Need, Verb } from './sim/run.ts';
import { loadSave, storeSave } from './sim/save.ts';
import { levelCost, STAT_CAP } from './sim/stats.ts';
import type { StatId } from './sim/stats.ts';
import { canShare, copyText, framed, makeCard, nativeShare, saveImage, xLink } from './ui/share.ts';
import type { Result } from './ui/share.ts';
import { AREA_NAMES, el, lesson, nav, num, touch, UI } from './ui/ui.ts';

type State = 'title' | 'run' | 'dying' | 'dead' | 'rest' | 'end';

const save = loadSave();
const ui = new UI();
const canvas = document.getElementById('view') as HTMLCanvasElement;
if (touch) DETAIL.k = 1.35; // 手元の小さな画面では、少し粗く彫って軽くする
const stage = new Stage(canvas, touch ? 'low' : 'high');
const sound = new Sound(save.volume);
ui.cue = save.cue;
stage.reduce = save.reduce || matchMedia('(prefers-reduced-motion: reduce)').matches;

let state: State = 'title';
let paused = false;
let run: Run;
let acc = 0;
let dyingT = 0;
let fadeTo = 0;
let shot: HTMLCanvasElement | null = null;
let result: Result | null = null;
/** 倒れた攻撃の、正しい避け方 */
let lastNeed: Need = null;
/** 強敵を倒して篝火に着いたとき、続きを待っている挑戦 */
let resting: Run | null = null;

// 誰かから渡された道。住所の ?way= に番号が入っている
const given = Number(new URLSearchParams(location.search).get('way'));
const way = Number.isInteger(given) && given > 0 && given < 1e9 ? given : null;
const newSeed = (): number => 1 + Math.floor(Math.random() * 999_998);

const persist = (): void => { storeSave(save); };

function newRun(o: { area: number; shortcut?: boolean; seed?: number; cycle?: number }): Run {
  return new Run({
    area: o.area, cycle: o.cycle ?? save.cycle, seed: o.seed ?? newSeed(), stats: save.stats,
    stain: save.stain, tutorial: !save.taught && o.area === 0 && !o.shortcut,
    shortcut: o.shortcut ?? false, grace: save.grace,
  });
}
let last: Parameters<typeof newRun>[0] = { area: save.unlocked };

/** 暗転を挟んで場面を替える。連打で二重に走らないようにする */
let switching = false;
function curtain(then: () => void, ms = 420, area = save.unlocked): void {
  if (switching) return;
  switching = true;
  fadeTo = 1;
  const dark = new Promise((r) => setTimeout(r, ms));
  // 初めて入る区域の形は、暗い間に作り終える
  void Promise.all([dark, forge(shapes(area), DETAIL.k, keep)])
    .catch((e: unknown) => console.error('区域の形を先に作れなかったため、開くときに作ります', e))
    .then(then)
    .finally(() => { fadeTo = 0; switching = false; });
}

function begin(r: Run): void {
  run = r;
  resting = null;
  state = 'run';
  paused = false;
  acc = 0;
  result = null;
  shot = null;
  stage.shot = 'run';
  stage.load(run);
  ui.hush();
  ui.startHud(run);
  ui.show('hud');
  sound.startRun(run);
  ui.announce(AREA_NAMES[run.area]!, '', '', 3.2);
}
const depart = (o: Parameters<typeof newRun>[0]): void => {
  last = o;
  void sound.wake();
  sound.ui('ok');
  curtain(() => begin(newRun(o)), 420, o.area);
};

// ---- 走っているあいだの出来事 ----
function onEvent(e: GameEvent): void {
  stage.handle(e);
  sound.handle(e, run);
  ui.handle(e, run);
  switch (e.t) {
    case 'lamp':
      save.ash += e.banked;
      save.taught = true;
      persist();
      break;
    case 'stain':
      save.stain = null;
      persist();
      break;
    case 'gate':
      if (run.area === save.unlocked && run.cycle === save.cycle) save.shortcut = true;
      persist();
      break;
    case 'areaClear': cleared(); break;
    case 'dead': lastNeed = e.need; died(e.cause); break;
    default: break;
  }
}
function tally(cause: string, done: boolean): Result {
  return { distance: run.distance, ash: run.earned, perfects: run.perfects, cause, area: run.area, cycle: run.cycle, seed: run.seed, cleared: done, score: run.score };
}
function died(cause: string): void {
  state = 'dying';
  dyingT = 0;
  save.deaths++;
  save.grace = Math.min(GRACE_MAX, save.grace + 1);
  save.stain = run.stain;
  result = tally(cause, false);
  persist();
}
function record(r: Result): { score: boolean; dist: boolean } {
  const b = { score: r.score > save.best, dist: r.distance > save.bestDistance };
  save.best = Math.max(save.best, r.score);
  save.bestDistance = Math.max(save.bestDistance, Math.floor(r.distance));
  persist();
  return b;
}
function cleared(): void {
  save.ash += run.carried;
  run.carried = 0;
  const wasLast = run.area === OPEN_AREAS - 1;
  if (!wasLast && run.cycle === save.cycle && run.area >= save.unlocked) save.unlocked = run.area + 1;
  save.grace = 0;
  save.shortcut = false;
  persist();
  sound.stopMusic(1.5);
  curtain(() => {
    if (wasLast) { ending(); return; }
    const r = run;
    r.nextArea();
    openRest(r);
  }, 900, wasLast ? run.area : run.area + 1);
}

// ---- 画面 ----
function openTitle(): void {
  state = 'title';
  resting = null;
  run = new Run({ area: save.unlocked, cycle: save.cycle, seed: 5, stats: save.stats, stain: null, tutorial: false });
  stage.shot = 'title';
  stage.load(run);
  sound.startRest();
  const first = nav(save.deaths || save.unlocked ? '続ける' : 'はじめる', () => (save.deaths || save.unlocked || save.ash ? toRest() : depart({ area: 0 })));
  first.classList.add('first');
  const items = [first];
  if (way) items.push(nav('渡された道に挑む', () => depart({ area: 0, seed: way }), `道の番号 ${way}`));
  items.push(nav('操作と設定', openHelp));
  ui.fill('title', el('div', { class: 'words' },
    el('h1', {}, 'ASHRUN'), el('div', { class: 'menu' }, ...items)),
    el('p', { class: 'foot' }, save.best ? `ハイスコア ${num(save.best)}　最長 ${num(save.bestDistance)} m　死亡 ${num(save.deaths)}` : touch ? 'スワイプで操作。音を出して遊んでください。' : 'A D 左右　スペース 跳ぶ　S W 伏せる　音を出して遊んでください。'));
  ui.show('title');
}
const toRest = (): void => { sound.ui('ok'); curtain(() => openRest(null)); };

function openRest(next: Run | null): void {
  state = 'rest';
  resting = next;
  const area = next ? next.area : save.unlocked;
  run = next ?? new Run({ area, cycle: save.cycle, seed: 5, stats: save.stats, stain: null, tutorial: false });
  stage.shot = 'rest';
  stage.load(run);
  sound.startRest();
  drawRest();
  ui.show('rest');
  if (next) ui.announce('LANTERN LIT', AREA_NAMES[area]!, '#ffb870', 1.8);
}
function drawRest(focus?: StatId): void {
  const area = resting ? resting.area : save.unlocked;
  const notes: string[] = [];
  if (save.stain) notes.push(`${AREA_NAMES[save.stain.area]!}の ${num(save.stain.s)} m に遺灰 ${num(save.stain.ash)} を落としている。`);
  if (save.grace) notes.push(`灯の加護　被ダメージ -${Math.round(save.grace * GRACE_STEP * 100)}%`);
  if (!notes.length) notes.push('遺灰を捧げて、レベルを上げる。');
  const go: HTMLButtonElement[] = [];
  if (resting) go.push(nav('先へ進む', () => { const r = resting!; sound.ui('ok'); curtain(() => begin(r), 420, r.area); }));
  else {
    if (save.shortcut) go.push(nav('霧の門の前から出発', () => depart({ area: save.unlocked, shortcut: true }), 'ボスのすぐ近く。遺物は一つだけ'));
    go.push(nav('はじめから出発', () => depart({ area: save.unlocked }), AREA_NAMES[save.unlocked]!));
    for (let a = save.unlocked - 1; a >= 0; a--) go.push(nav(`${AREA_NAMES[a]!}へ戻る`, () => depart({ area: a }), '遺灰と遺物を集めて、次の区域へ続けて走る'));
  }
  go[0]!.classList.add('first');
  ui.fill('rest', el('div', { class: 'pane' },
    el('h2', {}, AREA_NAMES[area]! + (save.cycle ? `　${save.cycle + 1}周目` : '')),
    el('p', { class: 'note' }, notes.join('')),
    ui.purse(save), ...ui.statRows(save, buy),
    el('div', { class: 'go menu' }, ...go, nav('タイトルへ', () => { sound.ui('ok'); curtain(openTitle); }))));
  if (focus) {
    const b = document.querySelector<HTMLButtonElement>(`[data-stat=${focus}]`);
    b?.classList.add('done');
    if (!b?.disabled) b?.focus(); else document.querySelector<HTMLElement>('#rest .first')?.focus();
  }
}
function buy(id: StatId): void {
  const cost = levelCost(save.stats);
  if (save.ash < cost || save.stats[id] >= STAT_CAP) { sound.ui('no'); return; }
  save.ash -= cost;
  save.stats[id]++;
  if (resting) { resting.hp = resting.maxHp; resting.stamina = resting.maxStamina; }
  persist();
  sound.ui('level');
  drawRest(id);
}

function openDead(): void {
  state = 'dead';
  const r = result!;
  const best = record(r);
  const cell = (k: string, v: string, mark = ''): HTMLElement => el('div', {}, el('dt', {}, k), el('dd', {}, v, ...(mark ? [el('em', {}, mark)] : [])));
  const again = nav('もう一度', () => depart(retry()), touch ? undefined : 'スペース');
  again.classList.add('first');
  ui.fill('dead', el('div', { class: 'in' },
    el('h2', {}, 'THE BELL TOLLS'), el('p', { class: 'why' }, `${AREA_NAMES[r.area]!}　死因　${r.cause}`),
    ...(lastNeed ? [el('p', { class: 'lesson' }, `避け方　${lesson(lastNeed)}`)] : []),
    el('dl', { class: 'tally' }, cell('走った距離', `${num(r.distance)} m`, best.dist ? '最長' : ''), cell('集めた遺灰', num(r.ash)), cell('見切り', num(r.perfects)), cell('スコア', num(r.score), best.score ? '最高' : '')),
    el('p', { class: 'drop' }, save.stain ? `遺灰 ${num(save.stain.ash)} を落とした。同じ場所まで戻れば取り戻せる。` : ''),
    el('div', { class: 'row' }, again, nav('灯火で休む', toRest, '遺灰でレベルを上げる'), nav('結果を共有', openShare))));
  ui.show('dead');
}
/** 進んだ先で倒れたら、開いた灯から。門まで着いていれば、その手前から */
function retry(): Parameters<typeof newRun>[0] {
  if (last.seed !== undefined) return last;
  const area = Math.min(run.area, save.unlocked);
  return { area, shortcut: area === save.unlocked && save.shortcut };
}

function openShare(): void {
  const r = result!;
  sound.ui('ok');
  const card = makeCard(shot, r);
  const img = el('img', { alt: '成績の画像', src: card.toDataURL('image/jpeg', 0.9) });
  const st = el('p', { class: 'st', role: 'status' }, framed ? (touch ? '画像は長押しで保存できる。' : '画像は右クリックで保存できる。') : '');
  const attempt = (f: () => Promise<void>, ok: string, ng: string) => (): void => {
    f().then(() => { st.textContent = ok; }, (e: unknown) => {
      if (e instanceof DOMException && e.name === 'AbortError') return; // 本人が閉じただけ
      console.warn('共有に失敗しました', e);
      st.textContent = ng;
    });
  };
  const back = state === 'end' ? 'end' : 'dead';
  ui.fill('share', el('div', { class: 'sheet' }, img, st, el('div', { class: 'row' },
    el('a', { class: 'nav', href: xLink(r), target: '_blank', rel: 'noopener' }, 'X に投稿'),
    ...(canShare ? [nav('ほかのアプリへ', attempt(() => nativeShare(card, r), '渡した', '共有を開けなかった。画像の保存を使ってほしい'))] : []),
    ...(framed ? [] : [nav('画像を保存', attempt(() => saveImage(card), '画像を保存した', '画像を保存できなかった'))]),
    nav('文をコピー', attempt(() => copyText(r), 'コピーした', 'コピーできなかった')),
    nav('閉じる', () => ui.show(back)))));
  ui.show(back, 'share');
}

function openHelp(): void {
  sound.ui('ok');
  const back = ui.isOn('pause') ? (['hud', 'pause'] as const) : (['title'] as const);
  const rows = touch
    ? [['左右へスワイプ', '列を移る。角と分かれ道で曲がる'], ['上へスワイプ', '跳ぶ'], ['下へスワイプ', '伏せて転がる']]
    : [['A D / ← →', '列を移る。角と分かれ道で曲がる'], ['スペース', '跳ぶ'], ['S / W', '伏せて転がる']];
  rows.push(['青い光　横薙ぎ', '伏せる'], ['黄の光　足払い', '跳ぶ'], ['赤い光　縦斬り', '緑に光る列へ'], ['縮む輪が重なった瞬間に押す', '見切り。斬り返して体力も戻る']);
  const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', 'aria-label': '音量' }) as HTMLInputElement;
  vol.value = String(save.volume);
  vol.addEventListener('input', () => { save.volume = Number(vol.value); sound.volume = save.volume; persist(); });
  const red = el('input', { type: 'checkbox' }) as HTMLInputElement;
  red.checked = save.reduce;
  red.addEventListener('change', () => { save.reduce = stage.reduce = red.checked; persist(); });
  const cue = el('input', { type: 'checkbox' }) as HTMLInputElement;
  cue.checked = save.cue;
  cue.addEventListener('change', () => { save.cue = ui.cue = cue.checked; persist(); });
  ui.fill('help', el('div', { class: 'sheet' }, el('h2', {}, '操作と設定'),
    el('table', {}, ...rows.map(([a, b]) => el('tr', {}, el('td', {}, a!), el('td', {}, b!)))),
    el('label', { class: 'line' }, '音量', vol), el('label', { class: 'line' }, '避け方の合図を出す', cue), el('label', { class: 'line' }, '揺れと光を抑える', red),
    el('div', { class: 'row' }, nav('戻る', () => ui.show(...back)))));
  ui.show(...back, 'help');
}

function pause(on: boolean): void {
  if (state !== 'run' || paused === on || switching) return;
  paused = on;
  sound.pause(on);
  if (!on) { ui.show('hud'); return; }
  const go = nav('続ける', () => pause(false));
  go.classList.add('first');
  ui.fill('pause', el('div', { class: 'sheet' }, el('h2', {}, '一時停止'), el('div', { class: 'menu' }, go, nav('操作と設定', openHelp),
    nav('諦める', () => { pause(false); run.abandon(); flush(); }, '持っている遺灰はこの場に落とす'))));
  ui.show('hud', 'pause');
}

const ENDINGS = {
  keep: ['王の座に腰を下ろすと、火は静かに膝へ移った。', '鐘はもう鳴らない。次の誰かが、眠りから起こされるまでは。'],
  toll: ['撞木を引き、最後の鐘を鳴らした。', '灰は風にほどけ、墓所の列がひとり、またひとりと横になる。', '長い夜が来た。ようやく来た。'],
} as const;
function ending(): void {
  state = 'end';
  result = tally('', true);
  record(result);
  sound.startRest();
  run = new Run({ area: run.area, cycle: run.cycle, seed: 5, stats: save.stats, stain: null, tutorial: false });
  stage.shot = 'rest';
  stage.load(run);
  if (OPEN_AREAS < AREA_COUNT) { halfway(result); return; }
  const pick = (k: keyof typeof ENDINGS) => (): void => {
    sound.ui('ok');
    save.cycle++;
    save.unlocked = 0;
    save.stain = null;
    persist();
    ui.fill('end', el('div', { class: 'in' }, ...ENDINGS[k].map((t) => el('p', {}, t)), el('div', { class: 'row' },
      nav(`${save.cycle + 1}周目へ`, toRest, '強さは引き継ぐ。曲も敵も速くなる'), nav('結果を共有', openShare), nav('タイトルへ', () => curtain(openTitle)))));
    ui.show('end');
  };
  ui.fill('end', el('div', { class: 'in' }, el('p', {}, '王は崩れ、火だけが残った。'), el('p', {}, 'かたわらに、錆びた撞木がある。'),
    el('div', { class: 'row' }, nav('火の番を継ぐ', pick('keep')), nav('弔いの鐘を鳴らす', pick('toll')))));
  ui.show('end');
}

/** まだ先の区域が開いていない版の、ひとまずの終わり */
function halfway(r: Result): void {
  save.cycle++;
  save.unlocked = 0;
  save.stain = null;
  persist();
  const more = nav(`${save.cycle + 1}周目へ`, toRest, '強さは引き継ぐ。曲も敵も速くなる');
  more.classList.add('first');
  ui.fill('end', el('div', { class: 'in' }, el('p', {}, '猟犬公は月へ一声吠え、霧にほどけた。'), el('p', {}, '石畳の果てに、カルドラ大聖堂の火が見える。門はまだ開かない。'),
    el('p', { class: 'note' }, `走った距離 ${num(r.distance)} m　集めた遺灰 ${num(r.ash)}　見切り ${num(r.perfects)}　スコア ${num(r.score)}`),
    el('div', { class: 'row' }, more, nav('結果を共有', openShare), nav('タイトルへ', () => curtain(openTitle)))));
  ui.show('end');
}

// ---- 入力 ----
listen({
  wake: () => { void sound.wake(); },
  escape: () => {
    if (ui.isOn('help') || ui.isOn('share')) { document.querySelector<HTMLElement>(ui.isOn('help') ? '#help .row .nav' : '#share .row .nav:last-child')?.click(); return; }
    pause(!paused);
  },
  verb: (v: Verb) => {
    if (state === 'run' && !paused) {
      run.input(v);
      flush(); // 押した音を次の描画まで待たせない
      return true;
    }
    if (switching) return true;
    if (v === 'left' || v === 'right') { const moved = ui.step(v === 'left' ? -1 : 1); if (moved) sound.ui('move'); return moved; }
    if (v === 'jump') {
      const f = document.activeElement;
      if (f instanceof HTMLElement && f.classList.contains('nav')) { f.click(); return true; }
    }
    return false;
  },
});
ui.onPause = () => pause(true);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'run') pause(true); else sound.pause(true); } else if (!paused) sound.pause(false); });
addEventListener('pagehide', () => {
  // 走っている途中で閉じられたら、持っていた遺灰はその場に落としたことにする
  if (state === 'run' && !run.dead && run.carried > 0) { save.stain = run.drop(); persist(); }
});

function flush(): void {
  while (run.events.length) {
    const es = run.events;
    run.events = [];
    for (const e of es) onEvent(e);
  }
}

// ---- 描画の大きさ。重ければ解像度を下げて滑らかさを守る ----
let ratio = Math.min(devicePixelRatio || 1, touch ? 1.5 : 1.75);
const resize = (): void => stage.resize(innerWidth, innerHeight, ratio);
addEventListener('resize', resize);
let slow = 0;
function adapt(dt: number): void {
  slow = slow * 0.97 + (dt > 1 / 45 ? 1 : 0) * 0.03;
  if (slow > 0.6 && ratio > 0.7) { ratio = Math.max(0.7, ratio * 0.82); slow = 0; resize(); }
}

let prev = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const raw = (now - prev) / 1000;
  prev = now;
  advance(Math.min(raw, 0.1));
  if (raw < 0.25 && !paused) adapt(raw);
}
function advance(dt: number): void {
  if (paused) return;
  if (state === 'run') {
    // 音の時計に少しずつ寄せる。大きくずれたら曲のほうを合わせ直す
    const d = sound.drift(run);
    if (Math.abs(d) > 0.12) sound.realign(run);
    acc += dt + Math.max(-dt * 0.5, Math.min(0.02, d * 0.12));
    const area = run.area;
    while (acc >= TICK && state === 'run' && run.area === area) {
      acc -= TICK;
      run.tick();
      flush();
    }
    if (state === 'run') sound.update(run);
    stage.heat = sound.heat;
    ui.update(run, dt, stage.heroOnScreen());
  } else if (state === 'dying') {
    dyingT += dt;
    ui.update(run, dt, stage.heroOnScreen());
    if (dyingT > 2.1) openDead();
  } else sound.updateRest();
  stage.fade += (fadeTo - stage.fade) * (1 - Math.exp(-(fadeTo ? 9 : 4) * dt));
  stage.render(dt);
  // 倒れた直後の一枚を、共有用の画像に残しておく
  const won = state === 'run' && run.area === OPEN_AREAS - 1 && run.boss?.mode === 'dead';
  if (!shot && ((state === 'dying' && dyingT > 0.35) || won)) {
    shot = document.createElement('canvas');
    shot.width = canvas.width;
    shot.height = canvas.height;
    shot.getContext('2d')!.drawImage(canvas, 0, 0);
  }
}

const keyOf = (t: Task): string => (t.job === 'bodyPart' ? `body/${t.args[0]}/${t.args[1]}` : t.job === 'beastBody' ? `beast/${t.args[0]}` : t.job === 'makeSide' ? sideKey(t.args[0], t.args[1], t.args[2], t.args[3] ?? 1) : '');
const keep = (t: Task, out: unknown): void => put(keyOf(t), out);
/** その区域に要る形のうち、まだ作っていないもの。長くかかるものから配ると、早く片づく */
function shapes(area: number): Task[] {
  const looks = (['giant', 'king', 'pilgrim', 'knight', 'thrall'] as const).filter((l) => (l === 'giant' ? area === 0 : l === 'king' ? area === 2 : true));
  const all: Task[] = [
    ...looks.flatMap((l) => BODY_PARTS.map((n): Task => ({ job: 'bodyPart', args: [l, n] }))),
    ...(['hound', 'pursuer', ...(area === 1 ? ['moon' as const] : [])] as const).map((k): Task => ({ job: 'beastBody', args: [k] })),
    ...[1, FAR].flatMap((k) => ([1, -1] as const).flatMap((s) => Array.from({ length: VARIANTS }, (_, v): Task => ({ job: 'makeSide', args: [area, s, v, k] })))),
  ];
  return all.filter((t) => !has(keyOf(t)));
}
/** 形と音を、手分けして先に作る */
async function prepare(): Promise<void> {
  const tasks: Task[] = [
    ...shapes(save.unlocked),
    ...SOUNDS.map(({ id, root }): Task => ({ job: 'synth', args: [id, root, sound.ctx.sampleRate] })),
  ];
  let n = 0;
  await forge(tasks, DETAIL.k, (t, out) => {
    if (t.job === 'synth') sound.learn(t.args[0], t.args[1], out as Take);
    else keep(t, out);
    ui.progress(++n / tasks.length);
  });
  sound.tune();
}

async function boot(): Promise<void> {
  ui.show('load');
  resize();
  await Promise.all([document.fonts.load('20px Shippori', '鐘').catch((e: unknown) => console.warn('書体を読めないため標準の書体で表示します', e)), prepare()]);
  await ui.warm(new Run({ area: save.unlocked, cycle: 0, seed: 5, stats: save.stats, stain: null, tutorial: false }));
  openTitle();
  prev = performance.now();
  requestAnimationFrame(frame);
}
boot().catch((e: unknown) => {
  console.error(e);
  ui.fill('load', el('p', {}, 'この端末では動かせなかった。ブラウザを新しくするか、別の端末で開いてほしい。'));
  ui.show('load');
});

if (import.meta.env.DEV) Object.assign(window, { knell: { get run() { return run; }, get state() { return state; }, save, stage, sound, advance, flush, begin, newRun, openRest, openTitle, ending, BEAT_M } });
