import { BOSSES } from '../sim/boss.ts';
import { BEAT_M } from '../sim/config.ts';
import { cuesAhead } from '../sim/cue.ts';
import type { Cue } from '../sim/cue.ts';
import { ROUTES } from '../sim/level.ts';
import type { ForkArm } from '../sim/level.ts';
import { RELICS } from '../sim/relics.ts';
import type { RelicId } from '../sim/relics.ts';
import type { GameEvent, Need, Run, Verb } from '../sim/run.ts';
import { levelCost, soulLevel, STAT_CAP, STAT_IDS, STATS } from '../sim/stats.ts';
import type { StatId } from '../sim/stats.ts';
import type { Save } from '../sim/save.ts';

export const AREA_NAMES = ['ヴェルガン旧参道', 'ハルムの下町', 'カルドラ大聖堂'] as const;
const GLYPH: Record<RelicId, string> = { fang: '血', hand: '墓', lung: '斥', knell: '鐘', shield: '盾', blade: '砥', greed: '欲', drop: '瓶', cloak: '套', incense: '香', bone: '石', oath: '証' };
export type ScreenId = 'load' | 'title' | 'hud' | 'dead' | 'rest' | 'pause' | 'help' | 'share' | 'end';
export const touch = matchMedia('(pointer: coarse)').matches;
const HINT: Record<string, string> = touch
  ? { side: '左右にスワイプ', jump: '上にスワイプ', roll: '下にスワイプ', turn: '曲がる側へスワイプ' }
  : { side: 'A / D  または  ← / →', jump: 'スペース', roll: 'S  または  W', turn: '曲がる側へ  A / D' };

const KEYS: Record<Verb, string> = { left: 'A  ←', right: 'D  →', jump: 'スペース', roll: 'S  W' };
const WORD: Record<Verb, string> = { left: '左へ', right: '右へ', jump: '跳ぶ', roll: '伏せる' };
/** 何に倒れたかだけでなく、次にどうすればよいかを返す */
export function lesson(need: Need): string {
  if (need === null) return '';
  const how = { roll: '下からくぐる。刃が届く前に伏せる', jump: '上を越える。足元に届く前に跳ぶ', side: '空いている列へ移る' }[need];
  return `${how}(${HINT[need]!.replace(/\s+/g, ' ')})`;
}
const ARROW = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 5 L34 22 H26 V35 H14 V22 H6 Z"/></svg>';

type Attrs = Record<string, string | (() => void)>;
export function el(tag: string, attrs: Attrs = {}, ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) typeof v === 'function' ? e.addEventListener(k, v) : e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
export const num = (n: number): string => Math.round(n).toLocaleString('ja-JP');
/** 選べる項目。左右の鍵で移り、スペースで決まる */
export const nav = (label: string, click: () => void, sub?: string): HTMLButtonElement =>
  el('button', { class: 'nav', type: 'button', click }, label, ...(sub ? [el('small', {}, sub)] : [])) as HTMLButtonElement;

export class UI {
  private readonly root = document.getElementById('ui')!;
  private readonly screens = {} as Record<ScreenId, HTMLElement>;
  private readonly hud: Record<string, HTMLElement> = {};
  private readonly banner = el('div', { id: 'banner', role: 'status' }, el('b'), el('span'));
  private readonly loadBar = el('i');
  private sayT = 0;
  private hpShown = 1;
  private armKey: object | null = null;
  /** 避け方の合図を出すか */
  cue = true;
  private readonly answered = new WeakSet<object>();
  private hitT = 9;
  private shownCue = '';
  onPause: () => void = () => {};

