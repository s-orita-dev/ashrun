// 曲の中身。拍の番号から、そこで鳴らす音を決めるだけの純粋な関数で書く。
import type { SampleId } from './samples.ts';

/** dur は拍。省くと鳴り終わるまで伸ばす。rel は切ったあとの余韻(秒) */
export type Note = { id: SampleId; note?: number; gain: number; dur?: number; rel?: number; pan?: number; send?: number };
/** origin は、いまの句の始まりの拍。旋律はここから数えるので、道の区切りと曲の区切りがそろう */
export type Scene = { area: number; section: number; boss: 0 | 1 | 2; streak: number; origin: number; calm: boolean };
export type Chord = { bass: number; tones: readonly number[] };
type Tone = { at: number; dur: number; note: number };
type Song = { chords: readonly Chord[]; tune: readonly Tone[] };

const PC: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, Ab: 8, A: 9, Bb: 10, B: 11 };
const inRange = (pc: number, lo: number): number => lo + ((((pc - lo) % 12) + 12) % 12);
/** 和音の名前から、低音と、隣の和音へなめらかにつながる三声を作る */
function chord(name: string): Chord {
  const [, root, kind] = /^([A-G][b#]?)(m|o)?$/.exec(name)!;
  const r = PC[root!]!, third = kind ? 3 : 4, fifth = kind === 'o' ? 6 : 7;
  return { bass: inRange(r, 31), tones: [r, r + third, r + fifth].map((p) => inRange(p, 50)).sort((a, b) => a - b) };
}
/** 「音名:拍数」を並べた旋律。縦線は読みやすさのためだけにある */
function line(src: string): Tone[] {
  let at = 0;
  return src.split(/[\s|]+/).filter(Boolean).flatMap((w) => {
    const [n, d] = w.split(':'), dur = Number(d), from = at, m = /^([A-G][b#]?)(\d)$/.exec(n!);
    at += dur;
    return m ? [{ at: from, dur, note: PC[m[1]!]! + 12 * (Number(m[2]) + 1) }] : [];
  });
}
const song = (chords: string, tune: string): Song => ({ chords: chords.split(/\s+/).map(chord), tune: line(tune) });

// 道中は12小節(道の三つの句とぴったり同じ長さ)。九小節目からがいちばんの聴かせどころになる
const SONGS: readonly { road: Song; boss: Song }[] = [
  { // ニ短調。葬列
    road: song('Dm Bb Gm A Dm C Bb A Bb F Gm A',
      `A4:2 D5:2 | F5:3 E5:1 | D5:1.5 C5:.5 Bb4:2 | A4:3 C#5:1 | D5:2 A5:2 | G5:3 F5:.5 E5:.5 | F5:1.5 E5:.5 D5:2 | C#5:2 E5:2
       D5:1.5 F5:.5 Bb5:2 | A5:3 G5:.5 F5:.5 | G5:1.5 F5:.5 D5:2 | E5:2 C#5:1 A4:1`),
    // 前半は「怒りの日」(中世の聖歌)、後半で空へ開く
    boss: song('Dm Bb C Dm Bb C Gm A Dm Bbm F C Gm Dm Eb A',
      `F5:2 E5:2 | F5:2 D5:2 | E5:2 C5:2 | D5:4 | F5:1 F5:1 G5:1 F5:1 | E5:1 D5:1 C5:2 | D5:1 E5:.5 F5:.5 G5:2 | E5:2 C#5:2
       A5:3 F5:1 | F5:1.5 Eb5:.5 Db5:2 | C5:1 F5:1 A5:2 | G5:3 E5:1 | Bb5:2 A5:1 G5:1 | F5:1.5 E5:.5 D5:2 | G5:2 Bb5:2 | A5:2 C#5:2`),
  },
  { // 嬰ヘ短調。月夜の狩り
    road: song('F#m D Bm C# F#m E D C# D A Bm C#',
      `C#5:1 F#5:1 A5:1.5 G#5:.5 | F#5:2 D5:2 | D5:1 F#5:1 B5:1.5 A5:.5 | G#5:2 F5:2 | F#5:1 C#5:1 F#5:1 A5:1 | G#5:1.5 F#5:.5 E5:2 | F#5:1 E5:1 D5:1 F#5:1 | F5:2 G#5:1 C#5:1
       A5:1.5 F#5:.5 D5:2 | C#5:1 E5:1 A5:2 | B5:1.5 A5:.5 F#5:2 | G#5:1 F5:1 C#5:2`),
    boss: song('F#m G D C# Bm F#m G C#',
      'F#5:.5 C#5:.5 F#5:1 A5:2 | G5:.5 D5:.5 G5:1 B5:2 | A5:1.5 G5:.5 F#5:2 | F5:2 G#5:2 | D5:1 F#5:1 B5:2 | A5:1.5 G#5:.5 F#5:2 | G5:2 B5:2 | G#5:1 F5:1 C#5:2'),
  },
  { // ハ短調。燃える聖歌
    road: song('Cm Fm Ab G Cm Bb Ab G Ab Eb Fm G',
      `G5:2 Eb5:1 C5:1 | F5:3 Eb5:1 | Eb5:1.5 D5:.5 C5:2 | B4:2 D5:2 | C5:1 D5:1 Eb5:2 | D5:1 F5:1 Bb5:2 | Ab5:1.5 G5:.5 Eb5:2 | D5:2 G5:2
       C6:2 Ab5:2 | Bb5:3 G5:1 | Ab5:1.5 G5:.5 F5:2 | G5:2 B4:2`),
    boss: song('Cm Db Ab G Cm Fm Db G',
      'C5:1 G5:1 Eb5:1 C5:1 | Db5:1 Ab5:1 F5:2 | Eb5:1.5 F5:.5 Ab5:2 | G5:2 D5:2 | Eb5:1 G5:1 C6:2 | C6:1.5 Ab5:.5 F5:2 | Ab5:1 F5:1 Db5:2 | D5:1 G5:1 B5:2'),
  },
];

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const songOf = (s: Scene): Song => SONGS[s.area]![s.boss ? 'boss' : 'road'];
/** 強敵が本気になると、曲ごと一音上がる */
const lift = (s: Scene): number => (s.boss === 2 ? 2 : 0);

export function chordAt(s: Scene, beat: number): Chord {
  const cs = songOf(s).chords, c = cs[mod(Math.floor((beat - s.origin) / 4 + 1e-6), cs.length)]!, k = lift(s);
  return k ? { bass: c.bass + k, tones: c.tones.map((n) => n + k) } : c;
}
/** 和音の構成音を下から順に数えた k 番目(1オクターブ上へ続く) */
export const tone = (c: Chord, k: number): number => c.tones[mod(k, 3)]! + 12 * Math.floor(k / 3);
/** その拍で旋律が通る音。経過音なら、和音に含まれるいちばん近い音に寄せる。押した音はここから取るので、押すこと自体が旋律を弾くことになる */
export function melodyAt(s: Scene, beat: number): number {
  const { tune, chords } = songOf(s), p = mod(beat - s.origin + 1e-6, chords.length * 4), c = chordAt(s, beat);
  const n = (tune.findLast((t) => t.at <= p) ?? tune[0]!).note + lift(s);
  for (let d = 0; d < 7; d++) for (const m of [n + d, n - d]) if (c.tones.some((t) => mod(t - m, 12) === 0)) return m;
  return n;
}

/** 曲の熱。0〜4 が道中(区間と句が進むほど上がる)、5〜6 が強敵。避け続けるとさらに 2 まで上がる */
export function energy(s: Scene, beat: number): number {
  const up = s.streak >= 8 ? 2 : s.streak >= 3 ? 1 : 0;
  if (s.boss) return 4 + s.boss + up;
  const part = Math.min(2, mod(Math.floor((beat - s.origin) / 16 + 1e-6), 3));
  return beat < s.origin - 1e-6 ? s.section : Math.min(4, s.section + part) + up;
}

const TAIKO = ['................', 'X.......x.......', 'X.......X...x...', 'X..x..x.X...x...', 'X..x..x.X..x..x.', 'X..x..xxX..x..x.', 'X..xx.xxX..xx.xx'] as const;
const SNARE = ['................', '................', '....x.......x...', '....x.......x..x', '....X..x....X..x', '....X..x.x..X.xx', '....X.xx.x..X.xx'] as const;
/** 3・3・2 の重み。走る足の上で拍を前へ押し出す */
const PUSH = [1, 0.4, 0.55, 0.85, 0.4, 0.55, 0.85, 0.5] as const;
const RIFF = [0, 0, 2, 0, 1, 0, 2, 1, 0, 0, 2, 0, 3, 2, 1, 2] as const;

/** 伴奏。step は十六分の通し番号 */
export function notesAt(s: Scene, step: number): Note[] {
  const out: Note[] = [];
  const beat = step / 4, rel = step - Math.round(s.origin * 4), inBar = mod(rel, 16), bar = Math.floor(rel / 16), inPhrase = mod(bar, 4);
  const c = chordAt(s, beat), E = s.calm ? 0 : Math.min(6, energy(s, beat)), top = energy(s, beat) > 6, k = lift(s);
  const boss = s.boss > 0, chorus = !boss && !s.calm && mod(bar, 12) >= 8 && rel >= 0;
  const add = (id: SampleId, gain: number, o: Omit<Note, 'id' | 'gain'> = {}): void => { out.push({ id, gain, ...o }); };

  // ---- 旋律。弱いうちは独奏のチェロ、熱を帯びると角笛、最後は弦と合唱が受け継ぐ ----
  const { tune, chords } = songOf(s), p = mod(rel, chords.length * 16) / 4;
  if (rel >= 0) for (const t of tune) if (Math.abs(t.at - p) < 1e-3) {
    const n = t.note + k, d = t.dur * 0.98;
    if (E <= 2) add('cello', E ? 0.27 : 0.24, { note: n - 12, dur: d, rel: 0.16, pan: 0.12, send: 0.5 });
    if (E >= 2) add('horn', boss ? 0.3 : 0.17 + E * 0.02, { note: n - 12, dur: d, rel: 0.12, pan: -0.2, send: 0.45 });
    if (E >= 3) add('strings', boss ? 0.27 : 0.2, { note: n, dur: d, rel: 0.14, pan: -0.1, send: 0.35 });
    if (E >= 4 || chorus) add('choir', boss ? 0.36 : 0.22, { note: n, dur: d, rel: 0.2, send: 0.55 });
    if (boss) add('choir', 0.3, { note: n - 12, dur: d, rel: 0.2, send: 0.5 });
    if (E >= 6) add('brass', 0.2, { note: n - 12, dur: d, rel: 0.12, pan: 0.2, send: 0.35 });
    if (top) add('strings', 0.17, { note: n + 12, dur: d, rel: 0.14, pan: 0.25, send: 0.4 });
  }
  // ---- 和音の土台 ----
  if (inBar === 0) {
    c.tones.forEach((n, i) => {
      if (E <= 2) add('ooh', 0.1 + E * 0.02, { note: n + (i === 0 ? 12 : 0), dur: 4, rel: 0.5, send: 0.6 });
      else add('choir', boss ? 0.17 : 0.11, { note: n, dur: 3.9, rel: 0.3, send: 0.5 });
      add('strings', 0.09 + E * 0.012, { note: n, dur: 3.95, rel: 0.25, pan: 0.2, send: 0.25 });
      if (boss) add('organ', 0.1 + s.boss * 0.03, { note: n, dur: 3.95, rel: 0.12, send: 0.35 });
    });
    add('strings', 0.17 + E * 0.012, { note: c.bass + 12, dur: 3.95, rel: 0.2, pan: 0.1, send: 0.15 });
    if (E >= 3) add('brass', boss ? 0.24 : 0.13, { note: c.bass + 12, dur: 3.8, rel: 0.2, pan: 0.1, send: 0.3 });
    if (boss) add('organ', 0.22, { note: c.bass + 12, dur: 3.95, rel: 0.12, send: 0.3 });
  }
  // 旋律が伸ばしている間を埋める内声
  if (E >= 1 && (inBar === 0 || inBar === 8)) add('horn', 0.09 + E * 0.012, { note: tone(c, inBar ? 2 : 1), dur: 1.95, rel: 0.15, pan: 0.3, send: 0.35 });

  // ---- 刻む弦 ----
  const push = PUSH[inBar % 8]!, fine = E >= 2;
  if (fine || inBar % 2 === 0) {
    const low = c.bass + 12, third = c.tones.map((t) => mod(t - low, 12)).find((d) => d === 3 || d === 4)!;
    add('spic', (0.15 + E * 0.024) * push * (s.calm ? 0.6 : 1), { note: [low, low + 7, low + 12, low + 12 + third][RIFF[inBar]!]!, pan: -0.25, send: 0.12 });
    if (E >= 3) add('spic', (0.06 + E * 0.018) * push, { note: tone(c, 3 + [0, 1, 2, 1, 3, 2, 1, 2][inBar % 8]!), pan: 0.4, send: 0.2 });
  }

  // ---- 太鼓 ----
  if (inBar === 0) add('timpani', 0.42 + E * 0.03, { note: c.bass + (c.bass < 36 ? 12 : 0), send: 0.25 });
  if (inBar === 8 && !s.calm) add('timpani', 0.3 + E * 0.02, { note: c.bass + (c.bass < 36 ? 12 : 0), send: 0.2 });
  const hit = (row: string, g: number): number => (row[inBar] === 'X' ? g : row[inBar] === 'x' ? g * 0.55 : 0);
  // 句の終わりは、次の頭へなだれ込む連打
  const fill = !s.calm && inPhrase === 3 && inBar >= 8 && E >= 1;
  const t = fill ? 0.12 + (inBar - 8) * 0.035 : hit(TAIKO[E]!, 0.34 + E * 0.03), d = fill ? 0 : hit(SNARE[E]!, 0.18 + E * 0.015);
  if (t) add('taiko', t, { pan: inBar % 2 ? 0.3 : -0.2, send: 0.1 });
  if (d) add('drum', d, { pan: 0.15, send: 0.2 });
  if (rel >= 0 && inBar === 0 && !s.calm) {
    if (inPhrase === 0 && E >= 2) { add('crash', 0.13 + E * 0.012, { send: 0.3 }); add('boom', 0.4, { send: 0.2 }); }
    else if (boss && inPhrase % 2 === 0) add('boom', 0.34, { send: 0.2 });
    if (inPhrase === 0) add('bell', boss ? 0.24 : 0.16, { note: c.bass + 12, send: 0.5 });
  }
  if (inBar === 0 && inPhrase === 3 && E >= 1) add('swell', 0.1 + E * 0.014, { send: 0.2 });
  // 避け続けると、合唱が拍を叫びはじめる
  if (s.streak >= 3 && !s.calm && [0, 6, 12].includes(inBar)) for (const n of [tone(c, 0), tone(c, 2), tone(c, 4)]) add('chant', s.streak >= 8 ? 0.17 : 0.1, { note: n, send: 0.35 });
  return out;
}

/** 避ける拍。楽団がそこに山を置くので、聴いていれば押す所が分かる。押した音が重なって、和音が完成する */
export function accentAt(s: Scene, beat: number, strong: boolean): Note[] {
  const c = chordAt(s, beat), E = Math.min(6, energy(s, beat)), g = (strong ? 0.2 : 0.13) + E * 0.012;
  const out: Note[] = [{ id: 'taiko', gain: g * 1.7, send: 0.15 }, { id: 'brass', note: c.bass + 12, gain: g, dur: 0.5, rel: 0.12, send: 0.3 }];
  for (const [i, n] of c.tones.entries()) out.push({ id: 'brass', note: n, gain: g * 0.7, dur: 0.4, rel: 0.1, pan: (i - 1) * 0.4, send: 0.35 });
  return out;
}
/** 避ける拍の前触れ。「タ・タ・」と駆け上がり、三つ目が押すところ。gap は前の山からの拍数 */
export function pickupAt(s: Scene, beat: number, strong: boolean, gap: number): { beat: number; notes: Note[] }[] {
  const lead = melodyAt(s, beat), c = chordAt(s, beat), idx = Array.from({ length: 9 }, (_, i) => tone(c, i + 1)).filter((n) => n < lead).slice(-2);
  return ([[1, 0], [0.5, 1]] as const).filter(([d]) => gap >= d + 0.4).map(([d, i]) => ({
    beat: beat - d,
    notes: [{ id: 'spic', note: idx[i] ?? lead - 12, gain: (strong ? 0.24 : 0.15) + i * 0.05, send: 0.25 }, { id: 'drum', gain: (strong ? 0.26 : 0.13) + i * 0.05, send: 0.15 }],
  }));
}