  constructor() {
    const mk = (id: ScreenId, ...kids: Node[]): void => {
      this.screens[id] = el('section', { id, class: 'screen' }, ...kids);
      this.root.append(this.screens[id]);
    };
    const h = (k: string, cls: string, ...kids: (Node | string)[]): HTMLElement => (this.hud[k] = el('div', { class: cls }, ...kids));
    const bar = (k: string, cls: string, ...fills: string[]): HTMLElement => h(k, `bar2 ${cls}`, ...fills.map((f) => (this.hud[`${k}.${f}`] = el('i', { class: f }))));
    mk('hud',
      h('vit', 'vit', bar('hp', 'hp', 'lag', 'rally', 'fill'), bar('sp', 'sp', 'fill'), h('pack', 'pack')),
      h('dist', 'dist'), el('button', { class: 'pause', type: 'button', 'aria-label': '一時停止', tabindex: '-1', click: () => this.onPause() }),
      h('ash', 'ash', h('plus', 'plus'), (this.hud.ashN = el('b')), (this.hud.ashB = el('small'))),
      h('say', 'say'), h('streak', 'streak'),
      h('cue', 'cue', el('i', { class: 'goal' }), h('ring', 'ring'), h('dir', 'dir', h('arrow', 'arrow'), h('word', 'word'))),
      h('legend', 'legend',
        el('p', { class: 'roll' }, el('b', {}, '横薙ぎ'), `伏せる　${touch ? '下へスワイプ' : KEYS.roll}`),
        el('p', { class: 'jump' }, el('b', {}, '足払い'), `跳ぶ　${touch ? '上へスワイプ' : KEYS.jump}`),
        el('p', { class: 'side' }, el('b', {}, '縦斬り'), `緑の列へ　${touch ? '左右へスワイプ' : 'A  D'}`),
        el('p', { class: 'tip' }, '縮む輪が重なったら押す')),
      h('boss', 'boss', (this.hud.bossName = el('p')), bar('bhp', 'hp', 'lag', 'fill'), bar('pos', 'posture', 'fill')),
      h('armL', 'arm l'), h('armR', 'arm r'));
    this.hud.arrow!.innerHTML = ARROW;
    mk('title');
    mk('dead');
    mk('rest');
    mk('end');
    mk('pause');
    mk('help');
    mk('share');
    mk('load', el('div', { class: 'bar' }, this.loadBar));
    this.root.append(this.banner);
  }
  /** 文字や影を初めて描くとき、ブラウザは一瞬止まる。読み込みの幕の裏で、走行中の表示を一度描かせておく */
  async warm(run: Run): Promise<void> {
    this.startHud(run);
    this.show('hud', 'load');
    const lit = ['say', 'streak', 'boss', 'armL', 'armR', 'cue', 'legend'].map((k) => this.hud[k]!);
    this.hud.say!.replaceChildren('この先', el('kbd', {}, HINT.jump!));
    this.put('streak', '見切り');
    lit.forEach((e) => { e.style.opacity = '1'; });
    for (const look of ['roll roll', 'jump jump', 'side left', 'side wait']) {
      this.hud.cue!.className = `cue on ${look}`;
      this.announce('ASHRUN', '遺灰', '#ffb870', 1);
      await new Promise((r) => setTimeout(r, 70));
    }
    lit.forEach((e) => { e.style.opacity = ''; });
    this.hud.say!.replaceChildren();
    this.shownCue = '';
    this.hush();
  }
  progress(k: number): void { this.loadBar.style.width = `${k * 100}%`; }
  show(...ids: ScreenId[]): void {
    for (const [k, s] of Object.entries(this.screens)) s.classList.toggle('on', ids.includes(k as ScreenId));
    const top = ids[ids.length - 1];
    if (top) this.focusFirst(top);
  }
  isOn(id: ScreenId): boolean { return this.screens[id].classList.contains('on'); }
  fill(id: ScreenId, ...kids: Node[]): void {
    this.screens[id].replaceChildren(...kids);
  }
  private focusFirst(id: ScreenId): void {
    (document.activeElement as HTMLElement | null)?.blur();
    if (!touch) this.screens[id].querySelector<HTMLElement>('.nav.first:not([disabled])')?.focus({ preventScroll: true }) ?? this.screens[id].querySelector<HTMLElement>('.nav:not([disabled])')?.focus({ preventScroll: true });
  }
  /** いちばん手前の画面の項目を、左右の鍵で移る */
  step(dir: 1 | -1): boolean {
    const order: ScreenId[] = ['share', 'help', 'pause', 'dead', 'end', 'rest', 'title'];
    const top = order.find((s) => this.isOn(s));
    if (!top) return false;
    const items = [...this.screens[top].querySelectorAll<HTMLElement>('.nav:not([disabled])')];
    if (!items.length) return false;
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[at < 0 ? 0 : (at + dir + items.length) % items.length]!.focus({ preventScroll: false });
    return true;
  }

  /** 走っているあいだは足元を隠さないよう、上に小さく出す */
  announce(main: string, sub = '', tone = '', sec = 3.4): void {
    const b = this.banner;
    b.classList.toggle('high', this.isOn('hud'));
    b.children[0]!.textContent = main;
    b.children[1]!.textContent = sub;
    b.style.setProperty('--dur', `${sec}s`);
    b.style.setProperty('--tone', tone || 'var(--bone)');
    b.classList.remove('go');
    void b.offsetWidth;
    b.classList.add('go');
  }
  hush(): void { this.banner.classList.remove('go'); }

  // ---- 走っているとき ----
  startHud(run: Run): void {
    this.hpShown = 1;
    this.sayT = 0;
    this.armKey = null;
    for (const k of ['say', 'armL', 'armR', 'boss', 'cue', 'legend']) this.hud[k]!.classList.remove('on');
    this.pack(run, null);
    this.hud.vit!.style.setProperty('--w', '1');
  }
  private pack(run: Run, fresh: RelicId | null): void {
    const kids: HTMLElement[] = [];
    for (let i = 0; i < run.maxVials; i++) kids.push(el('span', { class: `vial${i < run.vials ? '' : ' empty'}` }));
    for (const id of run.relics) kids.push(el('span', { class: `relic${id === fresh ? ' new' : ''}`, title: `${RELICS[id].name}　${RELICS[id].text}` }, el('b', {}, GLYPH[id])));
    this.hud.pack!.replaceChildren(...kids);
  }
  private readonly scaleX = (k: string, v: number): void => { this.hud[k]!.style.transform = `scaleX(${Math.max(0, Math.min(1, v)).toFixed(4)})`; };
  private readonly put = (k: string, s: string): void => { const e = this.hud[k]!; if (e.textContent !== s) e.textContent = s; };
  /** 次に押す操作を、走者のまわりに矢印と縮む輪で示す。矢印は体を動かす向きに出る */
  private guide(run: Run, dt: number, at: { x: number; y: number }): void {
    const box = this.hud.cue!;
    this.hitT += dt;
    const c = this.cue && !run.dead ? cuesAhead(run, 2.2).find((k) => k.from !== 'trap' && k.beat > run.beat - 0.3 && !this.answered.has(k.key)) : undefined;
    const hit = this.hitT < 0.22;
    box.classList.toggle('on', c !== undefined || hit);
    box.classList.toggle('hit', hit);
    box.style.left = `${(at.x * 100).toFixed(2)}%`;
    box.style.top = `${(at.y * 100).toFixed(2)}%`;
    if (!c || hit) return;
    const verb = c.verb, wait = c.need === 'side' && verb === null && c.open.length === 0, look = `${c.need} ${verb ?? (wait ? 'wait' : 'stay')}`;
    if (look !== this.shownCue) {
      this.shownCue = look;
      box.className = `cue on ${look}`;
      this.hud.word!.replaceChildren(verb ? WORD[verb] : wait ? '光った列へ' : 'そのまま', ...(verb && !touch ? [el('kbd', {}, KEYS[verb])] : []));
    }
    const left = Math.max(0, c.beat - run.beat);
    this.hud.ring!.style.transform = `scale(${(1 + left * 0.95).toFixed(3)})`;
    this.hud.ring!.style.opacity = String(Math.min(1, (2.2 - left) * 1.4));
  }
  private answer(run: Run, verb: Verb): void {
    const fits = (c: Cue): boolean => c.need === (verb === 'left' || verb === 'right' ? 'side' : verb);
    const c = cuesAhead(run, 0.6).find((k) => k.from !== 'trap' && k.beat > run.beat - 0.5 && !this.answered.has(k.key));
    if (!c || !fits(c)) return;
    this.answered.add(c.key);
    this.hitT = 0;
  }
  update(run: Run, dt: number, at: { x: number; y: number }): void {
    this.guide(run, dt, at);
    this.hud.legend!.classList.toggle('on', run.boss?.mode === 'intro');
    const hp = run.hp / run.maxHp;
    this.scaleX('hp.fill', hp);
    this.scaleX('hp.rally', hp + run.rally / run.maxHp);
    if (Math.abs(hp - this.hpShown) > 0.001) { this.hpShown = hp; this.scaleX('hp.lag', hp); }
    this.scaleX('sp.fill', run.stamina / run.maxStamina);
    this.put('dist', `${num(run.distance)} m`);
    this.put('ashN', num(run.carried));
    this.put('ashB', '遺灰');
    const b = run.boss;
    if (b) {
      this.scaleX('bhp.fill', b.hp / b.max);
      this.scaleX('bhp.lag', b.hp / b.max);
      this.scaleX('pos.fill', b.posture / 100);
      if (b.mode === 'dead') this.hud.boss!.classList.remove('on');
    }
    this.sayT -= dt;
    if (this.sayT <= 0) this.hud.say!.classList.remove('on');
    const f = run.level.fork;
    const near = f !== null && f.s - run.s < BEAT_M * 9;
    if (near && this.armKey !== f) {
      this.armKey = f;
      this.arm('armL', f.left, 'L');
      this.arm('armR', f.right, 'R');
    }
    this.hud.armL!.classList.toggle('on', near);
    this.hud.armR!.classList.toggle('on', near);
  }
  private arm(k: string, a: ForkArm, side: 'L' | 'R'): void {
    const r = ROUTES[a.route], q = RELICS[a.relic];
    this.hud[k]!.replaceChildren(
      el('h3', {}, side === 'L' ? `← ${r.name}` : `${r.name} →`), el('p', {}, r.text),
      el('div', { class: 'rl' }, q.name), el('p', {}, q.text));
  }
  private restart(k: string, cls: string): void {
    const e = this.hud[k]!;
    e.classList.remove(cls);
    void e.offsetWidth;
    e.classList.add(cls);
  }
  handle(e: GameEvent, run: Run): void {
    switch (e.t) {
      case 'verb': this.answer(run, e.verb); break;
      case 'message': {
        const s = this.hud.say!;
        s.replaceChildren(e.text, ...(e.hint ? [el('kbd', {}, HINT[e.hint]!)] : []));
        s.classList.add('on');
        this.sayT = e.hint ? 2.6 : 2;
        break;
      }
      case 'perfect': this.put('streak', e.streak > 1 ? `見切り ${e.streak}` : '見切り'); this.restart('streak', 'go'); break;
      case 'ash': this.put('plus', `+${num(e.amount)}`); this.restart('plus', 'go'); break;
      case 'stain': this.announce('ASHES RETRIEVED', `遺灰 ${num(e.ash)}`, '#7fe0a4', 2.4); break;
      case 'tired': this.restart('sp', 'out'); break;
      case 'vial': this.pack(run, null); break;
      case 'fork': this.pack(run, e.arm.relic); this.announce(RELICS[e.arm.relic].name, RELICS[e.arm.relic].text, '#f3dcae', 2.6); break;
      case 'lamp': this.announce('LANTERN LIT', e.banked > 0 ? `遺灰 ${num(e.banked)} を預けた` : '', '#ffb870', 2.6); this.pack(run, null); break;
      case 'gate': this.put('bossName', BOSSES[run.area]!.name); this.hud.boss!.classList.add('on');  break;
      case 'boss': if (e.what === 'dead') this.announce('THE BELL IS SILENT', BOSSES[run.area]!.name, '#ffd9a0', 4.6); else if (e.what === 'stagger') { this.put('streak', '致命の一撃'); this.restart('streak', 'go'); } break;
      case 'oath': this.announce('殉教者の証が砕けた', '', '#ffd9a0', 2.4); break;
      case 'blocked': this.put('streak', '盾が砕けた'); this.restart('streak', 'go'); break;
      default: break;
    }
  }

  // ---- 篝火での強化 ----
  statRows(save: Save, buy: (id: StatId) => void): HTMLElement[] {
    const cost = levelCost(save.stats);
    return STAT_IDS.map((id) => {
      const s = STATS[id], v = save.stats[id];
      const b = el('button', { class: 'nav stat', type: 'button', 'data-stat': id, click: () => buy(id) },
        el('span', { class: 'n' }, s.name), el('small', {}, s.text), el('span', { class: 'v' }, String(v))) as HTMLButtonElement;
      b.disabled = v >= STAT_CAP || save.ash < cost;
      return b;
    });
  }
  purse(save: Save): HTMLElement {
    return el('div', { class: 'purse' }, el('span', {}, `レベル ${soulLevel(save.stats)}　必要な遺灰 ${num(levelCost(save.stats))}`), el('b', {}, num(save.ash)));
  }
}
